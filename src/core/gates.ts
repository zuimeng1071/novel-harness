import type { HarnessRepository } from './repository.js';
import type { Session } from './types.js';
import { listChapterDocs } from './workspace.js';

export interface ChapterLedgerStatus {
  found: boolean;
  ok: boolean;
  chapterNo: number;
  path: string | null;
  chapterUpdatedAt: number | null;
  /** 来源章为该章、且在本章最后保存之后（含同一时刻）记录的长期记忆块数量。 */
  memoryBlockCount: number;
  /** memory/continuity.md 是否存在非空内容，且更新时间不早于本章最后保存。 */
  continuityUpdated: boolean;
}

/**
 * 检查某一章的账本证据：长期记忆块（sourceChapter=该章、createdAt≥章文档 updatedAt）
 * 或 memory/continuity.md（非空且 updatedAt≥章文档 updatedAt）。只读，不修改任何数据。
 */
export async function checkChapterLedger(
  repo: HarnessRepository,
  workId: string,
  chapterNo: number,
): Promise<ChapterLedgerStatus> {
  const docs = await repo.listDocuments(workId);
  const doc = listChapterDocs(docs).find((item) => item.no === chapterNo)?.doc ?? null;
  if (doc === null) {
    return {
      found: false,
      ok: false,
      chapterNo,
      path: null,
      chapterUpdatedAt: null,
      memoryBlockCount: 0,
      continuityUpdated: false,
    };
  }
  const blocks = await repo.listMemoryBlocks(workId);
  const freshBlocks = blocks.filter(
    (block) => block.sourceChapter === chapterNo && block.createdAt >= doc.updatedAt,
  );
  const continuity = await repo.getDocument(workId, 'memory/continuity.md');
  const continuityUpdated =
    continuity !== null && continuity.content.trim() !== '' && continuity.updatedAt >= doc.updatedAt;
  return {
    found: true,
    ok: freshBlocks.length > 0 || continuityUpdated,
    chapterNo,
    path: doc.path,
    chapterUpdatedAt: doc.updatedAt,
    memoryBlockCount: freshBlocks.length,
    continuityUpdated,
  };
}

export interface GoalCompletionEvidence {
  ok: boolean;
  reasons: string[];
  latestChapterNo: number | null;
  ledger: ChapterLedgerStatus | null;
  openHighAnnotations: number;
}

/**
 * goal 完成前的硬证据检查：未绑定作品或没有章节时无写作证据要求；
 * 有章节时要求最新章账本已更新、且没有待处理的高严重度审稿批注。只读、fail-closed。
 */
export async function checkGoalCompletionEvidence(
  repo: HarnessRepository,
  session: Pick<Session, 'workspaceId'>,
): Promise<GoalCompletionEvidence> {
  if (session.workspaceId === null) {
    return { ok: true, reasons: [], latestChapterNo: null, ledger: null, openHighAnnotations: 0 };
  }
  const workId = session.workspaceId;
  const docs = await repo.listDocuments(workId);
  const chapters = listChapterDocs(docs);
  if (chapters.length === 0) {
    return { ok: true, reasons: [], latestChapterNo: null, ledger: null, openHighAnnotations: 0 };
  }
  const latest = chapters.reduce((max, item) => (item.no > max.no ? item : max));
  const ledger = await checkChapterLedger(repo, workId, latest.no);
  const reasons: string[] = [];
  if (!ledger.ok) {
    reasons.push(
      `最新第 ${latest.no} 章（${latest.doc.path}）写完后还没有更新账本：请补记来源第 ${latest.no} 章的长期记忆（record_story_memory / write_chapter 的 memoryUpdates），或更新 memory/continuity.md，再标记完成`,
    );
  }
  const annotations = await repo.listReviewAnnotations(workId);
  const openHigh = annotations.filter((item) => item.status === 'open' && item.severity === 'high').length;
  if (openHigh > 0) {
    reasons.push(`还有 ${openHigh} 条高严重度审稿批注待处理：请逐条接受或忽略后再标记完成`);
  }
  return {
    ok: reasons.length === 0,
    reasons,
    latestChapterNo: latest.no,
    ledger,
    openHighAnnotations: openHigh,
  };
}
