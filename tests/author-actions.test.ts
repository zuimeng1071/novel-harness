import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { acceptReviewAnnotation, ignoreReviewAnnotation } from '../src/core/review-actions.js';
import { rollbackChapterSnapshot } from '../src/core/snapshot-actions.js';
import type { ReviewAnnotation } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

function annotation(overrides: Partial<ReviewAnnotation> = {}): ReviewAnnotation {
  return {
    id: 'r1',
    workId: '',
    path: 'chapters/001-一只碗.md',
    chapterNo: 1,
    type: 'character',
    severity: 'medium',
    start: 7,
    end: 11,
    quote: '他走了。',
    replacement: '他转身离开。',
    note: '动作更具体',
    status: 'open',
    createdAt: 10,
    updatedAt: 10,
    ...overrides,
  };
}

async function seed() {
  const repo = createMemoryRepository();
  const work = await repo.createWork({ title: '长夜行' });
  await repo.putDocument({
    workspaceId: work.id,
    path: 'chapters/001-一只碗.md',
    title: '第 1 章 一只碗',
    content: '林青左眉有疤。他走了。门外下雨。',
    createdAt: 1,
    updatedAt: 1,
  });
  await repo.putReviewAnnotation(annotation({ workId: work.id, id: 'r1' }));
  await repo.putReviewAnnotation(
    annotation({
      workId: work.id,
      id: 'r2',
      start: 11,
      end: 16,
      quote: '门外下雨。',
      replacement: '院外落着雨。',
      type: 'style',
    }),
  );
  return { repo, work };
}

describe('author-facing review actions', () => {
  it('accepts one annotation, snapshots before editing and shifts remaining annotations', async () => {
    const { repo, work } = await seed();
    const outcome = await acceptReviewAnnotation(repo, work.id, 'r1', 100);
    expect(outcome.ok).toBe(true);
    expect(outcome.snapshotId).toBeTruthy();
    expect(outcome.message).toContain('已接受批注 r1');
    expect(outcome.message).toContain('快照');
    const doc = (await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!;
    expect(doc.content).toBe('林青左眉有疤。他转身离开。门外下雨。');
    const accepted = (await repo.getReviewAnnotation(work.id, 'r1'))!;
    expect(accepted.status).toBe('accepted');
    expect(accepted.appliedSnapshotId).toBe(outcome.snapshotId);
    const second = (await repo.getReviewAnnotation(work.id, 'r2'))!;
    expect(second.start).toBe(13);
    const events = await repo.listWorkEvents(work.id);
    expect(events.map((event) => event.type)).toContain('review_annotation_accepted');
    const again = await acceptReviewAnnotation(repo, work.id, 'r1', 101);
    expect(again.ok).toBe(false);
    expect(again.message).toContain('已是');
  });

  it('ignores an annotation without touching the chapter or creating a snapshot', async () => {
    const { repo, work } = await seed();
    const outcome = await ignoreReviewAnnotation(repo, work.id, 'r2', 100);
    expect(outcome.ok).toBe(true);
    expect(outcome.message).toContain('正文未修改');
    expect((await repo.getReviewAnnotation(work.id, 'r2'))!.status).toBe('ignored');
    expect((await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!.content).toBe('林青左眉有疤。他走了。门外下雨。');
    expect(await repo.listChapterSnapshots(work.id)).toHaveLength(0);
    expect((await ignoreReviewAnnotation(repo, work.id, 'r2', 101)).ok).toBe(false);
    expect((await ignoreReviewAnnotation(repo, work.id, 'missing', 101)).ok).toBe(false);
  });

  it('rolls back an accepted annotation via its snapshot and keeps a safety snapshot for undo', async () => {
    const { repo, work } = await seed();
    const accepted = await acceptReviewAnnotation(repo, work.id, 'r1', 100);
    const rollback = await rollbackChapterSnapshot(repo, work.id, accepted.snapshotId!, 200);
    expect(rollback.ok).toBe(true);
    expect(rollback.safetySnapshotIds).toHaveLength(1);
    expect(rollback.message).toContain('已回滚');
    const restored = (await repo.getDocument(work.id, 'chapters/001-一只碗.md'))!;
    expect(restored.content).toBe('林青左眉有疤。他走了。门外下雨。');
    const snapshots = await repo.listChapterSnapshots(work.id);
    expect(snapshots.length).toBe(2);
    expect(snapshots.some((snapshot) => snapshot.reason === '回滚前自动快照')).toBe(true);
    const events = await repo.listWorkEvents(work.id);
    expect(events.map((event) => event.type)).toContain('chapter_rollback');
    const missing = await rollbackChapterSnapshot(repo, work.id, 'no-such-snapshot', 300);
    expect(missing.ok).toBe(false);
    expect(missing.message).toContain('找不到快照');
  });
});

describe('author review panel wiring', () => {
  it('exposes annotation accept/ignore, snapshot diff/rollback, event log and entity lock controls', () => {
    const panel = readFileSync(resolve('src/app/WorkspacePanel.tsx'), 'utf8');
    expect(panel).toContain("id=\"workspace-tab-review\"");
    expect(panel).toContain("id=\"workspace-panel-review\"");
    expect(panel).toContain('acceptReviewAnnotation(repo, workspaceId, annotationId)');
    expect(panel).toContain('ignoreReviewAnnotation(repo, workspaceId, annotationId)');
    expect(panel).toContain('rollbackChapterSnapshot(repo, workspaceId, snapshot.id)');
    expect(panel).toContain('diffText(snapshot.content, current?.content');
    expect(panel).toContain('formatWorkEventLine(event)');
    expect(panel).toContain('handleToggleEntityLock');
    expect(panel).toContain('setEntityLock(repo, workspaceId, entity, entity.locked !== true)');
    expect(panel).toContain('接受并改写');
    expect(panel).toContain('忽略');
    expect(panel).toContain('查看与当前差异');
    expect(panel).toContain('回滚到此快照');
    expect(panel).toContain('锁定设定卡');
  });
});
