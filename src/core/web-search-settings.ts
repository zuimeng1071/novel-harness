/** 独立于对话模型连接的 DeepSeek 联网搜索配置。 */
export interface WebSearchSettings {
  apiKey: string;
  baseUrl: string;
  /** 插件开关；空 Key 时归一化必为 false（缺 Key 不可能真正启用）。 */
  enabled: boolean;
}

/** 配置快照或读取函数；工具执行时通过它读取当前配置，以感知会话中途清空 Key。 */
export type WebSearchSettingsSource = WebSearchSettings | (() => WebSearchSettings);

export const DEFAULT_WEB_SEARCH_BASE_URL = 'https://api.deepseek.com';
export const WEB_SEARCH_PLUGIN_ID = 'web-search';

/** 粘贴完整工具地址时裁回基础网关地址；保留自定义路径前缀。 */
const TOOL_SUFFIX_PATTERN = /\/v1\/tools(?:\/(?:search|fetch))?$/i;
const DEEPSEEK_V1_SUFFIX_PATTERN = /\/v1$/i;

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
  if (parsed.hostname === '') {
    throw new Error('Base URL 必须包含主机名');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('Base URL 不能包含账号或密码');
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    throw new Error('Base URL 不能包含查询参数或锚点');
  }
  return parsed;
}

/** 校验联网搜索 Base URL；空串回落官方默认值，视为合法；非法时返回可读错误。 */
export function validateWebSearchBaseUrl(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === '') return null;
  try {
    parseHttpUrl(trimmed);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * 规范化联网搜索 Base URL：空串回落官方默认值；去掉末尾斜杠与粘贴进来的
 * /v1/tools、/v1/tools/search、/v1/tools/fetch（以及末尾的 /v1），只保留基础地址。
 * 非法地址、非 http/https、带账号密码时会抛出带原因的 Error。
 */
export function normalizeWebSearchBaseUrl(input: string): string {
  const trimmed = input.trim();
  if (trimmed === '') return DEFAULT_WEB_SEARCH_BASE_URL;
  const parsed = parseHttpUrl(trimmed);
  let path = parsed.pathname.replace(/\/+$/g, '');
  path = path.replace(TOOL_SUFFIX_PATTERN, '');
  path = path.replace(DEEPSEEK_V1_SUFFIX_PATTERN, '');
  if (path === '/') path = '';
  return `${parsed.origin}${path}`;
}

/**
 * 容错读取已落盘配置：Key 去空白，地址非法时回落默认值，不因坏数据阻断启动。
 * `enabled` 缺失（旧版数据）时按 Key 是否非空推断；空 Key 永远归为未启用。
 */
export function normalizeWebSearchSettings(raw: unknown): WebSearchSettings {
  const record = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<WebSearchSettings>;
  const apiKey = typeof record.apiKey === 'string' ? record.apiKey.trim() : '';
  let baseUrl = DEFAULT_WEB_SEARCH_BASE_URL;
  if (typeof record.baseUrl === 'string') {
    try {
      baseUrl = normalizeWebSearchBaseUrl(record.baseUrl);
    } catch {
      baseUrl = DEFAULT_WEB_SEARCH_BASE_URL;
    }
  }
  const requestedEnabled = typeof record.enabled === 'boolean' ? record.enabled : apiKey !== '';
  return { apiKey, baseUrl, enabled: requestedEnabled && apiKey !== '' };
}

/** 联网搜索实际启用要求插件开关打开且 Key 非空；Base URL 总有默认值。 */
export function isWebSearchEnabled(
  settings: Pick<WebSearchSettings, 'apiKey' | 'enabled'> | null | undefined,
): boolean {
  return (
    settings?.enabled === true &&
    typeof settings.apiKey === 'string' &&
    settings.apiKey.trim() !== ''
  );
}
