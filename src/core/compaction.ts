import { generateText } from 'ai';
import { newId } from './ids.js';
import { createHarnessModel } from './model-http.js';
import type { HarnessRepository } from './repository.js';
import { createRetryingFetch } from './retrying-fetch.js';
import type { ModelSettings, Session, StoredMessage } from './types.js';

/** 可见历史估算超过这个字符数时自动压缩（中文约 2 字符/token）。 */
export const AUTO_COMPACT_TRIGGER_CHARS = 40_000;
/** 自动压缩时保留最近多少字符的原文。 */
export const AUTO_KEEP_RECENT_CHARS = 14_000;
/** 交给摘要模型的对话文本上限（防止一次压缩本身超上下文）。 */
export const COMPACT_TRANSCRIPT_MAX_CHARS = 80_000;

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

/** 只在界面显示的提示（压缩提示 / slash 命令回执），不进入模型历史与用量。 */
export function isUiOnlyNotice(message: StoredMessage): boolean {
  return message.metadata?.compactionNotice === true || message.metadata?.commandNotice === true;
}

function isAborted(signal?: AbortSignal): boolean {
  return signal?.aborted === true;
}

/**
 * 给模型看的消息：跳过压缩提示和失败的残缺回复（界面保留供作者查看/重试），
 * 只取上次摘要截止点之后的原文。
 */
export function messagesAfterCutoff(
  messages: readonly StoredMessage[],
  session: Pick<Session, 'contextCutoffMessageId'>,
): StoredMessage[] {
  const usable = messages.filter(
    (message) => !isUiOnlyNotice(message) && message.metadata?.status !== 'error',
  );
  if (session.contextCutoffMessageId === undefined) return usable;
  const index = usable.findIndex((message) => message.id === session.contextCutoffMessageId);
  return index < 0 ? usable : usable.slice(index + 1);
}

export function messageCharSize(message: StoredMessage): number {
  return JSON.stringify(message.parts ?? []).length;
}

export function visibleContextChars(messages: readonly StoredMessage[]): number {
  return messages.reduce((sum, message) => sum + messageCharSize(message), 0);
}

/** 自动压缩时选择：留下最近若干条，超出 keep 字符数才切到更早的消息。 */
export function splitAutoCompaction(messages: readonly StoredMessage[]): {
  older: StoredMessage[];
  recent: StoredMessage[];
} {
  if (messages.length <= 2) return { older: [], recent: [...messages] };
  let total = 0;
  let splitIndex = messages.length;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const size = messageCharSize(messages[index]!);
    const kept = messages.length - index;
    // 至少保留最后一轮 user + assistant 两条原文，再按字符预算收缩。
    if (kept > 2 && total + size > AUTO_KEEP_RECENT_CHARS) break;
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

export function buildCompactionPrompt(previousSummary: string | undefined, messages: readonly StoredMessage[]): string {
  const blocks = messages.map(renderTranscriptMessage).filter((text) => text !== '');
  let transcript = blocks.join('\n\n');
  const chars = Array.from(transcript);
  if (chars.length > COMPACT_TRANSCRIPT_MAX_CHARS) {
    transcript = `（更早的对话内容略）\n${chars.slice(-COMPACT_TRANSCRIPT_MAX_CHARS).join('')}`;
  }
  const sections = [
    '请把下面的材料压缩为一份可继续工作的会话摘要。只输出摘要正文。',
    previousSummary !== undefined && previousSummary.trim() !== ''
      ? `【已有摘要】\n${previousSummary.trim()}`
      : '',
    `【需要合并进摘要的新对话】\n${transcript}`,
  ].filter((part) => part !== '');
  return sections.join('\n\n');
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
  /** 自动压缩阈值（字符）；不传用 AUTO_COMPACT_TRIGGER_CHARS。 */
  thresholdChars?: number;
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
  const allMessages = await input.repo.listMessages(input.session.id);
  const visible = messagesAfterCutoff(allMessages, input.session);
  const beforeChars = visibleContextChars(visible);
  if (visible.length === 0) return failedResult('empty', beforeChars, 0);

  let target: StoredMessage[];
  const thresholdChars = Math.max(1, input.thresholdChars ?? AUTO_COMPACT_TRIGGER_CHARS);
  if (input.mode === 'auto') {
    if (beforeChars <= thresholdChars) {
      return failedResult('below-threshold', beforeChars, visible.length);
    }
    target = splitAutoCompaction(visible).older;
    if (target.length === 0) return failedResult('below-threshold', beforeChars, visible.length);
  } else {
    target = visible;
  }

  if (isAborted(input.signal)) {
    throw new DOMException('请求已取消', 'AbortError');
  }
  const prompt = buildCompactionPrompt(input.session.contextSummary, target);
  let summary = '';
  try {
    const summarize = input.summarize ?? summarizeWithModel;
    summary = (await summarize({
      previousSummary: input.session.contextSummary,
      prompt,
      settings: input.settings,
      sessionId: input.session.id,
      ...(input.fetchImpl === undefined ? {} : { fetchImpl: input.fetchImpl }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      ...(input.retryAttempts === undefined ? {} : { maxAttempts: input.retryAttempts }),
    })).trim();
    if (summary === '') return failedResult('failed', beforeChars, target.length, '压缩模型没有返回摘要');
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
  const throughMessageId = target[target.length - 1]!.id;
  await input.repo.updateSession(input.session.id, {
    contextSummary: summary,
    contextCutoffMessageId: throughMessageId,
    contextCompactedAt: timestamp,
  });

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
