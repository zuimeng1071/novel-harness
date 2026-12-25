export interface StreamRequest {
  id: string;
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

export interface DesktopBridge {
  startStream(request: StreamRequest): void;
  cancelStream(id: string): void;
  onChunk(callback: (id: string, text: string) => void): () => void;
  onDone(callback: (id: string) => void): () => void;
  onError(callback: (id: string, message: string) => void): () => void;
  /** 通用缓冲请求（MCP/嵌入等非模型流式接口）：保留真实状态码、响应头与正文。 */
  requestText?(request: DesktopRequest): Promise<DesktopResponse>;
}

export interface DesktopRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

export interface DesktopResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
}

/** Android 原生桥注入到 window 的对象（见 android 工程里的 NativeStreamBridge）。 */
export interface AndroidBridge {
  start(id: string, url: string, method: string, headersJson: string, body: string): void;
  cancel(id: string): void;
  request?(requestId: string, url: string, method: string, headersJson: string, body: string): void;
}

interface ActiveStream {
  pushBytes(bytes: Uint8Array): void;
  finish(): void;
  fail(error: Error): void;
}

export function extractRequest(input: RequestInfo | URL, init?: RequestInit): Omit<StreamRequest, 'id'> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const headers = Object.fromEntries(new Headers(init?.headers).entries());
  let body = '';
  if (typeof init?.body === 'string') {
    body = init.body;
  } else if (init?.body instanceof Uint8Array) {
    body = new TextDecoder().decode(init.body);
  } else if (init?.body instanceof URLSearchParams) {
    body = init.body.toString();
    if (!Object.keys(headers).some((name) => name.toLowerCase() === 'content-type')) {
      headers['content-type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
    }
  } else if (init?.body !== undefined && init?.body !== null) {
    throw new Error('原生流桥只支持文本请求体');
  }
  return { url, method: init?.method ?? 'POST', headers, body };
}

function makeStreamFetch(options: {
  start: (request: StreamRequest) => void;
  cancel: (id: string) => void;
  subscribe: (handlers: {
    chunk: (id: string, bytes: Uint8Array) => void;
    done: (id: string) => void;
    error: (id: string, message: string) => void;
  }) => void;
  prefix: string;
}): typeof fetch {
  const active = new Map<string, ActiveStream>();
  let sequence = 0;
  let subscribed = false;

  const ensureSubscribed = (): void => {
    if (subscribed) return;
    subscribed = true;
    options.subscribe({
      chunk: (id, bytes) => active.get(id)?.pushBytes(bytes),
      done: (id) => active.get(id)?.finish(),
      error: (id, message) => active.get(id)?.fail(new Error(message)),
    });
  };

  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    ensureSubscribed();
    const signal = init?.signal ?? null;
    if (signal?.aborted === true) {
      throw new DOMException('请求已取消', 'AbortError');
    }
    const request = extractRequest(input, init);
    sequence += 1;
    const id = `${options.prefix}-${Date.now().toString(36)}-${sequence.toString(36)}`;

    return new Promise<Response>((resolve, reject) => {
      let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
      let stream: ReadableStream<Uint8Array>;
      let responseResolved = false;
      let finished = false;

      const cleanup = (): void => {
        active.delete(id);
        signal?.removeEventListener('abort', onAbort);
      };
      const resolveResponse = (): void => {
        if (responseResolved) return;
        responseResolved = true;
        resolve(
          new Response(stream, {
            status: 200,
            headers: { 'content-type': 'text/event-stream; charset=utf-8' },
          }),
        );
      };
      const abortError = (): DOMException => new DOMException('请求已取消', 'AbortError');
      const onAbort = (): void => {
        options.cancel(id);
        if (finished) return;
        finished = true;
        cleanup();
        if (!responseResolved) {
          responseResolved = true;
          reject(abortError());
          return;
        }
        try {
          controller?.error(abortError());
        } catch {
          // 流可能已关闭；保留取消结果即可
        }
      };
      const handle: ActiveStream = {
        pushBytes(bytes) {
          if (finished || controller === null || bytes.length === 0) return;
          controller.enqueue(bytes);
          // 首块到达后才把 Response 交给上层：此前的连接错误/HTTP 错误可以正常触发
          // fetch reject，由 core 的统一重试层自动重试；有输出后不重放，避免正文重复。
          resolveResponse();
        },
        finish() {
          if (finished) return;
          finished = true;
          cleanup();
          try {
            controller?.close();
          } catch {
            // 已关闭
          }
          resolveResponse();
        },
        fail(error) {
          if (finished) return;
          finished = true;
          cleanup();
          if (!responseResolved) {
            responseResolved = true;
            reject(error);
            return;
          }
          try {
            controller?.error(error);
          } catch {
            // 流已经因取消关闭
          }
        },
      };

      active.set(id, handle);
      stream = new ReadableStream<Uint8Array>({
        start(streamController) {
          controller = streamController;
        },
        cancel() {
          options.cancel(id);
          if (finished) return;
          finished = true;
          cleanup();
        },
      });
      signal?.addEventListener('abort', onAbort, { once: true });

      try {
        options.start({ id, ...request });
      } catch (error) {
        const failure = error instanceof Error ? error : new Error(String(error));
        handle.fail(failure);
      }
    });
  }) as typeof fetch;
}

export function createDesktopFetch(bridge: DesktopBridge): typeof fetch {
  return makeStreamFetch({
    prefix: 'desktop-sse',
    start: (request) => bridge.startStream(request),
    cancel: (id) => bridge.cancelStream(id),
    subscribe: (handlers) => {
      const encoder = new TextEncoder();
      bridge.onChunk((id, text) => handlers.chunk(id, encoder.encode(text)));
      bridge.onDone((id) => handlers.done(id));
      bridge.onError((id, message) => handlers.error(id, message));
    },
  });
}

function abortError(): DOMException {
  return new DOMException('请求已取消', 'AbortError');
}

function signalAborted(signal: AbortSignal | null | undefined): boolean {
  return signal?.aborted === true;
}

/** 桌面通用缓冲请求：经主进程 fetch 取回完整响应，避免只支持 SSE 的流桥丢失状态与响应头。 */
export function createDesktopRequestFetch(bridge: DesktopBridge): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (bridge.requestText === undefined) throw new Error('桌面请求桥不可用');
    const signal = init?.signal;
    if (signalAborted(signal)) throw abortError();
    if (init?.body !== undefined && init.body !== null && typeof init.body !== 'string') {
      throw new TypeError('桌面缓冲请求只支持文本请求体');
    }
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const response = await bridge.requestText({
      url,
      method: init?.method ?? 'GET',
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: typeof init?.body === 'string' ? init.body : '',
    });
    if (signalAborted(signal)) throw abortError();
    const emptyStatus = response.status === 204 || response.status === 205 || response.status === 304;
    return new Response(emptyStatus ? null : response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }) as typeof fetch;
}

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

interface AndroidRequestPayload {
  error?: unknown;
  status?: unknown;
  statusText?: unknown;
  headers?: unknown;
  bodyBase64?: unknown;
}

interface AndroidRequestWaiter {
  resolve: (payload: AndroidRequestPayload) => void;
  reject: (error: Error) => void;
}

const androidRequestWaiters = new Map<string, AndroidRequestWaiter>();
let androidRequestSequence = 0;

function dispatchAndroidRequest(id: string, payloadJson: string): void {
  const waiter = androidRequestWaiters.get(id);
  if (waiter === undefined) return;
  androidRequestWaiters.delete(id);
  try {
    const parsed = JSON.parse(payloadJson) as unknown;
    if (typeof parsed !== 'object' || parsed === null) throw new Error('原生请求返回格式无效');
    waiter.resolve(parsed as AndroidRequestPayload);
  } catch (error) {
    waiter.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

function stringRecord(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) return {};
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === 'string') result[key] = item;
  }
  return result;
}

/** Android 通用缓冲请求：走原生 HttpURLConnection，返回真实状态码/响应头/正文，绕开 WebView CORS。 */
export function createAndroidRequestFetch(bridge: AndroidBridge): typeof fetch {
  if (typeof window !== 'undefined') window.__novelRequestResult = dispatchAndroidRequest;
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (bridge.request === undefined) throw new Error('Android 请求桥不可用');
    const signal = init?.signal;
    if (signalAborted(signal)) throw abortError();
    if (init?.body !== undefined && init.body !== null && typeof init.body !== 'string') {
      throw new TypeError('Android 缓冲请求只支持文本请求体');
    }
    androidRequestSequence += 1;
    const id = `android-http-${Date.now().toString(36)}-${androidRequestSequence.toString(36)}`;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const payload = await new Promise<AndroidRequestPayload>((resolve, reject) => {
      const onAbort = (): void => {
        androidRequestWaiters.delete(id);
        bridge.cancel?.(id);
        reject(abortError());
      };
      androidRequestWaiters.set(id, {
        resolve: (value) => {
          signal?.removeEventListener('abort', onAbort);
          resolve(value);
        },
        reject: (error) => {
          signal?.removeEventListener('abort', onAbort);
          reject(error);
        },
      });
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        bridge.request?.(id, url, init?.method ?? 'GET', JSON.stringify(stringRecord(
          Object.fromEntries(new Headers(init?.headers).entries()),
        )), typeof init?.body === 'string' ? init.body : '');
      } catch (error) {
        androidRequestWaiters.delete(id);
        signal?.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    if (typeof payload.error === 'string' && payload.error !== '') throw new Error(payload.error);
    if (typeof payload.status !== 'number' || !Number.isFinite(payload.status)) {
      throw new Error('Android 请求返回缺少状态码');
    }
    const status = Math.trunc(payload.status);
    const emptyStatus = status === 204 || status === 205 || status === 304;
    const body = typeof payload.bodyBase64 === 'string' && payload.bodyBase64 !== '' && !emptyStatus
      ? decodeBase64(payload.bodyBase64)
      : null;
    return new Response(body as BodyInit | null, {
      status,
      statusText: typeof payload.statusText === 'string' ? payload.statusText : '',
      headers: stringRecord(payload.headers),
    });
  }) as typeof fetch;
}

declare global {
  interface Window {
    novelDesktop?: DesktopBridge;
    __novelStream?: AndroidBridge;
    __novelStreamChunk?: (id: string, base64: string) => void;
    __novelStreamDone?: (id: string) => void;
    __novelStreamError?: (id: string, message: string) => void;
    __novelRequestResult?: (id: string, payloadJson: string) => void;
  }
}

export function createAndroidFetch(bridge: AndroidBridge): typeof fetch {
  return makeStreamFetch({
    prefix: 'android-sse',
    start: (request) =>
      bridge.start(request.id, request.url, request.method, JSON.stringify(request.headers), request.body),
    cancel: (id) => bridge.cancel(id),
    subscribe: (handlers) => {
      window.__novelStreamChunk = (id, base64) => {
        try {
          handlers.chunk(id, decodeBase64(base64));
        } catch {
          handlers.error(id, '原生流式数据解码失败');
        }
      };
      window.__novelStreamDone = (id) => handlers.done(id);
      window.__novelStreamError = (id, message) => handlers.error(id, message);
    },
  });
}

/**
 * 平台 fetch 单例：Android 的流式回调 `window.__novelStreamChunk/Done/Error` 是全局的，
 * 每个 `createAndroidFetch()` 实例都会在第一次 fetch 时接管它们。如果每次取 fetch 都新建实例
 * （以前每次渲染 / 设置页测试连接都会新建），并发会话中后发起的流会覆盖先发起流的回调，
 * 先前的流就永远收不到 chunk/done。
 *
 * 所以同一个桥对象只创建一次 fetch；桥对象换了（测试 / 重载）才重建。
 */
let cachedDesktopFetch: { bridge: DesktopBridge; fetch: typeof fetch } | null = null;
let cachedAndroidFetch: { bridge: AndroidBridge; fetch: typeof fetch } | null = null;

/** 选择当前平台的 fetch：Electron 桌面桥 > Android 原生桥 > 浏览器 fetch。 */
export function resolvePlatformFetch(): typeof fetch {
  if (typeof window === 'undefined') return globalThis.fetch.bind(globalThis);
  if (window.novelDesktop !== undefined) {
    if (cachedDesktopFetch === null || cachedDesktopFetch.bridge !== window.novelDesktop) {
      cachedDesktopFetch = {
        bridge: window.novelDesktop,
        fetch: createDesktopFetch(window.novelDesktop),
      };
    }
    return cachedDesktopFetch.fetch;
  }
  if (window.__novelStream !== undefined) {
    if (cachedAndroidFetch === null || cachedAndroidFetch.bridge !== window.__novelStream) {
      cachedAndroidFetch = {
        bridge: window.__novelStream,
        fetch: createAndroidFetch(window.__novelStream),
      };
    }
    return cachedAndroidFetch.fetch;
  }
  return window.fetch.bind(window);
}

/** 选择保留真实 HTTP 状态码/响应头的平台 fetch：供 MCP、嵌入与设置页连接测试使用。 */
export function resolvePlatformRequestFetch(): typeof fetch {
  if (typeof window === 'undefined') return globalThis.fetch.bind(globalThis);
  if (typeof window.novelDesktop?.requestText === 'function') {
    return createDesktopRequestFetch(window.novelDesktop);
  }
  if (typeof window.__novelStream?.request === 'function') {
    return createAndroidRequestFetch(window.__novelStream);
  }
  return window.fetch.bind(window);
}
