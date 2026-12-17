import type {
  AttachmentRef,
  Foreshadow,
  GoalState,
  ModelSettings,
  PlanReview,
  Session,
  SessionMode,
  StyleSkill,
  StoredAttachment,
  StoredDocument,
  StoredMessage,
  TodoItem,
  Work,
  WorkEntity,
} from './types.js';
import type { ModelCatalog } from './model-catalog.js';
import type { GenerationPreferences } from './preferences.js';

export interface CreateSessionInput {
  mode: SessionMode | null;
  title?: string;
  /** 为空/不传表示未绑定作品。 */
  workspaceId?: string | null;
}

export interface UpdateSessionPatch {
  title?: string;
  mode?: SessionMode | null;
  workspaceId?: string | null;
  contextSummary?: string;
  contextCutoffMessageId?: string;
  contextCompactedAt?: number;
  goal?: GoalState | null;
  planMode?: boolean;
  planReview?: PlanReview | null;
  todos?: TodoItem[];
}

/**
 * 本地状态边界：会话、消息、工作区文档、模型设置。
 * IndexedDB 与内存实现共用，core 里的工具与运行逻辑只依赖这个接口。
 */
export interface HarnessRepository {
  listSessions(): Promise<Session[]>;
  getSession(id: string): Promise<Session | null>;
  createSession(input: CreateSessionInput): Promise<Session>;
  updateSession(id: string, patch: UpdateSessionPatch): Promise<void>;
  touchSession(id: string, at?: number): Promise<void>;
  deleteSession(id: string): Promise<void>;

  listWorks(): Promise<Work[]>;
  getWork(id: string): Promise<Work | null>;
  createWork(input: { title: string }): Promise<Work>;
  updateWork(id: string, patch: Partial<Pick<Work, 'title'>>): Promise<void>;
  /** 删除作品及其文档；引用它的会话自动解绑。 */
  deleteWork(id: string): Promise<void>;

  listMessages(sessionId: string): Promise<StoredMessage[]>;
  putMessage(message: StoredMessage): Promise<void>;

  listDocuments(workspaceId: string): Promise<StoredDocument[]>;
  getDocument(workspaceId: string, path: string): Promise<StoredDocument | null>;
  putDocument(document: StoredDocument): Promise<void>;
  deleteDocument(workspaceId: string, path: string): Promise<void>;

  /** 会话附件：正文存本机；list 只返回元数据供上下文索引与读取选择。 */
  putAttachment(attachment: StoredAttachment): Promise<void>;
  listAttachments(sessionId: string): Promise<AttachmentRef[]>;
  getAttachment(sessionId: string, attachmentId: string): Promise<StoredAttachment | null>;

  /** 作品级设定卡：以 workId 隔离；按 kind + name 排序。 */
  listEntities(workId: string): Promise<WorkEntity[]>;
  getEntity(workId: string, entityId: string): Promise<WorkEntity | null>;
  putEntity(entity: WorkEntity): Promise<void>;
  deleteEntity(workId: string, entityId: string): Promise<void>;

  /** 作品级伏笔看板：以 workId 隔离；按 createdAt 升序。 */
  listForeshadows(workId: string): Promise<Foreshadow[]>;
  getForeshadow(workId: string, foreshadowId: string): Promise<Foreshadow | null>;
  putForeshadow(foreshadow: Foreshadow): Promise<void>;
  deleteForeshadow(workId: string, foreshadowId: string): Promise<void>;

  /** 全局文风 Skills（不随作品删除）：一种文风一个 skill，模型按目录按需加载。 */
  listStyleSkills(): Promise<StyleSkill[]>;
  putStyleSkill(skill: StyleSkill): Promise<void>;
  deleteStyleSkill(id: string): Promise<void>;

  getSettings(): Promise<ModelSettings>;
  saveSettings(settings: ModelSettings): Promise<void>;
  /** 新版模型配置：多条连接 + 各自模型 + 当前选中的一对。未初始化时返回 null。 */
  getModelCatalog(): Promise<ModelCatalog | null>;
  saveModelCatalog(catalog: ModelCatalog): Promise<void>;
  getGenerationPreferences(): Promise<GenerationPreferences>;
  saveGenerationPreferences(preferences: GenerationPreferences): Promise<void>;
}
