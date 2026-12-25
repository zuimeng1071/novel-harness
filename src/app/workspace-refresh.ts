import type { HarnessRepository } from '../core/repository.js';
import type {
  ChapterSnapshot,
  Foreshadow,
  ReviewAnnotation,
  Session,
  StoredDocument,
  Work,
  WorkEntity,
  WorkEvent,
} from '../core/types.js';

export interface WorkspaceSnapshot {
  /** 仓库中的最新会话；草稿会话尚未落库时为 null。 */
  session: Session | null;
  workspaceId: string | null;
  sessions: Session[];
  works: Work[];
  documents: StoredDocument[];
}

export interface WorkspaceRefreshResult {
  workspaceId: string | null;
  documents: StoredDocument[];
  /** 父级状态是否已应用本次快照；会话已切换或读取期间又有更新时为 false。 */
  applied?: boolean;
}

export interface WorkspaceDetails {
  entities: WorkEntity[];
  foreshadows: Foreshadow[];
  annotations: ReviewAnnotation[];
  snapshots: ChapterSnapshot[];
  events: WorkEvent[];
}

function emptyWorkspaceDetails(): WorkspaceDetails {
  return { entities: [], foreshadows: [], annotations: [], snapshots: [], events: [] };
}

/**
 * 从仓库读取当前会话、作品与文档的最新快照。
 * 不依赖生成过程：工具写入、手动编辑或切换作品后调用都能看到最新结果。
 */
export async function loadWorkspaceSnapshot(
  repo: HarnessRepository,
  current: Session,
): Promise<WorkspaceSnapshot> {
  const [sessions, works] = await Promise.all([repo.listSessions(), repo.listWorks()]);
  const persisted = sessions.find((session) => session.id === current.id) ?? null;
  const effective = persisted ?? current;
  const documents = effective.workspaceId === null ? [] : await repo.listDocuments(effective.workspaceId);
  return {
    session: persisted,
    workspaceId: effective.workspaceId,
    sessions,
    works,
    documents,
  };
}

/** 读取作品面板除文档外的全部数据；未绑定作品时返回空集合。 */
export async function loadWorkspaceDetails(
  repo: HarnessRepository,
  workspaceId: string | null,
): Promise<WorkspaceDetails> {
  if (workspaceId === null) return emptyWorkspaceDetails();
  const [entities, foreshadows, annotations, snapshots, events] = await Promise.all([
    repo.listEntities(workspaceId),
    repo.listForeshadows(workspaceId),
    repo.listReviewAnnotations(workspaceId),
    repo.listChapterSnapshots(workspaceId),
    repo.listWorkEvents(workspaceId),
  ]);
  return { entities, foreshadows, annotations, snapshots, events };
}
