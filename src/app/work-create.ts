import {
  WORK_DESCRIPTION_MAX_CHARS,
  WORK_TAG_MAX_CHARS,
  WORK_TAGS_MAX_COUNT,
  WORK_TITLE_MAX_CHARS,
  type WorkCreateInput,
} from '../core/work-info.js';

const WORK_TAG_SEPARATOR_CHAR = /[,，、;；\n]/;
const WORK_TAG_SEPARATOR_RUN = /[,，、;；\n]+/g;

/** 输入中是否出现标签分隔符（逗号、中文逗号、顿号、分号或换行）。 */
export function hasWorkTagSeparator(raw: string): boolean {
  return WORK_TAG_SEPARATOR_CHAR.test(raw);
}

/** 把被拒绝的标签原文里的分隔符折成空格，保留给作者继续修改。 */
export function cleanRejectedWorkTagInput(raw: string): string {
  return raw.replace(WORK_TAG_SEPARATOR_RUN, ' ').trim();
}

/** 按逗号、中文逗号、顿号、分号或换行拆分标签输入；去首尾空白、丢空项。 */
export function splitWorkTags(raw: string): string[] {
  return raw
    .split(WORK_TAG_SEPARATOR_RUN)
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

/** 一次标签添加的结果：被拒绝的候选按原因分组返回，便于给出可读提示。 */
export interface WorkTagMergeResult {
  tags: string[];
  duplicates: string[];
  overlong: string[];
  overflow: string[];
}

/**
 * 把候选标签并入已有标签：忽略大小写去重、保留首次出现的写法；
 * 单个超过 20 字或超过 10 个的候选不加入，并分别归入 overlong / overflow。
 */
export function mergeWorkTags(
  existing: readonly string[],
  candidates: readonly string[],
): WorkTagMergeResult {
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const raw of existing) {
    const tag = raw.trim();
    if (tag === '') continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  const duplicates: string[] = [];
  const overlong: string[] = [];
  const overflow: string[] = [];
  for (const raw of candidates) {
    const tag = raw.trim();
    if (tag === '') continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) {
      duplicates.push(tag);
      continue;
    }
    if (Array.from(tag).length > WORK_TAG_MAX_CHARS) {
      overlong.push(tag);
      continue;
    }
    if (tags.length >= WORK_TAGS_MAX_COUNT) {
      overflow.push(tag);
      continue;
    }
    seen.add(key);
    tags.push(tag);
  }
  return { tags, duplicates, overlong, overflow };
}

/** 把一次标签添加的拒绝原因拼成一句作者可读的提示；没有被拒绝项时返回 null。 */
export function formatWorkTagNotice(result: WorkTagMergeResult): string | null {
  const messages: string[] = [];
  if (result.duplicates.length > 0) {
    messages.push(`重复的标签已忽略：${result.duplicates.join('、')}`);
  }
  if (result.overlong.length > 0) {
    messages.push(`每个标签最多 ${WORK_TAG_MAX_CHARS} 字：${result.overlong.join('、')}`);
  }
  if (result.overflow.length > 0) {
    messages.push(`最多添加 ${WORK_TAGS_MAX_COUNT} 个标签，超出的未加入：${result.overflow.join('、')}`);
  }
  return messages.length === 0 ? null : messages.join('；');
}

/** 按标签文本移除一个已添加的标签。 */
export function removeWorkTag(tags: readonly string[], tag: string): string[] {
  return tags.filter((item) => item !== tag);
}

/** 新建作品表单的原始输入。 */
export interface WorkCreateFormValues {
  title: string;
  description: string;
  tags: readonly string[];
}

export type WorkCreateValidation =
  | { ok: true; value: WorkCreateInput }
  | { ok: false; message: string };

/** 校验并整理新建作品表单：标题必填、最多 80 字；简介最多 500 字；标签最多 10 个、每个最多 20 字。 */
export function validateWorkCreateForm(values: WorkCreateFormValues): WorkCreateValidation {
  const title = values.title.trim();
  if (title === '') return { ok: false, message: '请填写作品名。' };
  if (Array.from(title).length > WORK_TITLE_MAX_CHARS) {
    return { ok: false, message: `作品名最多 ${WORK_TITLE_MAX_CHARS} 字。` };
  }
  const description = values.description.trim();
  if (Array.from(description).length > WORK_DESCRIPTION_MAX_CHARS) {
    return { ok: false, message: `简介最多 ${WORK_DESCRIPTION_MAX_CHARS} 字。` };
  }
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const raw of values.tags) {
    const tag = raw.trim();
    if (tag === '') continue;
    if (Array.from(tag).length > WORK_TAG_MAX_CHARS) {
      return { ok: false, message: `每个标签最多 ${WORK_TAG_MAX_CHARS} 字。` };
    }
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  if (tags.length > WORK_TAGS_MAX_COUNT) {
    return { ok: false, message: `最多添加 ${WORK_TAGS_MAX_COUNT} 个标签。` };
  }
  return { ok: true, value: { title, description, tags } };
}
