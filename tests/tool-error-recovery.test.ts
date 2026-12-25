import { describe, expect, it } from 'vitest';
import { runAgentTurn } from '../src/core/agent.js';
import type { ModelSettings, WorkEntity } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

const encoder = new TextEncoder();
const settings: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '',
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
    id: 'chatcmpl-tool-error',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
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

function textStream(text: string): Response {
  return sse([chunk({ role: 'assistant', content: text }), chunk({}, 'stop')]);
}

function scriptedFetch(responses: Response[]) {
  const bodies: Array<Record<string, unknown>> = [];
  let index = 0;
  const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    const response = responses[index];
    index += 1;
    if (response === undefined) throw new Error(`unexpected request #${index}`);
    return response;
  }) as typeof fetch;
  return { fetchImpl, bodies };
}

function toolMessagesOf(body: Record<string, unknown>): string {
  const messages = (body.messages ?? []) as Array<{ role?: string; content?: unknown }>;
  return JSON.stringify(messages.filter((message) => message.role === 'tool'));
}

function entity(workId: string, overrides: Partial<WorkEntity> = {}): WorkEntity {
  return {
    id: 'entity-1',
    workId,
    kind: 'character',
    name: '林青',
    aliases: [],
    summary: '杂役房少年。',
    details: '',
    createdAt: 10,
    updatedAt: 10,
    ...overrides,
  };
}

describe('tool execution error recovery', () => {
  it('returns an unexpected tool exception as a readable tool result and lets the model fix it in the same turn', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    const originalCreateWork = repo.createWork.bind(repo);
    let createCalls = 0;
    repo.createWork = async (input) => {
      createCalls += 1;
      if (createCalls === 1) throw new Error('模拟存储写入故障');
      return originalCreateWork(input);
    };
    const { fetchImpl, bodies } = scriptedFetch([
      toolCallStream('create_work', { title: '长夜行' }),
      toolCallStream('create_work', { title: '长夜行' }),
      textStream('已重新尝试并创建作品《长夜行》。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session,
      userText: '新建一部《长夜行》',
      settings,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    expect(createCalls).toBe(2);
    expect(bodies).toHaveLength(3);
    const toolResult = toolMessagesOf(bodies[1]!);
    expect(toolResult).toContain('工具执行失败');
    expect(toolResult).toContain('create_work');
    expect(toolResult).toContain('模拟存储写入故障');
    expect(toolResult).toContain('下一步');
    // 模型显式决定再次调用后成功，绑定也恢复了。
    expect((await repo.listWorks()).map((work) => work.title)).toEqual(['长夜行']);
    expect((await repo.getSession(session.id))?.workspaceId).not.toBeNull();
  });

  it('does not automatically replay a failed write when the model chooses not to retry', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    let createCalls = 0;
    repo.createWork = async () => {
      createCalls += 1;
      throw new Error('磁盘只读');
    };
    const { fetchImpl, bodies } = scriptedFetch([
      toolCallStream('create_work', { title: '长夜行' }),
      textStream('创建失败了，存储暂时不可写，请检查后再试。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session,
      userText: '新建一部《长夜行》',
      settings,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    expect(createCalls).toBe(1);
    expect(bodies).toHaveLength(2);
    expect(toolMessagesOf(bodies[1]!)).toContain('工具执行失败');
    expect(await repo.listWorks()).toEqual([]);
    expect(JSON.stringify(result.assistantMessage?.parts)).toContain('创建失败');
  });

  it('keeps business refusals as their existing readable text instead of a generic execution error', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    await repo.putEntity(entity(work.id, { locked: true, lockedAt: 5 }));
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const { fetchImpl, bodies } = scriptedFetch([
      toolCallStream('delete_entity', { entityId: 'entity-1' }),
      textStream('这张设定卡被作者锁定了，不能删除。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session,
      userText: '删掉林青的设定卡',
      settings,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    const toolResult = toolMessagesOf(bodies[1]!);
    expect(toolResult).toContain('已锁定');
    expect(toolResult).toContain('解锁');
    expect(toolResult).not.toContain('工具执行失败');
    expect(await repo.getEntity(work.id, 'entity-1')).not.toBeNull();
  });

  it('keeps thrown business refusals (missing document, bad switch target) as readable text', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const { fetchImpl, bodies } = scriptedFetch([
      toolCallStream('read_document', { path: 'notes/missing.md' }),
      toolCallStream('switch_work', { title: '不存在的书' }),
      textStream('文档和作品都找不到。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session,
      userText: '读一下设定笔记',
      settings,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    expect(toolMessagesOf(bodies[1]!)).toContain('找不到文档');
    expect(toolMessagesOf(bodies[1]!)).not.toContain('工具执行失败');
    expect(toolMessagesOf(bodies[2]!)).toContain('找不到那部作品');
    expect(toolMessagesOf(bodies[2]!)).not.toContain('工具执行失败');
  });

  it('ends the turn with a readable error for an unknown tool instead of executing another tool', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    const { fetchImpl, bodies } = scriptedFetch([
      toolCallStream('api:create_work_unknown', { title: '长夜行' }),
      textStream('这个工具不可用，我不会假装已经创建作品。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session,
      userText: '新建作品',
      settings,
      fetchImpl,
    });
    expect(result.error).not.toBeNull();
    expect(result.error).toContain('api:create_work_unknown');
    // 未知工具不会被执行：AI SDK 回传一个 tool error 结果，本轮同时保留可读错误供重试。
    expect(bodies).toHaveLength(2);
    expect(toolMessagesOf(bodies[1]!)).toContain('unavailable tool');
    expect(toolMessagesOf(bodies[1]!)).toContain('api:create_work_unknown');
    expect(await repo.listWorks()).toEqual([]);
    const stored = await repo.listMessages(session.id);
    expect(stored.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(stored[1]?.metadata?.status).toBe('error');
    expect(stored[1]?.metadata?.error ?? '').toContain('api:create_work_unknown');
  });

  it('does not fail a completed reply when the model recovers from invalid tool arguments', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    const { fetchImpl, bodies } = scriptedFetch([
      toolCallStream('web_search', { query: '职业电竞选手 反应速度', maxResults: '5' }),
      textStream('已根据已有资料写完正文。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session,
      userText: '写一个短篇，先联网确认资料',
      settings,
      fetchImpl,
      webSearch: { apiKey: 'search-key-not-real', baseUrl: 'https://example.test', enabled: true },
    });

    expect(result.error).toBeNull();
    expect(result.aborted).toBe(false);
    expect(bodies).toHaveLength(2);
    const modelToolError = toolMessagesOf(bodies[1]!);
    expect(modelToolError).toContain('Invalid input for tool web_search');
    expect(modelToolError).toContain('maxResults');
    const stored = await repo.listMessages(session.id);
    expect(stored.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(stored[1]?.metadata?.status).toBe('done');
    expect(stored[1]?.metadata?.error).toBeUndefined();
    expect(JSON.stringify(stored[1]?.parts)).toContain('已根据已有资料写完正文');
    const failedTool = stored[1]?.parts.find(
      (part) => (part as { type?: string }).type === 'tool-web_search',
    ) as { state?: string; errorText?: string } | undefined;
    expect(failedTool?.state).toBe('output-error');
    expect(failedTool?.errorText).toContain('maxResults');
  });

  it('keeps unrecoverable model request failures as turn errors that can be retried', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: { message: 'server unavailable' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;
    const result = await runAgentTurn({
      repo,
      session,
      userText: '新建一部作品',
      settings,
      fetchImpl,
    });
    expect(result.error).not.toBeNull();
    expect(result.error).toContain('401');
    expect(result.assistantMessage).toBeNull();
    expect((await repo.listMessages(session.id)).map((message) => message.role)).toEqual(['user']);
  });
});
