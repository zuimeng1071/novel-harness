import type {
  AttachmentRef,
  ChapterSnapshot,
  ContextManifest,
  Foreshadow,
  MemoryBlock,
  ModelSettings,
  ReviewAnnotation,
  Session,
  SessionMode,
  Skill,
  StoredAttachment,
  StoredDocument,
  StoredMessage,
  VectorRecord,
  Work,
  WorkEvent,
  WorkEntity,
} from '../core/types.js';
import { attachmentRefOf } from '../core/attachments.js';
import { cloneEntityStateEvents } from '../core/entities.js';
import { normalizeModelCatalog, type ModelCatalog } from '../core/model-catalog.js';
import {
  DEFAULT_GENERATION_PREFERENCES,
  normalizeGenerationPreferences,
  type GenerationPreferences,
} from '../core/preferences.js';
import { normalizePromptOverrides, type PromptOverrides } from '../core/prompt-settings.js';
import { DEFAULT_MODEL_SETTINGS } from '../core/types.js';
import { normalizeWorkDescription, normalizeWorkRecord, normalizeWorkTags } from '../core/work-info.js';
import {
  normalizeWebSearchSettings,
  WEB_SEARCH_PLUGIN_ID,
  type WebSearchSettings,
} from '../core/web-search-settings.js';
import { newId } from '../core/ids.js';
import {
  normalizeMessagePageLimit,
  validateMessagePageCursor,
  type CreateSessionInput,
  type HarnessRepository,
} from '../core/repository.js';
import { normalizeStoredSkill } from '../core/skills.js';
import { MEMORY_SECTIONS } from '../core/memory-blocks.js';

export function defaultSettings(): ModelSettings {
  return { ...DEFAULT_MODEL_SETTINGS };
}

function cloneContextManifest(manifest: ContextManifest): ContextManifest {
  return {
    ...manifest,
    pins: {
      chapters: [...manifest.pins.chapters],
      entityIds: [...manifest.pins.entityIds],
      foreshadowIds: [...manifest.pins.foreshadowIds],
    },
    sections: manifest.sections.map((section) => ({
      ...section,
      ...(section.items === undefined ? {} : { items: [...section.items] }),
    })),
    dropped: manifest.dropped.map((item) => ({ ...item })),
  };
}

function cloneSession(session: Session): Session {
  return {
    ...session,
    ...(session.contextPins === undefined
      ? {}
      : {
          contextPins: {
            chapters: [...session.contextPins.chapters],
            entityIds: [...session.contextPins.entityIds],
            foreshadowIds: [...session.contextPins.foreshadowIds],
          },
        }),
    ...(session.contextManifest === undefined || session.contextManifest === null
      ? {}
      : { contextManifest: cloneContextManifest(session.contextManifest) }),
  };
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
  promptOverrides?: PromptOverrides;
  webSearch?: Partial<WebSearchSettings>;
  plugins?: Record<string, unknown>;
}): HarnessRepository & { reset(): void } {
  const sessions = new Map<string, Session>();
  const works = new Map<string, Work>();
  const messages = new Map<string, StoredMessage>();
  const documents = new Map<string, StoredDocument>();
  const attachments = new Map<string, StoredAttachment>();
  const entities = new Map<string, WorkEntity>();
  const foreshadows = new Map<string, Foreshadow>();
  const memoryBlocks = new Map<string, MemoryBlock>();
  const chapterSnapshots = new Map<string, ChapterSnapshot>();
  const workEvents = new Map<string, WorkEvent>();
  const reviewAnnotations = new Map<string, ReviewAnnotation>();
  const vectorRecords = new Map<string, VectorRecord>();
  const skills = new Map<string, Skill>();
  let settings: ModelSettings = normalizeModelSettings(seed?.settings);
  let modelCatalog: ModelCatalog | null =
    seed?.catalog === undefined ? null : normalizeModelCatalog(seed.catalog);
  let preferences: GenerationPreferences = normalizeGenerationPreferences({
    ...DEFAULT_GENERATION_PREFERENCES,
    ...seed?.preferences,
  });
  let promptOverrides: PromptOverrides = normalizePromptOverrides(seed?.promptOverrides);
  const seedPlugins = (): Map<string, unknown> => {
    const map = new Map<string, unknown>();
    for (const [pluginId, value] of Object.entries(seed?.plugins ?? {})) {
      map.set(pluginId, structuredClone(value));
    }
    if (!map.has(WEB_SEARCH_PLUGIN_ID) && seed?.webSearch !== undefined) {
      map.set(WEB_SEARCH_PLUGIN_ID, normalizeWebSearchSettings(seed.webSearch));
    }
    return map;
  };
  let pluginSettings = seedPlugins();

  const docKey = (workspaceId: string, path: string): string => `${workspaceId}\u0000${path}`;
  const touch = (id: string, at: number): void => {
    const session = sessions.get(id);
    if (session !== undefined) {
      session.updatedAt = Math.max(session.updatedAt, at);
    }
  };

  return {
    async listSessions() {
      return [...sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt).map(cloneSession);
    },
    async getSession(id) {
      const session = sessions.get(id);
      return session === undefined ? null : cloneSession(session);
    },
    async createSession(input: CreateSessionInput) {
      const id = input.id ?? newId('session');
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
      return cloneSession(session);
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
      if ('contextPins' in patch) {
        if (patch.contextPins === null || patch.contextPins === undefined) {
          delete session.contextPins;
        } else {
          session.contextPins = {
            chapters: [...patch.contextPins.chapters],
            entityIds: [...patch.contextPins.entityIds],
            foreshadowIds: [...patch.contextPins.foreshadowIds],
          };
        }
      }
      if ('contextManifest' in patch) {
        if (patch.contextManifest === null || patch.contextManifest === undefined) {
          delete session.contextManifest;
        } else {
          session.contextManifest = cloneContextManifest(patch.contextManifest);
        }
      }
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
      return [...works.values()]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(normalizeWorkRecord);
    },
    async getWork(id) {
      const work = works.get(id);
      return work === undefined ? null : normalizeWorkRecord(work);
    },
    async createWork(input) {
      const id = newId('work');
      const now = Date.now();
      const work: Work = {
        id,
        title: input.title.trim() || '未命名作品',
        description: normalizeWorkDescription(input.description),
        tags: normalizeWorkTags(input.tags),
        createdAt: now,
        updatedAt: now,
      };
      works.set(id, work);
      return normalizeWorkRecord(work);
    },
    async updateWork(id, patch) {
      const work = works.get(id);
      if (work === undefined) return;
      if (patch.title !== undefined) work.title = patch.title.trim() || work.title;
      if (patch.description !== undefined) work.description = normalizeWorkDescription(patch.description);
      if (patch.tags !== undefined) work.tags = normalizeWorkTags(patch.tags);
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
      for (const [key, block] of memoryBlocks) {
        if (block.workId === id) memoryBlocks.delete(key);
      }
      for (const [key, snapshot] of chapterSnapshots) {
        if (snapshot.workId === id) chapterSnapshots.delete(key);
      }
      for (const [key, event] of workEvents) {
        if (event.workId === id) workEvents.delete(key);
      }
      for (const [key, annotation] of reviewAnnotations) {
        if (annotation.workId === id) reviewAnnotations.delete(key);
      }
      for (const [key, record] of vectorRecords) {
        if (record.workId === id) vectorRecords.delete(key);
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
    /** 内存实现单线程内完成“比较 + 写入”，不会在两步之间插入别的提交。 */
    async putDocument(document) {
      documents.set(docKey(document.workspaceId, document.path), { ...document });
      const work = works.get(document.workspaceId);
      if (work !== undefined) work.updatedAt = Date.now();
    },
    async createDocumentIfAbsent(document) {
      const key = docKey(document.workspaceId, document.path);
      const current = documents.get(key);
      if (current !== undefined) return { ok: false, current: { ...current } };
      documents.set(key, { ...document });
      const work = works.get(document.workspaceId);
      if (work !== undefined) work.updatedAt = Date.now();
      return { ok: true, current: null };
    },
    async replaceDocumentIfUnchanged(document, expectedUpdatedAt) {
      const key = docKey(document.workspaceId, document.path);
      const current = documents.get(key);
      if (current === undefined || current.updatedAt !== expectedUpdatedAt) {
        return { ok: false, current: current === undefined ? null : { ...current } };
      }
      documents.set(key, { ...document });
      const work = works.get(document.workspaceId);
      if (work !== undefined) work.updatedAt = Date.now();
      return { ok: true, current: null };
    },
    async deleteDocument(workspaceId, path) {
      documents.delete(docKey(workspaceId, path));
    },
    async listVectorRecords(workId) {
      return [...vectorRecords.values()]
        .filter((record) => record.workId === workId)
        .map((record) => ({ ...record, embedding: [...record.embedding] }));
    },
    async replaceVectorRecords(workId, records) {
      for (const [key, record] of vectorRecords) {
        if (record.workId === workId) vectorRecords.delete(key);
      }
      for (const record of records) {
        if (record.workId !== workId) continue;
        vectorRecords.set(record.id, { ...record, embedding: [...record.embedding] });
      }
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
        .map((entity) => ({
          ...entity,
          aliases: [...entity.aliases],
          ...(entity.stateEvents === undefined ? {} : { stateEvents: cloneEntityStateEvents(entity.stateEvents)! }),
        }));
    },
    async getEntity(workId, entityId) {
      const entity = entities.get(entityId);
      if (entity === undefined || entity.workId !== workId) return null;
      return {
        ...entity,
        aliases: [...entity.aliases],
        ...(entity.stateEvents === undefined ? {} : { stateEvents: cloneEntityStateEvents(entity.stateEvents)! }),
      };
    },
    async putEntity(entity) {
      entities.set(entity.id, {
        ...entity,
        aliases: [...entity.aliases],
        ...(entity.stateEvents === undefined ? {} : { stateEvents: cloneEntityStateEvents(entity.stateEvents)! }),
      });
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

    async listMemoryBlocks(workId) {
      const rank = (section: MemoryBlock['section']): number => MEMORY_SECTIONS.indexOf(section);
      return [...memoryBlocks.values()]
        .filter((block) => block.workId === workId)
        .sort(
          (a, b) =>
            rank(a.section) - rank(b.section) ||
            a.sourceChapter - b.sourceChapter ||
            a.createdAt - b.createdAt ||
            a.id.localeCompare(b.id),
        )
        .map((block) => ({ ...block }));
    },
    async getMemoryBlock(workId, blockId) {
      const block = memoryBlocks.get(blockId);
      if (block === undefined || block.workId !== workId) return null;
      return { ...block };
    },
    async putMemoryBlock(block) {
      memoryBlocks.set(block.id, { ...block });
    },
    async deleteMemoryBlock(workId, blockId) {
      const block = memoryBlocks.get(blockId);
      if (block !== undefined && block.workId === workId) memoryBlocks.delete(blockId);
    },

    async listChapterSnapshots(workId, path) {
      return [...chapterSnapshots.values()]
        .filter((snapshot) => snapshot.workId === workId && (path === undefined || snapshot.path === path))
        .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
        .map((snapshot) => ({ ...snapshot }));
    },
    async getChapterSnapshot(workId, snapshotId) {
      const snapshot = chapterSnapshots.get(snapshotId);
      if (snapshot === undefined || snapshot.workId !== workId) return null;
      return { ...snapshot };
    },
    async putChapterSnapshot(snapshot) {
      chapterSnapshots.set(snapshot.id, { ...snapshot });
    },
    async deleteChapterSnapshot(workId, snapshotId) {
      const snapshot = chapterSnapshots.get(snapshotId);
      if (snapshot !== undefined && snapshot.workId === workId) chapterSnapshots.delete(snapshotId);
    },
    async appendWorkEvent(event) {
      workEvents.set(event.id, {
        ...event,
        ...(event.data === undefined ? {} : { data: { ...event.data } }),
      });
    },
    async listWorkEvents(workId) {
      return [...workEvents.values()]
        .filter((event) => event.workId === workId)
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
        .map((event) => ({ ...event, ...(event.data === undefined ? {} : { data: { ...event.data } }) }));
    },

    async listReviewAnnotations(workId, path) {
      return [...reviewAnnotations.values()]
        .filter((annotation) => annotation.workId === workId && (path === undefined || annotation.path === path))
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
        .map((annotation) => ({ ...annotation }));
    },
    async getReviewAnnotation(workId, annotationId) {
      const annotation = reviewAnnotations.get(annotationId);
      if (annotation === undefined || annotation.workId !== workId) return null;
      return { ...annotation };
    },
    async putReviewAnnotation(annotation) {
      reviewAnnotations.set(annotation.id, { ...annotation });
    },
    async deleteReviewAnnotationsForPath(workId, path) {
      let removed = 0;
      for (const [key, annotation] of reviewAnnotations) {
        if (annotation.workId === workId && annotation.path === path) {
          reviewAnnotations.delete(key);
          removed += 1;
        }
      }
      return removed;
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
    async getPromptOverrides() {
      return { ...promptOverrides };
    },
    async savePromptOverrides(next) {
      promptOverrides = normalizePromptOverrides(next);
    },
    async getPluginSettings(pluginId) {
      if (!pluginSettings.has(pluginId)) return null;
      return structuredClone(pluginSettings.get(pluginId));
    },
    async savePluginSettings(pluginId, settings) {
      pluginSettings.set(pluginId, structuredClone(settings));
    },
    reset() {
      sessions.clear();
      works.clear();
      messages.clear();
      documents.clear();
      attachments.clear();
      entities.clear();
      foreshadows.clear();
      memoryBlocks.clear();
      chapterSnapshots.clear();
      workEvents.clear();
      reviewAnnotations.clear();
      vectorRecords.clear();
      skills.clear();
      settings = normalizeModelSettings(seed?.settings);
      modelCatalog = seed?.catalog === undefined ? null : normalizeModelCatalog(seed.catalog);
      preferences = normalizeGenerationPreferences({
        ...DEFAULT_GENERATION_PREFERENCES,
        ...seed?.preferences,
      });
      promptOverrides = normalizePromptOverrides(seed?.promptOverrides);
      pluginSettings = seedPlugins();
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
