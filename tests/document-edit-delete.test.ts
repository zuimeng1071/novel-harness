import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createWritingTools } from '../src/core/tools.js';
import type { ReviewAnnotation, StoredDocument } from '../src/core/types.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

function doc(overrides: Partial<StoredDocument> = {}): StoredDocument {
  return {
    workspaceId: 'work-1',
    path: 'outline.md',
    title: 'outline',
    content: '# 大纲\n\n第一幕：雨夜。\n第二幕：井边。\n第三幕：旧案。\n',
    createdAt: 10,
    updatedAt: 10,
    ...overrides,
  };
}

function annotation(workId: string, overrides: Partial<ReviewAnnotation> = {}): ReviewAnnotation {
  return {
    id: 'review-1',
    workId,
    path: 'outline.md',
    chapterNo: 1,
    type: 'continuity',
    severity: 'medium',
    start: 0,
    end: 1,
    quote: '#',
    replacement: '##',
    note: '测试批注',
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
  return String(await execute!(input as never, { toolCallId: 'call-document', messages: [] } as never));
}

async function setup() {
  const repo = createMemoryRepository();
  const work = await repo.createWork({ title: '长夜行' });
  const other = await repo.createWork({ title: '雨夜行' });
  const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
  const binding = { workspaceId: work.id };
  const tools = createWritingTools(repo, session.id, binding);
  return { repo, work, other, session, tools, binding };
}

describe('edit_document exact replacement', () => {
  it('replaces a unique multiline fragment and records a non-chapter work event', async () => {
    const { repo, work, tools } = await setup();
    await repo.putDocument(doc({ workspaceId: work.id }));
    await call(tools.read_document as never, { path: './outline.md' });
    const result = await call(tools.edit_document as never, {
      path: './outline.md',
      oldText: '第一幕：雨夜。\n第二幕：井边。',
      newText: '第一幕：雨夜。\n第二幕：账册。\n第三幕：黎明。',
    });
    expect(result).toContain('已编辑');
    expect(result).toContain('outline.md');
    expect(result).toContain('字数');
    const saved = await repo.getDocument(work.id, 'outline.md');
    expect(saved?.content).toBe('# 大纲\n\n第一幕：雨夜。\n第二幕：账册。\n第三幕：黎明。\n第三幕：旧案。\n');
    expect(saved?.createdAt).toBe(10);
    expect(await repo.listChapterSnapshots(work.id)).toEqual([]);
    const event = (await repo.listWorkEvents(work.id)).find((item) => item.type === 'document_edited');
    expect(event?.summary).toContain('outline.md');
    expect(event?.data).toMatchObject({ path: 'outline.md', title: 'outline' });
    expect(String(event?.data?.charsBefore)).toBe('24');
  });

  it('treats newText literally (no replacement-pattern expansion)', async () => {
    const { repo, work, tools } = await setup();
    await repo.putDocument(doc({ workspaceId: work.id, content: '甲乙丙' }));
    await call(tools.read_document as never, { path: 'outline.md' });
    await call(tools.edit_document as never, { path: 'outline.md', oldText: '乙', newText: '$&-$1-$$' });
    expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe('甲$&-$1-$$丙');
  });

  it('can delete a fragment with empty newText but refuses to empty the whole document', async () => {
    const { repo, work, tools } = await setup();
    await repo.putDocument(doc({ workspaceId: work.id, content: '第一段。\n\n第二段。' }));
    await call(tools.read_document as never, { path: 'outline.md' });
    const removed = await call(tools.edit_document as never, {
      path: 'outline.md',
      oldText: '\n\n第二段。',
      newText: '',
    });
    expect(removed).toContain('已编辑');
    expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe('第一段。');

    await repo.putDocument(doc({ workspaceId: work.id, content: '  唯一内容  ' }));
    await call(tools.read_document as never, { path: 'outline.md' });
    const empty = await call(tools.edit_document as never, {
      path: 'outline.md',
      oldText: '唯一内容',
      newText: '   ',
    });
    expect(empty).toContain('删除整个文档');
    expect(empty).toContain('delete_document');
    expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe('  唯一内容  ');
  });

  it('refuses zero or multiple matches, empty oldText and missing documents without changing anything', async () => {
    const { repo, work, tools } = await setup();
    await repo.putDocument(doc({ workspaceId: work.id, content: '同一句话。\n同一句话。\n唯一句。' }));
    await call(tools.read_document as never, { path: 'outline.md' });
    const zero = await call(tools.edit_document as never, {
      path: 'outline.md',
      oldText: '不存在的原文',
      newText: '新文',
    });
    expect(zero).toContain('找不到');
    expect(zero).toContain('read_document');
    const multiple = await call(tools.edit_document as never, {
      path: 'outline.md',
      oldText: '同一句话。',
      newText: '改过的话。',
    });
    expect(multiple).toContain('2 次');
    expect(multiple).toContain('更长');
    // 重叠出现也算多次：aba 在 ababa 中出现在位置 0 和 2，不能误改。
    await repo.putDocument(doc({ workspaceId: work.id, path: 'notes/overlap.md', content: 'ababa' }));
    await call(tools.read_document as never, { path: 'notes/overlap.md' });
    const overlapping = await call(tools.edit_document as never, {
      path: 'notes/overlap.md',
      oldText: 'aba',
      newText: 'x',
    });
    expect(overlapping).toContain('2 次');
    expect((await repo.getDocument(work.id, 'notes/overlap.md'))?.content).toBe('ababa');
    const emptyOld = await call(tools.edit_document as never, { path: 'outline.md', oldText: '   ', newText: 'x' });
    expect(emptyOld).toContain('oldText');
    const missing = await call(tools.edit_document as never, { path: 'notes/missing.md', oldText: 'x', newText: 'y' });
    expect(missing).toContain('找不到文档');
    expect(missing).toContain('list_documents');
    expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe('同一句话。\n同一句话。\n唯一句。');
    expect((await repo.listWorkEvents(work.id)).filter((event) => event.type === 'document_edited')).toEqual([]);
  });

  it('snapshots chapter bodies before a successful edit and leaves them untouched on refusal', async () => {
    const { repo, work, tools } = await setup();
    const path = 'chapters/001-一只碗.md';
    const original = '# 第 1 章 一只碗\n\n天刚亮，林青挑满了水。\n\n赵虎把册子合上。';
    await repo.putDocument(doc({ workspaceId: work.id, path, title: '第 1 章 一只碗', content: original }));
    await call(tools.read_document as never, { path });
    const refused = await call(tools.edit_document as never, {
      path,
      oldText: '没有这句',
      newText: '改成这句',
    });
    expect(refused).toContain('找不到');
    expect(await repo.listChapterSnapshots(work.id)).toEqual([]);

    const result = await call(tools.edit_document as never, {
      path,
      oldText: '赵虎把册子合上。',
      newText: '赵虎把账册翻开。',
    });
    expect(result).toContain('已编辑');
    expect(result).toContain('快照');
    expect((await repo.getDocument(work.id, path))?.content).toBe(
      '# 第 1 章 一只碗\n\n天刚亮，林青挑满了水。\n\n赵虎把账册翻开。',
    );
    const snapshots = await repo.listChapterSnapshots(work.id, path);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.content).toBe(original);
    expect(snapshots[0]?.reason).toContain('编辑');
    const events = await repo.listWorkEvents(work.id);
    expect(events.some((event) => event.type === 'chapter_snapshot')).toBe(true);
    expect(events.some((event) => event.type === 'document_edited')).toBe(false);
  });

  it('reports no change without writing when newText equals oldText', async () => {
    const { repo, work, tools } = await setup();
    await repo.putDocument(doc({ workspaceId: work.id, content: '唯一内容' }));
    await call(tools.read_document as never, { path: 'outline.md' });
    const result = await call(tools.edit_document as never, { path: 'outline.md', oldText: '唯一内容', newText: '唯一内容' });
    expect(result).toContain('未修改');
    expect(await repo.listChapterSnapshots(work.id)).toEqual([]);
    expect((await repo.listWorkEvents(work.id)).filter((event) => event.type === 'document_edited')).toEqual([]);
  });

  it('blocks plan mode and cannot reach another work document', async () => {
    const { repo, work, other, session } = await setup();
    await repo.putDocument(doc({ workspaceId: work.id }));
    await repo.putDocument(doc({ workspaceId: other.id, path: 'notes/other.md', content: '另一部作品原文' }));
    const planned = createWritingTools(repo, session.id, { workspaceId: work.id, planModeActive: true });
    const refusal = await call(planned.edit_document as never, {
      path: 'outline.md',
      oldText: '第一幕：雨夜。',
      newText: '第一幕：暴雨。',
    });
    expect(refusal).toContain('计划模式');
    expect((await repo.getDocument(work.id, 'outline.md'))?.content).toContain('第一幕：雨夜。');
    const foreign = await call(planned.edit_document as never, {
      path: 'notes/other.md',
      oldText: '另一部作品原文',
      newText: '被改了',
    });
    expect(foreign).toContain('计划模式');
    const normal = createWritingTools(repo, session.id, { workspaceId: work.id });
    const cross = await call(normal.edit_document as never, {
      path: 'notes/other.md',
      oldText: '另一部作品原文',
      newText: '被改了',
    });
    expect(cross).toContain('找不到文档');
    expect((await repo.getDocument(other.id, 'notes/other.md'))?.content).toBe('另一部作品原文');
  });
});

describe('delete_document', () => {
  it('deletes a non-chapter document, logs the deletion and removes its review annotations only', async () => {
    const { repo, work, tools } = await setup();
    await repo.putDocument(doc({ workspaceId: work.id, content: '12345' }));
    await repo.putDocument(doc({ workspaceId: work.id, path: 'notes/keep.md', title: 'keep', content: '保留' }));
    await repo.putReviewAnnotation(annotation(work.id, { id: 'r-outline', path: 'outline.md' }));
    await repo.putReviewAnnotation(annotation(work.id, { id: 'r-keep', path: 'notes/keep.md' }));
    const result = await call(tools.delete_document as never, { path: './outline.md' });
    expect(result).toContain('已删除文档');
    expect(result).toContain('outline.md');
    expect(await repo.getDocument(work.id, 'outline.md')).toBeNull();
    expect(await repo.getDocument(work.id, 'notes/keep.md')).not.toBeNull();
    expect((await repo.listReviewAnnotations(work.id, 'outline.md'))).toEqual([]);
    expect((await repo.listReviewAnnotations(work.id, 'notes/keep.md')).map((item) => item.id)).toEqual(['r-keep']);
    const event = (await repo.listWorkEvents(work.id)).find((item) => item.type === 'document_deleted');
    expect(event?.summary).toContain('outline.md');
    expect(event?.data).toMatchObject({ path: 'outline.md', title: 'outline', chars: 5 });
  });

  it('snapshots non-empty chapter bodies before deletion and removes path annotations', async () => {
    const { repo, work, tools } = await setup();
    const path = 'chapters/002-井边.md';
    const content = '# 第 2 章 井边\n\n井边的账册被涂改了。';
    await repo.putDocument(doc({ workspaceId: work.id, path, title: '第 2 章 井边', content }));
    await repo.putReviewAnnotation(annotation(work.id, { id: 'r-chapter', path, chapterNo: 2 }));
    const result = await call(tools.delete_document as never, { path });
    expect(result).toContain('已删除文档');
    expect(result).toContain('快照');
    expect(await repo.getDocument(work.id, path)).toBeNull();
    const snapshots = await repo.listChapterSnapshots(work.id, path);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.content).toBe(content);
    expect(snapshots[0]?.reason).toContain('删除');
    expect(await repo.listReviewAnnotations(work.id, path)).toEqual([]);
    const events = await repo.listWorkEvents(work.id);
    expect(events.some((event) => event.type === 'chapter_snapshot')).toBe(true);
    expect(events.some((event) => event.type === 'document_deleted')).toBe(false);
  });

  it('skips pointless snapshots for empty chapter content', async () => {
    const { repo, work, tools } = await setup();
    const path = 'chapters/003-空章.md';
    await repo.putDocument(doc({ workspaceId: work.id, path, title: '第 3 章 空章', content: '   ' }));
    await call(tools.delete_document as never, { path });
    expect(await repo.getDocument(work.id, path)).toBeNull();
    expect(await repo.listChapterSnapshots(work.id, path)).toEqual([]);
  });

  it('refuses missing docs, other-work docs and plan mode with readable reasons', async () => {
    const { repo, work, other, session } = await setup();
    await repo.putDocument(doc({ workspaceId: work.id }));
    await repo.putDocument(doc({ workspaceId: other.id, path: 'notes/other.md', content: '另一部' }));
    const planned = createWritingTools(repo, session.id, { workspaceId: work.id, planModeActive: true });
    expect(await call(planned.delete_document as never, { path: 'outline.md' })).toContain('计划模式');
    expect(await repo.getDocument(work.id, 'outline.md')).not.toBeNull();
    const tools = createWritingTools(repo, session.id, { workspaceId: work.id });
    expect(await call(tools.delete_document as never, { path: 'notes/missing.md' })).toContain('找不到文档');
    expect(await call(tools.delete_document as never, { path: 'notes/other.md' })).toContain('找不到文档');
    expect(await call(tools.delete_document as never, { path: '   ' })).toContain('路径');
    expect(await repo.getDocument(other.id, 'notes/other.md')).not.toBeNull();
  });
});

describe('document write guard: read before write and stale refusal', () => {
  const outline = '# 大纲\n\n第一幕：雨夜。\n第二幕：井边。\n';
  const chapterPath = 'chapters/001-一只碗.md';
  const chapterTitle = '第 1 章 一只碗';

  async function read(tools: Awaited<ReturnType<typeof setup>>['tools'], path: string): Promise<void> {
    const result = await call(tools.read_document as never, { path });
    expect(result).toContain(`# ${path}`);
  }

  it('refuses to overwrite an existing document not read this run, then succeeds after reading', async () => {
    const { repo, work, tools } = await setup();
    await repo.putDocument(doc({ workspaceId: work.id, content: outline, updatedAt: 10 }));

    const refused = await call(tools.write_document as never, { path: 'outline.md', content: '新大纲' });
    expect(refused).toContain('read_document');
    expect(refused).toContain('本轮还没有');
    expect(refused).toContain('已有文档');
    expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe(outline);

    await read(tools, 'outline.md');
    const saved = await call(tools.write_document as never, { path: 'outline.md', content: '新大纲' });
    expect(saved).toContain('已保存 outline.md');
    expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe('新大纲');
  });

  it('refuses stale writes after another session changes the document and succeeds after re-reading', async () => {
    const { repo, work, tools } = await setup();
    await repo.putDocument(doc({ workspaceId: work.id, content: outline, updatedAt: 10 }));
    const otherSession = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const otherTools = createWritingTools(repo, otherSession.id, { workspaceId: work.id });

    await read(tools, 'outline.md');
    await read(otherTools, 'outline.md');
    const otherSaved = await call(otherTools.edit_document as never, {
      path: 'outline.md',
      oldText: '第二幕：井边。',
      newText: '第二幕：账册。',
    });
    expect(otherSaved).toContain('已编辑');

    const staleEdit = await call(tools.edit_document as never, {
      path: 'outline.md',
      oldText: '第一幕：雨夜。',
      newText: '第一幕：暴雨。',
    });
    expect(staleEdit).toContain('文档已被其他会话更新，请重新读取后再改');
    expect(staleEdit).toContain('read_document');
    const staleOverwrite = await call(tools.write_document as never, { path: 'outline.md', content: '被覆盖的大纲' });
    expect(staleOverwrite).toContain('文档已被其他会话更新，请重新读取后再改');

    const afterStale = await repo.getDocument(work.id, 'outline.md');
    expect(afterStale?.content).toContain('第一幕：雨夜。');
    expect(afterStale?.content).toContain('第二幕：账册。');

    await read(tools, 'outline.md');
    const retried = await call(tools.edit_document as never, {
      path: 'outline.md',
      oldText: '第一幕：雨夜。',
      newText: '第一幕：暴雨。',
    });
    expect(retried).toContain('已编辑');
    const afterRetry = await repo.getDocument(work.id, 'outline.md');
    expect(afterRetry?.content).toContain('第一幕：暴雨。');
    expect(afterRetry?.content).toContain('第二幕：账册。');
  });

  it('updates the observation after each write so consecutive edits in one run need only one read', async () => {
    const { repo, work, tools } = await setup();
    await repo.putDocument(doc({ workspaceId: work.id, content: outline }));
    await read(tools, 'outline.md');

    const first = await call(tools.edit_document as never, {
      path: 'outline.md',
      oldText: '第一幕：雨夜。',
      newText: '第一幕：暴雨。',
    });
    expect(first).toContain('已编辑');
    const second = await call(tools.edit_document as never, {
      path: 'outline.md',
      oldText: '第二幕：井边。',
      newText: '第二幕：账册。',
    });
    expect(second).toContain('已编辑');
    const third = await call(tools.write_document as never, { path: 'outline.md', content: '整篇替换后的新大纲。' });
    expect(third).toContain('已保存 outline.md');
    expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe('整篇替换后的新大纲。');
  });

  it('creates a brand-new document without reading first but refuses when the path was created concurrently', async () => {
    const { repo, work, tools } = await setup();
    const created = await call(tools.write_document as never, { path: 'ideas.md', content: '脑洞一。' });
    expect(created).toContain('已保存 ideas.md');
    expect((await repo.getDocument(work.id, 'ideas.md'))?.content).toBe('脑洞一。');

    // 另一个会话（不同观察表）抢先创建了同名路径：不能静默覆盖。
    const otherTools = createWritingTools(repo, 'other-session', { workspaceId: work.id });
    const concurrent = await call(otherTools.write_document as never, { path: 'ideas.md', content: '抢先覆盖。' });
    expect(concurrent).toContain('read_document');
    expect(concurrent).toContain('本轮还没有');
    expect((await repo.getDocument(work.id, 'ideas.md'))?.content).toBe('脑洞一。');

    // 下一轮运行（新的观察表）也必须重新读取，不能沿用上一轮的观察。
    const nextRunTools = createWritingTools(repo, 'next-run-session', { workspaceId: work.id });
    const nextRun = await call(nextRunTools.write_document as never, { path: 'ideas.md', content: '下一轮覆盖。' });
    expect(nextRun).toContain('read_document');
    expect((await repo.getDocument(work.id, 'ideas.md'))?.content).toBe('脑洞一。');
  });

  it('writes a new chapter without reading first and gates overwriting an existing chapter', async () => {
    const { repo, work, tools } = await setup();
    const fresh = await call(tools.write_chapter as never, { chapterNo: 1, title: '一只碗', content: '新章正文。' });
    expect(fresh).toContain('已保存第 1 章');
    expect((await repo.getDocument(work.id, chapterPath))?.content).toContain('新章正文。');

    // 下一轮运行（新的观察表）没读过这份已有章节 → 覆盖被拒。
    const nextRunTools = createWritingTools(repo, 'next-run-session', { workspaceId: work.id });
    const overwrite = await call(nextRunTools.write_chapter as never, { chapterNo: 1, title: '一只碗', content: '未读覆盖。' });
    expect(overwrite).toContain('read_document');
    expect((await repo.getDocument(work.id, chapterPath))?.content).not.toContain('未读覆盖。');

    await read(nextRunTools, chapterPath);
    const rewritten = await call(nextRunTools.write_chapter as never, { chapterNo: 1, title: '一只碗', content: '读后覆盖。' });
    expect(rewritten).toContain('已保存第 1 章');
    expect((await repo.getDocument(work.id, chapterPath))?.content).toContain('读后覆盖。');
  });

  it('gates edit_document, apply_deai_rewrite, accept_review_annotation and save_chapter_outline on the same rule', async () => {
    const { repo, work, tools } = await setup();
    const original = '天刚亮，林青走到井边。\n\n门外忽然传来敲门声。';
    const revised = '天色亮，林青赶到井边。\n\n门外忽然传来敲门声。';
    await repo.putDocument(doc({ workspaceId: work.id, path: chapterPath, title: chapterTitle, content: original }));
    await repo.putDocument(
      doc({ workspaceId: work.id, path: 'outlines/001-雨夜.md', title: '第 1 章 章纲：雨夜', content: '旧章纲。' }),
    );
    const quoteStart = original.indexOf('敲门声');
    await repo.putReviewAnnotation(annotation(work.id, {
      id: 'review-guard',
      path: chapterPath,
      chapterNo: 1,
      quote: '敲门声',
      replacement: '叩门声',
      start: quoteStart,
      end: quoteStart + '敲门声'.length,
    }));

    const editRefusal = await call(tools.edit_document as never, {
      path: chapterPath,
      oldText: '走到井边',
      newText: '赶到井边',
    });
    const rewriteRefusal = await call(tools.apply_deai_rewrite as never, { chapterNo: 1, content: revised });
    const acceptRefusal = await call(tools.accept_review_annotation as never, { annotationId: 'review-guard' });
    const outlineRefusal = await call(tools.save_chapter_outline as never, {
      chapterNo: 1,
      title: '雨夜',
      coreEvent: '井边发现账册',
    });
    for (const refusal of [editRefusal, rewriteRefusal, acceptRefusal, outlineRefusal]) {
      expect(refusal).toContain('read_document');
      expect(refusal).toContain('本轮还没有');
    }
    expect((await repo.getDocument(work.id, chapterPath))?.content).toBe(original);
    expect((await repo.getDocument(work.id, 'outlines/001-雨夜.md'))?.content).toBe('旧章纲。');
    expect((await repo.getReviewAnnotation(work.id, 'review-guard'))?.status).toBe('open');
    expect(await repo.listChapterSnapshots(work.id)).toEqual([]);

    // 读过章节后，同一轮里局部编辑、整章改写、接受批注都能继续（写入后观察表自动更新）。
    await read(tools, chapterPath);
    const edited = await call(tools.edit_document as never, {
      path: chapterPath,
      oldText: '天刚亮',
      newText: '天色亮',
    });
    expect(edited).toContain('已编辑');
    const rewritten = await call(tools.apply_deai_rewrite as never, { chapterNo: 1, content: revised });
    expect(rewritten).toContain('已应用去 AI 味改写第 1 章');
    const accepted = await call(tools.accept_review_annotation as never, { annotationId: 'review-guard' });
    expect(accepted).toContain('已接受批注 review-guard');
    expect((await repo.getReviewAnnotation(work.id, 'review-guard'))?.status).toBe('accepted');
    expect((await repo.getDocument(work.id, chapterPath))?.content).toContain('叩门声');

    // 章纲同样：读过旧章纲后再次保存成功。
    await read(tools, 'outlines/001-雨夜.md');
    const outlineSaved = await call(tools.save_chapter_outline as never, {
      chapterNo: 1,
      title: '雨夜',
      coreEvent: '井边发现账册',
    });
    expect(outlineSaved).toContain('已保存第 1 章章纲');
    expect((await repo.getDocument(work.id, 'outlines/001-雨夜.md'))?.content).toContain('井边发现账册');
  });

  it('refuses write_chapter when another session retitled or changed the same chapter', async () => {
    const { repo, work, tools } = await setup();
    await repo.putDocument(
      doc({ workspaceId: work.id, path: chapterPath, title: chapterTitle, content: '旧正文。', updatedAt: 10 }),
    );
    const otherTools = createWritingTools(repo, 'other-session', { workspaceId: work.id });
    await read(tools, chapterPath);
    await read(otherTools, chapterPath);
    const renamed = await call(otherTools.write_chapter as never, {
      chapterNo: 1,
      title: '新标题',
      content: '别的会话改的正文。',
    });
    expect(renamed).toContain('已保存第 1 章');
    expect(await repo.getDocument(work.id, chapterPath)).toBeNull();

    const refused = await call(tools.write_chapter as never, {
      chapterNo: 1,
      title: '新标题',
      content: '我的正文。',
    });
    expect(refused).toContain('read_document');
    expect((await repo.getDocument(work.id, 'chapters/001-新标题.md'))?.content).toContain('别的会话改的正文。');

    await read(tools, 'chapters/001-新标题.md');
    const saved = await call(tools.write_chapter as never, {
      chapterNo: 1,
      title: '新标题',
      content: '我的正文。',
    });
    expect(saved).toContain('已保存第 1 章');
    expect((await repo.getDocument(work.id, 'chapters/001-新标题.md'))?.content).toContain('我的正文。');
  });

  it('repository conditional writes only replace the expected version and only create when absent', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const base = doc({ workspaceId: work.id, content: 'v1', updatedAt: 100 });
    expect(await repo.createDocumentIfAbsent(base)).toEqual({ ok: true, current: null });

    const conflictCreate = await repo.createDocumentIfAbsent(
      doc({ workspaceId: work.id, content: 'v2', updatedAt: 200 }),
    );
    expect(conflictCreate.ok).toBe(false);
    expect(conflictCreate.current?.content).toBe('v1');
    expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe('v1');

    const wrongVersion = await repo.replaceDocumentIfUnchanged(
      doc({ workspaceId: work.id, content: 'v2', updatedAt: 200 }),
      99,
    );
    expect(wrongVersion.ok).toBe(false);
    expect(wrongVersion.current).toMatchObject({ content: 'v1', updatedAt: 100 });
    expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe('v1');

    const replaced = await repo.replaceDocumentIfUnchanged(
      doc({ workspaceId: work.id, content: 'v2', updatedAt: 200 }),
      100,
    );
    expect(replaced.ok).toBe(true);
    expect(await repo.getDocument(work.id, 'outline.md')).toMatchObject({ content: 'v2', updatedAt: 200 });

    const missing = await repo.replaceDocumentIfUnchanged(
      doc({ workspaceId: work.id, path: 'notes/missing.md', content: 'x', updatedAt: 1 }),
      1,
    );
    expect(missing).toEqual({ ok: false, current: null });
  });

  it('IndexedDB conditional writes compare and write in one transaction and report the current document on conflict', async () => {
    const name = `novel-harness-doc-guard-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await openHarnessDatabase(name);
    try {
      const repo = createIdbRepository(db);
      const work = await repo.createWork({ title: '长夜行' });
      expect(await repo.createDocumentIfAbsent(doc({ workspaceId: work.id, content: 'v1', updatedAt: 100 }))).toEqual({
        ok: true,
        current: null,
      });

      const concurrent = await repo.createDocumentIfAbsent(
        doc({ workspaceId: work.id, content: 'v2', updatedAt: 200 }),
      );
      expect(concurrent.ok).toBe(false);
      expect(concurrent.current?.content).toBe('v1');
      expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe('v1');

      const stale = await repo.replaceDocumentIfUnchanged(
        doc({ workspaceId: work.id, content: 'v2', updatedAt: 200 }),
        99,
      );
      expect(stale.ok).toBe(false);
      expect(stale.current?.content).toBe('v1');
      expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe('v1');

      const replaced = await repo.replaceDocumentIfUnchanged(
        doc({ workspaceId: work.id, content: 'v2', updatedAt: 200 }),
        100,
      );
      expect(replaced.ok).toBe(true);
      expect(await repo.getDocument(work.id, 'outline.md')).toMatchObject({ content: 'v2', updatedAt: 200 });
    } finally {
      db.close();
      await deleteHarnessDatabase(name);
    }
  });
});
