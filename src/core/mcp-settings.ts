import { newId } from './ids.js';

export type McpTransport = 'http';

export interface McpServerConfig {
  id: string;
  name: string;
  enabled: boolean;
  transport: McpTransport;
  url: string;
  /** 可选自定义请求头，JSON 对象且值均为字符串（例如 Authorization）。 */
  headersJson: string;
  /** 不开放给模型的工具名；其余工具在服务器启用时全部可用。 */
  disabledTools: string[];
}

export interface McpSettings {
  servers: McpServerConfig[];
}

export const MCP_SETTINGS_STORAGE_KEY = 'mcp';
export const MCP_SERVER_MAX_COUNT = 20;
export const MCP_SERVER_NAME_MAX_CHARS = 40;
export const MCP_SERVER_URL_MAX_CHARS = 2_000;
export const MCP_SERVER_HEADERS_MAX_CHARS = 4_000;
export const MCP_PROTOCOL_VERSION = '2025-06-18';
export const MCP_DEFAULT_TIMEOUT_MS = 25_000;
export const MCP_TOOL_TIMEOUT_MS = 60_000;
export const MCP_TOOL_OUTPUT_MAX_CHARS = 12_000;
export const MCP_DISABLED_TOOLS_MAX_COUNT = 200;
const MCP_HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

export function defaultMcpSettings(): McpSettings {
  return { servers: [] };
}

function normalizeServer(raw: unknown, index: number): McpServerConfig | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const record = raw as Partial<McpServerConfig>;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const url = typeof record.url === 'string' ? record.url.trim() : '';
  const id = typeof record.id === 'string' && record.id.trim() !== '' ? record.id.trim() : `mcp-server-${index + 1}`;
  const headersJson = typeof record.headersJson === 'string' ? record.headersJson.trim() : '';
  return {
    id,
    name: name === '' ? `MCP 服务器 ${index + 1}` : name,
    enabled: record.enabled === true,
    transport: 'http',
    url,
    headersJson,
    disabledTools: Array.isArray(record.disabledTools)
      ? Array.from(new Set(record.disabledTools.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim()))).slice(0, MCP_DISABLED_TOOLS_MAX_COUNT)
      : [],
  };
}

/** 容错读取已落盘配置；保留非法 URL 文本供设置页校验修改，不因坏数据阻断启动。 */
export function normalizeMcpSettings(raw: unknown): McpSettings {
  const record = (typeof raw === 'object' && raw !== null ? raw : {}) as { servers?: unknown };
  if (!Array.isArray(record.servers)) return defaultMcpSettings();
  const usedIds = new Set<string>();
  const servers: McpServerConfig[] = [];
  for (const [index, item] of record.servers.entries()) {
    const server = normalizeServer(item, index);
    if (server === null) continue;
    let id = server.id;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${server.id}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
    servers.push({ ...server, id });
    if (servers.length >= MCP_SERVER_MAX_COUNT) break;
  }
  return { servers };
}

export function parseMcpHeaders(headersJson: string): Record<string, string> {
  const trimmed = headersJson.trim();
  if (trimmed === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('自定义请求头必须是合法 JSON 对象，例如 {"Authorization":"Bearer ..."}');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('自定义请求头必须是 JSON 对象');
  }
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    const name = key.trim();
    if (name === '') throw new Error('自定义请求头名称不能为空');
    if (!MCP_HEADER_NAME_PATTERN.test(name)) {
      throw new Error(`自定义请求头名称「${name}」不合法，只能包含 HTTP 头字段允许的字符`);
    }
    if (typeof value !== 'string') throw new Error(`自定义请求头「${key}」的值必须是字符串`);
    if (/[\u0000-\u0008\u000A-\u001F\u007F]/.test(value)) {
      throw new Error(`自定义请求头「${name}」的值不能包含控制字符或换行符`);
    }
    headers[name] = value;
  }
  return headers;
}

export function validateMcpServerUrl(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === '') return 'MCP 服务器地址不能为空';
  if (trimmed.length > MCP_SERVER_URL_MAX_CHARS) return `服务器地址最多 ${MCP_SERVER_URL_MAX_CHARS} 字`;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '服务器地址必须是 http:// 或 https:// 开头的完整地址';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '服务器地址只支持 http:// 或 https://';
  }
  if (parsed.hostname === '') return '服务器地址必须包含主机名';
  if (parsed.username !== '' || parsed.password !== '') return '服务器地址不能包含账号或密码，请改用请求头';
  return null;
}

export function validateMcpServer(server: McpServerConfig): string | null {
  const name = server.name.trim();
  if (name === '') return '名称不能为空';
  if (name.length > MCP_SERVER_NAME_MAX_CHARS) return `名称最多 ${MCP_SERVER_NAME_MAX_CHARS} 字`;
  const urlError = validateMcpServerUrl(server.url);
  if (urlError !== null) return urlError;
  if (server.headersJson.length > MCP_SERVER_HEADERS_MAX_CHARS) {
    return `自定义请求头最多 ${MCP_SERVER_HEADERS_MAX_CHARS} 字`;
  }
  if (server.disabledTools.length > MCP_DISABLED_TOOLS_MAX_COUNT) {
    return `停用工具最多记录 ${MCP_DISABLED_TOOLS_MAX_COUNT} 个`;
  }
  try {
    parseMcpHeaders(server.headersJson);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return null;
}

export function validateMcpSettings(settings: McpSettings): { message: string | null; serverId: string | null } {
  if (settings.servers.length > MCP_SERVER_MAX_COUNT) {
    return { message: `最多配置 ${MCP_SERVER_MAX_COUNT} 个 MCP 服务器`, serverId: null };
  }
  const names = new Set<string>();
  for (const server of settings.servers) {
    // 停用的服务器可留半成品草稿，不阻断保存；启用保存时会再严格校验。
    if (!server.enabled) continue;
    const error = validateMcpServer(server);
    if (error !== null) return { message: `「${server.name.trim() || '未命名服务器'}」：${error}`, serverId: server.id };
    const key = server.name.trim().toLowerCase();
    if (names.has(key)) {
      return { message: `服务器名称「${server.name.trim()}」重复，请改成不同名称`, serverId: server.id };
    }
    names.add(key);
  }
  return { message: null, serverId: null };
}

export function createMcpServerConfig(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: newId('mcp'),
    name: overrides.name ?? '',
    enabled: overrides.enabled ?? true,
    transport: 'http',
    url: overrides.url ?? '',
    headersJson: overrides.headersJson ?? '',
    disabledTools: overrides.disabledTools ?? [],
  };
}

export interface McpImportResult {
  servers: McpServerConfig[];
  skipped: string[];
}

function uniqueServerName(base: string, used: Set<string>): string {
  const raw = base.trim() || 'MCP 服务器';
  const withSuffix = (suffix: string): string => {
    const available = Math.max(1, MCP_SERVER_NAME_MAX_CHARS - Array.from(suffix).length);
    return `${Array.from(raw).slice(0, available).join('').trim()}${suffix}`;
  };
  const candidate = withSuffix('');
  if (!used.has(candidate.toLowerCase())) return candidate;
  let suffix = 2;
  while (used.has(withSuffix(` (${suffix})`).toLowerCase())) suffix += 1;
  return withSuffix(` (${suffix})`);
}

/**
 * 导入 Claude Desktop / Cursor 风格的 mcpServers JSON。
 * 当前支持带 url 的 Streamable HTTP 服务器；stdio（command）与旧版 SSE 会跳过并给出原因。
 */
export function parseMcpImport(text: string, existing: McpSettings = defaultMcpSettings()): McpImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('导入内容不是合法 JSON');
  }
  const root = (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? parsed
    : {}) as Record<string, unknown>;
  const rawServers = root.mcpServers !== undefined ? root.mcpServers : root;
  if (typeof rawServers !== 'object' || rawServers === null || Array.isArray(rawServers)) {
    throw new Error('未找到 mcpServers 对象；请粘贴形如 {"mcpServers":{"名称":{"url":"https://..."}}} 的配置');
  }
  const usedNames = new Set(existing.servers.map((server) => server.name.trim().toLowerCase()));
  const servers: McpServerConfig[] = [];
  const skipped: string[] = [];
  for (const [rawName, rawValue] of Object.entries(rawServers as Record<string, unknown>)) {
    if (existing.servers.length + servers.length >= MCP_SERVER_MAX_COUNT) {
      skipped.push(`已达到最多 ${MCP_SERVER_MAX_COUNT} 个服务器上限，其余未导入`);
      break;
    }
    const entry = (typeof rawValue === 'object' && rawValue !== null ? rawValue : {}) as Record<string, unknown>;
    const displayName = rawName.trim() || '未命名服务器';
    if (typeof entry.command === 'string' && entry.command.trim() !== '') {
      skipped.push(`${displayName}：暂不支持 stdio 本地命令（command），请改用该服务器的 Streamable HTTP 地址`);
      continue;
    }
    const transportType = typeof entry.type === 'string' ? entry.type.toLowerCase() : '';
    if (transportType === 'sse') {
      skipped.push(`${displayName}：暂不支持旧版 SSE 传输，请使用 Streamable HTTP 地址`);
      continue;
    }
    if (transportType !== '' && transportType !== 'http' && transportType !== 'streamable-http' && transportType !== 'streamablehttp') {
      skipped.push(`${displayName}：不支持的传输类型「${entry.type as string}」`);
      continue;
    }
    const url = typeof entry.url === 'string' ? entry.url.trim() : '';
    if (url === '') {
      skipped.push(`${displayName}：缺少 url`);
      continue;
    }
    let headersJson = '';
    if (entry.headers !== undefined) {
      if (typeof entry.headers !== 'object' || entry.headers === null || Array.isArray(entry.headers)) {
        skipped.push(`${displayName}：headers 必须是字符串键值对象`);
        continue;
      }
      const headers: Record<string, string> = {};
      let valid = true;
      for (const [key, value] of Object.entries(entry.headers as Record<string, unknown>)) {
        if (typeof value !== 'string') {
          valid = false;
          break;
        }
        headers[key] = value;
      }
      if (!valid) {
        skipped.push(`${displayName}：headers 的值必须都是字符串`);
        continue;
      }
      headersJson = Object.keys(headers).length === 0 ? '' : JSON.stringify(headers);
    }
    const server = createMcpServerConfig({
      name: uniqueServerName(displayName, usedNames),
      enabled: entry.disabled !== true,
      url,
      headersJson,
    });
    const error = validateMcpServer(server);
    if (error !== null) {
      skipped.push(`${displayName}：${error}`);
      continue;
    }
    usedNames.add(server.name.trim().toLowerCase());
    servers.push(server);
  }
  if (servers.length === 0 && skipped.length === 0) {
    throw new Error('没有可导入的 mcpServers 条目');
  }
  return { servers, skipped };
}

export function mcpServerDisplayName(server: McpServerConfig): string {
  return server.name.trim() || '未命名 MCP 服务器';
}
