import { useCallback, useEffect, useRef, useState } from 'react';
import { runAgentTurn } from '../core/agent.js';
import { compactSessionContext } from '../core/compaction.js';
import { newId } from '../core/ids.js';
import {
  catalogFromLegacySettings,
  createDefaultModelCatalog,
  EMPTY_MODEL_CATALOG,
  isActiveModelConfigured,
  isDefaultLegacySettings,
  normalizeModelCatalog,
  resolveActiveModel,
  type ModelCatalog,
} from '../core/model-catalog.js';
import type { HarnessRepository } from '../core/repository.js';
import {
  DEFAULT_GENERATION_PREFERENCES,
  normalizeGenerationPreferences,
  type GenerationPreferences,
} from '../core/preferences.js';
import type { ChatMessage, ModelSettings, Session, SessionMode, StoredDocument, StoredMessage, Work } from '../core/types.js';
import { summarizeSessionUsage } from '../core/usage.js';
import { createIdbRepository, openHarnessDatabase } from '../store/db.js';
import { resolvePlatformFetch } from '../platform/fetch.js';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useHarness() {
  const repoRef = useRef<HarnessRepository | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runTokenRef = useRef(0);
  const loadTokenRef = useRef(0);

  const [ready, setReady] = useState(false);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [works, setWorks] = useState<Work[]>([]);
  const [currentSession, setCurrentSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [catalog, setCatalog] = useState<ModelCatalog>(EMPTY_MODEL_CATALOG);
  const [settings, setSettings] = useState<ModelSettings | null>(null);
  const [preferences, setPreferences] = useState<GenerationPreferences>(DEFAULT_GENERATION_PREFERENCES);
  const [running, setRunning] = useState(false);
  const [liveMessage, setLiveMessage] = useState<ChatMessage | null>(null);
  const [runStatus, setRunStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const modelConfigured = isActiveModelConfigured(catalog);

  const loadSession = useCallback(async (id: string): Promise<void> => {
    const repo = repoRef.current;
    if (repo === null) return;
    const token = ++loadTokenRef.current;
    abortRef.current?.abort();
    abortRef.current = null;
    runTokenRef.current += 1;
    setRunning(false);
    setLiveMessage(null);
    setRunStatus(null);
    setError(null);
    setCanRetry(false);
    const session = await repo.getSession(id);
    if (session === null || token !== loadTokenRef.current) return;
    const [storedMessages, docs] = await Promise.all([
      repo.listMessages(id),
      session.workspaceId === null ? Promise.resolve([]) : repo.listDocuments(session.workspaceId),
    ]);
    if (token !== loadTokenRef.current) return;
    setCurrentSession(session);
    setMessages(storedMessages);
    setDocuments(docs);
  }, []);

  useEffect(() => {
    let disposed = false;
    void (async () => {
      try {
        const db = await openHarnessDatabase();
        if (disposed) return;
        const repo = createIdbRepository(db);
        repoRef.current = repo;
        const [list, storedSettings, storedWorks, storedCatalog, storedPreferences] = await Promise.all([
          repo.listSessions(),
          repo.getSettings(),
          repo.listWorks(),
          repo.getModelCatalog(),
          repo.getGenerationPreferences(),
        ]);
        if (disposed) return;
        const initialCatalog =
          storedCatalog === null
            ? isDefaultLegacySettings(storedSettings)
              ? createDefaultModelCatalog()
              : catalogFromLegacySettings(storedSettings)
            : storedCatalog;
        if (storedCatalog === null) await repo.saveModelCatalog(initialCatalog);
        if (disposed) return;
        const normalizedCatalog = normalizeModelCatalog(initialCatalog);
        setCatalog(normalizedCatalog);
        setSettings(resolveActiveModel(normalizedCatalog)?.settings ?? null);
        setPreferences(normalizeGenerationPreferences(storedPreferences));
        setWorks(storedWorks);
        let all = list;
        if (all.length === 0) {
          const fresh = await repo.createSession({ mode: null });
          all = [fresh];
        }
        if (disposed) return;
        setSessions(all);
        setReady(true);
        await loadSession(all[0]!.id);
      } catch (caught) {
        if (!disposed) setError(`本地存储打开失败：${messageOf(caught)}`);
      }
    })();
    return () => {
      disposed = true;
      abortRef.current?.abort();
    };
  }, [loadSession]);

  const refreshSessions = useCallback(async (): Promise<void> => {
    const repo = repoRef.current;
    if (repo === null) return;
    setSessions(await repo.listSessions());
  }, []);

  const newSession = useCallback(async (): Promise<void> => {
    const repo = repoRef.current;
    if (repo === null) return;
    const created = await repo.createSession({ mode: null });
    await refreshSessions();
    await loadSession(created.id);
    setSidebarOpen(false);
    setFocusSignal((value) => value + 1);
  }, [loadSession, refreshSessions]);

  const selectSession = useCallback(
    async (id: string): Promise<void> => {
      if (id === currentSession?.id) {
        setSidebarOpen(false);
        return;
      }
      await loadSession(id);
      setSidebarOpen(false);
    },
    [currentSession?.id, loadSession],
  );

  const renameSession = useCallback(
    async (session: Session): Promise<void> => {
      const repo = repoRef.current;
      if (repo === null) return;
      const next = window.prompt('重命名会话', session.title);
      if (next === null) return;
      const title = next.trim();
      if (title === '') return;
      await repo.updateSession(session.id, { title });
      await refreshSessions();
      if (session.id === currentSession?.id) {
        setCurrentSession((previous) => (previous === null ? null : { ...previous, title }));
      }
    },
    [currentSession?.id, refreshSessions],
  );

  const deleteSession = useCallback(
    async (session: Session): Promise<void> => {
      const repo = repoRef.current;
      if (repo === null) return;
      if (!window.confirm(`删除会话「${session.title}」及其聊天记录？作品文档不会被删除。此操作不能撤销。`)) return;
      if (session.id === currentSession?.id) {
        abortRef.current?.abort();
      }
      await repo.deleteSession(session.id);
      const remaining = await repo.listSessions();
      if (session.id !== currentSession?.id) {
        setSessions(remaining);
        return;
      }
      let next = remaining[0];
      if (next === undefined) {
        next = await repo.createSession({ mode: null });
        remaining.push(next);
      }
      setSessions(remaining);
      await loadSession(next.id);
      setSidebarOpen(false);
    },
    [currentSession?.id, loadSession],
  );

  const updateMode = useCallback(async (mode: SessionMode | null): Promise<void> => {
    const repo = repoRef.current;
    const session = currentSession;
    if (repo === null || session === null) return;
    await repo.updateSession(session.id, { mode });
    setCurrentSession((previous) => (previous === null ? null : { ...previous, mode }));
    await refreshSessions();
  }, [currentSession, refreshSessions]);

  const chooseMode = useCallback(
    async (mode: SessionMode): Promise<void> => {
      await updateMode(mode);
      setFocusSignal((value) => value + 1);
    },
    [updateMode],
  );

  const bindWork = useCallback(
    async (workId: string | null): Promise<void> => {
      const repo = repoRef.current;
      const session = currentSession;
      if (repo === null || session === null || running) return;
      await repo.updateSession(session.id, { workspaceId: workId });
      setCurrentSession((previous) => (previous === null ? null : { ...previous, workspaceId: workId }));
      setDocuments(workId === null ? [] : await repo.listDocuments(workId));
      if (workId === null) setWorkspaceOpen(false);
      await refreshSessions();
    },
    [currentSession, refreshSessions, running],
  );

  const createWork = useCallback(
    async (title: string): Promise<void> => {
      const repo = repoRef.current;
      const session = currentSession;
      const cleanTitle = title.trim();
      if (repo === null || session === null || running || cleanTitle === '') return;
      const work = await repo.createWork({ title: cleanTitle });
      await repo.updateSession(session.id, { workspaceId: work.id });
      setWorks(await repo.listWorks());
      setCurrentSession((previous) => (previous === null ? null : { ...previous, workspaceId: work.id }));
      setDocuments([]);
      await refreshSessions();
    },
    [currentSession, refreshSessions, running],
  );

  const compactContext = useCallback(async (): Promise<void> => {
    const repo = repoRef.current;
    const session = currentSession;
    if (repo === null || session === null || running) return;
    if (!modelConfigured || settings === null) {
      setError(null);
      setSettingsOpen(true);
      return;
    }
    const runToken = ++runTokenRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setLiveMessage(null);
    setRunStatus('正在压缩上下文…');
    setError(null);
    setCanRetry(false);
    try {
      const result = await compactSessionContext({
        repo,
        session,
        settings,
        mode: 'manual',
        fetchImpl: resolvePlatformFetch(),
        signal: controller.signal,
        retryAttempts: preferences.maxRetries + 1,
      });
      if (runToken !== runTokenRef.current) return;
      const [list, storedMessages] = await Promise.all([repo.listSessions(), repo.listMessages(session.id)]);
      if (runToken !== runTokenRef.current) return;
      setSessions(list);
      setCurrentSession(list.find((item) => item.id === session.id) ?? null);
      setMessages(storedMessages);
      if (!result.compacted) {
        if (result.reason === 'empty') setError('当前没有可压缩的对话上下文。');
        else if (result.error !== undefined) setError(`上下文压缩失败：${result.error}`);
      }
    } catch (caught) {
      if (runToken === runTokenRef.current && !(caught instanceof Error && caught.name === 'AbortError')) {
        setError(messageOf(caught));
      }
    } finally {
      if (runToken === runTokenRef.current) {
        abortRef.current = null;
        setRunning(false);
        setLiveMessage(null);
        setRunStatus(null);
      }
    }
  }, [currentSession, modelConfigured, preferences.maxRetries, running, settings]);

  const executeTurn = useCallback(
    async (text: string, retryLastUser: boolean): Promise<void> => {
      const repo = repoRef.current;
      const session = currentSession;
      if (repo === null || session === null || running) return;
      if (!modelConfigured || settings === null) {
        setError(null);
        setSettingsOpen(true);
        return;
      }

      const runToken = ++runTokenRef.current;
      const controller = new AbortController();
      abortRef.current = controller;
      setRunning(true);
      setLiveMessage(null);
      setRunStatus(null);
      setError(null);
      setCanRetry(false);

      if (!retryLastUser) {
        const optimistic: StoredMessage = {
          id: newId('local'),
          sessionId: session.id,
          role: 'user',
          parts: [{ type: 'text', text: text.trim() }],
          createdAt: Date.now(),
        };
        setMessages((previous) => [...previous, optimistic]);
      }

      try {
        const result = await runAgentTurn({
          repo,
          session,
          userText: text,
          retryLastUser,
          settings,
          preferences,
          fetchImpl: resolvePlatformFetch(),
          signal: controller.signal,
          onUpdate: (message) => {
            if (runToken === runTokenRef.current) setLiveMessage(message);
          },
          onStatus: (text) => {
            if (runToken === runTokenRef.current) setRunStatus(text);
          },
        });
        if (runToken !== runTokenRef.current) return;
        const list = await repo.listSessions();
        const fresh = list.find((item) => item.id === session.id) ?? null;
        const [storedMessages, docs, nextWorks] = await Promise.all([
          repo.listMessages(session.id),
          fresh?.workspaceId === null || fresh?.workspaceId === undefined
            ? Promise.resolve([] as StoredDocument[])
            : repo.listDocuments(fresh.workspaceId),
          repo.listWorks(),
        ]);
        if (runToken !== runTokenRef.current) return;
        setMessages(storedMessages);
        setDocuments(docs);
        setSessions(list);
        setCurrentSession(fresh);
        setWorks(nextWorks);
        if (result.error !== null) {
          setError(result.error);
          setCanRetry(true);
        }
      } catch (caught) {
        if (runToken === runTokenRef.current) {
          setError(messageOf(caught));
          setCanRetry(false);
          const storedMessages = await repo.listMessages(session.id).catch(() => []);
          setMessages(storedMessages);
        }
      } finally {
        if (runToken === runTokenRef.current) {
          abortRef.current = null;
          setRunning(false);
          setLiveMessage(null);
          setRunStatus(null);
        }
      }
    },
    [currentSession, modelConfigured, preferences, running, settings],
  );

  const sendMessage = useCallback(
    async (text: string): Promise<void> => {
      if (text.trim() === '/compact') {
        await compactContext();
        return;
      }
      await executeTurn(text, false);
    },
    [compactContext, executeTurn],
  );

  const retryLast = useCallback(async (): Promise<void> => {
    if (!canRetry || running || currentSession === null) return;
    await executeTurn('', true);
  }, [canRetry, currentSession, executeTurn, running]);

  const stop = useCallback((): void => {
    abortRef.current?.abort();
  }, []);

  const saveSettings = useCallback(
    async (next: ModelCatalog, nextPreferences: GenerationPreferences): Promise<void> => {
    const repo = repoRef.current;
    if (repo === null) return;
    const normalized = normalizeModelCatalog(next);
    const normalizedPreferences = normalizeGenerationPreferences(nextPreferences);
    await repo.saveModelCatalog(normalized);
    await repo.saveGenerationPreferences(normalizedPreferences);
    setCatalog(normalized);
    setSettings(resolveActiveModel(normalized)?.settings ?? null);
    setPreferences(normalizedPreferences);
  }, []);

  const handleDocumentsChanged = useCallback((next: StoredDocument[]): void => {
    setDocuments(next);
  }, []);
  const usageSummary = summarizeSessionUsage(messages, {
    contextWindowTokens: preferences.contextWindowTokens,
    ...(currentSession?.contextCutoffMessageId === undefined
      ? {}
      : { contextCutoffMessageId: currentSession.contextCutoffMessageId }),
    ...(currentSession?.contextSummary === undefined ? {} : { contextSummary: currentSession.contextSummary }),
  });

  return {
    ready,
    repo: repoRef.current,
    sessions,
    works,
    currentSession,
    messages,
    documents,
    catalog,
    settings,
    preferences,
    usageSummary,
    needsModelConfig: !modelConfigured,
    activeConnectionName:
      catalog.connections.find((connection) => connection.id === catalog.activeConnectionId)?.name ?? null,
    running,
    liveMessage,
    runStatus,
    error,
    canRetry,
    sidebarOpen,
    setSidebarOpen,
    workspaceOpen,
    setWorkspaceOpen,
    settingsOpen,
    setSettingsOpen,
    focusSignal,
    focusComposer: () => setFocusSignal((value) => value + 1),
    newSession,
    selectSession,
    renameSession,
    deleteSession,
    chooseMode,
    updateMode,
    bindWork,
    createWork,
    compactContext,
    sendMessage,
    retryLast,
    stop,
    saveSettings,
    handleDocumentsChanged,
  };
}
