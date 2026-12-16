export interface RetryEvent {
  /** 第几次重试（从 1 开始）。 */
  attempt: number;
  /** 包含首次请求在内的最大尝试次数。 */
  maxAttempts: number;
  delayMs: number;
  reason: string;
}

export interface RetryingFetchOptions {
  /** 首次请求 + 重试的总次数上限，默认 3。 */
  maxAttempts?: number;
  /** 首次重试等待毫秒，之后翻倍；默认 700ms。 */
  baseDelayMs?: number;
  /** 仅用于测试注入；默认用 setTimeout 的可取消等待。 */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  onRetry?: (event: RetryEvent) => void;
}

function createAbortError(): Error {
  return new DOMException('请求已取消', 'AbortError');
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error && (error.name === 'AbortError' || error.name === 'APIUserAbortError')) ||
    (typeof DOMException !== 'undefined' && error instanceof DOMException && error.name === 'AbortError')
  );
}

function isAborted(signal?: AbortSignal): boolean {
  return signal?.aborted === true;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cleanup = (): void => {
      if (timer !== null) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = (): void => {
      cleanup();
      reject(createAbortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
  });
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 425 || status === 429 || (status >= 500 && status <= 599);
}

function isRetryableError(error: unknown): boolean {
  if (isAbortError(error)) return false;
  if (error instanceof TypeError) return true;
  const message = error instanceof Error ? error.message : String(error);
  if (/HTTP\s+(408|409|425|429|5\d\d)\b/i.test(message)) return true;
  return /fetch failed|network|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|connection reset/i.test(message);
}

/**
 * 给模型请求加一层「首包前」自动重试。只在请求失败/可重试的 HTTP 状态且还没有任何输出时重试；
 * 走流式传输后如果中途断开，不会重放请求（避免重复正文），交给上层中断处理。
 */
export function createRetryingFetch(inner: typeof fetch, options: RetryingFetchOptions = {}): typeof fetch {
  const maxAttempts = Math.max(1, Math.trunc(options.maxAttempts ?? 3));
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 700);
  const sleep = options.sleep ?? sleepAbortable;

  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const signal = init?.signal ?? undefined;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (isAborted(signal)) throw createAbortError();
      try {
        const response = await inner(input, init);
        if (response.ok || !isRetryableStatus(response.status) || attempt >= maxAttempts) {
          return response;
        }
        await response.body?.cancel().catch(() => undefined);
        const delayMs = baseDelayMs * 2 ** (attempt - 1);
        options.onRetry?.({ attempt, maxAttempts, delayMs, reason: `HTTP ${response.status}` });
        await sleep(delayMs, signal);
      } catch (error) {
        if (isAbortError(error) || isAborted(signal)) throw error;
        if (attempt >= maxAttempts || !isRetryableError(error)) throw error;
        const delayMs = baseDelayMs * 2 ** (attempt - 1);
        options.onRetry?.({
          attempt,
          maxAttempts,
          delayMs,
          reason: error instanceof Error ? error.message : String(error),
        });
        await sleep(delayMs, signal);
      }
    }
    throw new Error('请求重试次数已用尽');
  }) as typeof fetch;
}
