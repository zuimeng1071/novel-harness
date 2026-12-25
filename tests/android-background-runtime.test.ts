import { describe, expect, it } from 'vitest';
import { createMemoryRepository, defaultSettings } from '../src/store/memory.js';
import {
  SessionRunCoordinator,
  type SessionRunConfig,
} from '../src/app/session-run-coordinator.js';
import { BackgroundRunRuntime } from '../src/app/background-runtime.js';
import type { RunAgentTurnInput, RunAgentTurnResult } from '../src/core/agent.js';
import type { CompactSessionResult } from '../src/core/compaction.js';
import { DEFAULT_GENERATION_PREFERENCES } from '../src/core/preferences.js';
import { normalizePromptOverrides } from '../src/core/prompt-settings.js';
import { normalizeWebSearchSettings } from '../src/core/web-search-settings.js';
import { normalizeVectorSettings } from '../src/core/vector-settings.js';
import { defaultMcpSettings } from '../src/core/mcp-settings.js';
import type { HarnessRepository } from '../src/core/repository.js';

function config(): SessionRunConfig {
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
  };
}

interface PendingRun {
  input: RunAgentTurnInput;
  resolve: (result: RunAgentTurnResult) => void;
  reject: (error: unknown) => void;
}

function success(): RunAgentTurnResult {
  return { assistantMessage: null, error: null, aborted: false, title: null, retries: 0 };
}

function failure(error: string): RunAgentTurnResult {
  return { assistantMessage: null, error, aborted: false, title: null, retries: 0 };
}

interface NoticeRecord {
  sessionId: string;
  kind: string;
  error: string | null;
  reasonText: string | null;
  sessionTitle: string | null;
}

interface TestBedOptions {
  android?: boolean;
  foregroundFails?: boolean;
}

function createBed(options: TestBedOptions = {}) {
  const repo: HarnessRepository = createMemoryRepository();
  const runs: PendingRun[] = [];
  const foregroundCounts: number[] = [];
  const notices: NoticeRecord[] = [];
  const cancelled: string[] = [];
  const opened: string[] = [];
  const webViewActive: boolean[] = [];
  let introCount = 0;
  const foreground = { fails: options.foregroundFails === true };
  const runtimeRef: { current: BackgroundRunRuntime | null } = { current: null };

  const coordinator = new SessionRunCoordinator({
    repo,
    runAgentTurn: (input) =>
      new Promise<RunAgentTurnResult>((resolve, reject) => {
        const pending: PendingRun = { input, resolve, reject };
        runs.push(pending);
        input.signal?.addEventListener('abort', () => {
          reject(new DOMException('请求已取消', 'AbortError'));
        });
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
    getConfig: () => config(),
    appendNotice: async () => undefined,
    onSettled: (settlement) => {
      runtimeRef.current?.handleSettled(settlement);
    },
    scheduleLiveFrame: (callback) => {
      callback();
      return () => {};
    },
  });

  const runtime = new BackgroundRunRuntime({
    coordinator,
    foreground: {
      async sync(count) {
        foregroundCounts.push(count);
        if (foreground.fails) throw new Error('前台服务启动失败');
      },
    },
    notifier: {
      async notify(input) {
        notices.push({ ...input });
        return true;
      },
      async cancel(sessionId) {
        cancelled.push(sessionId);
        return true;
      },
    },
    permissions: options.android === false ? null : {
      async runFirstRunIntro() {
        introCount += 1;
        return true;
      },
    },
    isAndroid: options.android !== false,
    setWebViewRunActive: (active) => {
      webViewActive.push(active);
    },
    readSessionTitle: async (sessionId) => (await repo.getSession(sessionId))?.title ?? null,
    openSession: (sessionId) => {
      opened.push(sessionId);
    },
  });
  runtimeRef.current = runtime;
  runtime.start();

  return {
    repo,
    coordinator,
    runtime,
    runs,
    foregroundCounts,
    foreground,
    notices,
    cancelled,
    opened,
    webViewActive,
    getIntroCount: () => introCount,
  };
}

async function waitFor(predicate: () => boolean, rounds = 80): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    if (predicate()) return;
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  }
  throw new Error('condition not reached');
}

async function flush(rounds = 8): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  }
}

describe('后台运行胶水层：前台服务生命周期', () => {
  it('有活动运行时通知原生保持 WebView 可见，归零后解除', async () => {
    const bed = createBed();
    const a = await bed.repo.createSession({ mode: null, title: '写第一章' });
    const running = bed.coordinator.startTurn({ sessionId: a.id, userText: '写' });
    await waitFor(() => bed.runs.length === 1);
    expect(bed.webViewActive.at(-1)).toBe(true);
    bed.runs[0]!.resolve(success());
    await running;
    await flush();
    expect(bed.webViewActive.at(-1)).toBe(false);
  });

  it('活动运行数 0→1→2→1→0 驱动前台服务；服务失败不拖垮运行', async () => {
    const bed = createBed({ foregroundFails: true });
    const a = await bed.repo.createSession({ mode: null, title: '写第一章' });
    const b = await bed.repo.createSession({ mode: null, title: '写第二章' });
    expect(bed.foregroundCounts).toEqual([0]);

    const runningA = bed.coordinator.startTurn({ sessionId: a.id, userText: '写' });
    await waitFor(() => bed.runs.length === 1);
    expect(bed.foregroundCounts).toEqual([0, 1]);
    expect(bed.coordinator.getRunningSessionIds()).toEqual([a.id]);

    const runningB = bed.coordinator.startTurn({ sessionId: b.id, userText: '写' });
    await waitFor(() => bed.runs.length === 2);
    expect(bed.foregroundCounts).toEqual([0, 1, 2]);

    bed.runs[1]!.resolve(success());
    await runningB;
    await waitFor(() => bed.foregroundCounts.length === 4);
    expect(bed.foregroundCounts).toEqual([0, 1, 2, 1]);

    bed.runs[0]!.resolve(success());
    await runningA;
    await waitFor(() => bed.foregroundCounts.length === 5);
    expect(bed.foregroundCounts).toEqual([0, 1, 2, 1, 0]);

    // 前台同步失败时运行结果仍然照常落定：两个会话都在不可见时结算并通知。
    await waitFor(() => bed.notices.length === 2);
    expect(bed.notices.every((notice) => notice.kind === 'done')).toBe(true);
  });

  it('stop() 取消订阅并把常驻通知收掉，之后不再发通知', async () => {
    const bed = createBed();
    const a = await bed.repo.createSession({ mode: null, title: '写第一章' });
    const running = bed.coordinator.startTurn({ sessionId: a.id, userText: '写' });
    await waitFor(() => bed.runs.length === 1);
    expect(bed.foregroundCounts).toEqual([0, 1]);

    bed.runtime.stop();
    await waitFor(() => bed.foregroundCounts.length === 3);
    expect(bed.foregroundCounts).toEqual([0, 1, 0]);

    bed.runs[0]!.resolve(success());
    await running;
    await flush();
    expect(bed.notices).toEqual([]);
  });
});

describe('后台运行胶水层：通知只在会话不可见时发', () => {
  it('正在前台看着该会话跑完：只更新界面，不发通知、不置未读', async () => {
    const bed = createBed();
    const a = await bed.repo.createSession({ mode: null, title: '写第一章' });
    bed.coordinator.setVisibleState({ activeSessionId: a.id, appVisible: true, focused: true });

    const running = bed.coordinator.startTurn({ sessionId: a.id, userText: '写' });
    await waitFor(() => bed.runs.length === 1);
    bed.runs[0]!.resolve(success());
    await running;
    await flush();

    expect(bed.notices).toEqual([]);
    expect(bed.coordinator.getSnapshot(a.id).indicator).toBeNull();
  });

  it('App 在后台（未聚焦）跑完：发一条完成通知并置完成未读；点通知清未读、撤通知并直达会话', async () => {
    const bed = createBed();
    const a = await bed.repo.createSession({ mode: null, title: '写第一章' });
    bed.coordinator.setVisibleState({ activeSessionId: a.id, appVisible: false, focused: false });

    const running = bed.coordinator.startTurn({ sessionId: a.id, userText: '写' });
    await waitFor(() => bed.runs.length === 1);
    bed.runs[0]!.resolve(success());
    await running;
    await waitFor(() => bed.notices.length === 1);
    expect(bed.notices[0]).toEqual({
      sessionId: a.id,
      kind: 'done',
      error: null,
      reasonText: null,
      sessionTitle: '写第一章',
    });
    expect(bed.coordinator.getSnapshot(a.id).indicator).toBe('done-unread');

    await bed.runtime.handleNotificationTap(a.id);
    expect(bed.cancelled).toContain(a.id);
    expect(bed.opened).toEqual([a.id]);
    expect(bed.coordinator.getSnapshot(a.id).indicator).toBeNull();
  });

  it('前台正在看别的会话时 A 跑完：仍然发 A 的通知并置未读', async () => {
    const bed = createBed();
    const a = await bed.repo.createSession({ mode: null, title: '写第一章' });
    const b = await bed.repo.createSession({ mode: null, title: '写第二章' });
    bed.coordinator.setVisibleState({ activeSessionId: b.id, appVisible: true, focused: true });

    const running = bed.coordinator.startTurn({ sessionId: a.id, userText: '写' });
    await waitFor(() => bed.runs.length === 1);
    bed.runs[0]!.resolve(success());
    await running;
    await waitFor(() => bed.notices.length === 1);
    expect(bed.notices[0]!.sessionId).toBe(a.id);
    expect(bed.notices[0]!.kind).toBe('done');
    expect(bed.coordinator.getSnapshot(a.id).indicator).toBe('done-unread');
  });

  it('失败通知带可读原因、未读为失败红点；用户主动停止不发通知也不置未读', async () => {
    const bed = createBed();
    const a = await bed.repo.createSession({ mode: null, title: '写第一章' });
    const running = bed.coordinator.startTurn({ sessionId: a.id, userText: '写' });
    await waitFor(() => bed.runs.length === 1);
    bed.runs[0]!.resolve(failure('网络连接中断'));
    await running;
    await waitFor(() => bed.notices.length === 1);
    expect(bed.notices[0]).toMatchObject({ sessionId: a.id, kind: 'failed', error: '网络连接中断' });
    expect(bed.coordinator.getSnapshot(a.id).indicator).toBe('failed-unread');

    const c = await bed.repo.createSession({ mode: null, title: '写第三章' });
    const stopping = bed.coordinator.startTurn({ sessionId: c.id, userText: '写' });
    await waitFor(() => bed.runs.length === 2);
    bed.coordinator.stop(c.id);
    const outcome = await stopping;
    expect(outcome.aborted).toBe(true);
    await flush();
    expect(bed.notices).toHaveLength(1);
    expect(bed.coordinator.getSnapshot(c.id).indicator).toBeNull();
  });

  it('自动续行达上限 / 阻塞的结算原样透传停下原因', async () => {
    const bed = createBed();
    const a = await bed.repo.createSession({ mode: null, title: '长期目标' });
    bed.runtime.handleSettled({
      sessionId: a.id,
      kind: 'limit',
      error: null,
      reasonText: '已达到最大自动续行轮数（5）',
    });
    bed.runtime.handleSettled({
      sessionId: a.id,
      kind: 'blocked',
      error: null,
      reasonText: '目标缺少关键资料',
    });
    await waitFor(() => bed.notices.length === 2);
    expect(bed.notices.map((notice) => notice.kind)).toEqual(['limit', 'blocked']);
    expect(bed.notices[0]!.reasonText).toBe('已达到最大自动续行轮数（5）');
    expect(bed.notices[1]!.reasonText).toBe('目标缺少关键资料');
  });

  it('打开（切到）某会话时撤掉它的完成通知', async () => {
    const bed = createBed();
    bed.runtime.handleSessionOpened('session-a');
    await waitFor(() => bed.cancelled.length === 1);
    expect(bed.cancelled).toEqual(['session-a']);
  });
});

describe('后台运行胶水层：首次说明只在 Android 首次运行时触发', () => {
  it('第一个运行开始时说明一次，后续运行不再触发', async () => {
    const bed = createBed();
    const a = await bed.repo.createSession({ mode: null, title: 'A' });
    expect(bed.getIntroCount()).toBe(0);

    const first = bed.coordinator.startTurn({ sessionId: a.id, userText: '写' });
    await waitFor(() => bed.runs.length === 1);
    expect(bed.getIntroCount()).toBe(1);
    bed.runs[0]!.resolve(success());
    await first;

    const second = bed.coordinator.startTurn({ sessionId: a.id, userText: '再写' });
    await waitFor(() => bed.runs.length === 2);
    expect(bed.getIntroCount()).toBe(1);
    bed.runs[1]!.resolve(success());
    await second;
  });

  it('桌面 / 浏览器（非 Android、无权限控制器）不触发首次说明', async () => {
    const bed = createBed({ android: false });
    const a = await bed.repo.createSession({ mode: null, title: 'A' });
    const running = bed.coordinator.startTurn({ sessionId: a.id, userText: '写' });
    await waitFor(() => bed.runs.length === 1);
    bed.runs[0]!.resolve(success());
    await running;
    expect(bed.getIntroCount()).toBe(0);
  });
});
