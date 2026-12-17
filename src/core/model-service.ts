import { endpointUrl, normalizeBaseUrl, parseCustomHeaders } from './model-http.js';
import {
  createOneShotAffinityKey,
  mergeSessionAffinityHeaders,
  sessionAffinityKey,
} from './session-affinity.js';

export interface EndpointConfig {
  baseUrl: string;
  apiKey: string;
  headersJson: string;
}

export interface ModelListResult {
  models: string[];
  latencyMs: number;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  method: 'models' | 'chat' | 'none';
  modelCount?: number;
  models?: string[];
  message: string;
}

export interface ModelServiceOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  /** 单次请求超时；测试连接回退到 chat 时允许调用方传更大值。 */
  timeoutMs?: number;
  now?: () => number;
  /** 会话亲和键；测试连接/模型列表不传时生成一次性键（仅发往需要的平台）。 */
  affinityKey?: string;
}

export class ModelCatalogHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ModelCatalogHttpError';
    this.status = status;
  }
}

const DEFAULT_TIMEOUT_MS = 15_000;
const CHAT_TEST_TIMEOUT_MS = 35_000;
const MAX_DETAIL_CHARS = 180;

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error && error.name === 'AbortError') ||
    (typeof DOMException !== 'undefined' && error instanceof DOMException && error.name === 'AbortError')
  );
}

function isSignalAborted(signal?: AbortSignal): boolean {
  return signal?.aborted === true;
}

function detailFromBody(text: string): string {
  const raw = text.trim();
  if (raw === '') return '';
  let detail = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: unknown } | string; message?: unknown; detail?: unknown };
    if (typeof parsed.error === 'string') detail = parsed.error;
    else if (typeof parsed.error?.message === 'string') detail = parsed.error.message;
    else if (typeof parsed.message === 'string') detail = parsed.message;
    else if (typeof parsed.detail === 'string') detail = parsed.detail;
  } catch {
    // 非 JSON 响应保留原始文本
  }
  const flattened = detail.replace(/\s+/g, ' ').trim();
  const chars = Array.from(flattened);
  return chars.length <= MAX_DETAIL_CHARS ? flattened : `${chars.slice(0, MAX_DETAIL_CHARS).join('')}…`;
}

/** 把 HTTP 失败变成对作者可读的错误（保留状态码，便于判断测试连接失败原因）。 */
export function describeModelHttpError(status: number, bodyText: string): ModelCatalogHttpError {
  if (status === 401) return new ModelCatalogHttpError(status, '连接失败（HTTP 401）：API Key 无效或缺失');
  if (status === 403) return new ModelCatalogHttpError(status, '连接失败（HTTP 403）：没有访问权限，或账户/额度不可用');
  if (status === 404) {
    return new ModelCatalogHttpError(status, '连接失败（HTTP 404）：接口不存在，请检查 Base URL（通常以 /v1 结尾）');
  }
  if (status === 429) return new ModelCatalogHttpError(status, '连接失败（HTTP 429）：请求过于频繁或额度不足');
  const detail = detailFromBody(bodyText);
  return new ModelCatalogHttpError(status, `连接失败（HTTP ${status}）${detail === '' ? '' : `：${detail}`}`);
}

function assertEndpoint(config: EndpointConfig): string {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  if (baseUrl === '') throw new Error('请先填写 Base URL');
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error('Base URL 必须是 http:// 或 https:// 开头的完整地址');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Base URL 只支持 http:// 或 https://');
  }
  return baseUrl;
}

/** 生成请求头：自定义头优先（含大小写不敏感覆盖亲和头）；没有显式 Authorization 时才加 Bearer API Key。 */
export function buildModelRequestHeaders(
  config: EndpointConfig,
  accept = 'application/json',
  affinityKey: string = createOneShotAffinityKey(),
): Record<string, string> {
  const custom = parseCustomHeaders(config.headersJson);
  const headers = mergeSessionAffinityHeaders(config.baseUrl, custom, sessionAffinityKey(affinityKey));
  let hasAuthorization = false;
  let hasAccept = false;
  for (const [name, value] of Object.entries(custom)) {
    headers[name] = value;
    if (name.toLowerCase() === 'authorization') hasAuthorization = true;
    if (name.toLowerCase() === 'accept') hasAccept = true;
  }
  if (!hasAccept) headers.Accept = accept;
  const apiKey = config.apiKey.trim();
  if (!hasAuthorization && apiKey !== '') headers.Authorization = `Bearer ${apiKey}`;
  return headers;
}

interface RawResponse {
  status: number;
  ok: boolean;
  text: string;
  latencyMs: number;
}

async function requestText(
  url: string,
  init: RequestInit,
  options: ModelServiceOptions,
  timeoutMs: number,
): Promise<RawResponse> {
  const now = options.now ?? Date.now;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onOuterAbort = (): void => controller.abort();
  if (options.signal !== undefined) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', onOuterAbort, { once: true });
  }
  const started = now();
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    const text = await response.text();
    return { status: response.status, ok: response.ok, text, latencyMs: Math.max(0, now() - started) };
  } catch (error) {
    if (timedOut) throw new Error(`请求超时（${Math.ceil(timeoutMs / 1000)} 秒），请检查网络或网关地址`);
    if (options.signal?.aborted === true || isAbortError(error)) {
      throw new DOMException('请求已取消', 'AbortError');
    }
    const message = error instanceof Error ? error.message : String(error);
    // 桌面/Android 原生桥在首块前把 HTTP 错误作为 fetch reject 抛出（"HTTP 401：..."），
    // 这里还原成带状态码的友好错误，让测试连接也能识别 404/405/501 后走 chat 回退。
    const httpMatch = /^HTTP\s+(\d{3})\s*[：:]?\s*([\s\S]*)$/.exec(message);
    if (httpMatch !== null) throw describeModelHttpError(Number(httpMatch[1]), httpMatch[2] ?? '');
    throw new Error(
      `无法连接到网关：${message}。请检查 Base URL、网络；浏览器直连还可能被 CORS 拦截，桌面端/Android 使用原生网络不受此限制`,
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onOuterAbort);
  }
}

/** 从 OpenAI 兼容 /models 响应里提取模型 id；支持 data[]、models[] 与字符串数组。 */
export function parseModelListResponse(bodyText: string): string[] {
  let payload: unknown;
  try {
    payload = JSON.parse(bodyText);
  } catch {
    throw new Error('模型列表不是合法 JSON；该网关可能不兼容 OpenAI /models 接口，可手动填写模型名');
  }
  const record = payload !== null && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  const rawList: unknown = Array.isArray(payload)
    ? payload
    : Array.isArray(record.data)
      ? record.data
      : Array.isArray(record.models)
        ? record.models
        : null;
  if (rawList === null) {
    throw new Error('模型列表响应格式无法识别（需要 OpenAI 兼容的 {data:[{id}]}；可手动填写模型名）');
  }
  const ids = new Set<string>();
  for (const entry of rawList as unknown[]) {
    if (typeof entry === 'string') {
      if (entry.trim() !== '') ids.add(entry.trim());
      continue;
    }
    if (entry === null || typeof entry !== 'object') continue;
    const item = entry as { id?: unknown; name?: unknown; model?: unknown };
    const id =
      typeof item.id === 'string'
        ? item.id.trim()
        : typeof item.name === 'string'
          ? item.name.trim()
          : typeof item.model === 'string'
            ? item.model.trim()
            : '';
    if (id !== '') ids.add(id);
  }
  return [...ids].sort((left, right) => left.localeCompare(right, 'en', { sensitivity: 'base', numeric: true }));
}

/** 拉取模型列表（GET {baseUrl}/models）。失败抛错，错误信息可直接显示给作者。 */
export async function fetchModelList(config: EndpointConfig, options: ModelServiceOptions = {}): Promise<ModelListResult> {
  const baseUrl = assertEndpoint(config);
  const headers = buildModelRequestHeaders(config, 'application/json', options.affinityKey ?? createOneShotAffinityKey());
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const response = await requestText(
    endpointUrl(baseUrl, 'models'),
    { method: 'GET', headers },
    options,
    timeoutMs,
  );
  if (!response.ok) throw describeModelHttpError(response.status, response.text);
  let models: string[];
  try {
    models = parseModelListResponse(response.text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(message);
  }
  return { models, latencyMs: response.latencyMs };
}

function successMessage(latencyMs: number, modelCount: number): string {
  const noun = modelCount === 0 ? '接口可连接，但列表里没有模型，可手动添加' : `发现 ${modelCount} 个模型`;
  return `连接成功 · ${latencyMs} ms · ${noun}`;
}

async function testChatCompletion(
  config: EndpointConfig,
  modelId: string,
  options: ModelServiceOptions,
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const baseUrl = assertEndpoint(config);
  const headers = buildModelRequestHeaders(config, 'application/json', options.affinityKey ?? createOneShotAffinityKey());
  const response = await requestText(
    endpointUrl(baseUrl, 'chat/completions'),
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: modelId,
        messages: [{ role: 'user', content: '请只回复 OK' }],
        stream: false,
      }),
    },
    options,
    options.timeoutMs ?? CHAT_TEST_TIMEOUT_MS,
  );
  if (!response.ok) return { ok: false, latencyMs: response.latencyMs, message: describeModelHttpError(response.status, response.text).message };
  let payload: unknown = null;
  try {
    payload = JSON.parse(response.text);
  } catch {
    payload = null;
  }
  if (payload !== null && typeof payload === 'object' && 'error' in payload && (payload as { error?: unknown }).error) {
    const detail = detailFromBody(response.text);
    return { ok: false, latencyMs: response.latencyMs, message: `网关返回错误${detail === '' ? '' : `：${detail}`}` };
  }
  return {
    ok: true,
    latencyMs: response.latencyMs,
    message: `连接成功 · ${response.latencyMs} ms · 模型 ${modelId} 已响应（该网关不支持 /models，未能列出其他模型）`,
  };
}

/**
 * 测试连接：优先 GET /models（不消耗生成额度）；只有网关明确不支持 /models
 * （404/405/501）且给了模型名时，才发一条极短的非流式 chat 请求验证模型是否真的可用。
 * 401/403/429/网络异常直接返回失败，不掩盖认证或网络问题。
 */
export async function testModelConnection(
  config: EndpointConfig,
  options: ModelServiceOptions & { modelId?: string | null } = {},
): Promise<ConnectionTestResult> {
  const affinityKey = options.affinityKey ?? createOneShotAffinityKey();
  const requestOptions: ModelServiceOptions = { ...options, affinityKey };
  let modelListResult: ModelListResult | null = null;
  try {
    modelListResult = await fetchModelList(config, requestOptions);
  } catch (error) {
    if (isSignalAborted(options.signal) || isAbortError(error)) throw error;
    const canFallback =
      error instanceof ModelCatalogHttpError &&
      (error.status === 404 || error.status === 405 || error.status === 501);
    if (!canFallback) {
      return {
        ok: false,
        latencyMs: 0,
        method: 'none',
        message: error instanceof Error ? error.message : String(error),
      };
    }
    const modelId = options.modelId?.trim() ?? '';
    if (modelId === '') {
      return {
        ok: false,
        latencyMs: 0,
        method: 'none',
        message: `${error.message}；该网关可能不支持 /models，请先填写或添加一个模型名后再测试`,
      };
    }
    try {
      const chat = await testChatCompletion(config, modelId, requestOptions);
      return {
        ok: chat.ok,
        latencyMs: chat.latencyMs,
        method: 'chat',
        message: chat.message,
      };
    } catch (chatError) {
      if (isSignalAborted(options.signal) || isAbortError(chatError)) throw chatError;
      return {
        ok: false,
        latencyMs: 0,
        method: 'none',
        message: chatError instanceof Error ? chatError.message : String(chatError),
      };
    }
  }
  return {
    ok: true,
    latencyMs: modelListResult.latencyMs,
    method: 'models',
    modelCount: modelListResult.models.length,
    models: modelListResult.models,
    message: successMessage(modelListResult.latencyMs, modelListResult.models.length),
  };
}
