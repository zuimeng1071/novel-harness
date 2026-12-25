import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { appendWorkEvent } from '../src/core/events.js';
import { createChapterSnapshot, diffText } from '../src/core/snapshots.js';
import { createKnowledgeTools } from '../src/core/knowledge-tools.js';
import { createWritingTools } from '../src/core/tools.js';
import type { ChapterSnapshot, StoredDocument, WorkEvent } from '../src/core/types.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

function chapterDoc(workId: string, content: string, title = '第 1 章 一只碗', path = 'chapters/001-一只碗.md'): StoredDocument {
  return { workspaceId: workId, path, title, content, createdAt: 100, updatedAt: 100 };
}

function snapshot(overrides: Partial<ChapterSnapshot> = {}): ChapterSnapshot {
  return {
    id: 'snapshot-1',
    workId: 'work-1',
    path: 'chapters/001-一只碗.md',
    chapterNo: 1,
    title: '第 1 章 一只碗',
    content: '天刚亮。',
    reason: '覆盖旧稿前自动快照',
    createdAt: 100,
    ...overrides,
  };
}

function event(id: string, workId: string, createdAt: number, overrides: Partial<WorkEvent> = {}): WorkEvent {
  return {
    id,
    workId,
    type: 'chapter_saved',
    summary: '保存正文',
    createdAt,
    ...overrides,
  };
}

async function call(
  toolLike: { execute?: (input: never, options: never) => unknown },
  input: Record<string, unknown>,
): Promise<string> {
  const execute = toolLike.execute;
  expect(execute).toBeTypeOf('function');
  return String(await execute!(input as never, { toolCallId: 'call-snapshot', messages: [] } as never));
}

describe('line-level unified diff', () => {
  it('returns identical for equal text including CRLF differences', () => {
    expect(diffText('甲\n乙', '甲\n乙')).toEqual({ text: '', added: 0, removed: 0, truncated: false, identical: true });
    expect(diffText('甲\r\n乙\r\n', '甲\n乙').identical).toBe(true);
    expect(diffText('', '\n')).toMatchObject({ added: 1, removed: 0, identical: false });
  });

  it('reports modifications with context and counts', () => {
    const before = '一\n二\n三\n四\n五';
    const after = '一\n二\n三改\n四\n五';
    const result = diffText(before, after, { contextLines: 1 });
    expect(result.identical).toBe(false);
    expect(result.added).toBe(1);
    expect(result.removed).toBe(1);
    expect(result.truncated).toBe(false);
    expect(result.text).toContain('@@ ');
    expect(result.text).toContain('-三');
    expect(result.text).toContain('+三改');
    expect(result.text).toContain(' 二');
    expect(result.text).toContain(' 四');
    expect(result.text).not.toContain(' 一');
    expect(result.text).not.toContain(' 五');
  });

  it('handles insertions, deletions, empty before and truncation', () => {
    const appended = diffText('甲\n乙', '甲\n乙\n丙');
    expect(appended).toMatchObject({ added: 1, removed: 0, truncated: false });
    expect(appended.text).toContain('+丙');
    expect(appended.text).toContain(' 甲');
    const deleted = diffText('甲\n乙\n丙', '甲\n丙');
    expect(deleted).toMatchObject({ added: 0, removed: 1 });
    expect(deleted.text).toContain('-乙');
    const fromEmpty = diffText('', '甲\n乙');
    expect(fromEmpty).toMatchObject({ added: 2, removed: 0 });
    expect(fromEmpty.text).toContain('+甲');
    expect(fromEmpty.text).toContain('+乙');

    const before = Array.from({ length: 80 }, (_, index) => `旧第${index}行`).join('\n');
    const after = Array.from({ length: 80 }, (_, index) => `新第${index}行`).join('\n');
    const huge = diffText(before, after, { maxChars: 240, contextLines: 1 });
    expect(huge).toMatchObject({ added: 80, removed: 80, truncated: true });
    expect(Array.from(huge.text).length).toBeLessThanOrEqual(240);
  });
});

describe('snapshot and event repository persistence', () => {
  it('keeps snapshots and append-only events isolated per work in memory and cascades deleteWork', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const other = await repo.createWork({ title: '雨夜行' });
    await repo.putChapterSnapshot(snapshot({ workId: work.id, id: 's-old', createdAt: 10 }));
    await repo.putChapterSnapshot(snapshot({ workId: work.id, id: 's-new', createdAt: 20 }));
    await repo.putChapterSnapshot(snapshot({ workId: work.id, id: 's-other-path', path: 'chapters/002-井边.md', chapterNo: 2, createdAt: 15 }));
    await repo.putChapterSnapshot(snapshot({ workId: other.id, id: 's-foreign' }));
    expect((await repo.listChapterSnapshots(work.id)).map((item) => item.id)).toEqual(['s-new', 's-other-path', 's-old']);
    expect((await repo.listChapterSnapshots(work.id, 'chapters/001-一只碗.md')).map((item) => item.id)).toEqual(['s-new', 's-old']);
    expect(await repo.getChapterSnapshot(work.id, 's-foreign')).toBeNull();
    expect((await repo.getChapterSnapshot(other.id, 's-foreign'))?.id).toBe('s-foreign');

    const storedEvent = await appendWorkEvent(repo, {
      workId: work.id,
      type: 'chapter_saved',
      summary: '保存正文 '.repeat(100),
      data: { path: 'chapters/001-一只碗.md', chars: 123, ok: true, nothing: null, big: '长'.repeat(400), bad: { nested: 1 } },
      at: 50,
    });
    expect(storedEvent.id).toMatch(/^event/);
    expect(Array.from(storedEvent.summary).length).toBeLessThanOrEqual(300);
    expect(storedEvent.data?.path).toBe('chapters/001-一只碗.md');
    expect(storedEvent.data?.chars).toBe(123);
    expect(storedEvent.data?.ok).toBe(true);
    expect(storedEvent.data?.nothing).toBeNull();
    expect(Array.from(String(storedEvent.data?.big)).length).toBeLessThanOrEqual(240);
    expect(storedEvent.data?.bad).toBeUndefined();
    await repo.appendWorkEvent(event('e-2', work.id, 60));
    await repo.appendWorkEvent(event('e-1', work.id, 40));
    await repo.appendWorkEvent(event('e-foreign', other.id, 1));
    expect((await repo.listWorkEvents(work.id)).map((item) => item.id)).toEqual([
      'e-1',
      storedEvent.id,
      'e-2',
    ]);

    await repo.deleteChapterSnapshot(work.id, 's-old');
    expect((await repo.listChapterSnapshots(work.id)).map((item) => item.id)).toEqual(['s-new', 's-other-path']);
    await repo.deleteWork(work.id);
    expect(await repo.listChapterSnapshots(work.id)).toEqual([]);
    expect(await repo.listWorkEvents(work.id)).toEqual([]);
    expect((await repo.listWorkEvents(other.id)).map((item) => item.id)).toEqual(['e-foreign']);
  });

  it('round-trips snapshots and events through IndexedDB v10 and cascades deleteWork', async () => {
    const name = `novel-harness-snapshots-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await openHarnessDatabase(name);
    try {
      expect(db.version).toBe(12);
      const repo = createIdbRepository(db);
      const work = await repo.createWork({ title: '长夜行' });
      const saved = snapshot({ workId: work.id, id: 'idb-snapshot' });
      await repo.putChapterSnapshot(saved);
      expect(await repo.getChapterSnapshot(work.id, saved.id)).toEqual(saved);
      expect(await repo.listChapterSnapshots(work.id)).toEqual([saved]);
      const savedEvent = await appendWorkEvent(repo, {
        workId: work.id,
        type: 'chapter_snapshot',
        summary: '保存正文快照',
        data: { snapshotId: saved.id },
        at: 10,
      });
      expect(await repo.listWorkEvents(work.id)).toEqual([savedEvent]);
      await repo.deleteWork(work.id);
      expect(await repo.listChapterSnapshots(work.id)).toEqual([]);
      expect(await repo.listWorkEvents(work.id)).toEqual([]);
    } finally {
      db.close();
      await deleteHarnessDatabase(name);
    }
  });
});

describe('automatic snapshots and append-only event logging', () => {
  it('retains only the latest 20 snapshots per path while keeping all snapshot events', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const doc = chapterDoc(work.id, '正文');
    for (let index = 0; index < 25; index += 1) {
      await createChapterSnapshot(repo, {
        workId: work.id,
        doc: { ...doc, content: `正文第 ${index} 版` },
        reason: `第 ${index} 次`,
        at: 1_000 + index,
      });
    }
    const snapshots = await repo.listChapterSnapshots(work.id, doc.path);
    expect(snapshots).toHaveLength(20);
    expect(snapshots[0]!.createdAt).toBe(1_024);
    expect(snapshots[19]!.createdAt).toBe(1_005);
    const events = await repo.listWorkEvents(work.id);
    expect(events).toHaveLength(25);
    expect(events.every((item) => item.type === 'chapter_snapshot')).toBe(true);
    expect(events[24]!.summary).toContain('第 24 次');
    await expect(
      createChapterSnapshot(repo, { workId: work.id, doc: { ...doc, path: 'notes/a.md' }, reason: '非章节' }),
    ).rejects.toThrow('章节正文');
  });

  it('snapshots overwritten chapters, supports diff/rollback/undo and logs every key action', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const binding = { workspaceId: work.id };
    const tools = createWritingTools(repo, session.id, binding);

    const first = await call(tools.write_chapter as never, {
      chapterNo: 1,
      title: '一只碗',
      content: '天刚亮。\n林青挑水。',
    });
    expect(first).toContain('已保存第 1 章《一只碗》');
    expect(first).not.toContain('自动存为快照');
    expect(await repo.listChapterSnapshots(work.id)).toEqual([]);
    expect((await repo.listWorkEvents(work.id)).map((item) => item.type)).toEqual(['chapter_saved']);

    const second = await call(tools.write_chapter as never, {
      chapterNo: 1,
      title: '一只碗',
      content: '天刚亮。\n林青挑满了水，发现井边有脚印。',
      memoryUpdates: [{ section: 'item', subject: '账册', key: '状态', content: '被涂改' }],
    });
    expect(second).toContain('覆盖前的旧稿已自动存为快照');
    expect(second).toContain('同时记录 1 条长期记忆');
    let snapshots = await repo.listChapterSnapshots(work.id);
    expect(snapshots).toHaveLength(1);
    const v1Snapshot = snapshots[0]!;
    expect(v1Snapshot).toMatchObject({
      path: 'chapters/001-一只碗.md',
      chapterNo: 1,
      title: '第 1 章 一只碗',
      content: '天刚亮。\n林青挑水。',
      reason: '覆盖旧稿前自动快照',
    });
    expect((await repo.listWorkEvents(work.id)).slice(-3).map((item) => item.type)).toEqual([
      'chapter_snapshot',
      'memory_recorded',
      'chapter_saved',
    ]);

    const diff = await call(tools.diff_chapter_snapshot as never, { path: 'chapters/001-一只碗.md' });
    expect(diff).toContain('正文快照对比：chapters/001-一只碗.md（第 1 章《一只碗》）');
    expect(diff).toContain(`快照：${v1Snapshot.id}`);
    expect(diff).toContain('-林青挑水。');
    expect(diff).toContain('+林青挑满了水，发现井边有脚印。');
    expect(diff).toContain('共 +1 行 / -1 行');

    const sameAgain = await call(tools.write_chapter as never, {
      chapterNo: 1,
      title: '一只碗',
      content: '天刚亮。\n林青挑满了水，发现井边有脚印。',
    });
    expect(sameAgain).not.toContain('自动存为快照');
    expect(await repo.listChapterSnapshots(work.id)).toHaveLength(1);

    const renamed = await call(tools.write_chapter as never, {
      chapterNo: 1,
      title: '新标题',
      content: '新稿正文。',
    });
    expect(renamed).toContain('覆盖前的旧稿已自动存为快照');
    expect(await repo.getDocument(work.id, 'chapters/001-一只碗.md')).toBeNull();
    expect((await repo.getDocument(work.id, 'chapters/001-新标题.md'))?.content).toBe('新稿正文。');
    snapshots = await repo.listChapterSnapshots(work.id);
    expect(snapshots).toHaveLength(2);
    expect(snapshots[0]!.path).toBe('chapters/001-一只碗.md');
    expect(snapshots[0]!.content).toBe('天刚亮。\n林青挑满了水，发现井边有脚印。');

    const listed = await call(tools.list_chapter_snapshots as never, { chapterNo: 1, limit: 1 });
    expect(listed).toContain('正文快照（2 份，最新在前；显示前 1 份');
    expect(listed).toContain(snapshots[0]!.id);
    expect(listed).not.toContain(v1Snapshot.id);
    const listedAll = await call(tools.list_chapter_snapshots as never, { path: 'chapters/001-一只碗.md' });
    expect(listedAll).toContain(v1Snapshot.id);
    expect(listedAll).toContain(snapshots[0]!.id);

    const rolledBack = await call(tools.rollback_chapter as never, { snapshotId: v1Snapshot.id });
    expect(rolledBack).toContain('已回滚 chapters/001-一只碗.md（第 1 章《一只碗》');
    expect(rolledBack).toContain('回滚前的当前稿已自动保存为快照');
    expect(await repo.getDocument(work.id, 'chapters/001-新标题.md')).toBeNull();
    const restored = (await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!;
    expect(restored.content).toBe('天刚亮。\n林青挑水。');
    expect(restored.title).toBe('第 1 章 一只碗');
    snapshots = await repo.listChapterSnapshots(work.id);
    expect(snapshots).toHaveLength(3);
    const preRollbackSnapshot = snapshots[0]!;
    expect(preRollbackSnapshot).toMatchObject({
      path: 'chapters/001-新标题.md',
      title: '第 1 章 新标题',
      content: '新稿正文。',
      reason: '回滚前自动快照',
    });
    const afterRollbackEvents = await repo.listWorkEvents(work.id);
    expect(afterRollbackEvents.slice(-2).map((item) => item.type)).toEqual(['chapter_snapshot', 'chapter_rollback']);

    const identicalSnapshot = await createChapterSnapshot(repo, {
      workId: work.id,
      doc: restored,
      reason: '对照测试快照',
    });
    const diffIdentical = await call(tools.diff_chapter_snapshot as never, {
      snapshotId: identicalSnapshot.id,
    });
    expect(diffIdentical).toContain('与当前文档内容一致，没有差异');

    const undo = await call(tools.rollback_chapter as never, { snapshotId: preRollbackSnapshot.id });
    expect(undo).toContain('已回滚 chapters/001-新标题.md');
    expect(await repo.getDocument(work.id, 'chapters/001-一只碗.md')).toBeNull();
    expect((await repo.getDocument(work.id, 'chapters/001-新标题.md'))?.content).toBe('新稿正文。');
    expect(await repo.getDocument(work.id, 'chapters/001-新标题.md')).not.toBeNull();
    expect((await repo.listChapterSnapshots(work.id)).length).toBe(5);

    expect(await call(tools.rollback_chapter as never, { snapshotId: 'snapshot-missing' })).toContain(
      '找不到快照 snapshot-missing',
    );
    const eventsLog = await call(tools.list_work_events as never, { limit: 6 });
    expect(eventsLog).toContain('当前作品关键事件');
    expect(eventsLog).toContain('append-only');
    expect(eventsLog).toContain('保存正文');
    expect(eventsLog).toContain('回滚正文');
    expect(eventsLog).toContain('显示 6 条');
    const lastTypes = (await repo.listWorkEvents(work.id)).slice(-2).map((item) => item.type);
    expect(lastTypes).toEqual(['chapter_snapshot', 'chapter_rollback']);

    const plannedTools = createWritingTools(repo, session.id, { workspaceId: work.id, planModeActive: true });
    const refused = await call(plannedTools.rollback_chapter as never, { snapshotId: v1Snapshot.id });
    expect(refused).toContain('计划模式');
    expect((await repo.getDocument(work.id, 'chapters/001-新标题.md'))?.content).toBe('新稿正文。');
    expect((await repo.listChapterSnapshots(work.id)).length).toBe(5);
  });

  it('logs entity, state, memory, foreshadow and outline writes to the event log', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const binding = { workspaceId: work.id };
    const knowledge = createKnowledgeTools({ repo, sessionId: session.id, binding, mode: 'long' });
    const writing = createWritingTools(repo, session.id, binding);
    const savedEntity = await call(knowledge.save_entity as never, {
      kind: 'character',
      name: '林青',
      summary: '杂役房少年',
      details: '左眉有旧疤',
    });
    expect(savedEntity).toContain('已新建设定卡');
    const entity = (await repo.listEntities(work.id))[0]!;
    await call(knowledge.record_entity_state as never, {
      entityId: entity.id,
      chapter: 1,
      mode: 'addition',
      content: '在杂役房挑水',
    });
    await call(knowledge.record_story_memory as never, {
      section: 'item',
      subject: '筑基丹',
      key: '数量',
      content: '还剩 10 颗',
      sourceChapter: 1,
    });
    await call(knowledge.save_foreshadow as never, {
      content: '井边账册被涂改',
      plantedChapter: 1,
    });
    const hookId = (await repo.listForeshadows(work.id))[0]!.id;
    await call(knowledge.resolve_foreshadow as never, {
      foreshadowId: hookId!,
      resolution: '林青翻出被涂改的页码',
      resolvedChapter: 2,
    });
    await call(writing.save_chapter_outline as never, {
      chapterNo: 2,
      title: '井边',
      coreEvent: '发现账册被涂改',
    });
    const types = (await repo.listWorkEvents(work.id)).map((item) => item.type);
    expect(types).toEqual([
      'entity_saved',
      'entity_state_recorded',
      'memory_recorded',
      'foreshadow_saved',
      'foreshadow_resolved',
      'chapter_outline_saved',
    ]);
    const log = await call(writing.list_work_events as never, { limit: 20 });
    expect(log).toContain('[保存设定卡]');
    expect(log).toContain('[记录设定状态]');
    expect(log).toContain('[记录长期记忆]');
    expect(log).toContain('[记录伏笔]');
    expect(log).toContain('[回收伏笔]');
    expect(log).toContain('[保存章纲]');
    expect(log).toContain('共 6 条');
  });
});
