import {
  MESSAGE_PAGE_DEFAULT_SIZE,
  MESSAGE_PAGE_MAX_SIZE,
  normalizeMessagePageLimit,
  type HarnessRepository,
  type MessagePageCursor,
  type MessagePageOptions,
} from './repository.js';
import type { ChatMessage, Session, StoredMessage } from './types.js';
import { estimateTokensFromChars } from './context-config.js';

/** 每轮带给模型的原始历史字符预算。 */
export const HISTORY_CHAR_BUDGET = 60_000;
/** 分页裁剪时多带的一段余量，保证能回退到完整用户轮次边界。 */
export const HISTORY_PAGE_BOUNDARY_MARGIN_CHARS = 16_000;
/** 压缩时最多回溯的可见历史字符数（与 80k 转录上限配合，避免全量读库）。 */
export const COMPACTION_READ_CHAR_BUDGET = 160_000;
/** 判断是否达到自动压缩阈值时多读的余量，避免刚好卡在阈值边界。 */
export const COMPACTION_THRESHOLD_MARGIN_CHARS = 8_000;

/** 只在界面显示的提示（压缩提示 / slash 命令回执），不进入模型历史与用量。 */
export function isUiOnlyNotice(message: Pick<StoredMessage, 'metadata'>): boolean {
  return message.metadata?.compactionNotice === true || message.metadata?.commandNotice === true;
}

function messageSize(message: { parts?: unknown }): number {
  return JSON.stringify(message.parts ?? []).length;
}

export function messageCharSize(message: StoredMessage): number {
  return messageSize(message);
}

export function visibleContextChars(messages: readonly StoredMessage[]): number {
  return messages.reduce((sum, message) => sum + messageCharSize(message), 0);
}

/** 可见历史字符数按统一系数粗估为 tokens（无 provider usage 锚点时的兜底口径）。 */
export function visibleContextTokens(messages: readonly StoredMessage[]): number {
  return estimateTokensFromChars(visibleContextChars(messages));
}

export interface VisibleContextTokenEstimate {
  tokens: number;
  /** true 表示完全靠字符粗估；false 表示使用了 provider 上报的锚点。 */
  estimated: boolean;
  anchoredMessageId: string | null;
}

export interface VisibleContextTokenOptions {
  contextSummary?: string;
  /** 只信任 createdAt 严格大于该时间的 assistant usage（通常是 session.contextCompactedAt）。 */
  trustedAfter?: number;
  /** 尚未进入 sessions 消息表、但会随本轮一起发出的新增字符（如本轮作者原文）。 */
  pendingChars?: number;
}

/**
 * 统一的上下文 token 估算：优先取可见消息中最后一条带模型上报 contextTokens 的 assistant 作锚点，
 * 只对锚点之后的消息做字符估算（锚点已包含其当时 prompt 的 system/工具/历史/输出）；
 * 没有可信锚点时回退为「可见消息 + 摘要」的字符估算。压缩后旧锚点失效（trustedAfter）。
 */
export function estimateVisibleContextTokens(
  messages: readonly StoredMessage[],
  options: VisibleContextTokenOptions = {},
): VisibleContextTokenEstimate {
  let anchorIndex = -1;
  let anchorTokens = 0;
  const pendingChars = Math.max(0, Math.floor(options.pendingChars ?? 0));
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.role !== 'assistant' || isUiOnlyNotice(message)) continue;
    const reported = message.metadata?.usage?.contextTokens ?? 0;
    if (reported <= 0) continue;
    if (options.trustedAfter !== undefined && message.createdAt <= options.trustedAfter) continue;
    anchorIndex = index;
    anchorTokens = reported;
    break;
  }
  if (anchorIndex >= 0) {
    let deltaChars = pendingChars;
    for (let index = anchorIndex + 1; index < messages.length; index += 1) {
      deltaChars += messageCharSize(messages[index]!);
    }
    return {
      tokens: anchorTokens + estimateTokensFromChars(deltaChars),
      estimated: false,
      anchoredMessageId: messages[anchorIndex]!.id,
    };
  }
  const summaryChars = Array.from(options.contextSummary ?? '').length;
  return {
    tokens: estimateTokensFromChars(visibleContextChars(messages) + summaryChars + pendingChars),
    estimated: true,
    anchoredMessageId: null,
  };
}

export interface ReportedContextUsage {
  anchorMessageId: string;
  /** 最近一条可信 assistant 的轮末上下文（最后一步 input+output）。 */
  anchorTokens: number;
  /** 该轮各步的最大 input+output；没有记录时退回 anchorTokens。 */
  peakTokens: number;
}

/**
 * 读取可见历史中最近一条可信的 provider 上报上下文用量。
 * 跨轮压缩判断同时需要轮末锚点与轮内峰值：步级守卫会让轮末值低于下一轮首步真实上下文。
 */
export function reportedContextUsage(
  messages: readonly StoredMessage[],
  options: { trustedAfter?: number } = {},
): ReportedContextUsage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.role !== 'assistant' || isUiOnlyNotice(message)) continue;
    const reported = message.metadata?.usage?.contextTokens ?? 0;
    if (reported <= 0 || !Number.isFinite(reported)) continue;
    if (options.trustedAfter !== undefined && message.createdAt <= options.trustedAfter) continue;
    const peak = message.metadata?.usage?.peakContextTokens;
    return {
      anchorMessageId: message.id,
      anchorTokens: reported,
      peakTokens:
        typeof peak === 'number' && Number.isFinite(peak) && peak > reported ? peak : reported,
    };
  }
  return null;
}

/**
 * 给模型看的消息：跳过压缩提示和失败的残缺回复（界面保留供作者查看/重试），
 * 只取上次摘要截止点之后的原文。输入可以是有界历史窗口；cutoff 不在窗口里说明窗口全部在 cutoff 之后。
 */
export function messagesAfterCutoff(
  messages: readonly StoredMessage[],
  session: Pick<Session, 'contextCutoffMessageId'>,
): StoredMessage[] {
  return rawMessagesAfterCutoff(messages, session).filter((message) => message.metadata?.status !== 'error');
}

/** 同 messagesAfterCutoff 的 cutoff 窗口，但保留 status=error 的失败回复（含已完成的工具结果），供重试识别部分成果。 */
export function rawMessagesAfterCutoff(
  messages: readonly StoredMessage[],
  session: Pick<Session, 'contextCutoffMessageId'>,
): StoredMessage[] {
  const usable = messages.filter((message) => !isUiOnlyNotice(message));
  if (session.contextCutoffMessageId === undefined) return usable;
  const index = usable.findIndex((message) => message.id === session.contextCutoffMessageId);
  return index < 0 ? usable : usable.slice(index + 1);
}

function messageHasUserText(message: StoredMessage): boolean {
  if (message.role !== 'user') return false;
  return (message.parts ?? []).some((part) => {
    const raw = part as { type?: unknown; text?: unknown };
    return raw.type === 'text' && typeof raw.text === 'string' && raw.text.trim() !== '';
  });
}

/**
 * 手动重试用的原始可见窗口：不像普通发送那样跳过 error 回复，避免「失败 assistant 很大 + 末条 user 被挤出预算」；
 * 向后分页直到找到至少一条用户原文并覆盖预算（最多 100 条），返回 cutoff 之后的消息（升序）。
 */
export async function loadRecentRawMessagesForRetry(
  repo: HarnessRepository,
  session: Pick<Session, 'id' | 'contextCutoffMessageId'>,
  options: { budgetChars?: number } = {},
): Promise<StoredMessage[]> {
  const budget = Math.max(1, options.budgetChars ?? HISTORY_CHAR_BUDGET);
  const collectedNewestFirst: StoredMessage[] = [];
  let totalChars = 0;
  let before: MessagePageCursor | undefined;
  let hasMore = true;
  while (hasMore && collectedNewestFirst.length < 100) {
    const page = await fetchPageDescending(repo, session.id, MESSAGE_PAGE_DEFAULT_SIZE, before);
    for (let index = page.messages.length - 1; index >= 0; index -= 1) {
      const message = page.messages[index]!;
      collectedNewestFirst.push(message);
      totalChars += messageSize(message);
    }
    hasMore = page.hasMore;
    if (page.oldest !== undefined) before = { createdAt: page.oldest.createdAt, id: page.oldest.id };
    const raw = rawMessagesAfterCutoff([...collectedNewestFirst].reverse(), session);
    if (raw.some(messageHasUserText) && totalChars >= budget) break;
    if (!hasMore || before === undefined) break;
  }
  return rawMessagesAfterCutoff([...collectedNewestFirst].reverse(), session);
}

/**
 * 会话很长时只带最近一段历史给模型：从最新往前累计，不超过 maxChars；
 * 必须从 user 消息开始，避免裁剪后留下孤立的 assistant/tool 消息。
 * 长程记忆靠工作区文档（摘要/设定/大纲），不靠无限聊天历史。
 */
export function trimMessagesForModel<T extends ChatMessage>(
  messages: readonly T[],
  maxChars = HISTORY_CHAR_BUDGET,
): T[] {
  if (messages.length === 0) return [];
  let total = 0;
  let start = messages.length;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const size = messageSize(messages[index]!);
    if (start < messages.length && total + size > maxChars) {
      break;
    }
    total += size;
    start = index;
  }
  // 预算切在 assistant/tool 中间时，把与它配对的最近一条 user 补回来；
  // 宁可略超上限，也不要留下开头不是用户消息的残缺轮次。
  while (start > 0 && messages[start]!.role !== 'user') {
    start -= 1;
  }
  return messages.slice(start);
}

export interface RecentMessageWindow {
  /** 升序（页内最旧在前）。 */
  messages: StoredMessage[];
  /** 是否已经读到会话最早一条消息。 */
  reachedStart: boolean;
}

export interface RecentMessageWindowOptions {
  /** 每页条数，夹在 1..100，默认 30。 */
  pageSize?: number;
  /** 累计字符（消息 JSON 字符估算）达到该值后停止继续向更早翻页。0 表示至少读一页。 */
  minChars?: number;
  /** 达到阈值后是否再多读一页作为裁剪边界余量。 */
  includeExtraPage?: boolean;
}

async function fetchPageDescending(
  repo: HarnessRepository,
  sessionId: string,
  limit: number,
  before: MessagePageCursor | undefined,
): Promise<{ messages: StoredMessage[]; hasMore: boolean; oldest: StoredMessage | undefined }> {
  const options: MessagePageOptions = { limit, ...(before === undefined ? {} : { before }) };
  const page = await repo.listMessagePage(sessionId, options);
  return { messages: page.messages, hasMore: page.hasMore, oldest: page.messages[0] };
}

/** 从会话最新消息向前分页读取有界窗口（升序返回）；不变量：绝不一次性读取整场会话。 */
export async function loadRecentMessageWindow(
  repo: HarnessRepository,
  sessionId: string,
  options: RecentMessageWindowOptions = {},
): Promise<RecentMessageWindow> {
  const limit = normalizeMessagePageLimit(options.pageSize ?? MESSAGE_PAGE_DEFAULT_SIZE);
  const minChars = Math.max(0, options.minChars ?? 0);
  const collected: StoredMessage[] = [];
  let totalChars = 0;
  let before: MessagePageCursor | undefined;
  let hasMore = true;
  while (hasMore) {
    const page = await fetchPageDescending(repo, sessionId, limit, before);
    for (let index = page.messages.length - 1; index >= 0; index -= 1) {
      const message = page.messages[index]!;
      collected.push(message);
      totalChars += messageSize(message);
    }
    hasMore = page.hasMore;
    if (page.oldest !== undefined) before = { createdAt: page.oldest.createdAt, id: page.oldest.id };
    if (!hasMore) break;
    if (totalChars >= minChars) break;
    if (before === undefined) break;
  }
  if (hasMore && options.includeExtraPage === true && before !== undefined) {
    const extra = await fetchPageDescending(repo, sessionId, limit, before);
    for (let index = extra.messages.length - 1; index >= 0; index -= 1) collected.push(extra.messages[index]!);
    hasMore = extra.hasMore;
  }
  return { messages: collected.reverse(), reachedStart: !hasMore };
}

/** 最新一条消息的 createdAt（无消息为 0）；用分页反查最新一条，不读整表。 */
export async function latestMessageTimestamp(repo: HarnessRepository, sessionId: string): Promise<number> {
  const page = await repo.listMessagePage(sessionId, { limit: 1 });
  return page.messages.at(-1)?.createdAt ?? 0;
}

/** 会话是否有过真实对话消息（排除纯界面提示）；从最新分页向后找，不读整表。 */
export async function sessionHasRealMessage(repo: HarnessRepository, sessionId: string): Promise<boolean> {
  let before: MessagePageCursor | undefined;
  let hasMore = true;
  while (hasMore) {
    const page = await fetchPageDescending(repo, sessionId, MESSAGE_PAGE_MAX_SIZE, before);
    if (page.messages.some((message) => !isUiOnlyNotice(message))) return true;
    hasMore = page.hasMore;
    if (page.oldest === undefined) return false;
    before = { createdAt: page.oldest.createdAt, id: page.oldest.id };
  }
  return false;
}

/**
 * 给代理上下文用的最近可见消息窗口：
 * 按预算 + 边界余量向后分页读取，必要时多读一页，再应用 cutoff 过滤；
 * 结果升序，可直接交给 trimMessagesForModel。
 */
export async function loadRecentVisibleMessages(
  repo: HarnessRepository,
  session: Pick<Session, 'id' | 'contextCutoffMessageId'>,
  options: { budgetChars?: number } = {},
): Promise<StoredMessage[]> {
  const budget = Math.max(1, options.budgetChars ?? HISTORY_CHAR_BUDGET);
  const window = await loadRecentMessageWindow(repo, session.id, {
    minChars: budget + HISTORY_PAGE_BOUNDARY_MARGIN_CHARS,
    includeExtraPage: true,
  });
  return messagesAfterCutoff(window.messages, session);
}

/**
 * 无损压缩用：分页读完 cutoff 之后的全部可见历史（新→旧翻页，页大小用最大页限制）。
 * 命中 cutoff 所在的页即停，不读取 cutoff 及更早的消息；不调用全量 listMessages。
 */
export async function loadVisibleMessagesAfterCutoff(
  repo: HarnessRepository,
  session: Pick<Session, 'id' | 'contextCutoffMessageId'>,
): Promise<StoredMessage[]> {
  const pages: StoredMessage[][] = [];
  let before: MessagePageCursor | undefined;
  for (;;) {
    const page = await repo.listMessagePage(session.id, {
      limit: MESSAGE_PAGE_MAX_SIZE,
      ...(before === undefined ? {} : { before }),
    });
    pages.push(page.messages);
    if (
      session.contextCutoffMessageId !== undefined &&
      page.messages.some((message) => message.id === session.contextCutoffMessageId)
    ) {
      break;
    }
    const oldest = page.messages[0];
    if (!page.hasMore || oldest === undefined) break;
    before = { createdAt: oldest.createdAt, id: oldest.id };
  }
  const all = pages.reverse().flat();
  return messagesAfterCutoff(all, session);
}
