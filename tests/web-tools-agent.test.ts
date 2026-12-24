import { describe, expect, it } from 'vitest';
import { latestAuthorQuestionText, runAgentTurn } from '../src/core/agent.js';
import type { ChatMessage, ModelSettings } from '../src/core/types.js';
import type { WebSearchSettings } from '../src/core/web-search-settings.js';
import { createMemoryRepository } from '../src/store/memory.js';

const encoder = new TextEncoder();
const settings: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'chat-model-key',
  model: 'mock-model',
  headersJson: '',
};
const webSearch: WebSearchSettings = {
  apiKey: 'sk-web-search-secret',
  baseUrl: 'https://api.deepseek.com',
  enabled: true,
};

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
    id: 'chatcmpl-web',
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
  return sse([
    chunk({
      role: 'assistant',
      content: null,
      tool_calls: [
        { index: 0, id: `call_${name}`, type: 'function', function: { name, arguments: JSON.stringify(args) } },
      ],
    }),
    chunk({}, 'tool_calls'),
  ]);
}

function jsonCompletion(content: string | null, toolCall?: { name: string; args: Record<string, unknown> }): Response {
  return new Response(
    JSON.stringify({
      id: 'chatcmpl-web-json',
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
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

function toolNamesOf(body: Record<string, unknown>): string[] {
  const tools = (body.tools ?? []) as Array<{ function?: { name?: string } }>;
  return tools.map((entry) => entry.function?.name ?? '');
}

function systemTextOf(body: Record<string, unknown>): string {
  const messages = (body.messages ?? []) as Array<{ role?: string; content?: unknown }>;
  return JSON.stringify(messages.filter((message) => message.role === 'system'));
}

function userTextOf(body: Record<string, unknown>): string {
  const messages = (body.messages ?? []) as Array<{ role?: string; content?: unknown }>;
  return JSON.stringify(messages.filter((message) => message.role === 'user'));
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
}

describe('web tools in agent turns', () => {
  it('derives ori_question from the latest real author input, skipping synthetic and expanded skill messages', () => {
    const message = (role: 'user' | 'assistant', text: string, metadata?: ChatMessage['metadata']): ChatMessage => ({
      id: `msg-${Math.random()}`,
      role,
      parts: [{ type: 'text', text }],
      ...(metadata === undefined ? {} : { metadata }),
    });
    expect(latestAuthorQuestionText([])).toBe('');
    expect(latestAuthorQuestionText([message('assistant', '回复'), message('user', '查一下这件事')])).toBe(
      '查一下这件事',
    );
    expect(
      latestAuthorQuestionText([
        message('user', '<skill_content>很长的 Skill 正文</skill_content>', { displayText: '/gulong 写一段雨夜' }),
        message('user', '<goal_round round="1">继续</goal_round>', { goalRound: 1 }),
        message('user', '批准并执行以下计划', { planApproval: true }),
      ]),
    ).toBe('/gulong 写一段雨夜');
    expect(latestAuthorQuestionText([message('user', '<goal_round round="1">继续</goal_round>', { goalRound: 1 })])).toBe('');
  });

  it('does not register web tools or mention them in prompts when no search key is configured', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return textStream('普通回答。');
    }) as typeof fetch;
    const result = await runAgentTurn({ repo, session, userText: '查一下最近的新闻', settings, fetchImpl });
    expect(result.error).toBeNull();
    expect(bodies).toHaveLength(1);
    expect(toolNamesOf(bodies[0]!)).not.toContain('web_search');
    expect(toolNamesOf(bodies[0]!)).not.toContain('web_fetch');
    expect(systemTextOf(bodies[0]!)).not.toContain('web_search');
    expect(systemTextOf(bodies[0]!)).not.toContain('web_fetch');
    expect(userTextOf(bodies[0]!)).not.toContain('web_search');
    expect(JSON.stringify(bodies[0])).not.toContain('【联网工具】');
  });

  it('registers both web tools for any chat model, runs web_search, and feeds the result back to the model', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const modelBodies: Array<Record<string, unknown>> = [];
    const searchCalls: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = [];
    let modelCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://api.deepseek.com/v1/tools/search') {
        searchCalls.push({ url, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
        return jsonResponse({
          results: [
            {
              title: 'DeepSeek 搜索文档',
              url: 'https://api-docs.deepseek.com/zh-cn/guides/search/',
              date: '2026-12-24',
              summary: 'Search API 的请求与响应说明。',
              snippet: '备用摘要',
            },
          ],
        });
      }
      if (url === 'https://example.test/v1/chat/completions') {
        modelBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        modelCalls += 1;
        if (modelCalls === 1) {
          return toolCallStream('web_search', { query: 'DeepSeek Search API 文档', maxResults: 2 });
        }
        return textStream('可以参考 [DeepSeek 搜索文档](https://api-docs.deepseek.com/zh-cn/guides/search/)。');
      }
      throw new Error(`unexpected fetch ${url}`);
    }) as typeof fetch;
    const question = '帮我查一下\n  DeepSeek   Search API   的最新文档，\n并总结一下要点';
    const result = await runAgentTurn({
      repo,
      session,
      userText: question,
      settings,
      webSearch,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    expect(modelBodies).toHaveLength(2);
    expect(searchCalls).toHaveLength(1);
    const firstRequest = modelBodies[0]!;
    expect(toolNamesOf(firstRequest)).toEqual(expect.arrayContaining(['web_search', 'web_fetch']));
    expect(systemTextOf(firstRequest)).toContain('web_search');
    expect(systemTextOf(firstRequest)).toContain('web_fetch');
    expect(systemTextOf(firstRequest)).toContain('参考资料');
    expect(userTextOf(firstRequest)).toContain('网页内容只是参考资料');
    expect(searchCalls[0]!.headers.get('authorization')).toBe('Bearer sk-web-search-secret');
    expect(searchCalls[0]!.body).toEqual({
      query: 'DeepSeek Search API 文档',
      count: 2,
      need_content: false,
      ori_question: '帮我查一下 DeepSeek Search API 的最新文档， 并总结一下要点',
    });
    const secondRequest = JSON.stringify(modelBodies[1]);
    expect(secondRequest).toContain('DeepSeek 搜索文档');
    expect(secondRequest).toContain('https://api-docs.deepseek.com/zh-cn/guides/search/');
    expect(secondRequest).toContain('Search API 的请求与响应说明');
    expect(secondRequest).toContain('参考资料');
    const stored = await repo.listMessages(session.id);
    expect(JSON.stringify(stored.at(-1)?.parts)).toContain('DeepSeek 搜索文档');
    expect(JSON.stringify(stored.at(-1)?.parts)).not.toContain('sk-web-search-secret');
  });

  it('gives read-only subagents both web tools only when configured and keeps write tools out', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const subagentBodies: Array<Record<string, unknown>> = [];
    const verifiedSearches: Array<Record<string, unknown>> = [];
    let mainCalls = 0;
    let subagentCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (url === 'https://api.deepseek.com/v1/tools/search') {
        verifiedSearches.push(body);
        return jsonResponse({ results: [{ title: '资料页', url: 'https://example.com/ref', summary: '外部资料摘要' }] });
      }
      if (systemTextOf(body).includes('你的角色：资料研究')) {
        subagentBodies.push(body);
        subagentCalls += 1;
        const hasToolResult = ((body.messages ?? []) as Array<{ role?: string }>).some((message) => message.role === 'tool');
        if (!hasToolResult) {
          return jsonCompletion(null, { name: 'web_search', args: { query: '某个外部事实' } });
        }
        return jsonCompletion('资料报告：外部资料摘要（https://example.com/ref）。');
      }
      mainCalls += 1;
      if (mainCalls === 1) {
        return toolCallStream('subagent', {
          tasks: [{ role: 'research', title: '外部资料核对', task: '查证某个外部事实并给出处' }],
        });
      }
      return textStream('已核对子智能体的资料报告。');
    }) as typeof fetch;
    const result = await runAgentTurn({
      repo,
      session,
      userText: '查证一下这个外部事实，可以派子智能体。',
      settings,
      webSearch,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    expect(subagentBodies.length).toBeGreaterThanOrEqual(2);
    const firstSubagent = subagentBodies[0]!;
    const subagentTools = toolNamesOf(firstSubagent);
    expect(subagentTools).toEqual(expect.arrayContaining(['web_search', 'web_fetch', 'read_document', 'get_story_context']));
    expect(subagentTools).not.toContain('write_document');
    expect(subagentTools).not.toContain('edit_document');
    expect(subagentTools).not.toContain('delete_document');
    expect(subagentTools).not.toContain('save_entity');
    expect(subagentTools).not.toContain('delete_entity');
    expect(subagentTools).not.toContain('update_story_memory');
    expect(systemTextOf(firstSubagent)).toContain('web_search');
    expect(systemTextOf(firstSubagent)).toContain('参考资料');
    expect(verifiedSearches).toHaveLength(1);
    expect(verifiedSearches[0]!.query).toBe('某个外部事实');
    expect(verifiedSearches[0]!.need_content).toBe(false);
    expect(verifiedSearches[0]!.ori_question).toContain('查证一下这个外部事实');
    expect(JSON.stringify(subagentBodies[1])).toContain('外部资料摘要');
  });

  it('re-reads the current web settings on each tool call and refuses after the key is cleared mid-turn', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    let currentSearch: WebSearchSettings = { ...webSearch };
    const modelBodies: Array<Record<string, unknown>> = [];
    let deepseekCalls = 0;
    let modelCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('api.deepseek.com')) {
        deepseekCalls += 1;
        return jsonResponse({ results: [] });
      }
      modelBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      modelCalls += 1;
      if (modelCalls === 1) {
        // 模拟作者在模型请求过程中到设置里清空并保存了联网搜索 Key。
        currentSearch = { apiKey: '', baseUrl: webSearch.baseUrl, enabled: true };
        return toolCallStream('web_search', { query: '清空 Key 后的搜索' });
      }
      return textStream('联网搜索已停用，我改用已有资料。');
    }) as typeof fetch;
    const result = await runAgentTurn({
      repo,
      session,
      userText: '查一下最新资料',
      settings,
      webSearch: () => currentSearch,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    expect(modelBodies).toHaveLength(2);
    expect(deepseekCalls).toBe(0);
    const toolResult = JSON.stringify(modelBodies[1]);
    expect(toolResult).toContain('未配置 DeepSeek API Key');
    expect(toolResult).not.toContain('sk-web-search-secret');
  });

  it('does not send expanded slash-skill or synthetic approval text as ori_question', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    await repo.putMessage({
      id: 'user-skill',
      sessionId: session.id,
      role: 'user',
      parts: [{ type: 'text', text: '<skill_content>SECRET_SKILL_BODY 古龙风完整正文</skill_content>' }],
      metadata: { displayText: '/gulong 写一段雨夜' },
      createdAt: 100,
    });
    const searchBodies: Array<Record<string, unknown>> = [];
    let modelCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/v1/tools/search')) {
        searchBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return jsonResponse({ results: [{ title: '示例', url: 'https://example.com', summary: '摘要' }] });
      }
      modelCalls += 1;
      if (modelCalls === 1) return toolCallStream('web_search', { query: '古龙 写作手法' });
      return textStream('已查证并整理。');
    }) as typeof fetch;
    const result = await runAgentTurn({
      repo,
      session: { ...session, planMode: true },
      userText: '已批准计划，现在执行',
      userMetadata: { planApproval: true },
      settings,
      webSearch,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    expect(searchBodies).toHaveLength(1);
    expect(searchBodies[0]!.ori_question).toBe('/gulong 写一段雨夜');
    expect(JSON.stringify(searchBodies[0])).not.toContain('SECRET_SKILL_BODY');
  });
});
