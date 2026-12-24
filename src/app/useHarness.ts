import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { runAgentTurn } from '../core/agent.js';
import { compactSessionContext } from '../core/compaction.js';
import { newId } from '../core/ids.js';
import { appendWorkEvent } from '../core/events.js';
import { confirmGoalClear } from './goal-confirm.js';
import { shouldRestorePlanAfterApproval } from './plan-approval.js';
import { applyGoalCommand, goalCanAutoContinue, goalRoundPrompt, parseGoalCommand } from '../core/goal.js';
import { parsePlanCommand } from '../core/plan.js';
import {
  buildSkillInvocationPrompt,
  describeSkillInvocationRejection,
  isLegacySkillSyntax,
  parseSkillInvocation,
  resolveSkillInvocation,
} from '../core/slash-commands.js';
import {
  attachmentRefOf,
  validateAttachmentInput,
  type AttachmentInput,
} from '../core/attachments.js';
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
import {
  MESSAGE_PAGE_DEFAULT_SIZE,
  type HarnessRepository,
} from '../core/repository.js';
import {
  DEFAULT_GENERATION_PREFERENCES,
  normalizeGenerationPreferences,
  type GenerationPreferences,
} from '../core/preferences.js';
import type {
  AttachmentRef,
  ChatMessage,
  GoalState,
  HarnessMessageMetadata,
  ModelSettings,
  Session,
  SessionMode,
  StoredAttachment,
  StoredDocument,
  StoredMessage,
  Work,
} from '../core/types.js';
import { summarizeSessionUsage } from '../core/usage.js';
import { createIdbRepository, openHarnessDatabase } from '../store/db.js';
import { resolvePlatformFetch } from '../platform/fetch.js';
import { seedBuiltinSkills } from '../core/skills.js';
import { normalizeContextWindowTokens } from '../core/context-config.js';
import {
  normalizeWebSearchSettings,
  type WebSearchSettings,
} from '../core/web-search-settings.js';
import type { WorkCreateInput } from '../core/work-info.js';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function scheduleFrame(callback: () => void): number {
  return typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame(callback)
    : (setTimeout(callback, 16) as unknown as number);
}

function cancelFrame(id: number): void {
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
  else clearTimeout(id);
}

function mergeMessageWindows(
  previous: readonly StoredMessage[],
  incoming: readonly StoredMessage[],
  dropOptimistic: boolean,
): StoredMessage[] {
  const byId = new Map<string, StoredMessage>();
  for (const message of previous) {
    if (dropOptimistic && message.id.startsWith('local-')) continue;
    byId.set(message.id, message);
  }
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

async function fetchLatestMessagePage(
  repo: HarnessRepository,
  sessionId: string,
): Promise<{ messages: StoredMessage[]; hasMore: boolean; total: number }> {
  const [page, total] = await Promise.all([
    repo.listMessagePage(sessionId, { limit: MESSAGE_PAGE_DEFAULT_SIZE }),
    repo.countMessages(sessionId),
  ]);
  return { messages: page.messages, hasMore: page.hasMore, total };
}

export function useHarness() {
  const repoRef = useRef<HarnessRepository | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runTokenRef = useRef(0);
  const loadTokenRef = useRef(0);
  const armedGoalIdsRef = useRef<Set<string>>(new Set());
  const goalStartingRef = useRef<string | null>(null);
  const liveFrameRef = useRef<number | null>(null);
  const pendingLiveRef = useRef<ChatMessage | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const messagesRef = useRef<StoredMessage[]>([]);
  const hasOlderRef = useRef(false);
  const loadingOlderRef = useRef(false);

  const [ready, setReady] = useState(false);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [works, setWorks] = useState<Work[]>([]);
  const [currentSession, setCurrentSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [catalog, setCatalog] = useState<ModelCatalog>(EMPTY_MODEL_CATALOG);
  const [settings, setSettings] = useState<ModelSettings | null>(null);
  const [webSearch, setWebSearch] = useState<WebSearchSettings>(normalizeWebSearchSettings(undefined));
  const webSearchRef = useRef<WebSearchSettings>(webSearch);
  webSearchRef.current = webSearch;
  const [preferences, setPreferences] = useState<GenerationPreferences>(DEFAULT_GENERATION_PREFERENCES);
  const [running, setRunning] = useState(false);
  const [liveMessage, setLiveMessage] = useState<ChatMessage | null>(null);
  const [runStatus, setRunStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [messageCount, setMessageCount] = useState(0);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderLoadError, setOlderLoadError] = useState<string | null>(null);
  messagesRef.current = messages;
  hasOlderRef.current = hasOlderMessages;

  const cancelPendingLiveFrame = useCallback((): void => {
    if (liveFrameRef.current !== null) {
      cancelFrame(liveFrameRef.current);
      liveFrameRef.current = null;
    }
    pendingLiveRef.current = null;
  }, []);

  const clearLiveMessage = useCallback((): void => {
    cancelPendingLiveFrame();
    setLiveMessage(null);
  }, [cancelPendingLiveFrame]);

  const publishLiveMessage = useCallback((runToken: number, message: ChatMessage | null): void => {
    if (runToken !== runTokenRef.current) return;
    pendingLiveRef.current = message;
    if (liveFrameRef.current !== null) return;
    liveFrameRef.current = scheduleFrame(() => {
      liveFrameRef.current = null;
      const pending = pendingLiveRef.current;
      pendingLiveRef.current = null;
      if (pending !== null && runToken === runTokenRef.current) setLiveMessage(pending);
    });
  }, []);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const modelConfigured = isActiveModelConfigured(catalog);
  const activeContextWindowTokens = normalizeContextWindowTokens(
    resolveActiveModel(catalog)?.model.contextWindowTokens,
  );
  const currentSessionIdRef = useRef<string | null>(null);
  useEffect(() => {
    currentSessionIdRef.current = currentSession?.id ?? null;
  }, [currentSession?.id]);

  const mergeLatestForSession = useCallback(
    async (
      repo: HarnessRepository,
      sessionId: string,
      options: { dropOptimistic?: boolean; runToken?: number } = {},
    ): Promise<void> => {
      const latest = await fetchLatestMessagePage(repo, sessionId);
      if (activeSessionIdRef.current !== sessionId) return;
      if (options.runToken !== undefined && options.runToken !== runTokenRef.current) return;
      setMessages((previous) => mergeMessageWindows(previous, latest.messages, options.dropOptimistic === true));
      setMessageCount(latest.total);
    },
    [],
  );

  const appendCommandNotice = useCallback(async (sessionId: string, text: string): Promise<void> => {
    const repo = repoRef.current;
    if (repo === null) return;
    const latestPage = await repo.listMessagePage(sessionId, { limit: 1 });
    const latestAt = latestPage.messages.at(-1)?.createdAt ?? 0;
    const notice: StoredMessage = {
      id: newId('notice'),
      sessionId,
      role: 'assistant',
      parts: [{ type: 'text', text }],
      metadata: { status: 'done', commandNotice: true },
      createdAt: Math.max(Date.now(), latestAt + 1),
    };
    await repo.putMessage(notice);
    if (activeSessionIdRef.current === sessionId) await mergeLatestForSession(repo, sessionId);
  }, [mergeLatestForSession]);

  const persistAttachments = useCallback(
    async (
      repo: HarnessRepository,
      sessionId: string,
      inputs: readonly AttachmentInput[],
    ): Promise<{ ok: true; refs: AttachmentRef[] } | { ok: false; message: string }> => {
      const refs: AttachmentRef[] = [];
      for (const input of inputs) {
        const checked = validateAttachmentInput(input);
        if (!checked.ok) return { ok: false, message: checked.message };
        const stored: StoredAttachment = {
          id: newId('att'),
          sessionId,
          name: checked.value.name,
          mime: checked.value.mime,
          bytes: checked.value.bytes,
          chars: Array.from(checked.value.text).length,
          createdAt: Date.now(),
          text: checked.value.text,
        };
        await repo.putAttachment(stored);
        refs.push(attachmentRefOf(stored));
      }
      return { ok: true, refs };
    },
    [],
  );

  const syncGoalArming = useCallback((previous: GoalState | null | undefined, next: GoalState | null | undefined): void => {
    const armed = armedGoalIdsRef.current;
    const prevActive = previous !== null && previous !== undefined && previous.phase === 'active';
    const nextActive = next !== null && next !== undefined && next.phase === 'active';
    if (nextActive) {
      if (!(prevActive && previous!.id === next!.id)) armed.add(next!.id);
      if (previous !== null && previous !== undefined && previous.id !== next!.id) armed.delete(previous.id);
    } else {
      if (previous?.id !== undefined) armed.delete(previous.id);
      if (next?.id !== undefined) armed.delete(next.id);
    }
  }, []);

  const loadSession = useCallback(async (id: string): Promise<void> => {
    const repo = repoRef.current;
    if (repo === null) return;
    const token = ++loadTokenRef.current;
    armedGoalIdsRef.current = new Set();
    goalStartingRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
    runTokenRef.current += 1;
    setRunning(false);
    clearLiveMessage();
    setRunStatus(null);
    setError(null);
    setCanRetry(false);
    const session = await repo.getSession(id);
    if (session === null || token !== loadTokenRef.current) return;
    const [latest, docs] = await Promise.all([
      fetchLatestMessagePage(repo, id),
      session.workspaceId === null ? Promise.resolve([]) : repo.listDocuments(session.workspaceId),
    ]);
    if (token !== loadTokenRef.current) return;
    activeSessionIdRef.current = id;
    loadingOlderRef.current = false;
    setLoadingOlder(false);
    setOlderLoadError(null);
    setMessageCount(latest.total);
    setHasOlderMessages(latest.hasMore);
    setCurrentSession(session);
    setMessages(latest.messages);
    setDocuments(docs);
  }, []);

  const loadOlderMessages = useCallback(async (): Promise<void> => {
    const repo = repoRef.current;
    const sessionId = activeSessionIdRef.current;
    if (repo === null || sessionId === null || loadingOlderRef.current || !hasOlderRef.current) return;
    const oldest = messagesRef.current[0];
    if (oldest === undefined) {
      setHasOlderMessages(false);
      return;
    }
    const token = loadTokenRef.current;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    setOlderLoadError(null);
    try {
      const page = await repo.listMessagePage(sessionId, {
        limit: MESSAGE_PAGE_DEFAULT_SIZE,
        before: { createdAt: oldest.createdAt, id: oldest.id },
      });
      if (token !== loadTokenRef.current || activeSessionIdRef.current !== sessionId) return;
      setMessages((previous) => mergeMessageWindows(previous, page.messages, false));
      setHasOlderMessages(page.hasMore);
    } catch (caught) {
      if (token === loadTokenRef.current && activeSessionIdRef.current === sessionId) {
        setOlderLoadError(messageOf(caught));
      }
    } finally {
      if (token === loadTokenRef.current && activeSessionIdRef.current === sessionId) {
        loadingOlderRef.current = false;
        setLoadingOlder(false);
      }
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    void (async () => {
      try {
        const db = await openHarnessDatabase();
        if (disposed) return;
        const repo = createIdbRepository(db);
        repoRef.current = repo;
      await seedBuiltinSkills(repo);
        if (disposed) return;
        const [list, storedSettings, storedWorks, storedCatalog, storedPreferences, storedWebSearch] = await Promise.all([
          repo.listSessions(),
          repo.getSettings(),
          repo.listWorks(),
          repo.getModelCatalog(),
          repo.getGenerationPreferences(),
          repo.getWebSearchSettings(),
        ]);
        if (disposed) return;
        const initialCatalog =
          storedCatalog === null
            ? isDefaultLegacySettings(storedSettings)
              ? createDefaultModelCatalog()
              : catalogFromLegacySettings(storedSettings)
            : storedCatalog;
        const normalizedCatalog = normalizeModelCatalog(initialCatalog);
        // 每次加载后回写规范化结果，把旧版全局上下文窗口迁移成的每模型字段持久化。
        await repo.saveModelCatalog(normalizedCatalog);
        if (disposed) return;
        setCatalog(normalizedCatalog);
        setSettings(resolveActiveModel(normalizedCatalog)?.settings ?? null);
        setPreferences(normalizeGenerationPreferences(storedPreferences));
        const normalizedWebSearch = normalizeWebSearchSettings(storedWebSearch);
        webSearchRef.current = normalizedWebSearch;
        setWebSearch(normalizedWebSearch);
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
    async (input: WorkCreateInput): Promise<void> => {
      const repo = repoRef.current;
      const session = currentSession;
      const cleanTitle = input.title.trim();
      if (repo === null || session === null || running || cleanTitle === '') return;
      const work = await repo.createWork({
        title: cleanTitle,
        description: input.description,
        tags: input.tags,
      });
      await repo.updateSession(session.id, { workspaceId: work.id });
      setWorks(await repo.listWorks());
      setCurrentSession((previous) => (previous === null ? null : { ...previous, workspaceId: work.id }));
      setDocuments([]);
      await refreshSessions();
    },
    [currentSession, refreshSessions, running],
  );

  /**
   * 手动压缩当前会话上下文。`onAccepted` 在真正开始压缩（已占住运行令牌、进入 running）时调用。
   * @returns 已开始压缩为 true（之后失败、被停止或被新一轮取代仍为 true）；未开始（未配置模型、正在运行等）为 false。
   */
  const compactContext = useCallback(async (onAccepted?: () => void): Promise<boolean> => {
    const repo = repoRef.current;
    const session = currentSession;
    if (repo === null || session === null || running) return false;
    if (!modelConfigured || settings === null) {
      setError(null);
      setSettingsOpen(true);
      return false;
    }
    const runToken = ++runTokenRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    clearLiveMessage();
    setRunStatus('正在压缩上下文…');
    setError(null);
    setCanRetry(false);
    onAccepted?.();
    try {
      const result = await compactSessionContext({
        repo,
        session,
        settings,
        mode: 'manual',
        contextWindowTokens: activeContextWindowTokens,
        thresholdPercent: preferences.autoCompactThresholdPercent,
        fetchImpl: resolvePlatformFetch(),
        signal: controller.signal,
        retryAttempts: preferences.maxRetries + 1,
      });
      if (runToken !== runTokenRef.current) return true;
      const list = await repo.listSessions();
      if (runToken !== runTokenRef.current) return true;
      setSessions(list);
      setCurrentSession(list.find((item) => item.id === session.id) ?? null);
      await mergeLatestForSession(repo, session.id, { runToken });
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
        clearLiveMessage();
        setRunStatus(null);
      }
    }
    return true;
  }, [
    activeContextWindowTokens,
    currentSession,
    mergeLatestForSession,
    modelConfigured,
    preferences.autoCompactThresholdPercent,
    preferences.maxRetries,
    running,
    settings,
  ]);

  const stopGoalAtLimit = useCallback(
    async (sessionId: string, goal: GoalState): Promise<void> => {
      const repo = repoRef.current;
      if (repo === null) return;
      const fresh = await repo.getSession(sessionId);
      const currentGoal = fresh?.goal;
      if (
        fresh === null ||
        currentGoal === null ||
        currentGoal === undefined ||
        currentGoal.id !== goal.id ||
        currentGoal.phase !== 'active' ||
        currentGoal.roundsStarted < currentGoal.maxGoalRounds
      ) {
        goalStartingRef.current = null;
        return;
      }
      const blocked: GoalState = {
        ...currentGoal,
        phase: 'blocked',
        blockedReason: 'round-limit',
        revision: currentGoal.revision + 1,
        updatedAt: Date.now(),
      };
      await repo.updateSession(sessionId, { goal: blocked });
      armedGoalIdsRef.current.delete(currentGoal.id);
      goalStartingRef.current = null;
      await appendCommandNotice(
        sessionId,
        `已达到最大自动续行轮数（${blocked.maxGoalRounds}）；长期目标已停止自动续行。可用 /goal 查看，/goal clear 后新建。`,
      );
      const list = await repo.listSessions();
      const updated = list.find((item) => item.id === sessionId) ?? null;
      setSessions(list);
      if (currentSessionIdRef.current === sessionId) {
        setCurrentSession(updated);
        await mergeLatestForSession(repo, sessionId);
      }
    },
    [appendCommandNotice, mergeLatestForSession],
  );

  const startGoalRound = useCallback(
    async (sessionId: string, goal: GoalState, roundNo: number): Promise<void> => {
      const repo = repoRef.current;
      if (repo === null || !modelConfigured || settings === null) {
        goalStartingRef.current = null;
        return;
      }
      const base = await repo.getSession(sessionId);
      if (
        base === null ||
        base.planMode === true ||
        base.goal === null ||
        base.goal === undefined ||
        base.goal.id !== goal.id ||
        base.goal.phase !== 'active' ||
        base.goal.roundsStarted >= base.goal.maxGoalRounds ||
        roundNo !== base.goal.roundsStarted + 1
      ) {
        goalStartingRef.current = null;
        return;
      }
      const currentGoal = base.goal;
      const updatedGoal: GoalState = {
        ...currentGoal,
        roundsStarted: roundNo,
        revision: currentGoal.revision + 1,
        updatedAt: Date.now(),
      };
      await repo.updateSession(sessionId, { goal: updatedGoal });
      const session: Session = { ...base, goal: updatedGoal };
      const runToken = ++runTokenRef.current;
      const controller = new AbortController();
      abortRef.current = controller;
      setRunning(true);
      clearLiveMessage();
      setRunStatus(null);
      setError(null);
      setCanRetry(false);
      if (currentSessionIdRef.current === sessionId) setCurrentSession(session);

      try {
        const result = await runAgentTurn({
          repo,
          session,
          userText: goalRoundPrompt(updatedGoal, roundNo),
          settings,
          webSearch: () => webSearchRef.current,
          contextWindowTokens: activeContextWindowTokens,
          preferences,
          fetchImpl: resolvePlatformFetch(),
          signal: controller.signal,
          userMetadata: { goalRound: roundNo, goalRoundMax: updatedGoal.maxGoalRounds },
          onUpdate: (message) => {
            publishLiveMessage(runToken, message);
          },
          onStatus: (text) => {
            if (runToken === runTokenRef.current) setRunStatus(text);
          },
        });
        if (runToken !== runTokenRef.current) return;
        const list = await repo.listSessions();
        let fresh = list.find((item) => item.id === sessionId) ?? null;
        if (fresh === null) return;

        if (result.error !== null || result.aborted) {
          const latestGoal = fresh.goal;
          if (latestGoal !== null && latestGoal !== undefined && latestGoal.phase === 'active') {
            const { blockedReason: _old, ...rest } = latestGoal;
            const paused: GoalState = {
              ...rest,
              phase: 'paused',
              revision: latestGoal.revision + 1,
              updatedAt: Date.now(),
            };
            await repo.updateSession(sessionId, { goal: paused });
            armedGoalIdsRef.current.delete(latestGoal.id);
            fresh = { ...fresh, goal: paused };
            const index = list.findIndex((item) => item.id === sessionId);
            if (index >= 0) list[index] = fresh;
            await appendCommandNotice(
              sessionId,
              result.aborted
                ? '长期目标自动续行已中断并暂停；用「继续」或 /goal resume 恢复。'
                : `长期目标自动续行暂停：${result.error ?? '模型请求失败'}`,
            );
          }
          if (result.error !== null) {
            setError(result.error);
            setCanRetry(false);
          }
        }

        const [docs, nextWorks] = await Promise.all([
          fresh.workspaceId === null
            ? Promise.resolve([] as StoredDocument[])
            : repo.listDocuments(fresh.workspaceId),
          repo.listWorks(),
        ]);
        if (runToken !== runTokenRef.current) return;
        syncGoalArming(base.goal, fresh.goal);
        setSessions(list);
        setCurrentSession(fresh);
        setDocuments(docs);
        setWorks(nextWorks);
        await mergeLatestForSession(repo, sessionId, { dropOptimistic: true, runToken });
      } catch (caught) {
        if (runToken === runTokenRef.current) {
          armedGoalIdsRef.current.delete(goal.id);
          setError(messageOf(caught));
          setCanRetry(false);
          try {
            const latest = await repo.getSession(sessionId);
            const latestGoal = latest?.goal;
            if (
              latest !== null &&
              latest !== undefined &&
              latestGoal !== null &&
              latestGoal !== undefined &&
              latestGoal.id === goal.id &&
              latestGoal.phase === 'active'
            ) {
              const paused: GoalState = {
                ...latestGoal,
                phase: 'paused',
                revision: latestGoal.revision + 1,
                updatedAt: Date.now(),
              };
              await repo.updateSession(sessionId, { goal: paused });
              const list = await repo.listSessions();
              setSessions(list);
              setCurrentSession(list.find((item) => item.id === sessionId) ?? null);
              await mergeLatestForSession(repo, sessionId, { dropOptimistic: true });
            }
          } catch {
            // 兜底暂停失败不覆盖原始错误；已解除自动续行，不会继续循环。
          }
        }
      } finally {
        if (runToken === runTokenRef.current) {
          abortRef.current = null;
          goalStartingRef.current = null;
          setRunning(false);
          clearLiveMessage();
          setRunStatus(null);
        }
      }
    },
    [activeContextWindowTokens, appendCommandNotice, mergeLatestForSession, modelConfigured, preferences, settings, syncGoalArming, webSearch],
  );

  const executeTurn = useCallback(
    async (
      text: string,
      retryLastUser: boolean,
      options: {
        pendingAttachments?: readonly AttachmentInput[];
        userMetadata?: HarnessMessageMetadata;
        /** 本轮真正结束后的失败通知（API 错误/异常）；用于计划批准首轮失败时还原计划状态。 */
        onTurnFinished?: (failed: boolean) => void;
        /** 本轮已被接受（开始运行、用户消息已入列）的即刻通知；在等待模型输出之前发出。 */
        onAccepted?: () => void;
      } = {},
    ): Promise<boolean> => {
      const repo = repoRef.current;
      const current = currentSession;
      if (repo === null || current === null || running) return false;
      const storedSession = await repo.getSession(current.id);
      const session = storedSession ?? current;
      if (!modelConfigured || settings === null) {
        setError(null);
        setSettingsOpen(true);
        return false;
      }
      let attachmentRefs: AttachmentRef[] = [];
      if (!retryLastUser && options.pendingAttachments !== undefined && options.pendingAttachments.length > 0) {
        const persisted = await persistAttachments(repo, session.id, options.pendingAttachments);
        if (!persisted.ok) {
          await appendCommandNotice(session.id, `附件无法发送：${persisted.message}`);
          return false;
        }
        attachmentRefs = persisted.refs;
      }
      let messageText = text.trim();
      if (!retryLastUser && messageText === '' && attachmentRefs.length > 0) {
        messageText = '请查看我上传的附件。';
      }
      if (!retryLastUser && messageText === '') {
        await appendCommandNotice(session.id, '消息不能为空。');
        return false;
      }
      const metadata: HarnessMessageMetadata | undefined =
        options.userMetadata !== undefined || attachmentRefs.length > 0
          ? {
              ...(options.userMetadata ?? {}),
              ...(attachmentRefs.length > 0 ? { attachments: attachmentRefs } : {}),
            }
          : undefined;

      const runToken = ++runTokenRef.current;
      const controller = new AbortController();
      abortRef.current = controller;
      setRunning(true);
      clearLiveMessage();
      setRunStatus(null);
      setError(null);
      setCanRetry(false);

      if (!retryLastUser) {
        const optimistic: StoredMessage = {
          id: newId('local'),
          sessionId: session.id,
          role: 'user',
          parts: [{ type: 'text', text: messageText }],
          ...(metadata === undefined ? {} : { metadata }),
          createdAt: Date.now(),
        };
        setMessages((previous) => [...previous, optimistic]);
      }
      options.onAccepted?.();

      try {
        const result = await runAgentTurn({
          repo,
          session,
          userText: messageText,
          retryLastUser,
          settings,
          webSearch: () => webSearchRef.current,
          contextWindowTokens: activeContextWindowTokens,
          preferences,
          ...(metadata === undefined ? {} : { userMetadata: metadata }),
          fetchImpl: resolvePlatformFetch(),
          signal: controller.signal,
          onUpdate: (message) => {
            publishLiveMessage(runToken, message);
          },
          onStatus: (text) => {
            if (runToken === runTokenRef.current) setRunStatus(text);
          },
        });
        if (runToken !== runTokenRef.current) return false;
        const list = await repo.listSessions();
        const fresh = list.find((item) => item.id === session.id) ?? null;
        const [docs, nextWorks] = await Promise.all([
          fresh?.workspaceId === null || fresh?.workspaceId === undefined
            ? Promise.resolve([] as StoredDocument[])
            : repo.listDocuments(fresh.workspaceId),
          repo.listWorks(),
        ]);
        if (runToken !== runTokenRef.current) return false;
        if (result.aborted && fresh?.goal?.phase === 'active') {
          // 作者主动停止普通轮次：只解除自动续行，不擅自暂停目标（与 DSH 一致）。
          armedGoalIdsRef.current.delete(fresh.goal.id);
        }
        syncGoalArming(session.goal, fresh?.goal);
        setDocuments(docs);
        setSessions(list);
        setCurrentSession(fresh);
        setWorks(nextWorks);
        await mergeLatestForSession(repo, session.id, { dropOptimistic: true, runToken });
        if (result.error !== null) {
          setError(result.error);
          setCanRetry(true);
        }
        options.onTurnFinished?.(result.error !== null);
        return true;
      } catch (caught) {
        if (runToken === runTokenRef.current) {
          setError(messageOf(caught));
          setCanRetry(false);
          options.onTurnFinished?.(true);
          try {
            await mergeLatestForSession(repo, session.id, { dropOptimistic: true, runToken });
          } catch {
            setMessages((previous) => mergeMessageWindows(previous, [], true));
          }
        }
        return true;
      } finally {
        if (runToken === runTokenRef.current) {
          abortRef.current = null;
          setRunning(false);
          clearLiveMessage();
          setRunStatus(null);
        }
      }
    },
    [activeContextWindowTokens, appendCommandNotice, currentSession, mergeLatestForSession, modelConfigured, persistAttachments, preferences, running, settings, syncGoalArming, webSearch],
  );

  const sendMessage = useCallback(
    async (
      text: string,
      attachments: readonly AttachmentInput[] = [],
      onAccepted?: () => void,
    ): Promise<boolean> => {
      const repo = repoRef.current;
      const current = currentSession;
      if (repo === null || current === null || running) return false;
      const trimmed = text.trim();
      const goalCommand = parseGoalCommand(trimmed);
      const planCommand = parsePlanCommand(trimmed);
      const isCompact = trimmed === '/compact';
      if (goalCommand !== null || planCommand !== null || isCompact) {
        setError(null);
        setCanRetry(false);
      }
      const commandRejectsAttachments =
        goalCommand !== null ||
        isCompact ||
        (planCommand !== null && planCommand.kind === 'deactivate');
      if (commandRejectsAttachments && attachments.length > 0) {
        await appendCommandNotice(current.id, '该命令不支持附件；请把附件随普通消息发送，草稿和附件已保留。');
        return false;
      }
      if (goalCommand !== null) {
        const stored = await repo.getSession(current.id);
        const currentGoal = stored?.goal ?? null;
        if (goalCommand.kind === 'clear' && currentGoal !== null && !confirmGoalClear(currentGoal)) {
          return false;
        }
        const result = applyGoalCommand(currentGoal, goalCommand, {
          now: Date.now(),
          armed: currentGoal !== null && armedGoalIdsRef.current.has(currentGoal.id),
          newGoalId: () => newId('goal'),
        });
        if (result.changed) await repo.updateSession(current.id, { goal: result.goal });
        if (result.ok) {
          if (result.goal !== null) {
            if (result.arm) armedGoalIdsRef.current.add(result.goal.id);
            else armedGoalIdsRef.current.delete(result.goal.id);
          } else {
            armedGoalIdsRef.current = new Set();
          }
        }
        const fresh = await repo.getSession(current.id);
        setSessions(await repo.listSessions());
        setCurrentSession(fresh);
        await appendCommandNotice(current.id, result.notice);
        if (result.ok) onAccepted?.();
        return result.ok;
      }
      if (planCommand !== null) {
        if (planCommand.kind === 'deactivate') {
          await repo.updateSession(current.id, { planMode: false, planReview: null });
          const fresh = await repo.getSession(current.id);
          setSessions(await repo.listSessions());
          setCurrentSession(fresh);
          await appendCommandNotice(current.id, '已退出计划模式。');
          onAccepted?.();
          return true;
        }
        const needsModel = planCommand.kind === 'activate_and_send' || attachments.length > 0;
        if (needsModel && (!modelConfigured || settings === null)) {
          setError(null);
          setSettingsOpen(true);
          return false;
        }
        await repo.updateSession(current.id, { planMode: true, planReview: null });
        const fresh = await repo.getSession(current.id);
        setSessions(await repo.listSessions());
        setCurrentSession(fresh);
        if (planCommand.kind === 'activate') {
          if (attachments.length === 0) {
            await appendCommandNotice(
              current.id,
              '已进入计划模式：先探索并提交计划，批准前不会写入作品。输入任务或 /plan <任务> 开始，/plan off 退出。',
            );
            onAccepted?.();
            return true;
          }
          return executeTurn('请查看我上传的附件。', false, {
            pendingAttachments: attachments,
            onAccepted,
          });
        }
        return executeTurn(planCommand.message, false, {
          pendingAttachments: attachments,
          onAccepted,
        });
      }
      if (isCompact) {
        return compactContext(onAccepted);
      }
      if (isLegacySkillSyntax(trimmed)) {
        await appendCommandNotice(
          current.id,
          '请直接用 Skill 的命令调用，例如 /gulong 写一段雨夜长街（不再使用 /skill 前缀）；输入 / 可查看命令与当前模式可用的 Skills。',
        );
        return false;
      }
      const invocation = parseSkillInvocation(trimmed);
      if (invocation !== null) {
        const resolution = resolveSkillInvocation(await repo.listSkills(), invocation.command, current.mode);
        if (resolution.skill === null) {
          await appendCommandNotice(current.id, describeSkillInvocationRejection(invocation.command, resolution, current.mode));
          return false;
        }
        setError(null);
        setCanRetry(false);
        return executeTurn(buildSkillInvocationPrompt(resolution.skill, invocation.rest), false, {
          pendingAttachments: attachments,
          userMetadata: { displayText: trimmed, invokedSkill: resolution.skill.name },
          onAccepted,
        });
      }
      return executeTurn(text, false, {
        pendingAttachments: attachments,
        onAccepted,
      });
    },
    [appendCommandNotice, compactContext, currentSession, executeTurn, modelConfigured, running, settings],
  );

  const retryLast = useCallback(async (): Promise<void> => {
    if (!canRetry || running || currentSession === null) return;
    await executeTurn('', true);
  }, [canRetry, currentSession, executeTurn, running]);

  const stop = useCallback((): void => {
    abortRef.current?.abort();
  }, []);

  const approvePlan = useCallback(async (): Promise<boolean> => {
    const repo = repoRef.current;
    const current = currentSession;
    if (repo === null || current === null || running) return false;
    const fresh = await repo.getSession(current.id);
    if (fresh === null || fresh.planReview === null || fresh.planReview === undefined) return false;
    if (!modelConfigured || settings === null) {
      setError(null);
      setSettingsOpen(true);
      return false;
    }
    await repo.updateSession(current.id, { planMode: false, planReview: null });
    const updated: Session = { ...fresh, planMode: false, planReview: null };
    setSessions(await repo.listSessions());
    setCurrentSession(updated);
    let started = false;
    let thrown: unknown = null;
    let turnFailed = false;
    let turnObserved = false;
    try {
      started = await executeTurn('计划已批准。请按刚才提交的计划开始执行；先核对当前作品状态，再逐步落实，结束后汇报结果与剩余事项。', false, {
        userMetadata: { planApproval: true },
        onTurnFinished: (failed) => {
          turnObserved = true;
          turnFailed = failed;
        },
      });
    } catch (error) {
      thrown = error;
    }
    if (shouldRestorePlanAfterApproval({ started, observed: turnObserved, failed: turnFailed })) {
      await repo.updateSession(current.id, { planMode: fresh.planMode === true, planReview: fresh.planReview });
      const restored = await repo.getSession(current.id);
      setSessions(await repo.listSessions());
      setCurrentSession(restored);
      // 首轮失败已还原待审阅计划：清掉普通重试按钮，避免在计划模式未解除时重放批准指令；让作者重新批准。
      setCanRetry(false);
      if (thrown !== null) throw thrown;
      return false;
    }
    if (fresh.workspaceId !== null) {
      await appendWorkEvent(repo, {
        workId: fresh.workspaceId,
        type: 'plan_approved',
        summary: `作者批准计划并开始执行（${fresh.planReview.plan.length} 字）`,
        data: { sessionId: current.id, planChars: fresh.planReview.plan.length },
      });
    }
    return true;
  }, [currentSession, executeTurn, modelConfigured, running, settings]);

  const exitPlanMode = useCallback((): void => {
    void sendMessage('/plan off');
  }, [sendMessage]);

  useEffect(() => {
    if (!ready || running || currentSession === null || settings === null || !modelConfigured || error !== null) return;
    if (currentSession.planMode === true) return;
    const goal = currentSession.goal;
    if (goal === null || goal === undefined || goal.phase !== 'active') return;
    if (!armedGoalIdsRef.current.has(goal.id)) return;
    if (!goalCanAutoContinue(goal)) {
      const limitKey = `limit:${goal.id}:${goal.revision}`;
      if (goalStartingRef.current === limitKey) return;
      goalStartingRef.current = limitKey;
      void stopGoalAtLimit(currentSession.id, goal);
      return;
    }
    const key = `${goal.id}:${goal.revision}:${goal.roundsStarted}`;
    if (goalStartingRef.current === key) return;
    goalStartingRef.current = key;
    void startGoalRound(currentSession.id, goal, goal.roundsStarted + 1);
  }, [ready, running, currentSession, settings, modelConfigured, error, startGoalRound, stopGoalAtLimit]);

  const saveSettings = useCallback(
    async (
      next: ModelCatalog,
      nextPreferences: GenerationPreferences,
      nextWebSearch?: WebSearchSettings,
    ): Promise<void> => {
    const repo = repoRef.current;
    if (repo === null) return;
    const normalized = normalizeModelCatalog(next);
    const normalizedPreferences = normalizeGenerationPreferences(nextPreferences);
    const normalizedWebSearch = nextWebSearch === undefined ? undefined : normalizeWebSearchSettings(nextWebSearch);
    await repo.saveModelCatalog(normalized);
    await repo.saveGenerationPreferences(normalizedPreferences);
    if (normalizedWebSearch !== undefined) {
      await repo.saveWebSearchSettings(normalizedWebSearch);
      webSearchRef.current = normalizedWebSearch;
    }
    setCatalog(normalized);
    setSettings(resolveActiveModel(normalized)?.settings ?? null);
    setPreferences(normalizedPreferences);
    if (normalizedWebSearch !== undefined) setWebSearch(normalizedWebSearch);
  }, []);

  const handleDocumentsChanged = useCallback((next: StoredDocument[]): void => {
    setDocuments(next);
  }, []);
  const refreshCurrentSession = useCallback(async (): Promise<void> => {
    const repo = repoRef.current;
    const id = currentSession?.id;
    if (repo === null || id === undefined) return;
    const fresh = await repo.getSession(id);
    setSessions(await repo.listSessions());
    setCurrentSession((previous) => (previous?.id === id ? fresh : previous));
  }, [currentSession?.id]);
  const usageSummary = useMemo(
    () =>
      summarizeSessionUsage(messages, {
        contextWindowTokens: activeContextWindowTokens,
        ...(currentSession?.contextCutoffMessageId === undefined
          ? {}
          : { contextCutoffMessageId: currentSession.contextCutoffMessageId }),
        ...(currentSession?.contextSummary === undefined ? {} : { contextSummary: currentSession.contextSummary }),
        ...(currentSession?.contextCompactedAt === undefined
          ? {}
          : { contextCompactedAt: currentSession.contextCompactedAt }),
      }),
    [
      messages,
      activeContextWindowTokens,
      currentSession?.contextCutoffMessageId,
      currentSession?.contextSummary,
      currentSession?.contextCompactedAt,
    ],
  );

  return {
    ready,
    repo: repoRef.current,
    sessions,
    works,
    currentSession,
    messages,
    messageCount,
    hasOlderMessages,
    loadingOlder,
    olderLoadError,
    loadOlderMessages,
    documents,
    catalog,
    settings,
    webSearch,
    preferences,
    usageSummary,
    needsModelConfig: !modelConfigured,
    activeConnectionName:
      catalog.connections.find((connection) => connection.id === catalog.activeConnectionId)?.name ?? null,
    running,
    goalArmed:
      currentSession?.goal !== null &&
      currentSession?.goal !== undefined &&
      armedGoalIdsRef.current.has(currentSession.goal.id),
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
    approvePlan,
    exitPlanMode,
    retryLast,
    stop,
    saveSettings,
    handleDocumentsChanged,
    refreshCurrentSession,
  };
}
