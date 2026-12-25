import {
  MCP_DEFAULT_TIMEOUT_MS,
  MCP_PROTOCOL_VERSION,
  MCP_TOOL_OUTPUT_MAX_CHARS,
  mcpServerDisplayName,
  parseMcpHeaders,
  validateMcpServer,
  type McpServerConfig,
} from './mcp-settings.js';
import { redactSecrets, summarizeExternalError } from './secret-redaction.js';

export interface McpToolDescriptor {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpServerInfo {
  name?: string;
  version?: string;
}

export interface McpDiscovery {
  tools: McpToolDescriptor[];
  serverInfo: McpServerInfo | null;
  protocolVersion: string;
}

export interface McpRequestOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface FormattedMcpResult {
  text: string;
  isError: boolean;
}

const MCP_TOOL_NAME_MAX_CHARS = 128;
const MAX_TOOL_PAGES = 20;

interface JsonRpcError {
  code?: number;
  message?: string;
}

interface JsonRpcResponse {
  id?: number | string | null;
  result?: unknown;
  error?: JsonRpcError;
}

function clip(text: string, maxChars: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  return `${chars.slice(0, maxChars).join('')}…`;
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error && error.name === 'AbortError') ||
    (typeof DOMException !== 'undefined' && error instanceof DOMException && error.name === 'AbortError')
  );
}

function mergeHeaders(
  custom: Record<string, string>,
  standard: Record<string, string>,
): Record<string, string> {
  const merged: Record<string, string> = { ...custom };
  for (const [name, value] of Object.entries(standard)) {
    for (const existing of Object.keys(merged)) {
      if (existing.toLowerCase() === name.toLowerCase()) delete merged[existing];
    }
    merged[name] = value;
  }
  return merged;
}

function describeHttpFailure(status: number, rawDetail: string, secrets: readonly string[]): string {
  let detail = rawDetail.trim();
  if (detail !== '') {
    try {
      const parsed = JSON.parse(detail) as { error?: { message?: unknown }; message?: unknown };
      if (typeof parsed.error?.message === 'string' && parsed.error.message.trim() !== '') {
        detail = parsed.error.message.trim();
      } else if (typeof parsed.message === 'string' && parsed.message.trim() !== '') {
        detail = parsed.message.trim();
      }
    } catch {
      // 非 JSON 错误正文直接截断展示。
    }
  }
  if (status === 401 || status === 403) return `MCP 服务器返回 ${status}：认证失败或无权限`;
  if (status === 404) return 'MCP 服务器返回 404：请检查 URL 是否为 Streamable HTTP 端点';
  const clipped = summarizeExternalError(detail, secrets, 200);
  return `MCP 服务器返回 ${status}${clipped === '' ? '' : `：${clipped}`}`;
}

function parseSseBlock(block: string): JsonRpcResponse[] {
  const dataLines: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
  }
  if (dataLines.length === 0) return [];
  const data = dataLines.join('\n').trim();
  if (data === '' || data === '[DONE]') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return [];
  }
  const candidates = Array.isArray(parsed) ? parsed : [parsed];
  return candidates.filter(
    (item): item is JsonRpcResponse => typeof item === 'object' && item !== null,
  );
}

async function readSseResponse(response: Response, requestId: number): Promise<JsonRpcResponse> {
  const reader = response.body?.getReader();
  if (reader === undefined) throw new Error('MCP 服务器返回了空 SSE 流');
  const decoder = new TextDecoder();
  let buffer = '';
  const checkBlocks = (): JsonRpcResponse | null => {
    let boundary = buffer.indexOf('\n\n');
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      for (const message of parseSseBlock(block)) {
        if (message.id === requestId && (message.result !== undefined || message.error !== undefined)) {
          return message;
        }
      }
      boundary = buffer.indexOf('\n\n');
    }
    return null;
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, '\n').replace(/\r(?!$)/g, '\n');
      const matched = checkBlocks();
      if (matched !== null) return matched;
    }
    buffer += decoder.decode();
    buffer = buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (buffer.trim() !== '') {
      for (const message of parseSseBlock(buffer)) {
        if (message.id === requestId && (message.result !== undefined || message.error !== undefined)) {
          return message;
        }
      }
    }
    throw new Error('MCP SSE 流在返回结果前结束');
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function pickJsonRpcResponse(parsed: unknown, requestId: number): JsonRpcResponse {
  const candidates = Array.isArray(parsed) ? parsed : [parsed];
  for (const item of candidates) {
    if (typeof item !== 'object' || item === null) continue;
    const message = item as JsonRpcResponse;
    if (message.id === requestId && (message.result !== undefined || message.error !== undefined)) {
      return message;
    }
  }
  throw new Error('MCP 响应与请求 id 不匹配或缺少 result');
}

function normalizeToolDescriptor(raw: unknown): McpToolDescriptor | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as { name?: unknown; description?: unknown; inputSchema?: unknown };
  if (typeof record.name !== 'string' || record.name.trim() === '') return null;
  const name = record.name.trim().slice(0, MCP_TOOL_NAME_MAX_CHARS);
  const description = typeof record.description === 'string' ? record.description.trim() : '';
  const inputSchema =
    typeof record.inputSchema === 'object' && record.inputSchema !== null && !Array.isArray(record.inputSchema)
      ? (record.inputSchema as Record<string, unknown>)
      : { type: 'object', properties: {} };
  return { name, description, inputSchema };
}

/** Streamable HTTP MCP 客户端：一次连接完成 initialize → initialized → 请求，调用方负责 close。 */
export class McpHttpConnection {
  private nextId = 1;
  private sessionId: string | null = null;
  private protocolVersion = MCP_PROTOCOL_VERSION;
  private protocolNegotiated = false;
  private initialized = false;

  constructor(
    private readonly server: McpServerConfig,
    private readonly options: McpRequestOptions = {},
  ) {}

  private buildHeaders(includeContentType: boolean): Record<string, string> {
    const custom = parseMcpHeaders(this.server.headersJson);
    return mergeHeaders(custom, {
      Accept: 'application/json, text/event-stream',
      ...(includeContentType ? { 'Content-Type': 'application/json' } : {}),
      ...(this.sessionId === null ? {} : { 'Mcp-Session-Id': this.sessionId }),
      ...(this.protocolNegotiated ? { 'MCP-Protocol-Version': this.protocolVersion } : {}),
    });
  }

  private secretValues(): string[] {
    try {
      return Object.values(parseMcpHeaders(this.server.headersJson));
    } catch {
      return [];
    }
  }

  private async exchange(
    method: string,
    params: unknown,
    notification: boolean,
    timeoutOverrideMs?: number,
  ): Promise<unknown> {
    const requestId = notification ? null : this.nextId++;
    const payload = {
      jsonrpc: '2.0',
      ...(requestId === null ? {} : { id: requestId }),
      method,
      ...(params === undefined ? {} : { params }),
    };
    const fetchImpl = this.options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    const controller = new AbortController();
    let timedOut = false;
    const timeoutMs = Math.max(1, timeoutOverrideMs ?? this.options.timeoutMs ?? MCP_DEFAULT_TIMEOUT_MS);
    const secrets = this.secretValues();
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onAbort = (): void => controller.abort();
    if (this.options.signal !== undefined) {
      if (this.options.signal.aborted) controller.abort();
      else this.options.signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const response = await fetchImpl(this.server.url, {
        method: 'POST',
        headers: this.buildHeaders(true),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const responseSession = response.headers.get('mcp-session-id');
      if (responseSession !== null && responseSession.trim() !== '') this.sessionId = responseSession.trim();
      if (notification) {
        if (!response.ok) {
          const detail = await response.text().catch(() => '');
          throw new Error(describeHttpFailure(response.status, detail, secrets));
        }
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(describeHttpFailure(response.status, detail, secrets));
      }
      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      let message: JsonRpcResponse;
      if (contentType.includes('text/event-stream')) {
        if (requestId === null) throw new Error('MCP 通知不应返回 SSE 响应');
        message = await readSseResponse(response, requestId);
      } else {
        const text = await response.text();
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new Error('MCP 服务器返回的不是合法 JSON');
        }
        if (requestId === null) return null;
        message = pickJsonRpcResponse(parsed, requestId);
      }
      if (message.error !== undefined) {
        const code = message.error.code ?? '未知';
        const detail = summarizeExternalError(message.error.message ?? '未知错误', secrets, 300);
        throw new Error(`MCP 错误（${String(code)}）：${detail}`);
      }
      return message.result;
    } catch (error) {
      if (timedOut) throw new Error(`MCP 请求超时（${Math.round(timeoutMs / 1000)} 秒）`);
      if (this.options.signal?.aborted === true && isAbortError(error)) throw new Error('MCP 请求已取消');
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(redactSecrets(message, secrets));
    } finally {
      clearTimeout(timer);
      this.options.signal?.removeEventListener('abort', onAbort);
    }
  }

  async initialize(): Promise<{ protocolVersion: string; serverInfo: McpServerInfo | null }> {
    if (this.initialized) {
      return { protocolVersion: this.protocolVersion, serverInfo: null };
    }
    const result = await this.exchange(
      'initialize',
      {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'novel-harness', version: '0.1.2' },
      },
      false,
    );
    if (typeof result !== 'object' || result === null) throw new Error('MCP 初始化响应格式无效');
    const record = result as { protocolVersion?: unknown; serverInfo?: unknown };
    if (typeof record.protocolVersion === 'string' && record.protocolVersion.trim() !== '') {
      this.protocolVersion = record.protocolVersion.trim();
    }
    this.protocolNegotiated = true;
    const info = (typeof record.serverInfo === 'object' && record.serverInfo !== null
      ? record.serverInfo
      : {}) as { name?: unknown; version?: unknown };
    const serverInfo: McpServerInfo | null =
      typeof info.name === 'string' || typeof info.version === 'string'
        ? {
            ...(typeof info.name === 'string' ? { name: info.name } : {}),
            ...(typeof info.version === 'string' ? { version: info.version } : {}),
          }
        : null;
    await this.exchange('notifications/initialized', undefined, true);
    this.initialized = true;
    return { protocolVersion: this.protocolVersion, serverInfo };
  }

  async listTools(): Promise<McpToolDescriptor[]> {
    await this.initialize();
    const tools: McpToolDescriptor[] = [];
    let cursor: string | undefined;
    let hasMore = false;
    for (let page = 0; page < MAX_TOOL_PAGES; page += 1) {
      const result = await this.exchange('tools/list', cursor === undefined ? {} : { cursor }, false);
      if (typeof result !== 'object' || result === null) throw new Error('MCP tools/list 响应格式无效');
      const record = result as { tools?: unknown; nextCursor?: unknown };
      if (Array.isArray(record.tools)) {
        for (const item of record.tools) {
          const descriptor = normalizeToolDescriptor(item);
          if (descriptor !== null) tools.push(descriptor);
        }
      }
      if (typeof record.nextCursor === 'string' && record.nextCursor.trim() !== '') {
        cursor = record.nextCursor;
        hasMore = true;
      } else {
        hasMore = false;
        break;
      }
    }
    if (hasMore) {
      throw new Error(`MCP 工具列表超过 ${MAX_TOOL_PAGES} 页上限，已中止发现；请减少服务器工具数量`);
    }
    return tools;
  }

  async callTool(name: string, args: Record<string, unknown>, timeoutMs?: number): Promise<unknown> {
    await this.initialize();
    return this.exchange('tools/call', { name, arguments: args }, false, timeoutMs);
  }

  async close(): Promise<void> {
    if (this.sessionId === null) return;
    const sessionId = this.sessionId;
    this.sessionId = null;
    const fetchImpl = this.options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3_000);
    try {
      const custom = parseMcpHeaders(this.server.headersJson);
      const headers = mergeHeaders(custom, {
        'Mcp-Session-Id': sessionId,
        ...(this.protocolNegotiated ? { 'MCP-Protocol-Version': this.protocolVersion } : {}),
      });
      await fetchImpl(this.server.url, {
        method: 'DELETE',
        headers,
        signal: controller.signal,
      });
    } catch {
      // 关闭会话是尽力而为；部分服务器不支持 DELETE，不应影响已取得的结果。
    } finally {
      clearTimeout(timer);
    }
  }
}

/** 连接 MCP 服务器并读取工具列表。 */
export async function discoverMcpServer(
  server: McpServerConfig,
  options: McpRequestOptions = {},
): Promise<McpDiscovery> {
  const error = validateMcpServer(server);
  if (error !== null) throw new Error(`${mcpServerDisplayName(server)}：${error}`);
  const connection = new McpHttpConnection(server, options);
  try {
    const initialized = await connection.initialize();
    const tools = await connection.listTools();
    return {
      tools,
      serverInfo: initialized.serverInfo,
      protocolVersion: initialized.protocolVersion,
    };
  } finally {
    await connection.close();
  }
}

/** 调用某个 MCP 工具并返回原始 CallToolResult；网络/协议错误直接抛出。 */
export async function callMcpServerTool(
  server: McpServerConfig,
  toolName: string,
  args: Record<string, unknown>,
  options: McpRequestOptions = {},
): Promise<unknown> {
  const connection = new McpHttpConnection(server, options);
  try {
    return await connection.callTool(toolName, args);
  } finally {
    await connection.close();
  }
}

/** 把 MCP CallToolResult 转成给模型的文本；图片/二进制资源只描述不内联。 */
export function formatMcpToolResult(raw: unknown): FormattedMcpResult {
  const record = (typeof raw === 'object' && raw !== null ? raw : {}) as {
    content?: unknown;
    structuredContent?: unknown;
    isError?: unknown;
  };
  const isError = record.isError === true;
  const parts: string[] = [];
  if (Array.isArray(record.content)) {
    for (const item of record.content) {
      if (typeof item !== 'object' || item === null) continue;
      const block = item as Record<string, unknown>;
      const type = typeof block.type === 'string' ? block.type : '';
      if (type === 'text' && typeof block.text === 'string') {
        parts.push(block.text);
      } else if (type === 'image' || type === 'audio') {
        const mime = typeof block.mimeType === 'string' ? block.mimeType : '未知类型';
        const data = typeof block.data === 'string' ? block.data : '';
        parts.push(`[${type === 'image' ? '图片' : '音频'}：${mime}，${data.length} 字符 base64 未展示]`);
      } else if (type === 'resource') {
        const resource = (typeof block.resource === 'object' && block.resource !== null
          ? block.resource
          : {}) as Record<string, unknown>;
        const uri = typeof resource.uri === 'string' ? resource.uri : '未知 URI';
        if (typeof resource.text === 'string') parts.push(`[资源 ${uri}]\n${resource.text}`);
        else {
          const mime = typeof resource.mimeType === 'string' ? resource.mimeType : '未知类型';
          parts.push(`[资源 ${uri}（${mime}，二进制内容未展示）]`);
        }
      } else if (type === 'resource_link') {
        const uri = typeof block.uri === 'string' ? block.uri : '未知 URI';
        const name = typeof block.name === 'string' ? `${block.name} ` : '';
        const desc = typeof block.description === 'string' ? `：${block.description}` : '';
        parts.push(`[资源链接 ${name}${uri}${desc}]`);
      } else {
        parts.push(`[${type || '未知类型'} 内容] ${clip(JSON.stringify(block), 400)}`);
      }
    }
  }
  if (parts.length === 0 && record.structuredContent !== undefined) {
    try {
      parts.push(JSON.stringify(record.structuredContent, null, 2));
    } catch {
      parts.push(String(record.structuredContent));
    }
  }
  const text = parts.length === 0 ? '（MCP 工具没有返回文本内容）' : parts.join('\n\n');
  const chars = Array.from(text);
  if (chars.length <= MCP_TOOL_OUTPUT_MAX_CHARS) return { text, isError };
  return {
    text: `${chars.slice(0, MCP_TOOL_OUTPUT_MAX_CHARS).join('')}\n……（MCP 工具输出过长，已截断；原始 ${chars.length} 字符）`,
    isError,
  };
}
