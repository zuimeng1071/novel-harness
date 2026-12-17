import { describe, expect, it } from 'vitest';
import { runAgentTurn, parseCustomHeaders } from '../src/core/agent.js';
import { createMemoryRepository } from '../src/store/memory.js';
import type { ModelSettings } from '../src/core/types.js';

const encoder = new TextEncoder();

function sse(events: unknown[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function chunk(delta: Record<string, unknown>, finish: string | null = null): Record<string, unknown> {
  return {
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function textStream(text: string): Response {
  const mid = Math.max(1, Math.floor(text.length / 2));
  return sse([
    chunk({ role: 'assistant', content: text.slice(0, mid) }),
    chunk({ content: text.slice(mid) }),
    chunk({}, 'stop'),
  ]);
}

function toolCallStream(args: Record<string, unknown>): Response {
  const serialized = JSON.stringify(args);
  const mid = Math.floor(serialized.length / 2);
  return sse([
    chunk({
      role: 'assistant',
      content: null,
      tool_calls: [
        { index: 0, id: 'call_write_chapter', type: 'function', function: { name: 'write_chapter', arguments: '' } },
      ],
    }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: serialized.slice(0, mid) } }] }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: serialized.slice(mid) } }] }),
    chunk({}, 'tool_calls'),
  ]);
}

const settings: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '{"X-Route":"test"}',
};

describe('parseCustomHeaders', () => {
  it('parses object values and rejects bad JSON', () => {
    expect(parseCustomHeaders('')).toEqual({});
    expect(parseCustomHeaders('{"X-Route":"novel","X-N":2}')).toEqual({ 'X-Route': 'novel', 'X-N': '2' });
    expect(() => parseCustomHeaders('[]')).toThrow(/JSON 对象/);
    expect(() => parseCustomHeaders('{"X": {}}')).toThrow(/字符串/);
    expect(() => parseCustomHeaders('{bad')).toThrow(/合法/);
  });
});

describe('runAgentTurn with AI SDK middleware', () => {
  it('streams a plain answer, persists user and assistant messages, and auto-titles', async () => {
    const repo = createMemoryRepository({
      settings: { baseUrl: settings.baseUrl, apiKey: settings.apiKey, model: 'mock-model' },
    });
    const session = await repo.createSession({ mode: 'idea' });
    const seen: Array<{ url: string; body: Record<string, unknown>; headers: Record<string, string> }> = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push({
        url: String(input),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
      });
      return textStream('先给你三个方向：**逆风翻盘**、旧案重提、以及一场雨夜交易。');
    }) as typeof fetch;

    const updates: string[] = [];
    const result = await runAgentTurn({
      repo,
      session,
      userText: '帮我想几个有反差感的仙侠脑洞',
      settings,
      fetchImpl,
      onUpdate: (message) => {
        if (message !== null) updates.push(JSON.stringify(message.parts));
      },
    });

    expect(result.error).toBeNull();
    expect(result.aborted).toBe(false);
    expect(result.assistantMessage).not.toBeNull();
    expect(result.title).toBe('帮我想几个有反差感的仙侠脑洞');
    expect(updates.length).toBeGreaterThan(0);

    const messages = await repo.listMessages(session.id);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    const assistant = messages[1]!;
    const textParts = assistant.parts.filter((part) => (part as { type: string }).type === 'text');
    expect(JSON.stringify(textParts)).toContain('逆风翻盘');
    expect(assistant.metadata?.status).toBe('done');

    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe('https://example.test/v1/chat/completions');
    expect(seen[0]!.headers['x-route']).toBe('test');
    expect(seen[0]!.headers.authorization).toBe('Bearer test-key-not-real');
    expect(seen[0]!.body.model).toBe('mock-model');
    expect(seen[0]!.body.stream).toBe(true);
    expect('temperature' in seen[0]!.body).toBe(false);
    expect(Array.isArray(seen[0]!.body.tools)).toBe(true);
    const system = (seen[0]!.body.messages as Array<{ role: string; content: string }>)[0]!;
    expect(system.role).toBe('system');
    expect(system.content).toContain('当前技能：脑洞');
    expect(system.content).not.toContain('AI 高频词');
  });

  it('executes a tool call, feeds the tool result back, and saves the chapter', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '杂役剑式' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    let call = 0;
    const requests: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      call += 1;
      if (call === 1) {
        return toolCallStream({
          chapterNo: 1,
          title: '一只碗',
          content: '# 第 1 章 一只碗\n\n天刚亮，林青已经把水缸挑满了。\n\n赵虎把册子合上：“这个月扣两碗。”',
        });
      }
      return textStream('第 1 章《一只碗》已经写到作品里了。');
    }) as typeof fetch;

    const result = await runAgentTurn({
      repo,
      session,
      userText: '写第一章，林青被克扣口粮',
      settings,
      fetchImpl,
    });

    expect(result.error).toBeNull();
    const docs = await repo.listDocuments(work.id);
    expect(docs).toHaveLength(1);
    expect(docs[0]!.path).toBe('chapters/001-一只碗.md');
    expect(docs[0]!.content).toContain('林青已经把水缸挑满了');
    expect(docs[0]!.content.startsWith('天刚亮')).toBe(true);
    expect(docs[0]!.content).not.toContain('# 第 1 章');

    const messages = await repo.listMessages(session.id);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    const parts = messages[1]!.parts as Array<{ type: string; state?: string; output?: unknown }>;
    const toolParts = parts.filter((part) => part.type === 'tool-write_chapter');
    expect(toolParts.length).toBeGreaterThanOrEqual(1);
    const successful = toolParts.find((part) => part.state === 'output-available');
    expect(JSON.stringify(successful?.output)).toContain('chapters/001-一只碗.md');

    expect(requests).toHaveLength(2);
    const secondMessages = requests[1]!.messages as Array<{ role: string; content: unknown }>;
    expect(secondMessages.some((m) => m.role === 'tool')).toBe(true);
    expect(JSON.stringify(secondMessages)).toContain('已保存第 1 章');
  });

  it('reports HTTP failures without persisting an empty assistant message', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: { message: 'invalid key' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;

    const result = await runAgentTurn({
      repo,
      session,
      userText: '你好',
      settings,
      fetchImpl,
    });

    expect(result.error).not.toBeNull();
    const messages = await repo.listMessages(session.id);
    expect(messages.map((m) => m.role)).toEqual(['user']);
  });

  it('replays an earlier tool result on the next user turn', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '杂役剑式' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const requests: Array<Record<string, unknown>> = [];
    let call = 0;
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      call += 1;
      if (call === 1) {
        return toolCallStream({
          chapterNo: 1,
          title: '启程',
          content: '第一章正文，写完了。',
        });
      }
      if (call === 2) return textStream('第一章已经写好。');
      return textStream('好的，下一章我会接着写。');
    }) as typeof fetch;

    await runAgentTurn({ repo, session, userText: '写第一章', settings, fetchImpl });
    const second = await runAgentTurn({ repo, session, userText: '继续写第二章吧', settings, fetchImpl });
    expect(second.error).toBeNull();
    expect(requests).toHaveLength(3);
    const secondTurnMessages = requests[2]!.messages as Array<{ role: string; content: unknown }>;
    expect(secondTurnMessages[0]!.role).toBe('system');
    expect(secondTurnMessages.some((m) => m.role === 'tool')).toBe(true);
    expect(JSON.stringify(secondTurnMessages)).toContain('chapters/001-启程.md');
    expect(secondTurnMessages.at(-1)).toMatchObject({ role: 'user' });
    const stored = await repo.listMessages(session.id);
    expect(stored.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
  });

  it('keeps partial text when the user stops generation', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'short' });
    const controller = new AbortController();
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(streamController) {
            streamController.enqueue(
              encoder.encode(`data: ${JSON.stringify(chunk({ role: 'assistant', content: '雨下到后半夜，' }))}\n\n`),
            );
            init?.signal?.addEventListener('abort', () => {
              streamController.error(new DOMException('Aborted', 'AbortError'));
            });
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      )) as typeof fetch;

    const result = await runAgentTurn({
      repo,
      session,
      userText: '写一个雨夜短篇',
      settings,
      fetchImpl,
      signal: controller.signal,
      onUpdate: (message) => {
        if (message !== null && JSON.stringify(message.parts).includes('雨下到后半夜')) {
          controller.abort();
        }
      },
    });

    expect(result.aborted).toBe(true);
    expect(result.error).toBeNull();
    const messages = await repo.listMessages(session.id);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(JSON.stringify(messages[1]!.parts)).toContain('雨下到后半夜');
    expect(messages[1]!.metadata?.status).toBe('interrupted');
  });

  it('surfaces automatic retry in status and message metadata', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: { message: 'overloaded' } }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        });
      }
      return textStream('重试之后写好了。');
    }) as typeof fetch;
    const statuses: Array<string | null> = [];

    const result = await runAgentTurn({
      repo,
      session,
      userText: '你好',
      settings,
      fetchImpl,
      onStatus: (text) => statuses.push(text),
    });

    expect(result.error).toBeNull();
    expect(result.retries).toBe(1);
    expect(statuses.some((text) => text?.includes('自动重试') === true)).toBe(true);
    expect(statuses.at(-1)).toBeNull();
    const messages = await repo.listMessages(session.id);
    expect(messages[1]!.metadata?.retries).toBe(1);
    expect(JSON.stringify(messages[1]!.parts)).toContain('重试之后写好了');
  });
});
