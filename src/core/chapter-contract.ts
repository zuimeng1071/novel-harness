import type { StoredDocument } from './types.js';

/** 章纲契约：写前规划的关键节拍；所有可选字段缺失即视为该题材不启用该字段（如爽点）。 */
export interface ChapterContract {
  chapter: number;
  title?: string;
  pov?: string;
  /** 本章必须发生/交付的核心事件（必填）。 */
  coreEvent: string;
  conflict?: string;
  twist?: string;
  coolPoint?: string;
  endHook?: string;
  targetWords?: number;
  foreshadows?: string[];
}

export const CONTRACT_TITLE_MAX_CHARS = 60;
export const CONTRACT_SHORT_TEXT_MAX_CHARS = 400;
export const CONTRACT_POV_MAX_CHARS = 120;
export const CONTRACT_CORE_EVENT_MAX_CHARS = 600;
export const CONTRACT_TARGET_WORDS_MIN = 100;
export const CONTRACT_TARGET_WORDS_MAX = 20_000;
export const CONTRACT_FORESHADOWS_MAX_COUNT = 20;
export const CONTRACT_FORESHADOW_MAX_CHARS = 80;
export const CONTRACT_NOTES_MAX_CHARS = 4_000;

function cleanSingleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function stringChars(text: string): number {
  return Array.from(text).length;
}

function isBlank(value: unknown): boolean {
  return typeof value !== 'string' || value.trim() === '';
}

export type ChapterContractValidation =
  | { ok: true; value: ChapterContract; notes: string }
  | { ok: false; message: string };

/** 校验创建章纲的输入（coreEvent 必填；其余可选，不传即关闭该字段）。 */
export function validateChapterContractInput(input: {
  chapterNo: unknown;
  title: unknown;
  coreEvent: unknown;
  pov?: unknown;
  conflict?: unknown;
  twist?: unknown;
  coolPoint?: unknown;
  endHook?: unknown;
  targetWords?: unknown;
  foreshadows?: unknown;
  notes?: unknown;
}): ChapterContractValidation {
  if (
    typeof input.chapterNo !== 'number' ||
    !Number.isInteger(input.chapterNo) ||
    input.chapterNo < 1 ||
    input.chapterNo > 9_999
  ) {
    return { ok: false, message: '章纲章节需为 1–9999 的整数' };
  }
  if (isBlank(input.title)) return { ok: false, message: '章纲标题不能为空' };
  const title = cleanSingleLine(input.title as string);
  if (stringChars(title) > CONTRACT_TITLE_MAX_CHARS) {
    return { ok: false, message: `章纲标题最多 ${CONTRACT_TITLE_MAX_CHARS} 字` };
  }
  if (isBlank(input.coreEvent)) return { ok: false, message: '章纲核心事件不能为空' };
  const coreEvent = cleanSingleLine(input.coreEvent as string);
  if (stringChars(coreEvent) > CONTRACT_CORE_EVENT_MAX_CHARS) {
    return { ok: false, message: `章纲核心事件最多 ${CONTRACT_CORE_EVENT_MAX_CHARS} 字` };
  }
  const optional: Array<[keyof Pick<ChapterContract, 'pov' | 'conflict' | 'twist' | 'coolPoint' | 'endHook'>, unknown, number, string]> = [
    ['pov', input.pov, CONTRACT_POV_MAX_CHARS, 'POV'],
    ['conflict', input.conflict, CONTRACT_SHORT_TEXT_MAX_CHARS, '冲突/阻碍'],
    ['twist', input.twist, CONTRACT_SHORT_TEXT_MAX_CHARS, '反转/转折'],
    ['coolPoint', input.coolPoint, CONTRACT_SHORT_TEXT_MAX_CHARS, '爽点/回报'],
    ['endHook', input.endHook, CONTRACT_SHORT_TEXT_MAX_CHARS, '章末钩子'],
  ];
  const value: ChapterContract = { chapter: input.chapterNo, title, coreEvent };
  for (const [key, raw, limit, label] of optional) {
    if (isBlank(raw)) continue;
    const text = cleanSingleLine(raw as string);
    if (stringChars(text) > limit) return { ok: false, message: `${label}最多 ${limit} 字` };
    value[key] = text;
  }
  if (input.targetWords !== undefined && input.targetWords !== null) {
    if (
      typeof input.targetWords !== 'number' ||
      !Number.isInteger(input.targetWords) ||
      input.targetWords < CONTRACT_TARGET_WORDS_MIN ||
      input.targetWords > CONTRACT_TARGET_WORDS_MAX
    ) {
      return { ok: false, message: `目标字数需为 ${CONTRACT_TARGET_WORDS_MIN}–${CONTRACT_TARGET_WORDS_MAX} 的整数` };
    }
    value.targetWords = input.targetWords;
  }
  if (input.foreshadows !== undefined && input.foreshadows !== null) {
    if (!Array.isArray(input.foreshadows)) return { ok: false, message: '关联伏笔需为字符串数组' };
    const ids: string[] = [];
    for (const item of input.foreshadows) {
      if (typeof item !== 'string') return { ok: false, message: '关联伏笔需为字符串数组' };
      const id = cleanSingleLine(item);
      if (id === '' || ids.includes(id)) continue;
      if (stringChars(id) > CONTRACT_FORESHADOW_MAX_CHARS) {
        return { ok: false, message: `关联伏笔 id 最多 ${CONTRACT_FORESHADOW_MAX_CHARS} 字` };
      }
      ids.push(id);
      if (ids.length > CONTRACT_FORESHADOWS_MAX_COUNT) {
        return { ok: false, message: `关联伏笔最多 ${CONTRACT_FORESHADOWS_MAX_COUNT} 条` };
      }
    }
    if (ids.length > 0) value.foreshadows = ids;
  }
  let notes = '';
  if (input.notes !== undefined && input.notes !== null) {
    if (typeof input.notes !== 'string') return { ok: false, message: '补充备注需为文字' };
    notes = input.notes.replace(/\r\n/g, '\n').trim();
    if (stringChars(notes) > CONTRACT_NOTES_MAX_CHARS) {
      return { ok: false, message: `章纲补充备注最多 ${CONTRACT_NOTES_MAX_CHARS} 字` };
    }
  }
  return { ok: true, value, notes };
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseForeshadowList(raw: string): string[] {
  let body = raw.trim();
  if (body.startsWith('[') && body.endsWith(']')) body = body.slice(1, -1);
  const ids: string[] = [];
  for (const part of body.split(/[,，、]/)) {
    const id = unquote(part).trim();
    if (id === '' || ids.includes(id)) continue;
    ids.push(id);
    if (ids.length >= CONTRACT_FORESHADOWS_MAX_COUNT) break;
  }
  return ids;
}

export interface ParsedChapterContract {
  contract: Partial<ChapterContract>;
  problems: string[];
}

/**
 * 容错解析章纲文档顶部的 frontmatter（简单 key: value，无 YAML 依赖）。
 * 只认契约键；未知键忽略；单个字段非法只记 problems 并跳过该字段，不抛错。
 */
export function parseChapterContract(markdown: string): ParsedChapterContract {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  const contract: Partial<ChapterContract> = {};
  const problems: string[] = [];
  if (match === null) return { contract, problems };
  for (const line of (match[1] ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const separator = line.indexOf(':');
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    const raw = line.slice(separator + 1).trim();
    const text = unquote(raw);
    switch (key) {
      case 'chapter': {
        const chapter = Number(text);
        if (Number.isInteger(chapter) && chapter >= 1 && chapter <= 9_999) contract.chapter = chapter;
        else problems.push('chapter 需为 1–9999 的整数');
        break;
      }
      case 'title':
        if (text !== '' && stringChars(text) <= CONTRACT_TITLE_MAX_CHARS) contract.title = text;
        else if (text !== '') problems.push(`title 最多 ${CONTRACT_TITLE_MAX_CHARS} 字`);
        break;
      case 'pov':
        if (text !== '' && stringChars(text) <= CONTRACT_POV_MAX_CHARS) contract.pov = text;
        else if (text !== '') problems.push(`pov 最多 ${CONTRACT_POV_MAX_CHARS} 字`);
        break;
      case 'core_event':
        if (text !== '' && stringChars(text) <= CONTRACT_CORE_EVENT_MAX_CHARS) contract.coreEvent = text;
        else if (text === '') problems.push('core_event 不能为空');
        else problems.push(`core_event 最多 ${CONTRACT_CORE_EVENT_MAX_CHARS} 字`);
        break;
      case 'conflict':
      case 'twist':
      case 'cool_point':
      case 'end_hook': {
        const field = key === 'cool_point' ? 'coolPoint' : key === 'end_hook' ? 'endHook' : key;
        if (text !== '' && stringChars(text) <= CONTRACT_SHORT_TEXT_MAX_CHARS) contract[field] = text;
        else if (text !== '') problems.push(`${key} 最多 ${CONTRACT_SHORT_TEXT_MAX_CHARS} 字`);
        break;
      }
      case 'target_words': {
        const words = Number(text);
        if (
          Number.isInteger(words) &&
          words >= CONTRACT_TARGET_WORDS_MIN &&
          words <= CONTRACT_TARGET_WORDS_MAX
        ) {
          contract.targetWords = words;
        } else {
          problems.push(`target_words 需为 ${CONTRACT_TARGET_WORDS_MIN}–${CONTRACT_TARGET_WORDS_MAX} 的整数`);
        }
        break;
      }
      case 'foreshadows': {
        const ids = parseForeshadowList(raw);
        if (ids.length > 0) contract.foreshadows = ids;
        break;
      }
      default:
        break;
    }
  }
  return { contract, problems };
}

/** 渲染给模型看的本章契约（缺失的可选字段整行省略，不强迫非爽文题材显示爽点）。 */
export function renderChapterContractForPrompt(contract: ChapterContract): string {
  const lines = [`第 ${contract.chapter} 章${contract.title === undefined ? '' : `《${contract.title}》`}契约（写前计划，正文仍以作者本轮要求优先）：`];
  if (contract.pov !== undefined) lines.push(`- POV：${contract.pov}`);
  lines.push(`- 核心事件：${contract.coreEvent}`);
  if (contract.conflict !== undefined) lines.push(`- 冲突/阻碍：${contract.conflict}`);
  if (contract.twist !== undefined) lines.push(`- 反转/转折：${contract.twist}`);
  if (contract.coolPoint !== undefined) lines.push(`- 爽点/回报：${contract.coolPoint}`);
  if (contract.endHook !== undefined) lines.push(`- 章末钩子：${contract.endHook}`);
  if (contract.targetWords !== undefined) lines.push(`- 目标字数：约 ${contract.targetWords} 字`);
  if (contract.foreshadows !== undefined && contract.foreshadows.length > 0) {
    lines.push(`- 关联伏笔：${contract.foreshadows.join('、')}`);
  }
  return lines.join('\n');
}

/** 生成一份可编辑的章纲 Markdown：frontmatter 为契约字段，下方是作者/模型补充的节拍正文。 */
export function renderChapterOutlineMarkdown(contract: ChapterContract, notes = ''): string {
  const lines = ['---', 'type: chapter-outline', `chapter: ${contract.chapter}`];
  if (contract.title !== undefined) lines.push(`title: ${contract.title}`);
  if (contract.pov !== undefined) lines.push(`pov: ${contract.pov}`);
  lines.push(`core_event: ${contract.coreEvent}`);
  if (contract.conflict !== undefined) lines.push(`conflict: ${contract.conflict}`);
  if (contract.twist !== undefined) lines.push(`twist: ${contract.twist}`);
  if (contract.coolPoint !== undefined) lines.push(`cool_point: ${contract.coolPoint}`);
  if (contract.endHook !== undefined) lines.push(`end_hook: ${contract.endHook}`);
  if (contract.targetWords !== undefined) lines.push(`target_words: ${contract.targetWords}`);
  if (contract.foreshadows !== undefined && contract.foreshadows.length > 0) {
    lines.push(`foreshadows: [${contract.foreshadows.join(', ')}]`);
  }
  lines.push('---', '', `# 第 ${contract.chapter} 章 章纲${contract.title === undefined ? '' : `：${contract.title}`}`, '');
  lines.push(notes.trim());
  return `${lines.join('\n').trimEnd()}\n`;
}

/** 从章纲路径解析章号（outlines/NNN-*.md 或 outlines/NNN-章纲.md）；非章纲路径返回 null。 */
export function outlineChapterNumberFromPath(path: string): number | null {
  const match = /^outlines\/(\d+)(?:[-_][^/]*)?\.md$/i.exec(path);
  if (match === null) return null;
  const no = Number(match[1]);
  return Number.isInteger(no) && no > 0 ? no : null;
}

/**
 * 在作品文档中找某章的章纲契约：约定路径 outlines/NNN-标题.md，frontmatter 解析。
 * 章号以文件名为准；缺 core_event 或不匹配则不算有效契约。只读、容错。
 */
export function findChapterContract(
  documents: readonly StoredDocument[],
  chapterNo: number,
): { contract: ChapterContract; doc: StoredDocument } | null {
  const doc = documents.find((item) => outlineChapterNumberFromPath(item.path) === chapterNo);
  if (doc === undefined) return null;
  const parsed = parseChapterContract(doc.content);
  if (parsed.contract.chapter !== undefined && parsed.contract.chapter !== chapterNo) return null;
  if (parsed.contract.coreEvent === undefined) return null;
  return {
    contract: {
      ...parsed.contract,
      chapter: chapterNo,
      title: parsed.contract.title ?? titleOfOutlinePath(doc.path) ?? undefined,
      coreEvent: parsed.contract.coreEvent,
    },
    doc,
  };
}

function titleOfOutlinePath(path: string): string | null {
  const match = /^outlines\/\d+[-_]([^/]+)\.md$/i.exec(path);
  const raw = match?.[1]?.trim();
  return raw === undefined || raw === '' ? null : raw;
}
