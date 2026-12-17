import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createMemoryRepository } from '../src/store/memory.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import type { HarnessRepository } from '../src/core/repository.js';
import type { Foreshadow, StyleSkill, WorkEntity } from '../src/core/types.js';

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

function style(id: string, title: string, createdAt: number): StyleSkill {
  return {
    id,
    name: `skill-${id}`,
    title,
    description: `${title}的适用说明。`,
    content: `# 文风 Skill：${title}`,
    enabled: true,
    builtin: false,
    createdAt,
    updatedAt: createdAt,
  };
}

async function makeRepos(): Promise<Array<{ name: string; repo: HarnessRepository; cleanup: () => Promise<void> }>> {
  const memory = createMemoryRepository();
  const dbName = `novel-harness-knowledge-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const db = await openHarnessDatabase(dbName);
  expect(db.version).toBe(6);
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

describe('story knowledge persistence (memory + IndexedDB v5)', () => {
  it('stores entities/foreshadows per work, style samples globally, and cascades on deleteWork', async () => {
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

        await repo.putStyleSkill(style('style-2', '对话', 200));
        await repo.putStyleSkill(style('style-1', '雨夜', 100));
        expect((await repo.listStyleSkills()).map((item) => item.id), name).toEqual(['style-1', 'style-2']);
        await repo.deleteStyleSkill('style-2');
        expect((await repo.listStyleSkills()).map((item) => item.id), name).toEqual(['style-1']);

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
        // 文风 Skills 是全局资产，不随某一部作品删除。
        expect((await repo.listStyleSkills()).map((item) => item.id), name).toEqual(['style-1']);

        await repo.deleteEntity(w2.id, 'ent-2');
        await repo.deleteForeshadow(w2.id, 'hook-2');
        expect(await repo.listEntities(w2.id), name).toEqual([]);
        expect(await repo.listForeshadows(w2.id), name).toEqual([]);
      } finally {
        await cleanup();
      }
    }
  });
});
