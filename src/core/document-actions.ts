import { appendWorkEvent } from './events.js';
import type { HarnessRepository } from './repository.js';
import { createChapterSnapshot } from './snapshots.js';
import type { StoredDocument } from './types.js';
import { chapterNumberFromPath, countChars, normalizeDocumentPath } from './workspace.js';

export interface EditDocumentInput {
  path: string;
  oldText: string;
  newText: string;
}

/**
 * 一次运行内的文档观察表：键为（作品 id + 文档路径），值为本轮 read_document
 * 读到的 updatedAt。只在内存里，随本轮运行结束一起丢弃。
 */
export type DocumentObservations = Map<string, number>;

/** 读到文档后版本已变时的统一拒绝文案（聊天里可直接展示给作者/模型）。 */
export const DOCUMENT_STALE_REFUSAL_TEXT = '文档已被其他会话更新，请重新读取后再改';

/** 观察表键：作品 id 与路径用 NUL 分隔，避免拼接口径产生歧义。 */
export function documentObservationKey(workId: string, path: string): string {
  return `${workId}\u0000${path}`;
}

/** 登记本轮读到/写到的一份文档版本（read_document 成功或代理写入成功后调用）。 */
export function observeDocument(
  observations: DocumentObservations,
  workId: string,
  document: Pick<StoredDocument, 'path' | 'updatedAt'>,
): void {
  observations.set(documentObservationKey(workId, document.path), document.updatedAt);
}

/** 本轮读到过的版本；本轮没读过返回 undefined。 */
export function observedDocumentUpdatedAt(
  observations: DocumentObservations,
  workId: string,
  path: string,
): number | undefined {
  return observations.get(documentObservationKey(workId, path));
}

/** 已有文档本轮未读就改的拒绝文案：明确告诉模型先 read_document。 */
export function unreadDocumentRefusal(path: string): string {
  return `无法写入 ${path}：本轮还没有用 read_document 读取过这份已有文档。请先 read_document 读取并核对原文后再修改，不要直接覆盖已有文档。`;
}

/** 读后文档版本变化（或其他会话抢先创建）的拒绝文案。 */
export function staleDocumentRefusal(path: string): string {
  return `无法写入 ${path}：${DOCUMENT_STALE_REFUSAL_TEXT}（先用 read_document 重新读取最新内容，再基于最新内容修改）。`;
}

/** 文档编辑/删除操作的结果：失败时 message 是给模型的可读原因，且不修改任何数据。 */
export interface DocumentActionResult {
  ok: boolean;
  message: string;
  snapshotId?: string;
  /** 条件写成功时实际写入的文档（updatedAt 已规范化）。 */
  document?: StoredDocument;
}

/** 写入闸门预检结果：放行时 current 为写入那一刻的当前文档（新建为 null）。 */
export interface DocumentWriteCheck {
  ok: boolean;
  message: string;
  current: StoredDocument | null;
}

/**
 * 文档写入闸门预检（只读）：已有文档本轮必须用 read_document 读过，且读到的
 * updatedAt 仍等于当前版本；新建不存在的文档直接放行。不修改任何数据。
 */
export async function checkDocumentWrite(
  repo: HarnessRepository,
  workId: string,
  observations: DocumentObservations,
  path: string,
): Promise<DocumentWriteCheck> {
  const current = await repo.getDocument(workId, path);
  if (current === null) return { ok: true, message: '', current: null };
  const observed = observedDocumentUpdatedAt(observations, workId, path);
  if (observed === undefined) {
    return { ok: false, message: unreadDocumentRefusal(path), current };
  }
  if (observed !== current.updatedAt) {
    return { ok: false, message: staleDocumentRefusal(path), current };
  }
  return { ok: true, message: '', current };
}

/**
 * 所有代理写文档动作的唯一出口：先过观察表闸门，再用仓储的原子条件写落库，
 * 成功后把观察表更新为新版本（同一轮连续编辑不必反复重读）。
 * beforeWrite 在闸门放行、写入之前调用（用于自动快照），参数是写入那一刻的当前文档。
 * 条件写冲突（预检后又被别的会话抢先）时不覆盖，返回陈旧/未读拒绝文案。
 */
export async function writeDocumentGuarded(
  repo: HarnessRepository,
  workId: string,
  observations: DocumentObservations,
  next: StoredDocument,
  beforeWrite?: (existing: StoredDocument | null) => Promise<void>,
): Promise<DocumentActionResult> {
  const path = next.path;
  const checked = await checkDocumentWrite(repo, workId, observations, path);
  if (!checked.ok) return { ok: false, message: checked.message };
  const current = checked.current;
  // 版本单调递增：同一毫秒内的两次写入也能区分，避免 updatedAt 撞车放过陈旧写。
  const writeUpdatedAt = Math.max(next.updatedAt, (current?.updatedAt ?? 0) + 1);
  const document: StoredDocument = { ...next, updatedAt: writeUpdatedAt };
  await beforeWrite?.(current);
  const written =
    current === null
      ? await repo.createDocumentIfAbsent(document)
      : await repo.replaceDocumentIfUnchanged(document, current.updatedAt);
  if (!written.ok) {
    const message = observedDocumentUpdatedAt(observations, workId, path) === undefined
      ? unreadDocumentRefusal(path)
      : staleDocumentRefusal(path);
    return { ok: false, message };
  }
  observeDocument(observations, workId, document);
  return { ok: true, message: '', document };
}

function normalizePathForAction(pathInput: unknown, verb: string): { ok: true; path: string } | { ok: false; message: string } {
  try {
    return { ok: true, path: normalizeDocumentPath(String(pathInput ?? '')) };
  } catch (error) {
    return { ok: false, message: `无法${verb}：${error instanceof Error ? error.message : String(error)}` };
  }
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const index = haystack.indexOf(needle, from);
    if (index < 0) break;
    count += 1;
    if (count > 1) break;
    // 用 +1 而不是 +needle.length：像 "aba" 在 "ababa" 中的重叠出现也算多次，必须拒绝。
    from = index + 1;
  }
  return count;
}

async function persistEdit(
  repo: HarnessRepository,
  workId: string,
  observations: DocumentObservations,
  doc: StoredDocument,
  path: string,
  before: number,
  after: number,
  nextContent: string,
  now: number,
): Promise<DocumentActionResult> {
  const chapterNo = chapterNumberFromPath(path);
  let snapshotNote = '';
  const written = await writeDocumentGuarded(
    repo,
    workId,
    observations,
    { ...doc, content: nextContent, updatedAt: now },
    async (current) => {
      if (chapterNo === null || current === null) return;
      const snapshot = await createChapterSnapshot(repo, {
        workId,
        doc: current,
        reason: '局部编辑前自动快照',
        at: now,
      });
      snapshotNote = `；修改前旧稿已自动保存为快照 ${snapshot.id}（可回滚）`;
    },
  );
  if (!written.ok) return { ok: false, message: written.message };
  if (chapterNo === null) {
    await appendWorkEvent(repo, {
      workId,
      type: 'document_edited',
      summary: `编辑文档 ${path}（${doc.title}）：${before}→${after} 字`,
      data: { path, title: doc.title, charsBefore: before, charsAfter: after },
    });
  }
  return { ok: true, message: `已编辑 ${path}（${doc.title}）：字数 ${before}→${after}${snapshotNote}。` };
}

/**
 * 对当前作品的文档做精确原文替换：oldText 非空且在原文中恰好出现一次才执行。
 * 已有文档本轮必须先用 read_document 读过（见 checkDocumentWrite）；章节正文修改前
 * 自动留快照；其它文档写 document_edited 事件。不修改任何数据时返回 ok:false。
 */
export async function editDocumentText(
  repo: HarnessRepository,
  workId: string,
  input: EditDocumentInput,
  observations: DocumentObservations,
): Promise<DocumentActionResult> {
  const normalized = normalizePathForAction(input.path, '编辑');
  if (!normalized.ok) return normalized;
  const path = normalized.path;
  if (typeof input.oldText !== 'string' || input.oldText.trim() === '') {
    return { ok: false, message: '无法编辑：oldText 不能为空；请先用 read_document 读取原文，再复制要修改的原文片段。' };
  }
  if (typeof input.newText !== 'string') {
    return { ok: false, message: '无法编辑：newText 必须是文本（可传空字符串表示删除该片段）。' };
  }
  const doc = await repo.getDocument(workId, path);
  if (doc === null) {
    return { ok: false, message: `无法编辑：找不到文档 ${path}。请先用 list_documents 查看当前作品的可用文档。` };
  }
  const observed = observedDocumentUpdatedAt(observations, workId, path);
  if (observed === undefined) {
    return { ok: false, message: unreadDocumentRefusal(path) };
  }
  if (observed !== doc.updatedAt) {
    return { ok: false, message: staleDocumentRefusal(path) };
  }
  const occurrences = countOccurrences(doc.content, input.oldText);
  if (occurrences === 0) {
    return {
      ok: false,
      message: `无法编辑：在当前文档 ${path} 中找不到 oldText 指定的原文。请先用 read_document 读取原文（可带 offset/limit），核对空白与换行后重新提供要替换的原文。`,
    };
  }
  if (occurrences > 1) {
    return {
      ok: false,
      message: `无法编辑：oldText 在当前文档 ${path} 中出现了多次（至少 2 次），无法确定要改哪一处，文档未被修改。请先用 read_document 查看，并给出更长、只出现一次的上下文。`,
    };
  }
  if (input.newText === input.oldText) {
    return { ok: true, message: `未修改：newText 与 oldText 相同，文档 ${path} 保持原样。` };
  }
  const index = doc.content.indexOf(input.oldText);
  const nextContent =
    doc.content.slice(0, index) + input.newText + doc.content.slice(index + input.oldText.length);
  if (nextContent.trim() === '') {
    return {
      ok: false,
      message: '无法编辑：替换后整篇文档为空。如需删除整个文档，请先确认后改用 delete_document；文档未被修改。',
    };
  }
  const before = countChars(doc.content);
  const after = countChars(nextContent);
  return persistEdit(repo, workId, observations, doc, path, before, after, nextContent, Date.now());
}

/**
 * 删除当前作品的一份文档：章节正文删除前留快照（内容为空不建无意义快照），
 * 清理该路径下全部审稿批注；非章节文档写 document_deleted 事件。不存在时返回 ok:false。
 */
export async function deleteDocumentByPath(
  repo: HarnessRepository,
  workId: string,
  pathInput: string,
): Promise<DocumentActionResult> {
  const normalized = normalizePathForAction(pathInput, '删除');
  if (!normalized.ok) return normalized;
  const path = normalized.path;
  const doc = await repo.getDocument(workId, path);
  if (doc === null) {
    return { ok: false, message: `无法删除：找不到文档 ${path}。请先用 list_documents 查看当前作品的可用文档。` };
  }
  const chapterNo = chapterNumberFromPath(path);
  const chars = countChars(doc.content);
  const now = Date.now();
  let snapshotId: string | undefined;
  if (chapterNo !== null && doc.content.trim() !== '') {
    const snapshot = await createChapterSnapshot(repo, {
      workId,
      doc,
      reason: '删除章节前自动快照',
      at: now,
    });
    snapshotId = snapshot.id;
  }
  await repo.deleteDocument(workId, path);
  const annotationsRemoved = await repo.deleteReviewAnnotationsForPath(workId, path);
  if (chapterNo === null) {
    await appendWorkEvent(repo, {
      workId,
      type: 'document_deleted',
      summary: `删除文档 ${path}（${doc.title}，${chars} 字${annotationsRemoved > 0 ? `，清理批注 ${annotationsRemoved} 条` : ''}）`,
      data: { path, title: doc.title, chars, annotationsRemoved },
    });
  }
  const snapshotNote = snapshotId === undefined ? '' : `；删除前已自动留快照 ${snapshotId}（可回滚）`;
  const annotationNote = annotationsRemoved === 0 ? '' : `；已清理该路径审稿批注 ${annotationsRemoved} 条`;
  return {
    ok: true,
    snapshotId,
    message: `已删除文档 ${path}（${doc.title}，${chars} 字）${snapshotNote}${annotationNote}。`,
  };
}
