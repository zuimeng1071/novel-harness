import type { HarnessRepository } from './repository.js';
import { createChapterSnapshot } from './snapshots.js';
import { appendWorkEvent } from './events.js';
import { listChapterDocs } from './workspace.js';
import type { StoredDocument } from './types.js';

export interface RollbackOutcome {
  ok: boolean;
  message: string;
  safetySnapshotIds: string[];
}

/** 把章节回滚到指定快照；不同于快照时先保留「回滚前自动快照」以便撤销。工具与作者面板共用逻辑。 */
export async function rollbackChapterSnapshot(
  repo: HarnessRepository,
  workId: string,
  snapshotId: string,
  now = Date.now(),
): Promise<RollbackOutcome> {
  const snapshot = await repo.getChapterSnapshot(workId, snapshotId.trim());
  if (snapshot === null) {
    return {
      ok: false,
      message: `无法回滚：当前作品找不到快照 ${snapshotId.trim()}；先用 list_chapter_snapshots 查看可用快照 id。`,
      safetySnapshotIds: [],
    };
  }
  const docs = await repo.listDocuments(workId);
  const currentChapters = listChapterDocs(docs).filter((item) => item.no === snapshot.chapterNo);
  const safetySnapshotIds: string[] = [];
  for (const current of currentChapters) {
    if (current.doc.path !== snapshot.path || current.doc.content !== snapshot.content) {
      const safety = await createChapterSnapshot(repo, {
        workId,
        doc: current.doc,
        reason: '回滚前自动快照',
        at: now,
      });
      safetySnapshotIds.push(safety.id);
    }
  }
  for (const current of currentChapters) {
    if (current.doc.path !== snapshot.path) await repo.deleteDocument(workId, current.doc.path);
  }
  const existing =
    currentChapters.find((item) => item.doc.path === snapshot.path)?.doc ??
    currentChapters[0]?.doc ??
    null;
  const restored: StoredDocument = {
    workspaceId: workId,
    path: snapshot.path,
    title: snapshot.title,
    content: snapshot.content,
    createdAt: existing?.createdAt ?? snapshot.createdAt,
    updatedAt: now,
  };
  await repo.putDocument(restored);
  await appendWorkEvent(repo, {
    workId,
    type: 'chapter_rollback',
    summary: `回滚 ${snapshot.path} 到快照 ${snapshot.id}（原因：${snapshot.reason}）`,
    data: {
      snapshotId: snapshot.id,
      previousSnapshotIds: safetySnapshotIds.join(','),
      path: snapshot.path,
      chapterNo: snapshot.chapterNo,
    },
  });
  const restoredTitle = snapshot.title.replace(/^第\s*\d+\s*章\s*/, '');
  return {
    ok: true,
    safetySnapshotIds,
    message: `已回滚 ${snapshot.path}（第 ${snapshot.chapterNo} 章《${restoredTitle}》，${Array.from(snapshot.content).length} 字）到快照 ${snapshot.id}（原因：${snapshot.reason}）。${safetySnapshotIds.length === 0 ? '当前稿与快照内容一致，无需另存回滚前快照。' : `回滚前的当前稿已自动保存为快照 ${safetySnapshotIds.join('、')}，可用 rollback_chapter(snapshotId="${safetySnapshotIds[safetySnapshotIds.length - 1]!}") 再次回滚撤销。`}`,
  };
}
