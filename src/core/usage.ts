import { messagesAfterCutoff } from './compaction.js';
import { cachedTokensFromUsage, reasoningTokensFromUsage } from './reasoning.js';
import type { StoredMessage, TurnUsageTelemetry } from './types.js';

export interface UsageStepLike {
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    inputTokenDetails?: { cacheReadTokens?: number };
    outputTokenDetails?: { reasoningTokens?: number };
    raw?: Record<string, unknown>;
  };
  performance?: {
    responseTimeMs?: number;
    stepTimeMs?: number;
  };
}

function nonNegative(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/** 从 AI SDK 的逐步结果汇总一轮运行的用量、步数、耗时、TPS 与上下文大小。 */
export function buildTurnTelemetry(steps: readonly UsageStepLike[]): TurnUsageTelemetry | null {
  if (steps.length === 0) return null;
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let cachedInputTokens = 0;
  let reasoningTokens = 0;
  let responseTimeMs = 0;
  for (const step of steps) {
    const usage = step.usage;
    const input = nonNegative(usage?.inputTokens);
    const output = nonNegative(usage?.outputTokens);
    inputTokens += input;
    outputTokens += output;
    totalTokens += nonNegative(usage?.totalTokens) || input + output;
    if (usage !== undefined) {
      cachedInputTokens += cachedTokensFromUsage(usage);
      reasoningTokens += reasoningTokensFromUsage(usage);
    }
    responseTimeMs += nonNegative(step.performance?.responseTimeMs) || nonNegative(step.performance?.stepTimeMs);
  }
  const lastUsage = steps[steps.length - 1]?.usage;
  const contextTokens =
    nonNegative(lastUsage?.inputTokens) + nonNegative(lastUsage?.outputTokens) || totalTokens;
  const tps =
    outputTokens > 0 && responseTimeMs > 0
      ? Math.round((outputTokens / (responseTimeMs / 1000)) * 10) / 10
      : null;
  return {
    inputTokens,
    outputTokens,
    totalTokens,
    cachedInputTokens,
    reasoningTokens,
    steps: steps.length,
    responseTimeMs: Math.round(responseTimeMs),
    tps,
    contextTokens,
  };
}

export interface SessionUsageSummary {
  turns: number;
  steps: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cachedInputTokens: number;
  /** 0..100；没有可统计的输入 token 时为 null。 */
  cacheHitRate: number | null;
  /** 最近一轮有上报的 TPS；没有为 null。 */
  tps: number | null;
  contextTokens: number;
  contextWindowTokens: number;
  /** 0..100；超过窗口夹到 100。 */
  contextPercent: number;
  /** 上下文 token 是字符估算而非模型上报时为 true。 */
  contextEstimated: boolean;
  hasReportedUsage: boolean;
}

export interface SessionUsageOptions {
  contextWindowTokens: number;
  contextCutoffMessageId?: string;
  contextSummary?: string;
}

function estimateTokensFromChars(chars: number): number {
  // 中文为主的写作场景粗估（DeepSeek 官方约 0.6 token/汉字）；只用于状态栏估算。
  return Math.ceil(Math.max(0, chars) * 0.6);
}

function visibleCharsOf(messages: readonly StoredMessage[]): number {
  let chars = 0;
  for (const message of messages) {
    chars += JSON.stringify(message.parts ?? []).length;
  }
  return chars;
}

function estimatedStepsOf(message: StoredMessage): number {
  const parts = message.parts ?? [];
  const stepStarts = parts.filter((part) => (part as { type?: string }).type === 'step-start').length;
  if (stepStarts > 0) return stepStarts;
  const toolCallIds = new Set<string>();
  for (const part of parts) {
    const raw = part as { type?: string; toolCallId?: string };
    const type = raw.type ?? '';
    if ((type === 'dynamic-tool' || type.startsWith('tool-')) && typeof raw.toolCallId === 'string') {
      toolCallIds.add(raw.toolCallId);
    }
  }
  return parts.length === 0 ? 0 : 1 + toolCallIds.size;
}

/** 从当前会话消息聚合底部状态栏数据；只读、不修改消息。 */
export function summarizeSessionUsage(
  messages: readonly StoredMessage[],
  options: SessionUsageOptions,
): SessionUsageSummary {
  let turns = 0;
  let steps = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let cachedInputTokens = 0;
  let tps: number | null = null;
  let reportedContextTokens: number | null = null;
  for (const message of messages) {
    if (message.role === 'user') {
      turns += 1;
      continue;
    }
    if (message.role !== 'assistant' || message.metadata?.compactionNotice === true) continue;
    const usage = message.metadata?.usage;
    if (usage !== undefined) {
      steps += usage.steps;
      inputTokens += usage.inputTokens;
      outputTokens += usage.outputTokens;
      totalTokens += usage.totalTokens;
      cachedInputTokens += usage.cachedInputTokens;
      if (usage.tps !== null) tps = usage.tps;
      if (usage.contextTokens > 0) reportedContextTokens = usage.contextTokens;
    } else if (message.metadata?.status !== 'error' && message.metadata?.status !== 'interrupted') {
      steps += estimatedStepsOf(message);
    }
  }
  const visible = messagesAfterCutoff(messages, {
    ...(options.contextCutoffMessageId === undefined ? {} : { contextCutoffMessageId: options.contextCutoffMessageId }),
  });
  const estimatedContextTokens =
    estimateTokensFromChars(visibleCharsOf(visible)) +
    estimateTokensFromChars((options.contextSummary ?? '').length);
  const contextTokens = reportedContextTokens ?? estimatedContextTokens;
  const window = Math.max(1, options.contextWindowTokens);
  const rawPercent = (contextTokens / window) * 100;
  const contextPercent =
    contextTokens <= 0 ? 0 : Math.min(100, Math.max(1, Math.round(rawPercent)));
  const cacheHitRate =
    inputTokens > 0 ? Math.round((cachedInputTokens / inputTokens) * 1000) / 10 : null;
  return {
    turns,
    steps,
    inputTokens,
    outputTokens,
    totalTokens,
    cachedInputTokens,
    cacheHitRate,
    tps,
    contextTokens,
    contextWindowTokens: window,
    contextPercent,
    contextEstimated: reportedContextTokens === null,
    hasReportedUsage: inputTokens > 0 || outputTokens > 0 || totalTokens > 0,
  };
}

/** 1234 → 1.2k，12,345,678 → 12.3M；保留一位小数并去掉 .0。 */
export function formatCompactTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value < 1000) return String(Math.round(value));
  const units: Array<{ size: number; suffix: string }> = [
    { size: 1_000_000_000, suffix: 'B' },
    { size: 1_000_000, suffix: 'M' },
    { size: 1_000, suffix: 'k' },
  ];
  for (const unit of units) {
    if (value >= unit.size) {
      const scaled = value / unit.size;
      const digits = scaled >= 100 ? 0 : 1;
      return `${scaled.toFixed(digits).replace(/\.0$/, '')}${unit.suffix}`;
    }
  }
  return String(Math.round(value));
}

export function formatRate(rate: number | null): string {
  if (rate === null) return '—';
  return `${Number.isInteger(rate) ? String(rate) : rate.toFixed(1)}%`;
}

export function formatTps(tps: number | null): string {
  if (tps === null) return '—';
  return tps >= 100 ? tps.toFixed(0) : tps.toFixed(1);
}
