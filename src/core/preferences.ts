export interface GenerationPreferences {
  /** 是否在新一轮开始前自动压缩较长上下文。 */
  autoCompact: boolean;
  /** 自动压缩触发阈值（模型可见历史字符数，粗估）。 */
  autoCompactThresholdChars: number;
  /** 一轮回复中最多经过的模型/工具步骤数。 */
  maxSteps: number;
  /** 首包前失败后的自动重试次数（不含首次请求）。 */
  maxRetries: number;
  /** 用于底部「上下文」占用百分比估算的上下文窗口（tokens）。 */
  contextWindowTokens: number;
}

export const DEFAULT_GENERATION_PREFERENCES: GenerationPreferences = {
  autoCompact: true,
  autoCompactThresholdChars: 40_000,
  maxSteps: 8,
  maxRetries: 2,
  contextWindowTokens: 128_000,
};

export const GENERATION_PREFERENCE_LIMITS = {
  // 必须高于自动压缩保留的最近原文预算（AUTO_KEEP_RECENT_CHARS = 14,000）。
  autoCompactThresholdChars: { min: 16_000, max: 400_000 },
  maxSteps: { min: 1, max: 24 },
  maxRetries: { min: 0, max: 4 },
  contextWindowTokens: { min: 8_000, max: 2_000_000 },
} as const;

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const number = finiteNumber(value);
  if (number === null) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

/** 归一化持久化/草稿；缺省/非法字段回退默认值并夹在安全范围内。 */
export function normalizeGenerationPreferences(raw: unknown): GenerationPreferences {
  const source = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const limits = GENERATION_PREFERENCE_LIMITS;
  return {
    autoCompact: typeof source.autoCompact === 'boolean' ? source.autoCompact : DEFAULT_GENERATION_PREFERENCES.autoCompact,
    autoCompactThresholdChars: clampInt(
      source.autoCompactThresholdChars,
      DEFAULT_GENERATION_PREFERENCES.autoCompactThresholdChars,
      limits.autoCompactThresholdChars.min,
      limits.autoCompactThresholdChars.max,
    ),
    maxSteps: clampInt(
      source.maxSteps,
      DEFAULT_GENERATION_PREFERENCES.maxSteps,
      limits.maxSteps.min,
      limits.maxSteps.max,
    ),
    maxRetries: clampInt(
      source.maxRetries,
      DEFAULT_GENERATION_PREFERENCES.maxRetries,
      limits.maxRetries.min,
      limits.maxRetries.max,
    ),
    contextWindowTokens: clampInt(
      source.contextWindowTokens,
      DEFAULT_GENERATION_PREFERENCES.contextWindowTokens,
      limits.contextWindowTokens.min,
      limits.contextWindowTokens.max,
    ),
  };
}

/** 保存前的严格校验：返回第一条可读错误；合法返回 null。 */
export function validateGenerationPreferences(preferences: GenerationPreferences): string | null {
  const limits = GENERATION_PREFERENCE_LIMITS;
  const fields: Array<{ label: string; value: number; min: number; max: number; integer: boolean }> = [
    {
      label: '自动压缩阈值',
      value: preferences.autoCompactThresholdChars,
      ...limits.autoCompactThresholdChars,
      integer: true,
    },
    { label: '单轮最大步骤', value: preferences.maxSteps, ...limits.maxSteps, integer: true },
    { label: '自动重试次数', value: preferences.maxRetries, ...limits.maxRetries, integer: true },
    { label: '上下文窗口', value: preferences.contextWindowTokens, ...limits.contextWindowTokens, integer: true },
  ];
  for (const field of fields) {
    if (!Number.isFinite(field.value) || (field.integer && !Number.isInteger(field.value))) {
      return `${field.label}必须是整数`;
    }
    if (field.value < field.min || field.value > field.max) {
      return `${field.label}需在 ${field.min.toLocaleString('en-US')}–${field.max.toLocaleString('en-US')} 之间`;
    }
  }
  return null;
}
