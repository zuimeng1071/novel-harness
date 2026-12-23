/**
 * 上下文窗口与自动压缩阈值的唯一真相源。
 * 窗口按模型保存（单位 tokens）；自动压缩阈值按“占当前模型窗口的百分比”保存，
 * 不再让用户直接输入字符数。
 */

export const DEFAULT_CONTEXT_WINDOW_TOKENS = 128_000;
export const CONTEXT_WINDOW_MIN_TOKENS = 8_000;
export const CONTEXT_WINDOW_MAX_TOKENS = 2_000_000;
/** 模型设置里的上下文窗口档位；kilo 为“K tokens”数值，tokens = kilo × 1000。 */
export const CONTEXT_WINDOW_PRESET_OPTIONS: ReadonlyArray<{ kilo: number; label: string; tokens: number }> = [
  { kilo: 32, label: '32K', tokens: 32_000 },
  { kilo: 64, label: '64K', tokens: 64_000 },
  { kilo: 128, label: '128K', tokens: 128_000 },
  { kilo: 256, label: '256K', tokens: 256_000 },
  { kilo: 512, label: '512K', tokens: 512_000 },
  { kilo: 1000, label: '1M', tokens: 1_000_000 },
];

export const AUTO_COMPACT_THRESHOLD_PERCENT_OPTIONS = [50, 60, 70, 80, 90] as const;
export const DEFAULT_AUTO_COMPACT_THRESHOLD_PERCENT = 60;

/** 中文写作场景的粗估系数（约 0.6 token/汉字），用于占用与阈值估算，不用于计费。 */
export const TOKENS_PER_CHAR_ESTIMATE = 0.6;

/** 发送历史时为 system、工具 schema、动态工作区上下文与输出预留的 token 粗估。 */
export const SEND_RESERVED_TOKENS = 6_000;
/** 预留最多占阈值比例，避免小窗口被固定预留吃掉全部历史预算。 */
export const SEND_RESERVED_MAX_RATIO = 0.25;
/** 任何窗口下至少为最近历史保留的 token 粗估。 */
export const SEND_HISTORY_MIN_TOKENS = 1_000;

/** 规范化上下文窗口 tokens：非有限/非正数回退 fallback，并夹在 8K–2M 之间取整。 */
export function normalizeContextWindowTokens(
  value: unknown,
  fallback: number = DEFAULT_CONTEXT_WINDOW_TOKENS,
): number {
  const safeFallback =
    typeof fallback === 'number' && Number.isFinite(fallback) && fallback > 0
      ? fallback
      : DEFAULT_CONTEXT_WINDOW_TOKENS;
  const raw = typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : safeFallback;
  return Math.min(CONTEXT_WINDOW_MAX_TOKENS, Math.max(CONTEXT_WINDOW_MIN_TOKENS, Math.round(raw)));
}

/** tokens → K tokens（保留两位小数，供输入框回显）。 */
export function tokensToKiloTokens(tokens: number): number {
  return Math.round((tokens / 1000) * 100) / 100;
}

/** K tokens → tokens（四舍五入到整数 token）。 */
export function kiloTokensToTokens(kiloTokens: number): number {
  return Math.round(kiloTokens * 1000);
}

/** 展示用缩写：128000 → 128K，1000000 → 1M，12800 → 12.8K。 */
export function formatContextWindowLabel(tokens: number): string {
  const normalized = normalizeContextWindowTokens(tokens);
  if (normalized % 1_000_000 === 0) return `${normalized / 1_000_000}M`;
  const kilo = normalized / 1000;
  return `${Number.isInteger(kilo) ? kilo : Number(kilo.toFixed(2))}K`;
}

/** 读取旧版全局偏好里的 contextWindowTokens（只用于迁移到模型配置）。 */
export function readLegacyContextWindowTokens(rawPreferences: unknown): number | undefined {
  if (rawPreferences === null || typeof rawPreferences !== 'object') return undefined;
  const raw = (rawPreferences as { contextWindowTokens?: unknown }).contextWindowTokens;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return undefined;
  return normalizeContextWindowTokens(raw);
}

/** 规范化自动压缩百分比：只接受预设档位，非法值回退默认 60%。 */
export function normalizeAutoCompactThresholdPercent(value: unknown): number {
  if (typeof value === 'number' && (AUTO_COMPACT_THRESHOLD_PERCENT_OPTIONS as readonly number[]).includes(value)) {
    return value;
  }
  return DEFAULT_AUTO_COMPACT_THRESHOLD_PERCENT;
}

/** 是否为本应用提供的自动压缩百分比档位（供保存前校验）。 */
export function isAutoCompactThresholdPercent(value: number): boolean {
  return Number.isInteger(value) && (AUTO_COMPACT_THRESHOLD_PERCENT_OPTIONS as readonly number[]).includes(value);
}

/** 把字符数粗估为 tokens（与底部上下文占用估算共用同一系数）。 */
export function estimateTokensFromChars(chars: number): number {
  return Math.ceil(Math.max(0, chars) * TOKENS_PER_CHAR_ESTIMATE);
}

/** 把 token 上限反向换算成用于分页读取的字符预算（向上取整，避免刚好读少）。 */
export function estimatedCharsForTokens(tokens: number): number {
  return Math.ceil(Math.max(0, tokens) / TOKENS_PER_CHAR_ESTIMATE);
}

/** 当前模型窗口与百分比对应的自动压缩触发 tokens。 */
export function autoCompactThresholdTokens(windowTokens: number, thresholdPercent: number): number {
  const window = normalizeContextWindowTokens(windowTokens);
  const percent = normalizeAutoCompactThresholdPercent(thresholdPercent);
  return Math.max(1, Math.floor((window * percent) / 100));
}

/**
 * 发送历史可用的 token 预算：窗口 × 阈值百分比，再预留 system/工具/动态上下文/输出。
 * 小窗口时预留最多占阈值 25%；大窗口时预留封顶 SEND_RESERVED_TOKENS，历史随窗口增长。
 */
export function sendHistoryTokensBudget(windowTokens: number, thresholdPercent: number): number {
  const thresholdTokens = autoCompactThresholdTokens(windowTokens, thresholdPercent);
  const reserve = Math.min(SEND_RESERVED_TOKENS, Math.floor(thresholdTokens * SEND_RESERVED_MAX_RATIO));
  return Math.max(SEND_HISTORY_MIN_TOKENS, thresholdTokens - reserve);
}

/** 发送历史可用的字符预算（与 token 粗估系数互换，供分页读取与 trimMessagesForModel 使用）。 */
export function sendHistoryCharBudget(windowTokens: number, thresholdPercent: number): number {
  return estimatedCharsForTokens(sendHistoryTokensBudget(windowTokens, thresholdPercent));
}
