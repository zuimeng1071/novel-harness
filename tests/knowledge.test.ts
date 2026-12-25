import { describe, expect, it } from 'vitest';
import {
  ENTITY_ALIAS_MAX_COUNT,
  ENTITY_ALIAS_MAX_CHARS,
  ENTITY_DETAILS_MAX_CHARS,
  ENTITY_KINDS,
  ENTITY_NAME_MAX_CHARS,
  ENTITY_SUMMARY_MAX_CHARS,
  findEntityConflict,
  formatEntityDetail,
  renderEntityDigest,
  renderEntityIndex,
  validateEntityFields,
} from '../src/core/entities.js';
import {
  FORESHADOW_CONTENT_MAX_CHARS,
  FORESHADOW_RESOLUTION_MAX_CHARS,
  formatForeshadowLine,
  isForeshadowStale,
  latestChapterFromDocuments,
  renderForeshadowDigest,
  renderOpenForeshadows,
  validateForeshadowContent,
  validateForeshadowResolution,
} from '../src/core/foreshadows.js';
import { createKnowledgeTools, knowledgeAccessForMode } from '../src/core/knowledge-tools.js';
import {
  BUILTIN_SKILLS,
  parseSkillImport,
  renderSkillCatalog,
  renderSkillContent,
  seedBuiltinSkills,
  SKILL_CONTENT_MAX_CHARS,
  SKILL_DESCRIPTION_MAX_CHARS,
  slugifySkillName,
  validateSkillInput,
} from '../src/core/skills.js';
import {
  buildSkillInvocationPrompt,
  filterSlashItems,
  parseSkillInvocation,
  resolveSkillInvocation,
} from '../src/core/slash-commands.js';
import { SessionMode, SESSION_MODES } from '../src/core/session-mode.js';
import { buildSystemPrompt, buildTurnContext } from '../src/core/prompts.js';
import { createMemoryRepository } from '../src/store/memory.js';
import type { Foreshadow, Skill, Work, WorkEntity } from '../src/core/types.js';

const now = 1_700_000_000_000;

function entity(overrides: Partial<WorkEntity> = {}): WorkEntity {
  return {
    id: 'entity-1',
    workId: 'work-1',
    kind: 'character',
    name: '林青',
    aliases: ['阿青'],
    summary: '杂役房少年，被赵虎克扣口粮。',
    details: '硬约束：左眉有旧疤；不会主动求人。\n当前状态：在杂役房挑水。',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function hook(overrides: Partial<Foreshadow> = {}): Foreshadow {
  return {
    id: 'foreshadow-1',
    workId: 'work-1',
    content: '赵虎账册里被涂改的一页。',
    plantedChapter: 1,
    status: 'open',
    resolvedChapter: null,
    resolution: '',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function styleSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 'builtin-gulong',
    name: 'gulong',
    title: '古龙风',
    description: '冷冽短句、留白与机锋对话。',
    content: '# 文风 Skill：古龙风\n## 原创示例\n夜。长街。',
    resources: [],
    enabled: true,
    builtin: true,
    modes: [SessionMode.Short, SessionMode.Long],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('knowledge tool access per mode', () => {
  it('gives each writing mode only the knowledge tools it needs', () => {
    expect(knowledgeAccessForMode('idea')).toEqual({
      entities: 'none',
      foreshadows: 'none',
      resolveForeshadows: false,
    });
    expect(knowledgeAccessForMode('framework')).toEqual({
      entities: 'write',
      foreshadows: 'write',
      resolveForeshadows: false,
    });
    expect(knowledgeAccessForMode('short')).toEqual({
      entities: 'read',
      foreshadows: 'write',
      resolveForeshadows: true,
    });
    expect(knowledgeAccessForMode('long')).toEqual({
      entities: 'write',
      foreshadows: 'write',
      resolveForeshadows: true,
    });
    expect(knowledgeAccessForMode(null)).toEqual({
      entities: 'write',
      foreshadows: 'write',
      resolveForeshadows: true,
    });
  });
});

describe('entity validation and rendering', () => {
  it('normalizes valid fields and rejects invalid kind/text/limits', () => {
    const valid = validateEntityFields({
      kind: 'character',
      name: '  林青 ',
      aliases: '阿青、青哥，林青',
      summary: '  杂役房   少年 ',
      details: '  第一条\r\n第二条  ',
    });
    expect(valid).toEqual({
      ok: true,
      value: {
        kind: 'character',
        name: '林青',
        aliases: ['阿青', '青哥'],
        summary: '杂役房 少年',
        details: '第一条\n第二条',
      },
    });
    expect(ENTITY_KINDS).toEqual(['character', 'location', 'faction', 'item', 'power', 'other']);
    expect(validateEntityFields({ kind: 'unknown' as never, name: 'x' }).ok).toBe(false);
    expect(validateEntityFields({ kind: 'other', name: '   ' }).ok).toBe(false);
    expect(validateEntityFields({ kind: 'other', name: '名'.repeat(ENTITY_NAME_MAX_CHARS + 1) }).ok).toBe(false);
    expect(validateEntityFields({ kind: 'other', name: 'x', summary: '摘'.repeat(ENTITY_SUMMARY_MAX_CHARS + 1) }).ok).toBe(false);
    expect(validateEntityFields({ kind: 'other', name: 'x', aliases: ['别'.repeat(ENTITY_ALIAS_MAX_CHARS + 1)] }).ok).toBe(false);
    const tooMany = Array.from({ length: ENTITY_ALIAS_MAX_COUNT + 1 }, (_, index) => `别${index}`);
    expect(validateEntityFields({ kind: 'other', name: 'x', aliases: tooMany }).ok).toBe(false);
    expect(validateEntityFields({ kind: 'other', name: 'x', details: '详'.repeat(ENTITY_DETAILS_MAX_CHARS + 1) }).ok).toBe(false);
  });

  it('detects name/alias conflicts while ignoring the entity being updated', () => {
    const existing = entity();
    expect(findEntityConflict([existing], { name: '林青', aliases: [] })).toEqual(existing);
    expect(findEntityConflict([existing], { name: '新名字', aliases: ['阿青'] })).toEqual(existing);
    expect(findEntityConflict([existing], { name: '阿青', aliases: [] })).toEqual(existing);
    expect(findEntityConflict([existing], { name: '新角色', aliases: ['小新'] })).toBeNull();
    expect(findEntityConflict([existing], { name: '林青', aliases: [] }, existing.id)).toBeNull();
  });

  it('renders index, detail and digest with bounds', () => {
    const items = [
      entity(),
      entity({ id: 'entity-2', kind: 'location', name: '井边', aliases: [], summary: '杂役房后院的水井。' }),
      entity({ id: 'entity-3', kind: 'item', name: '账册', aliases: [], summary: '赵虎手里的旧册子。' }),
    ];
    const index = renderEntityIndex(items, { maxItems: 2 });
    expect(index).toContain('<story_entities>');
    expect(index).toContain('[人物] 林青（id: entity-1；别名：阿青）');
    expect(index).toContain('还有 1 个设定未列出');
    expect(index).not.toContain('账册');
    expect(renderEntityIndex([])).toBe('');
    const detail = formatEntityDetail(items[0]!);
    expect(detail).toContain('【人物】林青（id: entity-1）');
    expect(detail).toContain('硬约束：左眉有旧疤');
    const digest = renderEntityDigest(items, 120);
    expect(digest).toContain('## 结构化设定卡（3 张）');
    expect(digest).toContain('详情：');
    expect(digest).toMatch(/还有 \d+ 张设定因篇幅未展开/);
    expect(renderEntityDigest([])).toBe('');
  });
});

describe('foreshadow validation and rendering', () => {
  it('validates content/resolution and clips long text', () => {
    expect(validateForeshadowContent('  账册  被涂改 ')).toEqual({ ok: true, value: '账册 被涂改' });
    expect(validateForeshadowContent('  ').ok).toBe(false);
    expect(validateForeshadowContent('伏'.repeat(FORESHADOW_CONTENT_MAX_CHARS + 1)).ok).toBe(false);
    expect(validateForeshadowResolution('雨夜对峙时当众念出账册，赵虎失势。')).toEqual({
      ok: true,
      value: '雨夜对峙时当众念出账册，赵虎失势。',
    });
    expect(validateForeshadowResolution('').ok).toBe(false);
    expect(validateForeshadowResolution('解'.repeat(FORESHADOW_RESOLUTION_MAX_CHARS + 1)).ok).toBe(false);
  });

  it('derives latest chapter and stale status', () => {
    const docs = [
      { workspaceId: 'w', path: 'chapters/001-水井.md', title: '1', content: '', createdAt: 1, updatedAt: 1 },
      { workspaceId: 'w', path: 'chapters/006-账册.md', title: '6', content: '', createdAt: 1, updatedAt: 1 },
      { workspaceId: 'w', path: 'outline.md', title: 'outline', content: '', createdAt: 1, updatedAt: 1 },
    ];
    expect(latestChapterFromDocuments(docs)).toBe(6);
    expect(latestChapterFromDocuments([])).toBe(0);
    expect(isForeshadowStale(hook({ plantedChapter: 1 }), 6)).toBe(true);
    expect(isForeshadowStale(hook({ plantedChapter: 1 }), 5)).toBe(false);
    expect(isForeshadowStale(hook({ plantedChapter: null }), 99)).toBe(false);
    expect(isForeshadowStale(hook({ status: 'resolved', plantedChapter: 1 }), 99)).toBe(false);
  });

  it('renders only open foreshadows into context and digests both states', () => {
    const open = hook();
    const stale = hook({ id: 'foreshadow-2', content: '林青捡到的半块玉牌。', plantedChapter: 2 });
    const resolved = hook({
      id: 'foreshadow-3',
      content: '老赵递来的半张船票。',
      status: 'resolved',
      resolvedChapter: 6,
      resolution: '船票引出走私线，老赵身份揭开。',
    });
    const block = renderOpenForeshadows([open, stale, resolved], 8);
    expect(block).toContain('<foreshadows>');
    expect(block).toContain('foreshadow-1');
    expect(block).toContain('久未回收');
    expect(block).not.toContain('老赵递来的半张船票');
    expect(block).toContain('resolve_foreshadow');
    expect(renderOpenForeshadows([resolved], 8)).toBe('');
    const line = formatForeshadowLine(resolved, 8);
    expect(line).toContain('[已回收]');
    expect(line).toContain('回收于第 6 章');
    expect(line).toContain('船票引出走私线');
    const digest = renderForeshadowDigest([open, stale, resolved], 8);
    expect(digest).toContain('待回收 2 条，已回收 1 条');
    expect(digest).toContain('最近已回收');
    expect(renderForeshadowDigest([], 0)).toBe('');
  });
});

describe('skills: generalized DSH-style skills (not only style)', () => {
  it('ships six style presets and six norm skills with per-preset modes', () => {
    expect(BUILTIN_SKILLS.map((skill) => skill.name)).toEqual([
      'apocalypse',
      'farming',
      'cultivation',
      'gulong',
      'suspense',
      'slice-of-life',
      'long-form',
      'short-form',
      'review',
      'de-ai-flavor',
      'outline',
      'revise',
    ]);
    expect(BUILTIN_SKILLS.map((skill) => skill.title)).toEqual([
      '末日废土',
      '种田经营',
      '修仙问道',
      '古龙风',
      '悬疑冷峻',
      '都市烟火',
      '长篇规范',
      '短篇规范',
      '审查',
      '去 AI 味',
      '大纲规范',
      '修稿',
    ]);
    const styleNames = new Set(['apocalypse', 'farming', 'cultivation', 'gulong', 'suspense', 'slice-of-life']);
    const normModes: Record<string, SessionMode[]> = {
      'long-form': [SessionMode.Long],
      'short-form': [SessionMode.Short],
      review: [SessionMode.Short, SessionMode.Long],
      'de-ai-flavor': [SessionMode.Short, SessionMode.Long],
      outline: [SessionMode.Framework, SessionMode.Long],
      revise: [SessionMode.Short, SessionMode.Long],
    };
    for (const skill of BUILTIN_SKILLS) {
      expect(skill.builtin).toBe(true);
      expect(skill.enabled).toBe(true);
      expect(skill.id).toBe(`builtin-${skill.name}`);
      expect(skill.description.length).toBeGreaterThan(10);
      expect(skill.description.length).toBeLessThanOrEqual(SKILL_DESCRIPTION_MAX_CHARS);
      expect(skill.name).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(skill.content.length).toBeGreaterThan(0);
      expect(skill.content.length).toBeLessThanOrEqual(SKILL_CONTENT_MAX_CHARS);
      if (styleNames.has(skill.name)) {
        expect(skill.modes).toEqual([SessionMode.Short, SessionMode.Long]);
        expect(skill.content).toContain(`# 文风 Skill：${skill.title}`);
        expect(skill.content).toContain('## 原创示例');
      } else {
        expect(skill.modes).toEqual(normModes[skill.name]);
        expect(Array.from(skill.content).length).toBeGreaterThanOrEqual(2000);
        expect(Array.from(skill.content).length).toBeLessThanOrEqual(5000);
      }
    }
    expect(BUILTIN_SKILLS.find((skill) => skill.name === 'gulong')?.content).toContain('短句');
    expect(BUILTIN_SKILLS.find((skill) => skill.name === 'farming')?.content).toContain('烟火气');
    expect(BUILTIN_SKILLS.find((skill) => skill.name === 'apocalypse')?.content).toContain('资源');
  });

  it('keeps norm skill bodies free of legacy tools, protocols and the old short-sentence slogan', () => {
    const normBodies = BUILTIN_SKILLS.filter((skill) => !['apocalypse', 'farming', 'cultivation', 'gulong', 'suspense', 'slice-of-life'].includes(skill.name));
    expect(normBodies).toHaveLength(6);
    const legacyToolNames = [
      'writeShortStoryChapter',
      'rewriteShortStoryChapter',
      'rewriteShortStorySegment',
      'saveShortStoryOutline',
      'saveChapterPlan',
      'finalizeShortStory',
      'reviewShortStory',
      'getShortStoryStatus',
      'foreshadowOps',
      '短句为主',
      '8 字以内',
      '多用短句',
      'JSON',
    ];
    for (const skill of normBodies) {
      for (const banned of legacyToolNames) expect(skill.content).not.toContain(banned);
      expect(skill.content).toContain('20–40 字');
      expect(skill.content).toContain('1–3 句');
    }
    const bodyOf = (name: string) => BUILTIN_SKILLS.find((skill) => skill.name === name)!.content;
    expect(bodyOf('long-form')).toContain('write_chapter');
    expect(bodyOf('long-form')).toContain('get_story_context');
    expect(bodyOf('long-form')).toContain('save_entity');
    expect(bodyOf('long-form')).toContain('record_entity_state');
    expect(bodyOf('long-form')).toContain('save_foreshadow');
    expect(bodyOf('long-form')).toContain('resolve_foreshadow');
    expect(bodyOf('short-form')).toContain('write_document');
    expect(bodyOf('short-form')).toContain('stories/<短篇标题>.md');
    expect(bodyOf('review')).toContain('add_review_annotations');
    for (const type of ['continuity', 'character', 'logic', 'pacing', 'style', 'typo', 'foreshadow', 'other']) {
      expect(bodyOf('review')).toContain(type);
    }
    for (const severity of ['high', 'medium', 'low']) expect(bodyOf('review')).toContain(severity);
    expect(bodyOf('review')).toContain('不改正文');
    expect(bodyOf('review')).toContain('20 条');
    expect(bodyOf('review')).toContain('30 条');
    expect(bodyOf('de-ai-flavor')).toContain('apply_deai_rewrite');
    expect(bodyOf('de-ai-flavor')).toContain('短句碎片化');
    expect(bodyOf('de-ai-flavor')).toContain('不换近义词');
    expect(bodyOf('de-ai-flavor')).toContain('97%–101%');
    expect(bodyOf('outline')).toContain('framework.md');
    expect(bodyOf('outline')).toContain('outlines/');
    expect(bodyOf('outline')).toContain('bible/');
    expect(bodyOf('outline')).toContain('save_chapter_outline');
    expect(bodyOf('outline')).toContain('write_document');
    expect(bodyOf('outline')).toContain('edit_document');
    expect(bodyOf('revise')).toContain('edit_document');
    expect(bodyOf('revise')).toContain('write_chapter');
    expect(bodyOf('revise')).toContain('write_document');
    expect(bodyOf('revise')).toContain('apply_deai_rewrite');
    expect(bodyOf('revise')).toContain('read_document');
  });

  it('slugifies names and seeds builtins while preserving enable toggles and custom skills', async () => {
    expect(slugifySkillName('Rainy Noir')).toBe('rainy-noir');
    expect(slugifySkillName('123 Night')).toBe('skill-123-night');
    expect(slugifySkillName('纯中文标题')).toBe('');
    const repo = createMemoryRepository();
    await seedBuiltinSkills(repo);
    await seedBuiltinSkills(repo);
    let skills = await repo.listSkills();
    expect(skills).toHaveLength(BUILTIN_SKILLS.length);
    expect(skills.map((skill) => skill.name)).toEqual(BUILTIN_SKILLS.map((skill) => skill.name));

    const apocalypse = skills.find((skill) => skill.name === 'apocalypse')!;
    await repo.putSkill({ ...apocalypse, enabled: false, content: '作者改过的内容' });
    await repo.putSkill({
      id: 'style-custom-1',
      name: 'my-noir',
      title: '自定义冷雨',
      description: '自定义',
      content: '# 自定义指引',
      resources: [],
      enabled: true,
      builtin: false,
      modes: [SessionMode.Short],
      createdAt: now + 10,
      updatedAt: now + 10,
    });
    await seedBuiltinSkills(repo);
    skills = await repo.listSkills();
    expect(skills).toHaveLength(BUILTIN_SKILLS.length + 1);
    const refreshed = skills.find((skill) => skill.name === 'apocalypse')!;
    expect(refreshed.enabled).toBe(false);
    expect(refreshed.content).toBe('作者改过的内容');
    expect(skills.some((skill) => skill.name === 'my-noir' && !skill.builtin)).toBe(true);
    expect(skills.find((skill) => skill.name === 'my-noir')?.modes).toEqual([SessionMode.Short]);
  });

  it('adds the six norm presets to existing installs without overwriting edited copies', async () => {
    const repo = createMemoryRepository();
    await seedBuiltinSkills(repo);
    const seeded = await repo.listSkills();
    const longForm = seeded.find((skill) => skill.id === 'builtin-long-form')!;
    await repo.putSkill({
      ...longForm,
      name: 'my-long-form',
      title: '作者改过的长篇规范',
      content: '作者改过的正文',
      modes: [SessionMode.Short],
      enabled: false,
    });
    for (const name of ['short-form', 'review', 'de-ai-flavor', 'outline', 'revise']) {
      await repo.deleteSkill(`builtin-${name}`);
    }
    await seedBuiltinSkills(repo);
    await seedBuiltinSkills(repo);
    const skills = await repo.listSkills();
    expect(skills).toHaveLength(BUILTIN_SKILLS.length);
    for (const name of ['short-form', 'review', 'de-ai-flavor', 'outline', 'revise']) {
      expect(skills.find((skill) => skill.id === `builtin-${name}`)).toBeDefined();
    }
    const edited = skills.find((skill) => skill.id === 'builtin-long-form')!;
    expect(edited).toMatchObject({
      name: 'my-long-form',
      title: '作者改过的长篇规范',
      content: '作者改过的正文',
      modes: [SessionMode.Short],
      enabled: false,
    });
  });

  it('reserves every builtin norm command for imports and editor-created skills', () => {
    const reservedNames = ['long-form', 'short-form', 'review', 'de-ai-flavor', 'outline', 'revise'];
    const imported = parseSkillImport(
      JSON.stringify({ skills: reservedNames.map((name) => ({ name, title: `${name} 副本`, content: '# 副本正文' })) }),
      { filename: 'skills.json' },
    );
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.skills.map((skill) => skill.name)).toEqual(reservedNames.map((name) => `${name}-2`));
    for (const name of reservedNames) {
      const rejected = validateSkillInput(
        { name, title: '自定义', description: '', content: '# 正文', enabled: true, modes: [SessionMode.Long] },
        { existing: [] },
      );
      expect(rejected).toMatchObject({ ok: false, field: 'name' });
      if (!rejected.ok) expect(rejected.message).toContain('保留命令');
    }
    const editingSelf = validateSkillInput(
      { name: 'long-form', title: '长篇规范改', description: '', content: '# 正文', enabled: true, modes: [SessionMode.Long] },
      { existing: [], editingId: 'builtin-long-form' },
    );
    expect(editingSelf.ok).toBe(true);
  });

  it('filters builtin norm skills by mode, loads their bodies and rejects wrong modes', async () => {
    const catalogTokens = (mode: SessionMode | null) =>
      filterSlashItems('/', BUILTIN_SKILLS, mode).map((item) => item.token);
    const longTokens = catalogTokens(SessionMode.Long);
    expect(longTokens).toEqual(
      expect.arrayContaining(['/long-form', '/review', '/de-ai-flavor', '/outline', '/revise']),
    );
    expect(longTokens).not.toContain('/short-form');
    const shortTokens = catalogTokens(SessionMode.Short);
    expect(shortTokens).toEqual(
      expect.arrayContaining(['/short-form', '/review', '/de-ai-flavor', '/revise']),
    );
    expect(shortTokens).not.toContain('/long-form');
    expect(shortTokens).not.toContain('/outline');
    const frameworkTokens = catalogTokens(SessionMode.Framework);
    expect(frameworkTokens).toContain('/outline');
    for (const token of ['/long-form', '/short-form', '/review', '/de-ai-flavor', '/revise']) {
      expect(frameworkTokens).not.toContain(token);
    }
    const ideaTokens = catalogTokens(SessionMode.Idea);
    for (const token of ['/long-form', '/short-form', '/review', '/de-ai-flavor', '/outline', '/revise']) {
      expect(ideaTokens).not.toContain(token);
    }
    const generalTokens = catalogTokens(null);
    for (const token of ['/long-form', '/short-form', '/review', '/de-ai-flavor', '/outline', '/revise']) {
      expect(generalTokens).toContain(token);
    }

    const longCatalog = renderSkillCatalog(BUILTIN_SKILLS, { mode: SessionMode.Long });
    expect(longCatalog).toContain('- long-form — 长篇规范：');
    expect(longCatalog).not.toContain('- short-form — 短篇规范：');
    expect(longCatalog).not.toContain('# 长篇规范');
    const frameworkCatalog = renderSkillCatalog(BUILTIN_SKILLS, { mode: SessionMode.Framework });
    expect(frameworkCatalog).toContain('- outline — 大纲规范：');
    expect(frameworkCatalog).not.toContain('- long-form — 长篇规范：');

    expect(parseSkillInvocation('/long-form 写第 12 章')).toEqual({ command: 'long-form', rest: '写第 12 章' });
    expect(parseSkillInvocation('/outline 搭第 2 卷卷纲')).toEqual({ command: 'outline', rest: '搭第 2 卷卷纲' });
    expect(resolveSkillInvocation(BUILTIN_SKILLS, 'long-form', SessionMode.Long).skill?.name).toBe('long-form');
    expect(resolveSkillInvocation(BUILTIN_SKILLS, 'long-form', SessionMode.Short)).toMatchObject({
      skill: null,
      wrongMode: true,
    });
    expect(resolveSkillInvocation(BUILTIN_SKILLS, 'outline', SessionMode.Short).wrongMode).toBe(true);
    const disabled = BUILTIN_SKILLS.map((skill) => (skill.name === 'revise' ? { ...skill, enabled: false } : skill));
    expect(resolveSkillInvocation(disabled, 'revise', SessionMode.Long).disabled).toBe(true);
    const longPrompt = buildSkillInvocationPrompt(
      BUILTIN_SKILLS.find((skill) => skill.name === 'long-form')!,
      '写第 12 章',
    );
    expect(longPrompt).toContain('通过 /long-form 显式加载了 Skill：长篇规范');
    expect(longPrompt).toContain('<skill_content name="long-form" title="长篇规范">');
    expect(longPrompt).toContain('# 长篇规范');
    expect(longPrompt).toContain('写第 12 章');
    const outlinePrompt = buildSkillInvocationPrompt(
      BUILTIN_SKILLS.find((skill) => skill.name === 'outline')!,
      '搭第 2 卷卷纲',
    );
    expect(outlinePrompt).toContain('<skill_content name="outline" title="大纲规范">');
    expect(outlinePrompt).toContain('搭第 2 卷卷纲');

    const repo = createMemoryRepository();
    await seedBuiltinSkills(repo);
    const session = await repo.createSession({ mode: 'long' });
    const longTools = createKnowledgeTools({
      repo,
      sessionId: session.id,
      binding: { workspaceId: null },
      mode: SessionMode.Long,
    }) as unknown as Record<string, { execute: (input: Record<string, unknown>) => Promise<string> }>;
    const loaded = await longTools.load_skill!.execute({ name: 'long-form' });
    expect(loaded).toContain('<skill_content name="long-form" title="长篇规范">');
    expect(loaded).toContain('# 长篇规范');
    expect(loaded).toContain('write_chapter');
    const wrongMode = await longTools.load_skill!.execute({ name: 'short-form' });
    expect(wrongMode).toContain('不适用于当前模式');
    const shortSession = await repo.createSession({ mode: 'short' });
    const shortTools = createKnowledgeTools({
      repo,
      sessionId: shortSession.id,
      binding: { workspaceId: null },
      mode: SessionMode.Short,
    }) as unknown as Record<string, { execute: (input: Record<string, unknown>) => Promise<string> }>;
    const shortLoaded = await shortTools.load_skill!.execute({ name: 'short-form' });
    expect(shortLoaded).toContain('<skill_content name="short-form" title="短篇规范">');
    expect(shortLoaded).toContain('stories/<短篇标题>.md');
  });

  it('imports new full Skill JSON, old sample JSON and Markdown/TXT samples as skills', () => {
    const full = parseSkillImport(
      JSON.stringify({
        schemaVersion: 2,
        skills: [
          { name: 'noir-rain', title: '雨夜冷峻', description: '适合雨夜悬疑', content: '# 指引\n短句与留白。' },
          { title: '纯中文自定义', description: '无显式 name', content: '# 指引\n自定义正文。' },
          { name: 'gulong', title: '古龙变体', description: '与预设重名应加后缀', content: '# 指引\n另一版古龙风。' },
          { name: 'bad-empty', title: '空内容', content: '   ' },
        ],
      }),
      { filename: 'skills.json' },
    );
    expect(full.ok).toBe(true);
    if (!full.ok) return;
    expect(full.skills).toHaveLength(3);
    expect(full.skipped).toBe(1);
    expect(full.skills[0]).toEqual({
      name: 'noir-rain',
      title: '雨夜冷峻',
      description: '适合雨夜悬疑',
      content: '# 指引\n短句与留白。',
      enabled: true,
      modes: [...SESSION_MODES],
      resources: [],
    });
    expect(full.skills[1]!.name).toMatch(/^skill-[a-z0-9]+$/);
    expect(full.skills[1]!.content).toBe('# 指引\n自定义正文。');
    expect(full.skills[2]!.name).toBe('gulong-2');
    const reserved = parseSkillImport(
      JSON.stringify([{ name: 'noir-rain', title: '另一个雨夜', content: '# 指引\n另一份。' }]),
      { reservedNames: ['noir-rain'] },
    );
    expect(reserved.ok).toBe(true);
    if (reserved.ok) expect(reserved.skills[0]!.name).toBe('noir-rain-2');

    const legacy = parseSkillImport(
      JSON.stringify({
        schemaVersion: 1,
        samples: [
          { name: '雨夜·冷峻', tag: '冷峻叙事', content: '雨打在窗棂上。', enabled: true },
          { name: '停用样段', tag: '停用', content: '不应启用。', enabled: false },
          { content: '   ' },
        ],
      }),
      { filename: 'style-backup.json' },
    );
    expect(legacy.ok).toBe(true);
    if (!legacy.ok) return;
    expect(legacy.skills).toHaveLength(2);
    expect(legacy.skipped).toBe(1);
    expect(legacy.skills[0]).toMatchObject({ title: '雨夜·冷峻', enabled: true });
    expect(legacy.skills[0]!.description).toContain('冷峻叙事');
    expect(legacy.skills[0]!.content).toContain('不要照抄其中的情节、人物、原句或意象组合');
    expect(legacy.skills[0]!.content).toContain('雨打在窗棂上。');
    expect(legacy.skills[1]!.enabled).toBe(false);
    expect(legacy.skills[0]!.modes).toEqual([SessionMode.Short, SessionMode.Long]);

    const markdown = parseSkillImport('# 雨夜\n雨打在窗棂上。\n\n---\n\n# 集市\n集市天不亮就醒了。', {
      filename: 'style-import.md',
    });
    expect(markdown.ok).toBe(true);
    if (markdown.ok) {
      expect(markdown.skills.map((skill) => skill.title)).toEqual(['雨夜', '集市']);
      expect(markdown.skills[0]!.content).toContain('雨打在窗棂上。');
      expect(markdown.skills[0]!.content).toContain('不要照抄');
      expect(markdown.skills[0]!.modes).toEqual([SessionMode.Short, SessionMode.Long]);
    }
    const plain = parseSkillImport('一段没有标题的样本。', { filename: '我的文风.txt' });
    expect(plain.ok).toBe(true);
    if (plain.ok) expect(plain.skills[0]!.title).toBe('我的文风');
    expect(parseSkillImport('{bad json').ok).toBe(false);
    expect(parseSkillImport('{"foo":1}').ok).toBe(false);
    expect(parseSkillImport('   ').ok).toBe(false);
    expect(parseSkillImport('只'.repeat(12_001), { filename: 'long.txt' }).ok).toBe(false);
    const many = Array.from({ length: 51 }, (_, index) => ({ title: `风格 ${index}`, content: `指引 ${index}` }));
    expect(parseSkillImport(JSON.stringify({ skills: many })).ok).toBe(false);

    const frontmatter = parseSkillImport(
      '---\nname: de-ai\ntitle: 去 AI 味\ndescription: 删掉模型套话与机械排比\nmodes: [short, long]\nenabled: true\n---\n# 去 AI 味\n\n## 步骤\n1. 删除空泛升华。\n',
      { filename: 'de-ai.SKILL.md' },
    );
    expect(frontmatter.ok).toBe(true);
    if (frontmatter.ok) {
      expect(frontmatter.skills[0]).toMatchObject({
        name: 'de-ai',
        title: '去 AI 味',
        description: '删掉模型套话与机械排比',
        enabled: true,
        modes: [SessionMode.Short, SessionMode.Long],
      });
      expect(frontmatter.skills[0]!.content).toContain('## 步骤');
    }
    const frontmatterDefaultModes = parseSkillImport(
      '---\nname: outline-check\n---\n# 大纲检查\n逐条核对卷纲与章纲。',
      { filename: 'outline-check.md' },
    );
    expect(frontmatterDefaultModes.ok).toBe(true);
    if (frontmatterDefaultModes.ok) {
      expect(frontmatterDefaultModes.skills[0]!.modes).toEqual([...SESSION_MODES]);
      expect(frontmatterDefaultModes.skills[0]!.description).toContain('逐条核对卷纲');
    }
    const reservedCommand = parseSkillImport(
      JSON.stringify({ skills: [{ name: 'goal', title: '目标助手', content: '# 目标助手' }] }),
    );
    expect(reservedCommand.ok).toBe(true);
    if (reservedCommand.ok) expect(reservedCommand.skills[0]!.name).toBe('goal-2');
  });

  it('validates editor-submitted skills: command uniqueness/reserved names, modes and markdown body', () => {
    const existing = [styleSkill({ id: 'builtin-gulong', name: 'gulong' })];
    const valid = validateSkillInput(
      {
        name: 'De-AI',
        title: ' 去 AI 味 ',
        description: '删除套话',
        content: '  # 去 AI 味\n\n- 删除机械排比  ',
        enabled: true,
        modes: [SessionMode.Long, SessionMode.Short, 'bogus'],
      },
      { existing },
    );
    expect(valid).toEqual({
      ok: true,
      value: {
        name: 'de-ai',
        title: '去 AI 味',
        description: '删除套话',
        content: '# 去 AI 味\n\n- 删除机械排比',
        enabled: true,
        modes: [SessionMode.Short, SessionMode.Long],
        resources: [],
      },
    });
    const reserved = validateSkillInput(
      { name: 'goal', title: '目标', description: '', content: '# x', enabled: true, modes: [SessionMode.Long] },
      { existing },
    );
    expect(reserved).toMatchObject({ ok: false, field: 'name' });
    if (!reserved.ok) expect(reserved.message).toContain('系统命令');
    const duplicate = validateSkillInput(
      { name: 'GULONG', title: '古龙', description: '', content: '# x', enabled: true, modes: [SessionMode.Long] },
      { existing },
    );
    expect(duplicate).toMatchObject({ ok: false, field: 'name' });
    const editingSelf = validateSkillInput(
      { name: 'gulong', title: '古龙风改', description: '', content: '# x', enabled: true, modes: [SessionMode.Long] },
      { existing, editingId: 'builtin-gulong' },
    );
    expect(editingSelf.ok).toBe(true);
    const invalidName = validateSkillInput(
      { name: 'Bad Name', title: '标题', description: '', content: '# x', enabled: true, modes: [SessionMode.Long] },
      { existing },
    );
    expect(invalidName).toMatchObject({ ok: false, field: 'name' });
    const noModes = validateSkillInput(
      { name: 'foo', title: '标题', description: '', content: '# x', enabled: true, modes: [] },
      { existing },
    );
    expect(noModes).toMatchObject({ ok: false, field: 'modes' });
    const emptyContent = validateSkillInput(
      { name: 'foo', title: '标题', description: '', content: '   ', enabled: true, modes: [SessionMode.Long] },
      { existing },
    );
    expect(emptyContent).toMatchObject({ ok: false, field: 'content' });
    const emptyTitle = validateSkillInput(
      { name: 'foo', title: '  ', description: '', content: '# x', enabled: true, modes: [SessionMode.Long] },
      { existing },
    );
    expect(emptyTitle).toMatchObject({ ok: false, field: 'title' });
    const longDescription = validateSkillInput(
      { name: 'foo', title: '标题', description: '说'.repeat(181), content: '# x', enabled: true, modes: [SessionMode.Long] },
      { existing },
    );
    expect(longDescription).toMatchObject({ ok: false, field: 'description' });
  });

  it('renders a catalog without skill bodies and wraps loaded content as <skill_content>', () => {
    const enabled = styleSkill({ id: 'builtin-apocalypse', name: 'apocalypse', title: '末日废土', description: '冷硬废土生存。' });
    const custom = styleSkill({ id: 'style-1', name: 'rain-noir', title: '雨夜冷峻', description: '雨夜悬疑。', builtin: false });
    const disabled = styleSkill({ id: 'style-2', name: 'disabled-style', title: '停用风格', enabled: false, builtin: false });
    const ideaOnly = styleSkill({ id: 'skill-3', name: 'idea-boost', title: '脑洞扩写', description: '只适用于脑洞。', builtin: false, modes: [SessionMode.Idea] });
    const catalog = renderSkillCatalog([enabled, custom, disabled, ideaOnly], { mode: SessionMode.Long });
    expect(catalog).toContain('<available_skills>');
    expect(catalog).toContain('- apocalypse — 末日废土：冷硬废土生存。');
    expect(catalog).toContain('- rain-noir — 雨夜冷峻：雨夜悬疑。');
    expect(catalog).not.toContain('disabled-style');
    expect(catalog).not.toContain('idea-boost');
    expect(catalog).toContain('load_skill');
    expect(catalog).toContain('不要只凭下面的描述猜测内容');
    expect(catalog).not.toContain('原创示例');
    expect(renderSkillCatalog([disabled], { mode: SessionMode.Long })).toBe('');
    const ideaCatalog = renderSkillCatalog([enabled, ideaOnly], { mode: SessionMode.Idea });
    expect(ideaCatalog).toContain('- idea-boost — 脑洞扩写：只适用于脑洞。');
    expect(ideaCatalog).not.toContain('apocalypse');
    const generalCatalog = renderSkillCatalog([enabled, ideaOnly], { mode: null });
    expect(generalCatalog).toContain('- apocalypse');
    expect(generalCatalog).toContain('- idea-boost');
    const loaded = renderSkillContent(custom);
    expect(loaded).toContain('<skill_content name="rain-noir" title="雨夜冷峻">');
    expect(loaded).toContain(custom.content);
    expect(loaded).toContain('以上是 Skill 指引');
    expect(loaded).toContain('不要照抄其中的原句或情节');
    expect(loaded).toContain('</skill_content>');
  });
});

describe('turn context injects knowledge indexes and skills catalog', () => {
 const work: Work = { id: 'work-1', title: '长夜行', description: '', tags: [], createdAt: now, updatedAt: now };
  it('adds entity index, open foreshadow index and mode-filtered skills catalog before current task', () => {
    const system = buildSystemPrompt('long');
    expect(system).toContain('故事设定、伏笔与 Skills');
    expect(system).toContain('save_entity');
    expect(system).toContain('resolve_foreshadow');
    expect(system).toContain('load_skill');
    const context = buildTurnContext({
      works: [work],
      work,
      documents: [],
      mode: 'long',
      entities: [entity()],
      foreshadows: [hook()],
      latestChapter: 6,
      skills: [styleSkill()],
    });
    expect(context).toContain('<story_entities>');
    expect(context).toContain('[人物] 林青');
    expect(context).toContain('<foreshadows>');
    expect(context).toContain('久未回收');
    expect(context).toContain('<available_skills>');
    expect(context).toContain('- gulong — 古龙风：冷冽短句、留白与机锋对话。');
    expect(context).toContain('load_skill');
    expect(context).not.toContain('原创示例');
    expect(context.indexOf('<story_entities>')).toBeLessThan(context.indexOf('<available_skills>'));
    expect(context.indexOf('<available_skills>')).toBeLessThan(context.indexOf('<current_task>'));
    expect(context).toContain('</current_task>');
    const ideaContext = buildTurnContext({ works: [work], work, documents: [], mode: SessionMode.Idea, skills: [styleSkill()] });
    expect(ideaContext).not.toContain('<available_skills>');
  });
});
