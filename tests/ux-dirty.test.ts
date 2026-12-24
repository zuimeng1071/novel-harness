import { describe, expect, it } from 'vitest';
import {
  createDefaultModelCatalog,
} from '../src/core/model-catalog.js';
import {
  DEFAULT_GENERATION_PREFERENCES,
  normalizeGenerationPreferences,
} from '../src/core/preferences.js';
import {
  confirmDiscardDraft,
  isSettingsDirty,
  isSkillEditorDirty,
} from '../src/app/dirty-state.js';
import { nextFocusIndex } from '../src/app/modal-focus.js';

describe('settings dirty detection', () => {
  const baseline = createDefaultModelCatalog(100);
  const baselinePrefs = normalizeGenerationPreferences(DEFAULT_GENERATION_PREFERENCES);

  it('ignores unchanged data, whitespace and timestamp-only edits', () => {
    const cloned = structuredClone(baseline);
    cloned.connections[0]!.updatedAt = 9_999;
    cloned.connections[0]!.models[0]!.updatedAt = 9_998;
    expect(isSettingsDirty(cloned, baselinePrefs, baseline, baselinePrefs)).toBe(false);
    const spaced = structuredClone(baseline);
    spaced.connections[0]!.baseUrl = `  ${spaced.connections[0]!.baseUrl}  `;
    expect(isSettingsDirty(spaced, baselinePrefs, baseline, baselinePrefs)).toBe(false);
  });

  it('detects connection/model and preference changes', () => {
    const changed = structuredClone(baseline);
    changed.connections[0]!.apiKey = 'new-key';
    expect(isSettingsDirty(changed, baselinePrefs, baseline, baselinePrefs)).toBe(true);
    const modelChanged = structuredClone(baseline);
    modelChanged.connections[0]!.models[0]!.modelId = 'another-model';
    expect(isSettingsDirty(modelChanged, baselinePrefs, baseline, baselinePrefs)).toBe(true);
    const activeChanged = { ...structuredClone(baseline), activeModelId: 'other-profile' };
    expect(isSettingsDirty(activeChanged, baselinePrefs, baseline, baselinePrefs)).toBe(true);
    const cacheChanged = structuredClone(baseline);
    cacheChanged.connections[0]!.cacheControl = true;
    expect(isSettingsDirty(cacheChanged, baselinePrefs, baseline, baselinePrefs)).toBe(true);
    expect(
      isSettingsDirty(baseline, { ...baselinePrefs, autoCompact: !baselinePrefs.autoCompact }, baseline, baselinePrefs),
    ).toBe(true);
    expect(
      isSettingsDirty(baseline, { ...baselinePrefs, maxRetries: baselinePrefs.maxRetries + 1 }, baseline, baselinePrefs),
    ).toBe(true);
    const reverted = structuredClone(baseline);
    reverted.connections[0]!.name = `${reverted.connections[0]!.name}   `;
    reverted.connections[0]!.updatedAt = 5_000;
    expect(isSettingsDirty(reverted, baselinePrefs, baseline, baselinePrefs)).toBe(false);
  });
});

describe('skill dirty detection and discard confirmation', () => {
  const skill = {
    name: 'de-ai',
    title: '去 AI 味',
    description: '清理模板腔',
    content: '# 去 AI 味\n\n删掉套话。',
    enabled: true,
    modes: ['long', 'short'],
    resources: [{ path: 'references/a.md' }],
  };

  it('ignores trimmed whitespace/mode order but detects real edits', () => {
    expect(
      isSkillEditorDirty(
        { ...skill, name: ' de-ai ', title: ' 去 AI 味 ', modes: ['short', 'long'] },
        skill,
      ),
    ).toBe(false);
    expect(isSkillEditorDirty({ ...skill, content: `${skill.content}\n补充` }, skill)).toBe(true);
    expect(isSkillEditorDirty({ ...skill, enabled: false }, skill)).toBe(true);
    expect(isSkillEditorDirty({ ...skill, modes: ['long'] }, skill)).toBe(true);
    expect(isSkillEditorDirty({ ...skill, resources: [] }, skill)).toBe(true);
    expect(isSkillEditorDirty({ ...skill, description: '新的说明' }, skill)).toBe(true);
  });

  it('asks only when dirty and respects the author decision', () => {
    const calls: string[] = [];
    const confirm = (message: string): boolean => {
      calls.push(message);
      return false;
    };
    expect(confirmDiscardDraft('设置', false, confirm)).toBe(true);
    expect(calls).toEqual([]);
    expect(confirmDiscardDraft('设置', true, confirm)).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('「设置」');
    expect(calls[0]).toContain('未保存');
    expect(confirmDiscardDraft('文档', true, () => true)).toBe(true);
    expect(confirmDiscardDraft('Skill 编辑', true)).toBe(true);
  });
});

describe('modal focus index helper', () => {
  it('wraps Tab and Shift+Tab in both directions', () => {
    expect(nextFocusIndex(0, 3, false)).toBe(1);
    expect(nextFocusIndex(2, 3, false)).toBe(0);
    expect(nextFocusIndex(0, 3, true)).toBe(2);
    expect(nextFocusIndex(2, 3, true)).toBe(1);
    expect(nextFocusIndex(-1, 3, false)).toBe(0);
    expect(nextFocusIndex(-1, 3, true)).toBe(2);
    expect(nextFocusIndex(0, 0, false)).toBe(-1);
    expect(nextFocusIndex(0, 1, false)).toBe(0);
    expect(nextFocusIndex(0, 1, true)).toBe(0);
  });
});
