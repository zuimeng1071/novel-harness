import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  findQuoteRange,
  formatReviewAnnotationLine,
  lineColumnAt,
  locateQuoteForAcceptance,
  REVIEW_MAX_OPEN_PER_PATH,
  shiftAnnotationsAfterEdit,
  validateReviewDraft,
} from '../src/core/review.js';
import { createWritingTools } from '../src/core/tools.js';
import type { ReviewAnnotation, StoredDocument } from '../src/core/types.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

function annotation(overrides: Partial<ReviewAnnotation> = {}): ReviewAnnotation {
  return {
    id: 'review-1',
    workId: 'work-1',
    path: 'chapters/001-一只碗.md',
    chapterNo: 1,
    type: 'continuity',
    severity: 'high',
    start: 0,
    end: 2,
    quote: '甲乙',
    replacement: '甲和乙',
    note: '说明',
    status: 'open',
    createdAt: 10,
    updatedAt: 10,
    ...overrides,
  };
}

async function call(
  toolLike: { execute?: (input: never, options: never) => unknown },
  input: Record<string, unknown>,
): Promise<string> {
  const execute = toolLike.execute;
  expect(execute).toBeTypeOf('function');
  return String(await execute!(input as never, { toolCallId: 'call-review', messages: [] } as never));
}

describe('review annotation validation and pure helpers', () => {
  it('validates type, severity, quote, replacement and note', () => {
    expect(
      validateReviewDraft({
        type: 'continuity',
        severity: 'high',
        quote: '原文',
        replacement: ' 新文 ',
        note: '  问题说明  ',
      }),
    ).toEqual({
      ok: true,
      value: { type: 'continuity', severity: 'high', quote: '原文', replacement: ' 新文 ', note: '问题说明' },
    });
    expect(
      validateReviewDraft({ type: 'style', severity: 'low', quote: '甲', replacement: '' }).ok,
    ).toBe(true);
    expect(validateReviewDraft({ type: 'bad', severity: 'high', quote: '甲', replacement: '乙' }).ok).toBe(false);
    expect(validateReviewDraft({ type: 'style', severity: 'urgent', quote: '甲', replacement: '乙' }).ok).toBe(false);
    expect(validateReviewDraft({ type: 'style', severity: 'low', quote: '  ', replacement: '乙' }).ok).toBe(false);
    expect(validateReviewDraft({ type: 'style', severity: 'low', quote: '甲', replacement: 7 }).ok).toBe(false);
    expect(
      validateReviewDraft({ type: 'style', severity: 'low', quote: '甲', replacement: '长'.repeat(2_001) }).ok,
    ).toBe(false);
    expect(
      validateReviewDraft({ type: 'style', severity: 'low', quote: '甲', replacement: '乙', note: '注'.repeat(601) }).ok,
    ).toBe(false);
  });

  it('locates exact quote ranges, rejects ambiguity and validates hint offsets', () => {
    expect(findQuoteRange('甲乙甲乙丙', '甲乙')).toEqual({
      ok: false,
      message: expect.stringContaining('出现多次'),
    });
    expect(findQuoteRange('甲乙甲乙丙', '甲乙', 0)).toEqual({ ok: true, start: 0, end: 2 });
    expect(findQuoteRange('甲乙甲乙丙', '甲乙', 2)).toEqual({ ok: true, start: 2, end: 4 });
    expect(findQuoteRange('甲乙甲乙丙', '甲乙', 1)).toMatchObject({ ok: false });
    expect(findQuoteRange('甲乙甲乙丙', '丙')).toEqual({ ok: true, start: 4, end: 5 });
    expect(findQuoteRange('甲乙甲乙丙', '丁')).toMatchObject({ ok: false });
    expect(findQuoteRange('甲乙', '甲', -1)).toMatchObject({ ok: false });
    expect(findQuoteRange('甲乙', '')).toMatchObject({ ok: false });
  });

  it('acceptance relocation handles shifted offsets, duplicates and missing quotes', () => {
    expect(locateQuoteForAcceptance('甲乙', { quote: '甲乙', start: 0 })).toEqual({ ok: true, start: 0, end: 2 });
    expect(locateQuoteForAcceptance('X甲乙', { quote: '甲乙', start: 0 })).toEqual({ ok: true, start: 1, end: 3 });
    expect(locateQuoteForAcceptance('甲乙X甲乙', { quote: '甲乙', start: 0 })).toEqual({ ok: true, start: 0, end: 2 });
    expect(locateQuoteForAcceptance('X甲乙X甲乙', { quote: '甲乙', start: 0 })).toMatchObject({ ok: false });
    expect(locateQuoteForAcceptance('甲X丙', { quote: '乙丙', start: 0 })).toMatchObject({ ok: false });
  });

  it('computes one-based line/column, shifts later annotations and formats lines', () => {
    const content = '第一行\n第二行\n第三行';
    expect(lineColumnAt(content, 0)).toEqual({ line: 1, column: 1 });
    expect(lineColumnAt(content, 4)).toEqual({ line: 2, column: 1 });
    expect(lineColumnAt(content, 6)).toEqual({ line: 2, column: 3 });
    expect(lineColumnAt(content, 8)).toEqual({ line: 3, column: 1 });

    const items = [
      annotation({ id: 'before', start: 0, end: 2 }),
      annotation({ id: 'acc', start: 4, end: 6 }),
      annotation({ id: 'touching', start: 6, end: 8 }),
      annotation({ id: 'after', start: 8, end: 10 }),
      annotation({ id: 'overlap', start: 5, end: 9 }),
      annotation({ id: 'closed', start: 8, end: 10, status: 'accepted' }),
      annotation({ id: 'other-path', path: 'chapters/002-井边.md', start: 8, end: 10 }),
    ];
    const shifted = shiftAnnotationsAfterEdit(items, {
      path: 'chapters/001-一只碗.md',
      start: 4,
      end: 6,
      replacementLength: 10,
      acceptedId: 'acc',
    });
    const byId = new Map(shifted.map((item) => [item.id, item]));
    expect(byId.get('before')).toMatchObject({ start: 0, end: 2 });
    expect(byId.get('touching')).toMatchObject({ start: 14, end: 16 });
    expect(byId.get('after')).toMatchObject({ start: 16, end: 18 });
    expect(byId.get('overlap')).toMatchObject({ start: 5, end: 9 });
    expect(byId.get('closed')).toMatchObject({ start: 8, end: 10 });
    expect(byId.get('other-path')).toMatchObject({ start: 8, end: 10 });

    const line = formatReviewAnnotationLine(
      annotation({ start: 4, end: 6, quote: '第二', replacement: '', note: '删去重复' }),
      content,
    );
    expect(line).toContain('- review-1 [高/连续性] chapters/001-一只碗.md 第 2 行第 1 列（字符 4–6）');
    expect(line).toContain('原文“第二”');
    expect(line).toContain('（删除该片段）');
    expect(line).toContain('说明：删去重复');
    expect(line).toContain('待处理');
  });
});

describe('review annotation persistence', () => {
  it('isolates, sorts, filters and cascades annotations in memory and IndexedDB v11', async () => {
    const memory = createMemoryRepository();
    const work = await memory.createWork({ title: '长夜行' });
    const other = await memory.createWork({ title: '雨夜行' });
    await memory.putReviewAnnotation(annotation({ workId: work.id, id: 'r-late', createdAt: 20, updatedAt: 20 }));
    await memory.putReviewAnnotation(annotation({ workId: work.id, id: 'r-early', createdAt: 10, updatedAt: 10 }));
    await memory.putReviewAnnotation(
      annotation({ workId: work.id, id: 'r-other-path', path: 'chapters/002-井边.md', createdAt: 15 }),
    );
    await memory.putReviewAnnotation(annotation({ workId: other.id, id: 'r-foreign', createdAt: 1 }));
    expect((await memory.listReviewAnnotations(work.id)).map((item) => item.id)).toEqual([
      'r-early',
      'r-other-path',
      'r-late',
    ]);
    expect((await memory.listReviewAnnotations(work.id, 'chapters/001-一只碗.md')).map((item) => item.id)).toEqual([
      'r-early',
      'r-late',
    ]);
    expect(await memory.getReviewAnnotation(work.id, 'r-foreign')).toBeNull();
    await memory.deleteWork(work.id);
    expect(await memory.listReviewAnnotations(work.id)).toEqual([]);
    expect((await memory.listReviewAnnotations(other.id)).map((item) => item.id)).toEqual(['r-foreign']);

    const name = `novel-harness-review-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await openHarnessDatabase(name);
    try {
      expect(db.version).toBe(12);
      const repo = createIdbRepository(db);
      const idbWork = await repo.createWork({ title: '长夜行' });
      const saved = annotation({ workId: idbWork.id, id: 'idb-review' });
      await repo.putReviewAnnotation(saved);
      expect(await repo.getReviewAnnotation(idbWork.id, saved.id)).toEqual(saved);
      expect(await repo.listReviewAnnotations(idbWork.id)).toEqual([saved]);
      await repo.deleteWork(idbWork.id);
      expect(await repo.listReviewAnnotations(idbWork.id)).toEqual([]);
    } finally {
      db.close();
      await deleteHarnessDatabase(name);
    }
  });
});

describe('review annotation tools', () => {
  const original =
    '第一行：天刚亮，林青挑水。\n第二行：林青走到井边，发现账册被雨淋湿了，字迹模糊。';

  async function setup(content = original, planModeActive = false) {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const binding = { workspaceId: work.id, ...(planModeActive ? { planModeActive: true } : {}) };
    const tools = createWritingTools(repo, session.id, binding);
    if (content !== '') {
      const doc: StoredDocument = {
        workspaceId: work.id,
        path: 'chapters/001-一只碗.md',
        title: '第 1 章 一只碗',
        content,
        createdAt: 100,
        updatedAt: 100,
      };
      await repo.putDocument(doc);
    }
    return { repo, work, session, tools };
  }

  it('adds evidence-bound annotations, lists them, accepts one at a time with snapshots and shifts later offsets', async () => {
    const { repo, work, tools } = await setup();
    const beforeDoc = (await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!;
    const added = await call(tools.add_review_annotations as never, {
      annotations: [
        {
          path: 'chapters/001-一只碗.md',
          type: 'style',
          severity: 'medium',
          quote: '挑水',
          replacement: '挑满两桶水',
          note: '动作更具体',
        },
        {
          path: 'chapters/001-一只碗.md',
          type: 'continuity',
          severity: 'high',
          quote: '账册被雨淋湿了',
          replacement: '账册被雨水打湿，边角卷起',
          note: '与后文雨水设定一致',
        },
      ],
    });
    expect(added).toContain('已添加 2 条审稿批注');
    expect(added).toContain('[中/文风]');
    expect(added).toContain('[高/连续性]');
    const created = await repo.listReviewAnnotations(work.id);
    expect(created).toHaveLength(2);
    const [first, second] = created as [ReviewAnnotation, ReviewAnnotation];
    expect(first).toMatchObject({
      path: 'chapters/001-一只碗.md',
      chapterNo: 1,
      type: 'style',
      severity: 'medium',
      quote: '挑水',
      replacement: '挑满两桶水',
      note: '动作更具体',
      status: 'open',
      start: original.indexOf('挑水'),
      end: original.indexOf('挑水') + 2,
    });
    expect(second.start).toBe(original.indexOf('账册被雨淋湿了'));
    expect((await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!.content).toBe(original);
    expect(beforeDoc.content).toBe(original);

    const openList = await call(tools.list_review_annotations as never, {});
    expect(openList).toContain('审稿批注（状态：待处理；共 2 条，显示 2 条，最新在前）');
    expect(openList).toContain(first.id);
    expect(openList).toContain(second.id);
    const beforeFirst = original.slice(0, original.indexOf('挑水')).split('\n');
    const beforeSecond = original.slice(0, original.indexOf('账册被雨淋湿了')).split('\n');
    expect(openList).toContain(
      `第 ${beforeFirst.length} 行第 ${beforeFirst[beforeFirst.length - 1]!.length + 1} 列`,
    );
    expect(openList).toContain(
      `第 ${beforeSecond.length} 行第 ${beforeSecond[beforeSecond.length - 1]!.length + 1} 列`,
    );
    expect(await call(tools.list_review_annotations as never, { status: 'ignored' })).toContain('没有符合条件');

    await call(tools.read_document as never, { path: 'chapters/001-一只碗.md' });
    const acceptedFirst = await call(tools.accept_review_annotation as never, { annotationId: first.id });
    expect(acceptedFirst).toContain(`已接受批注 ${first.id}`);
    expect(acceptedFirst).toContain('修改前已自动留快照');
    const afterFirst = (await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!.content;
    expect(afterFirst).toBe(original.replace('挑水', '挑满两桶水'));
    const delta = '挑满两桶水'.length - '挑水'.length;
    const snapshotsAfterFirst = await repo.listChapterSnapshots(work.id);
    expect(snapshotsAfterFirst).toHaveLength(1);
    expect(snapshotsAfterFirst[0]).toMatchObject({ content: original, reason: `接受审稿批注 ${first.id} 前自动快照` });
    expect((await repo.getReviewAnnotation(work.id, first.id))).toMatchObject({
      status: 'accepted',
      appliedSnapshotId: snapshotsAfterFirst[0]!.id,
    });
    const shiftedSecond = (await repo.getReviewAnnotation(work.id, second.id))!;
    expect(shiftedSecond.status).toBe('open');
    expect(shiftedSecond.start).toBe(second.start + delta);
    expect(shiftedSecond.end).toBe(second.end + delta);
    expect(afterFirst.slice(shiftedSecond.start, shiftedSecond.end)).toBe(shiftedSecond.quote);

    const openAfter = await call(tools.list_review_annotations as never, { status: 'open' });
    expect(openAfter).toContain(second.id);
    expect(openAfter).not.toContain(first.id);
    const acceptedList = await call(tools.list_review_annotations as never, { status: 'accepted' });
    expect(acceptedList).toContain(first.id);
    expect(acceptedList).toContain('已接受');
    expect(await call(tools.accept_review_annotation as never, { annotationId: first.id })).toContain(
      '已是「已接受」状态',
    );

    const acceptedSecond = await call(tools.accept_review_annotation as never, { annotationId: second.id });
    expect(acceptedSecond).toContain(`已接受批注 ${second.id}`);
    const finalContent = (await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!.content;
    expect(finalContent).toBe(
      original.replace('挑水', '挑满两桶水').replace('账册被雨淋湿了', '账册被雨水打湿，边角卷起'),
    );
    const snapshotsAfterSecond = await repo.listChapterSnapshots(work.id);
    expect(snapshotsAfterSecond).toHaveLength(2);
    expect(snapshotsAfterSecond[0]!.content).toBe(afterFirst);
    expect((await repo.getReviewAnnotation(work.id, second.id))?.status).toBe('accepted');

    const acceptedEvents = (await repo.listWorkEvents(work.id)).filter(
      (item) => item.type === 'review_annotation_accepted',
    );
    expect(acceptedEvents).toHaveLength(2);
    expect(acceptedEvents[1]!.data?.relocated).toBe(false);

    const rolledBack = await call(tools.rollback_chapter as never, {
      snapshotId: snapshotsAfterFirst[0]!.id,
    });
    expect(rolledBack).toContain('已回滚 chapters/001-一只碗.md');
    expect((await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!.content).toBe(original);

    const events = await call(tools.list_work_events as never, { limit: 50 });
    expect(events).toContain('[添加批注]');
    expect(events).toContain('[接受批注]');
    expect(events).toContain('[回滚正文]');
  });

  it('ignores annotations without touching the document and rejects re-processing', async () => {
    const { repo, work, tools } = await setup();
    await call(tools.add_review_annotations as never, {
      annotations: [
        {
          path: 'chapters/001-一只碗.md',
          type: 'logic',
          severity: 'low',
          quote: '字迹模糊',
          replacement: '字迹难辨',
        },
      ],
    });
    const target = (await repo.listReviewAnnotations(work.id))[0]!;
    const ignored = await call(tools.ignore_review_annotation as never, { annotationId: target.id });
    expect(ignored).toContain(`已忽略批注 ${target.id}`);
    expect(ignored).toContain('正文未修改');
    expect((await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!.content).toBe(original);
    expect(await repo.listChapterSnapshots(work.id)).toEqual([]);
    expect((await repo.getReviewAnnotation(work.id, target.id))?.status).toBe('ignored');
    expect(await call(tools.accept_review_annotation as never, { annotationId: target.id })).toContain(
      '已是「已忽略」状态',
    );
    expect(await call(tools.ignore_review_annotation as never, { annotationId: target.id })).toContain(
      '已是「已忽略」状态',
    );
    const ignoredList = await call(tools.list_review_annotations as never, { status: 'ignored' });
    expect(ignoredList).toContain(target.id);
    expect(ignoredList).toContain('已忽略');
    expect(await call(tools.list_work_events as never, { limit: 20 })).toContain('[忽略批注]');
  });

  it('rejects invalid batches atomically, enforces unique quotes, stale evidence and open limits', async () => {
    const { repo, work, tools } = await setup('林青挑水。林青吃饭。');
    const invalidSecond = await call(tools.add_review_annotations as never, {
      annotations: [
        { path: 'chapters/001-一只碗.md', type: 'style', severity: 'low', quote: '挑水', replacement: '挑满水' },
        { path: 'chapters/001-一只碗.md', type: 'style', severity: 'low', quote: '不存在', replacement: '改' },
      ],
    });
    expect(invalidSecond).toContain('第 2 条');
    expect(await repo.listReviewAnnotations(work.id)).toEqual([]);
    expect((await repo.listWorkEvents(work.id)).length).toBe(0);

    const ambiguous = await call(tools.add_review_annotations as never, {
      annotations: [{ path: 'chapters/001-一只碗.md', type: 'character', severity: 'medium', quote: '林青', replacement: '阿青' }],
    });
    expect(ambiguous).toContain('出现多次');
    expect(await repo.listReviewAnnotations(work.id)).toEqual([]);

    const wrongHint = await call(tools.add_review_annotations as never, {
      annotations: [
        { path: 'chapters/001-一只碗.md', type: 'character', severity: 'medium', quote: '林青', replacement: '阿青', start: 1 },
      ],
    });
    expect(wrongHint).toContain('不一致');
    const badType = await call(tools.add_review_annotations as never, {
      annotations: [
        { path: 'chapters/001-一只碗.md', type: 'nonsense', severity: 'medium', quote: '挑水', replacement: '挑满水' },
      ],
    });
    expect(badType).toContain('批注类型');
    const nonChapter = await call(tools.add_review_annotations as never, {
      annotations: [{ path: 'notes/a.md', type: 'style', severity: 'low', quote: '甲', replacement: '乙' }],
    });
    expect(nonChapter).toContain('只支持章节正文文档');
    const missingDoc = await call(tools.add_review_annotations as never, {
      annotations: [{ path: 'chapters/009-无.md', type: 'style', severity: 'low', quote: '甲', replacement: '乙' }],
    });
    expect(missingDoc).toContain('找不到文档');

    const hinted = await call(tools.add_review_annotations as never, {
      annotations: [
        {
          path: 'chapters/001-一只碗.md',
          type: 'character',
          severity: 'medium',
          quote: '林青',
          replacement: '阿青',
          start: 5,
        },
      ],
    });
    expect(hinted).toContain('已添加 1 条审稿批注');
    const target = (await repo.listReviewAnnotations(work.id))[0]!;
    expect(target.start).toBe(5);
    expect(target.quote).toBe('林青');

    await call(tools.read_document as never, { path: 'chapters/001-一只碗.md' });
    await call(tools.write_chapter as never, {
      chapterNo: 1,
      title: '一只碗',
      content: '小虎挑水。小虎吃饭。',
    });
    const stale = await call(tools.accept_review_annotation as never, { annotationId: target.id });
    expect(stale).toContain('无法接受批注');
    expect(stale).toContain('原文证据已变化');
    expect((await repo.getReviewAnnotation(work.id, target.id))?.status).toBe('open');
    expect((await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!.content).toBe('小虎挑水。小虎吃饭。');

    for (let index = 0; index < REVIEW_MAX_OPEN_PER_PATH; index += 1) {
      await repo.putReviewAnnotation(
        annotation({
          workId: work.id,
          id: `seed-${index}`,
          path: 'chapters/001-一只碗.md',
          quote: '林青',
          start: 0,
          end: 2,
          createdAt: 1_000 + index,
          updatedAt: 1_000 + index,
        }),
      );
    }
    const overLimit = await call(tools.add_review_annotations as never, {
      annotations: [{ path: 'chapters/001-一只碗.md', type: 'style', severity: 'low', quote: '挑水', replacement: '挑水' }],
    });
    expect(overLimit).toContain(`待处理批注已达上限 ${REVIEW_MAX_OPEN_PER_PATH} 条`);
  });

  it('rejects write operations in plan mode and handles missing annotation ids', async () => {
    const { repo, work, session, tools } = await setup();
    await call(tools.add_review_annotations as never, {
      annotations: [{ path: 'chapters/001-一只碗.md', type: 'typo', severity: 'low', quote: '挑水', replacement: '挑水' }],
    });
    const target = (await repo.listReviewAnnotations(work.id))[0]!;
    const planned = createWritingTools(repo, session.id, {
      workspaceId: work.id,
      planModeActive: true,
    });
    expect(
      await call(planned.add_review_annotations as never, {
        annotations: [{ path: 'chapters/001-一只碗.md', type: 'typo', severity: 'low', quote: '挑水', replacement: '挑水' }],
      }),
    ).toContain('计划模式');
    expect(await call(planned.accept_review_annotation as never, { annotationId: target.id })).toContain('计划模式');
    expect(await call(planned.ignore_review_annotation as never, { annotationId: target.id })).toContain('计划模式');
    expect(await call(planned.accept_review_annotation as never, { annotationId: 'review-missing' })).toContain('计划模式');
    expect((await repo.getReviewAnnotation(work.id, target.id))?.status).toBe('open');
    expect((await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!.content).toBe(original);

    expect(await call(tools.accept_review_annotation as never, { annotationId: 'review-missing' })).toContain(
      '找不到审稿批注',
    );
    expect(await call(tools.ignore_review_annotation as never, { annotationId: 'review-missing' })).toContain(
      '找不到审稿批注',
    );
    expect(await call(tools.list_review_annotations as never, { path: 'chapters/009-无.md' })).toContain(
      '没有符合条件',
    );
  });
});
