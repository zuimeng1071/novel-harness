import type { HarnessRepository } from './repository.js';
import {
  locateQuoteForAcceptance,
  REVIEW_SEVERITY_LABELS,
  REVIEW_STATUS_LABELS,
  REVIEW_TYPE_LABELS,
  shiftAnnotationsAfterEdit,
} from './review.js';
import { createChapterSnapshot } from './snapshots.js';
import { appendWorkEvent } from './events.js';
import { countChars } from './workspace.js';
import type { ReviewAnnotation, StoredDocument } from './types.js';
import {
  observedDocumentUpdatedAt,
  staleDocumentRefusal,
  unreadDocumentRefusal,
  writeDocumentGuarded,
  type DocumentObservations,
} from './document-actions.js';

function shortPreview(text: string, maxChars: number): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  return chars.length <= maxChars ? chars.join('') : `${chars.slice(0, maxChars).join('')}…`;
}

export interface ReviewActionOutcome {
  ok: boolean;
  message: string;
  annotation?: ReviewAnnotation;
  snapshotId?: string;
}

/**
 * 接受一条待处理审稿批注：重新定位原文证据、必要时快照、替换正文并平移同文档其他批注。工具与作者面板共用。
 * 传入 observations 表示代理路径：改写正文前必须过本轮“先读后写 + 陈旧拒写”闸门；
 * 作者在面板手动接受（不传 observations）不走该闸门，保持原有行为。
 */
export async function acceptReviewAnnotation(
  repo: HarnessRepository,
  workId: string,
  annotationId: string,
  now = Date.now(),
  observations?: DocumentObservations,
): Promise<ReviewActionOutcome> {
  const id = annotationId.trim();
  const annotation = await repo.getReviewAnnotation(workId, id);
  if (annotation === null) {
    return { ok: false, message: `无法接受：找不到审稿批注 ${id}（可先用 list_review_annotations 查看）` };
  }
  if (annotation.status !== 'open') {
    return { ok: false, message: `无法接受：批注 ${id} 已是「${REVIEW_STATUS_LABELS[annotation.status]}」状态，只能处理待处理批注` };
  }
  const current = await repo.getDocument(workId, annotation.path);
  if (current === null) return { ok: false, message: `无法接受：批注所在文档 ${annotation.path} 已不存在` };
  if (observations !== undefined) {
    const observed = observedDocumentUpdatedAt(observations, workId, annotation.path);
    if (observed === undefined) return { ok: false, message: unreadDocumentRefusal(annotation.path) };
    if (observed !== current.updatedAt) return { ok: false, message: staleDocumentRefusal(annotation.path) };
  }
  const located = locateQuoteForAcceptance(current.content, annotation);
  if (!located.ok) return { ok: false, message: `无法接受批注 ${annotation.id}：${located.message}` };
  const newContent = `${current.content.slice(0, located.start)}${annotation.replacement}${current.content.slice(located.end)}`;
  let snapshotId: string | undefined;
  if (newContent !== current.content) {
    const snapshotBefore = async (existing: StoredDocument | null): Promise<void> => {
      if (existing === null) return;
      const snapshot = await createChapterSnapshot(repo, {
        workId,
        doc: existing,
        reason: `接受审稿批注 ${annotation.id} 前自动快照`,
        at: now,
      });
      snapshotId = snapshot.id;
    };
    if (observations === undefined) {
      await snapshotBefore(current);
      await repo.putDocument({ ...current, content: newContent, updatedAt: now });
    } else {
      const written = await writeDocumentGuarded(
        repo,
        workId,
        observations,
        { ...current, content: newContent, updatedAt: now },
        snapshotBefore,
      );
      if (!written.ok) return { ok: false, message: written.message };
    }
  }
  const accepted: ReviewAnnotation = {
    ...annotation,
    start: located.start,
    end: located.end,
    status: 'accepted',
    updatedAt: now,
    ...(snapshotId === undefined ? {} : { appliedSnapshotId: snapshotId }),
  };
  await repo.putReviewAnnotation(accepted);
  const all = await repo.listReviewAnnotations(workId, annotation.path);
  const shifted = shiftAnnotationsAfterEdit(all, {
    path: annotation.path,
    start: located.start,
    end: located.end,
    replacementLength: annotation.replacement.length,
    acceptedId: annotation.id,
  });
  for (const other of shifted) {
    if (other.id === annotation.id) continue;
    const before = all.find((item) => item.id === other.id);
    if (before !== undefined && (before.start !== other.start || before.end !== other.end)) {
      await repo.putReviewAnnotation({ ...other, updatedAt: now });
    }
  }
  await appendWorkEvent(repo, {
    workId,
    type: 'review_annotation_accepted',
    summary: `接受批注 ${annotation.id}（${annotation.path}）：原文 ${shortPreview(annotation.quote, 36)} → ${annotation.replacement === '' ? '（删除）' : `“${shortPreview(annotation.replacement, 36)}”`}${snapshotId === undefined ? '' : `；修改前快照 ${snapshotId}`}`,
    data: {
      annotationId: annotation.id,
      path: annotation.path,
      snapshotId: snapshotId ?? null,
      relocated: located.start !== annotation.start,
    },
  });
  return {
    ok: true,
    annotation: accepted,
    ...(snapshotId === undefined ? {} : { snapshotId }),
    message: `已接受批注 ${annotation.id}（${REVIEW_SEVERITY_LABELS[annotation.severity]}/${REVIEW_TYPE_LABELS[annotation.type]}，${annotation.path}）：已将原文“${shortPreview(annotation.quote, 40)}”改为${annotation.replacement === '' ? '删除' : `“${shortPreview(annotation.replacement, 40)}”`}。${snapshotId === undefined ? '内容没有变化，无需快照。' : `修改前已自动留快照 ${snapshotId}，可用 rollback_chapter 回滚。`}当前正文 ${countChars(newContent)} 字。`,
  };
}

/** 忽略一条待处理审稿批注：只改状态并记事件，不改正文/不留快照。工具与作者面板共用。 */
export async function ignoreReviewAnnotation(
  repo: HarnessRepository,
  workId: string,
  annotationId: string,
  now = Date.now(),
): Promise<ReviewActionOutcome> {
  const id = annotationId.trim();
  const annotation = await repo.getReviewAnnotation(workId, id);
  if (annotation === null) {
    return { ok: false, message: `无法忽略：找不到审稿批注 ${id}（可先用 list_review_annotations 查看）` };
  }
  if (annotation.status !== 'open') {
    return { ok: false, message: `无法忽略：批注 ${id} 已是「${REVIEW_STATUS_LABELS[annotation.status]}」状态，只能处理待处理批注` };
  }
  const ignored: ReviewAnnotation = { ...annotation, status: 'ignored', updatedAt: now };
  await repo.putReviewAnnotation(ignored);
  await appendWorkEvent(repo, {
    workId,
    type: 'review_annotation_ignored',
    summary: `忽略批注 ${annotation.id}（${annotation.path}）：${shortPreview(annotation.quote, 50)}`,
    data: { annotationId: annotation.id, path: annotation.path },
  });
  return {
    ok: true,
    annotation: ignored,
    message: `已忽略批注 ${annotation.id}（${REVIEW_SEVERITY_LABELS[annotation.severity]}/${REVIEW_TYPE_LABELS[annotation.type]}，${annotation.path}）；正文未修改。`,
  };
}
