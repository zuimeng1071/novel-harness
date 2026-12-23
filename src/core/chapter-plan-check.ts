import { isForeshadowStale } from './foreshadows.js';
import type { Foreshadow, MemoryBlock } from './types.js';

export type ChapterPlanConflictCode =
  | 'item_quantity'
  | 'foreshadow_missing'
  | 'foreshadow_future'
  | 'foreshadow_resolved'
  | 'foreshadow_unplanted'
  | 'foreshadow_stale';

export const CHAPTER_PLAN_CONFLICT_LABELS: Readonly<Record<ChapterPlanConflictCode, string>> = {
  item_quantity: '物品数量',
  foreshadow_missing: '伏笔未登记',
  foreshadow_future: '伏笔尚未埋设',
  foreshadow_resolved: '伏笔已回收',
  foreshadow_unplanted: '伏笔缺埋设章',
  foreshadow_stale: '久未回收',
};

export interface ChapterPlanConflict {
  code: ChapterPlanConflictCode;
  message: string;
}

export interface ChapterPlanCheckResult {
  conflicts: ChapterPlanConflict[];
  /** 已纳入校验的长期记忆块数（来源章 < 目标章）。 */
  checkedMemoryBlocks: number;
  /** 因来源章 ≥ 目标章而未纳入的未来记忆数。 */
  ignoredFutureMemoryBlocks: number;
  checkedForeshadows: number;
}

const QUANTITY_KEY_PATTERN = /数量|数目|库存|剩余|余额|个数/;
/** 物品数量后面常见的量词；用于把「12颗筑基丹」与「第 3 章」区分开。 */
const MEASURE_CHARS = '颗枚瓶个件张本份块只条把柄粒袋斤两钱套副支根张份';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function numericValue(content: string): number | null {
  const match = /-?\d+(?:\.\d+)?/.exec(content.replace(/[,，]/g, ''));
  if (match === null) return null;
  const value = Number(match[0]);
  return Number.isFinite(value) ? value : null;
}

function sameNumber(left: number, right: number): boolean {
  return Math.abs(left - right) < 1e-9;
}

function quantityMatches(planText: string, subject: string): number[] {
  const escaped = escapeRegExp(subject);
  const measure = `[${MEASURE_CHARS}]`;
  const patterns = [
    // 不在逗号/句号/分号/换行处跨过另一个对象，避免把「筑基丹，灵石还剩 50 块」算到筑基丹头上。
    new RegExp(`${escaped}[^0-9，。；！？\\n]{0,6}(\\d+)\\s*${measure}`, 'g'),
    new RegExp(`(\\d+)\\s*${measure}\\s*${escaped}`, 'g'),
    new RegExp(`${escaped}\\s*[：:]\\s*(\\d+)`, 'g'),
  ];
  const found: number[] = [];
  for (const pattern of patterns) {
    for (const match of planText.matchAll(pattern)) {
      const value = Number(match[1]);
      if (Number.isFinite(value)) found.push(value);
    }
  }
  return found;
}

function checkItemQuantities(
  chapterNo: number,
  planText: string,
  knownBlocks: readonly MemoryBlock[],
): ChapterPlanConflict[] {
  const latest = new Map<string, MemoryBlock>();
  const candidates = knownBlocks
    .filter(
      (block) =>
        block.section === 'item' &&
        block.key !== undefined &&
        QUANTITY_KEY_PATTERN.test(block.key) &&
        numericValue(block.content) !== null,
    )
    .sort(
      (left, right) =>
        right.sourceChapter - left.sourceChapter ||
        right.createdAt - left.createdAt ||
        left.id.localeCompare(right.id),
    );
  for (const block of candidates) {
    if (!latest.has(block.subject)) latest.set(block.subject, block);
  }
  const conflicts: ChapterPlanConflict[] = [];
  for (const [subject, block] of latest) {
    if (!planText.includes(subject)) continue;
    const expected = numericValue(block.content);
    if (expected === null) continue;
    const written = quantityMatches(planText, subject);
    if (written.length === 0) continue;
    const differing = [...new Set(written.filter((value) => !sameNumber(value, expected)))];
    if (differing.length === 0) continue;
    conflicts.push({
      code: 'item_quantity',
      message: `物品数量与既定记忆不符：《${subject}》截至第 ${chapterNo - 1} 章应为 ${expected}（记忆块 ${block.id}，来源第 ${block.sourceChapter} 章），章纲写到 ${differing.join('、')}。请先核对章纲/记忆，不要静默改旧记忆或正文。`,
    });
  }
  return conflicts;
}

function findForeshadow(ref: string, foreshadows: readonly Foreshadow[]): Foreshadow | undefined {
  return (
    foreshadows.find((item) => item.id === ref) ??
    foreshadows.find((item) => item.content.includes(ref))
  );
}

/** 从自由章纲文字里识别显式的 foreshadow_… id（未保存契约时可自动纳入伏笔检查）。 */
export function extractForeshadowRefs(text: string): string[] {
  const refs: string[] = [];
  for (const match of text.matchAll(/foreshadow_[A-Za-z0-9_-]+/g)) {
    if (!refs.includes(match[0])) refs.push(match[0]);
  }
  return refs;
}

function checkForeshadows(
  chapterNo: number,
  foreshadows: readonly Foreshadow[],
  refs: readonly string[],
): ChapterPlanConflict[] {
  const conflicts: ChapterPlanConflict[] = [];
  const checked = new Set<string>();
  for (const rawRef of refs) {
    const ref = rawRef.trim();
    if (ref === '') continue;
    const item = findForeshadow(ref, foreshadows);
    if (item === undefined) {
      const missingKey = `missing:${ref}`;
      if (checked.has(missingKey)) continue;
      checked.add(missingKey);
      conflicts.push({
        code: 'foreshadow_missing',
        message: `关联伏笔「${ref}」在伏笔看板中找不到；若是新伏笔，正文真的埋下后再用 save_foreshadow 登记。`,
      });
      continue;
    }
    const foundKey = `id:${item.id}`;
    if (checked.has(foundKey)) continue;
    checked.add(foundKey);
    if (item.status === 'resolved' && item.resolvedChapter !== null && item.resolvedChapter < chapterNo) {
      conflicts.push({
        code: 'foreshadow_resolved',
        message: `伏笔 ${item.id} 已在第 ${item.resolvedChapter} 章回收，不能在第 ${chapterNo} 章再当作未回收伏笔处理（若是回忆/提及请确认不矛盾）。`,
      });
    }
    if (item.plantedChapter === null) {
      conflicts.push({
        code: 'foreshadow_unplanted',
        message: `伏笔 ${item.id} 还没登记埋设章；确认正文确实埋下后再当关联伏笔使用（可在 save_foreshadow 补 plantedChapter）。`,
      });
    } else if (item.plantedChapter > chapterNo) {
      conflicts.push({
        code: 'foreshadow_future',
        message: `伏笔 ${item.id} 登记为第 ${item.plantedChapter} 章埋设，晚于当前第 ${chapterNo} 章，不能提前埋设/回收。`,
      });
    } else if (item.status === 'open' && isForeshadowStale(item, chapterNo)) {
      conflicts.push({
        code: 'foreshadow_stale',
        message: `伏笔 ${item.id} 自第 ${item.plantedChapter} 章埋设已超过 ${chapterNo - item.plantedChapter} 章未回收，请考虑在本章推进或回收（久未回收风险）。`,
      });
    }
  }
  return conflicts;
}

/**
 * 写前机械校验（纯函数、只读）：物品数量类记忆 vs 章纲里的「数字+量词+物品」，
 * 以及关联伏笔的埋设/回收状态。只覆盖确定性规则，不判断语义、动机、时间线与文风。
 * 不修改任何章纲、正文或记忆。
 */
export function checkChapterPlan(input: {
  chapterNo: number;
  planText: string;
  memoryBlocks: readonly MemoryBlock[];
  foreshadows: readonly Foreshadow[];
  foreshadowRefs?: readonly string[];
}): ChapterPlanCheckResult {
  const known = input.memoryBlocks.filter((block) => block.sourceChapter < input.chapterNo);
  const ignored = input.memoryBlocks.length - known.length;
  const refs = [
    ...new Set([
      ...(input.foreshadowRefs ?? []).map((ref) => ref.trim()).filter((ref) => ref !== ''),
      ...extractForeshadowRefs(input.planText),
    ]),
  ];
  const conflicts = [
    ...checkItemQuantities(input.chapterNo, input.planText, known),
    ...checkForeshadows(input.chapterNo, input.foreshadows, refs),
  ];
  return {
    conflicts,
    checkedMemoryBlocks: known.length,
    ignoredFutureMemoryBlocks: ignored,
    checkedForeshadows: refs.length,
  };
}
