import type { ModelSettings, Session, SessionMode, StoredDocument, StoredMessage, Work } from './types.js';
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

  getSettings(): Promise<ModelSettings>;
  saveSettings(settings: ModelSettings): Promise<void>;
  /** 新版模型配置：多条连接 + 各自模型 + 当前选中的一对。未初始化时返回 null。 */
  getModelCatalog(): Promise<ModelCatalog | null>;
  saveModelCatalog(catalog: ModelCatalog): Promise<void>;
  getGenerationPreferences(): Promise<GenerationPreferences>;
  saveGenerationPreferences(preferences: GenerationPreferences): Promise<void>;
}
