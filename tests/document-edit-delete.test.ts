import { describe, expect, it } from 'vitest';
import { createWritingTools } from '../src/core/tools.js';
import type { ReviewAnnotation, StoredDocument } from '../src/core/types.js';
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
    await call(tools.edit_document as never, { path: 'outline.md', oldText: '乙', newText: '$&-$1-$$' });
    expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe('甲$&-$1-$$丙');
  });

  it('can delete a fragment with empty newText but refuses to empty the whole document', async () => {
    const { repo, work, tools } = await setup();
    await repo.putDocument(doc({ workspaceId: work.id, content: '第一段。\n\n第二段。' }));
    const removed = await call(tools.edit_document as never, {
      path: 'outline.md',
      oldText: '\n\n第二段。',
      newText: '',
    });
    expect(removed).toContain('已编辑');
    expect((await repo.getDocument(work.id, 'outline.md'))?.content).toBe('第一段。');

    await repo.putDocument(doc({ workspaceId: work.id, content: '  唯一内容  ' }));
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
