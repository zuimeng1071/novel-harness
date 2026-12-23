import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { createMemoryRepository } from '../src/store/memory.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import type { HarnessRepository } from '../src/core/repository.js';
import { SessionMode } from '../src/core/session-mode.js';
import type { Foreshadow, Skill, WorkEntity } from '../src/core/types.js';

function entity(workId: string, id: string, name: string): WorkEntity {
  return {
    id,
    workId,
    kind: 'character',
    name,
    aliases: [`小${name}`],
    summary: `${name}的摘要`,
    details: `${name}的详情`,
    createdAt: 100,
    updatedAt: 100,
  };
}

function hook(workId: string, id: string, content: string): Foreshadow {
  return {
    id,
    workId,
    content,
    plantedChapter: 1,
    status: 'open',
    resolvedChapter: null,
    resolution: '',
    createdAt: 100,
    updatedAt: 100,
  };
}

function style(id: string, title: string, createdAt: number): Skill {
  return {
    id,
    name: `skill-${id}`,
    title,
    description: `${title}的适用说明。`,
    content: `# 文风 Skill：${title}`,
    resources: [],
    enabled: true,
    builtin: false,
    modes: [SessionMode.Long, SessionMode.Short],
    createdAt,
    updatedAt: createdAt,
  };
}

async function makeRepos(): Promise<Array<{ name: string; repo: HarnessRepository; cleanup: () => Promise<void> }>> {
  const memory = createMemoryRepository();
  const dbName = `novel-harness-knowledge-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const db = await openHarnessDatabase(dbName);
    expect(db.version).toBe(11);
  return [
    { name: 'memory', repo: memory, cleanup: async () => memory.reset() },
    {
      name: 'indexeddb',
      repo: createIdbRepository(db),
      cleanup: async () => {
        db.close();
        await deleteHarnessDatabase(dbName);
      },
    },
  ];
}

describe('story knowledge persistence (memory + IndexedDB v7)', () => {
  it('stores entities/foreshadows per work, skills globally, and cascades on deleteWork', async () => {
    const repos = await makeRepos();
    for (const { name, repo, cleanup } of repos) {
      try {
        const w1 = await repo.createWork({ title: '长夜行' });
        const w2 = await repo.createWork({ title: '雨夜行' });
        const session = await repo.createSession({ mode: 'long', workspaceId: w1.id });

        await repo.putEntity(entity(w1.id, 'ent-1', '林青'));
        await repo.putEntity(entity(w2.id, 'ent-2', '周砚'));
        expect((await repo.listEntities(w1.id)).map((item) => item.name), name).toEqual(['林青']);
        expect(await repo.getEntity(w1.id, 'ent-2'), name).toBeNull();
        expect(await repo.getEntity(w2.id, 'ent-1'), name).toBeNull();
        // 错误 workId 不能删除其他作品的实体。
        await repo.deleteEntity(w1.id, 'ent-2');
        expect(await repo.getEntity(w2.id, 'ent-2'), name).not.toBeNull();

        await repo.putForeshadow(hook(w1.id, 'hook-1', '账册里被涂改的一页。'));
        await repo.putForeshadow(hook(w2.id, 'hook-2', '半块玉牌。'));
        expect((await repo.listForeshadows(w1.id)).map((item) => item.id), name).toEqual(['hook-1']);
        expect(await repo.getForeshadow(w1.id, 'hook-2'), name).toBeNull();
        await repo.deleteForeshadow(w1.id, 'hook-2');
        expect(await repo.getForeshadow(w2.id, 'hook-2'), name).not.toBeNull();
        const resolved = { ...hook(w1.id, 'hook-1', '账册里被涂改的一页。'), status: 'resolved' as const, resolvedChapter: 6, resolution: '当众念出账册。' };
        await repo.putForeshadow(resolved);
        expect((await repo.getForeshadow(w1.id, 'hook-1'))?.resolution, name).toBe('当众念出账册。');

        await repo.putSkill(style('style-2', '对话', 200));
        await repo.putSkill(style('style-1', '雨夜', 100));
        expect((await repo.listSkills()).map((item) => item.id), name).toEqual(['style-1', 'style-2']);
        expect((await repo.listSkills())[0]?.modes, name).toEqual([SessionMode.Short, SessionMode.Long]);
        await repo.deleteSkill('style-2');
        expect((await repo.listSkills()).map((item) => item.id), name).toEqual(['style-1']);

        await repo.putDocument({
          workspaceId: w1.id,
          path: 'outline.md',
          title: 'outline',
          content: '# 大纲',
          createdAt: 1,
          updatedAt: 1,
        });
        await repo.deleteWork(w1.id);
        expect(await repo.listDocuments(w1.id), name).toEqual([]);
        expect(await repo.listEntities(w1.id), name).toEqual([]);
        expect(await repo.listForeshadows(w1.id), name).toEqual([]);
        expect(await repo.getSession(session.id), name).toMatchObject({ workspaceId: null });
        expect((await repo.getEntity(w2.id, 'ent-2'))?.name, name).toBe('周砚');
        expect((await repo.getForeshadow(w2.id, 'hook-2'))?.content, name).toBe('半块玉牌。');
        // Skills 是全局资产，不随某一部作品删除。
        expect((await repo.listSkills()).map((item) => item.id), name).toEqual(['style-1']);

        await repo.deleteEntity(w2.id, 'ent-2');
        await repo.deleteForeshadow(w2.id, 'hook-2');
        expect(await repo.listEntities(w2.id), name).toEqual([]);
        expect(await repo.listForeshadows(w2.id), name).toEqual([]);
      } finally {
        await cleanup();
      }
    }
  });

  it('migrates v6 styleSkills rows into v7 skills with modes and keeps edited content', async () => {
    const dbName = `novel-harness-migration-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const legacy = await openDB(dbName, 6, {
      upgrade(db) {
        db.createObjectStore('styleSkills', { keyPath: 'id' });
      },
    });
    await legacy.put('styleSkills', {
      id: 'builtin-gulong',
      name: 'gulong',
      title: '古龙风（我的改版）',
      description: '短句',
      content: '# 作者改过的正文',
      enabled: false,
      builtin: true,
      createdAt: 1,
      updatedAt: 2,
    });
    await legacy.put('styleSkills', {
      id: 'skill-custom',
      name: 'de-ai',
      title: '去 AI 味',
      description: '',
      content: '# 去 AI 味',
      enabled: true,
      builtin: false,
      createdAt: 3,
      updatedAt: 3,
    });
    legacy.close();
    const db = await openHarnessDatabase(dbName);
    try {
    expect(db.version).toBe(11);
      const repo = createIdbRepository(db);
      const skills = await repo.listSkills();
      expect(skills.map((skill) => skill.name)).toEqual(['gulong', 'de-ai']);
      expect(skills.find((skill) => skill.name === 'gulong')).toMatchObject({
        title: '古龙风（我的改版）',
        content: '# 作者改过的正文',
        enabled: false,
        modes: [SessionMode.Short, SessionMode.Long],
      });
      expect(skills.find((skill) => skill.name === 'de-ai')?.modes).toEqual([
        SessionMode.Idea,
        SessionMode.Framework,
        SessionMode.Short,
        SessionMode.Long,
      ]);
    } finally {
      db.close();
      await deleteHarnessDatabase(dbName);
    }
  });
});
