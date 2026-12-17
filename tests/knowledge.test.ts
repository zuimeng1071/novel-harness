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
import { knowledgeAccessForMode } from '../src/core/knowledge-tools.js';
import {
  BUILTIN_STYLE_SKILLS,
  parseStyleSkillImport,
  renderStyleSkillCatalog,
  renderStyleSkillContent,
  seedBuiltinStyleSkills,
  slugifyStyleSkillName,
} from '../src/core/style-skills.js';
import { buildSystemPrompt, buildTurnContext } from '../src/core/prompts.js';
import { createMemoryRepository } from '../src/store/memory.js';
import type { Foreshadow, StyleSkill, Work, WorkEntity } from '../src/core/types.js';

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

function styleSkill(overrides: Partial<StyleSkill> = {}): StyleSkill {
  return {
    id: 'builtin-gulong',
    name: 'gulong',
    title: '古龙风',
    description: '冷冽短句、留白与机锋对话。',
    content: '# 文风 Skill：古龙风\n## 原创示例\n夜。长街。',
    enabled: true,
    builtin: true,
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
      style: false,
    });
    expect(knowledgeAccessForMode('framework')).toEqual({
      entities: 'write',
      foreshadows: 'write',
      resolveForeshadows: false,
      style: false,
    });
    expect(knowledgeAccessForMode('short')).toEqual({
      entities: 'read',
      foreshadows: 'write',
      resolveForeshadows: true,
      style: true,
    });
    expect(knowledgeAccessForMode('long')).toEqual({
      entities: 'write',
      foreshadows: 'write',
      resolveForeshadows: true,
      style: true,
    });
    expect(knowledgeAccessForMode(null)).toEqual({
      entities: 'write',
      foreshadows: 'write',
      resolveForeshadows: true,
      style: true,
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

describe('style skills: one style one DSH-style skill', () => {
  it('ships built-in presets including 末日、种田、修仙、古龙 with unique kebab names', () => {
    expect(BUILTIN_STYLE_SKILLS.map((skill) => skill.name)).toEqual([
      'apocalypse',
      'farming',
      'cultivation',
      'gulong',
      'suspense',
      'slice-of-life',
    ]);
    expect(BUILTIN_STYLE_SKILLS.map((skill) => skill.title)).toEqual([
      '末日废土',
      '种田经营',
      '修仙问道',
      '古龙风',
      '悬疑冷峻',
      '都市烟火',
    ]);
    for (const skill of BUILTIN_STYLE_SKILLS) {
      expect(skill.builtin).toBe(true);
      expect(skill.enabled).toBe(true);
      expect(skill.id).toBe(`builtin-${skill.name}`);
      expect(skill.description.length).toBeGreaterThan(10);
      expect(skill.content).toContain(`# 文风 Skill：${skill.title}`);
      expect(skill.content).toContain('## 原创示例');
      expect(skill.name).toMatch(/^[a-z][a-z0-9-]*$/);
    }
    expect(BUILTIN_STYLE_SKILLS.find((skill) => skill.name === 'gulong')?.content).toContain('短句');
    expect(BUILTIN_STYLE_SKILLS.find((skill) => skill.name === 'farming')?.content).toContain('烟火气');
    expect(BUILTIN_STYLE_SKILLS.find((skill) => skill.name === 'apocalypse')?.content).toContain('资源');
  });

  it('slugifies names and seeds builtins while preserving enable toggles and custom skills', async () => {
    expect(slugifyStyleSkillName('Rainy Noir')).toBe('rainy-noir');
    expect(slugifyStyleSkillName('123 Night')).toBe('style-123-night');
    expect(slugifyStyleSkillName('纯中文标题')).toBe('');
    const repo = createMemoryRepository();
    await seedBuiltinStyleSkills(repo);
    await seedBuiltinStyleSkills(repo);
    let skills = await repo.listStyleSkills();
    expect(skills).toHaveLength(BUILTIN_STYLE_SKILLS.length);
    expect(skills.map((skill) => skill.name)).toEqual(BUILTIN_STYLE_SKILLS.map((skill) => skill.name));

    const apocalypse = skills.find((skill) => skill.name === 'apocalypse')!;
    await repo.putStyleSkill({ ...apocalypse, enabled: false, content: 'old content' });
    await repo.putStyleSkill({
      id: 'style-custom-1',
      name: 'my-noir',
      title: '自定义冷雨',
      description: '自定义',
      content: '# 自定义指引',
      enabled: true,
      builtin: false,
      createdAt: now + 10,
      updatedAt: now + 10,
    });
    await seedBuiltinStyleSkills(repo);
    skills = await repo.listStyleSkills();
    expect(skills).toHaveLength(BUILTIN_STYLE_SKILLS.length + 1);
    const refreshed = skills.find((skill) => skill.name === 'apocalypse')!;
    expect(refreshed.enabled).toBe(false);
    expect(refreshed.content).toBe(BUILTIN_STYLE_SKILLS[0]!.content);
    expect(skills.some((skill) => skill.name === 'my-noir' && !skill.builtin)).toBe(true);
  });

  it('imports new full Skill JSON, old sample JSON and Markdown/TXT samples as skills', () => {
    const full = parseStyleSkillImport(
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
    });
    expect(full.skills[1]!.name).toMatch(/^style-[a-z0-9]+$/);
    expect(full.skills[1]!.content).toBe('# 指引\n自定义正文。');
    expect(full.skills[2]!.name).toBe('gulong-2');
    const reserved = parseStyleSkillImport(
      JSON.stringify([{ name: 'noir-rain', title: '另一个雨夜', content: '# 指引\n另一份。' }]),
      { reservedNames: ['noir-rain'] },
    );
    expect(reserved.ok).toBe(true);
    if (reserved.ok) expect(reserved.skills[0]!.name).toBe('noir-rain-2');

    const legacy = parseStyleSkillImport(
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

    const markdown = parseStyleSkillImport('# 雨夜\n雨打在窗棂上。\n\n---\n\n# 集市\n集市天不亮就醒了。', {
      filename: 'style-import.md',
    });
    expect(markdown.ok).toBe(true);
    if (markdown.ok) {
      expect(markdown.skills.map((skill) => skill.title)).toEqual(['雨夜', '集市']);
      expect(markdown.skills[0]!.content).toContain('雨打在窗棂上。');
      expect(markdown.skills[0]!.content).toContain('不要照抄');
    }
    const plain = parseStyleSkillImport('一段没有标题的样本。', { filename: '我的文风.txt' });
    expect(plain.ok).toBe(true);
    if (plain.ok) expect(plain.skills[0]!.title).toBe('我的文风');
    expect(parseStyleSkillImport('{bad json').ok).toBe(false);
    expect(parseStyleSkillImport('{"foo":1}').ok).toBe(false);
    expect(parseStyleSkillImport('   ').ok).toBe(false);
    expect(parseStyleSkillImport('只'.repeat(12_001), { filename: 'long.txt' }).ok).toBe(false);
    const many = Array.from({ length: 51 }, (_, index) => ({ title: `风格 ${index}`, content: `指引 ${index}` }));
    expect(parseStyleSkillImport(JSON.stringify({ skills: many })).ok).toBe(false);
  });

  it('renders a catalog without skill bodies and wraps loaded content as <skill_content>', () => {
    const enabled = styleSkill({ id: 'builtin-apocalypse', name: 'apocalypse', title: '末日废土', description: '冷硬废土生存。' });
    const custom = styleSkill({ id: 'style-1', name: 'rain-noir', title: '雨夜冷峻', description: '雨夜悬疑。', builtin: false });
    const disabled = styleSkill({ id: 'style-2', name: 'disabled-style', title: '停用风格', enabled: false, builtin: false });
    const catalog = renderStyleSkillCatalog([enabled, custom, disabled]);
    expect(catalog).toContain('<available_style_skills>');
    expect(catalog).toContain('- apocalypse — 末日废土：冷硬废土生存。');
    expect(catalog).toContain('- rain-noir — 雨夜冷峻：雨夜悬疑。');
    expect(catalog).not.toContain('disabled-style');
    expect(catalog).toContain('load_style_skill');
    expect(catalog).toContain('不要只凭下面的描述猜测内容');
    expect(catalog).not.toContain('原创示例');
    expect(renderStyleSkillCatalog([disabled])).toBe('');
    const loaded = renderStyleSkillContent(custom);
    expect(loaded).toContain('<skill_content name="rain-noir" title="雨夜冷峻">');
    expect(loaded).toContain(custom.content);
    expect(loaded).toContain('不要照抄其中的示例原句或情节');
    expect(loaded).toContain('</skill_content>');
  });
});

describe('turn context injects knowledge indexes and style catalog', () => {
  const work: Work = { id: 'work-1', title: '长夜行', createdAt: now, updatedAt: now };
  it('adds entity index, open foreshadow index and style catalog before current task', () => {
    const system = buildSystemPrompt('long');
    expect(system).toContain('故事设定、伏笔与文风 Skills');
    expect(system).toContain('save_entity');
    expect(system).toContain('resolve_foreshadow');
    expect(system).toContain('load_style_skill');
    const context = buildTurnContext({
      works: [work],
      work,
      documents: [],
      mode: 'long',
      entities: [entity()],
      foreshadows: [hook()],
      latestChapter: 6,
      styleSkills: [styleSkill()],
    });
    expect(context).toContain('<story_entities>');
    expect(context).toContain('[人物] 林青');
    expect(context).toContain('<foreshadows>');
    expect(context).toContain('久未回收');
    expect(context).toContain('<available_style_skills>');
    expect(context).toContain('- gulong — 古龙风：冷冽短句、留白与机锋对话。');
    expect(context).toContain('load_style_skill');
    expect(context).not.toContain('原创示例');
    expect(context.indexOf('<story_entities>')).toBeLessThan(context.indexOf('<available_style_skills>'));
    expect(context.indexOf('<available_style_skills>')).toBeLessThan(context.indexOf('<current_task>'));
    expect(context).toContain('</current_task>');
  });
});
