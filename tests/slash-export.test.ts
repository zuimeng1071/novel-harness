import { describe, expect, it } from 'vitest';
import type { StoredDocument, StyleSkill } from '../src/core/types.js';
import {
  buildSkillRequestPrompt,
  filterSlashItems,
  findEnabledStyleSkill,
  isSkillCommandLike,
  parseSkillRequest,
} from '../src/core/slash-commands.js';
import {
  EXPORT_FORMATS,
  buildDocxExport,
  buildExportFile,
  buildJsonExport,
  buildMdExport,
  buildTxtExport,
  crc32,
  exportFileStem,
} from '../src/core/export.js';

function skill(name: string, title: string, enabled = true, description = '测试文风说明'): StyleSkill {
  return {
    id: `skill-${name}`,
    name,
    title,
    description,
    content: `# ${title}\n\n完整指引`,
    enabled,
    builtin: false,
    createdAt: 1,
    updatedAt: 1,
  };
}

const SKILLS: StyleSkill[] = [
  skill('gulong', '古龙风', true, '短句断行与留白'),
  skill('apocalypse', '末日废土', true, '冷硬克制'),
  skill('farming', '种田经营', false, '已停用'),
];

const DOCUMENTS: StoredDocument[] = [
  { workspaceId: 'work-1', path: 'chapters/001-夜雨.md', title: '夜雨', content: '# 夜雨\n\n雨下了整夜。\n\n- 灯灭了', createdAt: 1, updatedAt: 1 },
  { workspaceId: 'work-1', path: 'outline.md', title: '大纲', content: '## 第一卷\n\n少年 <林青> & 旧账。', createdAt: 1, updatedAt: 1 },
];

describe('slash palette commands and style skills', () => {
  it('opens with commands and enabled style skills on a bare slash', () => {
    const items = filterSlashItems('/', SKILLS);
    const tokens = items.map((item) => item.token);
    expect(tokens.slice(0, 3)).toEqual(['/goal', '/goal resume', '/goal pause']);
    expect(tokens).toContain('/goal edit');
    expect(tokens).toContain('/goal clear');
    expect(tokens).toContain('/plan');
    expect(tokens).toContain('/plan off');
    expect(tokens).toContain('/compact');
    expect(tokens).toContain('/skill gulong');
    expect(tokens).toContain('/skill apocalypse');
    expect(tokens).not.toContain('/skill farming');
    expect(items.find((item) => item.id === 'skill:gulong')).toMatchObject({
      kind: 'skill',
      label: '古龙风',
      insertText: '/skill gulong ',
    });
    expect(filterSlashItems('', SKILLS)).toEqual([]);
  });

  it('filters commands by prefix and skills by name/title or /skill', () => {
    expect(filterSlashItems('/pl', SKILLS).map((item) => item.token)).toEqual(['/plan', '/plan off']);
    expect(filterSlashItems('/g', SKILLS).map((item) => item.token)).toContain('/skill gulong');
    expect(filterSlashItems('/goal p', SKILLS).map((item) => item.token)).toContain('/goal pause');
    expect(filterSlashItems('/古', SKILLS).map((item) => item.token)).toEqual(['/skill gulong']);
    expect(filterSlashItems('/skill', SKILLS).map((item) => item.token)).toEqual(['/skill gulong', '/skill apocalypse']);
    expect(filterSlashItems('/zzz', SKILLS)).toEqual([]);
  });

  it('parses /skill requests and resolves enabled skills by name or title', () => {
    expect(parseSkillRequest('/skill gulong 写一段雨夜长街')).toEqual({ name: 'gulong', rest: '写一段雨夜长街' });
    expect(parseSkillRequest('/skill 古龙风')).toEqual({ name: '古龙风', rest: '' });
    expect(parseSkillRequest('/goal test')).toBeNull();
    expect(parseSkillRequest('/skill')).toBeNull();
    expect(isSkillCommandLike('/skill')).toBe(true);
    expect(isSkillCommandLike('/skill gulong hi')).toBe(true);
    expect(isSkillCommandLike('/skillx')).toBe(false);
    expect(isSkillCommandLike('/goal hi')).toBe(false);

    const enabled = findEnabledStyleSkill(SKILLS, 'Gulong');
    expect(enabled.skill?.name).toBe('gulong');
    expect(enabled.disabled).toBe(false);
    expect(findEnabledStyleSkill(SKILLS, '古龙风').skill?.name).toBe('gulong');
    const disabled = findEnabledStyleSkill(SKILLS, 'farming');
    expect(disabled.skill).toBeNull();
    expect(disabled.disabled).toBe(true);
    expect(disabled.available).toBe('gulong、apocalypse');
    expect(findEnabledStyleSkill(SKILLS, 'missing').skill).toBeNull();
    expect(findEnabledStyleSkill(SKILLS, 'missing').disabled).toBe(false);
  });

  it('turns the selected style skill into a request that asks the model to load it by exact name', () => {
    const prompt = buildSkillRequestPrompt({ name: 'gulong', title: '古龙风' }, '雨夜长街对峙');
    expect(prompt).toContain('古龙风');
    expect(prompt).toContain('load_style_skill');
    expect(prompt).toContain('name="gulong"');
    expect(prompt).toContain('雨夜长街对峙');
    expect(prompt).not.toContain('# 古龙风');
    expect(prompt).not.toContain('测试文风说明');

    const empty = buildSkillRequestPrompt({ name: 'gulong', title: '古龙风' }, '  ');
    expect(empty).toContain('确认已加载');
  });
});

describe('export formats: txt / md / docx / json', () => {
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
    const bytes = buildDocxExport('长夜 <行> & "测试"', DOCUMENTS, timestamp);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
    const ascii = new TextDecoder('latin1').decode(bytes);
    for (const part of [
      '[Content_Types].xml',
      '_rels/.rels',
      'docProps/core.xml',
      'docProps/app.xml',
      'word/document.xml',
      'word/_rels/document.xml.rels',
    ]) {
      expect(ascii).toContain(part);
    }
    const document = new TextDecoder().decode(bytes);
    expect(document).toContain('长夜 &lt;行&gt; &amp; &quot;测试&quot;');
    expect(document).toContain('雨下了整夜。');
    expect(document).toContain('# 夜雨'.replace('# ', ''));
    expect(document).toContain('• 灯灭了');
    // End of central directory (PK\x05\x06) is the last 22 bytes when there is no archive comment.
    expect(Array.from(bytes.slice(-22, -18))).toEqual([0x50, 0x4b, 0x05, 0x06]);
  });

  it('computes standard CRC-32 for ZIP integrity', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });
});
