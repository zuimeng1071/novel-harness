import {
  MAX_ATTACHMENT_FILES,
  validateAttachmentInput,
  type AttachmentInput,
} from '../core/attachments.js';

export const DRAFT_STORAGE_PREFIX = 'novel-harness:draft:v1:';

/** localStorage 的最小接口，便于测试替换。 */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SessionDraft {
  draft: string;
  pending: AttachmentInput[];
}

/** 会话草稿在 localStorage 中的唯一 key（带版本前缀，避免与旧格式冲突）。 */
export function draftStorageKey(sessionId: string): string {
  return `${DRAFT_STORAGE_PREFIX}${sessionId}`;
}

/** 返回浏览器 localStorage；无 window、禁用存储或访问抛错时返回 null，不阻断聊天。 */
export function browserDraftStorage(): DraftStorage | null {
  try {
    if (typeof window === 'undefined' || window.localStorage === undefined) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 读取会话草稿与待发送附件；无记录、JSON 损坏、字段非法或存储不可用时安全回退为空。
 * 附件逐条重新校验，最多恢复 MAX_ATTACHMENT_FILES 个。
 */
export function loadSessionDraft(
  storage: DraftStorage | null | undefined,
  sessionId: string,
): SessionDraft {
  const empty: SessionDraft = { draft: '', pending: [] };
  if (storage === null || storage === undefined || sessionId.trim() === '') return empty;
  try {
    const raw = storage.getItem(draftStorageKey(sessionId));
    if (raw === null) return empty;
    const parsed = JSON.parse(raw) as { draft?: unknown; pending?: unknown } | null;
    if (parsed === null || typeof parsed !== 'object') return empty;
    const draft = typeof parsed.draft === 'string' ? parsed.draft : '';
    const pending: AttachmentInput[] = [];
    if (Array.isArray(parsed.pending)) {
      for (const item of parsed.pending) {
        if (pending.length >= MAX_ATTACHMENT_FILES) break;
        if (item === null || typeof item !== 'object') continue;
        const rawItem = item as Record<string, unknown>;
        if (
          typeof rawItem.name !== 'string' ||
          typeof rawItem.mime !== 'string' ||
          typeof rawItem.bytes !== 'number' ||
          typeof rawItem.text !== 'string'
        ) {
          continue;
        }
        const checked = validateAttachmentInput({
          name: rawItem.name,
          mime: rawItem.mime,
          bytes: rawItem.bytes,
          text: rawItem.text,
        });
        if (checked.ok) pending.push(checked.value);
      }
    }
    return { draft, pending };
  } catch {
    return empty;
  }
}

/** 保存或清空会话草稿；空草稿且无附件时移除记录。配额/禁用存储失败返回 false，不抛错。 */
export function saveSessionDraft(
  storage: DraftStorage | null | undefined,
  sessionId: string,
  draft: string,
  pending: readonly AttachmentInput[],
): boolean {
  if (storage === null || storage === undefined || sessionId.trim() === '') return false;
  try {
    const key = draftStorageKey(sessionId);
    if (draft === '' && pending.length === 0) {
      storage.removeItem(key);
      return true;
    }
    storage.setItem(
      key,
      JSON.stringify({
        version: 1,
        draft,
        pending: pending.slice(0, MAX_ATTACHMENT_FILES),
        savedAt: Date.now(),
      }),
    );
    return true;
  } catch {
    return false;
  }
}
