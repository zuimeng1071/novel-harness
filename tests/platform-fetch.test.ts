import { describe, expect, it, vi } from 'vitest';
import { createDesktopFetch, type DesktopBridge, type StreamRequest } from '../src/platform/fetch.js';
import { createRetryingFetch } from '../src/core/retrying-fetch.js';

interface BridgeHarness {
  bridge: DesktopBridge;
  started: StreamRequest[];
  cancelled: string[];
  chunk: (id: string, text: string) => void;
  done: (id: string) => void;
  error: (id: string, message: string) => void;
}

function createBridgeHarness(): BridgeHarness {
  const started: StreamRequest[] = [];
  const cancelled: string[] = [];
  let chunkHandler: (id: string, text: string) => void = () => undefined;
  let doneHandler: (id: string) => void = () => undefined;
  let errorHandler: (id: string, message: string) => void = () => undefined;
  return {
    started,
    cancelled,
    bridge: {
      startStream: (request) => started.push(request),
      cancelStream: (id) => cancelled.push(id),
      onChunk: (callback) => {
        chunkHandler = callback;
        return () => undefined;
      },
      onDone: (callback) => {
        doneHandler = callback;
        return () => undefined;
      },
      onError: (callback) => {
        errorHandler = callback;
        return () => undefined;
      },
    },
    chunk: (id, text) => chunkHandler(id, text),
    done: (id) => doneHandler(id),
    error: (id, message) => errorHandler(id, message),
  };
}

function lastRequest(harness: BridgeHarness): StreamRequest {
  const request = harness.started[harness.started.length - 1];
  if (request === undefined) throw new Error('bridge 尚未收到请求');
  return request;
}

describe('native stream fetch', () => {
  it('rejects before the first chunk so retryable HTTP errors can be retried', async () => {
    const harness = createBridgeHarness();
    let retries = 0;
    const fetchImpl = createRetryingFetch(createDesktopFetch(harness.bridge), {
      maxAttempts: 2,
      sleep: async () => undefined,
      onRetry: () => {
        retries += 1;
      },
    });
    const pending = fetchImpl('https://example.test/v1/chat/completions', {
      method: 'POST',
      headers: { 'X-Test': 'yes' },
      body: '{"stream":true}',
    });
    expect(harness.started).toHaveLength(1);
    const first = lastRequest(harness);
    expect(first.headers['x-test']).toBe('yes');
    expect(first.body).toBe('{"stream":true}');
    harness.error(first.id, 'HTTP 503：overloaded');

    // 自动重试创建第二个传输；只有收到首块后才 resolve 成 Response。
    await vi.waitFor(() => expect(harness.started).toHaveLength(2));
    const second = lastRequest(harness);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(retries).toBe(1);

    harness.chunk(second.id, 'data: {"choices":[]}\n\n');
    harness.done(second.id);
    const response = await pending;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('data: {"choices":[]}\n\n');
  });

  it('does not retry 401 and surfaces it as a rejected fetch', async () => {
    const harness = createBridgeHarness();
    let retries = 0;
    const fetchImpl = createRetryingFetch(createDesktopFetch(harness.bridge), {
      maxAttempts: 3,
      sleep: async () => undefined,
      onRetry: () => {
        retries += 1;
      },
    });
    const pending = fetchImpl('https://example.test/v1/chat/completions', { method: 'POST', body: '{}' });
    const first = lastRequest(harness);
    harness.error(first.id, 'HTTP 401：invalid api key');
    await expect(pending).rejects.toThrow('HTTP 401');
    expect(retries).toBe(0);
    expect(harness.started).toHaveLength(1);
  });

  it('errors the body stream when failure happens after the first chunk', async () => {
    const harness = createBridgeHarness();
    const response = await (async () => {
      const pending = createDesktopFetch(harness.bridge)('https://example.test/v1/chat/completions', {
        method: 'POST',
        body: '{}',
      });
      await Promise.resolve();
      const first = lastRequest(harness);
      harness.chunk(first.id, 'data: partial\n\n');
      return pending;
    })();
    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toBe('data: partial\n\n');
    harness.error(lastRequest(harness).id, '连接中断');
    await expect(reader.read()).rejects.toThrow('连接中断');
  });

  it('rejects when the signal aborts before the first byte and cancels the native request', async () => {
    const harness = createBridgeHarness();
    const controller = new AbortController();
    const pending = createDesktopFetch(harness.bridge)('https://example.test/v1/chat/completions', {
      method: 'POST',
      body: '{}',
      signal: controller.signal,
    });
    const first = lastRequest(harness);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(harness.cancelled).toEqual([first.id]);
  });
});
