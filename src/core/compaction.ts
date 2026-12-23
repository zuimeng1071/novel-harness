import { generateText } from 'ai';
import { newId } from './ids.js';
import { appendWorkEvent } from './events.js';
import { createHarnessModel } from './model-http.js';
import type { HarnessRepository } from './repository.js';
import { createRetryingFetch } from './retrying-fetch.js';
import type { ModelSettings, Session, StoredMessage } from './types.js';
import {
  estimateVisibleContextTokens,
  loadVisibleMessagesAfterCutoff,
  messageCharSize,
  visibleContextChars,
} from './history.js';
import {
  autoCompactThresholdTokens,
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  estimatedCharsForTokens,
  normalizeAutoCompactThresholdPercent,
} from './context-config.js';

export { isUiOnlyNotice, messageCharSize, messagesAfterCutoff, visibleContextChars } from './history.js';

/** 自动压缩时保留最近多少字符的原文。 */
export const AUTO_KEEP_RECENT_CHARS = 14_000;
/** 小窗口下保留原文的下限，避免保留量为 0 后丢失最后一轮原文。 */
export const AUTO_KEEP_RECENT_MIN_CHARS = 2_000;
/** 保留最近原文占「阈值字符数」的比例（窗口越大保留越多，封顶 AUTO_KEEP_RECENT_CHARS）。 */
export const AUTO_KEEP_RECENT_RATIO = 0.25;
/** 交给摘要模型的对话文本上限（防止一次压缩本身超上下文）。 */
export const COMPACT_TRANSCRIPT_MAX_CHARS = 80_000;
/** 每一块摘要请求最多使用阈值 token 的多少比例换成转录字符（再受上面的 80k 上限约束）。 */
export const COMPACT_CHUNK_THRESHOLD_RATIO = 0.5;
/** 单次压缩产出摘要的硬上限（字符）；超出截断，避免摘要自己吃掉窗口。 */
export const COMPACT_SUMMARY_MAX_CHARS = 2_000;

export const COMPACTION_SYSTEM_PROMPT = `你是 Novel Harness 的会话上下文压缩器。把作者和助手的对话压缩成能继续工作的摘要。
只输出摘要正文；按下面四个小标题分段，不要额外前言、解释或客套。要求：
【剧情与人物】已新建/切换/绑定的作品名、已写章节与文件路径、关键情节、人物关系、当前进展。
【已确认的设定与决定】作者确认过的事实、已经拍板且不应被后续默认值推翻的选择。
【作者写作要求与禁止项】作者的风格偏好、字数/视角/文风要求、明确要改和不要改的地方；没有就写“无”。
【未完成事项】待办、尚未解决的悬念、作者最后尚未被满足的要求；没有就写“无”。
合并旧摘要与新增对话，保持连续性；删掉寒暄、重复和已完成工具调用的冗长输出；只写材料里出现过的事实，不编造。用简明中文，尽量控制在 1000 字以内。`;

export function isCompactionNotice(message: StoredMessage): boolean {
  return message.metadata?.compactionNotice === true;
}

function isAborted(signal?: AbortSignal): boolean {
  return signal?.aborted === true;
}

/** 自动压缩按当前窗口与阈值应保留的最近原文字符数（阈值字符数的 25%，夹在 2k–14k）。 */
export function autoKeepRecentChars(windowTokens: number, thresholdPercent: number): number {
  const thresholdTokens = autoCompactThresholdTokens(windowTokens, thresholdPercent);
  const byWindow = Math.floor(estimatedCharsForTokens(thresholdTokens) * AUTO_KEEP_RECENT_RATIO);
  return Math.min(AUTO_KEEP_RECENT_CHARS, Math.max(AUTO_KEEP_RECENT_MIN_CHARS, byWindow));
}

/** 单块摘要转录最多多少字符：阈值 token 的 50% 换成字符，夹在 2k–80k。 */
export function compactionChunkCharLimit(windowTokens: number, thresholdPercent: number): number {
  const thresholdTokens = autoCompactThresholdTokens(windowTokens, thresholdPercent);
  const byWindow = estimatedCharsForTokens(Math.floor(thresholdTokens * COMPACT_CHUNK_THRESHOLD_RATIO));
  return Math.min(COMPACT_TRANSCRIPT_MAX_CHARS, Math.max(AUTO_KEEP_RECENT_MIN_CHARS, byWindow));
}

/** 摘要正文硬上限（字符）：截到 COMPACT_SUMMARY_MAX_CHARS 以内并带省略号。 */
export function clipCompactionSummary(text: string): string {
  const chars = Array.from(text.trim());
  if (chars.length <= COMPACT_SUMMARY_MAX_CHARS) return chars.join('');
  return `${chars.slice(0, COMPACT_SUMMARY_MAX_CHARS - 1).join('')}…`;
}

/** 自动压缩时选择：留下最近若干条，超出 keep 字符数才切到更早的消息。 */
export function splitAutoCompaction(messages: readonly StoredMessage[], keepRecentChars: number = AUTO_KEEP_RECENT_CHARS): {
  older: StoredMessage[];
  recent: StoredMessage[];
} {
  if (messages.length <= 2) return { older: [], recent: [...messages] };
  const keepChars = Math.max(1, Math.floor(keepRecentChars));
  let total = 0;
  let splitIndex = messages.length;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const size = messageCharSize(messages[index]!);
    const kept = messages.length - index;
    // 至少保留最后一轮 user + assistant 两条原文，再按字符预算收缩。
    if (kept > 2 && total + size > keepChars) break;
    total += size;
    splitIndex = index;
  }
  if (splitIndex === 0) return { older: [], recent: [...messages] };
  return { older: messages.slice(0, splitIndex), recent: messages.slice(splitIndex) };
}

interface TranscriptPart {
  type?: string;
  text?: string;
  state?: string;
  output?: unknown;
  errorText?: string;
}

function outputLine(value: unknown, max = 240): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  const flat = text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(flat);
  return chars.length <= max ? flat : `${chars.slice(0, max).join('')}…`;
}

function renderTranscriptMessage(message: StoredMessage): string {
  const prefix = message.role === 'user' ? '作者' : '助手';
  const attachments = message.metadata?.attachments;
  const attachmentNote =
    attachments !== undefined && attachments.length > 0
      ? `（附件：${attachments.map((item) => item.name).join('、')}）`
      : '';
  const chunks: string[] = [];
  for (const part of message.parts ?? []) {
    const raw = part as TranscriptPart;
    if (raw.type === 'text' && typeof raw.text === 'string' && raw.text.trim() !== '') {
      chunks.push(raw.text.trim());
    } else if (raw.type === 'dynamic-tool' || (raw.type ?? '').startsWith('tool-')) {
      const type = raw.type ?? '';
      const name = type === 'dynamic-tool' ? 'tool' : type.slice(5);
      if (raw.state === 'output-error') {
        chunks.push(`[工具 ${name} 失败：${outputLine(raw.errorText ?? '', 160)}]`);
      } else if (raw.state === 'output-available') {
        chunks.push(`[工具 ${name} 结果：${outputLine(raw.output)}]`);
      }
    }
  }
  return chunks.length === 0 ? '' : `${prefix}${attachmentNote}：${chunks.join('\n')}`;
}

function joinCompactionPrompt(previousSummary: string | undefined, transcript: string): string {
  const sections = [
    '请把下面的材料压缩为一份可继续工作的会话摘要。只输出摘要正文。',
    previousSummary !== undefined && previousSummary.trim() !== ''
      ? `【已有摘要】\n${previousSummary.trim()}`
      : '',
    `【需要合并进摘要的新对话】\n${transcript}`,
  ].filter((part) => part !== '');
  return sections.join('\n\n');
}

export function buildCompactionPrompt(previousSummary: string | undefined, messages: readonly StoredMessage[]): string {
  const blocks = messages.map(renderTranscriptMessage).filter((text) => text !== '');
  let transcript = blocks.join('\n\n');
  const chars = Array.from(transcript);
  if (chars.length > COMPACT_TRANSCRIPT_MAX_CHARS) {
    transcript = `（更早的对话内容略）\n${chars.slice(-COMPACT_TRANSCRIPT_MAX_CHARS).join('')}`;
  }
  return joinCompactionPrompt(previousSummary, transcript);
}

/**
 * 把 older 消息渲染为转录块并切成不超过 maxChars 的若干块（保持旧→新顺序与完整内容）。
 * 单个超长消息的块会被按字符切段，不会丢内容；每块都不会触发 buildCompactionPrompt 的 80k 截断。
 */
export function chunkCompactionTranscripts(messages: readonly StoredMessage[], maxChars: number): string[] {
  const limit = Math.max(1, Math.floor(maxChars));
  const blocks = messages.map(renderTranscriptMessage).filter((text) => text !== '');
  if (blocks.length === 0) return [''];
  const chunks: string[] = [];
  let current = '';
  let currentLength = 0;
  const pushCurrent = (): void => {
    if (current !== '') {
      chunks.push(current);
      current = '';
      currentLength = 0;
    }
  };
  for (const block of blocks) {
    const chars = Array.from(block);
    if (chars.length === 0) continue;
    for (let offset = 0; offset < chars.length; offset += limit) {
      const segment = chars.slice(offset, offset + limit).join('');
      const segmentLength = Math.min(limit, chars.length - offset);
      if (current === '') {
        current = segment;
        currentLength = segmentLength;
        continue;
      }
      if (currentLength + 2 + segmentLength <= limit) {
        current = `${current}\n\n${segment}`;
        currentLength += 2 + segmentLength;
        continue;
      }
      pushCurrent();
      current = segment;
      currentLength = segmentLength;
    }
  }
  pushCurrent();
  return chunks.length === 0 ? [''] : chunks;
}

export interface CompactionInput {
  previousSummary?: string;
  transcript?: string;
  prompt?: string;
  /** 摘要请求自身的自动重试总尝试次数（含首次）。 */
  maxAttempts?: number;
  /** 所属会话 id；摘要请求沿用同一会话亲和键以复用缓存。 */
  sessionId?: string;
  settings: ModelSettings;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

async function summarizeWithModel(input: CompactionInput): Promise<string> {
  const baseFetch = input.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const fetchWithRetry = createRetryingFetch(baseFetch, {
    maxAttempts: Math.max(1, Math.trunc(input.maxAttempts ?? 3)),
    baseDelayMs: 700,
  });
  const model = createHarnessModel(input.settings, fetchWithRetry, {
    ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
  });
  const prompt = input.prompt ?? buildCompactionPrompt(input.previousSummary, []);
  const { text } = await generateText({
    model,
    system: COMPACTION_SYSTEM_PROMPT,
    prompt,
    maxRetries: 0,
    ...(input.signal === undefined ? {} : { abortSignal: input.signal }),
  });
  return text.trim();
}

export interface CompactSessionInput {
  repo: HarnessRepository;
  session: Session;
  settings: ModelSettings;
  mode: 'auto' | 'manual';
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  now?: () => number;
  /** 当前模型的上下文窗口（tokens）；缺省 128K。 */
  contextWindowTokens?: number;
  /** 自动压缩阈值百分比（预设档位）；缺省 60%。 */
  thresholdPercent?: number;
  /** 自动模式阈值判断时额外计入的新增字符（本轮作者原文，尚未落库）；手动模式忽略。 */
  pendingChars?: number;
  /**
   * 自动模式阈值判断时一并参考的调用方峰值得分（例如上一轮任一步 provider input+output 最大值+本轮新增）。
   * 步级守卫可能让轮末 usage 低于下一轮首步真实上下文，峰值超过阈值时也必须允许压缩。
   */
  peakContextTokens?: number;
  /** 摘要请求自身的自动重试总尝试次数（含首次）；不传为 3。 */
  retryAttempts?: number;
  /** 测试可替换；默认调用当前设置的模型。 */
  summarize?: (input: CompactionInput) => Promise<string>;
}

export interface CompactSessionResult {
  compacted: boolean;
  reason: 'done' | 'empty' | 'below-threshold' | 'failed';
  error?: string;
  summary: string;
  throughMessageId: string | null;
  messageCount: number;
  beforeChars: number;
  afterChars: number;
}

function failedResult(reason: CompactSessionResult['reason'], beforeChars: number, messageCount: number, error?: string): CompactSessionResult {
  return {
    compacted: false,
    reason,
    ...(error === undefined ? {} : { error }),
    summary: '',
    throughMessageId: null,
    messageCount,
    beforeChars,
    afterChars: beforeChars,
  };
}

/**
 * 压缩一场会话的旧上下文：模型合并旧摘要 + 被选中的消息 → 新摘要写回会话；
 * 界面保留原始聊天记录，只插入一条不进模型的压缩提示。自动模式只在超阈值时压缩较老部分，
 * 手动模式压缩当前未压缩的全部历史。
 */
export async function compactSessionContext(input: CompactSessionInput): Promise<CompactSessionResult> {
  const now = input.now ?? Date.now;
  const contextWindowTokens = input.contextWindowTokens ?? DEFAULT_CONTEXT_WINDOW_TOKENS;
  const thresholdPercent = normalizeAutoCompactThresholdPercent(input.thresholdPercent);
  const thresholdTokens = autoCompactThresholdTokens(contextWindowTokens, thresholdPercent);
  const visible = await loadVisibleMessagesAfterCutoff(input.repo, input.session);
  const beforeChars = visibleContextChars(visible);
  if (visible.length === 0) return failedResult('empty', beforeChars, 0);

  let target: StoredMessage[];
  if (input.mode === 'auto') {
    const currentEstimate = estimateVisibleContextTokens(visible, {
      ...(input.session.contextSummary === undefined ? {} : { contextSummary: input.session.contextSummary }),
      ...(input.session.contextCompactedAt === undefined ? {} : { trustedAfter: input.session.contextCompactedAt }),
      ...(input.pendingChars === undefined ? {} : { pendingChars: input.pendingChars }),
    });
    const peakContextTokens =
      typeof input.peakContextTokens === 'number' && Number.isFinite(input.peakContextTokens)
        ? input.peakContextTokens
        : 0;
    if (currentEstimate.tokens <= thresholdTokens && peakContextTokens <= thresholdTokens) {
      return failedResult('below-threshold', beforeChars, visible.length);
    }
    target = splitAutoCompaction(visible, autoKeepRecentChars(contextWindowTokens, thresholdPercent)).older;
    if (target.length === 0) return failedResult('below-threshold', beforeChars, visible.length);
  } else {
    target = visible;
  }

  if (isAborted(input.signal)) {
    throw new DOMException('请求已取消', 'AbortError');
  }
  const chunkLimit = compactionChunkCharLimit(contextWindowTokens, thresholdPercent);
  const transcriptChunks = chunkCompactionTranscripts(target, chunkLimit);
  const previousSessionSummary = input.session.contextSummary?.trim() ?? '';
  let previousSummary = previousSessionSummary === '' ? '' : clipCompactionSummary(previousSessionSummary);
  let summary = previousSummary;
  const summarize = input.summarize ?? summarizeWithModel;
  try {
    for (const transcript of transcriptChunks) {
      const part = (await summarize({
        ...(previousSummary === '' ? {} : { previousSummary }),
        prompt: joinCompactionPrompt(previousSummary, transcript),
        settings: input.settings,
        sessionId: input.session.id,
        ...(input.fetchImpl === undefined ? {} : { fetchImpl: input.fetchImpl }),
        ...(input.signal === undefined ? {} : { signal: input.signal }),
        ...(input.retryAttempts === undefined ? {} : { maxAttempts: input.retryAttempts }),
      })).trim();
      if (part === '') return failedResult('failed', beforeChars, target.length, '压缩模型没有返回摘要');
      summary = clipCompactionSummary(part);
      previousSummary = summary;
    }
  } catch (error) {
    if (isAborted(input.signal)) throw error;
    return failedResult(
      'failed',
      beforeChars,
      target.length,
      error instanceof Error ? error.message : String(error),
    );
  }

  const timestamp = now();
  const recent = visible.slice(target.length);
  const afterEstimate = estimateVisibleContextTokens(recent, {
    contextSummary: summary,
    // 被压的历史刚换成摘要：此时任何旧 assistant 的 reported usage 都过期，校验必须用字符估算。
    trustedAfter: Number.POSITIVE_INFINITY,
  });
  if (afterEstimate.tokens > thresholdTokens) {
    return failedResult(
      'failed',
      beforeChars,
      target.length,
      `压缩后仍超过阈值（估算约 ${afterEstimate.tokens} tokens，阈值 ${thresholdTokens} tokens）`,
    );
  }
  const throughMessageId = target[target.length - 1]!.id;
  await input.repo.updateSession(input.session.id, {
    contextSummary: summary,
    contextCutoffMessageId: throughMessageId,
    contextCompactedAt: timestamp,
  });
  if (input.session.workspaceId !== null) {
    await appendWorkEvent(input.repo, {
      workId: input.session.workspaceId,
      type: 'context_compacted',
      summary: `压缩上下文：${target.length} 条较早消息整理为 ${Array.from(summary).length} 字摘要，cutoff=${throughMessageId}`,
      data: {
        sessionId: input.session.id,
        throughMessageId,
        mode: input.mode,
        compactedMessages: target.length,
      },
    });
  }

  const summaryChars = Array.from(summary).length;
  const recentCount = visible.length - target.length;
  const notice: StoredMessage = {
    id: newId('msg'),
    sessionId: input.session.id,
    role: 'assistant',
    parts: [{
      type: 'text',
      text: `上下文已压缩：${target.length} 条较早消息整理为 ${summaryChars} 字摘要${recentCount > 0 ? `，保留最近 ${recentCount} 条原文` : ''}。聊天记录仍可回看。`,
    }],
    metadata: { status: 'done', compactionNotice: true },
    createdAt: timestamp,
  };
  await input.repo.putMessage(notice);
  await input.repo.touchSession(input.session.id, timestamp);

  return {
    compacted: true,
    reason: 'done',
    summary,
    throughMessageId,
    messageCount: target.length,
    beforeChars,
    afterChars: summaryChars,
  };
}
