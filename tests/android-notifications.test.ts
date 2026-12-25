import { describe, expect, it } from 'vitest';
import {
  AndroidCompletionNotifier,
  COMPLETION_CHANNEL_ID,
  COMPLETION_FALLBACK_TITLE,
  buildCompletionNotification,
  completionNotificationBody,
  completionNotificationId,
  sessionIdFromNotificationExtra,
  subscribeCompletionNotificationTaps,
  type CompletionNotificationAction,
  type CompletionNotificationPluginLike,
  type CompletionNotificationRequest,
} from '../src/platform/android-notifications.js';

interface FakePluginOptions {
  display?: string;
  failScheduleTimes?: number;
  failChannelTimes?: number;
  failCancel?: boolean;
  failListener?: boolean;
}

function createFakePlugin(options: FakePluginOptions = {}) {
  const state = {
    display: options.display ?? 'granted',
    failSchedule: options.failScheduleTimes ?? 0,
    failChannel: options.failChannelTimes ?? 0,
  };
  const scheduled: CompletionNotificationRequest[][] = [];
  const cancelled: Array<{ id: number }> = [];
  const channels: Array<{ id: string; name: string; description?: string; importance?: number }> = [];
  let listener: ((event: CompletionNotificationAction) => void) | null = null;
  let listenerRemoved = false;
  let scheduleCalls = 0;

  const plugin: CompletionNotificationPluginLike = {
    async checkPermissions() {
      return { display: state.display };
    },
    async createChannel(channel) {
      channels.push(channel);
      if (state.failChannel > 0) {
        state.failChannel -= 1;
        throw new Error('渠道创建失败');
      }
    },
    async schedule(request) {
      scheduleCalls += 1;
      scheduled.push(request.notifications);
      if (state.failSchedule > 0) {
        state.failSchedule -= 1;
        throw new Error('调度失败');
      }
      return { notifications: request.notifications.map((item) => ({ id: item.id })) };
    },
    async cancel(request) {
      if (options.failCancel === true) throw new Error('取消失败');
      cancelled.push(...request.notifications);
    },
    async addListener(_eventName, listenerFunc) {
      if (options.failListener === true) throw new Error('监听注册失败');
      listener = listenerFunc;
      return {
        async remove() {
          listenerRemoved = true;
          listener = null;
        },
      };
    },
  };
  return {
    plugin,
    state,
    scheduled,
    cancelled,
    channels,
    get scheduleCalls() {
      return scheduleCalls;
    },
    emit(event: CompletionNotificationAction) {
      listener?.(event);
    },
    get listenerRemoved() {
      return listenerRemoved;
    },
  };
}

describe('完成通知文案与稳定 id', () => {
  it('按结算类型生成正文：完成 / 失败带原因 / 达上限 / 阻塞说明 / 主动停止不发', () => {
    expect(completionNotificationBody('done', null, null)).toBe('本轮已完成');
    expect(completionNotificationBody('failed', 'HTTP 500 服务不可用', null)).toBe('运行失败：HTTP 500 服务不可用');
    expect(completionNotificationBody('failed', null, null)).toBe('运行失败：未知原因');
    expect(completionNotificationBody('failed', '   ', null)).toBe('运行失败：未知原因');
    expect(completionNotificationBody('limit', null, '已达到最大自动续行轮数（3）')).toBe(
      '自动续行已停止：已达到最大自动续行轮数（3）',
    );
    expect(completionNotificationBody('limit', null, null)).toBe('自动续行已停止：已达到最大自动续行轮数');
    expect(completionNotificationBody('blocked', null, '目标缺少关键资料')).toBe('自动续行已停止：目标缺少关键资料');
    expect(completionNotificationBody('blocked', null, null)).toBe('自动续行已停止：目标已被阻塞');
    expect(completionNotificationBody('aborted', null, null)).toBeNull();
    expect(
      buildCompletionNotification({
        sessionId: 's1',
        kind: 'aborted',
        error: null,
        reasonText: null,
        sessionTitle: '写第一章',
      }),
    ).toBeNull();
  });

  it('标题取会话标题，空或纯空白时兜底', () => {
    const base = { sessionId: 's1', kind: 'done' as const, error: null, reasonText: null };
    expect(buildCompletionNotification({ ...base, sessionTitle: ' 写第一章 ' })?.title).toBe('写第一章');
    expect(buildCompletionNotification({ ...base, sessionTitle: '' })?.title).toBe(COMPLETION_FALLBACK_TITLE);
    expect(buildCompletionNotification({ ...base, sessionTitle: '   ' })?.title).toBe(COMPLETION_FALLBACK_TITLE);
    expect(buildCompletionNotification({ ...base, sessionTitle: null })?.title).toBe(COMPLETION_FALLBACK_TITLE);
  });

  it('同一会话的完成通知 id 稳定且为合法正整数；不同会话不同 id，且避开常驻通知 id', () => {
    const first = completionNotificationId('session-a');
    expect(first).toBe(completionNotificationId('session-a'));
    expect(Number.isInteger(first)).toBe(true);
    expect(first).toBeGreaterThanOrEqual(100_000);
    expect(first).toBeLessThanOrEqual(2_147_483_647);
    expect(first).not.toBe(7001);
    expect(completionNotificationId('session-b')).not.toBe(first);
    expect(buildCompletionNotification({
      sessionId: 'session-a',
      kind: 'done',
      error: null,
      reasonText: null,
      sessionTitle: 'A',
    })?.id).toBe(first);
  });
});

describe('AndroidCompletionNotifier', () => {
  it('权限已授予时创建默认重要性渠道，并按会话发一条带 sessionId 的通知', async () => {
    const fake = createFakePlugin();
    const notifier = new AndroidCompletionNotifier(fake.plugin, 3);

    const sent = await notifier.notify({
      sessionId: 's1',
      kind: 'done',
      error: null,
      reasonText: null,
      sessionTitle: '写第一章',
    });

    expect(sent).toBe(true);
    expect(fake.channels).toEqual([
      {
        id: COMPLETION_CHANNEL_ID,
        name: '运行完成通知',
        description: '整段运行结束、失败或自动续行停下时的提醒',
        importance: 3,
      },
    ]);
    expect(fake.scheduled).toEqual([
      [
        {
          id: completionNotificationId('s1'),
          title: '写第一章',
          body: '本轮已完成',
          channelId: COMPLETION_CHANNEL_ID,
          smallIcon: 'ic_stat_novel_harness',
          extra: { sessionId: 's1' },
        },
      ],
    ]);
  });

  it('同一会话再次完成复用同一 id 替换旧通知；渠道只创建一次', async () => {
    const fake = createFakePlugin();
    const notifier = new AndroidCompletionNotifier(fake.plugin);
    await notifier.notify({ sessionId: 's1', kind: 'done', error: null, reasonText: null, sessionTitle: 'A' });
    fake.state.display = 'granted';
    await notifier.notify({ sessionId: 's1', kind: 'failed', error: '超时', reasonText: null, sessionTitle: 'A' });
    await notifier.notify({ sessionId: 's2', kind: 'done', error: null, reasonText: null, sessionTitle: 'B' });

    expect(fake.channels).toHaveLength(1);
    expect(fake.scheduled.map((batch) => batch[0]!.id)).toEqual([
      completionNotificationId('s1'),
      completionNotificationId('s1'),
      completionNotificationId('s2'),
    ]);
    expect(fake.scheduled[1]![0]!.body).toBe('运行失败：超时');
  });

  it('权限未授予时不调度、不抛错；之后授权可以正常发', async () => {
    const fake = createFakePlugin({ display: 'denied' });
    const notifier = new AndroidCompletionNotifier(fake.plugin);

    await expect(
      notifier.notify({ sessionId: 's1', kind: 'done', error: null, reasonText: null, sessionTitle: 'A' }),
    ).resolves.toBe(false);
    expect(fake.scheduled).toEqual([]);
    expect(fake.channels).toEqual([]);

    fake.state.display = 'granted';
    await expect(
      notifier.notify({ sessionId: 's1', kind: 'done', error: null, reasonText: null, sessionTitle: 'A' }),
    ).resolves.toBe(true);
    expect(fake.scheduled).toHaveLength(1);
  });

  it('调度或渠道失败只降级为不发通知，不抛错；恢复后下一次可重试渠道', async () => {
    const fake = createFakePlugin({ failChannelTimes: 1, failScheduleTimes: 1 });
    const notifier = new AndroidCompletionNotifier(fake.plugin);
    const input = { sessionId: 's1', kind: 'done' as const, error: null, reasonText: null, sessionTitle: 'A' };

    await expect(notifier.notify(input)).resolves.toBe(false);
    expect(fake.scheduled).toEqual([]);

    await expect(notifier.notify(input)).resolves.toBe(false);
    expect(fake.scheduleCalls).toBe(1);

    await expect(notifier.notify(input)).resolves.toBe(true);
    expect(fake.channels).toHaveLength(2);
    expect(fake.scheduleCalls).toBe(2);
  });

  it('取消某会话的通知按同一个 id 撤掉；取消失败不抛错', async () => {
    const fake = createFakePlugin();
    const notifier = new AndroidCompletionNotifier(fake.plugin);
    await expect(notifier.cancel('s1')).resolves.toBe(true);
    expect(fake.cancelled).toEqual([{ id: completionNotificationId('s1') }]);

    const failing = createFakePlugin({ failCancel: true });
    await expect(new AndroidCompletionNotifier(failing.plugin).cancel('s1')).resolves.toBe(false);
  });

  it('主动停止（aborted）不会发通知', async () => {
    const fake = createFakePlugin();
    const notifier = new AndroidCompletionNotifier(fake.plugin);
    await expect(
      notifier.notify({ sessionId: 's1', kind: 'aborted', error: null, reasonText: null, sessionTitle: 'A' }),
    ).resolves.toBe(false);
    expect(fake.scheduled).toEqual([]);
    expect(fake.channels).toEqual([]);
  });
});

describe('点按完成通知直达会话', () => {
  it('从通知 extra 取 sessionId，结构不对返回 null', () => {
    expect(sessionIdFromNotificationExtra({ sessionId: ' s-1 ' })).toBe('s-1');
    expect(sessionIdFromNotificationExtra({ sessionId: '' })).toBeNull();
    expect(sessionIdFromNotificationExtra({ sessionId: 42 })).toBeNull();
    expect(sessionIdFromNotificationExtra({})).toBeNull();
    expect(sessionIdFromNotificationExtra(null)).toBeNull();
    expect(sessionIdFromNotificationExtra('s-1')).toBeNull();
  });

  it('监听 localNotificationActionPerformed：带 sessionId 的回调，其余忽略；可取消订阅', async () => {
    const fake = createFakePlugin();
    const tapped: string[] = [];
    const unsubscribe = await subscribeCompletionNotificationTaps(fake.plugin, (sessionId) => tapped.push(sessionId));

    fake.emit({ notification: { extra: { sessionId: 'session-a' } } });
    fake.emit({ notification: { extra: {} } });
    fake.emit({});

    expect(tapped).toEqual(['session-a']);
    unsubscribe();
    expect(fake.listenerRemoved).toBe(true);
  });

  it('监听注册失败时返回空取消函数，不影响启动', async () => {
    const fake = createFakePlugin({ failListener: true });
    const unsubscribe = await subscribeCompletionNotificationTaps(fake.plugin, () => undefined);
    expect(() => unsubscribe()).not.toThrow();
  });
});
