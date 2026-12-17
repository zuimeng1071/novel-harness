import type { Foreshadow, StoredDocument } from './types.js';
import { listChapterDocs } from './workspace.js';

export const FORESHADOW_STATUSES = ['open', 'resolved'] as const;

export const FORESHADOW_STATUS_LABELS: Readonly<Record<Foreshadow['status'], string>> = {
  open: '待回收',
  resolved: '已回收',
};

export const FORESHADOW_CONTENT_MAX_CHARS = 300;
export const FORESHADOW_RESOLUTION_MAX_CHARS = 300;
/** 伏笔埋设后超过这么多章仍未回收，在界面与上下文中标记「久未回收」。 */
export const FORESHADOW_STALE_AFTER_CHAPTERS = 5;

export const FORESHADOW_CONTEXT_MAX_ITEMS = 16;
export const FORESHADOW_CONTEXT_MAX_CHARS = 1_000;
export const FORESHADOW_DIGEST_MAX_CHARS = 3_200;

function stringChars(text: string): number {
  return Array.from(text).length;
}

function cleanOneLine(text: string | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

export type ForeshadowValidation<T> = { ok: true; value: T } | { ok: false; message: string };

export function validateForeshadowContent(raw: string | undefined): ForeshadowValidation<string> {
  const content = cleanOneLine(raw);
  if (content === '') return { ok: false, message: '伏笔内容不能为空：写清埋下了什么（物件、话语、约定、异常等）' };
  if (stringChars(content) > FORESHADOW_CONTENT_MAX_CHARS) {
    return { ok: false, message: `伏笔内容最多 ${FORESHADOW_CONTENT_MAX_CHARS} 字` };
  }
  return { ok: true, value: content };
}

export function validateForeshadowResolution(raw: string | undefined): ForeshadowValidation<string> {
  const resolution = cleanOneLine(raw);
  if (resolution === '') {
    return { ok: false, message: '回收伏笔时必须写 resolution：它如何兑现、在哪个情节/章节回收、留下什么结果' };
  }
  if (stringChars(resolution) > FORESHADOW_RESOLUTION_MAX_CHARS) {
    return { ok: false, message: `回收说明最多 ${FORESHADOW_RESOLUTION_MAX_CHARS} 字` };
  }
  return { ok: true, value: resolution };
}

export function validateChapterNo(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isInteger(value) || value < 1 || value > 9999) return null;
  return value;
}

/** 最新章节号：从作品里的 chapters/NNN-*.md 文档推导；没有章节时返回 0。 */
export function latestChapterFromDocuments(documents: readonly StoredDocument[]): number {
  return listChapterDocs(documents).reduce((latest, item) => Math.max(latest, item.no), 0);
}

export function isForeshadowStale(foreshadow: Foreshadow, latestChapter: number): boolean {
  if (foreshadow.status !== 'open' || foreshadow.plantedChapter === null) return false;
  if (!Number.isInteger(latestChapter) || latestChapter <= 0) return false;
  return latestChapter - foreshadow.plantedChapter >= FORESHADOW_STALE_AFTER_CHAPTERS;
}

export function formatForeshadowLine(foreshadow: Foreshadow, latestChapter?: number): string {
  const statusLabel = FORESHADOW_STATUS_LABELS[foreshadow.status];
  const planted = foreshadow.plantedChapter === null ? '埋设章未知' : `埋设第 ${foreshadow.plantedChapter} 章`;
  if (foreshadow.status === 'resolved') {
    const resolved = foreshadow.resolvedChapter === null ? '回收章未知' : `回收于第 ${foreshadow.resolvedChapter} 章`;
    const resolution = foreshadow.resolution === '' ? '（未写回收说明）' : foreshadow.resolution;
    return `- [${statusLabel}] ${foreshadow.id}（${planted}，${resolved}）：${foreshadow.content} → 回收：${resolution}`;
  }
  const source =
    foreshadow.plantedChapter === null ? '（手工记录）' : `（${planted}${latestChapter !== undefined && isForeshadowStale(foreshadow, latestChapter) ? '，久未回收' : ''}）`;
  return `- [${statusLabel}] ${foreshadow.id}${source}：${foreshadow.content}`;
}

/** 每轮 turn context 的未回收伏笔索引（已回收项不重复占用注意力）。 */
export function renderOpenForeshadows(
  foreshadows: readonly Foreshadow[],
  latestChapter: number,
  options: { maxItems?: number; maxChars?: number } = {},
): string {
  const open = foreshadows
    .filter((item) => item.status === 'open')
    .sort(
      (left, right) =>
        (left.plantedChapter ?? Number.MAX_SAFE_INTEGER) - (right.plantedChapter ?? Number.MAX_SAFE_INTEGER) ||
        left.createdAt - right.createdAt ||
        left.id.localeCompare(right.id),
    );
  if (open.length === 0) return '';
  const maxItems = options.maxItems ?? FORESHADOW_CONTEXT_MAX_ITEMS;
  const maxChars = options.maxChars ?? FORESHADOW_CONTEXT_MAX_CHARS;
  const lines = ['<foreshadows>', '尚未回收的伏笔索引（写章时记得推进或回收，别提前揭晓，也别无故遗忘）：'];
  let used = 0;
  let taken = 0;
  for (const item of open) {
    if (taken >= maxItems) break;
    const line = formatForeshadowLine(item, latestChapter);
    const cost = stringChars(line) + 1;
    if (taken > 0 && used + cost > maxChars) break;
    lines.push(line);
    used += cost;
    taken += 1;
  }
  const remaining = open.length - taken;
  if (remaining > 0) lines.push(`- ……还有 ${remaining} 条未回收伏笔，可用 list_foreshadows 查看`);
  lines.push(
    '新埋伏笔先确保真的写进正文，再用 save_foreshadow 记录（plantedChapter 写当前章号）；回收/兑现后用 resolve_foreshadow 写明结果，不要只在对话里口头说回收。',
    '</foreshadows>',
  );
  return lines.join('\n');
}

/** 给 get_story_context 的完整伏笔摘要（未回收全部优先 + 最近回收的若干条）。 */
export function renderForeshadowDigest(
  foreshadows: readonly Foreshadow[],
  latestChapter: number,
  maxChars = FORESHADOW_DIGEST_MAX_CHARS,
): string {
  if (foreshadows.length === 0) return '';
  const open = foreshadows
    .filter((item) => item.status === 'open')
    .sort(
      (left, right) =>
        (left.plantedChapter ?? Number.MAX_SAFE_INTEGER) - (right.plantedChapter ?? Number.MAX_SAFE_INTEGER) ||
        left.createdAt - right.createdAt ||
        left.id.localeCompare(right.id),
    );
  const resolved = foreshadows
    .filter((item) => item.status === 'resolved')
    .sort((left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id))
    .slice(0, 12);
  const lines = [`## 伏笔看板（待回收 ${open.length} 条，已回收 ${foreshadows.filter((item) => item.status === 'resolved').length} 条）`];
  let used = 0;
  if (open.length === 0) {
    lines.push('当前没有待回收伏笔。');
  } else {
    lines.push('待回收：');
    for (const item of open) {
      const line = formatForeshadowLine(item, latestChapter);
      const cost = stringChars(line) + 1;
      if (used + cost > maxChars) {
        lines.push('（还有未列出的待回收伏笔，可用 list_foreshadows 查看）');
        break;
      }
      lines.push(line);
      used += cost;
    }
  }
  if (resolved.length > 0 && used < maxChars) {
    lines.push('最近已回收：');
    for (const item of resolved) {
      const line = formatForeshadowLine(item, latestChapter);
      if (used + stringChars(line) + 1 > maxChars) break;
      lines.push(line);
      used += stringChars(line) + 1;
    }
  }
  return lines.join('\n');
}
