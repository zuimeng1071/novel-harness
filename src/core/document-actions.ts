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

/** 文档编辑/删除操作的结果：失败时 message 是给模型的可读原因，且不修改任何数据。 */
export interface DocumentActionResult {
  ok: boolean;
  message: string;
  snapshotId?: string;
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
  doc: StoredDocument,
  path: string,
  before: number,
  after: number,
  nextContent: string,
  now: number,
): Promise<string> {
  const chapterNo = chapterNumberFromPath(path);
  let snapshotNote = '';
  if (chapterNo !== null) {
    const snapshot = await createChapterSnapshot(repo, {
      workId,
      doc,
      reason: '局部编辑前自动快照',
      at: now,
    });
    snapshotNote = `；修改前旧稿已自动保存为快照 ${snapshot.id}（可回滚）`;
  }
  await repo.putDocument({ ...doc, content: nextContent, updatedAt: now });
  if (chapterNo === null) {
    await appendWorkEvent(repo, {
      workId,
      type: 'document_edited',
      summary: `编辑文档 ${path}（${doc.title}）：${before}→${after} 字`,
      data: { path, title: doc.title, charsBefore: before, charsAfter: after },
    });
  }
  return `已编辑 ${path}（${doc.title}）：字数 ${before}→${after}${snapshotNote}。`;
}

/**
 * 对当前作品的文档做精确原文替换：oldText 非空且在原文中恰好出现一次才执行。
 * 章节正文修改前自动留快照；其它文档写 document_edited 事件。不修改任何数据时返回 ok:false。
 */
export async function editDocumentText(
  repo: HarnessRepository,
  workId: string,
  input: EditDocumentInput,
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
  const message = await persistEdit(repo, workId, doc, path, before, after, nextContent, Date.now());
  return { ok: true, message };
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
