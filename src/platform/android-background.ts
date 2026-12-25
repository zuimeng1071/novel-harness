import { Capacitor } from '@capacitor/core';

/** 前台服务常驻通知的渠道：低重要性、静音，只表达“后台还有会话在跑”。 */
export const BACKGROUND_CHANNEL_ID = 'novel-harness-background';
export const BACKGROUND_CHANNEL_NAME = '后台运行';
export const BACKGROUND_CHANNEL_DESCRIPTION = '后台生成时的常驻通知（静音、不打扰）';
export const BACKGROUND_NOTIFICATION_ID = 7001;
export const BACKGROUND_NOTIFICATION_TITLE = 'Novel Harness 正在后台运行';
export const BACKGROUND_NOTIFICATION_ICON = 'ic_stat_novel_harness';

/** 常驻通知正文只写会话数，不写步骤、章节名或进度。 */
export function backgroundNotificationBody(activeRunCount: number): string {
  const count = Number.isFinite(activeRunCount) && activeRunCount > 0 ? Math.floor(activeRunCount) : 0;
  return `${count} 个会话运行中`;
}

/** 只在 Android 原生壳里启用后台服务、系统通知与权限引导；桌面与浏览器不碰这些插件。 */
export function isAndroidBackgroundPlatform(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export interface ForegroundNotificationOptions {
  id: number;
  title: string;
  body: string;
  smallIcon: string;
  silent?: boolean;
  notificationChannelId?: string;
}

/** 与 @capawesome-team/capacitor-android-foreground-service 7.x 的结构契约（测试可注入假实现）。 */
export interface ForegroundServicePluginLike {
  createNotificationChannel(options: {
    id: string;
    name: string;
    description?: string;
    importance?: number;
  }): Promise<void>;
  startForegroundService(options: ForegroundNotificationOptions): Promise<void>;
  updateForegroundService(options: ForegroundNotificationOptions): Promise<void>;
  stopForegroundService(): Promise<void>;
}

export interface ForegroundServiceSnapshot {
  running: boolean;
  activeRunCount: number;
  lastError: string | null;
}

export interface ForegroundServiceSync {
  /** 按协调器的活动运行数启动 / 更新 / 停止前台服务；永不抛出，失败记录在快照里。 */
  sync(activeRunCount: number): Promise<void>;
  getSnapshot(): ForegroundServiceSnapshot;
}

export interface ForegroundServiceSyncOptions {
  /** 渠道重要性；生产传 Importance.Low（2）。 */
  channelImportance?: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 前台服务生命周期适配器：活动运行数 0→1 启动、数量变化只更新正文“N 个会话运行中”、
 * 归零停止。插件调用串行执行，避免快速切换会话时乱序；任何一步失败都只记录并降级，
 * 不向调用方抛出，因此不会中断 WebView 里的生成循环。
 *
 * 不传 serviceType：由 AndroidManifest 里 service 的 `foregroundServiceType="specialUse"`
 * 决定（插件 7.x 的 ServiceType 枚举没有 specialUse，传 0 时走两参 startForeground）。
 */
export function createForegroundServiceSync(
  plugin: ForegroundServicePluginLike,
  options: ForegroundServiceSyncOptions = {},
): ForegroundServiceSync {
  const channelImportance = options.channelImportance ?? 2;
  let chain: Promise<void> = Promise.resolve();
  let desiredRunCount = 0;
  let running = false;
  let lastError: string | null = null;
  let failedRunCount: number | null = null;
  let channelReady: Promise<void> | null = null;

  const ensureChannel = (): Promise<void> => {
    if (channelReady === null) {
      channelReady = plugin
        .createNotificationChannel({
          id: BACKGROUND_CHANNEL_ID,
          name: BACKGROUND_CHANNEL_NAME,
          description: BACKGROUND_CHANNEL_DESCRIPTION,
          importance: channelImportance,
        })
        .catch((error: unknown) => {
          channelReady = null;
          throw error;
        });
    }
    return channelReady;
  };

  const notificationOptions = (count: number): ForegroundNotificationOptions => ({
    id: BACKGROUND_NOTIFICATION_ID,
    title: BACKGROUND_NOTIFICATION_TITLE,
    body: backgroundNotificationBody(count),
    smallIcon: BACKGROUND_NOTIFICATION_ICON,
    silent: true,
    notificationChannelId: BACKGROUND_CHANNEL_ID,
  });

  const apply = async (count: number): Promise<void> => {
    try {
      if (count > 0) {
        await ensureChannel();
        if (running) {
          await plugin.updateForegroundService(notificationOptions(count));
        } else {
          await plugin.startForegroundService(notificationOptions(count));
          running = true;
        }
      } else if (running) {
        await plugin.stopForegroundService();
        running = false;
      }
      desiredRunCount = count;
      failedRunCount = null;
      lastError = null;
    } catch (error) {
      lastError = errorMessage(error);
      failedRunCount = count;
    }
  };

  return {
    sync(activeRunCount: number): Promise<void> {
      const next = Number.isFinite(activeRunCount) && activeRunCount > 0 ? Math.floor(activeRunCount) : 0;
      chain = chain.then(async () => {
        if (next === desiredRunCount) return;
        // 同一种数量刚失败过就不在每个流式 tick 上重试；数量变化后再试。
        if (next === failedRunCount) return;
        await apply(next);
      });
      return chain;
    },
    getSnapshot(): ForegroundServiceSnapshot {
      return { running, activeRunCount: desiredRunCount, lastError };
    },
  };
}
