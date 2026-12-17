import { describe, expect, it } from 'vitest';
import { streamText } from 'ai';
import { runAgentTurn } from '../src/core/agent.js';
import { compactSessionContext } from '../src/core/compaction.js';
import { createHarnessModel } from '../src/core/model-http.js';
import {
  buildModelRequestHeaders,
  fetchModelList,
  testModelConnection,
} from '../src/core/model-service.js';
import {
  applySessionAffinityToBody,
  createOneShotAffinityKey,
  mergeSessionAffinityHeaders,
  sessionAffinityHeaders,
  sessionAffinityKey,
  sessionAffinityKindFor,
} from '../src/core/session-affinity.js';
import type { ModelSettings, StoredMessage } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

const encoder = new TextEncoder();
const OPENCODE_BASE = 'https://opencode.ai/inference/openai/v1';

function sseResponse(events: ReadonlyArray<Record<string, unknown>>): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function chunk(delta: Record<string, unknown>, finish: string | null = null): Record<string, unknown> {
  return {
    id: 'chatcmpl-affinity',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function plainStream(text = '好的。'): Response {
  return sseResponse([
    chunk({ role: 'assistant', content: text }),
    chunk({}, 'stop'),
    {
      id: 'chatcmpl-affinity',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'mock-model',
      choices: [],
      usage: { prompt_tokens: 120, completion_tokens: 20, total_tokens: 140 },
    },
  ]);
}

function headersOf(init?: RequestInit): Record<string, string> {
  return Object.fromEntries(new Headers(init?.headers).entries());
}

function settingsFor(baseUrl: string, extra: Partial<ModelSettings> = {}): ModelSettings {
  return {
    baseUrl,
    apiKey: 'test-key-not-real',
    model: 'mock-model',
    headersJson: '',
    ...extra,
  };
}

async function captureProviderRequest(
  baseUrl: string,
  sessionId: string,
  extra: Partial<ModelSettings> = {},
): Promise<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> {
  let captured: { url: string; headers: Record<string, string>; body: Record<string, unknown> } = {
    url: '',
    headers: {},
    body: {},
  };
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    captured = {
      url: String(input),
      headers: headersOf(init),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    };
    return plainStream();
  }) as typeof fetch;
  const model = createHarnessModel(settingsFor(baseUrl, extra), fetchImpl, { sessionId });
  const result = streamText({ model, prompt: '你好', maxRetries: 0 });
  expect(await result.text).toBe('好的。');
  return captured;
}

function stored(id: string, sessionId: string, role: 'user' | 'assistant', text: string): StoredMessage {
  return {
    id,
    sessionId,
    role,
    parts: [{ type: 'text', text }],
    createdAt: role === 'user' ? 1 : 2,
  };
}

describe('session affinity route and keys', () => {
  it('detects only known affinity-capable hosts and leaves other gateways alone', () => {
    expect(sessionAffinityKindFor('https://opencode.ai/inference/openai/v1')).toBe('opencode');
    expect(sessionAffinityKindFor('https://opencode.ai/inference/go/openai/v1')).toBe('opencode');
    expect(sessionAffinityKindFor('https://api.opencode.ai/v1')).toBe('opencode');
    expect(sessionAffinityKindFor('https://openrouter.ai/api/v1')).toBe('openrouter');
    expect(sessionAffinityKindFor('https://api.x.ai/v1')).toBe('xai');
    expect(sessionAffinityKindFor('https://api.openai.com/v1')).toBe('openai');
    expect(sessionAffinityKindFor('https://opencode.ai.evil.test/v1')).toBeNull();
    expect(sessionAffinityKindFor('https://notopencode.ai/v1')).toBeNull();
    expect(sessionAffinityKindFor('https://gateway.test/v1')).toBeNull();
    expect(sessionAffinityKindFor('not a url')).toBeNull();
  });

  it('keeps normal session ids stable, hashes long ids under 64 chars and makes unique one-shot keys', () => {
    expect(sessionAffinityKey('  session-1 ')).toBe('session-1');
    expect(sessionAffinityKey('')).toBe('');
    expect(sessionAffinityKey(undefined)).toBe('');
    const long = 'x'.repeat(200);
    const hashed = sessionAffinityKey(long);
    expect(hashed.length).toBeLessThanOrEqual(64);
    expect(hashed.startsWith('pck_')).toBe(true);
    expect(hashed).toBe(sessionAffinityKey(long));
    expect(hashed).not.toBe(sessionAffinityKey(`${long}y`));
    const one = createOneShotAffinityKey();
    expect(one).toMatch(/^oneshot-/);
    expect(one.length).toBeLessThanOrEqual(64);
    expect(one).not.toBe(createOneShotAffinityKey());
  });

  it('maps platforms to their specific header/body fields and honors custom header overrides', () => {
    expect(sessionAffinityHeaders(OPENCODE_BASE, 'ses_abc')).toEqual({ 'x-opencode-session': 'ses_abc' });
    expect(sessionAffinityHeaders('https://openrouter.ai/api/v1', 'ses_abc')).toEqual({ 'x-session-id': 'ses_abc' });
    expect(sessionAffinityHeaders('https://api.x.ai/v1', 'ses_abc')).toEqual({ 'x-grok-conv-id': 'ses_abc' });
    expect(sessionAffinityHeaders('https://api.openai.com/v1', 'ses_abc')).toEqual({});
    expect(sessionAffinityHeaders('https://gateway.test/v1', 'ses_abc')).toEqual({});

    expect(applySessionAffinityToBody({ model: 'gpt-a' }, 'https://api.openai.com/v1', 'ses_abc')).toEqual({
      model: 'gpt-a',
      prompt_cache_key: 'ses_abc',
    });
    expect(
      applySessionAffinityToBody(
        { model: 'gpt-a', prompt_cache_key: 'caller-key' },
        'https://api.openai.com/v1',
        'ses_abc',
      ),
    ).toEqual({ model: 'gpt-a', prompt_cache_key: 'caller-key' });
    expect(applySessionAffinityToBody({ model: 'm' }, OPENCODE_BASE, 'ses_abc')).toEqual({ model: 'm' });
    expect(applySessionAffinityToBody({ model: 'm' }, 'https://openrouter.ai/api/v1', 'ses_abc')).toEqual({
      model: 'm',
    });
    expect(applySessionAffinityToBody({ model: 'm' }, 'https://api.openai.com/v1', '')).toEqual({ model: 'm' });

    expect(
      mergeSessionAffinityHeaders(OPENCODE_BASE, { 'X-OpenCode-Session': 'pinned' }, 'auto-key'),
    ).toEqual({ 'X-OpenCode-Session': 'pinned' });
    expect(
      mergeSessionAffinityHeaders(
        OPENCODE_BASE,
        { 'x-opencode-session': 'pinned', 'X-Route': 'novel' },
        'auto-key',
      ),
    ).toEqual({ 'x-opencode-session': 'pinned', 'X-Route': 'novel' });
    expect(mergeSessionAffinityHeaders(OPENCODE_BASE, { 'X-Route': 'novel' }, 'auto-key')).toEqual({
      'X-Route': 'novel',
      'x-opencode-session': 'auto-key',
    });
  });
});

describe('provider request affinity', () => {
  it('adds x-opencode-session to OpenCode Console and Go chat requests and keeps it stable across calls', async () => {
    for (const baseUrl of [OPENCODE_BASE, 'https://opencode.ai/inference/go/openai/v1']) {
      const captured = await captureProviderRequest(baseUrl, 'session-opencode');
      expect(captured.url).toBe(`${baseUrl}/chat/completions`);
      expect(captured.headers['x-opencode-session']).toBe('session-opencode');
      expect('prompt_cache_key' in captured.body).toBe(false);
      expect('session_id' in captured.body).toBe(false);
    }

    const seen: string[] = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(headersOf(init)['x-opencode-session'] ?? '');
      return plainStream();
    }) as typeof fetch;
    const model = createHarnessModel(settingsFor(OPENCODE_BASE), fetchImpl, { sessionId: 'session-stable' });
    for (const prompt of ['第一轮', '第二轮']) {
      const result = streamText({ model, prompt, maxRetries: 0 });
      expect(await result.text).toBe('好的。');
    }
    expect(seen).toEqual(['session-stable', 'session-stable']);
  });

  it('uses x-session-id for OpenRouter, x-grok-conv-id for xAI Chat Completions, and prompt_cache_key for official OpenAI', async () => {
    const openrouter = await captureProviderRequest('https://openrouter.ai/api/v1', 'session-router');
    expect(openrouter.headers['x-session-id']).toBe('session-router');
    expect('x-opencode-session' in openrouter.headers).toBe(false);
    expect('session_id' in openrouter.body).toBe(false);

    const xai = await captureProviderRequest('https://api.x.ai/v1', 'session-xai');
    expect(xai.headers['x-grok-conv-id']).toBe('session-xai');
    expect('prompt_cache_key' in xai.body).toBe(false);

    const openai = await captureProviderRequest('https://api.openai.com/v1', 'session-openai');
    expect(openai.body.prompt_cache_key).toBe('session-openai');
    expect('x-opencode-session' in openai.headers).toBe(false);
    expect('x-grok-conv-id' in openai.headers).toBe(false);

    const gateway = await captureProviderRequest('https://gateway.test/v1', 'session-generic');
    expect('x-opencode-session' in gateway.headers).toBe(false);
    expect('x-session-id' in gateway.headers).toBe(false);
    expect('x-grok-conv-id' in gateway.headers).toBe(false);
    expect('prompt_cache_key' in gateway.body).toBe(false);
  });

  it('lets explicit custom headers override automatic affinity and keeps reasoning effort mapping intact', async () => {
    const pinned = await captureProviderRequest(OPENCODE_BASE, 'session-auto', {
      headersJson: '{"X-OpenCode-Session":"pinned-by-user","X-Route":"novel"}',
      reasoningEffort: 'high',
    });
    expect(pinned.headers['x-opencode-session']).toBe('pinned-by-user');
    expect(pinned.headers['x-route']).toBe('novel');
    expect(pinned.body.reasoning_effort).toBe('high');
  });
});

describe('model services and agent share session affinity', () => {
  it('sends a stable affinity key on model-list and chat-fallback calls for OpenCode', async () => {
    const seen: Array<{ url: string; headers: Record<string, string> }> = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      seen.push({ url, headers: headersOf(init) });
      if (url.endsWith('/models')) {
        return new Response(JSON.stringify({ error: { message: 'not found' } }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    const config = { baseUrl: OPENCODE_BASE, apiKey: 'test-key-not-real', headersJson: '' };
    const result = await testModelConnection(config, {
      modelId: 'mock-model',
      affinityKey: 'ses_test_connection',
      fetchImpl,
    });
    expect(result.ok).toBe(true);
    expect(result.method).toBe('chat');
    expect(seen.map((entry) => entry.headers['x-opencode-session'])).toEqual([
      'ses_test_connection',
      'ses_test_connection',
    ]);
    expect(seen[0]?.url).toBe(`${OPENCODE_BASE}/models`);
    expect(seen[1]?.url).toBe(`${OPENCODE_BASE}/chat/completions`);
  });

  it('uses one-shot affinity for standalone model listing, respects custom headers, and sends none to unknown hosts', async () => {
    let seenHeaders: Record<string, string> = {};
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenHeaders = headersOf(init);
      return new Response(JSON.stringify({ data: [{ id: 'mock-model' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    const base = { apiKey: 'k', headersJson: '' };
    await fetchModelList({ ...base, baseUrl: OPENCODE_BASE }, { fetchImpl });
    expect(seenHeaders['x-opencode-session']).toMatch(/^oneshot-/);
    expect(seenHeaders['x-opencode-session']?.length).toBeLessThanOrEqual(64);

    const built = buildModelRequestHeaders(
      { ...base, baseUrl: OPENCODE_BASE, headersJson: '{"x-opencode-session":"custom-value"}' },
      'application/json',
      'ses_auto',
    );
    expect(built['x-opencode-session']).toBe('custom-value');
    expect(
      buildModelRequestHeaders({ ...base, baseUrl: 'https://gateway.test/v1' }, 'application/json', 'ses_auto'),
    ).toEqual({ Accept: 'application/json', Authorization: 'Bearer k' });
  });

  it('passes the conversation session id to every agent turn request and returns usage', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    const seenHeaders: Array<Record<string, string>> = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenHeaders.push(headersOf(init));
      return plainStream('收到。');
    }) as typeof fetch;
    const settings = settingsFor(OPENCODE_BASE);
    const first = await runAgentTurn({ repo, session, userText: '第一轮', settings, fetchImpl });
    expect(first.error).toBeNull();
    const second = await runAgentTurn({
      repo,
      session,
      userText: '第二轮',
      settings,
      fetchImpl,
    });
    expect(second.error).toBeNull();
    expect(seenHeaders).toHaveLength(2);
    expect(seenHeaders.map((headers) => headers['x-opencode-session'])).toEqual([session.id, session.id]);
    const storedAssistant = (await repo.listMessages(session.id)).filter((message) => message.role === 'assistant');
    expect(storedAssistant).toHaveLength(2);
    expect(storedAssistant.at(-1)?.metadata?.usage?.totalTokens).toBe(140);
  });

  it('keeps the same affinity key on compaction summary requests', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    await repo.putMessage(stored('u1', session.id, 'user', '请记住：主角叫林青。'));
    await repo.putMessage(stored('a1', session.id, 'assistant', '好的。'));
    const seenHeaders: Array<Record<string, string>> = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenHeaders.push(headersOf(init));
      return new Response(
        JSON.stringify({
          id: 'chatcmpl-summary',
          object: 'chat.completion',
          created: 1,
          model: 'mock-model',
          choices: [{ index: 0, message: { role: 'assistant', content: '摘要：林青是主角。' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    const compacted = await compactSessionContext({
      repo,
      session,
      settings: settingsFor(OPENCODE_BASE),
      mode: 'manual',
      fetchImpl,
    });
    expect(compacted.compacted).toBe(true);
    expect(seenHeaders).toHaveLength(1);
    expect(seenHeaders[0]?.['x-opencode-session']).toBe(session.id);
  });
});
