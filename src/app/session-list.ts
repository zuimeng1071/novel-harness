import type { Session, Work } from '../core/types.js';

/** 没绑定作品（或原作品已被删除）的会话统一归到这个组。 */
export const UNBOUND_SESSION_GROUP_KEY = '__unbound__';
export const UNBOUND_SESSION_GROUP_TITLE = '未绑定作品';
const SNIPPET_MAX_CHARS = 70;
const SNIPPET_CONTEXT_BEFORE_CHARS = 22;
const SNIPPET_CONTEXT_AFTER_CHARS = 44;

export interface SessionGroup {
  key: string;
  title: string;
  sessions: Session[];
}

export type SessionSearchField = 'title' | 'work' | 'content';

export interface SessionSearchResult {
  session: Session;
  workTitle: string | null;
  field: SessionSearchField;
  snippet: string | null;
}

/** 搜索词统一小写、折叠空白，避免多敲空格或大小写不同就搜不到。 */
export function normalizeSessionQuery(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

/**
 * 从消息 parts 里收集可读文本（只取 text 段，跳过思考与工具调用）。
 * 兼容 parts 缺失或结构不符的历史消息，空消息返回空字符串。
 */
export function sessionMessageText(messages: readonly { parts?: readonly unknown[] }[]): string {
  const texts: string[] = [];
  for (const message of messages) {
    const parts = message.parts;
    if (!Array.isArray(parts)) continue;
    for (const part of parts) {
      if (part === null || typeof part !== 'object') continue;
      const candidate = part as { type?: unknown; text?: unknown };
      if (candidate.type === 'text' && typeof candidate.text === 'string' && candidate.text.trim() !== '') {
        texts.push(candidate.text);
      }
    }
  }
  return texts.join('\n');
}

/** 截取命中词附近的一句内容片段，压平换行并加上省略号。 */
export function snippetAround(text: string, rawQuery: string): string {
  const query = normalizeSessionQuery(rawQuery);
  const flat = text.replace(/\s+/g, ' ').trim();
  if (query === '') return flat.slice(0, SNIPPET_MAX_CHARS);
  const index = flat.toLocaleLowerCase().indexOf(query);
  if (index === -1) return flat.slice(0, SNIPPET_MAX_CHARS);
  const start = Math.max(0, index - SNIPPET_CONTEXT_BEFORE_CHARS);
  const end = Math.min(flat.length, index + query.length + SNIPPET_CONTEXT_AFTER_CHARS);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`;
}

function byUpdatedDesc(left: Session, right: Session): number {
  return right.updatedAt - left.updatedAt;
}

/** 会话所属分组：绑定且仍存在的作品 id；否则统一归未绑定组。分组与展开逻辑共用这一条规则。 */
export function sessionGroupKey(
  session: Pick<Session, 'workspaceId'>,
  works: readonly Work[],
): string {
  return session.workspaceId !== null && works.some((work) => work.id === session.workspaceId)
    ? session.workspaceId
    : UNBOUND_SESSION_GROUP_KEY;
}

/**
 * 按绑定作品把会话分组：有会话的作品各一组（组内最近更新的在前，组间按组内最新活动排序），
 * 未绑定/作品已不存在的会话归「未绑定作品」并固定排在最后。
 */
export function groupSessionsByWork(
  sessions: readonly Session[],
  works: readonly Work[],
): SessionGroup[] {
  const workTitles = new Map(works.map((work) => [work.id, work.title]));
  const buckets = new Map<string, Session[]>();
  for (const session of sessions) {
    const key = sessionGroupKey(session, works);
    const bucket = buckets.get(key);
    if (bucket === undefined) buckets.set(key, [session]);
    else bucket.push(session);
  }
  const groups: SessionGroup[] = [];
  for (const [key, items] of buckets) {
    groups.push({
      key,
      title: key === UNBOUND_SESSION_GROUP_KEY ? UNBOUND_SESSION_GROUP_TITLE : (workTitles.get(key) ?? key),
      sessions: [...items].sort(byUpdatedDesc),
    });
  }
  groups.sort((left, right) => {
    const leftUnbound = left.key === UNBOUND_SESSION_GROUP_KEY ? 1 : 0;
    const rightUnbound = right.key === UNBOUND_SESSION_GROUP_KEY ? 1 : 0;
    return leftUnbound - rightUnbound || (right.sessions[0]?.updatedAt ?? 0) - (left.sessions[0]?.updatedAt ?? 0);
  });
  return groups;
}

export interface SearchSessionsInput {
  sessions: readonly Session[];
  works: readonly Work[];
  query: string;
  /** 每个会话已拼好的纯文本内容；未加载的会话只按标题/作品名匹配。 */
  contentBySession?: ReadonlyMap<string, string>;
}

/**
 * 搜索会话：先匹配标题，再匹配绑定作品名，最后匹配消息内容（内容命中带片段）。
 * 结果按会话最近更新时间倒序；空查询返回空数组。
 */
export function searchSessions({
  sessions,
  works,
  query: rawQuery,
  contentBySession,
}: SearchSessionsInput): SessionSearchResult[] {
  const query = normalizeSessionQuery(rawQuery);
  if (query === '') return [];
  const workTitles = new Map(works.map((work) => [work.id, work.title]));
  const results: SessionSearchResult[] = [];
  for (const session of [...sessions].sort(byUpdatedDesc)) {
    const workTitle =
      session.workspaceId === null ? null : (workTitles.get(session.workspaceId) ?? null);
    if (session.title.toLocaleLowerCase().includes(query)) {
      results.push({ session, workTitle, field: 'title', snippet: null });
      continue;
    }
    if (workTitle !== null && workTitle.toLocaleLowerCase().includes(query)) {
      results.push({ session, workTitle, field: 'work', snippet: null });
      continue;
    }
    const content = contentBySession?.get(session.id) ?? '';
    if (content !== '' && content.toLocaleLowerCase().includes(query)) {
      results.push({ session, workTitle, field: 'content', snippet: snippetAround(content, query) });
    }
  }
  return results;
}
