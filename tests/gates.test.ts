import { describe, expect, it } from 'vitest';
import { createControlTools } from '../src/core/control-tools.js';
import { renderEntityIndex } from '../src/core/entities.js';
import { checkChapterLedger, checkGoalCompletionEvidence } from '../src/core/gates.js';
import { createKnowledgeTools } from '../src/core/knowledge-tools.js';
import { createWritingTools } from '../src/core/tools.js';
import type { ModelSettings, StoredDocument } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

const settings: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '',
};

function chapterDoc(workId: string, content: string): StoredDocument {
  return {
    workspaceId: workId,
    path: 'chapters/001-一只碗.md',
    title: '第 1 章 一只碗',
    content,
    createdAt: 100,
    updatedAt: 100,
  };
}

async function call(
  toolLike: { execute?: (input: never, options: never) => unknown },
  input: Record<string, unknown>,
): Promise<string> {
  const execute = toolLike.execute;
  expect(execute).toBeTypeOf('function');
  return String(await execute!(input as never, { toolCallId: 'call-gate', messages: [] } as never));
}

describe('locked entity hard gate', () => {
  it('rejects save_entity on a locked card while keeping state events allowed, and unlocks explicitly', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const binding = { workspaceId: work.id };
    const knowledge = createKnowledgeTools({ repo, sessionId: session.id, binding, mode: 'long' });
    const writing = createWritingTools(repo, session.id, binding);
    await call(knowledge.save_entity as never, {
      kind: 'character',
      name: '林青',
      aliases: ['阿青'],
      summary: '杂役房少年',
      details: '左眉有旧疤',
    });
    const original = (await repo.listEntities(work.id))[0]!;
    const locked = await call(knowledge.set_entity_lock as never, { entityId: original.id, locked: true });
    expect(locked).toContain('已锁定设定卡 [人物] 林青');
    expect(locked).toContain('record_entity_state');
    const stored = (await repo.getEntity(work.id, original.id))!;
    expect(stored.locked).toBe(true);
    expect(typeof stored.lockedAt).toBe('number');
    expect((await call(knowledge.get_entity as never, { entityId: original.id }))).toContain('【已锁定】');
    expect(renderEntityIndex([stored])).toContain('（已锁定）');

    const eventsBeforeRejected = await repo.listWorkEvents(work.id);
    const rejected = await call(knowledge.save_entity as never, {
      entityId: original.id,
      summary: '被改写的摘要',
      details: '被改写的详情',
    });
    expect(rejected).toContain('已被作者锁定');
    expect(rejected).toContain('set_entity_lock');
    const unchanged = (await repo.getEntity(work.id, original.id))!;
    expect(unchanged.summary).toBe('杂役房少年');
    expect(unchanged.details).toBe('左眉有旧疤');
    expect((await repo.listWorkEvents(work.id)).length).toBe(eventsBeforeRejected.length);

    const state = await call(knowledge.record_entity_state as never, {
      entityId: original.id,
      chapter: 1,
      mode: 'addition',
      content: '在杂役房挑水',
    });
    expect(state).toContain('已记录状态事件');
    const withState = (await repo.getEntity(work.id, original.id))!;
    expect(withState.locked).toBe(true);
    expect(withState.stateEvents).toHaveLength(1);

    expect(await call(knowledge.set_entity_lock as never, { entityId: original.id, locked: true })).toContain(
      '已经是锁定状态，无需变更',
    );
    const unlocked = await call(knowledge.set_entity_lock as never, { name: '阿青', locked: false });
    expect(unlocked).toContain('已解锁设定卡 [人物] 林青');
    const afterUnlock = (await repo.getEntity(work.id, original.id))!;
    expect(afterUnlock.locked).toBeUndefined();
    expect(afterUnlock.lockedAt).toBeUndefined();
    expect(afterUnlock.stateEvents).toHaveLength(1);
    const updated = await call(knowledge.save_entity as never, {
      entityId: original.id,
      summary: '挑水的杂役少年',
    });
    expect(updated).toContain('已更新设定卡');
    expect((await repo.getEntity(work.id, original.id))!.summary).toBe('挑水的杂役少年');
    expect(await call(knowledge.set_entity_lock as never, { name: '不存在', locked: true })).toContain('找不到名称');
    expect(await call(knowledge.set_entity_lock as never, { locked: true })).toContain('需要提供 entityId 或 name');
    const log = await call(writing.list_work_events as never, { limit: 20 });
    expect(log).toContain('锁定设定卡');
    expect(log).toContain('解锁设定卡 [人物] 林青');

    const planned = createKnowledgeTools({
      repo,
      sessionId: session.id,
      binding: { workspaceId: work.id, planModeActive: true },
      mode: 'long',
    });
    expect(await call(planned.set_entity_lock as never, { entityId: original.id, locked: true })).toContain(
      '计划模式',
    );
    expect((await repo.getEntity(work.id, original.id))!.locked).toBeUndefined();
    expect('set_entity_lock' in createKnowledgeTools({ repo, sessionId: session.id, binding, mode: 'short' })).toBe(false);
    expect(
      'set_entity_lock' in createKnowledgeTools({ repo, sessionId: session.id, binding, mode: 'long', readOnly: true }),
    ).toBe(false);
    expect('set_entity_lock' in createKnowledgeTools({ repo, sessionId: session.id, binding, mode: 'framework' })).toBe(true);
  });
});

describe('ledger checks and write gates', () => {
  it('checks fresh memory blocks and continuity documents by timestamps', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    expect(await checkChapterLedger(repo, work.id, 1)).toMatchObject({ found: false, ok: false });
    await repo.putDocument({ ...chapterDoc(work.id, '天刚亮。'), updatedAt: 1_000 });
    expect(await checkChapterLedger(repo, work.id, 1)).toMatchObject({
      found: true,
      ok: false,
      memoryBlockCount: 0,
      continuityUpdated: false,
    });
    await repo.putMemoryBlock({
      id: 'old-memory',
      workId: work.id,
      section: 'timeline',
      subject: '第 1 章',
      content: '旧记录',
      sourceChapter: 1,
      createdAt: 999,
      updatedAt: 999,
    });
    expect((await checkChapterLedger(repo, work.id, 1)).ok).toBe(false);
    await repo.putMemoryBlock({
      id: 'fresh-memory',
      workId: work.id,
      section: 'timeline',
      subject: '第 1 章',
      content: '新记录',
      sourceChapter: 1,
      createdAt: 1_000,
      updatedAt: 1_000,
    });
    expect(await checkChapterLedger(repo, work.id, 1)).toMatchObject({
      ok: true,
      memoryBlockCount: 1,
      continuityUpdated: false,
    });
    await repo.putDocument({
      workspaceId: work.id,
      path: 'memory/continuity.md',
      title: '连续性记忆',
      content: '   ',
      createdAt: 1,
      updatedAt: 2_000,
    });
    expect((await checkChapterLedger(repo, work.id, 1)).continuityUpdated).toBe(false);
    await repo.putDocument({
      workspaceId: work.id,
      path: 'memory/continuity.md',
      title: '连续性记忆',
      content: '第 1 章：林青挑水。',
      createdAt: 1,
      updatedAt: 2_000,
    });
    expect((await checkChapterLedger(repo, work.id, 1)).continuityUpdated).toBe(true);
  });

  it('blocks new chapters until the previous chapter ledger is updated, via memory or continuity', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const binding = { workspaceId: work.id };
    const writing = createWritingTools(repo, session.id, binding);
    const knowledge = createKnowledgeTools({ repo, sessionId: session.id, binding, mode: 'long' });

    expect(
      await call(writing.write_chapter as never, {
        chapterNo: 1,
        title: '一只碗',
        content: '天刚亮，林青挑水。',
      }),
    ).toContain('已保存第 1 章');
    const eventsBeforeBlocked = await repo.listWorkEvents(work.id);
    expect(eventsBeforeBlocked.map((item) => item.type)).toEqual(['chapter_saved']);

    const blockedChapter = await call(writing.write_chapter as never, {
      chapterNo: 2,
      title: '井边',
      content: '井边有账册。',
    });
    expect(blockedChapter).toContain('无法写入第 2 章');
    expect(blockedChapter).toContain('第 1 章');
    expect(blockedChapter).toContain('还没有更新账本');
    expect(await repo.getDocument(work.id, 'chapters/002-井边.md')).toBeNull();
    expect(await repo.listChapterSnapshots(work.id)).toEqual([]);
    const blockedDoc = await call(writing.write_document as never, {
      path: 'chapters/002-井边.md',
      content: '绕过写章工具也不行。',
    });
    expect(blockedDoc).toContain('无法写入第 2 章');
    expect(await repo.getDocument(work.id, 'chapters/002-井边.md')).toBeNull();
    expect((await repo.listWorkEvents(work.id)).length).toBe(eventsBeforeBlocked.length);

    await call(knowledge.record_story_memory as never, {
      section: 'timeline',
      subject: '第 1 章',
      content: '林青在井边发现水。',
      sourceChapter: 1,
    });
    expect((await checkChapterLedger(repo, work.id, 1)).ok).toBe(true);
    expect(
      await call(writing.write_chapter as never, {
        chapterNo: 2,
        title: '井边',
        content: '井边有账册。',
      }),
    ).toContain('已保存第 2 章');
    expect(
      await call(writing.write_chapter as never, { chapterNo: 3, title: '夜探', content: '夜里翻墙。' }),
    ).toContain('无法写入第 3 章');
    await call(writing.write_document as never, {
      path: 'memory/continuity.md',
      content: '# 连续性\n\n第 2 章：账册出现。',
    });
    expect((await checkChapterLedger(repo, work.id, 2)).continuityUpdated).toBe(true);
    expect(
      await call(writing.write_chapter as never, { chapterNo: 3, title: '夜探', content: '夜里翻墙。' }),
    ).toContain('已保存第 3 章');

    const rewrite = await call(writing.write_chapter as never, {
      chapterNo: 1,
      title: '一只碗',
      content: '天刚亮，林青挑满了水。',
    });
    expect(rewrite).toContain('已保存第 1 章');
    expect(rewrite).toContain('覆盖前的旧稿已自动存为快照');
    expect((await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!.content).toBe('天刚亮，林青挑满了水。');
  });

  it('accepts memoryUpdates supplied with write_chapter as ledger evidence for the next chapter', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const writing = createWritingTools(repo, session.id, { workspaceId: work.id });
    const first = await call(writing.write_chapter as never, {
      chapterNo: 1,
      title: '一只碗',
      content: '天刚亮，林青挑水。',
      memoryUpdates: [{ section: 'timeline', subject: '第 1 章', content: '林青在井边挑水' }],
    });
    expect(first).toContain('同时记录 1 条长期记忆');
    expect((await checkChapterLedger(repo, work.id, 1)).ok).toBe(true);
    expect(
      await call(writing.write_chapter as never, { chapterNo: 2, title: '井边', content: '井边有账册。' }),
    ).toContain('已保存第 2 章');
  });
});

describe('goal completion evidence gate', () => {
  it('rejects completion until the latest chapter ledger is updated and no high-severity annotation is open', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const binding = { workspaceId: work.id };
    const writing = createWritingTools(repo, session.id, binding);
    const knowledge = createKnowledgeTools({ repo, sessionId: session.id, binding, mode: 'long' });
    const control = createControlTools({ repo, sessionId: session.id, binding, settings });
    const created = JSON.parse(await call(control.create_goal as never, { objective: '写完第一卷' })) as {
      goal: { id: string; revision: number; phase: string };
    };
    const goalId = created.goal.id;
    expect(created.goal.phase).toBe('active');
    expect(created.goal.revision).toBe(1);

    await call(writing.write_chapter as never, {
      chapterNo: 1,
      title: '一只碗',
      content: '天刚亮。\n\n井边有脚步声。',
    });
    const before = await repo.getSession(session.id);
    const missingLedger = await call(control.update_goal as never, {
      goalId,
      revision: 1,
      action: 'complete',
    });
    expect(missingLedger).toContain('无法执行：目标尚不能标记完成');
    expect(missingLedger).toContain('最新第 1 章');
    expect(missingLedger).toContain('还没有更新账本');
    expect((await repo.getSession(session.id))!.goal).toMatchObject({ phase: 'active', revision: 1 });
    expect((await repo.listWorkEvents(work.id)).some((item) => item.type === 'goal_completed')).toBe(false);
    expect(before?.goal?.phase).toBe('active');

    await call(knowledge.record_story_memory as never, {
      section: 'timeline',
      subject: '第 1 章',
      content: '林青在井边听到脚步声。',
      sourceChapter: 1,
    });
    await call(writing.add_review_annotations as never, {
      annotations: [
        { path: 'chapters/001-一只碗.md', type: 'continuity', severity: 'high', quote: '井边', replacement: '井旁' },
        { path: 'chapters/001-一只碗.md', type: 'style', severity: 'medium', quote: '天刚亮', replacement: '天色亮' },
      ],
    });
    const annotations = await repo.listReviewAnnotations(work.id);
    const high = annotations.find((item) => item.severity === 'high')!;
    const medium = annotations.find((item) => item.severity === 'medium')!;
    const blockedByHigh = await call(control.update_goal as never, {
      goalId,
      revision: 1,
      action: 'complete',
    });
    expect(blockedByHigh).toContain('目标尚不能标记完成');
    expect(blockedByHigh).toContain('1 条高严重度审稿批注待处理');
    expect((await repo.getSession(session.id))!.goal).toMatchObject({ phase: 'active', revision: 1 });
    expect(
      await checkGoalCompletionEvidence(repo, (await repo.getSession(session.id))!),
    ).toMatchObject({ ok: false, openHighAnnotations: 1 });

    await call(writing.ignore_review_annotation as never, { annotationId: high.id });
    expect((await repo.getReviewAnnotation(work.id, medium.id))?.status).toBe('open');
    const completed = JSON.parse(
      await call(control.update_goal as never, { goalId, revision: 1, action: 'complete' }),
    ) as { goal: { phase: string; revision: number } };
    expect(completed.goal).toMatchObject({ phase: 'complete', revision: 2 });
    const finished = (await repo.getSession(session.id))!.goal!;
    expect(finished.phase).toBe('complete');
    expect(finished.revision).toBe(2);
    const events = await repo.listWorkEvents(work.id);
    expect(events[events.length - 1]).toMatchObject({
      type: 'goal_completed',
      data: expect.objectContaining({ goalId, latestChapterNo: 1 }),
    });
    expect(await call(writing.list_work_events as never, { limit: 30 })).toContain('完成长期目标');
  });
});
