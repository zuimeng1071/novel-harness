import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { HarnessRepository } from '../src/core/repository.js';
import {
  WORK_DESCRIPTION_MAX_CHARS,
  WORK_TAG_MAX_CHARS,
  WORK_TAGS_MAX_COUNT,
  normalizeWorkDescription,
  normalizeWorkRecord,
  normalizeWorkTags,
} from '../src/core/work-info.js';
import { createMemoryRepository } from '../src/store/memory.js';
import { createIdbRepository, openHarnessDatabase } from '../src/store/db.js';

function repoBackends(): Array<{ name: string; make: () => Promise<HarnessRepository> }> {
  let counter = 0;
  return [
    { name: 'memory', make: async () => createMemoryRepository() },
    {
      name: 'indexeddb',
      make: async () => {
        counter += 1;
        const db = await openHarnessDatabase(`novel-harness-work-info-${counter}`);
        return createIdbRepository(db);
      },
    },
  ];
}

describe('work description and tags normalization', () => {
  it('trims description and enforces the character limit', () => {
    expect(normalizeWorkDescription('  一段简介  ')).toBe('一段简介');
    expect(normalizeWorkDescription('   ')).toBe('');
    expect(normalizeWorkDescription(undefined)).toBe('');
    const long = '字'.repeat(WORK_DESCRIPTION_MAX_CHARS + 30);
    expect(Array.from(normalizeWorkDescription(long))).toHaveLength(WORK_DESCRIPTION_MAX_CHARS);
  });

  it('trims tags, drops blank entries, deduplicates case-insensitively and enforces limits', () => {
    expect(normalizeWorkTags(['  修仙 ', '仙侠', '', '   ', '修仙', 'XianXia', 'xianxia'])).toEqual([
      '修仙',
      '仙侠',
      'XianXia',
    ]);
    expect(normalizeWorkTags(undefined)).toEqual([]);
    expect(normalizeWorkTags('not-an-array' as unknown as string[])).toEqual([]);
    const tooLong = '标'.repeat(WORK_TAG_MAX_CHARS + 4);
    expect(normalizeWorkTags([tooLong])).toEqual(['标'.repeat(WORK_TAG_MAX_CHARS)]);
    const many = Array.from({ length: WORK_TAGS_MAX_COUNT + 3 }, (_, index) => `标签${index}`);
    expect(normalizeWorkTags(many)).toHaveLength(WORK_TAGS_MAX_COUNT);
  });

  it('fills defaults when reading a legacy work record without description or tags', () => {
    const legacy = { id: 'legacy-work', title: '旧数据', createdAt: 1, updatedAt: 1 };
    expect(normalizeWorkRecord(legacy)).toEqual({ ...legacy, description: '', tags: [] });
    expect(normalizeWorkRecord({ ...legacy, description: ' 旧简介 ', tags: ['旧标签'] }).tags).toEqual(['旧标签']);
  });
});

describe.each(repoBackends())('work info repository ($name)', ({ make }) => {
  it('creates a work with description and tags, defaults missing values, and reads them back', async () => {
    const repo = await make();
    const plain = await repo.createWork({ title: '旧式作品' });
    expect(plain.description).toBe('');
    expect(plain.tags).toEqual([]);

    const work = await repo.createWork({
      title: '长夜行',
      description: '  一个守夜人的故事  ',
      tags: [' 仙侠 ', '悬疑', '仙侠', 'xianxia', 'XianXia'],
    });
    expect(work.description).toBe('一个守夜人的故事');
    expect(work.tags).toEqual(['仙侠', '悬疑', 'xianxia']);
    expect((await repo.listWorks()).find((item) => item.id === work.id)).toMatchObject({
      description: '一个守夜人的故事',
      tags: ['仙侠', '悬疑', 'xianxia'],
    });
    expect(await repo.getWork(work.id)).toMatchObject({
      description: '一个守夜人的故事',
      tags: ['仙侠', '悬疑', 'xianxia'],
    });
  });

  it('updates description and tags without dropping untouched fields', async () => {
    const repo = await make();
    const work = await repo.createWork({ title: '长夜行', description: '初版简介', tags: ['旧标签'] });
    await repo.updateWork(work.id, { description: '  新版简介  ', tags: ['新标签', '新标签', '悬疑'] });
    const updated = await repo.getWork(work.id);
    expect(updated?.description).toBe('新版简介');
    expect(updated?.tags).toEqual(['新标签', '悬疑']);
    await repo.updateWork(work.id, { title: '长夜行·修订' });
    const renamed = await repo.getWork(work.id);
    expect(renamed?.title).toBe('长夜行·修订');
    expect(renamed?.description).toBe('新版简介');
    expect(renamed?.tags).toEqual(['新标签', '悬疑']);
  });

  it('returns defensive copies so callers cannot mutate stored tags', async () => {
    const repo = await make();
    const work = await repo.createWork({ title: '长夜行', tags: ['仙侠'] });
    work.tags.push('被外部改掉');
    const stored = await repo.getWork(work.id);
    expect(stored?.tags).toEqual(['仙侠']);
    stored?.tags.push('又被改掉');
    expect((await repo.getWork(work.id))?.tags).toEqual(['仙侠']);
  });

  it('returns defaults for works created without the new fields', async () => {
    const repo = await make();
    const work = await repo.createWork({ title: '旧数据' });
    expect((await repo.getWork(work.id))?.description).toBe('');
    expect((await repo.getWork(work.id))?.tags).toEqual([]);
  });
});
