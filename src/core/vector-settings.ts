export type VectorProvider = 'local' | 'api';

export interface VectorSearchSettings {
  enabled: boolean;
  provider: VectorProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  chapterThreshold: number;
  entityThreshold: number;
}

export type VectorSearchSettingsSource = VectorSearchSettings | (() => VectorSearchSettings);

export function resolveVectorSettings(
  source: VectorSearchSettingsSource | null | undefined,
): VectorSearchSettings {
  return normalizeVectorSettings(typeof source === 'function' ? source() : source);
}

export const VECTOR_PLUGIN_ID = 'vector-search';
export const DEFAULT_VECTOR_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_VECTOR_MODEL = 'text-embedding-3-small';
export const VECTOR_THRESHOLD_MIN = 0.5;
export const VECTOR_THRESHOLD_MAX = 0.99;
export const DEFAULT_VECTOR_CHAPTER_THRESHOLD = 0.82;
export const DEFAULT_VECTOR_ENTITY_THRESHOLD = 0.86;
export const LOCAL_EMBEDDING_DIMS = 256;

const EMBEDDINGS_SUFFIX_PATTERN = /\/embeddings(?:\/?)$/i;

function parseHttpUrl(input: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    throw new Error('Base URL 必须是 http:// 或 https:// 开头的完整地址');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Base URL 只支持 http:// 或 https://');
  }
  if (parsed.hostname === '') throw new Error('Base URL 必须包含主机名');
  if (parsed.username !== '' || parsed.password !== '') throw new Error('Base URL 不能包含账号或密码');
  if (parsed.search !== '' || parsed.hash !== '') throw new Error('Base URL 不能包含查询参数或锚点');
  return parsed;
}

/** 空串回落默认地址；粘贴完整 /embeddings 地址时裁回基础网关地址。 */
export function normalizeVectorBaseUrl(input: string): string {
  const trimmed = input.trim();
  if (trimmed === '') return DEFAULT_VECTOR_BASE_URL;
  const parsed = parseHttpUrl(trimmed);
  let path = parsed.pathname.replace(/\/+$/g, '').replace(EMBEDDINGS_SUFFIX_PATTERN, '');
  if (path === '/') path = '';
  return `${parsed.origin}${path}`;
}

export function validateVectorBaseUrl(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === '') return null;
  try {
    parseHttpUrl(trimmed);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function normalizeThreshold(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const clamped = Math.min(VECTOR_THRESHOLD_MAX, Math.max(VECTOR_THRESHOLD_MIN, value));
  return Math.round(clamped * 100) / 100;
}

export function normalizeVectorSettings(raw: unknown): VectorSearchSettings {
  const record = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<VectorSearchSettings>;
  const provider: VectorProvider = record.provider === 'api' ? 'api' : 'local';
  const apiKey = typeof record.apiKey === 'string' ? record.apiKey.trim() : '';
  const model = typeof record.model === 'string' && record.model.trim() !== ''
    ? record.model.trim()
    : DEFAULT_VECTOR_MODEL;
  let baseUrl = DEFAULT_VECTOR_BASE_URL;
  if (typeof record.baseUrl === 'string') {
    try {
      baseUrl = normalizeVectorBaseUrl(record.baseUrl);
    } catch {
      baseUrl = DEFAULT_VECTOR_BASE_URL;
    }
  }
  return {
    enabled: record.enabled === true,
    provider,
    baseUrl,
    apiKey,
    model,
    chapterThreshold: normalizeThreshold(record.chapterThreshold, DEFAULT_VECTOR_CHAPTER_THRESHOLD),
    entityThreshold: normalizeThreshold(record.entityThreshold, DEFAULT_VECTOR_ENTITY_THRESHOLD),
  };
}

/** 嵌入配置是否可用（不看总开关）；供连接测试与嵌入客户端复用。 */
export function isVectorConfigured(settings: Partial<VectorSearchSettings> | null | undefined): boolean {
  if (settings === null || settings === undefined) return false;
  if (settings.provider === 'local') return true;
  return (
    settings.provider === 'api' &&
    typeof settings.apiKey === 'string' &&
    settings.apiKey.trim() !== '' &&
    typeof settings.baseUrl === 'string' &&
    settings.baseUrl.trim() !== '' &&
    typeof settings.model === 'string' &&
    settings.model.trim() !== ''
  );
}

export function isVectorEnabled(settings: Partial<VectorSearchSettings> | null | undefined): boolean {
  return settings?.enabled === true && isVectorConfigured(settings);
}

export function validateVectorSettings(settings: VectorSearchSettings): string | null {
  if (settings.provider === 'api') {
    const baseError = validateVectorBaseUrl(settings.baseUrl);
    if (baseError !== null) return baseError;
    if (settings.model.trim() === '') return 'API 模式需要填写嵌入模型名';
  }
  for (const [label, value] of [
    ['章节查重阈值', settings.chapterThreshold],
    ['设定查重阈值', settings.entityThreshold],
  ] as const) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < VECTOR_THRESHOLD_MIN || value > VECTOR_THRESHOLD_MAX) {
      return `${label}需在 ${VECTOR_THRESHOLD_MIN}–${VECTOR_THRESHOLD_MAX} 之间`;
    }
  }
  return null;
}

/** 连接测试前置校验：保留原始 Base URL 错误，避免归一化把非法地址回落到默认端点。 */
export function vectorConnectionConfigIssue(settings: VectorSearchSettings): string | null {
  if (settings.provider === 'local') return null;
  const baseError = validateVectorBaseUrl(settings.baseUrl);
  if (baseError !== null) return baseError;
  if (settings.apiKey.trim() === '') return '请先填写 API Key。';
  if (settings.model.trim() === '') return 'API 模式需要填写嵌入模型名。';
  return null;
}

/** 向量空间指纹：同指纹的索引记录才可复用，缺失或变更时重算该作品的向量。 */
export function vectorConfigKey(settings: VectorSearchSettings): string {
  if (settings.provider === 'local') return `local:v1:${LOCAL_EMBEDDING_DIMS}`;
  return `api:${normalizeVectorBaseUrl(settings.baseUrl)}:${settings.model.trim()}`;
}
