import 'fake-indexeddb/auto';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32 } from '../src/core/export.js';
import { createKnowledgeTools } from '../src/core/knowledge-tools.js';
import {
  createReservedSkillNames,
  createSkillResource,
  normalizeStoredSkill,
  parseSkillFrontmatterContent,
  parseSkillImport,
  renderSkillContent,
  SKILL_RESOURCE_MAX_BYTES,
} from '../src/core/skills.js';
import { parseSkillBundle, parseSkillZipArchive, type SkillBundleFile } from '../src/core/skill-bundle.js';
import { SessionMode } from '../src/core/session-mode.js';
import type { Skill } from '../src/core/types.js';
import { inflateRawWithCap } from '../src/platform/zip.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

const encoder = new TextEncoder();

function skill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 'skill-rain',
    name: 'rain-noir',
    title: '雨夜冷峻',
    description: '雨夜悬疑写作指引。',
    content: '# 雨夜冷峻\n\n短句、留白与信息差。',
    resources: [],
    enabled: true,
    builtin: false,
    modes: [SessionMode.Short, SessionMode.Long],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('standard SKILL.md frontmatter parsing', () => {
  it('parses standard kebab name, quoted title, folded description, literal values and flow-array modes', () => {
    const reserved = createReservedSkillNames([], false);
    const parsed = parseSkillFrontmatterContent(
      [
        '---',
        'name: "Rain-Noir"',
        "title: '雨夜冷峻'",
        'description: >-',
        '  雨夜悬疑写作指引，',
        '  强调留白与信息差。',
        'modes: [short, long]',
        'enabled: true',
        '---',
        '# 雨夜冷峻',
        '',
        '## 步骤',
        '1. 先写环境异常。',
      ].join('\n'),
      reserved,
      { filename: 'SKILL.md', fallbackName: 'folder-name' },
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.legacyInput).toBe(false);
    expect(parsed.skills[0]).toEqual({
      name: 'rain-noir',
      title: '雨夜冷峻',
      description: '雨夜悬疑写作指引， 强调留白与信息差。',
      content: '# 雨夜冷峻\n\n## 步骤\n1. 先写环境异常。',
      enabled: true,
      modes: [SessionMode.Short, SessionMode.Long],
      resources: [],
    });
    expect(parsed.warnings.join('；')).toContain('name「Rain-Noir」已规范为唯一命令 /rain-noir');
    // 同一批/保留名内自动唯一化。
    const second = parseSkillFrontmatterContent(
      '---\nname: rain-noir\ndescription: second\n---\n# 第二份\n正文。',
      reserved,
      { filename: 'SKILL.md' },
    );
    expect(second.ok && second.skills[0]!.name).toBe('rain-noir-2');
    const literal = parseSkillFrontmatterContent(
      '---\nname: literal-guide\ndescription: |\n  第一行\n  第二行\n---\n# 指引\n正文。',
      reserved,
    );
    expect(literal.ok && literal.skills[0]!.description).toBe('第一行 第二行');
  });

  it('falls back leniently when name/description are omitted, but rejects empty bodies and non-frontmatter SKILL.md', () => {
    const reserved = createReservedSkillNames([], false);
    const fallback = parseSkillFrontmatterContent(
      '---\ntitle: 示例\n---\n# 正文标题\n这是第一段说明。\n后续正文。',
      reserved,
      { filename: 'SKILL.md', fallbackName: 'My Folder' },
    );
    expect(fallback.ok).toBe(true);
    if (!fallback.ok) return;
    expect(fallback.skills[0]).toMatchObject({
      name: 'my-folder',
      title: '示例',
      description: '这是第一段说明。',
      modes: [...Object.values(SessionMode)],
    });
    expect(fallback.warnings.join('；')).toContain('未填写 name');
    expect(fallback.warnings.join('；')).toContain('未填写 description');
    expect(fallback.skills[0]!.name).not.toBe('skill');

    const emptyBody = parseSkillFrontmatterContent('---\nname: empty-one\ndescription: x\n---\n   ', reserved);
    expect(emptyBody.ok).toBe(false);
    const missingFrontmatter = parseSkillImport('# 没有 frontmatter 的 SKILL.md\n正文', { filename: 'SKILL.md' });
    expect(missingFrontmatter.ok).toBe(false);
    if (!missingFrontmatter.ok) expect(missingFrontmatter.message).toContain('缺少 YAML frontmatter');
    const legacyJson = parseSkillImport(JSON.stringify({ skills: [{ name: 'legacy-json', title: '旧格式', content: '# 指引' }] }));
    expect(legacyJson.ok && legacyJson.legacyInput).toBe(true);
    const standardFile = parseSkillImport('---\nname: standard-one\ndescription: 标准\n---\n# 标准\n正文。', {
      filename: 'standard-one.md',
      reserveBuiltins: false,
    });
    expect(standardFile.ok && standardFile.legacyInput).toBe(false);
  });
});

function bundleFile(path: string, content: string | Uint8Array, mime?: string): SkillBundleFile {
  return {
    path,
    bytes: typeof content === 'string' ? encoder.encode(content) : content,
    ...(mime === undefined ? {} : { mime }),
  };
}

describe('standard Skill folder/zip bundles and text resources', () => {
  it('finds every SKILL.md, assigns resources to the nearest root, and warns on skipped files', () => {
    const bigText = '长'.repeat(SKILL_RESOURCE_MAX_BYTES + 1);
    const parsed = parseSkillBundle([
      bundleFile(
        'my-skill/SKILL.md',
        '---\nname: rain-noir\ndescription: 雨夜悬疑\nmodes: [short, long]\n---\n# 雨夜\n正文指引。',
      ),
      bundleFile('my-skill/references/world.md', '# 设定\n钟停在两点。'),
      bundleFile('my-skill/scripts/check.py', 'print("never executed")\n'),
      bundleFile('my-skill/assets/cover.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47])),
      bundleFile('my-skill/.DS_Store', new Uint8Array([1, 2, 3])),
      bundleFile('my-skill/references/big.md', bigText),
      bundleFile('my-skill/../escape.md', 'evil'),
      bundleFile(
        'second-skill/SKILL.md',
        '---\nname: rain-noir\ndescription: 同名副本\n---\n# 副本\n第二份正文。',
      ),
      bundleFile('second-skill/references/a.md', '第二份资源。'),
      bundleFile('README.md', '顶层说明不应归入某个 Skill'),
      bundleFile('/absolute/SKILL.md', '---\nname: abs-skill\ndescription: 绝对路径\n---\n# 绝对路径\n不应导入。'),
      bundleFile('C:/drive/SKILL.md', '---\nname: drive-skill\ndescription: 盘符路径\n---\n# 盘符路径\n不应导入。'),
    ]);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.legacyInput).toBe(false);
    expect(parsed.skills.map((draft) => draft.name)).toEqual(['rain-noir', 'rain-noir-2']);
    expect(parsed.skills[0]!.resources.map((resource) => resource.path)).toEqual([
      'references/world.md',
      'scripts/check.py',
    ]);
    expect(parsed.skills[0]!.resources[0]).toMatchObject({
      path: 'references/world.md',
      content: '# 设定\n钟停在两点。',
      chars: 11,
    });
    expect(parsed.skills[0]!.resources[1]!.content).toContain('never executed');
    expect(parsed.skills[1]!.resources.map((resource) => resource.path)).toEqual(['references/a.md']);
    const warnings = parsed.warnings.join('\n');
    expect(warnings).toContain('已跳过非文本资源：assets/cover.png');
    expect(warnings).toContain('超过单文件 256 KB 上限');
    expect(warnings).toContain('已忽略非法路径');
    expect(warnings).toContain('未归属到任何 Skill');
    expect(warnings).toContain('已忽略非法路径：/absolute/SKILL.md');
    expect(warnings).toContain('已忽略非法路径：C:/drive/SKILL.md');
    expect(warnings).not.toContain('.DS_Store');
  });

  it('rejects bundles without SKILL.md and documents with illegal explicit names', () => {
    const noSkill = parseSkillBundle([bundleFile('README.md', 'no skill here')]);
    expect(noSkill.ok).toBe(false);
    if (!noSkill.ok) expect(noSkill.message).toContain('未找到 SKILL.md');
    const reserved = createReservedSkillNames([], false);
    const reservedCommand = parseSkillFrontmatterContent(
      '---\nname: goal\ndescription: 冲突命令\n---\n# 目标\n正文。',
      reserved,
    );
    expect(reservedCommand.ok && reservedCommand.skills[0]!.name).toBe('goal-2');
    const invalidName = parseSkillFrontmatterContent(
      '---\nname: "Bad Name!"\ndescription: 非法名\n---\n# 标题\n正文。',
      reserved,
    );
    expect(invalidName.ok && invalidName.skills[0]!.name).toBe('bad-name');
  });

  it('parses stored and deflate ZIP entries and skips binaries', async () => {
    const zip = buildZip([
      {
        name: 'bundle/SKILL.md',
        text: '---\nname: zip-skill\ndescription: ZIP 导入\nmodes: [long]\n---\n# ZIP 技能\n按步骤执行。',
        deflate: true,
      },
      { name: 'bundle/references/guide.md', text: '压缩资源内容：灯灭了。', deflate: true },
      { name: 'bundle/assets/logo.png', text: 'not really png', deflate: false },
      { name: '__MACOSX/bundle/._SKILL.md', text: 'junk', deflate: false },
    ]);
    const parsed = await parseSkillZipArchive(zip, { inflateRaw: inflateRawWithCap });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.skills).toHaveLength(1);
    expect(parsed.skills[0]).toMatchObject({
      name: 'zip-skill',
      title: 'ZIP 技能',
      modes: [SessionMode.Long],
    });
    expect(parsed.skills[0]!.resources).toHaveLength(1);
    expect(parsed.skills[0]!.resources[0]).toMatchObject({
      path: 'references/guide.md',
      content: '压缩资源内容：灯灭了。',
    });
    expect(parsed.warnings.join('；')).toContain('已跳过非文本资源：bundle/assets/logo.png');
    const broken = await parseSkillZipArchive(new Uint8Array([1, 2, 3, 4]), { inflateRaw: inflateRawWithCap });
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.message).toContain('ZIP');
  });
});

describe('skill resources model, rendering and read_skill_file tool', () => {
  it('normalizes resources on stored legacy records and persists them in memory and IndexedDB', async () => {
    const legacy = { ...skill() } as Partial<Skill>;
    delete legacy.resources;
    const normalized = normalizeStoredSkill(legacy as Skill);
    expect(normalized.resources).toEqual([]);

    const memory = createMemoryRepository();
    const dbName = `novel-harness-skill-resources-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await openHarnessDatabase(dbName);
    try {
      for (const repo of [memory, createIdbRepository(db)]) {
        const withoutResources = { ...skill({ id: 'legacy-skill', name: 'legacy-skill' }) } as Partial<Skill>;
        delete withoutResources.resources;
        await repo.putSkill(withoutResources as Skill);
        expect((await repo.listSkills()).find((item) => item.id === 'legacy-skill')?.resources).toEqual([]);

        await repo.putSkill(
          skill({
            id: 'resource-skill',
            name: 'resource-skill',
            resources: [createSkillResource('references/guide.md', '钟停在两点。')],
          }),
        );
        const stored = (await repo.listSkills()).find((item) => item.id === 'resource-skill');
        expect(stored?.resources).toHaveLength(1);
        expect(stored?.resources[0]).toMatchObject({ path: 'references/guide.md', content: '钟停在两点。' });
      }
    } finally {
      db.close();
      await deleteHarnessDatabase(dbName);
    }
  });

  it('lists resources inside <skill_content> without leaking content and lets the model read them on demand', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    const guide = '线索：厨房水龙头是关着的，池底却有一层温水。';
    const script = 'print("仅作文本参考，不会被执行")';
    await repo.putSkill(
      skill({
        resources: [
          createSkillResource('references/guide.md', guide),
          createSkillResource('scripts/check.py', script),
        ],
      }),
    );
    await repo.putSkill(skill({ id: 'skill-off', name: 'off-skill', title: '停用技能', enabled: false }));
    await repo.putSkill(
      skill({ id: 'skill-short', name: 'short-only', title: '只适用短篇', modes: [SessionMode.Short] }),
    );
    await repo.putSkill(skill({ id: 'skill-plain', name: 'plain-skill', title: '普通技能', modes: [SessionMode.Long] }));
    const tools = createKnowledgeTools({
      repo,
      sessionId: session.id,
      binding: { workspaceId: null },
      mode: SessionMode.Long,
    }) as unknown as Record<string, { execute: (input: Record<string, unknown>) => Promise<string> }>;

    const loaded = await tools.load_skill!.execute({ name: 'rain-noir' });
    expect(loaded).toContain('<skill_content name="rain-noir"');
    expect(loaded).toContain('references/guide.md（');
    expect(loaded).toContain('scripts/check.py');
    expect(loaded).toContain('read_skill_file');
    expect(loaded).not.toContain(guide);
    expect(renderSkillContent(skill())).not.toContain('随附资源');

    const file = await tools.read_skill_file!.execute({ name: 'rain-noir', path: 'references/guide.md' });
    expect(file).toContain('<skill_file name="rain-noir" path="references/guide.md">');
    expect(file).toContain(guide);
    expect(file).toContain('不会被执行');
    const scriptResult = await tools.read_skill_file!.execute({ name: 'rain-noir', path: 'scripts/check.py' });
    expect(scriptResult).toContain(script);
    expect(scriptResult).toContain('脚本不会被执行');

    const missing = await tools.read_skill_file!.execute({ name: 'rain-noir', path: 'references/missing.md' });
    expect(missing).toContain('无法执行：');
    expect(missing).toContain('references/guide.md');
    const traversal = await tools.read_skill_file!.execute({ name: 'rain-noir', path: '../secrets.txt' });
    expect(traversal).toContain('资源路径无效');
    const disabled = await tools.read_skill_file!.execute({ name: 'off-skill', path: 'references/guide.md' });
    expect(disabled).toContain('已在设置中停用');
    const wrongMode = await tools.read_skill_file!.execute({ name: 'short-only', path: 'references/guide.md' });
    expect(wrongMode).toContain('不适用于当前模式');
    const noResources = await tools.read_skill_file!.execute({ name: 'plain-skill', path: 'references/guide.md' });
    expect(noResources).toContain('没有随附文本资源');
  });

  it('works in a real agent turn: load_skill exposes the resource list and read_skill_file returns its text', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    await repo.putSkill(
      skill({
        resources: [createSkillResource('references/guide.md', '钟停在两点四十四分。')],
      }),
    );
    const responses = [
      toolCallResponse('load_skill', { name: 'rain-noir' }),
      toolCallResponse('read_skill_file', { name: 'rain-noir', path: 'references/guide.md' }),
      textResponse('已核对资源。'),
    ];
    const bodies: Array<Record<string, unknown>> = [];
    let index = 0;
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      const response = responses[index];
      index += 1;
      if (response === undefined) throw new Error(`unexpected request #${index}`);
      return response;
    }) as typeof fetch;
    const result = await runAgentTurnForTest(repo, session, fetchImpl);
    expect(result.error).toBeNull();
    expect(bodies).toHaveLength(3);
    expect(JSON.stringify(bodies[1])).toContain('references/guide.md');
    expect(JSON.stringify(bodies[1])).not.toContain('钟停在两点四十四分。');
    expect(JSON.stringify(bodies[2])).toContain('钟停在两点四十四分。');
  });
});

function sse(events: unknown[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function chunk(delta: Record<string, unknown>, finish: string | null = null): Record<string, unknown> {
  return {
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function textResponse(text: string): Response {
  return sse([chunk({ role: 'assistant', content: text }), chunk({}, 'stop')]);
}

function toolCallResponse(name: string, args: Record<string, unknown>): Response {
  const serialized = JSON.stringify(args);
  return sse([
    chunk({
      role: 'assistant',
      content: null,
      tool_calls: [{ index: 0, id: `call_${name}`, type: 'function', function: { name, arguments: serialized } }],
    }),
    chunk({}, 'tool_calls'),
  ]);
}

async function runAgentTurnForTest(
  repo: ReturnType<typeof createMemoryRepository>,
  session: Awaited<ReturnType<ReturnType<typeof createMemoryRepository>['createSession']>>,
  fetchImpl: typeof fetch,
) {
  const { runAgentTurn } = await import('../src/core/agent.js');
  return runAgentTurn({
    repo,
    session,
    userText: '请按雨夜悬疑指引核对细节。',
    settings: { baseUrl: 'https://example.test/v1', apiKey: 'test', model: 'mock-model', headersJson: '' },
    fetchImpl,
    preferences: { autoCompact: false },
  });
}

function buildZip(entries: Array<{ name: string; text: string; deflate?: boolean }>): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const raw = encoder.encode(entry.text);
    const data = entry.deflate === true ? new Uint8Array(deflateRawSync(raw)) : raw;
    const method = entry.deflate === true ? 8 : 0;
    const crc = crc32(raw);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    locals.push(local);
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const all = [...locals, ...centrals, eocd];
  const result = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let cursor = 0;
  for (const part of all) {
    result.set(part, cursor);
    cursor += part.length;
  }
  return result;
}
