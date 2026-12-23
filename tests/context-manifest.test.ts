import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { runAgentTurn } from '../src/core/agent.js';
import {
  buildPinnedContext,
  CONTEXT_PIN_CHAPTER_MAX_CHARS,
  CONTEXT_PIN_MAX_PER_KIND,
  CONTEXT_PIN_TOTAL_MAX_CHARS,
  normalizeContextPins,
} from '../src/core/context-pins.js';
import { sendHistoryCharBudget } from '../src/core/context-config.js';
import { buildTurnContext, buildTurnContextWithManifest } from '../src/core/prompts.js';
import type {
  ContextManifest,
  Foreshadow,
  MemoryBlock,
  ModelSettings,
  StoredDocument,
  WorkEntity,
} from '../src/core/types.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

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
    id: 'chatcmpl-manifest',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function textStream(text: string): Response {
  return sse([chunk({ role: 'assistant', content: text }), chunk({}, 'stop')]);
}

const settings: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '',
};

function document(no: number, title: string, content: string): StoredDocument {
  const stamp = no * 10;
  return {
    workspaceId: 'work-1',
    path: `chapters/${String(no).padStart(3, '0')}-${title}.md`,
    title: `第 ${no} 章 ${title}`,
    content,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

function entity(overrides: Partial<WorkEntity> = {}): WorkEntity {
  return {
    id: 'entity-lin',
    workId: 'work-1',
    kind: 'character',
    name: '林青',
    aliases: ['阿青'],
    summary: '杂役房少年',
    details: '硬约束：左眉有旧疤',
    stateEvents: [
      { id: 'state-1', chapter: 1, mode: 'addition', content: '在杂役房挑水', createdAt: 10 },
      { id: 'state-2', chapter: 3, mode: 'addition', content: '左臂被打断', createdAt: 30 },
    ],
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

function foreshadow(overrides: Partial<Foreshadow> = {}): Foreshadow {
  return {
    id: 'foreshadow_1',
    workId: 'work-1',
    content: '井边账册被涂改',
    plantedChapter: 1,
    status: 'open',
    resolvedChapter: null,
    resolution: '',
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function memoryBlock(overrides: Partial<MemoryBlock> = {}): MemoryBlock {
  return {
    id: 'memory-1',
    workId: 'work-1',
    section: 'item',
    subject: '筑基丹',
    key: '数量',
    content: '还剩 10 颗',
    sourceChapter: 1,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('context pins normalization and pinned context assembly', () => {
  it('normalizes pins deterministically with rules and limits', () => {
    expect(normalizeContextPins(undefined)).toEqual({ chapters: [], entityIds: [], foreshadowIds: [] });
    expect(
      normalizeContextPins({
        chapters: [5, 2, 2, 0, 10_000, 1.5, 3],
        entityIds: [' entity-lin ', 'entity-lin', '', 'entity-zhao'],
        foreshadowIds: ['foreshadow_1', 7 as unknown as string],
      }),
    ).toEqual({
      chapters: [2, 3, 5],
      entityIds: ['entity-lin', 'entity-zhao'],
      foreshadowIds: ['foreshadow_1'],
    });
    const many = normalizeContextPins({
      chapters: Array.from({ length: 30 }, (_, index) => index + 1),
      entityIds: Array.from({ length: 30 }, (_, index) => `e-${index}`),
    });
    expect(many.chapters).toHaveLength(CONTEXT_PIN_MAX_PER_KIND);
    expect(many.chapters[0]).toBe(1);
    expect(many.entityIds).toHaveLength(CONTEXT_PIN_MAX_PER_KIND);
  });

  it('assembles pinned chapters/entities/foreshadows as of latest chapter and reports missing items', () => {
    const docs = [
      document(1, '一只碗', '天刚亮，林青挑满了水。'),
      document(2, '井边', '井边的账册被涂改了。'),
    ];
    const lin = entity();
    const hooks = [foreshadow()];
    const result = buildPinnedContext({
      pins: {
        chapters: [2, 1, 99],
        entityIds: [lin.id, 'missing-entity'],
        foreshadowIds: [hooks[0]!.id, 'missing-hook'],
      },
      documents: docs,
      entities: [lin],
      foreshadows: hooks,
    });
    expect(result.text).toContain('<pinned_context>');
    expect(result.text).toContain('【作者固定引用】');
    expect(result.text).toContain('[固定章节] 第 1 章《一只碗》');
    expect(result.text).toContain('天刚亮，林青挑满了水。');
    expect(result.text).toContain('[固定章节] 第 2 章《井边》');
    expect(result.text).toContain('[固定设定] 林青（人物）');
    expect(result.text).toContain('状态时间线（截至第 2 章');
    expect(result.text).toContain('在杂役房挑水');
    expect(result.text).not.toContain('左臂被打断');
    expect(result.text).toContain('[固定伏笔] foreshadow_1');
    expect(result.text).toContain('井边账册被涂改');
    expect(result.included.map((item) => item.kind)).toEqual([
      'chapter',
      'chapter',
      'entity',
      'foreshadow',
    ]);
    expect(result.dropped).toEqual([
      { kind: 'chapter', label: '第 99 章', reason: '作品里没有这一章的正文文档' },
      { kind: 'entity', label: 'missing-entity', reason: '当前作品找不到这张设定卡' },
      { kind: 'foreshadow', label: 'missing-hook', reason: '当前作品找不到这条伏笔' },
    ]);
    expect(buildPinnedContext({ pins: null, documents: docs, entities: [lin], foreshadows: hooks })).toEqual({
      text: '',
      included: [],
      dropped: [],
      normalized: { chapters: [], entityIds: [], foreshadowIds: [] },
    });
  });

  it('truncates oversized pins, drops over-budget entries with reasons and never throws', () => {
    const big = '水'.repeat(3_000);
    const docs = [document(1, '甲', big), document(2, '乙', big), document(3, '丙', big)];
    const lin = entity({ details: `硬约束：${'左'.repeat(3_000)}` });
    const result = buildPinnedContext({
      pins: { chapters: [1, 2, 3], entityIds: [lin.id], foreshadowIds: [], },
      documents: docs,
      entities: [lin],
      foreshadows: [],
    });
    const chapters = result.included.filter((item) => item.kind === 'chapter');
    expect(chapters).toHaveLength(2);
    expect(chapters[0]).toMatchObject({ id: '1', chars: 3_000, truncated: true });
    expect(chapters[0]!.label).toContain('第 1 章');
    expect(chapters[0]!.chars).toBeGreaterThan(CONTEXT_PIN_CHAPTER_MAX_CHARS);
    expect(result.text).toContain('固定章节节选');
    expect(result.text).not.toContain(`水`.repeat(CONTEXT_PIN_CHAPTER_MAX_CHARS + 1));
    expect(CONTEXT_PIN_TOTAL_MAX_CHARS).toBeLessThan(3 * 2_400 + 2_000);
    const droppedKinds = result.dropped.map((item) => item.kind);
    expect(droppedKinds).toContain('chapter');
    expect(droppedKinds).toContain('entity');
    expect(result.dropped.find((item) => item.kind === 'entity')?.reason).toContain(
      `固定引用总预算 ${CONTEXT_PIN_TOTAL_MAX_CHARS} 字已用尽`,
    );
  });
});

describe('turn context manifest and session persistence', () => {
  it('keeps buildTurnContext text identical and includes pinned section only when pins apply', () => {
    const docs = [document(1, '一只碗', '天刚亮。'), document(2, '井边', '井边有水。')];
    const lin = entity();
    const hooks = [foreshadow()];
    const input = {
      works: [],
      work: null,
      documents: docs,
      mode: 'long' as const,
      entities: [lin],
      foreshadows: hooks,
      pins: { chapters: [2], entityIds: [lin.id], foreshadowIds: hooks[0]!.id ? [hooks[0]!.id] : [] },
    };
    const built = buildTurnContextWithManifest(input);
    expect(buildTurnContext(input)).toBe(built.text);
    expect(built.text).toContain('<pinned_context>');
    expect(built.text).toContain('第 2 章《井边》');
    const pinnedSection = built.sections.find((section) => section.key === 'pinned');
    expect(pinnedSection).toMatchObject({ label: '作者固定引用' });
    expect(pinnedSection!.truncated).toBeUndefined();
    expect(pinnedSection!.items).toEqual(
      expect.arrayContaining(['第 2 章《井边》', '林青（人物）', '伏笔 foreshadow_1']),
    );
    expect(built.dropped).toEqual([]);
    const noPins = buildTurnContextWithManifest({ ...input, pins: null });
    expect(noPins.text).toBe(buildTurnContext({ ...input, pins: null }));
    expect(noPins.text).not.toContain('<pinned_context>');
    expect(noPins.sections.some((section) => section.key === 'pinned')).toBe(false);
    expect(noPins.sections.map((section) => section.key)).toEqual([
      'workspace',
      'entity_index',
      'foreshadows',
      'current_task',
    ]);
  });

  it('persists pins and manifest in memory and IndexedDB and supports clearing', async () => {
    const manifest: ContextManifest = {
      version: 1,
      createdAt: 100,
      mode: 'long',
      contextWindowTokens: 128_000,
      autoCompactThresholdPercent: 60,
      historyBudgetChars: 1_000,
      historyChars: 123,
      historyMessages: 3,
      historyDroppedMessages: 0,
      turnContextChars: 2_000,
      pins: { chapters: [2], entityIds: ['entity-lin'], foreshadowIds: ['foreshadow_1'] },
      sections: [{ key: 'pinned', label: '作者固定引用', chars: 500, reason: '手动', items: ['第 2 章'] }],
      dropped: [{ kind: 'chapter', label: '第 99 章', reason: '不存在' }],
    };
    const memory = createMemoryRepository();
    const memorySession = await memory.createSession({ mode: 'long' });
    await memory.updateSession(memorySession.id, {
      contextPins: manifest.pins,
      contextManifest: manifest,
    });
    const stored = (await memory.getSession(memorySession.id))!;
    expect(stored.contextPins).toEqual(manifest.pins);
    expect(stored.contextManifest).toEqual(manifest);
    stored.contextManifest!.sections[0]!.items!.push('later mutation');
    stored.contextPins!.chapters.push(9);
    const reread = (await memory.getSession(memorySession.id))!;
    expect(reread.contextPins!.chapters).toEqual([2]);
    expect(reread.contextManifest!.sections[0]!.items).toEqual(['第 2 章']);
    await memory.updateSession(memorySession.id, { contextPins: null, contextManifest: null });
    expect((await memory.getSession(memorySession.id))!.contextPins).toBeUndefined();
    expect((await memory.getSession(memorySession.id))!.contextManifest).toBeUndefined();

    const name = `novel-harness-manifest-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await openHarnessDatabase(name);
    try {
      const repo = createIdbRepository(db);
      const session = await repo.createSession({ mode: 'long' });
      await repo.updateSession(session.id, { contextPins: manifest.pins, contextManifest: manifest });
      const idbStored = (await repo.getSession(session.id))!;
      expect(idbStored.contextPins).toEqual(manifest.pins);
      expect(idbStored.contextManifest).toEqual(manifest);
      await repo.updateSession(session.id, { contextPins: null, contextManifest: null });
      const cleared = (await repo.getSession(session.id))!;
      expect(cleared.contextPins).toBeUndefined();
      expect(cleared.contextManifest).toBeUndefined();
    } finally {
      db.close();
      await deleteHarnessDatabase(name);
    }
  });
});

describe('runAgentTurn context manifest and author pins', () => {
  it('injects pinned references, persists a manifest each turn, and clearing pins removes them', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const docOne = { ...document(1, '一只碗', '天刚亮，林青挑满了水。'), workspaceId: work.id };
    const docTwo = { ...document(2, '井边', '井边的账册被涂改了。'), workspaceId: work.id };
    await repo.putDocument(docOne);
    await repo.putDocument(docTwo);
    const lin = entity({ workId: work.id });
    const hook = foreshadow({ workId: work.id });
    await repo.putEntity(lin);
    await repo.putForeshadow(hook);
    await repo.putMemoryBlock(memoryBlock({ workId: work.id }));
    await repo.updateSession(session.id, {
      contextPins: {
        chapters: [2, 999],
        entityIds: [lin.id, 'missing-entity'],
        foreshadowIds: [hook.id],
      },
    });
    const bodies: string[] = [];
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ''));
      return textStream('已经看过了。');
    }) as typeof fetch;
    const fresh = (await repo.getSession(session.id))!;
    const first = await runAgentTurn({
      repo,
      session: fresh,
      userText: '接着写下一章，注意井边的账册',
      settings,
      fetchImpl,
    });
    expect(first.error).toBeNull();
    expect(bodies[0]).toContain('<pinned_context>');
    expect(bodies[0]).toContain('第 2 章《井边》');
    expect(bodies[0]).toContain('井边的账册被涂改了');
    expect(bodies[0]).toContain('林青');
    expect(bodies[0]).toContain('在杂役房挑水');
    expect(bodies[0]).toContain('foreshadow_1');
    expect(bodies[0]).not.toContain('左臂被打断');

    const afterFirst = (await repo.getSession(session.id))!;
    const manifest = afterFirst.contextManifest!;
    expect(manifest.version).toBe(1);
    expect(manifest.mode).toBe('long');
    expect(manifest.contextWindowTokens).toBe(128_000);
    expect(manifest.autoCompactThresholdPercent).toBe(60);
    expect(manifest.historyBudgetChars).toBe(sendHistoryCharBudget(128_000, 60));
    expect(manifest.historyMessages).toBe(1);
    expect(manifest.historyChars).toBeGreaterThan(0);
    expect(manifest.historyDroppedMessages).toBe(0);
    expect(manifest.turnContextChars).toBeGreaterThan(0);
    expect(manifest.pins).toEqual({
      chapters: [2, 999],
      entityIds: [lin.id, 'missing-entity'],
      foreshadowIds: [hook.id],
    });
    expect(manifest.sections.map((section) => section.key)).toEqual(
      expect.arrayContaining(['workspace', 'pinned', 'entity_index', 'foreshadows', 'current_task']),
    );
    expect(manifest.sections.find((section) => section.key === 'pinned')!.items).toEqual(
      expect.arrayContaining(['第 2 章《井边》', '林青（人物）', '伏笔 foreshadow_1']),
    );
    expect(manifest.dropped).toEqual([
      { kind: 'chapter', label: '第 999 章', reason: '作品里没有这一章的正文文档' },
      { kind: 'entity', label: 'missing-entity', reason: '当前作品找不到这张设定卡' },
    ]);

    await repo.updateSession(session.id, { contextPins: null });
    const second = await runAgentTurn({
      repo,
      session: (await repo.getSession(session.id))!,
      userText: '那现在呢？',
      settings,
      fetchImpl,
    });
    expect(second.error).toBeNull();
    const secondPayload = JSON.parse(bodies[1]) as { messages: Array<{ role: string; content?: unknown }> };
    const secondTurnContext = secondPayload.messages
      .filter((item) => item.role === 'user' && typeof item.content === 'string')
      .map((item) => item.content as string)
      .find((content) => content.includes('<workspace_context>'))!;
    expect(secondTurnContext).not.toContain('<pinned_context>');
    expect(secondTurnContext).not.toContain('第 2 章《井边》');
    const afterSecond = (await repo.getSession(session.id))!;
    expect(afterSecond.contextManifest!.pins).toEqual({ chapters: [], entityIds: [], foreshadowIds: [] });
    expect(afterSecond.contextManifest!.sections.some((section) => section.key === 'pinned')).toBe(false);
    expect(afterSecond.contextManifest!.dropped).toEqual([]);
    expect(afterSecond.contextManifest!.historyMessages).toBe(3);
  });

  it('injects pinned entities/foreshadows even when the mode auto knowledge index is off', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'idea', workspaceId: work.id });
    await repo.putDocument({ ...document(1, '一只碗', '天刚亮。'), workspaceId: work.id });
    const lin = entity({ workId: work.id });
    const hook = foreshadow({ workId: work.id });
    await repo.putEntity(lin);
    await repo.putForeshadow(hook);
    await repo.updateSession(session.id, {
      contextPins: { chapters: [1], entityIds: [lin.id], foreshadowIds: [hook.id] },
    });
    let body = '';
    await runAgentTurn({
      repo,
      session: (await repo.getSession(session.id))!,
      userText: '围绕这些给三个方向',
      settings,
      fetchImpl: (async (_url: unknown, init?: RequestInit) => {
        body = String(init?.body ?? '');
        return textStream('三个方向。');
      }) as typeof fetch,
    });
    expect(body).toContain('<pinned_context>');
    const payload = JSON.parse(body) as { messages: Array<{ role: string; content?: unknown }> };
    const turnContext = payload.messages
      .filter((item) => item.role === 'user' && typeof item.content === 'string')
      .map((item) => item.content as string)
      .find((content) => content.includes('<workspace_context>'))!;
    expect(turnContext).toContain('林青（人物）');
    expect(turnContext).toContain('井边账册被涂改');
    expect(turnContext).not.toContain('<story_entities>');
    expect(turnContext).not.toContain('<foreshadows>');
    const manifest = (await repo.getSession(session.id))!.contextManifest!;
    expect(manifest.sections.some((section) => section.key === 'entity_index')).toBe(false);
    expect(manifest.sections.some((section) => section.key === 'foreshadows')).toBe(false);
    expect(manifest.sections.some((section) => section.key === 'pinned')).toBe(true);
  });
});
