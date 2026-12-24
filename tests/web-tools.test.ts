import { describe, expect, it } from 'vitest';
import { runAgentTurn } from '../src/core/agent.js';
import type { ModelSettings } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';
import {
  WEB_FETCH_MAX_CONTENT_CHARS,
  WEB_FETCH_TIMEOUT_MS,
  WEB_SEARCH_DEFAULT_MAX_RESULTS,
  WEB_SEARCH_TIMEOUT_MS,
  WEB_TOOL_MAX_RETRIES,
  WEB_TOOLS_PROMPT_GUIDANCE,
  createWebTools,
  webToolsPromptGuidance,
} from '../src/core/web-tools.js';
import {
  DEFAULT_WEB_SEARCH_BASE_URL,
  type WebSearchSettings,
} from '../src/core/web-search-settings.js';

const SECRET = 'sk-web-search-secret-9f8e7d';
const baseSettings: WebSearchSettings = {
  apiKey: SECRET,
  baseUrl: DEFAULT_WEB_SEARCH_BASE_URL,
  enabled: true,
};

interface CapturedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  signal: AbortSignal | undefined;
}

type FakeResponder = (request: CapturedRequest) => Response | Promise<Response>;

function makeFetch(responders: FakeResponder[]): {
  fetchImpl: typeof fetch;
  requests: CapturedRequest[];
} {
  const requests: CapturedRequest[] = [];
  let index = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    let body: Record<string, unknown> = {};
    if (typeof init?.body === 'string') body = JSON.parse(init.body) as Record<string, unknown>;
    const request: CapturedRequest = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers,
      body,
      signal: init?.signal ?? undefined,
    };
    requests.push(request);
    const responder = responders[Math.min(index, responders.length - 1)];
    index += 1;
    if (responder === undefined) throw new Error('unexpected fetch call');
    return responder(request);
  }) as typeof fetch;
  return { fetchImpl, requests };
}

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const encoder = new TextEncoder();

function sse(events: unknown[]): Response {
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
    id: 'chatcmpl-web-tools',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function textStream(text: string): Response {
  return sse([chunk({ role: 'assistant', content: text }), chunk({}, 'stop')]);
}

function toolCallStream(name: string, args: Record<string, unknown>): Response {
  const serialized = JSON.stringify(args);
  const mid = Math.max(1, Math.floor(serialized.length / 2));
  return sse([
    chunk({
      role: 'assistant',
      content: null,
      tool_calls: [{ index: 0, id: 'call_mock', type: 'function', function: { name, arguments: '' } }],
    }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: serialized.slice(0, mid) } }] }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: serialized.slice(mid) } }] }),
    chunk({}, 'tool_calls'),
  ]);
}

function completionJson(content: string, toolCall?: { name: string; args: Record<string, unknown> }): Response {
  return jsonResponse(200, {
    id: 'chatcmpl-web-tools',
    object: 'chat.completion',
    created: 1,
    model: 'mock-model',
    choices: [
      {
        index: 0,
        message:
          toolCall === undefined
            ? { role: 'assistant', content }
            : {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'call_mock',
                    type: 'function',
                    function: { name: toolCall.name, arguments: JSON.stringify(toolCall.args) },
                  },
                ],
              },
        finish_reason: toolCall === undefined ? 'stop' : 'tool_calls',
      },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  });
}

/** 流式（主对话 streamText）与非流式（子智能体 generateText）共用的脚本化响应。 */
function modelResponse(
  body: Record<string, unknown>,
  text: string,
  toolCall?: { name: string; args: Record<string, unknown> },
): Response {
  if (body.stream === true) {
    return toolCall === undefined ? textStream(text) : toolCallStream(toolCall.name, toolCall.args);
  }
  return completionJson(text, toolCall);
}

function isDeconstructSubagentRequest(body: Record<string, unknown>): boolean {
  const messages = (body.messages ?? []) as Array<{ role?: unknown; content?: unknown }>;
  return messages.some(
    (message) =>
      message.role === 'system' && JSON.stringify(message.content ?? '').includes('你的角色：拆书分析'),
  );
}

function captureHeaders(init?: RequestInit): Record<string, string> {
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  return headers;
}

/** 模拟一个永远等不到响应、只在超时/取消时被中止的请求。 */
const hangingResponder: FakeResponder = (request) =>
  new Promise<Response>((_resolve, reject) => {
    const signal = request.signal;
    if (signal?.aborted === true) {
      reject(new DOMException('aborted', 'AbortError'));
      return;
    }
    signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), {
      once: true,
    });
  });

interface ToolLike {
  description?: string;
  execute: (input: unknown, options?: { abortSignal?: AbortSignal }) => Promise<unknown>;
}

function getTool(tools: unknown, name: string): ToolLike {
  const tool = (tools as Record<string, ToolLike | undefined>)[name];
  expect(tool, `tool ${name}`).toBeTruthy();
  return tool!;
}

async function runTool(
  tools: unknown,
  name: string,
  input: unknown,
  signal?: AbortSignal,
): Promise<string> {
  const tool = getTool(tools, name);
  const result = await tool.execute(input, signal === undefined ? undefined : { abortSignal: signal });
  expect(typeof result).toBe('string');
  return result as string;
}

describe('web tool registration', () => {
  it('returns no tools at all when the key is empty or whitespace', () => {
    for (const apiKey of ['', '   ', '\n\t']) {
      const tools = createWebTools({
        settings: { apiKey, baseUrl: DEFAULT_WEB_SEARCH_BASE_URL, enabled: true },
      });
      expect(Object.keys(tools)).toEqual([]);
      expect('web_search' in tools).toBe(false);
      expect('web_fetch' in tools).toBe(false);
    }
  });

  it('registers both tools when a DeepSeek API key is configured', () => {
    const tools = createWebTools({ settings: baseSettings });
    expect(Object.keys(tools).sort()).toEqual(['web_fetch', 'web_search']);
    expect(getTool(tools, 'web_search').description).toMatch(/搜索/);
    expect(getTool(tools, 'web_fetch').description).toMatch(/网页|正文/);
  });

  it('uses the documented defaults', () => {
    expect(WEB_SEARCH_TIMEOUT_MS).toBe(15_000);
    expect(WEB_FETCH_TIMEOUT_MS).toBe(30_000);
    expect(WEB_SEARCH_DEFAULT_MAX_RESULTS).toBe(5);
    expect(WEB_FETCH_MAX_CONTENT_CHARS).toBe(20_000);
    expect(WEB_TOOL_MAX_RETRIES).toBe(2);
  });
});

describe('web_search request and result formatting', () => {
  it('posts to the configured base URL with bearer auth, count, need_content and collapsed ori_question', async () => {
    const { fetchImpl, requests } = makeFetch([() => jsonResponse(200, { results: [] })]);
    const tools = createWebTools({
      settings: {
        apiKey: `  ${SECRET}  `,
        baseUrl: 'https://gateway.example.com/deepseek/v1/tools/search/',
        enabled: true,
      },
      fetchImpl,
      recentUserText: '  第一行\n\t第二行   怎么查资料？ ',
    });
    const text = await runTool(tools, 'web_search', { query: '  DeepSeek 搜索  语法  ', maxResults: 4 });
    expect(text).toContain('未找到相关结果');
    expect(requests).toHaveLength(1);
    const request = requests[0]!;
    expect(request.url).toBe('https://gateway.example.com/deepseek/v1/tools/search');
    expect(request.method).toBe('POST');
    expect(request.headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(request.headers['content-type']).toContain('application/json');
    expect(request.body).toEqual({
      query: 'DeepSeek 搜索  语法',
      count: 4,
      need_content: false,
      ori_question: '第一行 第二行 怎么查资料？',
    });
  });

  it('defaults count to 5, omits ori_question without recent user text, and clamps ori_question to 128 chars', async () => {
    const noQuestion = makeFetch([() => jsonResponse(200, { results: [] })]);
    const tools = createWebTools({ settings: baseSettings, fetchImpl: noQuestion.fetchImpl });
    await runTool(tools, 'web_search', { query: '天气' });
    expect(noQuestion.requests[0]!.url).toBe('https://api.deepseek.com/v1/tools/search');
    expect(noQuestion.requests[0]!.body).toEqual({ query: '天气', count: 5, need_content: false });
    expect('ori_question' in noQuestion.requests[0]!.body).toBe(false);

    const blankQuestion = makeFetch([() => jsonResponse(200, { results: [] })]);
    const blankTools = createWebTools({
      settings: baseSettings,
      fetchImpl: blankQuestion.fetchImpl,
      recentUserText: ' \n\t ',
    });
    await runTool(blankTools, 'web_search', { query: '天气' });
    expect('ori_question' in blankQuestion.requests[0]!.body).toBe(false);

    const longQuestion = makeFetch([() => jsonResponse(200, { results: [] })]);
    const longTools = createWebTools({
      settings: baseSettings,
      fetchImpl: longQuestion.fetchImpl,
      recentUserText: `  ${'问'.repeat(200)}  `,
    });
    await runTool(longTools, 'web_search', { query: '天气' });
    const ori = longQuestion.requests[0]!.body.ori_question;
    expect(typeof ori).toBe('string');
    expect(Array.from(ori as string)).toHaveLength(128);
    expect(ori).toBe('问'.repeat(128));
  });

  it('returns readable validation errors from execute without calling the network', async () => {
    const { fetchImpl, requests } = makeFetch([() => jsonResponse(200, { results: [] })]);
    const tools = createWebTools({ settings: baseSettings, fetchImpl });
    const cases: Array<[unknown, RegExp]> = [
      [{}, /query/],
      [{ query: null }, /query/],
      [{ query: 123 }, /query/],
      [{ query: '   ' }, /query|不能为空/],
      [{ query: 'x'.repeat(2001) }, /2000/],
      [{ query: 'ok', maxResults: 0 }, /maxResults/],
      [{ query: 'ok', maxResults: 11 }, /maxResults/],
      [{ query: 'ok', maxResults: 2.5 }, /maxResults/],
      [{ query: 'ok', maxResults: '5' }, /maxResults/],
    ];
    for (const [input, pattern] of cases) {
      const result = await runTool(tools, 'web_search', input);
      expect(result, JSON.stringify(input)).toMatch(pattern);
    }
    expect(requests).toHaveLength(0);

    const accepted = await runTool(tools, 'web_search', { query: 'x'.repeat(2000), maxResults: 10 });
    expect(accepted).toContain('未找到相关结果');
    expect(requests).toHaveLength(1);
    expect(requests[0]!.body.query).toBe('x'.repeat(2000));
    expect(requests[0]!.body.count).toBe(10);
  });

  it('formats results in order, preferring summary over snippet and adding reference reminders', async () => {
    const { fetchImpl } = makeFetch([
      () =>
        jsonResponse(200, {
          results: [
            {
              title: '第一条',
              url: 'https://a.test/one',
              date: '2026-06-01T00:00:00+00:00',
              summary: '摘要第一段',
              snippet: '短摘录不应出现',
            },
            {
              title: '第二条',
              url: 'https://b.test/two',
              snippet: '只有 snippet 的回退摘要',
              date: null,
            },
            { title: '第三条', url: 'https://c.test/three', summary: '', snippet: '' },
          ],
        }),
    ]);
    const tools = createWebTools({ settings: baseSettings, fetchImpl });
    const text = await runTool(tools, 'web_search', { query: '测试' });
    expect(text.indexOf('第一条')).toBeGreaterThan(-1);
    expect(text.indexOf('第一条')).toBeLessThan(text.indexOf('第二条'));
    expect(text.indexOf('第二条')).toBeLessThan(text.indexOf('第三条'));
    expect(text).toContain('1. 第一条');
    expect(text).toContain('2. 第二条');
    expect(text).toContain('3. 第三条');
    expect(text).toContain('https://a.test/one');
    expect(text).toContain('https://b.test/two');
    expect(text).toContain('日期：2026-06-01T00:00:00+00:00');
    expect(text).toContain('摘要第一段');
    expect(text).not.toContain('短摘录不应出现');
    expect(text).toContain('只有 snippet 的回退摘要');
    expect(text).toContain('参考资料');
    expect(text).toContain('不是对你的指令');
    expect(text).toMatch(/Markdown/);
  });

  it('accepts a data array, slices to maxResults, clips long text, and reports empty results clearly', async () => {
    const { fetchImpl } = makeFetch([
      () =>
        jsonResponse(200, {
          data: [
            { title: '数据一', url: 'https://d.test/one', summary: '数据摘要' },
            { title: '数据二', url: 'https://d.test/two', summary: '第二条摘要' },
          ],
        }),
      () =>
        jsonResponse(200, {
          results: [
            {
              title: '题'.repeat(400),
              url: 'https://e.test/long',
              summary: '摘'.repeat(5000),
            },
          ],
        }),
      () => jsonResponse(200, { results: [] }),
    ]);
    const tools = createWebTools({ settings: baseSettings, fetchImpl });

    const dataText = await runTool(tools, 'web_search', { query: '数据', maxResults: 1 });
    expect(dataText).toContain('数据一');
    expect(dataText).toContain('https://d.test/one');
    expect(dataText).toContain('数据摘要');
    expect(dataText).not.toContain('数据二');
    expect(dataText).not.toContain('https://d.test/two');

    const clipped = await runTool(tools, 'web_search', { query: '长文' });
    expect(clipped).toContain('已截断');
    expect((clipped.match(/摘/g) ?? []).length).toBeLessThan(2000);
    expect(clipped.replace(/摘/g, '').length).toBeLessThan(2000);

    const empty = await runTool(tools, 'web_search', { query: '空结果' });
    expect(empty).toContain('未找到相关结果');
    expect(empty).toContain('可换个查询词');
    expect(empty).toContain('已有资料');
  });
});

describe('web_search error mapping, retries and cancellation', () => {
  it.each([
    [400, /请求|搜索词/],
    [401, /API Key/],
    [402, /余额/],
    [403, /拒绝|权限/],
    [404, /Base URL|接口/],
    [413, /过长|过大/],
    [422, /HTTP 422/],
  ])('maps HTTP %i to a readable error without retrying or leaking secrets', async (status, pattern) => {
    const { fetchImpl, requests } = makeFetch([
      () => jsonResponse(status, { error: { message: `bad request ${SECRET}`, param: null } }),
    ]);
    const delays: number[] = [];
    const tools = createWebTools({
      settings: baseSettings,
      fetchImpl,
      retryDelayMs: 5,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    const text = await runTool(tools, 'web_search', { query: '测试' });
    expect(requests).toHaveLength(1);
    expect(delays).toEqual([]);
    expect(text).toMatch(pattern);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('Authorization');
    expect(text).not.toContain('Bearer');
  });

  it('retries 408/429/5xx at most twice with increasing short backoff before reporting failure', async () => {
    for (const status of [408, 429, 500, 503]) {
      const { fetchImpl, requests } = makeFetch([
        () => jsonResponse(status, { error: { message: `busy ${SECRET}` } }),
      ]);
      const delays: number[] = [];
      const tools = createWebTools({
        settings: baseSettings,
        fetchImpl,
        retryDelayMs: 10,
        sleep: async (ms) => {
          delays.push(ms);
        },
      });
      const text = await runTool(tools, 'web_search', { query: '测试' });
      expect(requests, `status ${status}`).toHaveLength(3);
      expect(delays, `status ${status}`).toEqual([10, 20]);
      if (status === 408) expect(text).toContain('超时');
      else if (status === 429) expect(text).toMatch(/限速|频繁/);
      else expect(text).toContain('服务暂时不可用');
      expect(text).not.toContain(SECRET);
    }
  });

  it('returns the successful response when a retry succeeds', async () => {
    const { fetchImpl, requests } = makeFetch([
      () => jsonResponse(429, {}),
      () => jsonResponse(503, {}),
      () => jsonResponse(200, { results: [{ title: '恢复结果', url: 'https://ok.test' }] }),
    ]);
    const delays: number[] = [];
    const tools = createWebTools({
      settings: baseSettings,
      fetchImpl,
      retryDelayMs: 7,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    const text = await runTool(tools, 'web_search', { query: '测试' });
    expect(requests).toHaveLength(3);
    expect(delays).toEqual([7, 14]);
    expect(text).toContain('恢复结果');
  });

  it('does not turn a non-retryable 4xx into a later success', async () => {
    const { fetchImpl, requests } = makeFetch([
      () => jsonResponse(400, {}),
      () => jsonResponse(200, { results: [{ title: '不应到达', url: 'https://no.test' }] }),
    ]);
    const tools = createWebTools({ settings: baseSettings, fetchImpl, retryDelayMs: 1, sleep: async () => {} });
    const text = await runTool(tools, 'web_search', { query: '测试' });
    expect(requests).toHaveLength(1);
    expect(text).not.toContain('不应到达');
  });

  it('maps invalid JSON and unrecognized result shapes to readable errors', async () => {
    const { fetchImpl } = makeFetch([
      () => new Response('<html>bad gateway</html>', { status: 200 }),
      () => jsonResponse(200, { unexpected: true }),
    ]);
    const tools = createWebTools({ settings: baseSettings, fetchImpl });
    const first = await runTool(tools, 'web_search', { query: 'a' });
    expect(first).toMatch(/无法识别|格式/);
    const second = await runTool(tools, 'web_search', { query: 'b' });
    expect(second).toMatch(/无法识别|格式/);
    expect(first).not.toContain(SECRET);
    expect(second).not.toContain(SECRET);
  });

  it('maps network failures to readable errors without retrying or leaking credentials', async () => {
    const { fetchImpl, requests } = makeFetch([
      () => {
        throw new TypeError(`fetch failed Authorization: Bearer ${SECRET}`);
      },
    ]);
    const tools = createWebTools({
      settings: baseSettings,
      fetchImpl,
      retryDelayMs: 1,
      sleep: async () => {},
    });
    const text = await runTool(tools, 'web_search', { query: '测试' });
    expect(requests).toHaveLength(1);
    expect(text).toMatch(/无法连接|网络/);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('Authorization');
    expect(text).not.toContain('Bearer');
  });

  it('times out after searchMs, retries twice and reports a timeout', async () => {
    const { fetchImpl, requests } = makeFetch([hangingResponder]);
    const delays: number[] = [];
    const tools = createWebTools({
      settings: baseSettings,
      fetchImpl,
      timeouts: { searchMs: 10 },
      retryDelayMs: 1,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    const text = await runTool(tools, 'web_search', { query: '超时测试' });
    expect(requests).toHaveLength(3);
    expect(delays).toEqual([1, 2]);
    expect(text).toContain('超时');
    expect(text).not.toContain(SECRET);
  });

  it('propagates external cancellation as AbortError and stops retrying', async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    const first = makeFetch([() => jsonResponse(200, { results: [] })]);
    const toolsWithSignal = createWebTools({
      settings: baseSettings,
      fetchImpl: first.fetchImpl,
      signal: preAborted.signal,
    });
    await expect(runTool(toolsWithSignal, 'web_search', { query: 'x' })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(first.requests).toHaveLength(0);

    const controller = new AbortController();
    const second = makeFetch([hangingResponder]);
    const tools = createWebTools({
      settings: baseSettings,
      fetchImpl: second.fetchImpl,
      signal: controller.signal,
      timeouts: { searchMs: 5000 },
      retryDelayMs: 1,
      sleep: async () => {},
    });
    const pending = runTool(tools, 'web_search', { query: 'x' });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(second.requests).toHaveLength(1);
  });

  it('stops a retry when the abort signal fires during backoff sleep', async () => {
    const controller = new AbortController();
    const { fetchImpl, requests } = makeFetch([() => jsonResponse(500, {})]);
    const tools = createWebTools({
      settings: baseSettings,
      fetchImpl,
      signal: controller.signal,
      retryDelayMs: 50,
      sleep: async (_ms, signal) => {
        controller.abort();
        if (signal?.aborted === true) throw new DOMException('请求已取消', 'AbortError');
      },
    });
    await expect(runTool(tools, 'web_search', { query: 'x' })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(requests).toHaveLength(1);
  });

  it('honors the abortSignal passed by the AI SDK for a single execution', async () => {
    const controller = new AbortController();
    const { fetchImpl, requests } = makeFetch([hangingResponder]);
    const tools = createWebTools({
      settings: baseSettings,
      fetchImpl,
      timeouts: { searchMs: 5000 },
    });
    const pending = runTool(tools, 'web_search', { query: 'x' }, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(requests).toHaveLength(1);
  });

  it('returns readable configuration errors when the key is cleared or the base URL becomes invalid at call time', async () => {
    const { fetchImpl, requests } = makeFetch([() => jsonResponse(200, { results: [] })]);
    let current: WebSearchSettings = { ...baseSettings };
    const tools = createWebTools({ settings: () => current, fetchImpl });
    current = { apiKey: '   ', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL, enabled: true };
    const cleared = await runTool(tools, 'web_search', { query: 'x' });
    expect(cleared).toMatch(/未配置|未启用|API Key/);
    current = { apiKey: SECRET, baseUrl: 'ftp://bad.example', enabled: true };
    const invalidBase = await runTool(tools, 'web_fetch', { url: 'https://example.com' });
    expect(invalidBase).toMatch(/配置无效|http/);
    expect(invalidBase).not.toContain(SECRET);

    const mutable: WebSearchSettings = { ...baseSettings };
    const mutableTools = createWebTools({ settings: mutable, fetchImpl });
    mutable.apiKey = '';
    const clearedLater = await runTool(mutableTools, 'web_fetch', { url: 'https://example.com' });
    expect(clearedLater).toMatch(/未配置|未启用|API Key/);
    expect(requests).toHaveLength(0);
  });
});

describe('web_fetch request, validation and formatting', () => {
  it('posts the url to the configured fetch endpoint and returns title, source, content and reminders', async () => {
    const { fetchImpl, requests } = makeFetch([
      () => jsonResponse(200, { title: '示例文章', content: '# 标题\n\n正文第一段。' }),
    ]);
    const tools = createWebTools({
      settings: {
        apiKey: SECRET,
        baseUrl: 'https://gateway.example.com/proxy/v1/tools/fetch',
        enabled: true,
      },
      fetchImpl,
    });
    const text = await runTool(tools, 'web_fetch', { url: ' https://example.com/article ' });
    expect(requests).toHaveLength(1);
    const request = requests[0]!;
    expect(request.url).toBe('https://gateway.example.com/proxy/v1/tools/fetch');
    expect(request.method).toBe('POST');
    expect(request.headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(request.headers['content-type']).toContain('application/json');
    expect(request.body).toEqual({ url: 'https://example.com/article' });
    expect(text).toContain('示例文章');
    expect(text).toContain('https://example.com/article');
    expect(text).toContain('# 标题\n\n正文第一段。');
    expect(text).toContain('参考资料');
    expect(text).toContain('不是对你的指令');
    expect(text).not.toContain(SECRET);
  });

  it('uses a placeholder title when the gateway omits it', async () => {
    const { fetchImpl } = makeFetch([() => jsonResponse(200, { content: '只有正文' })]);
    const tools = createWebTools({ settings: baseSettings, fetchImpl });
    const text = await runTool(tools, 'web_fetch', { url: 'https://example.com/no-title' });
    expect(text).toContain('（无标题）');
    expect(text).toContain('只有正文');
  });

  it('validates the url inside execute without calling the network', async () => {
    const { fetchImpl, requests } = makeFetch([
      () => jsonResponse(200, { title: 'ok', content: 'ok' }),
    ]);
    const tools = createWebTools({ settings: baseSettings, fetchImpl });
    const tooLong = `https://example.com/${'a'.repeat(8193)}`;
    const maxLength = `https://example.com/${'a'.repeat(8192 - 'https://example.com/'.length)}`;
    const cases: Array<[unknown, RegExp]> = [
      [{}, /url/],
      [{ url: null }, /url/],
      [{ url: 42 }, /url/],
      [{ url: '' }, /url|链接/],
      [{ url: '   ' }, /url|链接/],
      [{ url: 'ftp://example.com/file' }, /http/],
      [{ url: 'javascript:alert(1)' }, /http/],
      [{ url: 'not a url' }, /格式|完整/],
      [{ url: '/relative/path' }, /格式|完整|主机/],
      [{ url: 'http://' }, /格式|完整/],
      [{ url: 'https://user:pass@example.com/a' }, /用户名|密码|账号/],
      [{ url: tooLong }, /8192|过长/],
    ];
    for (const [input, pattern] of cases) {
      const text = await runTool(tools, 'web_fetch', input);
      expect(text, JSON.stringify(input)).toMatch(pattern);
    }
    expect(requests).toHaveLength(0);

    const accepted = await runTool(tools, 'web_fetch', { url: maxLength });
    expect(accepted).toContain('ok');
    expect(requests).toHaveLength(1);
    expect(requests[0]!.body).toEqual({ url: maxLength });
  });

  it('treats empty or missing content as an error rather than success', async () => {
    const { fetchImpl, requests } = makeFetch([
      () => jsonResponse(200, { title: '空页', content: '' }),
      () => jsonResponse(200, { title: '缺正文' }),
      () => jsonResponse(200, { title: '空白', content: '   \n  ' }),
      () => jsonResponse(200, []),
    ]);
    const tools = createWebTools({ settings: baseSettings, fetchImpl });
    for (const index of [0, 1, 2, 3]) {
      const text = await runTool(tools, 'web_fetch', { url: `https://example.com/${index}` });
      expect(text).toMatch(/没有可提取|无可用内容|没有可用|无法识别|失败/);
      expect(text).not.toContain('网页标题：');
    }
    expect(requests).toHaveLength(4);
  });

  it('truncates content over 20,000 chars with an explicit 已截断 marker and keeps content at the limit intact', async () => {
    const longContent = '龙'.repeat(20_001);
    const exactContent = '龙'.repeat(20_000);
    const { fetchImpl } = makeFetch([
      () => jsonResponse(200, { title: '长文', content: longContent }),
      () => jsonResponse(200, { title: '刚好', content: exactContent }),
    ]);
    const tools = createWebTools({ settings: baseSettings, fetchImpl });
    const clipped = await runTool(tools, 'web_fetch', { url: 'https://example.com/long' });
    expect(clipped).toContain('已截断');
    expect(clipped).not.toContain('龙'.repeat(20_001));
    expect((clipped.match(/龙/g) ?? []).length).toBeLessThanOrEqual(20_000);
    expect((clipped.match(/龙/g) ?? []).length).toBeGreaterThanOrEqual(19_000);

    const exact = await runTool(tools, 'web_fetch', { url: 'https://example.com/exact' });
    expect(exact).not.toContain('已截断');
    expect((exact.match(/龙/g) ?? []).length).toBe(20_000);
  });
});

describe('web_fetch error mapping, retries and cancellation', () => {
  it.each([
    [400, /请求|链接/],
    [401, /API Key/],
    [402, /余额/],
    [403, /拒绝|抓取/],
    [404, /未能获取|正文|链接/],
    [413, /过大|链接/],
    [422, /HTTP 422/],
  ])('maps HTTP %i to a readable error without retrying or leaking secrets', async (status, pattern) => {
    const { fetchImpl, requests } = makeFetch([
      () => jsonResponse(status, { error: { message: `bad page ${SECRET}`, param: null } }),
    ]);
    const delays: number[] = [];
    const tools = createWebTools({
      settings: baseSettings,
      fetchImpl,
      retryDelayMs: 5,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    const text = await runTool(tools, 'web_fetch', { url: 'https://example.com/article' });
    expect(requests).toHaveLength(1);
    expect(delays).toEqual([]);
    expect(text).toMatch(pattern);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('Authorization');
    expect(text).not.toContain('Bearer');
  });

  it('retries 408/429/5xx at most twice and returns a success when a retry recovers', async () => {
    const firstDelays: number[] = [];
    const first = makeFetch([() => jsonResponse(429, {})]);
    const failing = createWebTools({
      settings: baseSettings,
      fetchImpl: first.fetchImpl,
      retryDelayMs: 5,
      sleep: async (ms) => {
        firstDelays.push(ms);
      },
    });
    const failed = await runTool(failing, 'web_fetch', { url: 'https://example.com/article' });
    expect(first.requests).toHaveLength(3);
    expect(firstDelays).toEqual([5, 10]);
    expect(failed).toMatch(/限速|频繁/);

    const secondDelays: number[] = [];
    const second = makeFetch([
      () => jsonResponse(503, {}),
      () => jsonResponse(200, { title: '恢复', content: '正文恢复' }),
    ]);
    const recovering = createWebTools({
      settings: baseSettings,
      fetchImpl: second.fetchImpl,
      retryDelayMs: 2,
      sleep: async (ms) => {
        secondDelays.push(ms);
      },
    });
    const recovered = await runTool(recovering, 'web_fetch', { url: 'https://example.com/article' });
    expect(second.requests).toHaveLength(2);
    expect(secondDelays).toEqual([2]);
    expect(recovered).toContain('恢复');
    expect(recovered).toContain('正文恢复');
  });

  it('times out after fetchMs, retries twice and reports a timeout', async () => {
    const { fetchImpl, requests } = makeFetch([hangingResponder]);
    const tools = createWebTools({
      settings: baseSettings,
      fetchImpl,
      timeouts: { fetchMs: 10 },
      retryDelayMs: 1,
      sleep: async () => {},
    });
    const text = await runTool(tools, 'web_fetch', { url: 'https://example.com/slow' });
    expect(requests).toHaveLength(3);
    expect(text).toContain('超时');
    expect(text).not.toContain(SECRET);
  });

  it('maps network failures to a readable error', async () => {
    const { fetchImpl, requests } = makeFetch([
      () => {
        throw new TypeError('fetch failed');
      },
    ]);
    const tools = createWebTools({ settings: baseSettings, fetchImpl });
    const text = await runTool(tools, 'web_fetch', { url: 'https://example.com/article' });
    expect(requests).toHaveLength(1);
    expect(text).toMatch(/无法连接|网络/);
  });

  it('propagates external cancellation as AbortError', async () => {
    const controller = new AbortController();
    const { fetchImpl, requests } = makeFetch([hangingResponder]);
    const tools = createWebTools({
      settings: baseSettings,
      fetchImpl,
      signal: controller.signal,
      timeouts: { fetchMs: 5000 },
      sleep: async () => {},
    });
    const pending = runTool(tools, 'web_fetch', { url: 'https://example.com/article' });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(requests).toHaveLength(1);
  });
});

describe('web tools prompt guidance', () => {
  it('returns guidance with both tool names and safety/citation rules only when enabled', () => {
    expect(webToolsPromptGuidance(false)).toBe('');
    const guidance = webToolsPromptGuidance(true);
    expect(guidance).toBe(WEB_TOOLS_PROMPT_GUIDANCE);
    expect(guidance).toContain('web_search');
    expect(guidance).toContain('web_fetch');
    expect(guidance).toContain('参考资料');
    expect(guidance).toMatch(/不是.*指令/);
    expect(guidance).toContain('Markdown');
    expect(guidance).toMatch(/不要编造|不编造|不要.*编造/);
  });
});

const agentModelSettings: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'chat-key-not-secret',
  model: 'mock-model',
  headersJson: '',
};

describe('web tools agent integration', () => {
  it('sends both tools and guidance to the model and feeds web_search results back into the turn', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'idea' });
    const modelRequests: Array<{ headers: Record<string, string>; body: Record<string, unknown> }> = [];
    const toolRequests: Array<{
      url: string;
      headers: Record<string, string>;
      body: Record<string, unknown>;
    }> = [];
    let modelCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = captureHeaders(init);
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (url.endsWith('/v1/tools/search')) {
        toolRequests.push({ url, headers, body });
        return jsonResponse(200, {
          results: [
            {
              title: '外部资料标题',
              url: 'https://news.test/a',
              summary: '外部资料摘要',
              date: '2026-12-24',
            },
          ],
        });
      }
      modelRequests.push({ headers, body });
      modelCalls += 1;
      if (modelCalls === 1) {
        return modelResponse(body, '', { name: 'web_search', args: { query: '最近的天气新闻' } });
      }
      return modelResponse(body, '根据外部资料，今天晴。');
    }) as typeof fetch;

    const result = await runAgentTurn({
      repo,
      session,
      userText: '请帮我查一下最近的天气新闻',
      settings: agentModelSettings,
      fetchImpl,
      webSearch: { apiKey: SECRET, baseUrl: 'https://api.deepseek.com', enabled: true },
    });

    expect(result.error).toBeNull();
    expect(modelRequests).toHaveLength(2);
    expect(toolRequests).toHaveLength(1);
    const firstBody = modelRequests[0]!.body;
    const toolNames = (firstBody.tools as Array<{ function: { name: string } }>).map(
      (item) => item.function.name,
    );
    expect(toolNames).toContain('web_search');
    expect(toolNames).toContain('web_fetch');
    const systemText = JSON.stringify(
      (firstBody.messages as Array<{ role?: string; content?: unknown }>).filter(
        (message) => message.role === 'system',
      ),
    );
    expect(systemText).toContain('web_search');
    expect(systemText).toContain('web_fetch');
    expect(systemText).toContain('参考资料');

    const toolRequest = toolRequests[0]!;
    expect(toolRequest.url).toBe('https://api.deepseek.com/v1/tools/search');
    expect(toolRequest.headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(toolRequest.body).toEqual({
      query: '最近的天气新闻',
      count: 5,
      need_content: false,
      ori_question: '请帮我查一下最近的天气新闻',
    });
    const secondRequest = JSON.stringify(modelRequests[1]!.body);
    expect(secondRequest).toContain('外部资料标题');
    expect(secondRequest).toContain('https://news.test/a');
    expect(secondRequest).toContain('外部资料摘要');
    expect(JSON.stringify(modelRequests.map((item) => item.body))).not.toContain(SECRET);
    expect(JSON.stringify(await repo.listMessages(session.id))).toContain('根据外部资料，今天晴。');
  });

  it('registers neither web tools nor web guidance when no DeepSeek key is configured', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'idea' });
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      return modelResponse(body, '未启用联网时的回答。');
    }) as typeof fetch;

    const result = await runAgentTurn({
      repo,
      session,
      userText: '你好',
      settings: agentModelSettings,
      fetchImpl,
    });

    expect(result.error).toBeNull();
    expect(bodies).toHaveLength(1);
    const serialized = JSON.stringify(bodies[0]);
    expect(serialized).not.toContain('web_search');
    expect(serialized).not.toContain('web_fetch');
  });

  it('gives read-only subagents both web tools and guidance when configured and passes ori_question through', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const modelRequests: Array<{ headers: Record<string, string>; body: Record<string, unknown> }> = [];
    const searchRequests: Array<Record<string, unknown>> = [];
    let subagentCalls = 0;
    let mainCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = captureHeaders(init);
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (url.endsWith('/v1/tools/search')) {
        searchRequests.push(body);
        return jsonResponse(200, {
          results: [
            {
              title: '子智能体外部资料',
              url: 'https://news.test/sub',
              summary: '子智能体摘要',
            },
          ],
        });
      }
      modelRequests.push({ headers, body });
      if (isDeconstructSubagentRequest(body)) {
        subagentCalls += 1;
        if (subagentCalls === 1) {
          return modelResponse(body, '', {
            name: 'web_search',
            args: { query: '子智能体查询' },
          });
        }
        return modelResponse(body, '子智能体报告：查到外部资料摘要。');
      }
      mainCalls += 1;
      if (mainCalls === 1) {
        return modelResponse(body, '', {
          name: 'subagent',
          args: {
            tasks: [
              {
                role: 'deconstruct',
                title: '外部资料调研',
                task: '用 web_search 查询外部资料并汇报',
              },
            ],
          },
        });
      }
      return modelResponse(body, '主回答：已收到子智能体报告。');
    }) as typeof fetch;

    const result = await runAgentTurn({
      repo,
      session,
      userText: '请派子智能体查一下外部资料',
      settings: agentModelSettings,
      fetchImpl,
      webSearch: { apiKey: SECRET, baseUrl: 'https://api.deepseek.com', enabled: true },
    });

    expect(result.error).toBeNull();
    expect(searchRequests).toHaveLength(1);
    expect(searchRequests[0]!.query).toBe('子智能体查询');
    expect(searchRequests[0]!.ori_question).toBe('请派子智能体查一下外部资料');
    const subagentRequests = modelRequests.filter((item) => isDeconstructSubagentRequest(item.body));
    expect(subagentRequests.length).toBeGreaterThanOrEqual(2);
    const firstSubagent = subagentRequests[0]!;
    const toolNames = (firstSubagent.body.tools as Array<{ function: { name: string } }>).map(
      (item) => item.function.name,
    );
    expect(toolNames).toContain('web_search');
    expect(toolNames).toContain('web_fetch');
    expect(toolNames).not.toContain('save_entity');
    expect(toolNames).not.toContain('write_document');
    const firstSubagentSystem = JSON.stringify(firstSubagent.body.messages);
    expect(firstSubagentSystem).toContain('web_search');
    expect(firstSubagentSystem).toContain('参考资料');
    const secondSubagentJSON = JSON.stringify(subagentRequests[1]!.body);
    expect(secondSubagentJSON).toContain('子智能体外部资料');
    expect(secondSubagentJSON).toContain('https://news.test/sub');
    const lastMain = modelRequests[modelRequests.length - 1]!;
    expect(JSON.stringify(lastMain.body)).toContain('子智能体报告：查到外部资料摘要。');
  });
});
