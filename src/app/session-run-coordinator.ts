import type {
  ChatMessage,
  GoalState,
  HarnessMessageMetadata,
  ModelSettings,
  Session,
  TurnUsageTelemetry,
} from '../core/types.js';
import type { HarnessRepository } from '../core/repository.js';
import type { RunAgentTurnInput, RunAgentTurnResult } from '../core/agent.js';
import type { CompactSessionInput, CompactSessionResult } from '../core/compaction.js';
import type { GenerationPreferences } from '../core/preferences.js';
import type { PromptOverrides } from '../core/prompt-settings.js';
import type { WebSearchSettings } from '../core/web-search-settings.js';
import type { VectorSearchSettings } from '../core/vector-settings.js';
import type { McpSettings } from '../core/mcp-settings.js';
import { goalCanAutoContinue, goalRoundPrompt } from '../core/goal.js';

/** 一次运行开始那一刻冻结的配置：运行中改设置不影响它，下一条运行才生效。 */
export interface SessionRunConfig {
  settings: ModelSettings;
  contextWindowTokens: number;
  preferences: GenerationPreferences;
  promptOverrides: PromptOverrides;
  webSearch: WebSearchSettings;
  vectorSearch: VectorSearchSettings;
  mcpSettings: McpSettings;
  fetchImpl: typeof fetch;
  requestFetchImpl: typeof fetch;
}

export type SessionRunKind = 'turn' | 'goal-round' | 'compact';

/** 侧栏逐会话提示状态：运行中优先于未读。 */
export type SessionIndicator = 'running' | 'done-unread' | 'failed-unread';

export type SettlementKind = 'done' | 'failed' | 'limit' | 'blocked' | 'aborted';

export interface RunSettlement {
  sessionId: string;
  kind: SettlementKind;
  error: string | null;
  /** 人类可读的停下原因（例如达到轮数上限）。 */
  reasonText: string | null;
}

export interface TurnOutcome {
  accepted: boolean;
  error: string | null;
  aborted: boolean;
  settlement: RunSettlement | null;
}

export interface SessionRunSnapshot {
  running: boolean;
  liveMessage: ChatMessage | null;
  liveUsage: TurnUsageTelemetry | null;
  liveUserTurn: boolean;
  runStatus: string | null;
  error: string | null;
  canRetry: boolean;
  goalArmed: boolean;
  indicator: SessionIndicator | null;
}

export const EMPTY_RUN_SNAPSHOT: SessionRunSnapshot = Object.freeze({
  running: false,
  liveMessage: null,
  liveUsage: null,
  liveUserTurn: false,
  runStatus: null,
  error: null,
  canRetry: false,
  goalArmed: false,
  indicator: null,
});

const NOT_ACCEPTED: TurnOutcome = { accepted: false, error: null, aborted: false, settlement: null };

export interface StartTurnRequest {
  sessionId: string;
  userText: string;
  retryLastUser?: boolean;
  userMetadata?: HarnessMessageMetadata;
  kind?: 'turn' | 'goal-round';
  /** 本轮被接受（运行已经开始、用户消息已经入列）时立即回调。 */
  onAccepted?: () => void;
}

export interface VisibleState {
  activeSessionId: string | null;
  appVisible: boolean;
  focused: boolean;
}

export interface RunFinishedInfo {
  sessionId: string;
  kind: SessionRunKind;
  outcome: TurnOutcome;
}

export interface SessionRunCoordinatorDeps {
  repo: HarnessRepository;
  runAgentTurn: (input: RunAgentTurnInput) => Promise<RunAgentTurnResult>;
  compactSessionContext: (input: CompactSessionInput) => Promise<CompactSessionResult>;
  /** 当前设置快照；返回 null 表示当前没有可用模型配置。 */
  getConfig: () => SessionRunConfig | null;
  /** 给会话追加一条只显示在界面上的命令回执（不进模型上下文）。 */
  appendNotice: (sessionId: string, text: string) => Promise<void>;
  /** 每一轮运行（含 goal 自动续行轮、压缩）结束后调用，供界面刷新会话列表 / 当前作品。 */
  onRunFinished?: (info: RunFinishedInfo) => void;
  /** 流式消息快照更新（未经 rAF 节流），供界面在生成中刷新作品 / 用量。 */
  onLiveMessage?: (sessionId: string, message: ChatMessage) => void;
  /** 整段连续运行真正停下时的结算（不含用户主动停止）；供后台通知使用。 */
  onSettled?: (settlement: RunSettlement) => void;
  now?: () => number;
  /** 流式 UI 快照的合帧调度；缺省用 requestAnimationFrame / setTimeout。 */
  scheduleLiveFrame?: (callback: () => void) => () => void;
}

interface RunState {
  running: boolean;
  startingGoal: boolean;
  kind: SessionRunKind | null;
  controller: AbortController | null;
  runId: number;
  stopRequested: boolean;
  liveMessage: ChatMessage | null;
  liveUsage: TurnUsageTelemetry | null;
  liveUserTurn: boolean;
  runStatus: string | null;
  error: string | null;
  canRetry: boolean;
  armedGoalId: string | null;
}

function newRunState(): RunState {
  return {
    running: false,
    startingGoal: false,
    kind: null,
    controller: null,
    runId: 0,
    stopRequested: false,
    liveMessage: null,
    liveUsage: null,
    liveUserTurn: false,
    runStatus: null,
    error: null,
    canRetry: false,
    armedGoalId: null,
  };
}

function isAbortError(value: unknown): boolean {
  return value instanceof Error && value.name === 'AbortError';
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function defaultScheduleLiveFrame(callback: () => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(() => callback());
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(callback, 16);
  return () => clearTimeout(id);
}

/**
 * 会话运行协调器：每个会话一份独立的运行状态（DSH 的 session 状态模型在本机的投影）。
 *
 * - 运行状态以 sessionId 为键；切换 / 新建 / 删除别的会话不碰任何运行。
 * - 不设并发上限、不排队；同一会话同一时刻最多一个运行（对话、压缩或一轮 goal 续行）。
 * - 每段连续运行（普通轮次，或 goal 自动续行从开始到停下）只在真正停下时结算一次，
 *   用结算结果同时驱动侧栏未读与完成通知。
 * - 所有状态只在内存；刷新 / 重启即清空。
 */
export class SessionRunCoordinator {
  private readonly deps: SessionRunCoordinatorDeps;
  private readonly states = new Map<string, RunState>();
  private readonly unread = new Map<string, 'done' | 'failed'>();
  private readonly deleted = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly snapshots = new Map<string, SessionRunSnapshot>();
  private readonly pendingLive = new Map<string, ChatMessage>();
  private readonly now: () => number;
  private readonly scheduleLiveFrame: (callback: () => void) => () => void;
  private visible: VisibleState = { activeSessionId: null, appVisible: true, focused: true };
  private liveFlushScheduled = false;
  private cancelLiveFlush: (() => void) | null = null;

  constructor(deps: SessionRunCoordinatorDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.scheduleLiveFrame = deps.scheduleLiveFrame ?? defaultScheduleLiveFrame;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(sessionId: string): SessionRunSnapshot {
    const cached = this.snapshots.get(sessionId);
    if (cached !== undefined) return cached;
    const built = this.buildSnapshot(sessionId);
    this.snapshots.set(sessionId, built);
    return built;
  }

  private buildSnapshot(sessionId: string): SessionRunSnapshot {
    const state = this.states.get(sessionId);
    const unread = this.unread.get(sessionId) ?? null;
    if (state === undefined) {
      if (unread === null) return EMPTY_RUN_SNAPSHOT;
      return {
        ...EMPTY_RUN_SNAPSHOT,
        indicator: unread === 'failed' ? 'failed-unread' : 'done-unread',
      };
    }
    const active = state.running || state.startingGoal;
    const indicator: SessionIndicator | null = active
      ? 'running'
      : unread === null
        ? null
        : unread === 'failed'
          ? 'failed-unread'
          : 'done-unread';
    return {
      running: active,
      liveMessage: state.running ? state.liveMessage : null,
      liveUsage: state.running ? state.liveUsage : null,
      liveUserTurn: state.running && state.liveUserTurn,
      runStatus: state.runStatus,
      error: state.error,
      canRetry: state.canRetry,
      goalArmed: state.armedGoalId !== null,
      indicator,
    };
  }

  private notify(): void {
    this.snapshots.clear();
    for (const listener of [...this.listeners]) listener();
  }

  private stateOf(sessionId: string): RunState {
    let state = this.states.get(sessionId);
    if (state === undefined) {
      state = newRunState();
      this.states.set(sessionId, state);
    }
    return state;
  }

  isRunning(sessionId: string): boolean {
    const state = this.states.get(sessionId);
    return state !== undefined && (state.running || state.startingGoal);
  }

  /** 只读：当前有活动运行（含 goal 自动续行调度中、手动压缩）的会话 id。供前台服务同步活动数。 */
  getRunningSessionIds(): string[] {
    const ids: string[] = [];
    for (const [sessionId, state] of this.states) {
      if (state.running || state.startingGoal) ids.push(sessionId);
    }
    return ids;
  }

  /** 只读：这个会话此刻是否被作者看见（App 可见且有焦点、且当前正停在该会话）。 */
  isSessionObserved(sessionId: string): boolean {
    return this.isObserved(sessionId);
  }

  getIndicator(sessionId: string): SessionIndicator | null {
    return this.getSnapshot(sessionId).indicator;
  }

  /** 当前可见会话 / 窗口是否可见且有焦点：用来决定是否算“看见了这个会话”。 */
  setVisibleState(patch: Partial<VisibleState>): void {
    const next: VisibleState = { ...this.visible, ...patch };
    if (
      next.activeSessionId === this.visible.activeSessionId &&
      next.appVisible === this.visible.appVisible &&
      next.focused === this.visible.focused
    ) {
      return;
    }
    this.visible = next;
    const active = next.activeSessionId;
    if (active !== null && this.isObserved(active) && this.unread.delete(active)) {
      this.notify();
      return;
    }
    // 可见性本身也可能被界面消费（如“待继续”提示）；状态快照不含它，通知无副作用。
    this.notify();
  }

  private isObserved(sessionId: string): boolean {
    return (
      this.visible.activeSessionId === sessionId && this.visible.appVisible && this.visible.focused
    );
  }

  clearError(sessionId: string): void {
    const state = this.states.get(sessionId);
    if (state === undefined || (state.error === null && !state.canRetry)) return;
    state.error = null;
    state.canRetry = false;
    this.notify();
  }

  /** 只清掉“可重试”标记，保留错误文本（例如计划批准失败还原计划后不再提供普通重试）。 */
  clearCanRetry(sessionId: string): void {
    const state = this.states.get(sessionId);
    if (state === undefined || !state.canRetry) return;
    state.canRetry = false;
    this.notify();
  }

  clearUnread(sessionId: string): void {
    if (this.unread.delete(sessionId)) this.notify();
  }

  getArmedGoalId(sessionId: string): string | null {
    return this.states.get(sessionId)?.armedGoalId ?? null;
  }

  /** `/goal` 命令改动了 arming 时调用；armed 为 true 会按现状尝试启动该会话的自动续行。 */
  setGoalArm(sessionId: string, goalId: string | null, armed: boolean): void {
    const state = this.stateOf(sessionId);
    if (armed && goalId !== null) {
      state.armedGoalId = goalId;
      this.notify();
      void this.continueGoal(sessionId);
      return;
    }
    if (goalId === null || state.armedGoalId === goalId) state.armedGoalId = null;
    this.notify();
  }

  /** 重试中断的一轮前先恢复 goal 的自动续行，但不要立即启动下一轮（等这次重试结束再继续）。 */
  armGoalForResume(sessionId: string, goalId: string): void {
    const state = this.stateOf(sessionId);
    state.armedGoalId = goalId;
    this.notify();
  }

  private syncGoalArming(
    previous: GoalState | null | undefined,
    next: GoalState | null | undefined,
    state: RunState,
  ): void {
    const prevActive = previous !== null && previous !== undefined && previous.phase === 'active';
    const nextActive = next !== null && next !== undefined && next.phase === 'active';
    if (nextActive && next !== null && next !== undefined) {
      if (!(prevActive && previous !== null && previous !== undefined && previous.id === next.id)) {
        state.armedGoalId = next.id;
      }
      if (state.armedGoalId === previous?.id && previous?.id !== next.id) {
        state.armedGoalId = next.id;
      }
      return;
    }
    if (
      state.armedGoalId !== null &&
      (state.armedGoalId === previous?.id || state.armedGoalId === next?.id)
    ) {
      state.armedGoalId = null;
    }
  }

  /** 主动停止一个会话；只中止这个会话的当前运行，不影响其他会话。 */
  stop(sessionId: string): void {
    const state = this.states.get(sessionId);
    if (state === undefined) return;
    if (state.running) {
      state.stopRequested = true;
      state.controller?.abort();
      return;
    }
    if (state.startingGoal) {
      // 两轮 goal 之间的等待（getSession / updateSession）也允许停止：解除该会话的自动续行，
      // 让进行中的续行循环在下一个检查点退出。
      state.startingGoal = false;
      state.stopRequested = true;
      state.armedGoalId = null;
      this.notify();
    }
  }

  /** 删除会话前清掉它的运行态、未读与 goal arming（先停止该会话）。 */
  clearSession(sessionId: string): void {
    const state = this.states.get(sessionId);
    if (state?.running === true) {
      state.stopRequested = true;
      state.controller?.abort();
    }
    this.states.delete(sessionId);
    this.unread.delete(sessionId);
    this.deleted.add(sessionId);
    this.pendingLive.delete(sessionId);
    this.notify();
  }

  /** 页面卸载：中止所有运行，释放监听。 */
  dispose(): void {
    for (const [sessionId, state] of this.states) {
      if (state.running) {
        state.stopRequested = true;
        state.controller?.abort();
      }
      void sessionId;
    }
    if (this.cancelLiveFlush !== null) {
      this.cancelLiveFlush();
      this.cancelLiveFlush = null;
    }
    this.listeners.clear();
  }

  private publishLiveMessage(sessionId: string, message: ChatMessage): void {
    this.pendingLive.set(sessionId, message);
    this.deps.onLiveMessage?.(sessionId, message);
    if (this.liveFlushScheduled) return;
    this.liveFlushScheduled = true;
    this.cancelLiveFlush = this.scheduleLiveFrame(() => {
      this.liveFlushScheduled = false;
      this.cancelLiveFlush = null;
      if (this.pendingLive.size === 0) return;
      for (const [id, pending] of [...this.pendingLive]) {
        this.pendingLive.delete(id);
        const state = this.states.get(id);
        if (state !== undefined && state.running) state.liveMessage = pending;
      }
      this.notify();
    });
  }

  async startTurn(request: StartTurnRequest): Promise<TurnOutcome> {
    const { sessionId } = request;
    this.deleted.delete(sessionId);
    if (this.isRunning(sessionId)) return NOT_ACCEPTED;
    const config = this.deps.getConfig();
    if (config === null) return NOT_ACCEPTED;
    const session = await this.deps.repo.getSession(sessionId);
    if (session === null || this.isRunning(sessionId)) return NOT_ACCEPTED;
    const result = await this.executeRun(request, session, config);
    if (result.wantsContinue) void this.continueGoal(sessionId);
    return result.outcome;
  }

  private recordSettlement(settlement: RunSettlement): void {
    if (settlement.kind !== 'aborted') {
      if (!this.isObserved(settlement.sessionId)) {
        this.unread.set(settlement.sessionId, settlement.kind === 'failed' ? 'failed' : 'done');
      }
      this.deps.onSettled?.(settlement);
    }
    this.notify();
  }

  private async executeRun(
    request: StartTurnRequest,
    session: Session,
    config: SessionRunConfig,
  ): Promise<{ outcome: TurnOutcome; wantsContinue: boolean }> {
    const { sessionId } = request;
    const state = this.stateOf(sessionId);
    const kind: 'turn' | 'goal-round' = request.kind ?? 'turn';
    const controller = new AbortController();
    state.running = true;
    state.kind = kind;
    state.controller = controller;
    state.runId += 1;
    state.stopRequested = false;
    state.error = null;
    state.canRetry = false;
    state.runStatus = null;
    state.liveMessage = null;
    state.liveUsage = null;
    state.liveUserTurn = kind === 'goal-round';
    const runId = state.runId;
    this.notify();
    request.onAccepted?.();

    let result: RunAgentTurnResult | null = null;
    let thrown: unknown = null;
    try {
      const input: RunAgentTurnInput = {
        repo: this.deps.repo,
        session,
        userText: request.userText,
        settings: config.settings,
        contextWindowTokens: config.contextWindowTokens,
        preferences: config.preferences,
        promptOverrides: config.promptOverrides,
        webSearch: () => config.webSearch,
        vectorSearch: () => config.vectorSearch,
        mcpSettings: () => config.mcpSettings,
        fetchImpl: config.fetchImpl,
        requestFetchImpl: config.requestFetchImpl,
        signal: controller.signal,
        ...(request.retryLastUser === true ? { retryLastUser: true } : {}),
        ...(request.userMetadata === undefined ? {} : { userMetadata: request.userMetadata }),
        onUpdate: (message) => {
          if (message === null || runId !== state.runId) return;
          this.publishLiveMessage(sessionId, message);
        },
        onStatus: (text) => {
          if (runId !== state.runId) return;
          state.runStatus = text;
          this.notify();
        },
        onUsage: (usage) => {
          if (runId !== state.runId) return;
          state.liveUsage = usage;
          this.notify();
        },
      };
      result = await this.deps.runAgentTurn(input);
    } catch (caught) {
      thrown = caught;
    }

    const thrownAborted = thrown !== null && isAbortError(thrown);
    const aborted = result?.aborted === true || thrownAborted || state.stopRequested;
    const runError = result?.error ?? (thrown !== null && !thrownAborted ? messageOf(thrown) : null);

    if (this.deleted.has(sessionId)) {
      state.running = false;
      state.kind = null;
      state.controller = null;
      state.runStatus = null;
      state.liveMessage = null;
      state.liveUsage = null;
      state.liveUserTurn = false;
      return {
        outcome: { accepted: true, error: null, aborted: true, settlement: null },
        wantsContinue: false,
      };
    }

    let fresh: Session = (await this.deps.repo.getSession(sessionId).catch(() => null)) ?? session;

    if (kind === 'goal-round' && (aborted || runError !== null)) {
      const latestGoal = fresh.goal;
      if (latestGoal !== null && latestGoal !== undefined && latestGoal.phase === 'active') {
        const paused: GoalState = {
          ...latestGoal,
          phase: 'paused',
          revision: latestGoal.revision + 1,
          updatedAt: this.now(),
        };
        try {
          await this.deps.repo.updateSession(sessionId, { goal: paused });
        } catch {
          // 兜底暂停失败不覆盖原始错误；已解除自动续行，不会继续循环。
        }
        fresh = { ...fresh, goal: paused };
        await this.deps.appendNotice(
          sessionId,
          aborted
            ? '长期目标自动续行已中断并暂停；用「继续」或 /goal resume 恢复。'
            : `长期目标自动续行暂停：${runError ?? '模型请求失败'}`,
        );
      }
    } else if (kind === 'turn' && aborted) {
      const latestGoal = fresh.goal;
      if (latestGoal !== null && latestGoal !== undefined && state.armedGoalId === latestGoal.id) {
        state.armedGoalId = null;
      }
    }
    this.syncGoalArming(session.goal, fresh.goal, state);

    let willContinue = false;
    let limitStopped = false;
    if (!aborted && runError === null) {
      const goal = fresh.goal;
      if (
        goal !== null &&
        goal !== undefined &&
        goal.phase === 'active' &&
        state.armedGoalId === goal.id &&
        fresh.planMode !== true &&
        this.deps.getConfig() !== null
      ) {
        if (!goalCanAutoContinue(goal)) {
          limitStopped = await this.stopGoalAtLimit(sessionId, goal);
          fresh = (await this.deps.repo.getSession(sessionId).catch(() => null)) ?? fresh;
        } else {
          willContinue = true;
        }
      }
    }

    let settlement: RunSettlement | null = null;
    if (aborted) {
      settlement = { sessionId, kind: 'aborted', error: null, reasonText: null };
    } else if (runError !== null) {
      settlement = { sessionId, kind: 'failed', error: runError, reasonText: null };
    } else if (limitStopped) {
      settlement = {
        sessionId,
        kind: 'limit',
        error: null,
        reasonText: `已达到最大自动续行轮数（${fresh.goal?.maxGoalRounds ?? ''}）`,
      };
    } else if (
      !willContinue &&
      fresh.goal?.phase === 'blocked' &&
      session.goal?.phase === 'active'
    ) {
      // 只有“这一轮把 active 目标带成 blocked”才算目标阻塞停下；目标早已 blocked 时普通轮次仍按完成结算。
      settlement = {
        sessionId,
        kind: 'blocked',
        error: null,
        reasonText: fresh.goal.blockedReason ?? '目标被阻塞',
      };
    } else if (!willContinue) {
      settlement = { sessionId, kind: 'done', error: null, reasonText: null };
    }

    state.running = false;
    state.kind = null;
    state.controller = null;
    state.runStatus = null;
    state.liveMessage = null;
    state.liveUsage = null;
    state.liveUserTurn = false;
    state.error = runError;
    state.canRetry = kind === 'turn' && runError !== null && !aborted && thrown === null;
    this.notify();

    if (settlement !== null) this.recordSettlement(settlement);

    const outcome: TurnOutcome = { accepted: true, error: runError, aborted, settlement };
    try {
      this.deps.onRunFinished?.({ sessionId, kind, outcome });
    } catch {
      // 界面刷新失败不改变本轮已经产生的结果。
    }
    return { outcome, wantsContinue: willContinue };
  }

  private async stopGoalAtLimit(sessionId: string, goal: GoalState): Promise<boolean> {
    const fresh = await this.deps.repo.getSession(sessionId);
    const currentGoal = fresh?.goal;
    if (
      fresh === null ||
      currentGoal === null ||
      currentGoal === undefined ||
      currentGoal.id !== goal.id ||
      currentGoal.phase !== 'active' ||
      currentGoal.roundsStarted < currentGoal.maxGoalRounds
    ) {
      return false;
    }
    const blocked: GoalState = {
      ...currentGoal,
      phase: 'blocked',
      blockedReason: 'round-limit',
      revision: currentGoal.revision + 1,
      updatedAt: this.now(),
    };
    await this.deps.repo.updateSession(sessionId, { goal: blocked });
    const state = this.states.get(sessionId);
    if (state !== undefined && state.armedGoalId === currentGoal.id) {
      state.armedGoalId = null;
    }
    await this.deps.appendNotice(
      sessionId,
      `已达到最大自动续行轮数（${blocked.maxGoalRounds}）；长期目标已停止自动续行。可用 /goal 查看，/goal clear 后新建。`,
    );
    return true;
  }

  /**
   * 按当前 goal 状态继续这个会话的自动续行。只在整段连续运行停下前的调度里被调用；
   * 不碰其他会话；同一会话同时最多一个续行循环（startingGoal 守卫）。
   */
  private async continueGoal(sessionId: string): Promise<void> {
    const state = this.states.get(sessionId);
    if (state === undefined || state.running || state.startingGoal) return;
    state.startingGoal = true;
    this.notify();
    try {
      for (;;) {
        if (this.deleted.has(sessionId)) break;
        const config = this.deps.getConfig();
        if (config === null) break;
        const base = await this.deps.repo.getSession(sessionId);
        if (base === null || this.deleted.has(sessionId)) break;
        const goal = base.goal;
        if (
          base.planMode === true ||
          state.running ||
          !state.startingGoal ||
          goal === null ||
          goal === undefined ||
          goal.phase !== 'active' ||
          state.armedGoalId !== goal.id
        ) {
          break;
        }
        if (!goalCanAutoContinue(goal)) {
          const stopped = await this.stopGoalAtLimit(sessionId, goal);
          if (stopped) {
            this.recordSettlement({
              sessionId,
              kind: 'limit',
              error: null,
              reasonText: `已达到最大自动续行轮数（${goal.maxGoalRounds}）`,
            });
          }
          break;
        }
        const roundNo = goal.roundsStarted + 1;
        const updatedGoal: GoalState = {
          ...goal,
          roundsStarted: roundNo,
          revision: goal.revision + 1,
          updatedAt: this.now(),
        };
        await this.deps.repo.updateSession(sessionId, { goal: updatedGoal });
        if (this.deleted.has(sessionId) || !state.startingGoal || state.armedGoalId !== goal.id) {
          break;
        }
        const session: Session = { ...base, goal: updatedGoal };
        const result = await this.executeRun(
          {
            sessionId,
            userText: goalRoundPrompt(updatedGoal, roundNo),
            kind: 'goal-round',
            userMetadata: { goalRound: roundNo, goalRoundMax: updatedGoal.maxGoalRounds },
          },
          session,
          config,
        );
        if (!result.wantsContinue) break;
      }
    } catch (caught) {
      const stateNow = this.states.get(sessionId);
      if (stateNow !== undefined) {
        stateNow.error = messageOf(caught);
        this.notify();
      }
    } finally {
      const stateNow = this.states.get(sessionId);
      if (stateNow !== undefined) stateNow.startingGoal = false;
      this.notify();
    }
  }

  /** 手动压缩当前会话上下文；占用该会话运行位，不产生未读 / 通知。 */
  async compact(sessionId: string, onAccepted?: () => void): Promise<boolean> {
    if (this.isRunning(sessionId)) return false;
    const config = this.deps.getConfig();
    if (config === null) return false;
    const session = await this.deps.repo.getSession(sessionId);
    if (session === null) return false;
    const state = this.stateOf(sessionId);
    if (state.running || state.startingGoal) return false;
    const controller = new AbortController();
    state.running = true;
    state.kind = 'compact';
    state.controller = controller;
    state.runId += 1;
    state.stopRequested = false;
    state.error = null;
    state.canRetry = false;
    state.runStatus = '正在压缩上下文…';
    state.liveMessage = null;
    state.liveUsage = null;
    state.liveUserTurn = false;
    this.notify();
    onAccepted?.();
    try {
      const result = await this.deps.compactSessionContext({
        repo: this.deps.repo,
        session,
        settings: config.settings,
        mode: 'manual',
        contextWindowTokens: config.contextWindowTokens,
        thresholdPercent: config.preferences.autoCompactThresholdPercent,
        fetchImpl: config.fetchImpl,
        signal: controller.signal,
        retryAttempts: config.preferences.maxRetries + 1,
      });
      if (result.compacted === false) {
        state.error =
          result.reason === 'empty'
            ? '当前没有可压缩的对话上下文。'
            : result.error !== undefined
              ? `上下文压缩失败：${result.error}`
              : null;
      }
    } catch (caught) {
      if (!isAbortError(caught)) state.error = messageOf(caught);
    } finally {
      state.running = false;
      state.kind = null;
      state.controller = null;
      state.runStatus = null;
      state.liveMessage = null;
      state.liveUsage = null;
      state.liveUserTurn = false;
      this.notify();
      try {
        this.deps.onRunFinished?.({
          sessionId,
          kind: 'compact',
          outcome: { accepted: true, error: state.error, aborted: controller.signal.aborted, settlement: null },
        });
      } catch {
        // 刷新失败不影响压缩结果
      }
    }
    return true;
  }
}
