import type { MemoryBlock, MemorySection } from './types.js';

export const MEMORY_SECTIONS: readonly MemorySection[] = [
  'character',
  'item',
  'timeline',
  'foreshadow',
  'conflict',
];
export const MEMORY_SECTION_LABELS: Readonly<Record<MemorySection, string>> = {
  character: '人物',
  item: '物品',
  timeline: '时间线',
  foreshadow: '伏笔',
  conflict: '未决冲突',
};
export const MEMORY_SUBJECT_MAX_CHARS = 60;
export const MEMORY_KEY_MAX_CHARS = 40;
export const MEMORY_CONTENT_MAX_CHARS = 400;
export const MEMORY_BLOCKS_MAX_PER_WORK = 200;
export const MEMORY_CHAPTER_MIN = 1;
export const MEMORY_CHAPTER_MAX = 9_999;
export const MEMORY_CHAPTER_DEFAULT_AS_OF = 9_999;

function stringChars(text: string): number {
  return Array.from(text).length;
}

function cleanInline(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isMemorySection(value: unknown): value is MemorySection {
  return typeof value === 'string' && (MEMORY_SECTIONS as readonly string[]).includes(value);
}

function validateChapter(value: unknown): number | null {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < MEMORY_CHAPTER_MIN ||
    value > MEMORY_CHAPTER_MAX
  ) {
    return null;
  }
  return value;
}

export interface MemoryBlockDraft {
  section: MemorySection;
  subject: string;
  key?: string;
  content: string;
}

export type MemoryBlockDraftValidation =
  | { ok: true; value: MemoryBlockDraft }
  | { ok: false; message: string };

/** 校验一条长期记忆块的字段（不含来源章）。 */
export function validateMemoryBlockDraft(input: {
  section: unknown;
  subject: unknown;
  key?: unknown;
  content: unknown;
}): MemoryBlockDraftValidation {
  if (!isMemorySection(input.section)) {
    return { ok: false, message: `记忆分区必须是 ${MEMORY_SECTIONS.join(' / ')} 之一` };
  }
  if (typeof input.subject !== 'string') return { ok: false, message: '记忆对象必须是文字' };
  const subject = cleanInline(input.subject);
  if (subject === '') return { ok: false, message: '记忆对象不能为空' };
  if (stringChars(subject) > MEMORY_SUBJECT_MAX_CHARS) {
    return { ok: false, message: `记忆对象最多 ${MEMORY_SUBJECT_MAX_CHARS} 字` };
  }
  if (input.key !== undefined && input.key !== null && typeof input.key !== 'string') {
    return { ok: false, message: '记忆属性名必须是文字' };
  }
  const rawKey = typeof input.key === 'string' ? cleanInline(input.key) : '';
  if (stringChars(rawKey) > MEMORY_KEY_MAX_CHARS) {
    return { ok: false, message: `记忆属性名最多 ${MEMORY_KEY_MAX_CHARS} 字` };
  }
  if (typeof input.content !== 'string') return { ok: false, message: '记忆内容必须是文字' };
  const content = cleanInline(input.content);
  if (content === '') return { ok: false, message: '记忆内容不能为空' };
  if (stringChars(content) > MEMORY_CONTENT_MAX_CHARS) {
    return { ok: false, message: `记忆内容最多 ${MEMORY_CONTENT_MAX_CHARS} 字` };
  }
  return {
    ok: true,
    value: {
      section: input.section,
      subject,
      content,
      ...(rawKey === '' ? {} : { key: rawKey }),
    },
  };
}

/** 校验一条带来源章的长期记忆（sourceChapter 1–9999）。 */
export function validateMemoryBlockRecord(input: {
  section: unknown;
  subject: unknown;
  key?: unknown;
  content: unknown;
  sourceChapter: unknown;
}): { ok: true; value: MemoryBlockDraft & { sourceChapter: number } } | { ok: false; message: string } {
  const draft = validateMemoryBlockDraft(input);
  if (!draft.ok) return draft;
  const sourceChapter = validateChapter(input.sourceChapter);
  if (sourceChapter === null) {
    return { ok: false, message: `来源章需为 ${MEMORY_CHAPTER_MIN}–${MEMORY_CHAPTER_MAX} 的整数` };
  }
  return { ok: true, value: { ...draft.value, sourceChapter } };
}

/** 单块的一行可读格式（带分区、属性和来源章）。 */
export function formatMemoryBlockLine(block: MemoryBlock): string {
  const key = block.key === undefined || block.key === '' ? '' : ` · ${block.key}`;
  return `- [${MEMORY_SECTION_LABELS[block.section]}] ${block.subject}${key}：${block.content}（来源：第 ${block.sourceChapter} 章）`;
}

function sectionRank(section: MemorySection): number {
  const index = MEMORY_SECTIONS.indexOf(section);
  return index < 0 ? MEMORY_SECTIONS.length : index;
}

export interface MemoryDigestOptions {
  maxChars?: number;
  maxItems?: number;
  /** 只展示来源章 ≤ 该章的记忆（含）；不传则全部。 */
  asOfChapter?: number;
}

/**
 * 给模型上下文用的分区长期记忆：过滤来源章、按分区→来源章新→旧排序并限条数/字数；
 * 超出预算的条目不塞入，只在末尾提示用 list_story_memory 查看。无可见记忆返回空串。
 */
export function renderMemoryBlockDigest(
  blocks: readonly MemoryBlock[],
  options: MemoryDigestOptions = {},
): string {
  const maxItems = Math.max(1, Math.floor(options.maxItems ?? 40));
  const maxChars = Math.max(120, Math.floor(options.maxChars ?? 2_000));
  const asOf = options.asOfChapter;
  const visible = blocks
    .filter((block) => asOf === undefined || block.sourceChapter <= asOf)
    .sort(
      (left, right) =>
        sectionRank(left.section) - sectionRank(right.section) ||
        right.sourceChapter - left.sourceChapter ||
        right.createdAt - left.createdAt ||
        left.id.localeCompare(right.id),
    );
  if (visible.length === 0) return '';
  const lines = [
    '<story_memory>',
    '作品分区长期记忆（每条带来源章；写相关人物/物品/情节时参考，状态冲突时优先采信来源章更晚者；需要更多用 list_story_memory）：',
  ];
  let used = lines.reduce((sum, line) => sum + stringChars(line) + 1, 0);
  let shown = 0;
  let omitted = 0;
  for (const block of visible) {
    if (shown >= maxItems) {
      omitted += 1;
      continue;
    }
    const line = formatMemoryBlockLine(block);
    const cost = stringChars(line) + 1;
    if (used + cost > maxChars) {
      omitted += 1;
      continue;
    }
    lines.push(line);
    used += cost;
    shown += 1;
  }
  if (omitted > 0) {
    lines.push(`（还有 ${omitted} 条记忆未展开，可用 list_story_memory 按分区/对象/asOfChapter 查看）`);
  }
  lines.push('</story_memory>');
  return lines.join('\n');
}

/** 写章时附带的记忆更新草稿（sourceChapter 自动取本章章号）。 */
export function normalizeChapterMemoryUpdates(
  raw: unknown,
): { ok: true; values: MemoryBlockDraft[] } | { ok: false; message: string } {
  if (raw === undefined || raw === null) return { ok: true, values: [] };
  if (!Array.isArray(raw)) return { ok: false, message: 'memoryUpdates 需为数组' };
  if (raw.length > 10) return { ok: false, message: 'memoryUpdates 每次最多 10 条' };
  const values: MemoryBlockDraft[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const item = raw[index] as Record<string, unknown> | null | undefined;
    if (item === null || typeof item !== 'object') {
      return { ok: false, message: `memoryUpdates 第 ${index + 1} 项需为对象` };
    }
    const checked = validateMemoryBlockDraft({
      section: item.section,
      subject: item.subject,
      key: item.key,
      content: item.content,
    });
    if (!checked.ok) return { ok: false, message: `memoryUpdates 第 ${index + 1} 项：${checked.message}` };
    values.push(checked.value);
  }
  return { ok: true, values };
}
