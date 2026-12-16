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
}

/** Android 原生桥注入到 window 的对象（见 android 工程里的 NativeStreamBridge）。 */
export interface AndroidBridge {
  start(id: string, url: string, method: string, headersJson: string, body: string): void;
  cancel(id: string): void;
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

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

declare global {
  interface Window {
    novelDesktop?: DesktopBridge;
    __novelStream?: AndroidBridge;
    __novelStreamChunk?: (id: string, base64: string) => void;
    __novelStreamDone?: (id: string) => void;
    __novelStreamError?: (id: string, message: string) => void;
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

/** 选择当前平台的 fetch：Electron 桌面桥 > Android 原生桥 > 浏览器 fetch。 */
export function resolvePlatformFetch(): typeof fetch {
  if (typeof window === 'undefined') return globalThis.fetch.bind(globalThis);
  if (window.novelDesktop !== undefined) return createDesktopFetch(window.novelDesktop);
  if (window.__novelStream !== undefined) return createAndroidFetch(window.__novelStream);
  return window.fetch.bind(window);
}
