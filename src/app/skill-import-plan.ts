import { newId } from '../core/ids.js';
import type { HarnessRepository } from '../core/repository.js';
import type { SessionMode } from '../core/session-mode.js';
import { uniqueSkillName, type SkillDraft } from '../core/skills.js';
import type { Skill } from '../core/types.js';

export type SkillImportResolution = 'create' | 'skip' | 'overwrite' | 'copy';

export interface SkillImportReviewItem {
  key: string;
  draft: SkillDraft;
  /** 与仓库已有 Skill 重名时的已存记录；新建为 null。 */
  conflict: Skill | null;
  resolution: SkillImportResolution;
  selected: boolean;
}

export interface SkillImportSummary {
  created: number;
  overwritten: number;
  copied: number;
  skipped: number;
}

/** 解析草稿与现有 Skills 对照：无重名默认新建；重名默认跳过（内置预设不提供覆盖更新）。 */
export function reviewSkillImport(
  drafts: readonly SkillDraft[],
  existing: readonly Skill[],
): SkillImportReviewItem[] {
  const byName = new Map(existing.map((skill) => [skill.name, skill]));
  const seenKeys = new Map<string, number>();
  return drafts.map((draft) => {
    const conflict = byName.get(draft.name) ?? null;
    const baseKey = `${draft.name}`;
    const repeat = seenKeys.get(baseKey) ?? 0;
    seenKeys.set(baseKey, repeat + 1);
    return {
      key: `${baseKey}:${repeat}`,
      draft: {
        ...draft,
        modes: [...draft.modes],
        resources: draft.resources.map((resource) => ({ ...resource })),
      },
      conflict,
      resolution: conflict === null ? 'create' : 'skip',
      selected: true,
    };
  });
}

/** 重名时允许的处理方式：新建项只有 create；自定义 Skill 可覆盖；内置预设禁止覆盖。 */
export function resolutionsForConflict(conflict: Skill | null): readonly SkillImportResolution[] {
  if (conflict === null) return ['create'];
  return conflict.builtin ? ['skip', 'copy'] : ['skip', 'overwrite', 'copy'];
}

/** 把重名处理枚举转成导入确认弹窗的中文选项文案。 */
export function resolutionLabel(resolution: SkillImportResolution, conflict: Skill | null): string {
  switch (resolution) {
    case 'create':
      return '新建';
    case 'overwrite':
      return `覆盖更新「${conflict?.title ?? ''}」`;
    case 'copy':
      return '另存为副本（自动改名）';
    default:
      return '跳过';
  }
}

function cloneResources(draft: SkillDraft) {
  return draft.resources.map((resource) => ({ ...resource }));
}

/**
 * 执行导入确认：按每项解析结果写入仓库，返回汇总。
 * - create：新 id/时间戳，适用选定模式；
 * - overwrite：仅非内置预设可用，保留原 enabled/modes/createdAt，更新 title/description/content/resources；
 * - copy：用唯一 name 另存（避开仓库已有名与批内其他草稿名），保留选定模式；
 * - skip/未选中：不写入，计入 skipped。
 * 选定模式不能为空（抛 RangeError；界面在按钮上已禁用）。
 */
export async function applySkillImport(
  repo: HarnessRepository,
  items: readonly SkillImportReviewItem[],
  modes: readonly SessionMode[],
): Promise<SkillImportSummary> {
  if (modes.length === 0) throw new RangeError('至少选择一个适用模式');
  const existing = await repo.listSkills();
  const takenNames = new Set<string>([...existing.map((skill) => skill.name), ...items.map((item) => item.draft.name)]);
  const summary: SkillImportSummary = { created: 0, overwritten: 0, copied: 0, skipped: 0 };
  for (const item of items) {
    if (!item.selected || item.resolution === 'skip') {
      summary.skipped += 1;
      continue;
    }
    const now = Date.now();
    const draft = item.draft;
    if (item.resolution === 'overwrite') {
      if (item.conflict === null || item.conflict.builtin) {
        summary.skipped += 1;
        continue;
      }
      const updated: Skill = {
        ...item.conflict,
        title: draft.title,
        description: draft.description,
        content: draft.content,
        resources: cloneResources(draft),
        updatedAt: now,
      };
      await repo.putSkill(updated);
      summary.overwritten += 1;
      continue;
    }
    if (item.resolution === 'copy') {
      const name = uniqueSkillName(draft.name, `${draft.name}-${now}`, takenNames);
      const copy: Skill = {
        id: newId('skill'),
        name,
        title: draft.title,
        description: draft.description,
        content: draft.content,
        resources: cloneResources(draft),
        enabled: draft.enabled,
        builtin: false,
        modes: [...modes],
        createdAt: now,
        updatedAt: now,
      };
      await repo.putSkill(copy);
      summary.copied += 1;
      continue;
    }
    const created: Skill = {
      id: newId('skill'),
      name: draft.name,
      title: draft.title,
      description: draft.description,
      content: draft.content,
      resources: cloneResources(draft),
      enabled: draft.enabled,
      builtin: false,
      modes: [...modes],
      createdAt: now,
      updatedAt: now,
    };
    await repo.putSkill(created);
    summary.created += 1;
  }
  return summary;
}
