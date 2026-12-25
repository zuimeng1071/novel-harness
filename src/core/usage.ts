import { isUiOnlyNotice, messagesAfterCutoff } from './compaction.js';
import { estimateVisibleContextTokens } from './history.js';
import { cachedTokensFromUsage, reasoningTokensFromUsage } from './reasoning.js';
import type { ChatMessage, StoredMessage, TurnUsageTelemetry } from './types.js';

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
  let peakContextTokens = 0;
  for (const step of steps) {
    const usage = step.usage;
    const input = nonNegative(usage?.inputTokens);
    const output = nonNegative(usage?.outputTokens);
    const stepContextTokens = input + output;
    if (stepContextTokens > peakContextTokens) peakContextTokens = stepContextTokens;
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
  peakContextTokens = Math.max(peakContextTokens, contextTokens);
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
    peakContextTokens,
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
  /** 最近一次压缩的时间；早于等于它的 usage 锚点已过期，不再可信。 */
  contextCompactedAt?: number;
  /** 流式中尚未落库的当前助手消息；用于步数估计与上下文估算。 */
  liveMessage?: ChatMessage | null;
  /** 本轮已完成步骤的累计用量；只用于运行中的实时显示，不写库。 */
  liveUsage?: TurnUsageTelemetry | null;
  /** 运行中有一条尚未进入 messages 的当前用户消息（如目标自动续行）时，轮数补一。 */
  liveUserTurn?: boolean;
}

function estimatedStepsOfParts(parts: readonly unknown[]): number {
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

function estimatedStepsOf(message: StoredMessage): number {
  return estimatedStepsOfParts(message.parts ?? []);
}

/** 把运行中的助手消息／实时用量／目标轮用户投影成仅用于聚合的内存消息，绝不写库。 */
function buildLiveUsageMessages(options: SessionUsageOptions): StoredMessage[] {
  const liveMessages: StoredMessage[] = [];
  if (options.liveUserTurn === true) {
    liveMessages.push({
      id: '__live_user__',
      sessionId: '',
      role: 'user',
      parts: [],
      createdAt: 0,
    });
  }
  const liveMessage = options.liveMessage ?? null;
  const liveUsage = options.liveUsage ?? null;
  if (liveMessage !== null || liveUsage !== null) {
    liveMessages.push({
      id: liveMessage?.id ?? '__live_assistant__',
      sessionId: '',
      role: 'assistant',
      parts: liveMessage?.parts ?? [],
      metadata: {
        ...(liveMessage?.metadata ?? {}),
        status: 'done',
        ...(liveUsage === null ? {} : { usage: liveUsage }),
      },
      createdAt: 0,
    });
  }
  return liveMessages;
}

/** 从当前会话消息聚合底部状态栏数据；只读、不修改消息。 */
export function summarizeSessionUsage(
  messages: readonly StoredMessage[],
  options: SessionUsageOptions,
): SessionUsageSummary {
  const liveMessage = options.liveMessage ?? null;
  const liveUsage = options.liveUsage ?? null;
  const liveMessages = buildLiveUsageMessages(options);
  const effectiveMessages: readonly StoredMessage[] =
    liveMessages.length === 0 ? messages : [...messages, ...liveMessages];
  const liveEstimatedSteps =
    liveMessage === null ? 0 : estimatedStepsOfParts(liveMessage.parts ?? []);
  let turns = 0;
  let steps = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let cachedInputTokens = 0;
  let tps: number | null = null;
  for (const message of effectiveMessages) {
    if (message.role === 'user') {
      turns += 1;
      continue;
    }
    if (message.role !== 'assistant' || isUiOnlyNotice(message)) continue;
    const usage = message.metadata?.usage;
    if (usage !== undefined) {
      steps += usage.steps;
      inputTokens += usage.inputTokens;
      outputTokens += usage.outputTokens;
      totalTokens += usage.totalTokens;
      cachedInputTokens += usage.cachedInputTokens;
      if (usage.tps !== null) tps = usage.tps;
    } else if (message.metadata?.status !== 'error' && message.metadata?.status !== 'interrupted') {
      steps += estimatedStepsOf(message);
    }
  }
  // 已上报的 usage.steps 只含完成的步骤；当前进行中的 step-start 也要即时计入步数。
  if (liveUsage !== null) steps += Math.max(0, liveEstimatedSteps - liveUsage.steps);
  const visible = messagesAfterCutoff(effectiveMessages, {
    ...(options.contextCutoffMessageId === undefined ? {} : { contextCutoffMessageId: options.contextCutoffMessageId }),
  });
  const contextEstimate = estimateVisibleContextTokens(visible, {
    ...(options.contextSummary === undefined ? {} : { contextSummary: options.contextSummary }),
    ...(options.contextCompactedAt === undefined ? {} : { trustedAfter: options.contextCompactedAt }),
  });
  const contextTokens = contextEstimate.tokens;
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
    contextEstimated: contextEstimate.estimated,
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
