import { describe, expect, it } from 'vitest';
import { createMemoryRepository, defaultSettings } from '../src/store/memory.js';
import {
  SessionRunCoordinator,
  type SessionRunConfig,
  type SessionRunCoordinatorDeps,
  type RunSettlement,
} from '../src/app/session-run-coordinator.js';
import type { RunAgentTurnInput, RunAgentTurnResult } from '../src/core/agent.js';
import type { CompactSessionResult } from '../src/core/compaction.js';
import { DEFAULT_GENERATION_PREFERENCES } from '../src/core/preferences.js';
import { normalizePromptOverrides } from '../src/core/prompt-settings.js';
import { normalizeWebSearchSettings } from '../src/core/web-search-settings.js';
import { normalizeVectorSettings } from '../src/core/vector-settings.js';
import { defaultMcpSettings } from '../src/core/mcp-settings.js';
import type { GoalState } from '../src/core/types.js';
import type { HarnessRepository } from '../src/core/repository.js';

function config(overrides: Partial<SessionRunConfig> = {}): SessionRunConfig {
  return {
    settings: defaultSettings(),
    contextWindowTokens: 128_000,
    preferences: DEFAULT_GENERATION_PREFERENCES,
    promptOverrides: normalizePromptOverrides({}),
    webSearch: normalizeWebSearchSettings(undefined),
    vectorSearch: normalizeVectorSettings(undefined),
    mcpSettings: defaultMcpSettings(),
    fetchImpl: fetch,
    requestFetchImpl: fetch,
    ...overrides,
  };
}

function success(): RunAgentTurnResult {
  return { assistantMessage: null, error: null, aborted: false, title: null, retries: 0 };
}

interface PendingRun {
  input: RunAgentTurnInput;
  resolve: (result: RunAgentTurnResult) => void;
  reject: (error: unknown) => void;
}

interface TestBed {
  repo: HarnessRepository;
  coordinator: SessionRunCoordinator;
  runs: PendingRun[];
  notices: Array<{ sessionId: string; text: string }>;
  settlements: RunSettlement[];
  finished: string[];
  live: string[];
  setConfig: (next: SessionRunConfig | null) => void;
}

function createBed(options: { autoResolve?: boolean } = {}): TestBed {
  const repo = createMemoryRepository();
  let currentConfig: SessionRunConfig | null = config();
  const runs: PendingRun[] = [];
  const notices: Array<{ sessionId: string; text: string }> = [];
  const settlements: RunSettlement[] = [];
  const finished: string[] = [];
  const live: string[] = [];
  const deps: SessionRunCoordinatorDeps = {
    repo,
    runAgentTurn: (input) =>
      new Promise<RunAgentTurnResult>((resolve, reject) => {
        const pending: PendingRun = { input, resolve, reject };
        runs.push(pending);
        input.signal?.addEventListener('abort', () => {
          reject(new DOMException('请求已取消', 'AbortError'));
        });
        if (options.autoResolve === true) queueMicrotask(() => resolve(success()));
      }),
    compactSessionContext: async (): Promise<CompactSessionResult> => ({
      compacted: false,
      reason: 'empty',
      summary: '',
      throughMessageId: null,
      messageCount: 0,
      beforeChars: 0,
      afterChars: 0,
    }),
    getConfig: () => currentConfig,
    appendNotice: async (sessionId, text) => {
      notices.push({ sessionId, text });
    },
    onRunFinished: (info) => {
      finished.push(info.sessionId);
    },
    onLiveMessage: (sessionId, message) => {
      live.push(`${sessionId}:${JSON.stringify(message.parts)}`);
    },
    onSettled: (settlement) => {
      settlements.push(settlement);
    },
    scheduleLiveFrame: (callback) => {
      callback();
      return () => {};
    },
  };
  return {
    repo,
    coordinator: new SessionRunCoordinator(deps),
    runs,
    notices,
    settlements,
    finished,
    live,
    setConfig: (next) => {
      currentConfig = next;
    },
  };
}

async function flush(rounds = 6): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  }
}

async function waitFor(predicate: () => boolean, rounds = 50): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    if (predicate()) return;
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  }
  throw new Error('condition not reached');
}

function goal(overrides: Partial<GoalState> = {}): GoalState {
  return {
    id: 'goal-1',
    revision: 1,
    objective: '写完第一卷',
    phase: 'active',
    roundsStarted: 0,
    maxGoalRounds: 2,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('SessionRunCoordinator: per-session runs', () => {
  it('keeps running while switching sessions and runs multiple sessions concurrently', async () => {
    const bed = createBed();
    const a = await bed.repo.createSession({ mode: null });
    const b = await bed.repo.createSession({ mode: null });

    const sendingA = bed.coordinator.startTurn({ sessionId: a.id, userText: 'A 写第一章' });
    await waitFor(() => bed.runs.length === 1);
    expect(bed.coordinator.getSnapshot(a.id).running).toBe(true);
    expect(bed.coordinator.getSnapshot(a.id).indicator).toBe('running');

    // 切去 B 看，A 仍在跑，没有被 abort
    bed.coordinator.setVisibleState({ activeSessionId: b.id, appVisible: true, focused: true });
    expect(bed.runs[0]!.input.signal?.aborted).toBe(false);
    expect(bed.coordinator.getSnapshot(a.id).running).toBe(true);

    // B 也立刻开跑（不排队、不设上限）
    const sendingB = bed.coordinator.startTurn({ sessionId: b.id, userText: 'B 写第一章' });
    await waitFor(() => bed.runs.length === 2);

    // 同一会话运行中不能再发第二条
    await expect(bed.coordinator.startTurn({ sessionId: a.id, userText: '再来一条' })).resolves.toEqual({
      accepted: false,
      error: null,
      aborted: false,
      settlement: null,
    });

    bed.runs[1]!.resolve(success());
    const outcomeB = await sendingB;
    expect(outcomeB.accepted).toBe(true);
    expect(outcomeB.settlement?.kind).toBe('done');
    expect(bed.coordinator.getSnapshot(a.id).running).toBe(true);

    bed.runs[0]!.resolve(success());
    const outcomeA = await sendingA;
    expect(outcomeA.accepted).toBe(true);
    expect(outcomeA.settlement?.kind).toBe('done');
    expect(bed.coordinator.getSnapshot(a.id).running).toBe(false);
  });

  it('stops only the target session and leaves the other run alive', async () => {
    const bed = createBed();
    const a = await bed.repo.createSession({ mode: null });
    const b = await bed.repo.createSession({ mode: null });

    const sendingA = bed.coordinator.startTurn({ sessionId: a.id, userText: 'A' });
    await waitFor(() => bed.runs.length === 1);
    const sendingB = bed.coordinator.startTurn({ sessionId: b.id, userText: 'B' });
    await waitFor(() => bed.runs.length === 2);

    bed.coordinator.stop(a.id);
    const outcomeA = await sendingA;
    expect(outcomeA.aborted).toBe(true);
    expect(outcomeA.settlement?.kind).toBe('aborted');
    expect(bed.runs[0]!.input.signal?.aborted).toBe(true);
    expect(bed.runs[1]!.input.signal?.aborted).toBe(false);
    expect(bed.coordinator.getSnapshot(b.id).running).toBe(true);
    expect(bed.coordinator.getSnapshot(a.id).indicator).toBeNull();
    expect(bed.settlements).toEqual([]);

    bed.runs[1]!.resolve(success());
    expect((await sendingB).settlement?.kind).toBe('done');
  });

  it('records failures as unread only while the session is not observed, and clears on opening', async () => {
    const bed = createBed();
    const a = await bed.repo.createSession({ mode: null });
    const b = await bed.repo.createSession({ mode: null });
    bed.coordinator.setVisibleState({ activeSessionId: a.id, appVisible: true, focused: true });

    const sendingA = bed.coordinator.startTurn({ sessionId: a.id, userText: 'A' });
    await waitFor(() => bed.runs.length === 1);
    bed.runs[0]!.resolve(success());
    const outcomeA = await sendingA;
    expect(outcomeA.settlement?.kind).toBe('done');
    // 正看着它跑完：不置未读，但结算照发（供调用方判断是否通知）
    expect(bed.coordinator.getSnapshot(a.id).indicator).toBeNull();
    expect(bed.settlements.map((item) => item.kind)).toEqual(['done']);

    const sendingB = bed.coordinator.startTurn({ sessionId: b.id, userText: 'B' });
    await waitFor(() => bed.runs.length === 2);
    bed.runs[1]!.resolve({ ...success(), error: '网络错误' });
    const outcomeB = await sendingB;
    expect(outcomeB.settlement?.kind).toBe('failed');
    expect(outcomeB.error).toBe('网络错误');
    expect(bed.coordinator.getSnapshot(b.id).indicator).toBe('failed-unread');
    expect(bed.coordinator.getSnapshot(b.id).canRetry).toBe(true);
    expect(bed.coordinator.getSnapshot(b.id).error).toBe('网络错误');

    // 打开 B 即清除未读
    bed.coordinator.setVisibleState({ activeSessionId: b.id });
    expect(bed.coordinator.getSnapshot(b.id).indicator).toBeNull();
  });

  it('clears the goal arming on a user-stopped normal turn and does not start a goal round', async () => {
    const bed = createBed();
    const session = await bed.repo.createSession({ mode: 'long' });
    await bed.repo.updateSession(session.id, { goal: goal() });
    bed.coordinator.setVisibleState({ activeSessionId: session.id, appVisible: true, focused: true });

    const sending = bed.coordinator.startTurn({ sessionId: session.id, userText: '写' });
    await waitFor(() => bed.runs.length === 1);
    bed.coordinator.stop(session.id);
    const outcome = await sending;
    expect(outcome.aborted).toBe(true);
    expect(bed.coordinator.getArmedGoalId(session.id)).toBeNull();
    expect(bed.runs).toHaveLength(1);
  });

  it('snapshots settings when the run starts: later config changes apply only to the next run', async () => {
    const bed = createBed();
    const session = await bed.repo.createSession({ mode: null });
    bed.setConfig(config({ settings: { ...defaultSettings(), model: 'first-model' } }));

    const sending = bed.coordinator.startTurn({ sessionId: session.id, userText: 'A' });
    await waitFor(() => bed.runs.length === 1);
    expect(bed.runs[0]!.input.settings.model).toBe('first-model');

    bed.setConfig(config({ settings: { ...defaultSettings(), model: 'second-model' } }));
    bed.runs[0]!.resolve(success());
    await sending;

    const sendingNext = bed.coordinator.startTurn({ sessionId: session.id, userText: 'B' });
    await waitFor(() => bed.runs.length === 2);
    expect(bed.runs[1]!.input.settings.model).toBe('second-model');
    bed.runs[1]!.resolve(success());
    await sendingNext;
  });

  it('publishes and clears the live message for a running session', async () => {
    const bed = createBed();
    const session = await bed.repo.createSession({ mode: null });
    const sending = bed.coordinator.startTurn({ sessionId: session.id, userText: 'A' });
    await waitFor(() => bed.runs.length === 1);
    bed.runs[0]!.input.onUpdate?.({
      id: 'live-1',
      role: 'assistant',
      parts: [{ type: 'text', text: '半句' }],
    });
    expect(bed.coordinator.getSnapshot(session.id).liveMessage?.parts).toEqual([
      { type: 'text', text: '半句' },
    ]);
    expect(bed.live.length).toBeGreaterThan(0);

    bed.runs[0]!.resolve(success());
    await sending;
    expect(bed.coordinator.getSnapshot(session.id).liveMessage).toBeNull();
  });
});

describe('SessionRunCoordinator: goal continuation is per session', () => {
  it('continues a goal to its round limit and settles once with a limit stop', async () => {
    const bed = createBed({ autoResolve: true });
    const session = await bed.repo.createSession({ mode: 'long' });
    await bed.repo.updateSession(session.id, { goal: goal({ maxGoalRounds: 2 }) });
    const other = await bed.repo.createSession({ mode: 'long' });
    bed.coordinator.setVisibleState({ activeSessionId: other.id, appVisible: true, focused: true });

    bed.coordinator.setGoalArm(session.id, 'goal-1', true);
    await waitFor(() => bed.settlements.length === 1);
    await flush();

    expect(bed.runs).toHaveLength(2);
    expect(bed.runs.every((run) => run.input.session.id === session.id)).toBe(true);
    expect(bed.runs[1]!.input.userText).toContain('<goal_round round="2"');
    const stored = await bed.repo.getSession(session.id);
    expect(stored?.goal?.phase).toBe('blocked');
    expect(stored?.goal?.blockedReason).toBe('round-limit');
    expect(bed.settlements).toHaveLength(1);
    expect(bed.settlements[0]?.kind).toBe('limit');
    expect(bed.notices.some((notice) => notice.text.includes('最大自动续行轮数'))).toBe(true);
    expect(bed.coordinator.getSnapshot(session.id).indicator).toBe('done-unread');
    expect(bed.coordinator.getSnapshot(session.id).running).toBe(false);
    expect(bed.coordinator.getArmedGoalId(session.id)).toBeNull();
  });

  it('continues two sessions independently without blocking each other', async () => {
    const bed = createBed({ autoResolve: true });
    const a = await bed.repo.createSession({ mode: 'long' });
    const b = await bed.repo.createSession({ mode: 'long' });
    await bed.repo.updateSession(a.id, { goal: goal({ id: 'goal-a', maxGoalRounds: 2 }) });
    await bed.repo.updateSession(b.id, { goal: goal({ id: 'goal-b', maxGoalRounds: 1 }) });

    bed.coordinator.setGoalArm(a.id, 'goal-a', true);
    bed.coordinator.setGoalArm(b.id, 'goal-b', true);
    await waitFor(() => bed.settlements.length === 2);
    await flush();

    expect(bed.runs.filter((run) => run.input.session.id === a.id)).toHaveLength(2);
    expect(bed.runs.filter((run) => run.input.session.id === b.id)).toHaveLength(1);
    expect((await bed.repo.getSession(a.id))?.goal?.phase).toBe('blocked');
    expect((await bed.repo.getSession(b.id))?.goal?.phase).toBe('blocked');
    expect(new Set(bed.settlements.map((item) => item.sessionId))).toEqual(new Set([a.id, b.id]));
    expect(bed.settlements.every((item) => item.kind === 'limit')).toBe(true);
  });

  it('does not continue when the goal completes during a round', async () => {
    const bed = createBed();
    const session = await bed.repo.createSession({ mode: 'long' });
    await bed.repo.updateSession(session.id, { goal: goal({ maxGoalRounds: 5 }) });

    bed.coordinator.setGoalArm(session.id, 'goal-1', true);
    await waitFor(() => bed.runs.length === 1);
    const updated = await bed.repo.getSession(session.id);
    await bed.repo.updateSession(session.id, {
      goal: { ...updated!.goal!, phase: 'complete', revision: updated!.goal!.revision + 1 },
    });
    bed.runs[0]!.resolve(success());
    await waitFor(() => bed.settlements.length === 1);
    await flush();

    expect(bed.runs).toHaveLength(1);
    expect(bed.settlements).toHaveLength(1);
    expect(bed.settlements[0]?.kind).toBe('done');
    expect(bed.coordinator.getArmedGoalId(session.id)).toBeNull();
  });

  it('pauses the goal and stops the chain on a goal-round error', async () => {
    const bed = createBed();
    const session = await bed.repo.createSession({ mode: 'long' });
    await bed.repo.updateSession(session.id, { goal: goal({ maxGoalRounds: 5 }) });

    bed.coordinator.setGoalArm(session.id, 'goal-1', true);
    await waitFor(() => bed.runs.length === 1);
    bed.runs[0]!.resolve({ ...success(), error: '请求失败' });
    await waitFor(() => bed.settlements.length === 1);
    await flush();

    expect(bed.runs).toHaveLength(1);
    expect(bed.settlements[0]?.kind).toBe('failed');
    const stored = await bed.repo.getSession(session.id);
    expect(stored?.goal?.phase).toBe('paused');
    expect(bed.notices.some((notice) => notice.text.includes('自动续行暂停'))).toBe(true);
    expect(bed.coordinator.getArmedGoalId(session.id)).toBeNull();
  });

  it('settles an ordinary turn as done when the goal was already blocked before it', async () => {
    const bed = createBed();
    const session = await bed.repo.createSession({ mode: 'long' });
    await bed.repo.updateSession(session.id, {
      goal: goal({ phase: 'blocked', blockedReason: '等作者补设定' }),
    });

    const sending = bed.coordinator.startTurn({ sessionId: session.id, userText: '先写一段日常' });
    await waitFor(() => bed.runs.length === 1);
    bed.runs[0]!.resolve(success());
    const outcome = await sending;

    expect(outcome.settlement?.kind).toBe('done');
    expect(bed.settlements).toHaveLength(1);
    expect(bed.settlements[0]?.kind).toBe('done');
  });
});
