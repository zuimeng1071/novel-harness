import type { UpdateSessionPatch } from '../core/repository.js';
import type { Session } from '../core/types.js';

export const NEW_SESSION_TITLE = '新会话';

/** 创建一个尚未写入仓库的空白会话；id 由调用方生成，落库时沿用同一个 id。 */
export function createDraftSession(id: string, now: number): Session {
  return {
    id,
    title: NEW_SESSION_TITLE,
    mode: null,
    workspaceId: null,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * 按仓库 updateSession 的字段语义把补丁合并到内存会话（草稿专用，不接触存储）。
 * 返回新对象，不修改入参；空值字段按仓库口径写入或删除。
 */
export function applyDraftSessionPatch(
  session: Session,
  patch: UpdateSessionPatch,
  now: number = Date.now(),
): Session {
  const next: Session = { ...session };
  if (patch.title !== undefined) next.title = patch.title;
  if ('mode' in patch) next.mode = patch.mode ?? null;
  if ('workspaceId' in patch) next.workspaceId = patch.workspaceId ?? null;
  if (patch.contextSummary !== undefined) next.contextSummary = patch.contextSummary;
  if (patch.contextCutoffMessageId !== undefined) next.contextCutoffMessageId = patch.contextCutoffMessageId;
  if (patch.contextCompactedAt !== undefined) next.contextCompactedAt = patch.contextCompactedAt;
  if ('contextPins' in patch) {
    if (patch.contextPins === null || patch.contextPins === undefined) delete next.contextPins;
    else {
      next.contextPins = {
        chapters: [...patch.contextPins.chapters],
        entityIds: [...patch.contextPins.entityIds],
        foreshadowIds: [...patch.contextPins.foreshadowIds],
      };
    }
  }
  if ('contextManifest' in patch) {
    if (patch.contextManifest === null || patch.contextManifest === undefined) delete next.contextManifest;
    else next.contextManifest = structuredClone(patch.contextManifest);
  }
  if ('goal' in patch) next.goal = patch.goal ?? null;
  if (patch.planMode !== undefined) next.planMode = patch.planMode;
  if ('planReview' in patch) next.planReview = patch.planReview ?? null;
  if (patch.todos !== undefined) next.todos = patch.todos.map((todo) => ({ ...todo }));
  next.updatedAt = now;
  return next;
}

/** 草稿落库时除 id / 标题 / 模式 / 绑定以外仍需补写的字段。 */
export function draftPersistPatch(session: Session): UpdateSessionPatch {
  const patch: UpdateSessionPatch = {};
  if (session.planMode !== undefined) patch.planMode = session.planMode;
  if (session.planReview !== undefined) patch.planReview = session.planReview;
  if (session.goal !== undefined) patch.goal = session.goal;
  if (session.todos !== undefined) patch.todos = session.todos.map((todo) => ({ ...todo }));
  if (session.contextSummary !== undefined) patch.contextSummary = session.contextSummary;
  if (session.contextCutoffMessageId !== undefined) patch.contextCutoffMessageId = session.contextCutoffMessageId;
  if (session.contextCompactedAt !== undefined) patch.contextCompactedAt = session.contextCompactedAt;
  if (session.contextPins !== undefined) patch.contextPins = structuredClone(session.contextPins);
  if (session.contextManifest !== undefined) patch.contextManifest = structuredClone(session.contextManifest);
  return patch;
}

/** 是否会话已带有可以落库的额外状态（用于判断是否需要补写）。 */
export function hasDraftPersistPatch(patch: UpdateSessionPatch): boolean {
  return Object.keys(patch).length > 0;
}
