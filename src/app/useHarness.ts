import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { runAgentTurn } from '../core/agent.js';
import { compactSessionContext } from '../core/compaction.js';
import { newId } from '../core/ids.js';
import { appendWorkEvent } from '../core/events.js';
import { goalClearConfirmRequest } from './goal-confirm.js';
import { appDialogs } from './dialog-service.js';
import { renameSessionPromptRequest } from './input-dialog-requests.js';
import { shouldRestorePlanAfterApproval } from './plan-approval.js';
import { applyGoalCommand, parseGoalCommand } from '../core/goal.js';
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
  type UpdateSessionPatch,
} from '../core/repository.js';
import {
  applyDraftSessionPatch,
  createDraftSession,
  draftPersistPatch,
  hasDraftPersistPatch,
  NEW_SESSION_TITLE,
} from './session-draft.js';
import {
  DEFAULT_GENERATION_PREFERENCES,
  normalizeGenerationPreferences,
  type GenerationPreferences,
} from '../core/preferences.js';
import { normalizePromptOverrides, type PromptOverrides } from '../core/prompt-settings.js';
import type {
  AttachmentRef,
  ChatMessage,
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
import { resolvePlatformFetch, resolvePlatformRequestFetch } from '../platform/fetch.js';
import { seedBuiltinSkills } from '../core/skills.js';
import { normalizeContextWindowTokens } from '../core/context-config.js';
import { loadWorkspaceSnapshot, type WorkspaceRefreshResult } from './workspace-refresh.js';
import { finishedToolCallIds } from './live-progress.js';
import {
  normalizeWebSearchSettings,
  WEB_SEARCH_PLUGIN_ID,
  type WebSearchSettings,
} from '../core/web-search-settings.js';
import {
  normalizeVectorSettings,
  VECTOR_PLUGIN_ID,
  type VectorSearchSettings,
} from '../core/vector-settings.js';
import {
  defaultMcpSettings,
  MCP_SETTINGS_STORAGE_KEY,
  normalizeMcpSettings,
  type McpSettings,
} from '../core/mcp-settings.js';
import {
  loadPluginSettings,
  normalizePluginSettings,
  PLUGIN_DEFINITIONS,
  type PluginSettingsMap,
} from './plugins/registry.js';
import type { WorkCreateInput } from '../core/work-info.js';
import {
  EMPTY_RUN_SNAPSHOT,
  SessionRunCoordinator,
  type RunFinishedInfo,
  type SessionIndicator,
  type SessionRunConfig,
  type SessionRunSnapshot,
} from './session-run-coordinator.js';
import { isInterruptedRunTail } from './interrupted-run.js';
import { ForegroundService, Importance as ForegroundImportance } from '@capawesome-team/capacitor-android-foreground-service';
import { LocalNotifications } from '@capacitor/local-notifications';
import { BatteryOptimization } from '@capawesome-team/capacitor-android-battery-optimization';
import {
  createForegroundServiceSync,
  isAndroidBackgroundPlatform,
  type ForegroundServiceSync,
} from '../platform/android-background.js';
import {
  AndroidCompletionNotifier,
  subscribeCompletionNotificationTaps,
} from '../platform/android-notifications.js';
import {
  createBackgroundPermissionController,
  defaultBackgroundIntroStorage,
  type BackgroundPermissionController,
} from '../platform/android-background-permissions.js';
import { BackgroundRunRuntime } from './background-runtime.js';
import type { AndroidBackgroundStatusView } from './AndroidBackgroundSettings.js';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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
  const coordinatorRef = useRef<SessionRunCoordinator | null>(null);
  const [coordinator, setCoordinator] = useState<SessionRunCoordinator | null>(null);
  const loadTokenRef = useRef(0);
  const activeSessionIdRef = useRef<string | null>(null);
  const messagesRef = useRef<StoredMessage[]>([]);
  const hasOlderRef = useRef(false);
  const loadingOlderRef = useRef(false);
  const liveFinishedToolsRef = useRef<Map<string, Set<string>>>(new Map());
  const liveWorkspaceQueueRef = useRef<Promise<void>>(Promise.resolve());
  /** 当前内存草稿（尚未落库）；落库或切换会话后置空。 */
  const draftSessionRef = useRef<Session | null>(null);
  const currentSessionRef = useRef<Session | null>(null);
  const workspaceDataVersionRef = useRef(0);
  const runtimeRef = useRef<BackgroundRunRuntime | null>(null);
  const foregroundRef = useRef<ForegroundServiceSync | null>(null);
  const permissionsRef = useRef<BackgroundPermissionController | null>(null);
  /** 通知点按后要切过去的会话；冷启动时等会话加载完再消费。 */
  const pendingNotificationSessionRef = useRef<string | null>(null);
  const openingNotificationSessionRef = useRef<string | null>(null);
  const readyRef = useRef(false);

  const [ready, setReady] = useState(false);
  readyRef.current = ready;
  const [sessions, setSessions] = useState<Session[]>([]);
  const [works, setWorks] = useState<Work[]>([]);
  const [currentSession, setCurrentSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [catalog, setCatalog] = useState<ModelCatalog>(EMPTY_MODEL_CATALOG);
  const [settings, setSettings] = useState<ModelSettings | null>(null);
  const [pluginSettings, setPluginSettings] = useState<PluginSettingsMap>(() =>
    normalizePluginSettings(undefined),
  );
  const webSearchRef = useRef<WebSearchSettings>(normalizeWebSearchSettings(undefined));
  webSearchRef.current = normalizeWebSearchSettings(pluginSettings[WEB_SEARCH_PLUGIN_ID]);
  const vectorSearchRef = useRef<VectorSearchSettings>(normalizeVectorSettings(undefined));
  vectorSearchRef.current = normalizeVectorSettings(pluginSettings[VECTOR_PLUGIN_ID]);
  const [mcpSettings, setMcpSettings] = useState<McpSettings>(() => defaultMcpSettings());
  const mcpSettingsRef = useRef<McpSettings>(mcpSettings);
  mcpSettingsRef.current = mcpSettings;
  const [preferences, setPreferences] = useState<GenerationPreferences>(DEFAULT_GENERATION_PREFERENCES);
  const [promptOverrides, setPromptOverrides] = useState<PromptOverrides>({});
  const [localError, setLocalError] = useState<string | null>(null);
  const [messageCount, setMessageCount] = useState(0);
  const [workspaceRefreshTick, setWorkspaceRefreshTick] = useState(0);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderLoadError, setOlderLoadError] = useState<string | null>(null);
  messagesRef.current = messages;
  hasOlderRef.current = hasOlderMessages;
  currentSessionRef.current = currentSession;

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const isAndroidBackground = useMemo(
    () => (typeof window === 'undefined' ? false : isAndroidBackgroundPlatform()),
    [],
  );
  const [backgroundStatus, setBackgroundStatus] = useState<AndroidBackgroundStatusView>({
    notification: 'unknown',
    batteryOptimization: 'unknown',
    foregroundError: null,
  });
  const modelConfigured = isActiveModelConfigured(catalog);
  const activeContextWindowTokens = normalizeContextWindowTokens(
    resolveActiveModel(catalog)?.model.contextWindowTokens,
  );
  const runConfigRef = useRef<SessionRunConfig | null>(null);
  runConfigRef.current =
    modelConfigured && settings !== null
      ? {
          settings,
          contextWindowTokens: activeContextWindowTokens,
          preferences,
          promptOverrides,
          webSearch: webSearchRef.current,
          vectorSearch: vectorSearchRef.current,
          mcpSettings: mcpSettingsRef.current,
          fetchImpl: resolvePlatformFetch(),
          requestFetchImpl: resolvePlatformRequestFetch(),
        }
      : null;
  const runSnapshot: SessionRunSnapshot = useSyncExternalStore(
    useCallback(
      (listener: () => void) => {
        const active = coordinatorRef.current;
        return active === null ? () => {} : active.subscribe(listener);
      },
      [coordinator],
    ),
    () => coordinatorRef.current?.getSnapshot(currentSession?.id ?? '') ?? EMPTY_RUN_SNAPSHOT,
    () => EMPTY_RUN_SNAPSHOT,
  );
  const running = runSnapshot.running;
  const liveMessage = runSnapshot.liveMessage;
  const liveUsage = runSnapshot.liveUsage;
  const liveUserTurn = runSnapshot.liveUserTurn;
  const runStatus = runSnapshot.runStatus;
  const canRetry = runSnapshot.canRetry;
  const error = runSnapshot.error ?? localError;
  const [, setRunTick] = useState(0);
  useEffect(() => {
    const instance = coordinator;
    if (instance === null) return;
    return instance.subscribe(() => setRunTick((value) => value + 1));
  }, [coordinator]);
  useEffect(() => {
    const instance = coordinator;
    if (instance === null) return;
    const syncVisibleState = (): void => {
      const nativeForeground = window.__novelHost?.isAppInForeground?.();
      const appVisible =
        nativeForeground !== undefined
          ? nativeForeground
          : typeof document === 'undefined'
            ? true
            : document.visibilityState === 'visible';
      const focused =
        nativeForeground !== undefined
          ? nativeForeground
          : typeof document === 'undefined'
            ? true
            : document.hasFocus();
      instance.setVisibleState({
        activeSessionId: activeSessionIdRef.current,
        appVisible,
        focused,
      });
    };
    syncVisibleState();
    document.addEventListener('visibilitychange', syncVisibleState);
    window.addEventListener('novel-app-foreground', syncVisibleState);
    window.addEventListener('focus', syncVisibleState);
    window.addEventListener('blur', syncVisibleState);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibleState);
      window.removeEventListener('novel-app-foreground', syncVisibleState);
      window.removeEventListener('focus', syncVisibleState);
      window.removeEventListener('blur', syncVisibleState);
    };
  }, [coordinator, currentSession?.id]);

  const refreshBackgroundStatus = useCallback(async (): Promise<void> => {
    const permissions = permissionsRef.current;
    if (permissions === null) return;
    const snapshot = await permissions.getSnapshot();
    setBackgroundStatus({
      notification: snapshot.notification,
      batteryOptimization: snapshot.batteryOptimization,
      foregroundError: foregroundRef.current?.getSnapshot().lastError ?? null,
    });
  }, []);

  const requestBackgroundNotificationPermission = useCallback(async (): Promise<void> => {
    const permissions = permissionsRef.current;
    if (permissions === null) return;
    await permissions.requestNotificationPermission();
    await refreshBackgroundStatus();
  }, [refreshBackgroundStatus]);

  const requestBackgroundBatteryExemption = useCallback(async (): Promise<void> => {
    const permissions = permissionsRef.current;
    if (permissions === null) return;
    await permissions.requestBatteryExemption();
    await refreshBackgroundStatus();
  }, [refreshBackgroundStatus]);

  const openBackgroundBatterySettings = useCallback(async (): Promise<void> => {
    const permissions = permissionsRef.current;
    if (permissions === null) return;
    await permissions.openBatterySettings();
    await refreshBackgroundStatus();
  }, [refreshBackgroundStatus]);

  // 打开设置或从系统设置页回来时，重新从系统读取通知 / 电池优化的真实状态。
  useEffect(() => {
    if (!settingsOpen) return;
    void refreshBackgroundStatus();
  }, [settingsOpen, refreshBackgroundStatus]);
  useEffect(() => {
    if (!isAndroidBackground) return;
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') void refreshBackgroundStatus();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [isAndroidBackground, refreshBackgroundStatus]);

  const sessionIndicators: Record<string, SessionIndicator | null> = {};
  for (const item of sessions) {
    sessionIndicators[item.id] = coordinator?.getSnapshot(item.id).indicator ?? null;
  }
  const interrupted = currentSession !== null && isInterruptedRunTail(messages, running);

  const mergeLatestForSession = useCallback(
    async (
      repo: HarnessRepository,
      sessionId: string,
      options: { dropOptimistic?: boolean } = {},
    ): Promise<void> => {
      const latest = await fetchLatestMessagePage(repo, sessionId);
      if (activeSessionIdRef.current !== sessionId) return;
      setMessages((previous) => mergeMessageWindows(previous, latest.messages, options.dropOptimistic === true));
      setMessageCount(latest.total);
    },
    [],
  );

  const refreshWorkspaceData = useCallback(async (): Promise<WorkspaceRefreshResult> => {
    const repo = repoRef.current;
    const current = currentSessionRef.current;
    if (repo === null || current === null) return { workspaceId: null, documents: [], applied: false };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const token = loadTokenRef.current;
      const version = workspaceDataVersionRef.current;
      const snapshot = await loadWorkspaceSnapshot(repo, current);
      if (token !== loadTokenRef.current || currentSessionRef.current?.id !== current.id) {
        return { workspaceId: snapshot.workspaceId, documents: snapshot.documents, applied: false };
      }
      if (version !== workspaceDataVersionRef.current) continue;
      workspaceDataVersionRef.current += 1;
      setWorks(snapshot.works);
      setSessions(snapshot.sessions);
      if (snapshot.session !== null) {
        currentSessionRef.current = snapshot.session;
        setCurrentSession((previous) => (previous?.id === current.id ? snapshot.session : previous));
      }
      setDocuments(snapshot.documents);
      return { workspaceId: snapshot.workspaceId, documents: snapshot.documents, applied: true };
    }
    return { workspaceId: current.workspaceId, documents: [], applied: false };
  }, []);

  const handleLiveMessage = useCallback(
    (sessionId: string, message: ChatMessage): void => {
      if (activeSessionIdRef.current !== sessionId) return;
      let finished = liveFinishedToolsRef.current.get(sessionId);
      if (finished === undefined) {
        finished = new Set<string>();
        liveFinishedToolsRef.current.set(sessionId, finished);
      }
      let hasNewCompletion = false;
      for (const toolCallId of finishedToolCallIds(message.parts)) {
        if (finished.has(toolCallId)) continue;
        finished.add(toolCallId);
        hasNewCompletion = true;
      }
      if (!hasNewCompletion) return;
      liveWorkspaceQueueRef.current = liveWorkspaceQueueRef.current
        .then(async () => {
          if (activeSessionIdRef.current !== sessionId) return;
          const result = await refreshWorkspaceData();
          if (result.applied !== false) setWorkspaceRefreshTick((value) => value + 1);
        })
        .catch(() => {
          // 生成中的辅助刷新失败不打断对话；整轮结束时仍会做一次最终刷新兜底。
        });
    },
    [refreshWorkspaceData],
  );

  const handleRunFinished = useCallback(
    async (info: RunFinishedInfo): Promise<void> => {
      const repo = repoRef.current;
      if (repo === null) return;
      try {
        const list = await repo.listSessions();
        setSessions(list);
        if (activeSessionIdRef.current !== info.sessionId) return;
        const fresh = list.find((item) => item.id === info.sessionId) ?? null;
        if (fresh === null || draftSessionRef.current?.id === fresh.id) return;
        currentSessionRef.current = fresh;
        setCurrentSession((previous) => (previous?.id === fresh.id ? fresh : previous));
        workspaceDataVersionRef.current += 1;
        const [docs, works] = await Promise.all([
          fresh.workspaceId === null
            ? Promise.resolve([] as StoredDocument[])
            : repo.listDocuments(fresh.workspaceId),
          repo.listWorks(),
        ]);
        if (activeSessionIdRef.current !== info.sessionId) return;
        setDocuments(docs);
        setWorks(works);
        setWorkspaceRefreshTick((value) => value + 1);
        await mergeLatestForSession(repo, info.sessionId, {
          dropOptimistic: info.kind !== 'compact',
        });
      } catch {
        // 界面刷新失败不改变已经产生的运行结果。
      }
    },
    [mergeLatestForSession],
  );
  const handleLiveMessageRef = useRef(handleLiveMessage);
  handleLiveMessageRef.current = handleLiveMessage;
  const handleRunFinishedRef = useRef(handleRunFinished);
  handleRunFinishedRef.current = handleRunFinished;

  const patchDraftSession = useCallback((sessionId: string, patch: UpdateSessionPatch): void => {
    const draft = draftSessionRef.current;
    if (draft === null || draft.id !== sessionId) return;
    const next = applyDraftSessionPatch(draft, patch);
    draftSessionRef.current = next;
    if (currentSessionRef.current?.id === sessionId) currentSessionRef.current = next;
    setCurrentSession((current) => (current !== null && current.id === sessionId ? next : current));
  }, []);

  const materializeDraftSession = useCallback(
    async (repo: HarnessRepository, session: Session): Promise<Session> => {
      const draft = draftSessionRef.current;
      if (draft === null || draft.id !== session.id) return session;
      const created = await repo.createSession({
        id: draft.id,
        mode: draft.mode,
        workspaceId: draft.workspaceId,
        ...(draft.title === NEW_SESSION_TITLE ? {} : { title: draft.title }),
      });
      const patch = draftPersistPatch(draft);
      if (hasDraftPersistPatch(patch)) await repo.updateSession(created.id, patch);
      const persisted = (await repo.getSession(created.id)) ?? created;
      if (draftSessionRef.current?.id === draft.id) draftSessionRef.current = null;
      if (currentSessionRef.current?.id === persisted.id) currentSessionRef.current = persisted;
      setCurrentSession((current) => (current !== null && current.id === persisted.id ? persisted : current));
      setSessions(await repo.listSessions());
      return persisted;
    },
    [],
  );

  const activateNewDraft = useCallback((): void => {
    loadTokenRef.current += 1;
    setLocalError(null);
    loadingOlderRef.current = false;
    hasOlderRef.current = false;
    const draft = createDraftSession(newId('session'), Date.now());
    draftSessionRef.current = draft;
    currentSessionRef.current = draft;
    activeSessionIdRef.current = draft.id;
    setLoadingOlder(false);
    setOlderLoadError(null);
    setMessageCount(0);
    setHasOlderMessages(false);
    setCurrentSession(draft);
    setMessages([]);
    setDocuments([]);
  }, []);

  const appendCommandNotice = useCallback(async (sessionId: string, text: string): Promise<void> => {
    const repo = repoRef.current;
    if (repo === null) return;
    const draft = draftSessionRef.current;
    if (draft !== null && draft.id === sessionId) await materializeDraftSession(repo, draft);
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
  }, [materializeDraftSession, mergeLatestForSession]);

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
  const appendCommandNoticeRef = useRef(appendCommandNotice);
  appendCommandNoticeRef.current = appendCommandNotice;

  const loadSession = useCallback(async (id: string): Promise<void> => {
    const repo = repoRef.current;
    if (repo === null) return;
    const token = ++loadTokenRef.current;
    setLocalError(null);
    const session = await repo.getSession(id);
    if (session === null || token !== loadTokenRef.current) return;
    const [latest, docs] = await Promise.all([
      fetchLatestMessagePage(repo, id),
      session.workspaceId === null ? Promise.resolve([]) : repo.listDocuments(session.workspaceId),
    ]);
    if (token !== loadTokenRef.current) return;
    activeSessionIdRef.current = id;
    draftSessionRef.current = null;
    currentSessionRef.current = session;
    loadingOlderRef.current = false;
    setLoadingOlder(false);
    setOlderLoadError(null);
    setMessageCount(latest.total);
    setHasOlderMessages(latest.hasMore);
    setCurrentSession(session);
    setMessages(latest.messages);
    setDocuments(docs);
    // 打开会话（侧栏或点按完成通知）后撤掉它的完成通知；未读由协调器的可见状态清除。
    runtimeRef.current?.handleSessionOpened(id);
  }, []);

  /** 消费通知点按带来的待打开会话：冷启动时等 ready 后再切过去。 */
  const flushPendingNotificationSession = useCallback(async (): Promise<void> => {
    const pending = pendingNotificationSessionRef.current;
    if (pending === null) return;
    pendingNotificationSessionRef.current = null;
    if (activeSessionIdRef.current === pending || openingNotificationSessionRef.current === pending) return;
    const repo = repoRef.current;
    if (repo === null) return;
    openingNotificationSessionRef.current = pending;
    try {
      const session = await repo.getSession(pending).catch(() => null);
      if (session === null) return;
      await loadSession(pending);
    } finally {
      if (openingNotificationSessionRef.current === pending) openingNotificationSessionRef.current = null;
    }
  }, [loadSession]);
  const openSessionFromNotificationRef = useRef<((sessionId: string) => void) | null>(null);
  openSessionFromNotificationRef.current = (sessionId) => {
    pendingNotificationSessionRef.current = sessionId;
    if (!readyRef.current) return;
    void flushPendingNotificationSession();
  };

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
    let stopNotificationTaps: (() => void) | null = null;
    void (async () => {
      try {
        const db = await openHarnessDatabase();
        if (disposed) return;
        const repo = createIdbRepository(db);
        repoRef.current = repo;
        const runCoordinator = new SessionRunCoordinator({
          repo,
          runAgentTurn,
          compactSessionContext,
          getConfig: () => runConfigRef.current,
          appendNotice: (sessionId, text) => appendCommandNoticeRef.current(sessionId, text),
          onRunFinished: (info) => {
            void handleRunFinishedRef.current(info);
          },
          onLiveMessage: (sessionId, message) => handleLiveMessageRef.current(sessionId, message),
          onSettled: (settlement) => {
            runtimeRef.current?.handleSettled(settlement);
          },
        });
        coordinatorRef.current = runCoordinator;
        setCoordinator(runCoordinator);
        if (isAndroidBackgroundPlatform()) {
          const foreground = createForegroundServiceSync(ForegroundService, {
            channelImportance: ForegroundImportance.Low,
          });
          foregroundRef.current = foreground;
          const notifier = new AndroidCompletionNotifier(LocalNotifications, 3);
          const permissions = createBackgroundPermissionController({
            localNotifications: LocalNotifications,
            batteryOptimization: BatteryOptimization,
            explain: () =>
              appDialogs.confirm({
                title: '让写作在后台继续',
                message:
                  '切到后台或锁屏时，Novel Harness 会尽量让正在生成的会话继续跑完，并在整段运行停下时通知你。',
                details: [
                  '需要通知权限：显示一条只写会话数的常驻运行通知，以及完成 / 失败提醒。拒绝也能用，只是收不到这些提醒。',
                  '建议忽略电池优化：否则系统可能在锁屏后限制网络或挂起应用。之后可在系统设置里随时改回。',
                ],
                confirmLabel: '继续设置',
                cancelLabel: '暂不设置',
              }),
            storage: defaultBackgroundIntroStorage(),
          });
          permissionsRef.current = permissions;
          const runtime = new BackgroundRunRuntime({
            coordinator: runCoordinator,
            foreground,
            notifier,
            permissions,
            isAndroid: true,
            setWebViewRunActive: (active) => {
              window.__novelHost?.setBackgroundRunActive?.(active);
            },
            readSessionTitle: async (sessionId) => (await repo.getSession(sessionId))?.title ?? null,
            openSession: (sessionId) => {
              openSessionFromNotificationRef.current?.(sessionId);
            },
          });
          runtimeRef.current = runtime;
          runtime.start();
          void subscribeCompletionNotificationTaps(LocalNotifications, (sessionId) => {
            void runtimeRef.current?.handleNotificationTap(sessionId);
          }).then((stop) => {
            stopNotificationTaps = stop;
          });
          // 冷启动时由原生壳从启动 intent 的 extra 里取出会话 id；与插件的保留事件互为兜底。
          const launchSessionId = window.__novelHost?.consumeNotificationLaunchSessionId?.() ?? '';
          if (launchSessionId.trim() !== '') {
            void runtime.handleNotificationTap(launchSessionId.trim());
          }
        }
        await seedBuiltinSkills(repo);
        if (disposed) return;
        const [list, storedSettings, storedWorks, storedCatalog, storedPreferences, storedPromptOverrides, storedPlugins, storedMcp] = await Promise.all([
          repo.listSessions(),
          repo.getSettings(),
          repo.listWorks(),
          repo.getModelCatalog(),
          repo.getGenerationPreferences(),
          repo.getPromptOverrides(),
          loadPluginSettings(repo),
          repo.getPluginSettings(MCP_SETTINGS_STORAGE_KEY),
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
        setPromptOverrides(normalizePromptOverrides(storedPromptOverrides));
        const normalizedPlugins = normalizePluginSettings(storedPlugins);
        webSearchRef.current = normalizeWebSearchSettings(normalizedPlugins[WEB_SEARCH_PLUGIN_ID]);
        vectorSearchRef.current = normalizeVectorSettings(normalizedPlugins[VECTOR_PLUGIN_ID]);
        setPluginSettings(normalizedPlugins);
        setMcpSettings(normalizeMcpSettings(storedMcp));
        setWorks(storedWorks);
        if (disposed) return;
        setSessions(list);
        setReady(true);
        if (list.length === 0) {
          activateNewDraft();
          await flushPendingNotificationSession();
          return;
        }
        await loadSession(list[0]!.id);
        if (!disposed) await flushPendingNotificationSession();
      } catch (caught) {
        if (!disposed) setLocalError(`本地存储打开失败：${messageOf(caught)}`);
      }
    })();
    return () => {
      disposed = true;
      stopNotificationTaps?.();
      runtimeRef.current?.stop();
      runtimeRef.current = null;
      permissionsRef.current = null;
      foregroundRef.current = null;
      const active = coordinatorRef.current;
      if (active !== null) {
        active.dispose();
        if (coordinatorRef.current === active) coordinatorRef.current = null;
      }
    };
  }, [activateNewDraft, flushPendingNotificationSession, loadSession]);

  const refreshSessions = useCallback(async (): Promise<void> => {
    const repo = repoRef.current;
    if (repo === null) return;
    setSessions(await repo.listSessions());
  }, []);

  const newSession = useCallback((): void => {
    const repo = repoRef.current;
    if (repo === null) return;
    const current = currentSessionRef.current;
    if (current === null || draftSessionRef.current?.id !== current.id) activateNewDraft();
    setSidebarOpen(false);
    setFocusSignal((value) => value + 1);
  }, [activateNewDraft]);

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
      const next = await appDialogs.prompt(renameSessionPromptRequest(session.title));
      if (next === null) return;
      const title = next.trim();
      if (title === '' || title === session.title) return;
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
      const active = coordinatorRef.current;
      if (active !== null && active.isRunning(session.id)) {
        const stopConfirmed = await appDialogs.confirm({
          title: `「${session.title}」正在运行`,
          message: '删除前会先停止这个会话的运行；其他会话不受影响。',
          details: ['已经生成的内容会按中断状态保留。'],
          confirmLabel: '继续删除',
          tone: 'danger',
        });
        if (!stopConfirmed) return;
      }
      const confirmed = await appDialogs.confirm({
        title: `删除会话「${session.title}」？`,
        message: '这场对话的全部聊天记录会被永久删除，作品文档不会受影响。',
        details: ['此操作不能撤销。'],
        confirmLabel: '删除会话',
        tone: 'danger',
      });
      if (!confirmed) return;
      active?.clearSession(session.id);
      await repo.deleteSession(session.id);
      const remaining = await repo.listSessions();
      if (session.id !== currentSession?.id) {
        setSessions(remaining);
        return;
      }
      if (remaining.length === 0) {
        setSessions([]);
        activateNewDraft();
        setSidebarOpen(false);
        return;
      }
      setSessions(remaining);
      await loadSession(remaining[0]!.id);
      setSidebarOpen(false);
    },
    [activateNewDraft, currentSession?.id, loadSession],
  );

  const updateMode = useCallback(async (mode: SessionMode | null): Promise<void> => {
    const repo = repoRef.current;
    const session = currentSessionRef.current;
    if (repo === null || session === null) return;
    if (draftSessionRef.current?.id === session.id) {
      patchDraftSession(session.id, { mode });
      return;
    }
    await repo.updateSession(session.id, { mode });
    setCurrentSession((previous) => (previous === null ? null : { ...previous, mode }));
    await refreshSessions();
  }, [patchDraftSession, refreshSessions]);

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
      const session = currentSessionRef.current;
      if (repo === null || session === null || running) return;
      if (draftSessionRef.current?.id === session.id) {
        patchDraftSession(session.id, { workspaceId: workId });
      } else {
        await repo.updateSession(session.id, { workspaceId: workId });
        setCurrentSession((previous) => (previous === null ? null : { ...previous, workspaceId: workId }));
        await refreshSessions();
      }
      workspaceDataVersionRef.current += 1;
      setDocuments(workId === null ? [] : await repo.listDocuments(workId));
      if (workId === null) setWorkspaceOpen(false);
    },
    [patchDraftSession, refreshSessions, running],
  );

  const createWork = useCallback(
    async (input: WorkCreateInput): Promise<void> => {
      const repo = repoRef.current;
      const session = currentSessionRef.current;
      const cleanTitle = input.title.trim();
      if (repo === null || session === null || running || cleanTitle === '') return;
      const work = await repo.createWork({
        title: cleanTitle,
        description: input.description,
        tags: input.tags,
      });
      if (draftSessionRef.current?.id === session.id) {
        patchDraftSession(session.id, { workspaceId: work.id });
      } else {
        await repo.updateSession(session.id, { workspaceId: work.id });
        setCurrentSession((previous) => (previous === null ? null : { ...previous, workspaceId: work.id }));
        await refreshSessions();
      }
      workspaceDataVersionRef.current += 1;
      setWorks(await repo.listWorks());
      setDocuments([]);
    },
    [patchDraftSession, refreshSessions, running],
  );

  const deleteWork = useCallback(
    async (work: Work): Promise<void> => {
      const repo = repoRef.current;
      if (repo === null || running) return;
      await repo.deleteWork(work.id);
      const [nextWorks, nextSessions] = await Promise.all([repo.listWorks(), repo.listSessions()]);
      workspaceDataVersionRef.current += 1;
      setWorks(nextWorks);
      setSessions(nextSessions);
      const current = currentSessionRef.current;
      if (current === null || current.workspaceId !== work.id) return;
      if (draftSessionRef.current?.id === current.id) {
        patchDraftSession(current.id, { workspaceId: null });
      } else {
        const fresh = nextSessions.find((session) => session.id === current.id) ?? null;
        if (fresh !== null) {
          currentSessionRef.current = fresh;
          setCurrentSession(fresh);
        }
      }
      setDocuments([]);
      setWorkspaceOpen(false);
    },
    [patchDraftSession, running],
  );

  /**
   * 手动压缩当前会话上下文。`onAccepted` 在真正开始压缩（已占住运行令牌、进入 running）时调用。
   * @returns 已开始压缩为 true（之后失败、被停止或被新一轮取代仍为 true）；未开始（未配置模型、正在运行等）为 false。
   */
  const compactContext = useCallback(async (onAccepted?: () => void): Promise<boolean> => {
    const coordinatorInstance = coordinatorRef.current;
    const session = currentSessionRef.current;
    if (coordinatorInstance === null || session === null) return false;
    if (coordinatorInstance.isRunning(session.id)) return false;
    if (draftSessionRef.current?.id === session.id) {
      setLocalError('当前没有可压缩的对话上下文。');
      return false;
    }
    if (runConfigRef.current === null) {
      setLocalError(null);
      setSettingsOpen(true);
      return false;
    }
    return coordinatorInstance.compact(session.id, onAccepted);
  }, []);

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
      const coordinatorInstance = coordinatorRef.current;
      const current = currentSessionRef.current;
      if (repo === null || coordinatorInstance === null || current === null) return false;
      if (coordinatorInstance.isRunning(current.id)) return false;
      const storedSession = await repo.getSession(current.id);
      let session = storedSession ?? current;
      if (runConfigRef.current === null) {
        setLocalError(null);
        setSettingsOpen(true);
        return false;
      }
      const isDraft = draftSessionRef.current?.id === session.id;
      const pendingAttachments = retryLastUser ? [] : (options.pendingAttachments ?? []);
      // 草稿只在消息与附件通过校验后落库；校验失败的提示留在当前界面，不制造空会话。
      for (const input of pendingAttachments) {
        const checked = validateAttachmentInput(input);
        if (!checked.ok) {
          const notice = `附件无法发送：${checked.message}`;
          if (isDraft) setLocalError(notice);
          else await appendCommandNotice(session.id, notice);
          return false;
        }
      }
      let messageText = text.trim();
      if (!retryLastUser && messageText === '' && pendingAttachments.length > 0) {
        messageText = '请查看我上传的附件。';
      }
      if (!retryLastUser && messageText === '') {
        if (isDraft) setLocalError('消息不能为空。');
        else await appendCommandNotice(session.id, '消息不能为空。');
        return false;
      }
      session = await materializeDraftSession(repo, session);
      let attachmentRefs: AttachmentRef[] = [];
      if (pendingAttachments.length > 0) {
        const persisted = await persistAttachments(repo, session.id, pendingAttachments);
        if (!persisted.ok) {
          await appendCommandNotice(session.id, `附件无法发送：${persisted.message}`);
          return false;
        }
        attachmentRefs = persisted.refs;
      }
      const metadata: HarnessMessageMetadata | undefined =
        options.userMetadata !== undefined || attachmentRefs.length > 0
          ? {
              ...(options.userMetadata ?? {}),
              ...(attachmentRefs.length > 0 ? { attachments: attachmentRefs } : {}),
            }
          : undefined;

      let optimisticId: string | null = null;
      if (!retryLastUser) {
        const optimistic: StoredMessage = {
          id: newId('local'),
          sessionId: session.id,
          role: 'user',
          parts: [{ type: 'text', text: messageText }],
          ...(metadata === undefined ? {} : { metadata }),
          createdAt: Date.now(),
        };
        optimisticId = optimistic.id;
        if (activeSessionIdRef.current === session.id) {
          setMessages((previous) => [...previous, optimistic]);
        }
      }

      const outcome = await coordinatorInstance.startTurn({
        sessionId: session.id,
        userText: messageText,
        ...(retryLastUser ? { retryLastUser: true } : {}),
        ...(metadata === undefined ? {} : { userMetadata: metadata }),
        ...(options.onAccepted === undefined ? {} : { onAccepted: options.onAccepted }),
      });
      if (!outcome.accepted) {
        // 没被接受（运行中 / 没有可用模型）：撤回乐观消息，保留草稿让作者重试。
        if (optimisticId !== null && activeSessionIdRef.current === session.id) {
          setMessages((previous) => previous.filter((message) => message.id !== optimisticId));
        }
        return false;
      }
      options.onTurnFinished?.(outcome.error !== null);
      return true;
    },
    [appendCommandNotice, materializeDraftSession, persistAttachments],
  );
  const sendMessage = useCallback(
    async (
      text: string,
      attachments: readonly AttachmentInput[] = [],
      onAccepted?: () => void,
    ): Promise<boolean> => {
      const repo = repoRef.current;
      const coordinatorInstance = coordinatorRef.current;
      const current = currentSessionRef.current;
      if (repo === null || coordinatorInstance === null || current === null) return false;
      if (coordinatorInstance.isRunning(current.id)) return false;
      const isDraft = draftSessionRef.current?.id === current.id;
      const trimmed = text.trim();
      const goalCommand = parseGoalCommand(trimmed);
      const planCommand = parsePlanCommand(trimmed);
      const isCompact = trimmed === '/compact';
      if (goalCommand !== null || planCommand !== null || isCompact) {
        setLocalError(null);
        coordinatorInstance.clearError(current.id);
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
        const currentGoal = stored?.goal ?? (isDraft ? current.goal ?? null : null);
        if (
          goalCommand.kind === 'clear' &&
          currentGoal !== null &&
          !(await appDialogs.confirm(goalClearConfirmRequest(currentGoal)))
        ) {
          return false;
        }
        const result = applyGoalCommand(currentGoal, goalCommand, {
          now: Date.now(),
          armed:
            currentGoal !== null && coordinatorInstance.getArmedGoalId(current.id) === currentGoal.id,
          newGoalId: () => newId('goal'),
        });
        if (result.changed) {
          if (isDraft) patchDraftSession(current.id, { goal: result.goal });
          else await repo.updateSession(current.id, { goal: result.goal });
        }
        await appendCommandNotice(current.id, result.notice);
        const fresh = await repo.getSession(current.id);
        setSessions(await repo.listSessions());
        setCurrentSession(fresh);
        if (result.ok) {
          if (result.goal !== null) {
            coordinatorInstance.setGoalArm(current.id, result.goal.id, result.arm);
          } else {
            coordinatorInstance.setGoalArm(current.id, null, false);
          }
          onAccepted?.();
        }
        return result.ok;
      }
      if (planCommand !== null) {
        if (planCommand.kind === 'deactivate') {
          if (isDraft) patchDraftSession(current.id, { planMode: false, planReview: null });
          else await repo.updateSession(current.id, { planMode: false, planReview: null });
          await appendCommandNotice(current.id, '已退出计划模式。');
          const fresh = await repo.getSession(current.id);
          setSessions(await repo.listSessions());
          setCurrentSession(fresh);
          onAccepted?.();
          return true;
        }
        const needsModel = planCommand.kind === 'activate_and_send' || attachments.length > 0;
        if (needsModel && runConfigRef.current === null) {
          setLocalError(null);
          setSettingsOpen(true);
          return false;
        }
        if (isDraft) patchDraftSession(current.id, { planMode: true, planReview: null });
        else await repo.updateSession(current.id, { planMode: true, planReview: null });
        if (planCommand.kind === 'activate') {
          if (attachments.length === 0) {
            await appendCommandNotice(
              current.id,
              '已进入计划模式：先探索并提交计划，批准前不会写入作品。输入任务或 /plan <任务> 开始，/plan off 退出。',
            );
            const fresh = await repo.getSession(current.id);
            setSessions(await repo.listSessions());
            setCurrentSession(fresh);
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
        setLocalError(null);
        coordinatorInstance.clearError(current.id);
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
    [appendCommandNotice, compactContext, executeTurn, modelConfigured, patchDraftSession, settings],
  );
  const retryLast = useCallback(async (): Promise<void> => {
    const coordinatorInstance = coordinatorRef.current;
    const current = currentSessionRef.current;
    if (coordinatorInstance === null || current === null) return;
    if (!coordinatorInstance.getSnapshot(current.id).canRetry || coordinatorInstance.isRunning(current.id)) return;
    await executeTurn('', true);
  }, [executeTurn]);

  const continueInterrupted = useCallback(async (): Promise<void> => {
    const coordinatorInstance = coordinatorRef.current;
    const repo = repoRef.current;
    const current = currentSessionRef.current;
    if (coordinatorInstance === null || repo === null || current === null) return;
    if (coordinatorInstance.isRunning(current.id)) return;
    const fresh = await repo.getSession(current.id);
    if (fresh === null) return;
    if (fresh.goal !== null && fresh.goal !== undefined && fresh.goal.phase === 'active') {
      coordinatorInstance.armGoalForResume(current.id, fresh.goal.id);
    }
    await executeTurn('', true);
  }, [executeTurn]);

  const stop = useCallback((): void => {
    const current = currentSessionRef.current;
    if (current !== null) coordinatorRef.current?.stop(current.id);
  }, []);

  const approvePlan = useCallback(async (): Promise<boolean> => {
    const repo = repoRef.current;
    const current = currentSession;
    const coordinatorInstance = coordinatorRef.current;
    if (repo === null || current === null || coordinatorInstance === null) return false;
    if (coordinatorInstance.isRunning(current.id)) return false;
    const fresh = await repo.getSession(current.id);
    if (fresh === null || fresh.planReview === null || fresh.planReview === undefined) return false;
    if (runConfigRef.current === null) {
      setLocalError(null);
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
      coordinatorRef.current?.clearCanRetry(current.id);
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
  }, [currentSession, executeTurn]);

  const exitPlanMode = useCallback((): void => {
    void sendMessage('/plan off');
  }, [sendMessage]);

  const saveSettings = useCallback(
    async (
      next: ModelCatalog,
      nextPreferences: GenerationPreferences,
      nextPluginSettings?: PluginSettingsMap,
      nextPromptOverrides?: PromptOverrides,
      nextMcpSettings?: McpSettings,
    ): Promise<void> => {
    const repo = repoRef.current;
    if (repo === null) return;
    const normalized = normalizeModelCatalog(next);
    const normalizedPreferences = normalizeGenerationPreferences(nextPreferences);
    const normalizedPromptOverrides = normalizePromptOverrides(nextPromptOverrides ?? promptOverrides);
    const normalizedPlugins =
      nextPluginSettings === undefined ? undefined : normalizePluginSettings(nextPluginSettings);
    const normalizedMcp = normalizeMcpSettings(nextMcpSettings ?? mcpSettingsRef.current);
    await repo.saveModelCatalog(normalized);
    await repo.saveGenerationPreferences(normalizedPreferences);
    await repo.savePromptOverrides(normalizedPromptOverrides);
    await repo.savePluginSettings(MCP_SETTINGS_STORAGE_KEY, normalizedMcp);
    if (normalizedPlugins !== undefined) {
      await Promise.all(
        PLUGIN_DEFINITIONS.map((plugin) =>
          repo.savePluginSettings(plugin.id, normalizedPlugins[plugin.id]),
        ),
      );
      webSearchRef.current = normalizeWebSearchSettings(normalizedPlugins[WEB_SEARCH_PLUGIN_ID]);
      vectorSearchRef.current = normalizeVectorSettings(normalizedPlugins[VECTOR_PLUGIN_ID]);
    }
    setCatalog(normalized);
    setSettings(resolveActiveModel(normalized)?.settings ?? null);
    setPreferences(normalizedPreferences);
    setPromptOverrides(normalizedPromptOverrides);
    mcpSettingsRef.current = normalizedMcp;
    setMcpSettings(normalizedMcp);
    if (normalizedPlugins !== undefined) setPluginSettings(normalizedPlugins);
  }, [promptOverrides]);

  const handleDocumentsChanged = useCallback((next: StoredDocument[]): void => {
    workspaceDataVersionRef.current += 1;
    setDocuments(next);
  }, []);
  const refreshCurrentSession = useCallback(async (): Promise<void> => {
    const repo = repoRef.current;
    const id = currentSession?.id;
    if (repo === null || id === undefined) return;
    if (draftSessionRef.current?.id === id) return;
    const fresh = await repo.getSession(id);
    workspaceDataVersionRef.current += 1;
    setSessions(await repo.listSessions());
    setCurrentSession((previous) => (previous?.id === id ? fresh : previous));
  }, [currentSession?.id]);
  const liveMessagePersisted =
    running && liveMessage !== null && messages.some((message) => message.id === liveMessage.id);
  const liveAssistantActive = running && (liveMessage === null ? liveUsage !== null : !liveMessagePersisted);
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
        ...(liveAssistantActive && liveMessage !== null ? { liveMessage } : {}),
        ...(liveAssistantActive && liveUsage !== null ? { liveUsage } : {}),
        ...(running && liveUserTurn && !liveMessagePersisted ? { liveUserTurn: true } : {}),
      }),
    [
      messages,
      activeContextWindowTokens,
      currentSession?.contextCutoffMessageId,
      currentSession?.contextSummary,
      currentSession?.contextCompactedAt,
      running,
      liveMessage,
      liveUsage,
      liveUserTurn,
      liveMessagePersisted,
      liveAssistantActive,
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
    pluginSettings,
    preferences,
    promptOverrides,
    mcpSettings,
    usageSummary,
    needsModelConfig: !modelConfigured,
    activeConnectionName:
      catalog.connections.find((connection) => connection.id === catalog.activeConnectionId)?.name ?? null,
    running,
    sessionIndicators,
    interrupted,
    continueInterrupted,
    goalArmed:
      currentSession?.goal !== null &&
      currentSession?.goal !== undefined &&
      coordinatorRef.current?.getArmedGoalId(currentSession.id) === currentSession.goal.id,
    liveMessage,
    workspaceRefreshTick,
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
    deleteWork,
    compactContext,
    sendMessage,
    approvePlan,
    exitPlanMode,
    retryLast,
    stop,
    saveSettings,
    handleDocumentsChanged,
    refreshWorkspaceData,
    refreshCurrentSession,
    background: {
      supported: isAndroidBackground,
      status: backgroundStatus,
      refresh: () => {
        void refreshBackgroundStatus();
      },
      requestNotifications: () => {
        void requestBackgroundNotificationPermission();
      },
      requestBatteryExemption: () => {
        void requestBackgroundBatteryExemption();
      },
      openBatterySettings: () => {
        void openBackgroundBatterySettings();
      },
    },
  };
}
