import { describe, expect, it } from 'vitest';
import {
  applySkillImport,
  resolutionsForConflict,
  reviewSkillImport,
} from '../src/app/skill-import-plan.js';
import { createSkillResource, type SkillDraft } from '../src/core/skills.js';
import { SessionMode } from '../src/core/session-mode.js';
import type { Skill } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

function existing(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 'skill-rain',
    name: 'rain-noir',
    title: '旧雨夜',
    description: '旧说明',
    content: '旧正文',
    resources: [createSkillResource('references/old.md', '旧资源')],
    enabled: false,
    builtin: false,
    modes: [SessionMode.Long],
    createdAt: 5,
    updatedAt: 5,
    ...overrides,
  };
}

function draft(overrides: Partial<SkillDraft> = {}): SkillDraft {
  return {
    name: 'rain-noir',
    title: '新雨夜',
    description: '新说明',
    content: '# 新正文',
    enabled: true,
    modes: [SessionMode.Short],
    resources: [createSkillResource('references/guide.md', '新资源')],
    ...overrides,
  };
}

describe('skill import review and apply plan', () => {
  it('defaults conflicts to skip, forbids overwriting builtins, and keeps new drafts as create', () => {
    const existingCustom = existing();
    const existingBuiltin = existing({ id: 'builtin-gulong', name: 'gulong', title: '古龙风', builtin: true });
    const items = reviewSkillImport(
      [
        draft({ name: 'rain-noir' }),
        draft({ name: 'gulong', title: '古龙变体' }),
        draft({ name: 'brand-new', title: '全新' }),
      ],
      [existingCustom, existingBuiltin],
    );
    expect(items.map((item) => [item.draft.name, item.conflict?.id ?? null, item.resolution, item.selected])).toEqual([
      ['rain-noir', 'skill-rain', 'skip', true],
      ['gulong', 'builtin-gulong', 'skip', true],
      ['brand-new', null, 'create', true],
    ]);
    expect(resolutionsForConflict(existingCustom)).toEqual(['skip', 'overwrite', 'copy']);
    expect(resolutionsForConflict(existingBuiltin)).toEqual(['skip', 'copy']);
    expect(resolutionsForConflict(null)).toEqual(['create']);
  });

  it('applies overwrite preserving state and modes, copy with unique name, create with chosen modes', async () => {
    const repo = createMemoryRepository();
    await repo.putSkill(existing());
    await repo.putSkill(existing({ id: 'builtin-gulong', name: 'gulong', title: '古龙风', builtin: true }));
    const items = reviewSkillImport(
      [
        draft({ name: 'rain-noir', enabled: true }),
        draft({ name: 'gulong', title: '古龙变体', enabled: false }),
        draft({ name: 'brand-new', title: '全新', enabled: true }),
        draft({ name: 'not-selected', title: '未选' }),
      ],
      await repo.listSkills(),
    );
    items[0]!.resolution = 'overwrite';
    items[1]!.resolution = 'copy';
    items[3]!.selected = false;
    const summary = await applySkillImport(repo, items, [SessionMode.Short]);
    expect(summary).toMatchObject({ created: 1, overwritten: 1, copied: 1, skipped: 1 });

    const list = await repo.listSkills();
    const rain = list.find((skill) => skill.name === 'rain-noir')!;
    expect(rain).toMatchObject({
      id: 'skill-rain',
      title: '新雨夜',
      description: '新说明',
      content: '# 新正文',
      enabled: false,
      modes: [SessionMode.Long],
      createdAt: 5,
      builtin: false,
    });
    expect(rain.resources.map((resource) => resource.path)).toEqual(['references/guide.md']);
    expect(rain.updatedAt).toBeGreaterThanOrEqual(5);

    const gulong = list.find((skill) => skill.id === 'builtin-gulong')!;
    expect(gulong.title).toBe('古龙风');
    expect(gulong.builtin).toBe(true);
    const copy = list.find((skill) => skill.name === 'gulong-2')!;
    expect(copy).toMatchObject({ title: '古龙变体', builtin: false, enabled: false, modes: [SessionMode.Short] });

    const created = list.find((skill) => skill.name === 'brand-new')!;
    expect(created).toMatchObject({ title: '全新', builtin: false, enabled: true, modes: [SessionMode.Short] });
    expect(created.id).not.toBe('skill-rain');
    expect(list.some((skill) => skill.name === 'not-selected')).toBe(false);
  });

  it('refuses empty modes and never overwrites a builtin even if forced', async () => {
    const repo = createMemoryRepository();
    await repo.putSkill(existing({ id: 'builtin-gulong', name: 'gulong', builtin: true }));
    const items = reviewSkillImport([draft({ name: 'gulong', title: '变体' })], await repo.listSkills());
    await expect(applySkillImport(repo, items, [])).rejects.toThrow('至少选择一个适用模式');
    items[0]!.resolution = 'overwrite';
    const summary = await applySkillImport(repo, items, [SessionMode.Short]);
    expect(summary.skipped).toBe(1);
    expect((await repo.listSkills())[0]!.title).toBe('旧雨夜');
  });

  it('copy resolution avoids names already present in the repository, not only batch drafts', async () => {
    const repo = createMemoryRepository();
    await repo.putSkill(existing({ id: 'skill-rain', name: 'foo', title: '已有 foo' }));
    await repo.putSkill(existing({ id: 'skill-rain-2', name: 'foo-2', title: '已有 foo-2' }));
    const items = reviewSkillImport([draft({ name: 'foo', title: '导入 foo' })], await repo.listSkills());
    items[0]!.resolution = 'copy';
    const summary = await applySkillImport(repo, items, [SessionMode.Short]);
    expect(summary.copied).toBe(1);
    const names = (await repo.listSkills()).map((skill) => skill.name).sort();
    expect(names).toEqual(['foo', 'foo-2', 'foo-3']);
  });
});
