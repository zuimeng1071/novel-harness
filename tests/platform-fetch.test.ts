import { describe, expect, it, vi } from 'vitest';
import {
  createAndroidRequestFetch,
  createDesktopFetch,
  createDesktopRequestFetch,
  resolvePlatformFetch,
  type DesktopBridge,
  type DesktopRequest,
  type DesktopResponse,
  type StreamRequest,
} from '../src/platform/fetch.js';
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

describe('resolvePlatformFetch caching', () => {
  it('reuses one Android stream bridge reader so concurrent streams both receive chunks', async () => {
    const started: Array<{ id: string; url: string }> = [];
    const stubWindow: Record<string, unknown> = {
      __novelStream: {
        start: (id: string, url: string) => {
          started.push({ id, url });
        },
        cancel: () => undefined,
      },
    };
    vi.stubGlobal('window', stubWindow);
    try {
      const firstFetch = resolvePlatformFetch();
      const secondFetch = resolvePlatformFetch();
      expect(secondFetch).toBe(firstFetch);

      const first = firstFetch('https://example.test/a', { method: 'POST', body: 'a' });
      const second = secondFetch('https://example.test/b', { method: 'POST', body: 'b' });
      expect(started).toHaveLength(2);

      const chunk = stubWindow.__novelStreamChunk as (id: string, base64: string) => void;
      const done = stubWindow.__novelStreamDone as (id: string) => void;
      chunk(started[0]!.id, btoa('data: a\n\n'));
      chunk(started[1]!.id, btoa('data: b\n\n'));
      done(started[0]!.id);
      done(started[1]!.id);

      expect(await (await first).text()).toBe('data: a\n\n');
      expect(await (await second).text()).toBe('data: b\n\n');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('native buffered request fetch', () => {
  it('desktop bridge returns real status, headers and body for JSON or empty responses', async () => {
    const requests: DesktopRequest[] = [];
    const responses: DesktopResponse[] = [
      { status: 401, statusText: 'Unauthorized', headers: { 'content-type': 'application/json' }, body: '{"error":"bad key"}' },
      { status: 204, statusText: 'No Content', headers: { 'mcp-session-id': 'session-1' }, body: '' },
    ];
    const fetchImpl = createDesktopRequestFetch({
      ...createBridgeHarness().bridge,
      requestText: async (request) => {
        requests.push(request);
        return responses.shift()!;
      },
    });
    const unauthorized = await fetchImpl('https://mcp.example/mcp', {
      method: 'POST',
      headers: { 'Mcp-Session-Id': 'old', 'X-Test': 'yes' },
      body: '{"jsonrpc":"2.0"}',
    });
    expect(unauthorized.status).toBe(401);
    expect(await unauthorized.text()).toBe('{"error":"bad key"}');
    expect(requests[0]).toEqual({
      url: 'https://mcp.example/mcp',
      method: 'POST',
      headers: { 'mcp-session-id': 'old', 'x-test': 'yes' },
      body: '{"jsonrpc":"2.0"}',
    });
    const closed = await fetchImpl('https://mcp.example/mcp', { method: 'DELETE' });
    expect(closed.status).toBe(204);
    expect(closed.headers.get('mcp-session-id')).toBe('session-1');
    expect(await closed.text()).toBe('');
  });

  it('desktop bridge rejects non-text request bodies and already aborted requests', async () => {
    const fetchImpl = createDesktopRequestFetch({
      ...createBridgeHarness().bridge,
      requestText: async () => ({ status: 200, statusText: 'OK', headers: {}, body: '' }),
    });
    await expect(
      fetchImpl('https://mcp.example/mcp', { method: 'POST', body: new Uint8Array([1]) }),
    ).rejects.toThrow('只支持文本请求体');
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchImpl('https://mcp.example/mcp', { method: 'POST', signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('android bridge preserves HTTP status, headers and base64 UTF-8 body', async () => {
    const calls: Array<{ id: string; url: string; method: string; headersJson: string; body: string }> = [];
    const stubWindow: Record<string, unknown> = {};
    vi.stubGlobal('window', stubWindow);
    try {
      const body = '{"error":"中文"}';
      const bytes = new TextEncoder().encode(body);
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      const bodyBase64 = btoa(binary);
      const fetchImpl = createAndroidRequestFetch({
        start: () => undefined,
        cancel: () => undefined,
        request: (id, url, method, headersJson, requestBody) => {
          calls.push({ id, url, method, headersJson, body: requestBody });
          queueMicrotask(() => {
            const callback = stubWindow.__novelRequestResult as (id: string, payload: string) => void;
            callback(id, JSON.stringify({
              status: 403,
              statusText: 'Forbidden',
              headers: { 'content-type': 'application/json', 'mcp-session-id': 'session-1' },
              bodyBase64,
            }));
          });
        },
      });
      const response = await fetchImpl('https://mcp.example/mcp', {
        method: 'POST',
        headers: { 'X-Test': 'yes' },
        body: '{"jsonrpc":"2.0","id":1}',
      });
      expect(response.status).toBe(403);
      expect(response.headers.get('mcp-session-id')).toBe('session-1');
      expect(await response.text()).toBe(body);
      expect(calls[0]).toMatchObject({
        url: 'https://mcp.example/mcp',
        method: 'POST',
        headersJson: '{"x-test":"yes"}',
        body: '{"jsonrpc":"2.0","id":1}',
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('android bridge surfaces native error payloads as rejected requests', async () => {
    const stubWindow: Record<string, unknown> = {};
    vi.stubGlobal('window', stubWindow);
    try {
      const fetchImpl = createAndroidRequestFetch({
        start: () => undefined,
        cancel: () => undefined,
        request: (id) => {
          queueMicrotask(() => {
            const callback = stubWindow.__novelRequestResult as (id: string, payload: string) => void;
            callback(id, JSON.stringify({ error: '请求超时（70 秒）' }));
          });
        },
      });
      await expect(fetchImpl('https://mcp.example/mcp', { method: 'POST', body: '{}' })).rejects.toThrow(
        '请求超时',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
