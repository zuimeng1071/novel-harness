import {
  AUTO_COMPACT_THRESHOLD_PERCENT_OPTIONS,
  DEFAULT_AUTO_COMPACT_THRESHOLD_PERCENT,
  isAutoCompactThresholdPercent,
  normalizeAutoCompactThresholdPercent,
} from './context-config.js';

export interface GenerationPreferences {
  /** 是否在新一轮开始前自动压缩较长上下文。 */
  autoCompact: boolean;
  /** 自动压缩触发阈值：当前模型上下文窗口的占用百分比（预设 50/60/70/80/90，默认 60）。 */
  autoCompactThresholdPercent: number;
  /** 首包前失败后的自动重试次数（不含首次请求）。 */
  maxRetries: number;
}

export const DEFAULT_GENERATION_PREFERENCES: GenerationPreferences = {
  autoCompact: true,
  autoCompactThresholdPercent: DEFAULT_AUTO_COMPACT_THRESHOLD_PERCENT,
  maxRetries: 2,
};

export const GENERATION_PREFERENCE_LIMITS = {
  autoCompactThresholdPercent: { options: AUTO_COMPACT_THRESHOLD_PERCENT_OPTIONS },
  maxRetries: { min: 0, max: 4 },
} as const;

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const number = finiteNumber(value);
  if (number === null) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

/**
 * 归一化持久化/草稿：只保留新字段。
 * 旧版 maxSteps、contextWindowTokens、autoCompactThresholdChars 不再生效：
 * 前两者分别被移除与迁到模型配置，旧字符阈值统一改用默认 60%。
 */
export function normalizeGenerationPreferences(raw: unknown): GenerationPreferences {
  const source = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const limits = GENERATION_PREFERENCE_LIMITS;
  return {
    autoCompact: typeof source.autoCompact === 'boolean' ? source.autoCompact : DEFAULT_GENERATION_PREFERENCES.autoCompact,
    autoCompactThresholdPercent: normalizeAutoCompactThresholdPercent(source.autoCompactThresholdPercent),
    maxRetries: clampInt(
      source.maxRetries,
      DEFAULT_GENERATION_PREFERENCES.maxRetries,
      limits.maxRetries.min,
      limits.maxRetries.max,
    ),
  };
}

/** 保存前的严格校验：返回第一条可读错误；合法返回 null。 */
export function validateGenerationPreferences(preferences: GenerationPreferences): string | null {
  const limits = GENERATION_PREFERENCE_LIMITS;
  const retries = preferences.maxRetries;
  if (!Number.isFinite(retries) || !Number.isInteger(retries)) {
    return '自动重试次数必须是整数';
  }
  if (retries < limits.maxRetries.min || retries > limits.maxRetries.max) {
    return `自动重试次数需在 ${limits.maxRetries.min}–${limits.maxRetries.max} 之间`;
  }
  const thresholdPercent = preferences.autoCompactThresholdPercent;
  if (!Number.isFinite(thresholdPercent) || !Number.isInteger(thresholdPercent)) {
    return '自动压缩阈值必须是整数百分比';
  }
  if (!isAutoCompactThresholdPercent(thresholdPercent)) {
    return `自动压缩阈值需为 ${AUTO_COMPACT_THRESHOLD_PERCENT_OPTIONS.join(' / ')}% 之一（按上下文窗口占用计算）`;
  }
  return null;
}
