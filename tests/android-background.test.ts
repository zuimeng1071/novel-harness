import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_CHANNEL_ID,
  BACKGROUND_NOTIFICATION_ID,
  BACKGROUND_NOTIFICATION_ICON,
  BACKGROUND_NOTIFICATION_TITLE,
  backgroundNotificationBody,
  createForegroundServiceSync,
  type ForegroundNotificationOptions,
  type ForegroundServicePluginLike,
} from '../src/platform/android-background.js';

interface FakeCall {
  name: 'createChannel' | 'start' | 'update' | 'stop';
  options?: unknown;
}

interface FakeOptions {
  failChannelTimes?: number;
  failStartTimes?: number;
  failUpdateTimes?: number;
  failStopTimes?: number;
}

function createFakePlugin(options: FakeOptions = {}) {
  const calls: FakeCall[] = [];
  const remaining = {
    channel: options.failChannelTimes ?? 0,
    start: options.failStartTimes ?? 0,
    update: options.failUpdateTimes ?? 0,
    stop: options.failStopTimes ?? 0,
  };
  const maybeFail = (kind: keyof typeof remaining, message: string): void => {
    if (remaining[kind] > 0) {
      remaining[kind] -= 1;
      throw new Error(message);
    }
  };
  const plugin: ForegroundServicePluginLike = {
    async createNotificationChannel(channel) {
      calls.push({ name: 'createChannel', options: channel });
      maybeFail('channel', '渠道被拒绝');
    },
    async startForegroundService(notification) {
      calls.push({ name: 'start', options: notification });
      maybeFail('start', '系统不允许启动前台服务');
    },
    async updateForegroundService(notification) {
      calls.push({ name: 'update', options: notification });
      maybeFail('update', '无法更新常驻通知');
    },
    async stopForegroundService() {
      calls.push({ name: 'stop' });
      maybeFail('stop', '无法停止前台服务');
    },
  };
  return { plugin, calls };
}

function bodyOf(call: FakeCall): string {
  return (call.options as ForegroundNotificationOptions).body;
}

describe('Android 前台服务适配器', () => {
  it('活动运行数 0→1→2→1→0 时依次启动、只更新会话数、归零停止', async () => {
    const { plugin, calls } = createFakePlugin();
    const sync = createForegroundServiceSync(plugin, { channelImportance: 2 });

    await sync.sync(0);
    expect(calls).toEqual([]);

    await sync.sync(1);
    expect(calls.map((call) => call.name)).toEqual(['createChannel', 'start']);
    expect(calls[0]!.options).toMatchObject({ id: BACKGROUND_CHANNEL_ID, importance: 2 });

    await sync.sync(2);
    await sync.sync(2);
    await sync.sync(1);
    await sync.sync(0);

    expect(calls.map((call) => call.name)).toEqual(['createChannel', 'start', 'update', 'update', 'stop']);
    expect(calls.filter((call) => call.name === 'update').map(bodyOf)).toEqual([
      '2 个会话运行中',
      '1 个会话运行中',
    ]);
    expect(sync.getSnapshot()).toEqual({ running: false, activeRunCount: 0, lastError: null });
  });

  it('常驻通知固定标题、正文只写会话数、静音且没有按钮 / 进度字段', async () => {
    const { plugin, calls } = createFakePlugin();
    const sync = createForegroundServiceSync(plugin);

    await sync.sync(3);

    const start = calls.find((call) => call.name === 'start');
    expect(start?.options).toEqual({
      id: BACKGROUND_NOTIFICATION_ID,
      title: BACKGROUND_NOTIFICATION_TITLE,
      body: '3 个会话运行中',
      smallIcon: BACKGROUND_NOTIFICATION_ICON,
      silent: true,
      notificationChannelId: BACKGROUND_CHANNEL_ID,
    });
    expect(start?.options).not.toHaveProperty('buttons');
    expect(start?.options).not.toHaveProperty('progress');
    expect(backgroundNotificationBody(1)).toBe('1 个会话运行中');
    expect(backgroundNotificationBody(0)).toBe('0 个会话运行中');
  });

  it('连续快速变化时按调用顺序串行执行，不会乱序启动 / 停止', async () => {
    const { plugin, calls } = createFakePlugin();
    const sync = createForegroundServiceSync(plugin);

    const first = sync.sync(1);
    const second = sync.sync(2);
    const third = sync.sync(0);
    await Promise.all([first, second, third]);

    expect(calls.map((call) => call.name)).toEqual(['createChannel', 'start', 'update', 'stop']);
    expect(calls.filter((call) => call.name === 'update').map(bodyOf)).toEqual(['2 个会话运行中']);
  });

  it('启动失败不抛出，记录原因并降级；同一数量不反复重试，数量变化后再试', async () => {
    const { plugin, calls } = createFakePlugin({ failStartTimes: 1 });
    const sync = createForegroundServiceSync(plugin);

    await expect(sync.sync(1)).resolves.toBeUndefined();
    expect(sync.getSnapshot()).toEqual({
      running: false,
      activeRunCount: 0,
      lastError: '系统不允许启动前台服务',
    });

    await sync.sync(1);
    expect(calls.filter((call) => call.name === 'start')).toHaveLength(1);

    await sync.sync(2);
    expect(calls.filter((call) => call.name === 'start')).toHaveLength(2);
    expect(sync.getSnapshot()).toEqual({ running: true, activeRunCount: 2, lastError: null });
  });

  it('渠道创建失败时也降级为不启动，恢复后重新创建渠道并启动', async () => {
    const { plugin, calls } = createFakePlugin({ failChannelTimes: 1 });
    const sync = createForegroundServiceSync(plugin);

    await sync.sync(1);
    expect(calls.map((call) => call.name)).toEqual(['createChannel']);
    expect(sync.getSnapshot().lastError).toBe('渠道被拒绝');

    await sync.sync(2);
    expect(calls.map((call) => call.name)).toEqual(['createChannel', 'createChannel', 'start']);
    expect(sync.getSnapshot()).toEqual({ running: true, activeRunCount: 2, lastError: null });
  });

  it('更新或停止失败都不抛出，保留真实快照', async () => {
    const { plugin } = createFakePlugin({ failUpdateTimes: 1, failStopTimes: 1 });
    const sync = createForegroundServiceSync(plugin);

    await sync.sync(1);
    await expect(sync.sync(2)).resolves.toBeUndefined();
    expect(sync.getSnapshot()).toEqual({ running: true, activeRunCount: 1, lastError: '无法更新常驻通知' });

    await expect(sync.sync(0)).resolves.toBeUndefined();
    expect(sync.getSnapshot()).toEqual({ running: true, activeRunCount: 1, lastError: '无法停止前台服务' });
  });
});
