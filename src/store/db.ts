import { openDB, deleteDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  normalizeMessagePageLimit,
  validateMessagePageCursor,
  type CreateSessionInput,
  type HarnessRepository,
} from '../core/repository.js';
import { newId } from '../core/ids.js';
import type {
  AttachmentRef,
  ChapterSnapshot,
  Foreshadow,
  MemoryBlock,
  ModelSettings,
  ReviewAnnotation,
  Session,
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
import { normalizeModelCatalog, type ModelCatalog } from '../core/model-catalog.js';
import { readLegacyContextWindowTokens } from '../core/context-config.js';
import { normalizeGenerationPreferences } from '../core/preferences.js';
import { normalizePromptOverrides } from '../core/prompt-settings.js';
import { normalizeStoredSkill } from '../core/skills.js';
import { MEMORY_SECTIONS } from '../core/memory-blocks.js';
import { DEFAULT_MODEL_SETTINGS } from '../core/types.js';
import { normalizeModelSettings } from './memory.js';
import { normalizeWorkDescription, normalizeWorkRecord, normalizeWorkTags } from '../core/work-info.js';
import { WEB_SEARCH_PLUGIN_ID } from '../core/web-search-settings.js';

export const DATABASE_NAME = 'novel-harness';
const DATABASE_VERSION = 12;
const PLUGIN_SETTINGS_KEY_PREFIX = 'plugin:';

function pluginSettingsKey(pluginId: string): string {
  return `${PLUGIN_SETTINGS_KEY_PREFIX}${pluginId}`;
}

interface SettingsRow {
  key: string;
  value: unknown;
}

interface ModelCatalogRow {
  key: string;
  value: ModelCatalog;
}

interface NovelHarnessDB extends DBSchema {
  sessions: {
    key: string;
    value: Session;
  };
  works: {
    key: string;
    value: Work;
  };
  messages: {
    key: string;
    value: StoredMessage;
    indexes: { 'by-session': string; 'by-session-time': [string, number, string] };
  };
  documents: {
    key: [string, string];
    value: StoredDocument;
  };
  settings: {
    key: string;
    value: SettingsRow;
  };
  modelCatalog: {
    key: string;
    value: ModelCatalogRow;
  };
  attachments: {
    key: string;
    value: StoredAttachment;
    indexes: { 'by-session': string };
  };
  entities: {
    key: string;
    value: WorkEntity;
    indexes: { 'by-work': string };
  };
  foreshadows: {
    key: string;
    value: Foreshadow;
    indexes: { 'by-work': string };
  };
  memoryBlocks: {
    key: string;
    value: MemoryBlock;
    indexes: { 'by-work': string };
  };
  chapterSnapshots: {
    key: string;
    value: ChapterSnapshot;
    indexes: { 'by-work': string };
  };
  workEvents: {
    key: string;
    value: WorkEvent;
    indexes: { 'by-work': string };
  };
  reviewAnnotations: {
    key: string;
    value: ReviewAnnotation;
    indexes: { 'by-work': string };
  };
  vectorRecords: {
    key: string;
    value: VectorRecord;
    indexes: { 'by-work': string };
  };
  skills: {
    key: string;
    value: Skill;
  };
}

export type HarnessDatabase = IDBPDatabase<NovelHarnessDB>;

export async function openHarnessDatabase(name = DATABASE_NAME): Promise<HarnessDatabase> {
  return openDB<NovelHarnessDB>(name, DATABASE_VERSION, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      if (!db.objectStoreNames.contains('sessions')) {
        db.createObjectStore('sessions', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('messages')) {
        const store = db.createObjectStore('messages', { keyPath: 'id' });
        store.createIndex('by-session', 'sessionId');
        store.createIndex('by-session-time', ['sessionId', 'createdAt', 'id']);
      }
      if (!db.objectStoreNames.contains('documents')) {
        db.createObjectStore('documents', { keyPath: ['workspaceId', 'path'] });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('works')) {
        const works = db.createObjectStore('works', { keyPath: 'id' });
        if (oldVersion >= 1) {
          // v1：每个会话自带一个 ws- 工作区。把它迁成可复用的作品记录，
          // 会话继续指向同一个 id，已有文档无需搬动。
          const sessionsStore = transaction.objectStore('sessions');
          void sessionsStore.getAll().then((sessions) => {
            for (const session of sessions) {
              if (typeof session.workspaceId === 'string' && session.workspaceId !== '') {
                works.put({
                  id: session.workspaceId,
                  title: session.title.trim() || '未命名作品',
                  description: '',
                  tags: [],
                  createdAt: session.createdAt,
                  updatedAt: session.updatedAt,
                });
              }
            }
          });
        }
      }
      if (!db.objectStoreNames.contains('modelCatalog')) {
        db.createObjectStore('modelCatalog', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('attachments')) {
        const store = db.createObjectStore('attachments', { keyPath: 'id' });
        store.createIndex('by-session', 'sessionId');
      }
      if (!db.objectStoreNames.contains('entities')) {
        const store = db.createObjectStore('entities', { keyPath: 'id' });
        store.createIndex('by-work', 'workId');
      }
      if (!db.objectStoreNames.contains('foreshadows')) {
        const store = db.createObjectStore('foreshadows', { keyPath: 'id' });
        store.createIndex('by-work', 'workId');
      }
      if (!db.objectStoreNames.contains('skills')) {
        db.createObjectStore('skills', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('memoryBlocks')) {
        const store = db.createObjectStore('memoryBlocks', { keyPath: 'id' });
        store.createIndex('by-work', 'workId');
      }
      if (!db.objectStoreNames.contains('chapterSnapshots')) {
        const store = db.createObjectStore('chapterSnapshots', { keyPath: 'id' });
        store.createIndex('by-work', 'workId');
      }
      if (!db.objectStoreNames.contains('workEvents')) {
        const store = db.createObjectStore('workEvents', { keyPath: 'id' });
        store.createIndex('by-work', 'workId');
      }
      if (!db.objectStoreNames.contains('reviewAnnotations')) {
        const store = db.createObjectStore('reviewAnnotations', { keyPath: 'id' });
        store.createIndex('by-work', 'workId');
      }
      if (!db.objectStoreNames.contains('vectorRecords')) {
        const store = db.createObjectStore('vectorRecords', { keyPath: 'id' });
        store.createIndex('by-work', 'workId');
      }
      if (oldVersion > 0 && oldVersion < 8) {
        // v8：历史消息按会话 + 时间 + id 游标分页；老库补建复合索引，不搬动消息数据。
        const messagesStore = transaction.objectStore('messages');
        const rawIndexNames = messagesStore.indexNames as unknown as { contains(name: string): boolean };
        if (!rawIndexNames.contains('by-session-time')) {
          messagesStore.createIndex('by-session-time', ['sessionId', 'createdAt', 'id']);
        }
      }
      const rawStoreNames = db.objectStoreNames as unknown as { contains(name: string): boolean };
      if (oldVersion > 0 && oldVersion < 7 && rawStoreNames.contains('styleSkills')) {
        // v6 → v7：旧式“文风 Skills”升级为通用 Skills（补 modes 字段，保留作者导入/编辑内容）。
        const legacyTx = transaction as unknown as {
          objectStore(name: string): { getAll(): Promise<Skill[]> };
        };
        const legacyRows = legacyTx.objectStore('styleSkills').getAll();
        const targetStore = transaction.objectStore('skills');
        void legacyRows
          .then((rows) => {
            for (const row of rows) {
              void targetStore.put(normalizeStoredSkill({ ...row, modes: row.modes ?? [] }));
            }
          })
          .catch(() => {
            // 旧库读取失败不应阻断升级；预设会在启动时重新补建。
          });
      }
    },
  });
}

export async function deleteHarnessDatabase(name = DATABASE_NAME): Promise<void> {
  await deleteDB(name);
}

/**
 * IndexedDB 实现。会话、消息、作品文档各一张表；设置放一行。
 * 文档主键是 [workspaceId, path]；所有写入都按单键覆盖，天然幂等。
 */
export function createIdbRepository(db: HarnessDatabase): HarnessRepository {
  return {
    async listSessions() {
      const rows = await db.getAll('sessions');
      return rows.sort((a, b) => b.updatedAt - a.updatedAt);
    },
    async getSession(id) {
      return (await db.get('sessions', id)) ?? null;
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
      await db.put('sessions', session);
      return session;
    },
    async updateSession(id, patch) {
      const tx = db.transaction('sessions', 'readwrite');
      const session = await tx.store.get(id);
      if (session === undefined) {
        await tx.done;
        return;
      }
      if (patch.title !== undefined) session.title = patch.title;
      if ('mode' in patch) session.mode = patch.mode ?? null;
      if ('workspaceId' in patch) session.workspaceId = patch.workspaceId ?? null;
      if (patch.contextSummary !== undefined) session.contextSummary = patch.contextSummary;
      if (patch.contextCutoffMessageId !== undefined) session.contextCutoffMessageId = patch.contextCutoffMessageId;
      if (patch.contextCompactedAt !== undefined) session.contextCompactedAt = patch.contextCompactedAt;
      if ('contextPins' in patch) {
        if (patch.contextPins === null || patch.contextPins === undefined) delete session.contextPins;
        else session.contextPins = patch.contextPins;
      }
      if ('contextManifest' in patch) {
        if (patch.contextManifest === null || patch.contextManifest === undefined) delete session.contextManifest;
        else session.contextManifest = patch.contextManifest;
      }
      if ('goal' in patch) session.goal = patch.goal ?? null;
      if (patch.planMode !== undefined) session.planMode = patch.planMode;
      if ('planReview' in patch) session.planReview = patch.planReview ?? null;
      if (patch.todos !== undefined) session.todos = patch.todos.map((todo) => ({ ...todo }));
      session.updatedAt = Date.now();
      await tx.store.put(session);
      await tx.done;
    },
    async touchSession(id, at = Date.now()) {
      const tx = db.transaction('sessions', 'readwrite');
      const session = await tx.store.get(id);
      if (session !== undefined) {
        session.updatedAt = Math.max(session.updatedAt, at);
        await tx.store.put(session);
      }
      await tx.done;
    },
    async deleteSession(id) {
      const tx = db.transaction(['sessions', 'messages', 'attachments'], 'readwrite');
      const session = await tx.objectStore('sessions').get(id);
      if (session === undefined) {
        await tx.done;
        return;
      }
      await tx.objectStore('sessions').delete(id);
      const messageKeys = await tx.objectStore('messages').index('by-session').getAllKeys(id);
      for (const key of messageKeys) {
        await tx.objectStore('messages').delete(key);
      }
      const attachmentKeys = await tx.objectStore('attachments').index('by-session').getAllKeys(id);
      for (const key of attachmentKeys) {
        await tx.objectStore('attachments').delete(key);
      }
      await tx.done;
    },

    async listWorks() {
      const rows = await db.getAll('works');
      return rows.sort((a, b) => b.updatedAt - a.updatedAt).map(normalizeWorkRecord);
    },
    async getWork(id) {
      const work = await db.get('works', id);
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
      await db.put('works', work);
      return normalizeWorkRecord(work);
    },
    async updateWork(id, patch) {
      const tx = db.transaction('works', 'readwrite');
      const work = await tx.store.get(id);
      if (work !== undefined) {
        if (patch.title !== undefined && patch.title.trim() !== '') work.title = patch.title.trim();
        if (patch.description !== undefined) work.description = normalizeWorkDescription(patch.description);
        if (patch.tags !== undefined) work.tags = normalizeWorkTags(patch.tags);
        work.updatedAt = Date.now();
        await tx.store.put(work);
      }
      await tx.done;
    },
    async deleteWork(id) {
      const tx = db.transaction(
        [
          'works',
          'documents',
          'sessions',
          'entities',
          'foreshadows',
          'memoryBlocks',
          'chapterSnapshots',
          'workEvents',
          'reviewAnnotations',
          'vectorRecords',
        ],
        'readwrite',
      );
      const work = await tx.objectStore('works').get(id);
      if (work === undefined) {
        await tx.done;
        return;
      }
      await tx.objectStore('works').delete(id);
      const documentKeys = await tx.objectStore('documents').getAllKeys();
      for (const key of documentKeys) {
        if (key[0] === id) await tx.objectStore('documents').delete(key);
      }
      const entityKeys = await tx.objectStore('entities').index('by-work').getAllKeys(id);
      for (const key of entityKeys) {
        await tx.objectStore('entities').delete(key);
      }
      const foreshadowKeys = await tx.objectStore('foreshadows').index('by-work').getAllKeys(id);
      for (const key of foreshadowKeys) {
        await tx.objectStore('foreshadows').delete(key);
      }
      const memoryBlockKeys = await tx.objectStore('memoryBlocks').index('by-work').getAllKeys(id);
      for (const key of memoryBlockKeys) {
        await tx.objectStore('memoryBlocks').delete(key);
      }
      const snapshotKeys = await tx.objectStore('chapterSnapshots').index('by-work').getAllKeys(id);
      for (const key of snapshotKeys) {
        await tx.objectStore('chapterSnapshots').delete(key);
      }
      const eventKeys = await tx.objectStore('workEvents').index('by-work').getAllKeys(id);
      for (const key of eventKeys) {
        await tx.objectStore('workEvents').delete(key);
      }
      const annotationKeys = await tx.objectStore('reviewAnnotations').index('by-work').getAllKeys(id);
      for (const key of annotationKeys) {
        await tx.objectStore('reviewAnnotations').delete(key);
      }
      const vectorKeys = await tx.objectStore('vectorRecords').index('by-work').getAllKeys(id);
      for (const key of vectorKeys) {
        await tx.objectStore('vectorRecords').delete(key);
      }
      const sessionsStore = tx.objectStore('sessions');
      const sessionKeys = await sessionsStore.getAllKeys();
      for (const sessionKey of sessionKeys) {
        const session = await sessionsStore.get(sessionKey);
        if (session?.workspaceId === id) {
          session.workspaceId = null;
          await sessionsStore.put(session);
        }
      }
      await tx.done;
    },

    async listMessages(sessionId) {
      const rows = await db.getAllFromIndex('messages', 'by-session', sessionId);
      return rows.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    },
    async listMessagePage(sessionId, options) {
      const limit = normalizeMessagePageLimit(options.limit);
      const before = options.before;
      validateMessagePageCursor(before);
      const tx = db.transaction('messages', 'readonly');
      const index = tx.store.index('by-session-time');
      const lower = [sessionId];
      const range =
        before === undefined
          ? IDBKeyRange.bound(lower, [sessionId, []])
          : IDBKeyRange.bound(lower, [sessionId, before.createdAt, before.id], false, true);
      const collected: StoredMessage[] = [];
      let hasMore = false;
      let cursor = await index.openCursor(range, 'prev');
      while (cursor !== null) {
        if (collected.length >= limit) {
          hasMore = true;
          break;
        }
        collected.push(cursor.value);
        cursor = await cursor.continue();
      }
      await tx.done;
      return { messages: collected.reverse(), hasMore };
    },
    async countMessages(sessionId) {
      return db.countFromIndex('messages', 'by-session', sessionId);
    },
    async putMessage(message) {
      await db.put('messages', message);
    },

    async listDocuments(workspaceId) {
      const rows = await db.getAll('documents');
      return rows
        .filter((document) => document.workspaceId === workspaceId)
        .sort((a, b) => a.path.localeCompare(b.path, 'zh-Hans-CN'));
    },
    async getDocument(workspaceId, path) {
      return (await db.get('documents', [workspaceId, path])) ?? null;
    },
    async putDocument(document) {
      const tx = db.transaction(['documents', 'works'], 'readwrite');
      await tx.objectStore('documents').put(document);
      const work = await tx.objectStore('works').get(document.workspaceId);
      if (work !== undefined) {
        work.updatedAt = Date.now();
        await tx.objectStore('works').put(work);
      }
      await tx.done;
    },
    /** 比较与写入在同一个读写事务里完成：事务未提交前别的会话读不到中间状态，也不会插进提交。 */
    async createDocumentIfAbsent(document) {
      const tx = db.transaction(['documents', 'works'], 'readwrite');
      const documents = tx.objectStore('documents');
      const current = await documents.get([document.workspaceId, document.path]);
      if (current !== undefined) {
        await tx.done;
        return { ok: false, current };
      }
      await documents.put(document);
      const work = await tx.objectStore('works').get(document.workspaceId);
      if (work !== undefined) {
        work.updatedAt = Date.now();
        await tx.objectStore('works').put(work);
      }
      await tx.done;
      return { ok: true, current: null };
    },
    async replaceDocumentIfUnchanged(document, expectedUpdatedAt) {
      const tx = db.transaction(['documents', 'works'], 'readwrite');
      const documents = tx.objectStore('documents');
      const current = await documents.get([document.workspaceId, document.path]);
      if (current === undefined || current.updatedAt !== expectedUpdatedAt) {
        await tx.done;
        return { ok: false, current: current ?? null };
      }
      await documents.put(document);
      const work = await tx.objectStore('works').get(document.workspaceId);
      if (work !== undefined) {
        work.updatedAt = Date.now();
        await tx.objectStore('works').put(work);
      }
      await tx.done;
      return { ok: true, current: null };
    },
    async deleteDocument(workspaceId, path) {
      await db.delete('documents', [workspaceId, path]);
    },
    async listVectorRecords(workId) {
      const rows = await db.getAllFromIndex('vectorRecords', 'by-work', workId);
      return rows.filter((record) => record.workId === workId);
    },
    async replaceVectorRecords(workId, records) {
      const tx = db.transaction('vectorRecords', 'readwrite');
      const existing = await tx.store.index('by-work').getAllKeys(workId);
      for (const key of existing) {
        await tx.store.delete(key);
      }
      for (const record of records) {
        if (record.workId === workId) await tx.store.put(record);
      }
      await tx.done;
    },

    async putAttachment(attachment) {
      await db.put('attachments', attachment);
    },
    async listAttachments(sessionId): Promise<AttachmentRef[]> {
      const rows = await db.getAllFromIndex('attachments', 'by-session', sessionId);
      return rows
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
        .map(attachmentRefOf);
    },
    async getAttachment(sessionId, attachmentId) {
      const attachment = await db.get('attachments', attachmentId);
      if (attachment === undefined || attachment.sessionId !== sessionId) return null;
      return attachment;
    },

    async listEntities(workId) {
      const rows = await db.getAllFromIndex('entities', 'by-work', workId);
      return rows.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN') || a.id.localeCompare(b.id));
    },
    async getEntity(workId, entityId) {
      const entity = await db.get('entities', entityId);
      if (entity === undefined || entity.workId !== workId) return null;
      return entity;
    },
    async putEntity(entity) {
      await db.put('entities', entity);
    },
    async deleteEntity(workId, entityId) {
      const entity = await db.get('entities', entityId);
      if (entity !== undefined && entity.workId === workId) await db.delete('entities', entityId);
    },

    async listForeshadows(workId) {
      const rows = await db.getAllFromIndex('foreshadows', 'by-work', workId);
      return rows.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    },
    async getForeshadow(workId, foreshadowId) {
      const item = await db.get('foreshadows', foreshadowId);
      if (item === undefined || item.workId !== workId) return null;
      return item;
    },
    async putForeshadow(foreshadow) {
      await db.put('foreshadows', foreshadow);
    },
    async deleteForeshadow(workId, foreshadowId) {
      const item = await db.get('foreshadows', foreshadowId);
      if (item !== undefined && item.workId === workId) await db.delete('foreshadows', foreshadowId);
    },

    async listMemoryBlocks(workId) {
      const rows = await db.getAllFromIndex('memoryBlocks', 'by-work', workId);
      const rank = (section: MemoryBlock['section']): number => MEMORY_SECTIONS.indexOf(section);
      return rows.sort(
        (a, b) =>
          rank(a.section) - rank(b.section) ||
          a.sourceChapter - b.sourceChapter ||
          a.createdAt - b.createdAt ||
          a.id.localeCompare(b.id),
      );
    },
    async getMemoryBlock(workId, blockId) {
      const block = await db.get('memoryBlocks', blockId);
      if (block === undefined || block.workId !== workId) return null;
      return block;
    },
    async putMemoryBlock(block) {
      await db.put('memoryBlocks', block);
    },
    async deleteMemoryBlock(workId, blockId) {
      const block = await db.get('memoryBlocks', blockId);
      if (block !== undefined && block.workId === workId) await db.delete('memoryBlocks', blockId);
    },

    async listChapterSnapshots(workId, path) {
      const rows = await db.getAllFromIndex('chapterSnapshots', 'by-work', workId);
      return rows
        .filter((snapshot) => path === undefined || snapshot.path === path)
        .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
    },
    async getChapterSnapshot(workId, snapshotId) {
      const snapshot = await db.get('chapterSnapshots', snapshotId);
      if (snapshot === undefined || snapshot.workId !== workId) return null;
      return snapshot;
    },
    async putChapterSnapshot(snapshot) {
      await db.put('chapterSnapshots', snapshot);
    },
    async deleteChapterSnapshot(workId, snapshotId) {
      const snapshot = await db.get('chapterSnapshots', snapshotId);
      if (snapshot !== undefined && snapshot.workId === workId) await db.delete('chapterSnapshots', snapshotId);
    },
    async appendWorkEvent(event) {
      await db.put('workEvents', event);
    },
    async listWorkEvents(workId) {
      const rows = await db.getAllFromIndex('workEvents', 'by-work', workId);
      return rows.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    },

    async listReviewAnnotations(workId, path) {
      const rows = await db.getAllFromIndex('reviewAnnotations', 'by-work', workId);
      return rows
        .filter((annotation) => path === undefined || annotation.path === path)
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    },
    async getReviewAnnotation(workId, annotationId) {
      const annotation = await db.get('reviewAnnotations', annotationId);
      if (annotation === undefined || annotation.workId !== workId) return null;
      return annotation;
    },
    async putReviewAnnotation(annotation) {
      await db.put('reviewAnnotations', annotation);
    },
    async deleteReviewAnnotationsForPath(workId, path) {
      const tx = db.transaction('reviewAnnotations', 'readwrite');
      const rows = await tx.store.index('by-work').getAll(workId);
      let removed = 0;
      for (const row of rows) {
        if (row.path !== path) continue;
        await tx.store.delete(row.id);
        removed += 1;
      }
      await tx.done;
      return removed;
    },

    async listSkills() {
      const rows = await db.getAll('skills');
      return rows
        .map((skill) => normalizeStoredSkill(skill))
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    },
    async putSkill(skill) {
      await db.put('skills', normalizeStoredSkill(skill));
    },
    async deleteSkill(id) {
      await db.delete('skills', id);
    },

    async getSettings() {
      const row = await db.get('settings', 'model');
      return row === undefined
        ? { ...DEFAULT_MODEL_SETTINGS }
        : normalizeModelSettings(row.value as Partial<ModelSettings>);
    },
    async saveSettings(settings) {
      const normalized = normalizeModelSettings(settings);
      await db.put('settings', { key: 'model', value: normalized });
    },
    async getModelCatalog() {
      const [row, preferencesRow] = await Promise.all([
        db.get('modelCatalog', 'catalog'),
        db.get('settings', 'preferences'),
      ]);
      if (row === undefined) return null;
      const legacyWindow = readLegacyContextWindowTokens(preferencesRow?.value);
      return normalizeModelCatalog(
        row.value,
        Date.now(),
        legacyWindow === undefined ? {} : { fallbackContextWindowTokens: legacyWindow },
      );
    },
    async saveModelCatalog(catalog) {
      await db.put('modelCatalog', { key: 'catalog', value: normalizeModelCatalog(catalog) });
    },
    async getGenerationPreferences() {
      const row = await db.get('settings', 'preferences');
      return normalizeGenerationPreferences(row?.value);
    },
    async saveGenerationPreferences(preferences) {
      await db.put('settings', { key: 'preferences', value: normalizeGenerationPreferences(preferences) });
    },
    async getPromptOverrides() {
      const row = await db.get('settings', 'promptOverrides');
      return normalizePromptOverrides(row?.value);
    },
    async savePromptOverrides(overrides) {
      await db.put('settings', { key: 'promptOverrides', value: normalizePromptOverrides(overrides) });
    },
    async getPluginSettings(pluginId) {
      const row = await db.get('settings', pluginSettingsKey(pluginId));
      if (row !== undefined) return row.value;
      // 兼容 0.1.2 之前把联网搜索存在独立 webSearch 键里的数据；新保存只写插件键。
      if (pluginId === WEB_SEARCH_PLUGIN_ID) {
        const legacy = await db.get('settings', 'webSearch');
        if (legacy !== undefined) return legacy.value;
      }
      return null;
    },
    async savePluginSettings(pluginId, settings) {
      await db.put('settings', { key: pluginSettingsKey(pluginId), value: settings });
    },
  };
}
