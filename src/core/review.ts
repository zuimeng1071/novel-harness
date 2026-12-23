import type {
  ReviewAnnotation,
  ReviewAnnotationStatus,
  ReviewAnnotationType,
  ReviewSeverity,
} from './types.js';

export const REVIEW_ANNOTATION_TYPES: readonly ReviewAnnotationType[] = [
  'continuity',
  'character',
  'logic',
  'pacing',
  'style',
  'typo',
  'foreshadow',
  'other',
];
export const REVIEW_TYPE_LABELS: Readonly<Record<ReviewAnnotationType, string>> = {
  continuity: '连续性',
  character: '人物',
  logic: '逻辑',
  pacing: '节奏',
  style: '文风',
  typo: '错别字/病句',
  foreshadow: '伏笔',
  other: '其他',
};
export const REVIEW_SEVERITIES: readonly ReviewSeverity[] = ['high', 'medium', 'low'];
export const REVIEW_SEVERITY_LABELS: Readonly<Record<ReviewSeverity, string>> = {
  high: '高',
  medium: '中',
  low: '低',
};
export const REVIEW_STATUS_LABELS: Readonly<Record<ReviewAnnotationStatus, string>> = {
  open: '待处理',
  accepted: '已接受',
  ignored: '已忽略',
};

export const REVIEW_MAX_BATCH = 20;
export const REVIEW_MAX_OPEN_PER_PATH = 30;
export const REVIEW_QUOTE_MAX_CHARS = 1_000;
export const REVIEW_REPLACEMENT_MAX_CHARS = 2_000;
export const REVIEW_NOTE_MAX_CHARS = 600;

function stringChars(text: string): number {
  return Array.from(text).length;
}

function clip(text: string, maxChars: number): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  return chars.length <= maxChars ? chars.join('') : `${chars.slice(0, maxChars - 1).join('')}…`;
}

export interface ReviewDraft {
  type: ReviewAnnotationType;
  severity: ReviewSeverity;
  quote: string;
  replacement: string;
  note: string;
}

export type ReviewDraftValidation = { ok: true; value: ReviewDraft } | { ok: false; message: string };

/** 校验一条批注的内容字段（路径/位置在工具里结合原文档校验）。 */
export function validateReviewDraft(input: {
  type: unknown;
  severity: unknown;
  quote: unknown;
  replacement: unknown;
  note?: unknown;
}): ReviewDraftValidation {
  if (typeof input.type !== 'string' || !(REVIEW_ANNOTATION_TYPES as readonly string[]).includes(input.type)) {
    return { ok: false, message: `批注类型必须是 ${REVIEW_ANNOTATION_TYPES.join(' / ')} 之一` };
  }
  if (typeof input.severity !== 'string' || !(REVIEW_SEVERITIES as readonly string[]).includes(input.severity)) {
    return { ok: false, message: '批注严重度必须是 high / medium / low 之一' };
  }
  if (typeof input.quote !== 'string' || input.quote.trim() === '') {
    return { ok: false, message: '原文证据 quote 不能为空（必须逐字来自当前正文）' };
  }
  if (stringChars(input.quote) > REVIEW_QUOTE_MAX_CHARS) {
    return { ok: false, message: `原文证据 quote 最多 ${REVIEW_QUOTE_MAX_CHARS} 字` };
  }
  if (typeof input.replacement !== 'string') {
    return { ok: false, message: '建议改法 replacement 必须是文字（可为空字符串表示删除该片段）' };
  }
  if (stringChars(input.replacement) > REVIEW_REPLACEMENT_MAX_CHARS) {
    return { ok: false, message: `建议改法 replacement 最多 ${REVIEW_REPLACEMENT_MAX_CHARS} 字` };
  }
  if (input.note !== undefined && input.note !== null && typeof input.note !== 'string') {
    return { ok: false, message: '批注说明 note 必须是文字' };
  }
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (stringChars(note) > REVIEW_NOTE_MAX_CHARS) {
    return { ok: false, message: `批注说明 note 最多 ${REVIEW_NOTE_MAX_CHARS} 字` };
  }
  return {
    ok: true,
    value: {
      type: input.type as ReviewAnnotationType,
      severity: input.severity as ReviewSeverity,
      quote: input.quote,
      replacement: input.replacement,
      note,
    },
  };
}

export type QuoteLocateResult =
  | { ok: true; start: number; end: number }
  | { ok: false; message: string };

/**
 * 在文档中定位原文证据：给了 start（0 开始）就必须逐字匹配；
 * 否则要求 quote 在文档中唯一出现（多次出现需更长的 quote 或 start）。
 */
export function findQuoteRange(content: string, quote: string, hintStart?: number): QuoteLocateResult {
  if (quote === '') return { ok: false, message: '原文证据 quote 不能为空' };
  if (hintStart !== undefined) {
    if (!Number.isInteger(hintStart) || hintStart < 0) {
      return { ok: false, message: 'start 必须是 ≥ 0 的整数（0 开始的字符偏移）' };
    }
    if (content.slice(hintStart, hintStart + quote.length) === quote) {
      return { ok: true, start: hintStart, end: hintStart + quote.length };
    }
    return { ok: false, message: 'start 位置的正文与 quote 不一致（可能正文已修改）；请重新读取原文后定位' };
  }
  const first = content.indexOf(quote);
  if (first < 0) {
    return { ok: false, message: '原文证据 quote 在当前正文中找不到；请重新读取原文后再批注' };
  }
  const second = content.indexOf(quote, first + 1);
  if (second >= 0) {
    return {
      ok: false,
      message: `原文证据 quote 在正文中出现多次（至少 ${first} 与 ${second} 处）；请给更长的唯一 quote 或提供 start 偏移（0 开始）`,
    };
  }
  return { ok: true, start: first, end: first + quote.length };
}

/** 接受批注时重新定位原文：优先使用记录的 start；正文被编辑后若 quote 唯一出现则安全重定位。 */
export function locateQuoteForAcceptance(
  content: string,
  annotation: Pick<ReviewAnnotation, 'quote' | 'start'>,
): QuoteLocateResult {
  if (content.slice(annotation.start, annotation.start + annotation.quote.length) === annotation.quote) {
    return { ok: true, start: annotation.start, end: annotation.start + annotation.quote.length };
  }
  const first = content.indexOf(annotation.quote);
  if (first < 0) {
    return { ok: false, message: '原文证据已变化（quote 在当前正文找不到），不能安全应用这条批注；请忽略或重新审稿生成新批注' };
  }
  if (content.indexOf(annotation.quote, first + 1) >= 0) {
    return { ok: false, message: '原文证据出现多次且原偏移已失效，不能安全应用这条批注；请重新审稿生成新批注' };
  }
  return { ok: true, start: first, end: first + annotation.quote.length };
}

/** 1 开始的（行, 列）用于人读展示；offset 为 JS 字符串偏移（0 开始）。 */
export function lineColumnAt(content: string, offset: number): { line: number; column: number } {
  const bounded = Math.max(0, Math.min(offset, content.length));
  const before = content.slice(0, bounded);
  const lastNewline = before.lastIndexOf('\n');
  const line = before.split('\n').length;
  return { line, column: bounded - lastNewline };
}

/**
 * 接受一条批注并替换正文后，平移同一文档中其它待处理批注的偏移：
 * 完全在编辑区间之前不动；从编辑区间末尾及之后开始的整体平移；重叠区间保留原样（后续接受会安全校验失败）。
 */
export function shiftAnnotationsAfterEdit(
  annotations: readonly ReviewAnnotation[],
  edit: { path: string; start: number; end: number; replacementLength: number; acceptedId: string },
): ReviewAnnotation[] {
  const delta = edit.replacementLength - (edit.end - edit.start);
  return annotations.map((annotation) => {
    if (annotation.path !== edit.path || annotation.id === edit.acceptedId || annotation.status !== 'open') {
      return { ...annotation };
    }
    if (annotation.start >= edit.end) {
      return { ...annotation, start: annotation.start + delta, end: annotation.end + delta };
    }
    if (annotation.end <= edit.start) return { ...annotation };
    return { ...annotation };
  });
}

/** 给模型/工具看的单行批注（传 content 时附 1 开始的行列；否则用记录的字符偏移）。 */
export function formatReviewAnnotationLine(annotation: ReviewAnnotation, content?: string): string {
  const position =
    content === undefined
      ? `字符 ${annotation.start}–${annotation.end}`
      : (() => {
          const { line, column } = lineColumnAt(content, annotation.start);
          return `第 ${line} 行第 ${column} 列（字符 ${annotation.start}–${annotation.end}）`;
        })();
  const suggestion = annotation.replacement === '' ? '（删除该片段）' : `“${clip(annotation.replacement, 72)}”`;
  return `- ${annotation.id} [${REVIEW_SEVERITY_LABELS[annotation.severity]}/${REVIEW_TYPE_LABELS[annotation.type]}] ${annotation.path} ${position} · 原文“${clip(annotation.quote, 60)}” → 建议 ${suggestion}${annotation.note === '' ? '' : ` · 说明：${annotation.note}`} · ${REVIEW_STATUS_LABELS[annotation.status]}`;
}
