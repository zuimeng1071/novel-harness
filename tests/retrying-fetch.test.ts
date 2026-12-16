import { describe, expect, it } from 'vitest';
import { createRetryingFetch, type RetryEvent } from '../src/core/retrying-fetch.js';

const ok = (): Response => new Response('ok', { status: 200 });
const status = (code: number): Response => new Response(`status ${code}`, { status: code });

describe('createRetryingFetch', () => {
  it('retries retryable HTTP statuses before any output and then succeeds', async () => {
    const responses = [status(503), status(429), ok()];
    let calls = 0;
    const events: RetryEvent[] = [];
    const fetchImpl = createRetryingFetch(
      (async () => {
        const response = responses[calls]!;
        calls += 1;
        return response;
      }) as typeof fetch,
      {
        maxAttempts: 3,
        baseDelayMs: 10,
        sleep: async () => undefined,
        onRetry: (event) => events.push(event),
      },
    );

    const response = await fetchImpl('https://example.test/chat/completions', { method: 'POST', body: '{}' });
    expect(response.status).toBe(200);
    expect(calls).toBe(3);
    expect(events.map((event) => event.attempt)).toEqual([1, 2]);
    expect(events.map((event) => event.delayMs)).toEqual([10, 20]);
    expect(events.map((event) => event.reason)).toEqual(['HTTP 503', 'HTTP 429']);
  });

  it('does not retry client errors such as 401/404', async () => {
    let calls = 0;
    const fetchImpl = createRetryingFetch(
      (async () => {
        calls += 1;
        return status(401);
      }) as typeof fetch,
      { maxAttempts: 3, sleep: async () => undefined },
    );
    const response = await fetchImpl('https://example.test/chat/completions');
    expect(response.status).toBe(401);
    expect(calls).toBe(1);
  });

  it('retries network errors and stops after maxAttempts', async () => {
    let calls = 0;
    const events: RetryEvent[] = [];
    const fetchImpl = createRetryingFetch(
      (async () => {
        calls += 1;
        throw new TypeError('fetch failed');
      }) as typeof fetch,
      {
        maxAttempts: 3,
        sleep: async () => undefined,
        onRetry: (event) => events.push(event),
      },
    );
    await expect(fetchImpl('https://example.test/chat/completions')).rejects.toThrow('fetch failed');
    expect(calls).toBe(3);
    expect(events).toHaveLength(2);
  });

  it('stops immediately when the caller aborts during a retry wait', async () => {
    const controller = new AbortController();
    let calls = 0;
    const fetchImpl = createRetryingFetch(
      (async () => {
        calls += 1;
        return status(503);
      }) as typeof fetch,
      {
        maxAttempts: 3,
        baseDelayMs: 10,
        sleep: (_ms, signal) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener(
              'abort',
              () => reject(new DOMException('请求已取消', 'AbortError')),
              { once: true },
            );
            controller.abort();
          }),
      },
    );
    await expect(
      fetchImpl('https://example.test/chat/completions', { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toBe(1);
  });
});
