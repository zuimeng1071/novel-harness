import type {
  AttachmentRef,
  ChapterSnapshot,
  ContextManifest,
  ContextPins,
  Foreshadow,
  GoalState,
  MemoryBlock,
  ModelSettings,
  PlanReview,
  ReviewAnnotation,
  Session,
  SessionMode,
  Skill,
  StoredAttachment,
  StoredDocument,
  StoredMessage,
  TodoItem,
  VectorRecord,
  Work,
  WorkEvent,
  WorkEntity,
} from './types.js';
import type { ModelCatalog } from './model-catalog.js';
import type { GenerationPreferences } from './preferences.js';
import type { PromptOverrides } from './prompt-settings.js';
import type { WorkCreateInput, WorkInfoInput } from './work-info.js';

export interface CreateSessionInput {
  /** 可选显式 id：内存草稿首次落库时沿用同一个 id，避免界面无谓重挂载。 */
  id?: string;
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
  contextPins?: ContextPins | null;
  contextManifest?: ContextManifest | null;
  goal?: GoalState | null;
  planMode?: boolean;
  planReview?: PlanReview | null;
  todos?: TodoItem[];
}

export const MESSAGE_PAGE_DEFAULT_SIZE = 30;
export const MESSAGE_PAGE_MAX_SIZE = 100;

/** 历史消息游标：严格早于该 (createdAt, id) 的消息才属于下一页。 */
export interface MessagePageCursor {
  createdAt: number;
  id: string;
}

export interface MessagePageOptions {
  /** 期望条数；仓库夹在 1..MESSAGE_PAGE_MAX_SIZE。 */
  limit: number;
  before?: MessagePageCursor;
}

export interface MessagePage {
  /** 按 (createdAt, id) 升序，页内最旧在前；不含游标指向的消息。 */
  messages: StoredMessage[];
  /** 是否还有比本页最旧消息更早的历史。 */
  hasMore: boolean;
}

/** 文档条件写的结果：失败时 current 是冲突那一刻的文档（文档不存在为 null）。 */
export interface DocumentConditionalWriteResult {
  ok: boolean;
  current: StoredDocument | null;
}

/** 把调用方传入的每页条数夹到 1..MESSAGE_PAGE_MAX_SIZE；非有限数回落默认 30。 */
export function normalizeMessagePageLimit(limit: number): number {
  if (!Number.isFinite(limit)) return MESSAGE_PAGE_DEFAULT_SIZE;
  return Math.min(MESSAGE_PAGE_MAX_SIZE, Math.max(1, Math.trunc(limit)));
}

/** 校验游标（createdAt 有限数字、id 非空字符串）；非法时抛 RangeError。 */
export function validateMessagePageCursor(before: MessagePageCursor | undefined): void {
  if (
    before !== undefined &&
    (typeof before.createdAt !== 'number' || !Number.isFinite(before.createdAt) || typeof before.id !== 'string' || before.id === '')
  ) {
    throw new RangeError('消息分页游标无效');
  }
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
  createWork(input: WorkCreateInput): Promise<Work>;
  updateWork(id: string, patch: Partial<Pick<Work, 'title'>> & WorkInfoInput): Promise<void>;
  /** 删除作品及其文档；引用它的会话自动解绑。 */
  deleteWork(id: string): Promise<void>;

  /** 会话消息游标分页；生产读取路径必须使用本方法或基于它的有界加载。 */
  listMessagePage(sessionId: string, options: MessagePageOptions): Promise<MessagePage>;
  /** 会话真实消息总数（含提示消息）。 */
  countMessages(sessionId: string): Promise<number>;
  /** @deprecated 全量读取仅供兼容测试/演示；生产代码改用 listMessagePage。 */
  listMessages(sessionId: string): Promise<StoredMessage[]>;
  putMessage(message: StoredMessage): Promise<void>;

  listDocuments(workspaceId: string): Promise<StoredDocument[]>;
  getDocument(workspaceId: string, path: string): Promise<StoredDocument | null>;
  /** 非代理维护路径（用户手动保存、快照回滚）直接写入；代理写文档走两个条件写接口。 */
  putDocument(document: StoredDocument): Promise<void>;
  /** 仅当该路径不存在时创建文档（比较与写入原子完成）；已存在时不覆盖并返回当前文档。 */
  createDocumentIfAbsent(document: StoredDocument): Promise<DocumentConditionalWriteResult>;
  /** 仅当当前 updatedAt 等于 expectedUpdatedAt 时整篇替换；文档不存在或版本已变时不写入并返回当前文档。 */
  replaceDocumentIfUnchanged(
    document: StoredDocument,
    expectedUpdatedAt: number,
  ): Promise<DocumentConditionalWriteResult>;
  deleteDocument(workspaceId: string, path: string): Promise<void>;
  /** 作品级向量索引：按 workId 隔离；整表替换时同时清理陈旧来源。 */
  listVectorRecords(workId: string): Promise<VectorRecord[]>;
  replaceVectorRecords(workId: string, records: readonly VectorRecord[]): Promise<void>;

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

  /** 作品级分区长期记忆块：以 workId 隔离；按分区、来源章、创建时间排序。 */
  listMemoryBlocks(workId: string): Promise<MemoryBlock[]>;
  getMemoryBlock(workId: string, blockId: string): Promise<MemoryBlock | null>;
  putMemoryBlock(block: MemoryBlock): Promise<void>;
  deleteMemoryBlock(workId: string, blockId: string): Promise<void>;

  /** 正文快照：按作品隔离，返回按创建时间倒序（最新在前）；可按 path 过滤。 */
  listChapterSnapshots(workId: string, path?: string): Promise<ChapterSnapshot[]>;
  getChapterSnapshot(workId: string, snapshotId: string): Promise<ChapterSnapshot | null>;
  putChapterSnapshot(snapshot: ChapterSnapshot): Promise<void>;
  deleteChapterSnapshot(workId: string, snapshotId: string): Promise<void>;

  /** 作品关键事件日志：只追加；按 createdAt、id 升序返回。 */
  appendWorkEvent(event: WorkEvent): Promise<void>;
  listWorkEvents(workId: string): Promise<WorkEvent[]>;

  /** 作品级审稿批注：按 workId 隔离；按创建时间、id 升序返回，可按 path 过滤。 */
  listReviewAnnotations(workId: string, path?: string): Promise<ReviewAnnotation[]>;
  getReviewAnnotation(workId: string, annotationId: string): Promise<ReviewAnnotation | null>;
  putReviewAnnotation(annotation: ReviewAnnotation): Promise<void>;
  /** 批量删除某路径下的全部审稿批注（删除文档时清理孤儿批注）；返回删除条数。 */
  deleteReviewAnnotationsForPath(workId: string, path: string): Promise<number>;

  /** 全局 Skills（不随作品删除）：name 即 /命令 与 load_skill(name)，按模式多选适用。 */
  listSkills(): Promise<Skill[]>;
  putSkill(skill: Skill): Promise<void>;
  deleteSkill(id: string): Promise<void>;

  getSettings(): Promise<ModelSettings>;
  saveSettings(settings: ModelSettings): Promise<void>;
  /** 新版模型配置：多条连接 + 各自模型 + 当前选中的一对。未初始化时返回 null。 */
  getModelCatalog(): Promise<ModelCatalog | null>;
  saveModelCatalog(catalog: ModelCatalog): Promise<void>;
  getGenerationPreferences(): Promise<GenerationPreferences>;
  saveGenerationPreferences(preferences: GenerationPreferences): Promise<void>;
  /** 作者自定义的系统提示词覆盖项；未设置的段使用默认文案。 */
  getPromptOverrides(): Promise<PromptOverrides>;
  savePromptOverrides(overrides: PromptOverrides): Promise<void>;
  /** 读取某个插件的本机配置；未配置返回 null，由插件注册表归一化默认值。 */
  getPluginSettings(pluginId: string): Promise<unknown>;
  /** 保存某个插件的已归一化配置；不同插件按 id 隔离。 */
  savePluginSettings(pluginId: string, settings: unknown): Promise<void>;
}
