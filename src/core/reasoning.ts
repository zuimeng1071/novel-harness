/**
 * 跨厂商统一的「思考强度」枚举（参考 DSH 的 reasoning effort 分层）：
 * default = 不发任何思考/强度参数，跟随模型默认；其余档位由请求前按网关协议折叠映射。
 * 统一的是产品语义和 UI 枚举，不是把某个厂商的私有字段名硬塞给所有网关。
 */
export const REASONING_EFFORTS = [
  'default',
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const;

export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export const REASONING_EFFORT_LABELS: Readonly<Record<ReasoningEffort, string>> = {
  default: '跟随模型默认',
  off: '关闭',
  minimal: '极低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
};

export const REASONING_EFFORT_OPTIONS: ReadonlyArray<{ value: ReasoningEffort; label: string }> =
  REASONING_EFFORTS.map((value) => ({ value, label: REASONING_EFFORT_LABELS[value] }));

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return typeof value === 'string' && (REASONING_EFFORTS as readonly string[]).includes(value);
}

export function normalizeReasoningEffort(value: unknown): ReasoningEffort {
  return isReasoningEffort(value) ? value : 'default';
}

/** 只识别确知的原生网关；中转/自建/本地统一按 OpenAI 兼容形状处理。 */
export type ReasoningFlavor = 'deepseek' | 'openai-compatible';

export function reasoningFlavorOf(baseUrl: string): ReasoningFlavor {
  const lowered = baseUrl.trim().toLowerCase();
  return lowered.includes('api.deepseek.com') ? 'deepseek' : 'openai-compatible';
}

export interface ReasoningWireFields {
  thinking?: { type: 'enabled' | 'disabled' };
  reasoning_effort?: string;
}

const DEEPSEEK_EFFORT: Readonly<Record<Exclude<ReasoningEffort, 'default' | 'off'>, 'low' | 'high' | 'max'>> = {
  minimal: 'low',
  low: 'low',
  medium: 'high',
  high: 'high',
  xhigh: 'high',
  max: 'max',
};

const OPENAI_EFFORT: Readonly<Record<Exclude<ReasoningEffort, 'default'>, string>> = {
  off: 'none',
  minimal: 'minimal',
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'xhigh',
  max: 'max',
};

/**
 * 通用枚举 → 指定网关的请求字段；default 返回 null（什么都不发）。
 * - DeepSeek 官方：off 用 thinking.type=disabled；其余折叠到 low/high/max，并显式开启 thinking。
 * - 其他 OpenAI 兼容端点：off → reasoning_effort="none"；其他按原档位名发送。
 */
export function reasoningWireFor(baseUrl: string, effort: ReasoningEffort): ReasoningWireFields | null {
  if (effort === 'default') return null;
  if (reasoningFlavorOf(baseUrl) === 'deepseek') {
    if (effort === 'off') return { thinking: { type: 'disabled' } };
    return {
      thinking: { type: 'enabled' },
      reasoning_effort: DEEPSEEK_EFFORT[effort],
    };
  }
  return { reasoning_effort: OPENAI_EFFORT[effort] };
}

/** 把映射后的字段合并进 chat/completions 请求体（保留工具/消息/流式等其余字段）。 */
export function applyReasoningToBody(
  body: Record<string, unknown>,
  baseUrl: string,
  effort: ReasoningEffort,
): Record<string, unknown> {
  const wire = reasoningWireFor(baseUrl, effort);
  if (wire === null) return body;
  const next: Record<string, unknown> = { ...body };
  if (wire.thinking !== undefined) next.thinking = wire.thinking;
  else delete next.thinking;
  if (wire.reasoning_effort !== undefined) next.reasoning_effort = wire.reasoning_effort;
  else delete next.reasoning_effort;
  return next;
}

/** 厂商原始 usage 中常见的缓存命中/推理 token 字段名（AI SDK 已归一一部分，其余从 raw 兜底）。 */
export function cachedTokensFromUsage(usage: {
  inputTokenDetails?: { cacheReadTokens?: number };
  raw?: Record<string, unknown>;
}): number {
  const direct = usage.inputTokenDetails?.cacheReadTokens;
  if (typeof direct === 'number' && Number.isFinite(direct)) return Math.max(0, direct);
  const raw = usage.raw;
  if (raw === undefined) return 0;
  const nested = raw.prompt_tokens_details as Record<string, unknown> | undefined;
  const candidates = [
    raw.prompt_cache_hit_tokens,
    nested?.cached_tokens,
    raw.cache_read_input_tokens,
    raw.cached_tokens,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) return Math.max(0, candidate);
  }
  return 0;
}

export function reasoningTokensFromUsage(usage: {
  outputTokenDetails?: { reasoningTokens?: number };
  raw?: Record<string, unknown>;
}): number {
  const direct = usage.outputTokenDetails?.reasoningTokens;
  if (typeof direct === 'number' && Number.isFinite(direct)) return Math.max(0, direct);
  const raw = usage.raw;
  if (raw === undefined) return 0;
  const nested = raw.completion_tokens_details as Record<string, unknown> | undefined;
  const candidates = [nested?.reasoning_tokens, raw.reasoning_tokens];
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) return Math.max(0, candidate);
  }
  return 0;
}
