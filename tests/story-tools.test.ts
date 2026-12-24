import { describe, expect, it } from 'vitest';
import { runAgentTurn } from '../src/core/agent.js';
import { createKnowledgeTools } from '../src/core/knowledge-tools.js';
import { createMemoryRepository } from '../src/store/memory.js';
import { SessionMode } from '../src/core/session-mode.js';
import type { Foreshadow, ModelSettings, Skill, WorkEntity } from '../src/core/types.js';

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
      tool_calls: [{ index: 0, id: `call_${name}`, type: 'function', function: { name, arguments: '' } }],
    }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: serialized.slice(0, mid) } }] }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: serialized.slice(mid) } }] }),
    chunk({}, 'tool_calls'),
  ]);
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

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'object' && part !== null && 'text' in part ? String((part as { text?: unknown }).text ?? '') : ''))
      .join('');
  }
  return '';
}

function userContentOf(body: Record<string, unknown>): string {
  const messages = (body.messages ?? []) as Array<{ role?: string; content?: unknown }>;
  return messages
    .filter((message) => message.role === 'user')
    .map((message) => contentText(message.content))
    .join('\n');
}

function toolNamesOf(body: Record<string, unknown>): string[] {
  const tools = (body.tools ?? []) as Array<{ function?: { name?: string } }>;
  return tools.map((entry) => entry.function?.name ?? '').sort();
}

const KNOWLEDGE_TOOL_NAMES = [
  'list_entities',
  'get_entity',
  'save_entity',
  'list_foreshadows',
  'save_foreshadow',
  'resolve_foreshadow',
  'delete_foreshadow',
  'delete_entity',
  'update_story_memory',
  'delete_story_memory',
  'load_skill',
  'read_skill_file',
];

function knowledgeToolNamesOf(body: Record<string, unknown>): string[] {
  return toolNamesOf(body).filter((name) => KNOWLEDGE_TOOL_NAMES.includes(name));
}

function entity(overrides: Partial<WorkEntity> = {}): WorkEntity {
  return {
    id: 'entity-1',
    workId: 'work-1',
    kind: 'character',
    name: '林青',
    aliases: ['阿青'],
    summary: '杂役房少年。',
    details: '硬约束：左眉有旧疤。',
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

function hook(overrides: Partial<Foreshadow> = {}): Foreshadow {
  return {
    id: 'foreshadow-1',
    workId: 'work-1',
    content: '赵虎账册里被涂改的一页。',
    plantedChapter: 1,
    status: 'open',
    resolvedChapter: null,
    resolution: '',
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

function styleSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 'style-gulong',
    name: 'gulong',
    title: '古龙风',
    description: '冷冽短句、留白与机锋对白。',
    content: '# 文风 Skill：古龙风\n## 原创示例\n夜。长街。雨还没落。',
    resources: [],
    enabled: true,
    builtin: false,
    modes: [SessionMode.Short, SessionMode.Long],
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

describe('knowledge tool surface by mode', () => {
  it('exposes only the tools relevant to the current mode and 通用/read-only', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    const binding = { workspaceId: 'work-1' };
    const keysOf = (mode: Parameters<typeof createKnowledgeTools>[0]['mode'], readOnly = false) =>
      Object.keys(createKnowledgeTools({ repo, sessionId: session.id, binding, mode, readOnly })).sort();

    expect(keysOf('idea')).toEqual(['load_skill', 'read_skill_file']);
    expect(keysOf('framework')).toEqual([
      'check_chapter_plan',
      'delete_entity',
      'delete_foreshadow',
      'delete_story_memory',
      'get_entity',
      'list_entities',
      'list_foreshadows',
      'list_story_memory',
      'load_skill',
      'read_skill_file',
      'record_entity_state',
      'record_story_memory',
      'save_entity',
      'save_foreshadow',
      'set_entity_lock',
      'update_story_memory',
    ]);
    expect(keysOf('short')).toEqual([
      'check_chapter_plan',
      'delete_foreshadow',
      'get_entity',
      'list_entities',
      'list_foreshadows',
      'list_story_memory',
      'load_skill',
      'read_skill_file',
      'resolve_foreshadow',
      'save_foreshadow',
    ]);
    const full = [
      'check_chapter_plan',
      'delete_entity',
      'delete_foreshadow',
      'delete_story_memory',
      'get_entity',
      'list_entities',
      'list_foreshadows',
      'list_story_memory',
      'load_skill',
      'read_skill_file',
      'record_entity_state',
      'record_story_memory',
      'resolve_foreshadow',
      'save_entity',
      'save_foreshadow',
      'set_entity_lock',
      'update_story_memory',
    ];
    expect(keysOf('long')).toEqual(full);
    expect(keysOf(null)).toEqual(full);
    expect(keysOf('long', true)).toEqual([
      'check_chapter_plan',
      'get_entity',
      'list_entities',
      'list_foreshadows',
      'list_story_memory',
      'load_skill',
      'read_skill_file',
    ]);
  });
});

describe('knowledge tools inside real agent turns', () => {
  it('saves/updates entities, detects conflicts, records a hook and injects indexes on the next turn', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    await repo.putDocument({
      workspaceId: work.id,
      path: 'chapters/001-水井.md',
      title: '第 1 章 水井',
      content: '天刚亮，林青在井边挑水。',
      createdAt: 1,
      updatedAt: 1,
    });
    await repo.putDocument({
      workspaceId: work.id,
      path: 'chapters/006-账册.md',
      title: '第 6 章 账册',
      content: '账册被翻到最后一页。',
      createdAt: 1,
      updatedAt: 1,
    });

    const turn1 = scriptedFetch([
      toolCallStream('save_entity', {
        kind: 'character',
        name: '林青',
        aliases: ['阿青'],
        summary: '杂役房少年，被赵虎克扣口粮。',
        details: '硬约束：左眉有旧疤；不会主动求人。',
      }),
      toolCallStream('save_entity', {
        kind: 'location',
        name: '井边',
        summary: '杂役房后院的水井，清晨最冷。',
      }),
      toolCallStream('save_foreshadow', {
        content: '赵虎账册里被涂改的一页。',
        plantedChapter: 1,
      }),
      textStream('已记录设定卡与伏笔。'),
    ]);
    const result1 = await runAgentTurn({
      repo,
      session,
      userText: '先把核心设定和伏笔整理出来，方便后面接着写。',
      settings,
      fetchImpl: turn1.fetchImpl,
    });
    expect(result1.error).toBeNull();
    expect(turn1.bodies).toHaveLength(4);
    expect(knowledgeToolNamesOf(turn1.bodies[0]!)).toEqual([
      'delete_entity',
      'delete_foreshadow',
      'delete_story_memory',
      'get_entity',
      'list_entities',
      'list_foreshadows',
      'load_skill',
      'read_skill_file',
      'resolve_foreshadow',
      'save_entity',
      'save_foreshadow',
      'update_story_memory',
    ]);
    const entities = await repo.listEntities(work.id);
    expect(entities.map((item) => [item.kind, item.name])).toEqual([
      ['location', '井边'],
      ['character', '林青'],
    ]);
    const lin = entities.find((item) => item.name === '林青')!;
    expect(lin.id).toMatch(/^entity/);
    expect(lin.aliases).toEqual(['阿青']);
    expect(lin.details).toContain('左眉有旧疤');
    const hooks = await repo.listForeshadows(work.id);
    expect(hooks).toHaveLength(1);
    expect(hooks[0]).toMatchObject({
      content: '赵虎账册里被涂改的一页。',
      plantedChapter: 1,
      status: 'open',
    });
    expect(hooks[0]!.id).toMatch(/^foreshadow/);
    expect(JSON.stringify(turn1.bodies[3])).toContain('已记录伏笔');

    // 下一轮：更新已有实体只改摘要/详情（别名、类型、名称保留）；同名新卡会被拒绝。
    const freshSession = (await repo.getSession(session.id))!;
    const turn2 = scriptedFetch([
      toolCallStream('save_entity', {
        entityId: lin.id,
        summary: '杂役房少年，已发现账册被涂改。',
        details: '硬约束：左眉有旧疤。\n当前状态：在井边发现了账册。',
      }),
      toolCallStream('save_entity', { kind: 'location', name: '林青' }),
      textStream('设定已更新，同名的新卡没有建立。'),
    ]);
    const result2 = await runAgentTurn({
      repo,
      session: freshSession,
      userText: '林青发现了账册，更新一下他的状态。',
      settings,
      fetchImpl: turn2.fetchImpl,
    });
    expect(result2.error).toBeNull();
    expect(turn2.bodies).toHaveLength(3);
    expect(JSON.stringify(turn2.bodies[2])).toContain('已有设定');
    const updated = await repo.getEntity(work.id, lin.id);
    expect(updated).toMatchObject({
      id: lin.id,
      kind: 'character',
      name: '林青',
      aliases: ['阿青'],
      summary: '杂役房少年，已发现账册被涂改。',
      createdAt: lin.createdAt,
    });
    expect(updated!.details).toContain('当前状态：在井边发现了账册');
    expect((await repo.listEntities(work.id)).filter((item) => item.name === '林青')).toHaveLength(1);

    const turn3 = scriptedFetch([textStream('继续写井边的一场戏。')]);
    await runAgentTurn({
      repo,
      session: (await repo.getSession(session.id))!,
      userText: '继续写下一段。',
      settings,
      fetchImpl: turn3.fetchImpl,
    });
    const context = userContentOf(turn3.bodies[0]!);
    expect(context).toContain('<story_entities>');
    expect(context).toContain('[人物] 林青');
    expect(context).toContain('阿青');
    expect(context).toContain('[地点] 井边');
    expect(context).toContain('<foreshadows>');
    expect(context).toContain('赵虎账册里被涂改的一页');
    expect(context).toContain('久未回收');
  });

  it('lists and resolves a hook, then removes it from the open-hook context', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const turn1 = scriptedFetch([
      toolCallStream('save_foreshadow', { content: '林青捡到的半块玉牌。', plantedChapter: 2 }),
      textStream('伏笔已记下。'),
    ]);
    await runAgentTurn({
      repo,
      session,
      userText: '记一下半块玉牌这个伏笔。',
      settings,
      fetchImpl: turn1.fetchImpl,
    });
    const created = (await repo.listForeshadows(work.id))[0]!;
    expect(created.status).toBe('open');

    const turn2 = scriptedFetch([
      toolCallStream('list_foreshadows', {}),
      toolCallStream('resolve_foreshadow', {
        foreshadowId: created.id,
        resolution: '玉牌背面刻着林青生母的姓氏，身世线浮出水面。',
        resolvedChapter: 3,
      }),
      textStream('伏笔已回收，玉牌引出了身世线。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session: (await repo.getSession(session.id))!,
      userText: '玉牌的身份揭晓了，回收这个伏笔。',
      settings,
      fetchImpl: turn2.fetchImpl,
    });
    expect(result.error).toBeNull();
    expect(turn2.bodies).toHaveLength(3);
    expect(JSON.stringify(turn2.bodies[1])).toContain('伏笔看板');
    expect(JSON.stringify(turn2.bodies[1])).toContain(created.id);
    const resolved = (await repo.getForeshadow(work.id, created.id))!;
    expect(resolved).toMatchObject({
      status: 'resolved',
      resolvedChapter: 3,
      resolution: '玉牌背面刻着林青生母的姓氏，身世线浮出水面。',
    });

    const turn3 = scriptedFetch([textStream('可以进入下一章了。')]);
    await runAgentTurn({
      repo,
      session: (await repo.getSession(session.id))!,
      userText: '继续。',
      settings,
      fetchImpl: turn3.fetchImpl,
    });
    expect(userContentOf(turn3.bodies[0]!)).not.toContain('<foreshadows>');
  });

  it('gates knowledge tools and context by mode, injecting only a style skill catalog until loaded', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    await repo.putDocument({
      workspaceId: work.id,
      path: 'chapters/006-账册.md',
      title: '第 6 章 账册',
      content: '账册被翻到最后一页。',
      createdAt: 1,
      updatedAt: 1,
    });
    await repo.putEntity(entity({ workId: work.id }));
    await repo.putForeshadow(hook({ workId: work.id }));
    await repo.putSkill(styleSkill());
    await repo.putSkill(
      styleSkill({
        id: 'style-apocalypse',
        name: 'apocalypse',
        title: '末日废土',
        description: '冷硬废土生存。',
        enabled: false,
      }),
    );

    // 脑洞：没有任何知识工具，也没有知识上下文。
    const ideaSession = await repo.createSession({ mode: 'idea', workspaceId: work.id });
    const ideaTurn = scriptedFetch([textStream('给你三个方向。')]);
    await runAgentTurn({
      repo,
      session: ideaSession,
      userText: '给我几个雨夜窗棂下的脑洞方向。',
      settings,
      fetchImpl: ideaTurn.fetchImpl,
    });
    expect(knowledgeToolNamesOf(ideaTurn.bodies[0]!)).toEqual(['load_skill', 'read_skill_file']);
    const ideaContext = userContentOf(ideaTurn.bodies[0]!);
    expect(ideaContext).not.toContain('<story_entities>');
    expect(ideaContext).not.toContain('<foreshadows>');
    expect(ideaContext).not.toContain('<available_skills>');

    // 框架：可写设定与伏笔、可读文风库但无回收工具、无 style 工具/上下文。
    const frameworkSession = await repo.createSession({ mode: 'framework', workspaceId: work.id });
    const frameworkTurn = scriptedFetch([textStream('框架已整理。')]);
    await runAgentTurn({
      repo,
      session: frameworkSession,
      userText: '把世界框架搭完整，顺便考虑雨夜窗棂的氛围。',
      settings,
      fetchImpl: frameworkTurn.fetchImpl,
    });
    expect(knowledgeToolNamesOf(frameworkTurn.bodies[0]!)).toEqual([
      'delete_entity',
      'delete_foreshadow',
      'delete_story_memory',
      'get_entity',
      'list_entities',
      'list_foreshadows',
      'load_skill',
      'read_skill_file',
      'save_entity',
      'save_foreshadow',
      'update_story_memory',
    ]);
    const frameworkContext = userContentOf(frameworkTurn.bodies[0]!);
    expect(frameworkContext).toContain('<story_entities>');
    expect(frameworkContext).toContain('<foreshadows>');
    expect(frameworkContext).not.toContain('<available_skills>');

    // 短篇：设定只读、可写/回收伏笔、附启用文风目录；模型按需调用 load_skill 加载正文。
    const shortSession = await repo.createSession({ mode: 'short', workspaceId: work.id });
    const shortTurn = scriptedFetch([
      toolCallStream('load_skill', { name: 'gulong' }),
      textStream('写一段雨夜独白。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session: shortSession,
      userText: '写一个雨夜窗棂下的独白，节奏冷峻一点。',
      settings,
      fetchImpl: shortTurn.fetchImpl,
    });
    expect(result.error).toBeNull();
    expect(shortTurn.bodies).toHaveLength(2);
    expect(knowledgeToolNamesOf(shortTurn.bodies[0]!)).toEqual([
      'delete_foreshadow',
      'get_entity',
      'list_entities',
      'list_foreshadows',
      'load_skill',
      'read_skill_file',
      'resolve_foreshadow',
      'save_foreshadow',
    ]);
    const shortContext = userContentOf(shortTurn.bodies[0]!);
    expect(shortContext).toContain('<available_skills>');
    expect(shortContext).toContain('- gulong — 古龙风：冷冽短句、留白与机锋对白。');
    expect(shortContext).toContain('load_skill');
    expect(shortContext).not.toContain('夜。长街。雨还没落。');
    expect(shortContext).not.toContain('apocalypse');
    expect(shortContext).toContain('<story_entities>');
    expect(shortContext).toContain('<foreshadows>');
    const toolResultRequest = JSON.stringify(shortTurn.bodies[1]);
    expect(toolResultRequest).toContain('skill_content');
    expect(toolResultRequest).toContain('# 文风 Skill：古龙风');
    expect(toolResultRequest).toContain('夜。长街。雨还没落。');
    expect(toolResultRequest).toContain('以上是 Skill 指引');
  });

  it('includes structured entities and foreshadow digest in get_story_context', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    await repo.putDocument({
      workspaceId: work.id,
      path: 'outline.md',
      title: 'outline',
      content: '# 大纲\n\n林青在杂役房被克扣口粮，发现账册被涂改。',
      createdAt: 1,
      updatedAt: 1,
    });
    const character = entity({ workId: work.id, details: '硬约束：左眉有旧疤；不会主动求人。' });
    await repo.putEntity(character);
    await repo.putForeshadow(hook({ workId: work.id }));
    const turn = scriptedFetch([
      toolCallStream('get_story_context', { chapterNo: 2 }),
      textStream('上下文已读，开始写第二章。'),
    ]);
    const result = await runAgentTurn({
      repo,
      session,
      userText: '先看故事上下文再写下一章。',
      settings,
      fetchImpl: turn.fetchImpl,
    });
    expect(result.error).toBeNull();
    const toolResultRequest = JSON.stringify(turn.bodies[1]);
    expect(toolResultRequest).toContain('## 结构化设定卡（1 张）');
    expect(toolResultRequest).toContain(`id: ${character.id}`);
    expect(toolResultRequest).toContain('硬约束：左眉有旧疤');
    expect(toolResultRequest).toContain('## 伏笔看板');
    expect(toolResultRequest).toContain('赵虎账册里被涂改的一页');
  });

  it('blocks knowledge writes in plan mode and reports unbound work as tool refusals', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const planSession = await repo.createSession({ mode: 'long', workspaceId: work.id, title: '规划设定' });
    await repo.updateSession(planSession.id, { planMode: true });
    const planned = scriptedFetch([
      toolCallStream('save_entity', { kind: 'character', name: '林青' }),
      textStream('计划模式下先不改设定。'),
    ]);
    const planResult = await runAgentTurn({
      repo,
      session: (await repo.getSession(planSession.id))!,
      userText: '在计划模式下先尝试记录角色。',
      settings,
      fetchImpl: planned.fetchImpl,
    });
    expect(planResult.error).toBeNull();
    expect(await repo.listEntities(work.id)).toEqual([]);
    expect(JSON.stringify(planned.bodies[1])).toContain('当前处于计划模式');
    expect(await repo.listForeshadows(work.id)).toEqual([]);

    const looseSession = await repo.createSession({ mode: 'long' });
    const loose = scriptedFetch([
      toolCallStream('save_foreshadow', { content: '没有绑定作品的伏笔。' }),
      textStream('先绑定作品再记录伏笔。'),
    ]);
    const looseResult = await runAgentTurn({
      repo,
      session: looseSession,
      userText: '先记一条伏笔。',
      settings,
      fetchImpl: loose.fetchImpl,
    });
    expect(looseResult.error).toBeNull();
    expect(JSON.stringify(loose.bodies[1])).toContain('当前对话还没有绑定作品');
  });
});
