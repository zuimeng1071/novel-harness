import { describe, expect, it } from 'vitest';
import { checkChapterPlan, extractForeshadowRefs } from '../src/core/chapter-plan-check.js';
import { createKnowledgeTools } from '../src/core/knowledge-tools.js';
import type { Foreshadow, MemoryBlock, StoredDocument } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

function block(overrides: Partial<MemoryBlock> = {}): MemoryBlock {
  return {
    id: 'memory-1',
    workId: 'work-1',
    section: 'item',
    subject: '筑基丹',
    key: '数量',
    content: '还剩 10 颗',
    sourceChapter: 3,
    createdAt: 30,
    updatedAt: 30,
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

describe('chapter plan check: deterministic memory/foreshadow rules', () => {
  it('flags item quantity mismatches against the latest known quantity memory', () => {
    const blocks = [
      block({ id: 'm-latest', sourceChapter: 3, content: '还剩 10 颗', createdAt: 30 }),
      block({ id: 'm-older', sourceChapter: 2, content: '还剩 20 颗', createdAt: 20 }),
      block({ id: 'm-stones', subject: '灵石', key: '库存', content: '共 50 块', sourceChapter: 1, createdAt: 10 }),
      block({ id: 'm-desc', key: '描述', content: '总共 12 颗', sourceChapter: 1, createdAt: 40 }),
      block({ id: 'm-future', sourceChapter: 5, content: '还剩 8 颗', createdAt: 50 }),
      block({ id: 'm-char', section: 'character', subject: '林青', key: '当前状态', content: '十颗', sourceChapter: 2 }),
    ];
    const result = checkChapterPlan({
      chapterNo: 4,
      planText: '林青取出12颗筑基丹，又数了数灵石：50块。',
      memoryBlocks: blocks,
      foreshadows: [],
      foreshadowRefs: [],
    });
    expect(result.checkedMemoryBlocks).toBe(5);
    expect(result.ignoredFutureMemoryBlocks).toBe(1);
    expect(result.checkedForeshadows).toBe(0);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]!.code).toBe('item_quantity');
    expect(result.conflicts[0]!.message).toContain('《筑基丹》截至第 3 章应为 10');
    expect(result.conflicts[0]!.message).toContain('m-latest');
    expect(result.conflicts[0]!.message).toContain('12');
    expect(result.conflicts[0]!.message).not.toContain('灵石');

    const consistent = checkChapterPlan({
      chapterNo: 4,
      planText: '他取出10颗筑基丹，灵石还剩50块；筑基丹：10。',
      memoryBlocks: blocks,
      foreshadows: [],
    });
    expect(consistent.conflicts).toEqual([]);
    const chapterReference = checkChapterPlan({
      chapterNo: 4,
      planText: '筑基丹（第3章发现，共10颗）被收进怀里。',
      memoryBlocks: blocks,
      foreshadows: [],
    });
    expect(chapterReference.conflicts).toEqual([]);
    const laterChapter = checkChapterPlan({
      chapterNo: 6,
      planText: '他递出12颗筑基丹。',
      memoryBlocks: blocks,
      foreshadows: [],
    });
    expect(laterChapter.conflicts[0]!.message).toContain('截至第 5 章应为 8');
    expect(laterChapter.conflicts[0]!.message).toContain('m-future');
    const colonConflict = checkChapterPlan({
      chapterNo: 4,
      planText: '清点结果——筑基丹：12',
      memoryBlocks: blocks,
      foreshadows: [],
    });
    expect(colonConflict.conflicts[0]!.message).toContain('12');
  });

  it('flags foreshadow missing/unplanted/future/resolved/stale refs and extracts draft ids', () => {
    const foreshadows = [
      foreshadow({ id: 'foreshadow_1', status: 'open', plantedChapter: 1 }),
      foreshadow({ id: 'foreshadow_2', content: '月下密会', plantedChapter: 10 }),
      foreshadow({ id: 'foreshadow_3', content: '无名约定', plantedChapter: null }),
      foreshadow({
        id: 'foreshadow_4',
        content: '一枚旧钥匙',
        plantedChapter: 1,
        status: 'resolved',
        resolvedChapter: 2,
        resolution: '打开了井底暗门',
      }),
      foreshadow({ id: 'foreshadow_5', content: '残页剑谱', plantedChapter: 1 }),
    ];
    const result = checkChapterPlan({
      chapterNo: 4,
      planText: '章纲',
      memoryBlocks: [],
      foreshadows,
      foreshadowRefs: ['foreshadow_1', 'foreshadow_2', 'foreshadow_3', 'foreshadow_4', '不存在', '月下密会'],
    });
    expect(result.checkedForeshadows).toBe(6);
    expect(result.conflicts.map((conflict) => conflict.code)).toEqual([
      'foreshadow_future',
      'foreshadow_unplanted',
      'foreshadow_resolved',
      'foreshadow_missing',
    ]);
    expect(result.conflicts[0]!.message).toContain('第 10 章埋设');
    expect(result.conflicts[2]!.message).toContain('已在第 2 章回收');
    expect(result.conflicts[3]!.message).toContain('「不存在」');

    const stale = checkChapterPlan({
      chapterNo: 7,
      planText: '章纲里提到 foreshadow_5，也再提一次 foreshadow_5。',
      memoryBlocks: [],
      foreshadows,
      foreshadowRefs: [],
    });
    expect(stale.checkedForeshadows).toBe(1);
    expect(stale.conflicts.map((conflict) => conflict.code)).toEqual(['foreshadow_stale']);
    expect(stale.conflicts[0]!.message).toContain('超过 6 章未回收');
    expect(extractForeshadowRefs('见 foreshadow_1、foreshadow_1 与 foreshadow_abc-2。')).toEqual([
      'foreshadow_1',
      'foreshadow_abc-2',
    ]);
  });
});

describe('check_chapter_plan tool (read-only pre-write validation)', () => {
  async function setup() {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const binding = { workspaceId: work.id };
    const knowledge = createKnowledgeTools({ repo, sessionId: session.id, binding, mode: 'long' });
    return { repo, work, session, binding, knowledge };
  }

  async function call(
    toolLike: { execute?: (input: never, options: never) => unknown },
    input: Record<string, unknown>,
  ): Promise<string> {
    const execute = toolLike.execute;
    expect(execute).toBeTypeOf('function');
    return String(await execute!(input as never, { toolCallId: 'call-plan', messages: [] } as never));
  }

  it('checks the saved chapter contract against known memories and writes nothing', async () => {
    const { repo, work, knowledge } = await setup();
    const outline: StoredDocument = {
      workspaceId: work.id,
      path: 'outlines/002-井边.md',
      title: '第 2 章 章纲：井边',
      content: [
        '---',
        'type: chapter-outline',
        'chapter: 2',
        'title: 井边',
        'core_event: 林青在井边取出12颗筑基丹',
        'end_hook: 身后传来脚步声',
        'foreshadows: [foreshadow_1]',
        '---',
        '',
        '# 第 2 章 章纲：井边',
      ].join('\n'),
      createdAt: 1,
      updatedAt: 1,
    };
    await repo.putDocument(outline);
    await repo.putMemoryBlock(
      block({ id: 'm-1', workId: work.id, content: '还剩 10 颗', sourceChapter: 1 }),
    );
    await repo.putMemoryBlock(
      block({ id: 'm-2', workId: work.id, key: '描述', content: '共 12 颗', sourceChapter: 1 }),
    );
    await repo.putForeshadow(
      foreshadow({ id: 'foreshadow_1', workId: work.id, plantedChapter: 1, status: 'open' }),
    );
    const blocksBefore = await repo.listMemoryBlocks(work.id);
    const foreshadowsBefore = await repo.listForeshadows(work.id);

    const result = await call(knowledge.check_chapter_plan as never, { chapterNo: 2 });
    expect(result).toContain('写前校验 · 第 2 章（依据：outlines/002-井边.md；只读，不改章纲/正文/记忆）');
    expect(result).toContain('长期记忆 2 条（截至第 1 章；忽略未来记忆 0 条）');
    expect(result).toContain('发现 1 条需在写前确认的冲突/风险');
    expect(result).toContain('[物品数量]');
    expect(result).toContain('应为 10');
    expect(result).toContain('12');
    expect(result).toContain('不判断语义连贯、人物动机、时间线与文风');
    expect(await repo.listMemoryBlocks(work.id)).toEqual(blocksBefore);
    expect(await repo.listForeshadows(work.id)).toEqual(foreshadowsBefore);
    expect((await repo.getDocument(work.id, 'outlines/002-井边.md'))!.content).toBe(outline.content);

    const clean = await call(knowledge.check_chapter_plan as never, {
      chapterNo: 2,
      outline: '林青在井边取出10颗筑基丹，随后盯着账册（foreshadow_1）。',
    });
    expect(clean).toContain('依据：传入的章纲草稿');
    expect(clean).toContain('未发现可机械判定的冲突或风险');
    expect(await repo.listMemoryBlocks(work.id)).toEqual(blocksBefore);
  });

  it('reports missing contract, validates input, and stays available to read-only/plan-mode callers', async () => {
    const { repo, work, session, knowledge } = await setup();
    const missing = await call(knowledge.check_chapter_plan as never, { chapterNo: 5 });
    expect(missing).toContain('第 5 章还没有可校验的章纲契约');
    await expect(call(knowledge.check_chapter_plan as never, { chapterNo: 0 })).resolves.toContain('1–9999');
    const tooLong = await call(knowledge.check_chapter_plan as never, {
      chapterNo: 1,
      outline: '纲'.repeat(4_001),
    });
    expect(tooLong).toContain('最多 4000 字');

    const planned = createKnowledgeTools({
      repo,
      sessionId: session.id,
      binding: { workspaceId: work.id, planModeActive: true },
      mode: 'long',
    });
    const plannedResult = await call(planned.check_chapter_plan as never, {
      chapterNo: 1,
      outline: '林青在井边挑水。',
    });
    expect(plannedResult).toContain('未发现可机械判定的冲突或风险');
    expect(plannedResult).not.toContain('计划模式');
    const readOnly = createKnowledgeTools({
      repo,
      sessionId: session.id,
      binding: { workspaceId: work.id },
      mode: 'long',
      readOnly: true,
    });
    const readonlyResult = await call(readOnly.check_chapter_plan as never, {
      chapterNo: 1,
      outline: '林青在井边挑水。',
    });
    expect(readonlyResult).toContain('未发现可机械判定的冲突或风险');
  });
});
