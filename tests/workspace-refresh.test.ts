import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  loadWorkspaceDetails,
  loadWorkspaceSnapshot,
} from '../src/app/workspace-refresh.js';
import { WorkspacePanel } from '../src/app/WorkspacePanel.js';
import type { Session, StoredDocument } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

const NOW = 1_700_000_000_000;

function documentOf(workspaceId: string, path: string, content: string): StoredDocument {
  return {
    workspaceId,
    path,
    title: path,
    content,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('workspace snapshot refresh', () => {
  it('reads latest documents, works and session even from a stale session object', async () => {
    const repo = createMemoryRepository();
    const workA = await repo.createWork({ title: '书 A' });
    const workB = await repo.createWork({ title: '书 B' });
    const session = await repo.createSession({ mode: 'long', workspaceId: workA.id });
    const initial = await loadWorkspaceSnapshot(repo, session);
    expect(initial.workspaceId).toBe(workA.id);
    expect(initial.documents).toEqual([]);

    await repo.putDocument(documentOf(workA.id, 'notes/a.md', 'A 的内容'));
    await repo.putDocument(documentOf(workB.id, 'chapters/001-b.md', 'B 的新章'));
    await repo.updateSession(session.id, { workspaceId: workB.id, title: '切换后的会话标题' });

    const refreshed = await loadWorkspaceSnapshot(repo, session);
    expect(refreshed.session?.workspaceId).toBe(workB.id);
    expect(refreshed.session?.title).toBe('切换后的会话标题');
    expect(refreshed.sessions.find((item) => item.id === session.id)?.workspaceId).toBe(workB.id);
    expect(refreshed.works.map((work) => work.id)).toEqual([workA.id, workB.id]);
    expect(refreshed.workspaceId).toBe(workB.id);
    expect(refreshed.documents.map((doc) => doc.path)).toEqual(['chapters/001-b.md']);
  });

  it('keeps a draft session unpersisted while still loading its bound work documents', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '草稿作品' });
    await repo.putDocument(documentOf(work.id, 'notes/a.md', '已有内容'));
    const draft: Session = {
      id: 'draft-local',
      title: '新会话',
      mode: 'long',
      workspaceId: work.id,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const snapshot = await loadWorkspaceSnapshot(repo, draft);
    expect(snapshot.session).toBeNull();
    expect(snapshot.workspaceId).toBe(work.id);
    expect(snapshot.documents.map((doc) => doc.path)).toEqual(['notes/a.md']);
  });

  it('propagates repository read failures instead of returning a partial snapshot', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    repo.listSessions = async () => {
      throw new Error('会话读取失败');
    };
    await expect(loadWorkspaceSnapshot(repo, session)).rejects.toThrow('会话读取失败');
  });
});

describe('workspace details refresh', () => {
  it('loads entities, foreshadows and review data for the bound work', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '书' });
    expect(await loadWorkspaceDetails(repo, null)).toEqual({
      entities: [],
      foreshadows: [],
      annotations: [],
      snapshots: [],
      events: [],
    });
    expect(await loadWorkspaceDetails(repo, work.id)).toEqual({
      entities: [],
      foreshadows: [],
      annotations: [],
      snapshots: [],
      events: [],
    });

    await repo.putEntity({
      id: 'entity-1',
      workId: work.id,
      kind: 'character',
      name: '林青',
      aliases: [],
      summary: '主角',
      details: '',
      createdAt: NOW,
      updatedAt: NOW,
    });
    await repo.putForeshadow({
      id: 'foreshadow-1',
      workId: work.id,
      content: '一封没有寄出的信',
      plantedChapter: 1,
      status: 'open',
      resolvedChapter: null,
      resolution: '',
      createdAt: NOW,
      updatedAt: NOW,
    });
    await repo.putReviewAnnotation({
      id: 'review-1',
      workId: work.id,
      path: 'chapters/001-雨夜.md',
      chapterNo: 1,
      type: 'logic',
      severity: 'low',
      start: 0,
      end: 1,
      quote: '甲',
      replacement: '乙',
      note: '',
      status: 'open',
      createdAt: NOW,
      updatedAt: NOW,
    });
    await repo.putChapterSnapshot({
      id: 'snapshot-1',
      workId: work.id,
      path: 'chapters/001-雨夜.md',
      chapterNo: 1,
      title: '第 1 章',
      content: '甲',
      reason: '测试快照',
      createdAt: NOW,
    });
    await repo.appendWorkEvent({
      id: 'event-1',
      workId: work.id,
      type: 'entity_saved',
      summary: '新建设定卡',
      createdAt: NOW,
    });

    const details = await loadWorkspaceDetails(repo, work.id);
    expect(details.entities.map((item) => item.id)).toEqual(['entity-1']);
    expect(details.foreshadows.map((item) => item.id)).toEqual(['foreshadow-1']);
    expect(details.annotations.map((item) => item.id)).toEqual(['review-1']);
    expect(details.snapshots.map((item) => item.id)).toEqual(['snapshot-1']);
    expect(details.events.map((item) => item.id)).toEqual(['event-1']);
  });

  it('propagates detail read failures', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '书' });
    repo.listForeshadows = async () => {
      throw new Error('伏笔读取失败');
    };
    await expect(loadWorkspaceDetails(repo, work.id)).rejects.toThrow('伏笔读取失败');
  });
});

describe('workspace panel refresh entry', () => {
  it('renders a labelled refresh button in the panel header', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    const html = renderToStaticMarkup(
      createElement(WorkspacePanel, {
        open: true,
        workspaceId: session.workspaceId,
        workTitle: '',
        documents: [],
        repo,
        session,
        onClose: () => undefined,
        onChanged: () => undefined,
        onRefresh: async () => ({ workspaceId: session.workspaceId, documents: [] }),
      }),
    );
    expect(html).toContain('aria-label="刷新作品数据"');
    expect(html).toContain('title="刷新作品数据"');
    expect(html).toContain('aria-label="关闭作品面板"');
    expect(html).not.toContain('关闭刷新提示');
  });
});
