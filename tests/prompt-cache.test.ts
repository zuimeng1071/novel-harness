import { describe, expect, it } from 'vitest';
import { jsonSchema, streamText, tool } from 'ai';
import { applyPromptCacheToBody } from '../src/core/prompt-cache.js';
import { createHarnessModel } from '../src/core/model-http.js';
import type { ModelSettings } from '../src/core/types.js';

const CACHE = { type: 'ephemeral' };

function chatBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    model: 'mock-model',
    stream: true,
    messages: [
      { role: 'system', content: '你是小说作者助手' },
      { role: 'user', content: '写第一章' },
      { role: 'assistant', content: '好的' },
      { role: 'user', content: '继续' },
    ],
    tools: [
      { type: 'function', function: { name: 'write_chapter' } },
      { type: 'function', function: { name: 'read_file' } },
    ],
    ...overrides,
  };
}

describe('applyPromptCacheToBody', () => {
  it('marks the system message, the last tool and the last textual message without mutating the caller body', () => {
    const body = chatBody();
    const snapshot = structuredClone(body);
    const marked = applyPromptCacheToBody(body);
    const messages = marked.messages as Array<Record<string, unknown>>;
    const tools = marked.tools as Array<Record<string, unknown>>;

    expect(marked).not.toBe(body);
    expect(marked.model).toBe('mock-model');
    expect(messages[0]).toEqual({ role: 'system', content: [{ type: 'text', text: '你是小说作者助手', cache_control: CACHE }] });
    expect(messages[1]).toEqual({ role: 'user', content: '写第一章' });
    expect(messages[2]).toEqual({ role: 'assistant', content: '好的' });
    expect(messages[3]).toEqual({ role: 'user', content: [{ type: 'text', text: '继续', cache_control: CACHE }] });
    expect(tools[0]).toEqual({ type: 'function', function: { name: 'write_chapter' } });
    expect(tools[1]).toEqual({ type: 'function', function: { name: 'read_file' }, cache_control: CACHE });
    expect(body).toEqual(snapshot);
  });

  it('walks backwards past empty or non-text messages and marks the last textual block in an array', () => {
    const body = chatBody({
      messages: [
        { role: 'developer', content: [{ type: 'text', text: '开发指令' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }] },
        { role: 'user', content: [{ type: 'text', text: '第一段' }, { type: 'text', text: '第二段' }] },
        { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'x', arguments: '{}' } }] },
        { role: 'tool', content: '' },
      ],
    });
    const marked = applyPromptCacheToBody(body);
    const messages = marked.messages as Array<Record<string, unknown>>;

    expect(messages[0]).toEqual({
      role: 'developer',
      content: [
        { type: 'text', text: '开发指令', cache_control: CACHE },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } },
      ],
    });
    expect(messages[1]).toEqual({
      role: 'user',
      content: [{ type: 'text', text: '第一段' }, { type: 'text', text: '第二段', cache_control: CACHE }],
    });
    expect(messages[2]).toMatchObject({ role: 'assistant', content: null });
    expect(messages[3]).toMatchObject({ role: 'tool', content: '' });
  });

  it('keeps existing cache_control markers instead of overwriting or duplicating them', () => {
    const existing = { type: 'ephemeral', ttl: '1h' };
    const body = chatBody({
      messages: [
        { role: 'system', content: [{ type: 'text', text: 'sys', cache_control: existing }] },
        { role: 'user', content: [{ type: 'text', text: '继续', cache_control: existing }] },
      ],
      tools: [{ type: 'function', function: { name: 'write_chapter' }, cache_control: existing }],
    });
    const snapshot = structuredClone(body);
    const marked = applyPromptCacheToBody(body);

    expect(marked).toEqual(snapshot);
    expect(body).toEqual(snapshot);
  });

  it('skips missing or unmarkable targets without inventing messages or tools', () => {
    const body = chatBody({
      messages: [{ role: 'user', content: '' }, { role: 'assistant', content: null }],
      tools: [],
    });
    delete body.model;
    const marked = applyPromptCacheToBody({ messages: [] });
    expect(marked).toEqual({ messages: [] });
    const unchanged = applyPromptCacheToBody(body);
    expect(unchanged).toEqual(body);
    expect(unchanged).not.toBe(body);
  });
});

const encoder = new TextEncoder();

function plainStream(): Response {
  const chunk = (delta: Record<string, unknown>, finish: string | null = null, choices = true): Record<string, unknown> => ({
    id: 'chatcmpl-cache',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: choices ? [{ index: 0, delta, finish_reason: finish }] : [],
  });
  const events = [
    chunk({ role: 'assistant', content: '好的。' }),
    chunk({}, 'stop'),
    {
      ...chunk({}, null, false),
      usage: { prompt_tokens: 120, completion_tokens: 20, total_tokens: 140 },
    },
  ];
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

async function captureRequestBody(settings: ModelSettings): Promise<Record<string, unknown>> {
  let captured: Record<string, unknown> = {};
  const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    captured = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return plainStream();
  }) as typeof fetch;
  const model = createHarnessModel(settings, fetchImpl, { sessionId: 'session-cache' });
  const result = streamText({
    model,
    system: '稳定系统提示',
    messages: [{ role: 'user', content: '写第一章' }],
    tools: {
      write_note: tool({
        description: '保存一条笔记',
        inputSchema: jsonSchema({ type: 'object', properties: { text: { type: 'string' } } }),
      }),
    },
    maxRetries: 0,
  });
  expect(await result.text).toBe('好的。');
  return captured;
}

describe('connection cache_control opt-in', () => {
  const baseSettings: ModelSettings = {
    baseUrl: 'https://gateway.test/v1',
    apiKey: 'test-key-not-real',
    model: 'mock-model',
    headersJson: '',
  };

  it('leaves the outgoing request untouched when the connection has not opted in', async () => {
    const body = await captureRequestBody(baseSettings);
    const messages = body.messages as Array<Record<string, unknown>>;
    expect(messages[0]).toEqual({ role: 'system', content: '稳定系统提示' });
    expect(messages.at(-1)).toEqual({ role: 'user', content: '写第一章' });
    expect(JSON.stringify(body)).not.toContain('cache_control');
  });

  it('writes system, last tool and last message breakpoints when the connection opted in', async () => {
    const body = await captureRequestBody({ ...baseSettings, cacheControl: true });
    const messages = body.messages as Array<Record<string, unknown>>;
    const tools = body.tools as Array<Record<string, unknown>>;
    const cache = { type: 'ephemeral' };

    expect(messages[0]).toEqual({
      role: 'system',
      content: [{ type: 'text', text: '稳定系统提示', cache_control: cache }],
    });
    expect(messages.at(-1)).toEqual({
      role: 'user',
      content: [{ type: 'text', text: '写第一章', cache_control: cache }],
    });
    expect(tools).toHaveLength(1);
    expect(tools[0]).toMatchObject({ type: 'function', cache_control: cache });
  });
});
