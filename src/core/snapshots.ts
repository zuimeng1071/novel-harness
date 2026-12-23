import { appendWorkEvent } from './events.js';
import { newId } from './ids.js';
import type { HarnessRepository } from './repository.js';
import type { ChapterSnapshot, StoredDocument } from './types.js';
import { chapterNumberFromPath } from './workspace.js';

export const CHAPTER_SNAPSHOTS_MAX_PER_PATH = 20;
export const SNAPSHOT_DIFF_CONTEXT_LINES = 2;
export const SNAPSHOT_DIFF_MAX_CHARS = 6_000;
export const SNAPSHOT_REASON_MAX_CHARS = 120;

function stringChars(text: string): number {
  return Array.from(text).length;
}

/**
 * 为章节正文留一份快照：最多保留同一路径最近 20 份（最旧自动删除），并追加 chapter_snapshot 事件。
 * 只有 chapters/NNN-*.md 可建快照；正文内容原样保存，不做裁剪。
 */
export async function createChapterSnapshot(
  repo: HarnessRepository,
  input: { workId: string; doc: StoredDocument; reason: string; at?: number },
): Promise<ChapterSnapshot> {
  const chapterNo = chapterNumberFromPath(input.doc.path);
  if (chapterNo === null) throw new Error('只有章节正文文档可以创建正文快照');
  const at = input.at ?? Date.now();
  const reason = Array.from(input.reason.replace(/\s+/g, ' ').trim() || '手动快照')
    .slice(0, SNAPSHOT_REASON_MAX_CHARS)
    .join('');
  const existing = await repo.listChapterSnapshots(input.workId, input.doc.path);
  const createdAt = Math.max(at, (existing[0]?.createdAt ?? 0) + 1);
  const snapshot: ChapterSnapshot = {
    id: newId('snapshot'),
    workId: input.workId,
    path: input.doc.path,
    chapterNo,
    title: input.doc.title,
    content: input.doc.content,
    reason,
    createdAt,
  };
  await repo.putChapterSnapshot(snapshot);
  const allForPath = await repo.listChapterSnapshots(input.workId, snapshot.path);
  for (const stale of allForPath.slice(CHAPTER_SNAPSHOTS_MAX_PER_PATH)) {
    await repo.deleteChapterSnapshot(input.workId, stale.id);
  }
  await appendWorkEvent(repo, {
    workId: input.workId,
    type: 'chapter_snapshot',
    summary: `保存正文快照 ${snapshot.path}（${reason}，${stringChars(snapshot.content)} 字）`,
    data: { snapshotId: snapshot.id, path: snapshot.path, chapterNo, reason },
  });
  return snapshot;
}

export interface SnapshotDiffOptions {
  contextLines?: number;
  maxChars?: number;
}

export interface SnapshotDiffResult {
  text: string;
  added: number;
  removed: number;
  truncated: boolean;
  identical: boolean;
}

interface LineOp {
  type: 'equal' | 'delete' | 'insert';
  text: string;
  oldNo: number;
  newNo: number;
}

function splitLines(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n');
  if (normalized === '') return [];
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

const MAX_LCS_CELLS = 4_000_000;

function buildLineOps(before: readonly string[], after: readonly string[]): LineOp[] {
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const left = before.slice(prefix, before.length - suffix);
  const right = after.slice(prefix, after.length - suffix);
  const middle: Array<{ type: LineOp['type']; text: string }> = [];
  if (left.length * right.length > MAX_LCS_CELLS) {
    for (const line of left) middle.push({ type: 'delete', text: line });
    for (const line of right) middle.push({ type: 'insert', text: line });
  } else if (left.length > 0 || right.length > 0) {
    const n = left.length;
    const m = right.length;
    const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        table[i]![j] =
          left[i] === right[j]
            ? table[i + 1]![j + 1]! + 1
            : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && left[i] === right[j]) {
        middle.push({ type: 'equal', text: left[i]! });
        i += 1;
        j += 1;
      } else if (j < m && (i >= n || table[i]![j + 1]! >= table[i + 1]![j]!)) {
        middle.push({ type: 'insert', text: right[j]! });
        j += 1;
      } else {
        middle.push({ type: 'delete', text: left[i]! });
        i += 1;
      }
    }
  }
  const ops: LineOp[] = [];
  let oldCursor = 1;
  let newCursor = 1;
  const push = (type: LineOp['type'], text: string): void => {
    ops.push({ type, text, oldNo: oldCursor, newNo: newCursor });
    if (type !== 'insert') oldCursor += 1;
    if (type !== 'delete') newCursor += 1;
  };
  for (let index = 0; index < prefix; index += 1) push('equal', before[index]!);
  for (const op of middle) push(op.type, op.text);
  for (let index = before.length - suffix; index < before.length; index += 1) push('equal', before[index]!);
  return ops;
}

/**
 * 行级 unified diff（纯函数）：LCS + 上下文合并；超大文本退化为删除块+新增块。
 * 返回 hunk 文本（不含 ---/+++ 文件头）、增删行数与是否因字符预算截断。
 */
export function diffText(before: string, after: string, options: SnapshotDiffOptions = {}): SnapshotDiffResult {
  const beforeLines = splitLines(before);
  const afterLines = splitLines(after);
  const ops = buildLineOps(beforeLines, afterLines);
  const added = ops.filter((op) => op.type === 'insert').length;
  const removed = ops.filter((op) => op.type === 'delete').length;
  if (added === 0 && removed === 0) {
    return { text: '', added: 0, removed: 0, truncated: false, identical: true };
  }
  const context = Math.max(0, Math.floor(options.contextLines ?? SNAPSHOT_DIFF_CONTEXT_LINES));
  const maxChars = Math.max(200, Math.floor(options.maxChars ?? SNAPSHOT_DIFF_MAX_CHARS));
  const hunks: Array<{ start: number; end: number }> = [];
  ops.forEach((op, index) => {
    if (op.type === 'equal') return;
    const start = Math.max(0, index - context);
    const end = Math.min(ops.length, index + context + 1);
    const previous = hunks[hunks.length - 1];
    if (previous !== undefined && start <= previous.end) previous.end = Math.max(previous.end, end);
    else hunks.push({ start, end });
  });
  const output: string[] = [];
  let usedChars = 0;
  let truncated = false;
  const append = (line: string): boolean => {
    const cost = stringChars(line) + 1;
    if (usedChars + cost > maxChars) {
      truncated = true;
      return false;
    }
    output.push(line);
    usedChars += cost;
    return true;
  };
  for (const hunk of hunks) {
    if (truncated) break;
    const slice = ops.slice(hunk.start, hunk.end);
    const oldCount = slice.filter((op) => op.type !== 'insert').length;
    const newCount = slice.filter((op) => op.type !== 'delete').length;
    const oldStart = slice[0]!.oldNo;
    const newStart = slice[0]!.newNo;
    if (!append(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`)) break;
    for (const op of slice) {
      const prefixChar = op.type === 'equal' ? ' ' : op.type === 'delete' ? '-' : '+';
      if (!append(`${prefixChar}${op.text}`)) break;
    }
  }
  if (truncated) {
    const note = '…（差异过长，已截断；可回滚快照或分段读取原文核对）';
    if (usedChars + stringChars(note) <= maxChars) output.push(note);
  }
  return { text: output.join('\n'), added, removed, truncated, identical: false };
}
