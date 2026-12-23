import { describe, expect, it } from 'vitest';
import type { StoredDocument, Skill } from '../src/core/types.js';
import { SessionMode, SESSION_MODES } from '../src/core/session-mode.js';
import { normalizeSkillModes, skillAppliesToSessionMode } from '../src/core/session-mode.js';
import { applyMarkdownEdit } from '../src/core/markdown-edit.js';
import {
  buildSkillInvocationPrompt,
  describeSkillInvocationRejection,
  filterSlashItems,
  isLegacySkillSyntax,
  parseSkillInvocation,
  resolveSkillInvocation,
} from '../src/core/slash-commands.js';
import {
  DOCX_NO_CHAPTERS_MESSAGE,
  EXPORT_FORMATS,
  buildDocxExport,
  buildExportFile,
  buildJsonExport,
  buildMdExport,
  buildTxtExport,
  crc32,
  docxChapters,
  exportableChapterCount,
  exportFileStem,
  formatDocxChapterHeading,
  resolveExportTitle,
} from '../src/core/export.js';

/** 读取 store 模式 ZIP 里的一个 XML 条目（测试用，足够解析自己导出的 DOCX）。 */
function readDocxEntry(bytes: Uint8Array, wanted: string): string | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(bytes.slice(offset + 30, offset + 30 + nameLength));
    const dataStart = offset + 30 + nameLength + extraLength;
    if (name === wanted) return new TextDecoder().decode(bytes.slice(dataStart, dataStart + size));
    offset = dataStart + size;
  }
  return null;
}

function skill(
  name: string,
  title: string,
  enabled = true,
  description = '测试 Skill 说明',
  modes: SessionMode[] = [SessionMode.Short, SessionMode.Long],
): Skill {
  return {
    id: `skill-${name}`,
    name,
    title,
    description,
    content: `# ${title}\n\n完整指引：按步骤执行。`,
    resources: [],
    enabled,
    builtin: false,
    modes,
    createdAt: 1,
    updatedAt: 1,
  };
}

const SKILLS: Skill[] = [
  skill('gulong', '古龙风', true, '短句断行与留白'),
  skill('apocalypse', '末日废土', true, '冷硬克制'),
  skill('farming', '种田经营', false, '已停用'),
  skill('idea-jam', '脑洞扩写', true, '只适用于脑洞', [SessionMode.Idea]),
];

const DOCUMENTS: StoredDocument[] = [
  { workspaceId: 'work-1', path: 'chapters/001-夜雨.md', title: '夜雨', content: '# 夜雨\n\n雨下了整夜。\n\n- 灯灭了', createdAt: 1, updatedAt: 1 },
  { workspaceId: 'work-1', path: 'outline.md', title: '大纲', content: '## 第一卷\n\n少年 <林青> & 旧账。', createdAt: 1, updatedAt: 1 },
];

describe('mode enum and skill applicability', () => {
  it('centralizes modes in one enum and supports multi-select normalized modes', () => {
    expect(SessionMode.Idea).toBe('idea');
    expect(SESSION_MODES).toEqual(['idea', 'framework', 'short', 'long']);
    expect(normalizeSkillModes([SessionMode.Long, SessionMode.Short, SessionMode.Long])).toEqual(['short', 'long']);
    expect(normalizeSkillModes('短篇、long', [])).toEqual(['short', 'long']);
    expect(normalizeSkillModes('[idea, framework]')).toEqual(['idea', 'framework']);
    expect(normalizeSkillModes([], [SessionMode.Short, SessionMode.Long])).toEqual(['short', 'long']);
    expect(normalizeSkillModes('bogus', [])).toEqual([]);
    expect(skillAppliesToSessionMode([SessionMode.Short], SessionMode.Short)).toBe(true);
    expect(skillAppliesToSessionMode([SessionMode.Short], SessionMode.Long)).toBe(false);
    expect(skillAppliesToSessionMode([SessionMode.Idea], null)).toBe(true);
  });
});

describe('slash palette uses /<skill.command> (DSH style)', () => {
  it('opens with commands and mode-applicable enabled skills on a bare slash', () => {
    const items = filterSlashItems('/', SKILLS, SessionMode.Long);
    const tokens = items.map((item) => item.token);
    expect(tokens.slice(0, 3)).toEqual(['/goal', '/goal resume', '/goal pause']);
    expect(tokens).toContain('/goal edit');
    expect(tokens).toContain('/goal clear');
    expect(tokens).toContain('/plan');
    expect(tokens).toContain('/plan off');
    expect(tokens).toContain('/compact');
    expect(tokens).toContain('/gulong');
    expect(tokens).toContain('/apocalypse');
    expect(tokens).not.toContain('/farming');
    expect(tokens).not.toContain('/idea-jam');
    expect(tokens).not.toContain('/skill gulong');
    expect(items.find((item) => item.id === 'skill:gulong')).toMatchObject({
      kind: 'skill',
      token: '/gulong',
      label: '古龙风',
      insertText: '/gulong ',
    });
    expect(filterSlashItems('', SKILLS, SessionMode.Long)).toEqual([]);
    expect(filterSlashItems('/', SKILLS, null).map((item) => item.token)).toContain('/idea-jam');
    expect(filterSlashItems('/', SKILLS, SessionMode.Idea).map((item) => item.token)).toContain('/idea-jam');
    expect(filterSlashItems('/', SKILLS, SessionMode.Idea).map((item) => item.token)).not.toContain('/gulong');
  });

  it('filters commands by prefix and skills by command/title', () => {
    expect(filterSlashItems('/pl', SKILLS).map((item) => item.token)).toEqual(['/plan', '/plan off']);
    expect(filterSlashItems('/g', SKILLS, SessionMode.Long).map((item) => item.token)).toContain('/gulong');
    expect(filterSlashItems('/goal p', SKILLS).map((item) => item.token)).toContain('/goal pause');
    expect(filterSlashItems('/古', SKILLS, SessionMode.Long).map((item) => item.token)).toEqual(['/gulong']);
    expect(filterSlashItems('/idea', SKILLS, SessionMode.Idea).map((item) => item.token)).toEqual(['/idea-jam']);
    expect(filterSlashItems('/zzz', SKILLS, SessionMode.Long)).toEqual([]);
  });

  it('parses /<command> [request], resolves by command with mode and enabled checks', () => {
    expect(parseSkillInvocation('/gulong 写一段雨夜长街')).toEqual({ command: 'gulong', rest: '写一段雨夜长街' });
    expect(parseSkillInvocation('/古龙风')).toBeNull();
    expect(parseSkillInvocation('/goal test')).toBeNull();
    expect(parseSkillInvocation('/plan off')).toBeNull();
    expect(parseSkillInvocation('/compact')).toBeNull();
    expect(parseSkillInvocation('/skill gulong')).toBeNull();
    expect(isLegacySkillSyntax('/skill')).toBe(true);
    expect(isLegacySkillSyntax('/skill gulong hi')).toBe(true);
    expect(isLegacySkillSyntax('/gulong hi')).toBe(false);

    const found = resolveSkillInvocation(SKILLS, 'GULONG', SessionMode.Long);
    expect(found.skill?.name).toBe('gulong');
    expect(found.matched).toBe(true);
    expect(found.disabled).toBe(false);
    expect(found.wrongMode).toBe(false);

    const disabled = resolveSkillInvocation(SKILLS, 'farming', SessionMode.Long);
    expect(disabled.skill).toBeNull();
    expect(disabled.disabled).toBe(true);
    expect(disabled.available).toBe('gulong、apocalypse');

    const wrongMode = resolveSkillInvocation(SKILLS, 'idea-jam', SessionMode.Long);
    expect(wrongMode.skill).toBeNull();
    expect(wrongMode.wrongMode).toBe(true);
    expect(wrongMode.matched).toBe(true);
    expect(wrongMode.modes).toEqual([SessionMode.Idea]);
    expect(describeSkillInvocationRejection('idea-jam', wrongMode, SessionMode.Long)).toContain('仅适用于：脑洞');
    expect(describeSkillInvocationRejection('farming', disabled, SessionMode.Long)).toContain('已停用');
    const unknown = resolveSkillInvocation(SKILLS, 'missing', SessionMode.Long);
    expect(unknown.skill).toBeNull();
    expect(unknown.matched).toBe(false);
    expect(describeSkillInvocationRejection('missing', unknown, SessionMode.Long)).toContain('找不到 Skill /missing');

    expect(resolveSkillInvocation(SKILLS, 'idea-jam', SessionMode.Idea).skill?.name).toBe('idea-jam');
    expect(resolveSkillInvocation(SKILLS, 'idea-jam', null).skill?.name).toBe('idea-jam');
  });

  it('inlines the selected skill body for an explicit /command load and keeps the request', () => {
    const selected = SKILLS[0]!;
    const prompt = buildSkillInvocationPrompt(selected, '雨夜长街对峙');
    expect(prompt).toContain('通过 /gulong 显式加载了 Skill：古龙风');
    expect(prompt).toContain('<skill_content name="gulong" title="古龙风">');
    expect(prompt).toContain('完整指引：按步骤执行。');
    expect(prompt).toContain('不要照抄其中的原句或情节');
    expect(prompt).toContain('雨夜长街对峙');
    expect(prompt).not.toContain('请先调用 load_skill');
    const defaultTask = buildSkillInvocationPrompt(selected, '  ');
    expect(defaultTask).toContain('请确认已加载这个 Skill');
  });
});

describe('export formats: txt / md / docx / json', () => {
  it('uses the article/work title for export, never the chat session title', () => {
    expect(resolveExportTitle('长夜行', DOCUMENTS)).toBe('长夜行');
    expect(resolveExportTitle('  长夜行  ', DOCUMENTS)).toBe('长夜行');
    expect(resolveExportTitle('', DOCUMENTS)).toBe('夜雨');
    expect(resolveExportTitle('', [])).toBe('未命名作品');
    expect(buildExportFile('txt', resolveExportTitle('雨夜行', DOCUMENTS), DOCUMENTS, 1).fileName).toBe('雨夜行.txt');
  });

  it('lists the four dropdown choices and builds safe file names', () => {
    expect(EXPORT_FORMATS.map((option) => option.id)).toEqual(['txt', 'md', 'docx', 'json']);
    expect(EXPORT_FORMATS.map((option) => option.label)).toEqual(['导出 txt', '导出 md', '导出 docx', '导出 json']);
    expect(exportFileStem('《长夜行》: 终/章?')).toBe('《长夜行》_ 终_章_');
    expect(exportFileStem('   ')).toBe('novel-harness');
  });

  it('builds readable txt, md and json payloads', () => {
    const txt = buildTxtExport('长夜行', DOCUMENTS);
    expect(txt).toContain('《长夜行》');
    expect(txt).toContain('===== 夜雨（chapters/001-夜雨.md） =====');
    expect(txt.indexOf('===== 夜雨')).toBeLessThan(txt.indexOf('===== 大纲'));
    expect(txt).toContain('雨下了整夜。');

    const md = buildMdExport('长夜行', DOCUMENTS);
    expect(md.startsWith('# 长夜行')).toBe(true);
    expect(md).toContain('<!-- chapters/001-夜雨.md -->\n\n# 夜雨');
    expect(md).toContain('\n---\n\n<!-- outline.md -->');

    const json = buildJsonExport('长夜行', DOCUMENTS, '2026-12-17T13:00:00.000Z');
    const parsed = JSON.parse(json) as { title: string; exportedAt: string; documents: StoredDocument[] };
    expect(parsed.title).toBe('长夜行');
    expect(parsed.exportedAt).toBe('2026-12-17T13:00:00.000Z');
    expect(parsed.documents.map((doc) => doc.path)).toEqual(['chapters/001-夜雨.md', 'outline.md']);
  });

  it('builds export files with matching mime and bytes for each format', () => {
    const now = Date.UTC(2026, 11, 17, 13, 0, 0);
    for (const option of EXPORT_FORMATS) {
      const file = buildExportFile(option.id, '长夜行', DOCUMENTS, now);
      expect(file.fileName).toBe(`长夜行.${option.extension}`);
      expect(file.mime).toBe(option.mime);
      expect(file.bytes.length).toBeGreaterThan(0);
    }
    const json = JSON.parse(new TextDecoder().decode(buildExportFile('json', '长夜行', DOCUMENTS, now).bytes));
    expect(json.exportedAt).toBe('2026-12-17T13:00:00.000Z');
    const txt = new TextDecoder().decode(buildExportFile('txt', '长夜行', DOCUMENTS, now).bytes);
    expect(txt).toContain('长夜行');
    expect(buildExportFile('docx', '长夜行', DOCUMENTS, now).bytes[0]).toBe(0x50);
  });

  it('builds a stored ZIP/OOXML DOCX with required parts and escaped text', () => {
    const timestamp = Date.UTC(2026, 11, 17, 13, 0, 0);
    const chapterDocuments: StoredDocument[] = [
      {
        workspaceId: 'work-1',
        path: 'chapters/005-旧梦.md',
        title: '第 5 章 旧梦',
        content: '  第一行。\r\n\r\n  第二行 & <b>  \r\n',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        workspaceId: 'work-1',
        path: 'chapters/002-夜雨.md',
        title: '第 2 章 夜雨',
        content: '雨下了整夜。\n\n灯灭了。',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        workspaceId: 'work-1',
        path: 'chapters/007-空章.md',
        title: '空章',
        content: '   \n',
        createdAt: 1,
        updatedAt: 1,
      },
      { workspaceId: 'work-1', path: 'outline.md', title: '大纲', content: '大纲不应进 docx', createdAt: 1, updatedAt: 1 },
      { workspaceId: 'work-1', path: 'bible/world.md', title: '世界观', content: '设定不应进 docx', createdAt: 1, updatedAt: 1 },
    ];
    const bytes = buildDocxExport('长夜 <行> & "测试"', chapterDocuments, timestamp);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
    const document = readDocxEntry(bytes, 'word/document.xml');
    const styles = readDocxEntry(bytes, 'word/styles.xml');
    const core = readDocxEntry(bytes, 'docProps/core.xml');
    const rels = readDocxEntry(bytes, 'word/_rels/document.xml.rels');
    expect(document).not.toBeNull();
    expect(styles).not.toBeNull();
    expect(core).not.toBeNull();
    expect(new TextDecoder().decode(bytes)).toContain('[Content_Types].xml');

    // 只导出 chapters/ 下非空正文，并按导出顺序重排为第 1..N 章；标题去掉已有章号前缀。
    expect(document).toContain('第1章 夜雨');
    expect(document).toContain('第2章 旧梦');
    expect(document).not.toContain('第5章');
    expect(document).not.toContain('空章');
    expect(document).not.toContain('大纲');
    expect(document).not.toContain('世界观');
    // 书名只进文档属性，不占正文段落；用户文本做 XML 转义。
    expect(core).toContain('长夜 &lt;行&gt; &amp; &quot;测试&quot;');
    expect(document).not.toContain('长夜 &lt;行&gt;');
    expect(document).toContain('第二行 &amp; &lt;b&gt;');

    // 章标题用 Heading1，正文行用 Normal；空行被丢弃，行首尾空白被裁掉。
    expect(document?.match(/<w:pStyle w:val="Heading1"\/>/g)).toHaveLength(2);
    expect(document?.match(/<w:pStyle w:val="Normal"\/>/g)).toHaveLength(4);
    expect(document).toContain('雨下了整夜。');
    expect(document).toContain('灯灭了。');
    expect(document).not.toContain('  第一行');

    // Heading1 与 Word 内置 heading 1 同 id/同内置名，并带大纲级别与字号；styles 关系与内容类型齐全。
    expect(styles).toContain('w:styleId="Heading1"');
    expect(styles).toContain('w:val="heading 1"');
    expect(styles).toContain('<w:basedOn w:val="Normal"/>');
    expect(styles).toContain('<w:next w:val="Normal"/>');
    expect(styles).toContain('<w:keepNext/>');
    expect(styles).toContain('<w:spacing w:before="240" w:after="120"/>');
    expect(styles).toContain('<w:outlineLvl w:val="0"/>');
    expect(styles).toContain('<w:sz w:val="32"/>');
    expect(rels).toContain('relationships/styles');
    expect(new TextDecoder().decode(bytes)).toContain('wordprocessingml.styles+xml');
    expect(Array.from(bytes.slice(-22, -18))).toEqual([0x50, 0x4b, 0x05, 0x06]);
  });

  it('numbers DOCX chapters continuously, falls back to file names for titles, and refuses empty books', () => {
    const docs: StoredDocument[] = [
      { workspaceId: 'work-1', path: 'chapters/003-无题.md', title: '003-无题', content: '正文一。', createdAt: 1, updatedAt: 1 },
      { workspaceId: 'work-1', path: 'chapters/010-归途.md', title: '', content: '正文二。', createdAt: 1, updatedAt: 1 },
      { workspaceId: 'work-1', path: 'chapters/000-序章.md', title: '第 0 章 序章', content: '正文零。', createdAt: 1, updatedAt: 1 },
      { workspaceId: 'work-1', path: 'chapters/番外.md', title: '番外', content: '番外正文。', createdAt: 1, updatedAt: 1 },
    ];
    // 000 序章与无编号番外也不能被静默丢掉：有编号的按章号排，无编号的排最后。
    expect(docxChapters(docs).map((chapter) => chapter.heading)).toEqual([
      '第1章 序章',
      '第2章 无题',
      '第3章 归途',
      '第4章 番外',
    ]);
    expect(exportableChapterCount(docs)).toBe(4);
    expect(formatDocxChapterHeading(3, '第 12 章 归途')).toBe('第3章 归途');
    expect(formatDocxChapterHeading(4, '  ')).toBe('第4章');

    const outlineOnly: StoredDocument[] = [
      { workspaceId: 'work-1', path: 'outline.md', title: '大纲', content: '只有大纲', createdAt: 1, updatedAt: 1 },
      { workspaceId: 'work-1', path: 'chapters/001-空章.md', title: '空章', content: '   ', createdAt: 1, updatedAt: 1 },
    ];
    expect(exportableChapterCount(outlineOnly)).toBe(0);
    expect(() => buildDocxExport('长夜行', outlineOnly)).toThrow(DOCX_NO_CHAPTERS_MESSAGE);
    expect(() => buildExportFile('docx', '长夜行', outlineOnly)).toThrow(DOCX_NO_CHAPTERS_MESSAGE);
    expect(buildExportFile('txt', '长夜行', outlineOnly).bytes.length).toBeGreaterThan(0);
  });

  it('computes standard CRC-32 for ZIP integrity', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });
});

describe('lightweight Markdown editor transformations', () => {
  it('wraps selection with bold/code and places caret/selection for typing', () => {
    expect(applyMarkdownEdit('hello world', 6, 11, 'bold')).toEqual({
      value: 'hello **world**',
      selectionStart: 8,
      selectionEnd: 13,
    });
    expect(applyMarkdownEdit('', 0, 0, 'bold')).toEqual({
      value: '**加粗文本**',
      selectionStart: 2,
      selectionEnd: 6,
    });
    expect(applyMarkdownEdit('run code', 4, 8, 'code')).toEqual({
      value: 'run `code`',
      selectionStart: 5,
      selectionEnd: 9,
    });
    expect(applyMarkdownEdit('a\nb', 0, 3, 'code').value).toBe('\n```\na\nb\n```\n');
  });

  it('prefixes heading/list/quote on touched lines and inserts links/dividers', () => {
    expect(applyMarkdownEdit('标题文字', 1, 1, 'heading')).toEqual({
      value: '## 标题文字',
      selectionStart: 0,
      selectionEnd: 7,
    });
    expect(applyMarkdownEdit('first\nsecond', 0, 12, 'list').value).toBe('- first\n- second');
    expect(applyMarkdownEdit('one\n\ntwo', 0, 8, 'quote').value).toBe('> one\n\n> two');
    expect(applyMarkdownEdit('see docs', 4, 8, 'link')).toEqual({
      value: 'see [docs](https://)',
      selectionStart: 11,
      selectionEnd: 19,
    });
    expect(applyMarkdownEdit('段落', 2, 2, 'divider').value).toBe('段落\n\n---\n');
  });
});
