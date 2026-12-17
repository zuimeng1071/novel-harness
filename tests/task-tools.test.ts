import { describe, expect, it } from 'vitest';
import { runAgentTurn } from '../src/core/agent.js';
import { createMemoryRepository } from '../src/store/memory.js';
import type { AttachmentRef, ModelSettings } from '../src/core/types.js';

const encoder = new TextEncoder();
const settings: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '',
};

function jsonCompletion(content: string | null, toolCall?: { name: string; args: Record<string, unknown> }) {
  return new Response(
    JSON.stringify({
      id: 'chatcmpl-test',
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
    id: 'chatcmpl-test',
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

function responseWithTools(body: Record<string, unknown>, text: string, toolCall?: { name: string; args: Record<string, unknown> }) {
  if (body.stream === true) return toolCall === undefined ? textStream(text) : toolCallStream(toolCall.name, toolCall.args);
  return jsonCompletion(text, toolCall);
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

describe('goal / todo / attachment agent tools', () => {
  it('creates a goal via tool, then reads and completes it with the exact revision', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'idea' });
    const turn1 = scriptedFetch([
      toolCallStream('create_goal', { objective: '写完《长夜行》第一卷十章', maxGoalRounds: 20 }),
      textStream('已经把长期目标记下了。'),
    ]);
    const first = await runAgentTurn({
      repo,
      session,
      userText: '把写完第一卷十章作为长期目标，最多推进 20 轮。',
      settings,
      fetchImpl: turn1.fetchImpl,
    });
    expect(first.error).toBeNull();
    const afterCreate = (await repo.getSession(session.id))!;
    expect(afterCreate.goal).toMatchObject({
      objective: '写完《长夜行》第一卷十章',
      phase: 'active',
      roundsStarted: 0,
      maxGoalRounds: 20,
      revision: 1,
    });
    expect(JSON.stringify(turn1.bodies[1])).toContain('写完《长夜行》第一卷十章');

    const goal = afterCreate.goal!;
    const turn2 = scriptedFetch([
      toolCallStream('get_goal', {}),
      toolCallStream('update_goal', { goalId: goal.id, revision: goal.revision, action: 'complete' }),
      textStream('目标已经完成。'),
    ]);
    const second = await runAgentTurn({
      repo,
      session: afterCreate,
      userText: '第一卷十章的正文都在文档里了，核对证据后收尾。',
      settings,
      fetchImpl: turn2.fetchImpl,
    });
    expect(second.error).toBeNull();
    expect(JSON.stringify(turn2.bodies[1])).toContain('写完《长夜行》第一卷十章');
    const finished = (await repo.getSession(session.id))!;
    expect(finished.goal?.phase).toBe('complete');
    expect(finished.goal?.revision).toBe(2);
  });

  it('rejects goal administration during an autonomous goal round', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    const goal = {
      id: 'goal-1',
      revision: 1,
      objective: '写完第一卷',
      phase: 'active' as const,
      roundsStarted: 0,
      maxGoalRounds: 10,
      createdAt: 1,
      updatedAt: 1,
    };
    await repo.updateSession(session.id, { goal });
    const scripted = scriptedFetch([
      toolCallStream('update_goal', { goalId: 'goal-1', revision: 1, action: 'pause' }),
      textStream('无法暂停，本轮继续推进。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session: (await repo.getSession(session.id))!,
      userText: '<goal_round>继续推进</goal_round>',
      settings,
      fetchImpl: scripted.fetchImpl,
      userMetadata: { goalRound: 1, goalRoundMax: 10 },
    });
    expect(result.error).toBeNull();
    expect((await repo.getSession(session.id))?.goal?.phase).toBe('active');
    expect((await repo.getSession(session.id))?.title).toBe('目标：写完第一卷');
    expect(JSON.stringify(scripted.bodies[1])).toContain('自动续行轮次中只能 complete 或 blocked');
  });

  it('records todo_write into the session and injects the list into the next turn context', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    const turn1 = scriptedFetch([
      toolCallStream('todo_write', {
        todos: [
          { content: '读大纲', status: 'completed' },
          { content: '写第三章', status: 'in_progress' },
          { content: '核对连续性', status: 'pending' },
        ],
      }),
      textStream('已拆成三步。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session,
      userText: '把第三章的推进步骤列出来。',
      settings,
      fetchImpl: turn1.fetchImpl,
    });
    expect(result.error).toBeNull();
    const fresh = (await repo.getSession(session.id))!;
    expect(fresh.todos).toEqual([
      { content: '读大纲', status: 'completed' },
      { content: '写第三章', status: 'in_progress' },
      { content: '核对连续性', status: 'pending' },
    ]);

    const turn2 = scriptedFetch([textStream('继续写。')]);
    await runAgentTurn({
      repo,
      session: fresh,
      userText: '继续',
      settings,
      fetchImpl: turn2.fetchImpl,
    });
    const serialized = JSON.stringify(turn2.bodies[0]);
    expect(serialized).toContain('<todo_list>');
    expect(serialized).toContain('[x] 读大纲');
    expect(serialized).toContain('[~] 写第三章');
    expect(serialized).toContain('[ ] 核对连续性');
  });

  it('indexes uploaded attachments in context and reads content only through read_attachment', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    const text = '雨夜的第一章内容，独一无二的正文。';
    const attachmentId = 'att-1';
    const createdAt = 1234;
    await repo.putAttachment({
      id: attachmentId,
      sessionId: session.id,
      name: '样章.txt',
      mime: 'text/plain',
      bytes: 60,
      chars: Array.from(text).length,
      createdAt,
      text,
    });
    const ref: AttachmentRef = { id: attachmentId, name: '样章.txt', mime: 'text/plain', bytes: 60, chars: Array.from(text).length, createdAt };
    const turn = scriptedFetch([
      toolCallStream('read_attachment', { name: '样章.txt', offset: 1, limit: 4 }),
      textStream('已经读了开头四个字。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session,
      userText: '看看样章开头',
      settings,
      fetchImpl: turn.fetchImpl,
      userMetadata: { attachments: [ref] },
    });
    expect(result.error).toBeNull();
    const firstBody = JSON.stringify(turn.bodies[0]);
    expect(firstBody).toContain('<attachments>');
    expect(firstBody).toContain('样章.txt');
    expect(firstBody).toContain('att-1');
    expect(firstBody).not.toContain('独一无二的正文');
    const secondBody = JSON.stringify(turn.bodies[1]);
    expect(secondBody).toContain('本次显示第 1–4 字');
    expect(secondBody).toContain('雨夜的第');
    expect(secondBody).not.toContain('独一无二的正文');
    const stored = await repo.listMessages(session.id);
    const user = stored.find((message) => message.role === 'user')!;
    expect(user.metadata?.attachments).toEqual([ref]);
    expect(stored.filter((message) => message.role === 'user')).toHaveLength(1);
  });
});

describe('plan mode and subagent tools', () => {
  it('blocks writing in plan mode and stores a submitted markdown plan for review', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    await repo.updateSession(session.id, { planMode: true });

    const blocked = scriptedFetch([
      toolCallStream('write_chapter', { chapterNo: 1, title: '一只碗', content: '不能写进去的正文' }),
      textStream('计划模式下暂时不能写入。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session: (await repo.getSession(session.id))!,
      userText: '直接写第一章',
      settings,
      fetchImpl: blocked.fetchImpl,
    });
    expect(result.error).toBeNull();
    expect(await repo.listDocuments(work.id)).toHaveLength(0);
    expect(JSON.stringify(blocked.bodies[1])).toContain('当前处于计划模式');
    const planTurn = scriptedFetch([
      toolCallStream('exit_plan_mode', { plan: '# 第一章计划\n\n1. 先读大纲\n2. 写林青领粮' }),
      textStream('计划已提交，等待你审阅。'),
    ]);
    const planned = await runAgentTurn({
      repo,
      session: (await repo.getSession(session.id))!,
      userText: '先给我一个第一章计划',
      settings,
      fetchImpl: planTurn.fetchImpl,
    });
    expect(planned.error).toBeNull();
    const fresh = (await repo.getSession(session.id))!;
    expect(fresh.planMode).toBe(true);
    expect(fresh.planReview?.plan).toContain('# 第一章计划');
    expect(fresh.planReview?.submittedAt).toBeGreaterThan(0);
    expect(JSON.stringify(planTurn.bodies[0])).toContain('## 计划模式（当前生效）');
    expect(await repo.listDocuments(work.id)).toHaveLength(0);

    const invalid = scriptedFetch([
      toolCallStream('exit_plan_mode', { plan: '没有标题的计划' }),
      textStream('计划格式不对，我重新整理。'),
    ]);
    await runAgentTurn({
      repo,
      session: fresh,
      userText: '把计划改一下',
      settings,
      fetchImpl: invalid.fetchImpl,
    });
    expect((await repo.getSession(session.id))?.planReview?.plan).toContain('# 第一章计划');
    expect(JSON.stringify(invalid.bodies[1])).toContain('以 # 标题开头');
  });

  it('runs a novel-specialized read-only subagent with its own tool loop and returns its report', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    await repo.putDocument({
      workspaceId: work.id,
      path: 'outline.md',
      title: 'outline',
      content: '# 大纲\n\n林青在杂役房被赵虎克扣口粮。',
      createdAt: 1,
      updatedAt: 1,
    });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const bodies: Array<Record<string, unknown>> = [];
    let mainRequests = 0;
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      const messages = body.messages as Array<{ role: string; content?: unknown }> | undefined;
      const systemText = JSON.stringify(messages?.filter((message) => message.role === 'system') ?? []);
      if (systemText.includes('你的角色：拆书分析')) {
        const hasToolResult = (messages ?? []).some((message) => message.role === 'tool');
        if (!hasToolResult) {
          return responseWithTools(body, '', { name: 'read_document', args: { path: 'outline.md' } });
        }
        return responseWithTools(body, '拆书报告：开篇用克扣口粮建立冲突，钩子具体。');
      }
      mainRequests += 1;
      if (mainRequests === 1) {
        return responseWithTools(body, '', {
          name: 'subagent',
          args: { tasks: [{ role: 'deconstruct', title: '拆书样章', task: '分析大纲的钩子' }] },
        });
      }
      return responseWithTools(body, '已根据子智能体报告整理出可迁移的写法。');
    }) as typeof fetch;

    const result = await runAgentTurn({
      repo,
      session,
      userText: '帮我拆解一下这本书的钩子，可以派子智能体。',
      settings,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    expect(bodies).toHaveLength(4);
    const subagentSystem = JSON.stringify((bodies[1]!.messages as Array<{ role: string; content: unknown }>).filter((message) => message.role === 'system'));
    expect(subagentSystem).toContain('你的角色：拆书分析');
    expect(subagentSystem).toContain('只能读取当前绑定作品文档和当前会话附件');
    const subagentTools = (bodies[1]!.tools as Array<{ function: { name: string } }>).map((item) => item.function.name);
    expect(subagentTools).toContain('read_document');
    expect(subagentTools).toContain('read_attachment');
    expect(subagentTools).toContain('list_entities');
    expect(subagentTools).toContain('get_entity');
    expect(subagentTools).toContain('list_foreshadows');
    expect(subagentTools).toContain('load_style_skill');
    expect(subagentTools).not.toContain('save_entity');
    expect(subagentTools).not.toContain('save_foreshadow');
    expect(subagentTools).not.toContain('resolve_foreshadow');
    expect(subagentTools).not.toContain('write_chapter');
    expect(subagentTools).not.toContain('write_document');
    expect(subagentTools).not.toContain('subagent');
    expect(JSON.stringify(bodies[1])).toContain('分析大纲的钩子');
    expect(JSON.stringify(bodies[1])).toContain('<workspace_context>');
    expect(JSON.stringify(bodies[2])).toContain('林青在杂役房被赵虎克扣口粮');
    const mainFinalRequest = JSON.stringify(bodies[3]);
    expect(mainFinalRequest).toContain('拆书报告：开篇用克扣口粮建立冲突');
    expect(mainFinalRequest).toContain('[拆书分析] 拆书样章');
    const messages = await repo.listMessages(session.id);
    const assistant = messages.filter((message) => message.role === 'assistant');
    expect(assistant).toHaveLength(1);
    expect(JSON.stringify(assistant[0]!.parts)).toContain('已根据子智能体报告整理出可迁移的写法');
  });
});
