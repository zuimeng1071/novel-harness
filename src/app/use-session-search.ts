import { useEffect, useState } from 'react';
import type { HarnessRepository } from '../core/repository.js';
import type { Session } from '../core/types.js';
import { normalizeSessionQuery, sessionMessageText } from './session-list.js';

const CONTENT_SEARCH_DEBOUNCE_MS = 180;

export interface SessionContentSearchState {
  contentBySession: ReadonlyMap<string, string>;
  searching: boolean;
  /** 有会话的消息读取失败时置位，界面据此提示「结果可能不全」，不静默当成没搜到。 */
  failed: boolean;
}

interface LoadedSessionContent {
  sessionId: string;
  text: string;
  failed: boolean;
}

async function loadSessionContent(
  repo: HarnessRepository,
  sessionId: string,
): Promise<LoadedSessionContent> {
  try {
    return { sessionId, text: sessionMessageText(await repo.listMessages(sessionId)), failed: false };
  } catch {
    return { sessionId, text: '', failed: true };
  }
}

/**
 * 按会话 id 异步读取消息文本，供侧栏内容搜索使用；输入停顿后才扫描，查询清空即释放。
 * 任何会话读取失败都会体现在 failed 上，而不是悄悄返回空内容。
 */
export function useSessionContentSearch(
  query: string,
  sessions: readonly Session[],
  repo: HarnessRepository | null,
): SessionContentSearchState {
  const [contentBySession, setContentBySession] = useState<ReadonlyMap<string, string>>(new Map());
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (normalizeSessionQuery(query) === '' || repo === null) {
      setContentBySession(new Map());
      setSearching(false);
      setFailed(false);
      return undefined;
    }
    let cancelled = false;
    setSearching(true);
    setFailed(false);
    const timer = window.setTimeout(() => {
      Promise.all(sessions.map((session) => loadSessionContent(repo, session.id)))
        .then((entries) => {
          if (cancelled) return;
          setContentBySession(new Map(entries.map((entry) => [entry.sessionId, entry.text])));
          setFailed(entries.some((entry) => entry.failed));
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, CONTENT_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, sessions, repo]);

  return { contentBySession, searching, failed };
}
