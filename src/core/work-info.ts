import type { Work } from './types.js';

export const WORK_TITLE_MAX_CHARS = 80;
export const WORK_DESCRIPTION_MAX_CHARS = 500;
export const WORK_TAGS_MAX_COUNT = 10;
export const WORK_TAG_MAX_CHARS = 20;

/** 新建/更新作品时接收的简介与标签；缺省由仓库归一化为空简介、空标签。 */
export interface WorkInfoInput {
  description?: string;
  tags?: readonly string[];
}

/** 新建作品输入：标题必填，简介与标签可选。 */
export interface WorkCreateInput extends WorkInfoInput {
  title: string;
}

/** 按码点截断，避免把 emoji 等代理对切成半个字符。 */
function clipChars(text: string, maxChars: number): string {
  const chars = Array.from(text);
  return chars.length <= maxChars ? chars.join('') : chars.slice(0, maxChars).join('');
}

/** 简介去首尾空白并限制在 500 字内；缺省/非字符串得到空串。 */
export function normalizeWorkDescription(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return clipChars(raw.trim(), WORK_DESCRIPTION_MAX_CHARS);
}

/** 标签去首尾空白、丢空项、忽略大小写去重并保留首次写法；每项 ≤20 字、最多 10 个。 */
export function normalizeWorkTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const tag = clipChars(entry.trim(), WORK_TAG_MAX_CHARS);
    if (tag === '') continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= WORK_TAGS_MAX_COUNT) break;
  }
  return tags;
}

/**
 * 统一读取/写入的作品形状：旧记录缺 description/tags 时补空串与空数组，
 * 并返回新的标签数组，避免调用方改动仓库内部引用。
 */
export function normalizeWorkRecord(raw: Pick<Work, 'id' | 'title' | 'createdAt' | 'updatedAt'> & Partial<Work>): Work {
  return {
    id: raw.id,
    title: raw.title,
    description: normalizeWorkDescription(raw.description),
    tags: normalizeWorkTags(raw.tags),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}
