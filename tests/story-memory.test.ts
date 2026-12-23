import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createKnowledgeTools } from '../src/core/knowledge-tools.js';
import {
  formatMemoryBlockLine,
  MEMORY_BLOCKS_MAX_PER_WORK,
  MEMORY_CONTENT_MAX_CHARS,
  normalizeChapterMemoryUpdates,
  renderMemoryBlockDigest,
  validateMemoryBlockDraft,
  validateMemoryBlockRecord,
} from '../src/core/memory-blocks.js';
import { createWritingTools } from '../src/core/tools.js';
import type { MemoryBlock, StoredDocument } from '../src/core/types.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

function memoryBlock(overrides: Partial<MemoryBlock> = {}): MemoryBlock {
  return {
    id: 'memory-1',
    workId: 'work-1',
    section: 'character',
    subject: '林青',
    key: '当前状态',
    content: '在杂役房挑水',
    sourceChapter: 1,
    createdAt: 10,
    updatedAt: 10,
    ...overrides,
  };
}

function doc(overrides: Partial<StoredDocument> = {}): StoredDocument {
  return {
    workspaceId: 'work-1',
    path: 'chapters/001-一只碗.md',
    title: '第 1 章 一只碗',
    content: '天刚亮。',
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('memory block validation, formatting and digest', () => {
  it('validates section, subject, key, content and source chapter', () => {
    expect(
      validateMemoryBlockDraft({
        section: 'item',
        subject: '  筑基丹 ',
        key: ' 数量 ',
        content: ' 还剩 10 颗 ',
      }),
    ).toEqual({
      ok: true,
      value: { section: 'item', subject: '筑基丹', key: '数量', content: '还剩 10 颗' },
    });
    expect(validateMemoryBlockDraft({ section: 'other', subject: '甲', content: '乙' }).ok).toBe(false);
    expect(validateMemoryBlockDraft({ section: 'item', subject: '  ', content: '乙' }).ok).toBe(false);
    expect(validateMemoryBlockDraft({ section: 'item', subject: '甲', content: ' ' }).ok).toBe(false);
    expect(
      validateMemoryBlockDraft({ section: 'item', subject: '甲', content: '长'.repeat(MEMORY_CONTENT_MAX_CHARS + 1) }).ok,
    ).toBe(false);
    expect(validateMemoryBlockRecord({ section: 'timeline', subject: '季节', content: '入秋', sourceChapter: 0 }).ok).toBe(false);
    expect(validateMemoryBlockRecord({ section: 'timeline', subject: '季节', content: '入秋', sourceChapter: 2 })).toEqual({
      ok: true,
      value: { section: 'timeline', subject: '季节', content: '入秋', sourceChapter: 2 },
    });
    expect(normalizeChapterMemoryUpdates(undefined)).toEqual({ ok: true, values: [] });
    expect(normalizeChapterMemoryUpdates([{ section: 'conflict', subject: '赵虎', content: '克扣口粮未解决' }])).toEqual({
      ok: true,
      values: [{ section: 'conflict', subject: '赵虎', content: '克扣口粮未解决' }],
    });
    expect(normalizeChapterMemoryUpdates('bad').ok).toBe(false);
    expect(normalizeChapterMemoryUpdates([{ section: 'bad', subject: '甲', content: '乙' }]).ok).toBe(false);
    expect(
      normalizeChapterMemoryUpdates(
        Array.from({ length: 11 }, (_, index) => ({ section: 'item', subject: `物品${index}`, content: '事实' })),
      ).ok,
    ).toBe(false);
  });

  it('formats blocks and builds an as-of digest sorted by section then newest chapter', () => {
    expect(formatMemoryBlockLine(memoryBlock())).toBe(
      '- [人物] 林青 · 当前状态：在杂役房挑水（来源：第 1 章）',
    );
    expect(formatMemoryBlockLine(memoryBlock({ key: undefined, section: 'timeline', sourceChapter: 4 }))).toBe(
      '- [时间线] 林青：在杂役房挑水（来源：第 4 章）',
    );
    const blocks: MemoryBlock[] = [
      memoryBlock({ id: 'm-item-1', section: 'item', subject: '筑基丹', key: '数量', content: '剩 10 颗', sourceChapter: 2 }),
      memoryBlock({ id: 'm-item-2', section: 'item', subject: '筑基丹', key: '数量', content: '剩 8 颗', sourceChapter: 5 }),
      memoryBlock({ id: 'm-char-1', section: 'character', subject: '林青', content: '左臂被打断', sourceChapter: 4 }),
      memoryBlock({ id: 'm-char-2', section: 'character', subject: '林青', content: '在杂役房挑水', sourceChapter: 1 }),
      memoryBlock({ id: 'm-conflict-1', section: 'conflict', subject: '账册', content: '被谁涂改尚未揭开', sourceChapter: 3 }),
    ];
    const digest = renderMemoryBlockDigest(blocks, { maxChars: 4_000 });
    expect(digest).toContain('<story_memory>');
    expect(digest.indexOf('[人物] 林青 · 当前状态：左臂被打断（来源：第 4 章）')).toBeLessThan(
      digest.indexOf('[人物] 林青 · 当前状态：在杂役房挑水（来源：第 1 章）'),
    );
    expect(digest.indexOf('[人物]')).toBeLessThan(digest.indexOf('[物品]'));
    expect(digest.indexOf('[物品]')).toBeLessThan(digest.indexOf('[未决冲突]'));
    expect(digest.indexOf('剩 8 颗（来源：第 5 章）')).toBeLessThan(digest.indexOf('剩 10 颗（来源：第 2 章）'));
    const asOfTwo = renderMemoryBlockDigest(blocks, { maxChars: 4_000, asOfChapter: 2 });
    expect(asOfTwo).toContain('在杂役房挑水（来源：第 1 章）');
    expect(asOfTwo).toContain('剩 10 颗（来源：第 2 章）');
    expect(asOfTwo).not.toContain('左臂被打断');
    expect(asOfTwo).not.toContain('剩 8 颗');
    expect(asOfTwo).not.toContain('被谁涂改');
    expect(renderMemoryBlockDigest([], {})).toBe('');
    const limited = renderMemoryBlockDigest(blocks, { maxChars: 4_000, maxItems: 2 });
    expect(limited).toContain('还有 3 条记忆未展开');
    expect(limited).toContain('list_story_memory');
  });
});

describe('memory block persistence', () => {
  it('isolates by work, sorts, deletes and cascades with the work', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const other = await repo.createWork({ title: '雨夜行' });
    const first = memoryBlock({ workId: work.id });
    const second = memoryBlock({
      id: 'memory-2',
      workId: work.id,
      section: 'item',
      subject: '筑基丹',
      key: '数量',
      content: '剩 10 颗',
      sourceChapter: 3,
    });
    const third = memoryBlock({
      id: 'memory-3',
      workId: work.id,
      section: 'character',
      subject: '赵虎',
      content: '管杂役',
      sourceChapter: 2,
    });
    const foreign = memoryBlock({ id: 'memory-4', workId: other.id });
    for (const block of [second, first, foreign, third]) await repo.putMemoryBlock(block);
    expect((await repo.listMemoryBlocks(work.id)).map((block) => block.id)).toEqual([
      'memory-1',
      'memory-3',
      'memory-2',
    ]);
    expect(await repo.getMemoryBlock(work.id, 'memory-4')).toBeNull();
    expect(await repo.getMemoryBlock(other.id, 'memory-4')).toEqual(foreign);
    await repo.deleteMemoryBlock(work.id, 'memory-1');
    expect((await repo.listMemoryBlocks(work.id)).map((block) => block.id)).toEqual(['memory-3', 'memory-2']);
    await repo.deleteWork(work.id);
    expect(await repo.listMemoryBlocks(work.id)).toEqual([]);
    expect(await repo.listMemoryBlocks(other.id)).toEqual([foreign]);
  });

  it('persists memory blocks through IndexedDB, cascades on deleteWork and upgrades v8 databases', async () => {
    const name = `novel-harness-memory-blocks-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await openHarnessDatabase(name);
    try {
      const repo = createIdbRepository(db);
      const work = await repo.createWork({ title: '长夜行' });
      const block = memoryBlock({ workId: work.id, id: 'idb-memory-1' });
      await repo.putMemoryBlock(block);
      expect(await repo.getMemoryBlock(work.id, block.id)).toEqual(block);
      expect(await repo.listMemoryBlocks(work.id)).toEqual([block]);
      await repo.deleteWork(work.id);
      expect(await repo.listMemoryBlocks(work.id)).toEqual([]);
    } finally {
      db.close();
      await deleteHarnessDatabase(name);
    }
  });
});

describe('memory tools and write_chapter integration', () => {
  async function setup() {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const binding = { workspaceId: work.id };
    const knowledge = createKnowledgeTools({ repo, sessionId: session.id, binding, mode: 'long' });
    const writing = createWritingTools(repo, session.id, binding);
    return { repo, work, session, binding, knowledge, writing };
  }

  async function call(
    toolLike: { execute?: (input: never, options: never) => unknown },
    input: Record<string, unknown>,
  ): Promise<string> {
    const execute = toolLike.execute;
    expect(execute).toBeTypeOf('function');
    return String(await execute!(input as never, { toolCallId: 'call-memory', messages: [] } as never));
  }

  it('records, dedupes, filters and lists partitioned memory blocks as of a chapter', async () => {
    const { repo, work, session, knowledge } = await setup();
    const first = await call(knowledge.record_story_memory as never, {
      section: 'character',
      subject: '林青',
      key: '当前状态',
      content: '在杂役房挑水',
      sourceChapter: 1,
    });
    expect(first).toContain('已记录长期记忆（[人物] 林青 · 当前状态，来源第 1 章）');
    const duplicate = await call(knowledge.record_story_memory as never, {
      section: 'character',
      subject: '林青',
      key: '当前状态',
      content: '在杂役房挑水',
      sourceChapter: 1,
    });
    expect(duplicate).toContain('已存在');
    const second = await call(knowledge.record_story_memory as never, {
      section: 'item',
      subject: '筑基丹',
      key: '数量',
      content: '还剩 10 颗',
      sourceChapter: 3,
    });
    expect(second).toContain('[物品] 筑基丹');
    expect(await repo.listMemoryBlocks(work.id)).toHaveLength(2);

    const all = await call(knowledge.list_story_memory as never, {});
    expect(all).toContain('当前作品的长期记忆块（2 条）');
    expect(all).toContain('在杂役房挑水（来源：第 1 章）');
    const early = await call(knowledge.list_story_memory as never, { asOfChapter: 2 });
    expect(early).toContain('在杂役房挑水');
    expect(early).not.toContain('还剩 10 颗');
    const items = await call(knowledge.list_story_memory as never, { section: 'item', subject: '筑基丹' });
    expect(items).toContain('还剩 10 颗');
    expect(items).not.toContain('在杂役房挑水');
    expect(await call(knowledge.list_story_memory as never, { section: 'timeline' })).toContain('没有符合条件的长期记忆块');

    const invalid = await call(knowledge.record_story_memory as never, {
      section: 'bad',
      subject: '甲',
      content: '乙',
      sourceChapter: 1,
    });
    expect(invalid).toContain('记忆分区必须是');
    expect(
      await call(knowledge.record_story_memory as never, {
        section: 'item',
        subject: '甲',
        content: '乙',
        sourceChapter: 0,
      }),
    ).toContain('来源章需为');
    expect(await repo.listMemoryBlocks(work.id)).toHaveLength(2);

    const planned = createKnowledgeTools({
      repo,
      sessionId: session.id,
      binding: { workspaceId: work.id, planModeActive: true },
      mode: 'long',
    });
    expect(
      await call(planned.record_story_memory as never, {
        section: 'item',
        subject: '甲',
        content: '乙',
        sourceChapter: 1,
      }),
    ).toContain('计划模式');
    const readOnly = createKnowledgeTools({
      repo,
      sessionId: session.id,
      binding: { workspaceId: work.id },
      mode: 'long',
      readOnly: true,
    });
    expect('record_story_memory' in readOnly).toBe(false);
    expect('list_story_memory' in readOnly).toBe(true);
  });

  it('rejects recording beyond the per-work limit', async () => {
    const { repo, work, knowledge } = await setup();
    for (let index = 0; index < MEMORY_BLOCKS_MAX_PER_WORK; index += 1) {
      await repo.putMemoryBlock(
        memoryBlock({
          id: `seed-${index}`,
          workId: work.id,
          subject: `对象${index}`,
          content: '既有记忆',
          sourceChapter: 1,
        }),
      );
    }
    const full = await call(knowledge.record_story_memory as never, {
      section: 'item',
      subject: '新物品',
      content: '新事实',
      sourceChapter: 2,
    });
    expect(full).toContain(`上限 ${MEMORY_BLOCKS_MAX_PER_WORK} 条`);
    expect(await repo.listMemoryBlocks(work.id)).toHaveLength(MEMORY_BLOCKS_MAX_PER_WORK);
  });

  it('saves memory updates together with a chapter, skips duplicates and validates before writing', async () => {
    const { repo, work, writing } = await setup();
    const saved = await call(writing.write_chapter as never, {
      chapterNo: 1,
      title: '一只碗',
      content: '天刚亮，林青挑满了水。',
      memoryUpdates: [
        { section: 'character', subject: '林青', key: '当前状态', content: '在杂役房挑水' },
        { section: 'item', subject: '账册', key: '状态', content: '被涂改' },
      ],
    });
    expect(saved).toContain('已保存第 1 章《一只碗》');
    expect(saved).toContain('同时记录 2 条长期记忆（人物、物品）');
    const blocks = await repo.listMemoryBlocks(work.id);
    expect(blocks).toHaveLength(2);
    expect(blocks.every((block) => block.sourceChapter === 1 && block.workId === work.id)).toBe(true);
    expect(blocks.map((block) => block.subject)).toEqual(['林青', '账册']); // 人物在物品之前（仓库分区排序）
    const docAfter = (await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!;
    expect(docAfter.content).toContain('天刚亮');
    expect(docAfter.content).not.toContain('memoryUpdates');

    const again = await call(writing.write_chapter as never, {
      chapterNo: 1,
      title: '一只碗',
      content: '天刚亮，林青挑满了水。',
      memoryUpdates: [
        { section: 'character', subject: '林青', key: '当前状态', content: '在杂役房挑水' },
        { section: 'item', subject: '账册', key: '状态', content: '被涂改' },
      ],
    });
    expect(again).toContain('同时记录 0 条长期记忆，跳过 2 条重复');
    expect(await repo.listMemoryBlocks(work.id)).toHaveLength(2);

    await expect(
      call(writing.write_chapter as never, {
        chapterNo: 1,
        title: '一只碗',
        content: '要被拒绝的新正文',
        memoryUpdates: [{ section: 'character', subject: '', content: '坏记忆' }],
      }),
    ).rejects.toThrow('第 1 项');
    expect((await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!.content).toBe(docAfter.content);
    expect(await repo.listMemoryBlocks(work.id)).toHaveLength(2);
  });

  it('injects as-of story memory in get_story_context only up to chapters already written', async () => {
      const { repo, work, writing } = await setup();
      await repo.putDocument(doc({ workspaceId: work.id, content: '天刚亮，林青挑满了水。' }));
      await repo.putDocument({
        workspaceId: work.id,
        path: 'memory/continuity.md',
        title: '连续性记忆',
        content: '第 1 章：林青在杂役房挑水。',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      await call(writing.write_chapter as never, {
      chapterNo: 2,
      title: '井边',
      content: '林青在井边发现账册涂改。',
      memoryUpdates: [{ section: 'item', subject: '账册', key: '状态', content: '被发现涂改' }],
    });
    const forThree = await call(writing.get_story_context as never, { chapterNo: 3 });
    expect(forThree).toContain('<story_memory>');
    expect(forThree).toContain('[物品] 账册 · 状态：被发现涂改（来源：第 2 章）');
    const forTwo = await call(writing.get_story_context as never, { chapterNo: 2 });
    expect(forTwo).not.toContain('<story_memory>');
    expect(forTwo).not.toContain('被发现涂改');
  });
});
