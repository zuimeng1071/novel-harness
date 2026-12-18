import type {
  AttachmentRef,
  Foreshadow,
  ModelSettings,
  Session,
  SessionMode,
  Skill,
  StoredAttachment,
  StoredDocument,
  StoredMessage,
  Work,
  WorkEntity,
} from '../core/types.js';
import { attachmentRefOf } from '../core/attachments.js';
import { normalizeModelCatalog, type ModelCatalog } from '../core/model-catalog.js';
import {
  DEFAULT_GENERATION_PREFERENCES,
  normalizeGenerationPreferences,
  type GenerationPreferences,
} from '../core/preferences.js';
import { DEFAULT_MODEL_SETTINGS } from '../core/types.js';
import { newId } from '../core/ids.js';
import {
  normalizeMessagePageLimit,
  validateMessagePageCursor,
  type CreateSessionInput,
  type HarnessRepository,
} from '../core/repository.js';
import { normalizeStoredSkill } from '../core/skills.js';

export function defaultSettings(): ModelSettings {
  return { ...DEFAULT_MODEL_SETTINGS };
}

export function normalizeModelSettings(raw: Partial<ModelSettings> | null | undefined): ModelSettings {
  return {
    baseUrl: typeof raw?.baseUrl === 'string' ? raw.baseUrl.trim() : DEFAULT_MODEL_SETTINGS.baseUrl,
    apiKey: typeof raw?.apiKey === 'string' ? raw.apiKey : '',
    model: typeof raw?.model === 'string' ? raw.model.trim() : DEFAULT_MODEL_SETTINGS.model,
    headersJson: typeof raw?.headersJson === 'string' ? raw.headersJson : '',
  };
}

/** 测试与内存演示使用的仓库实现；行为与 IndexedDB 版一致。 */
export function createMemoryRepository(seed?: {
  settings?: Partial<ModelSettings>;
  catalog?: ModelCatalog;
  preferences?: Partial<GenerationPreferences>;
}): HarnessRepository & { reset(): void } {
  const sessions = new Map<string, Session>();
  const works = new Map<string, Work>();
  const messages = new Map<string, StoredMessage>();
  const documents = new Map<string, StoredDocument>();
  const attachments = new Map<string, StoredAttachment>();
  const entities = new Map<string, WorkEntity>();
  const foreshadows = new Map<string, Foreshadow>();
  const skills = new Map<string, Skill>();
  let settings: ModelSettings = normalizeModelSettings(seed?.settings);
  let modelCatalog: ModelCatalog | null =
    seed?.catalog === undefined ? null : normalizeModelCatalog(seed.catalog);
  let preferences: GenerationPreferences = normalizeGenerationPreferences({
    ...DEFAULT_GENERATION_PREFERENCES,
    ...seed?.preferences,
  });

  const docKey = (workspaceId: string, path: string): string => `${workspaceId}\u0000${path}`;
  const touch = (id: string, at: number): void => {
    const session = sessions.get(id);
    if (session !== undefined) {
      session.updatedAt = Math.max(session.updatedAt, at);
    }
  };

  return {
    async listSessions() {
      return [...sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    },
    async getSession(id) {
      return sessions.get(id) ?? null;
    },
    async createSession(input: CreateSessionInput) {
      const id = newId('session');
      const now = Date.now();
      const session: Session = {
        id,
        title: input.title?.trim() || '新会话',
        mode: input.mode,
        workspaceId: input.workspaceId ?? null,
        createdAt: now,
        updatedAt: now,
      };
      sessions.set(id, session);
      return { ...session };
    },
    async updateSession(id, patch) {
      const session = sessions.get(id);
      if (session === undefined) return;
      if (patch.title !== undefined) session.title = patch.title;
      if ('mode' in patch) session.mode = patch.mode ?? null;
      if ('workspaceId' in patch) session.workspaceId = patch.workspaceId ?? null;
      if (patch.contextSummary !== undefined) session.contextSummary = patch.contextSummary;
      if (patch.contextCutoffMessageId !== undefined) session.contextCutoffMessageId = patch.contextCutoffMessageId;
      if (patch.contextCompactedAt !== undefined) session.contextCompactedAt = patch.contextCompactedAt;
      if ('goal' in patch) session.goal = patch.goal ?? null;
      if (patch.planMode !== undefined) session.planMode = patch.planMode;
      if ('planReview' in patch) session.planReview = patch.planReview ?? null;
      if (patch.todos !== undefined) session.todos = patch.todos.map((todo) => ({ ...todo }));
      session.updatedAt = Date.now();
    },
    async touchSession(id, at = Date.now()) {
      touch(id, at);
    },
    async deleteSession(id) {
      const session = sessions.get(id);
      if (session === undefined) return;
      sessions.delete(id);
      for (const [key, message] of messages) {
        if (message.sessionId === id) messages.delete(key);
      }
      for (const [key, attachment] of attachments) {
        if (attachment.sessionId === id) attachments.delete(key);
      }
    },

    async listWorks() {
      return [...works.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    },
    async getWork(id) {
      return works.get(id) ?? null;
    },
    async createWork(input) {
      const id = newId('work');
      const now = Date.now();
      const work: Work = {
        id,
        title: input.title.trim() || '未命名作品',
        createdAt: now,
        updatedAt: now,
      };
      works.set(id, work);
      return { ...work };
    },
    async updateWork(id, patch) {
      const work = works.get(id);
      if (work === undefined) return;
      if (patch.title !== undefined) work.title = patch.title.trim() || work.title;
      work.updatedAt = Date.now();
    },
    async deleteWork(id) {
      const work = works.get(id);
      if (work === undefined) return;
      works.delete(id);
      for (const [key, document] of documents) {
        if (document.workspaceId === id) documents.delete(key);
      }
      for (const [key, entity] of entities) {
        if (entity.workId === id) entities.delete(key);
      }
      for (const [key, foreshadow] of foreshadows) {
        if (foreshadow.workId === id) foreshadows.delete(key);
      }
      for (const session of sessions.values()) {
        if (session.workspaceId === id) session.workspaceId = null;
      }
    },

    async listMessages(sessionId) {
      return [...messages.values()]
        .filter((message) => message.sessionId === sessionId)
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    },
    async listMessagePage(sessionId, options) {
      const limit = normalizeMessagePageLimit(options.limit);
      const before = options.before;
      validateMessagePageCursor(before);
      const ordered = [...messages.values()]
        .filter((message) => message.sessionId === sessionId)
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
        .filter(
          (message) =>
            before === undefined ||
            message.createdAt < before.createdAt ||
            (message.createdAt === before.createdAt && message.id.localeCompare(before.id) < 0),
        );
      const hasMore = ordered.length > limit;
      return { messages: (hasMore ? ordered.slice(-limit) : ordered).map((message) => ({ ...message })), hasMore };
    },
    async countMessages(sessionId) {
      let count = 0;
      for (const message of messages.values()) {
        if (message.sessionId === sessionId) count += 1;
      }
      return count;
    },
    async putMessage(message) {
      messages.set(message.id, { ...message });
      touch(message.sessionId, message.createdAt);
    },

    async listDocuments(workspaceId) {
      return [...documents.values()]
        .filter((document) => document.workspaceId === workspaceId)
        .sort((a, b) => a.path.localeCompare(b.path, 'zh-Hans-CN'));
    },
    async getDocument(workspaceId, path) {
      return documents.get(docKey(workspaceId, path)) ?? null;
    },
    async putDocument(document) {
      documents.set(docKey(document.workspaceId, document.path), { ...document });
      const work = works.get(document.workspaceId);
      if (work !== undefined) work.updatedAt = Date.now();
    },
    async deleteDocument(workspaceId, path) {
      documents.delete(docKey(workspaceId, path));
    },

    async putAttachment(attachment) {
      attachments.set(attachment.id, { ...attachment });
    },
    async listAttachments(sessionId): Promise<AttachmentRef[]> {
      return [...attachments.values()]
        .filter((attachment) => attachment.sessionId === sessionId)
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
        .map(attachmentRefOf);
    },
    async getAttachment(sessionId, attachmentId) {
      const attachment = attachments.get(attachmentId);
      if (attachment === undefined || attachment.sessionId !== sessionId) return null;
      return { ...attachment };
    },

    async listEntities(workId) {
      return [...entities.values()]
        .filter((entity) => entity.workId === workId)
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN') || a.id.localeCompare(b.id))
        .map((entity) => ({ ...entity, aliases: [...entity.aliases] }));
    },
    async getEntity(workId, entityId) {
      const entity = entities.get(entityId);
      if (entity === undefined || entity.workId !== workId) return null;
      return { ...entity, aliases: [...entity.aliases] };
    },
    async putEntity(entity) {
      entities.set(entity.id, { ...entity, aliases: [...entity.aliases] });
    },
    async deleteEntity(workId, entityId) {
      const entity = entities.get(entityId);
      if (entity !== undefined && entity.workId === workId) entities.delete(entityId);
    },

    async listForeshadows(workId) {
      return [...foreshadows.values()]
        .filter((item) => item.workId === workId)
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
        .map((item) => ({ ...item }));
    },
    async getForeshadow(workId, foreshadowId) {
      const item = foreshadows.get(foreshadowId);
      if (item === undefined || item.workId !== workId) return null;
      return { ...item };
    },
    async putForeshadow(foreshadow) {
      foreshadows.set(foreshadow.id, { ...foreshadow });
    },
    async deleteForeshadow(workId, foreshadowId) {
      const item = foreshadows.get(foreshadowId);
      if (item !== undefined && item.workId === workId) foreshadows.delete(foreshadowId);
    },

    async listSkills() {
      return [...skills.values()]
        .map((skill) => normalizeStoredSkill(skill))
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
        .map((skill) => ({ ...skill }));
    },
    async putSkill(skill) {
      skills.set(skill.id, normalizeStoredSkill({ ...skill, modes: [...skill.modes] }));
    },
    async deleteSkill(id) {
      skills.delete(id);
    },

    async getSettings() {
      return { ...settings };
    },
    async saveSettings(next) {
      settings = normalizeModelSettings(next);
    },
    async getModelCatalog() {
      return modelCatalog === null ? null : normalizeModelCatalog(modelCatalog);
    },
    async saveModelCatalog(catalog) {
      modelCatalog = normalizeModelCatalog(catalog);
    },
    async getGenerationPreferences() {
      return { ...preferences };
    },
    async saveGenerationPreferences(next) {
      preferences = normalizeGenerationPreferences(next);
    },
    reset() {
      sessions.clear();
      works.clear();
      messages.clear();
      documents.clear();
      attachments.clear();
      entities.clear();
      foreshadows.clear();
      skills.clear();
      settings = normalizeModelSettings(seed?.settings);
      modelCatalog = seed?.catalog === undefined ? null : normalizeModelCatalog(seed.catalog);
      preferences = normalizeGenerationPreferences({
        ...DEFAULT_GENERATION_PREFERENCES,
        ...seed?.preferences,
      });
    },
  };
}

export function sessionModeTitle(mode: SessionMode | null): string {
  switch (mode) {
    case 'idea':
      return '脑洞';
    case 'framework':
      return '框架';
    case 'short':
      return '短篇';
    case 'long':
      return '长篇';
    default:
      return '通用';
  }
}
