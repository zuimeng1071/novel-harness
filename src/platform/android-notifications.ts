/** 一次性“整段运行停下”通知的渠道：独立于常驻前台服务通知，默认重要性。 */
export const COMPLETION_CHANNEL_ID = 'novel-harness-run-complete';
export const COMPLETION_CHANNEL_NAME = '运行完成通知';
export const COMPLETION_CHANNEL_DESCRIPTION = '整段运行结束、失败或自动续行停下时的提醒';
export const COMPLETION_NOTIFICATION_ICON = 'ic_stat_novel_harness';
export const COMPLETION_FALLBACK_TITLE = 'Novel Harness';
/** 完成通知 id 的取值区间，避开前台服务常驻通知的 7001。 */
export const COMPLETION_NOTIFICATION_ID_MIN = 100_000;
export const COMPLETION_NOTIFICATION_ID_RANGE = 1_900_000_000;
export const NOTIFICATION_EXTRA_SESSION_ID = 'sessionId';

export type CompletionNoticeKind = 'done' | 'failed' | 'limit' | 'blocked' | 'aborted';

export interface CompletionNoticeInput {
  sessionId: string;
  kind: CompletionNoticeKind;
  error: string | null;
  reasonText: string | null;
  sessionTitle: string | null;
}

export interface CompletionNoticeContent {
  sessionId: string;
  id: number;
  title: string;
  body: string;
}

/**
 * 按会话生成稳定的通知 id（FNV-1a 32 位散列映射到合法正整数区间）：
 * 同一会话的新完成通知替换旧的；重启后同一会话仍得到同一个 id，才能按会话撤掉旧通知。
 */
export function completionNotificationId(sessionId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < sessionId.length; index += 1) {
    hash ^= sessionId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return COMPLETION_NOTIFICATION_ID_MIN + ((hash >>> 0) % COMPLETION_NOTIFICATION_ID_RANGE);
}

/** 通知正文：完成、失败（带原因）、自动续行达上限 / 阻塞（带停下原因）；主动停止不通知。 */
export function completionNotificationBody(
  kind: CompletionNoticeKind,
  error: string | null,
  reasonText: string | null,
): string | null {
  switch (kind) {
    case 'done':
      return '本轮已完成';
    case 'failed': {
      const reason = (error ?? '').trim();
      return `运行失败：${reason === '' ? '未知原因' : reason}`;
    }
    case 'limit': {
      const reason = (reasonText ?? '').trim();
      return `自动续行已停止：${reason === '' ? '已达到最大自动续行轮数' : reason}`;
    }
    case 'blocked': {
      const reason = (reasonText ?? '').trim();
      return `自动续行已停止：${reason === '' ? '目标已被阻塞' : reason}`;
    }
    case 'aborted':
      return null;
  }
}

export function buildCompletionNotification(input: CompletionNoticeInput): CompletionNoticeContent | null {
  const body = completionNotificationBody(input.kind, input.error, input.reasonText);
  if (body === null) return null;
  const title = (input.sessionTitle ?? '').trim() || COMPLETION_FALLBACK_TITLE;
  return { sessionId: input.sessionId, id: completionNotificationId(input.sessionId), title, body };
}

export interface CompletionNotificationRequest {
  id: number;
  title: string;
  body: string;
  channelId: string;
  smallIcon: string;
  extra: { sessionId: string };
}

export interface CompletionNotificationAction {
  actionId?: string;
  notification?: { extra?: unknown };
}

/** 与 @capacitor/local-notifications 7.x 的结构契约（测试可注入假实现）。 */
export interface CompletionNotificationPluginLike {
  checkPermissions(): Promise<{ display: string }>;
  createChannel(channel: {
    id: string;
    name: string;
    description?: string;
    importance?: number;
  }): Promise<void>;
  schedule(options: { notifications: CompletionNotificationRequest[] }): Promise<unknown>;
  cancel(options: { notifications: Array<{ id: number }> }): Promise<void>;
  addListener(
    eventName: 'localNotificationActionPerformed',
    listenerFunc: (event: CompletionNotificationAction) => void,
  ): Promise<{ remove(): Promise<void> }>;
}

/** 从通知 extra 里取出 sessionId；不是完成通知或结构不对时返回 null。 */
export function sessionIdFromNotificationExtra(extra: unknown): string | null {
  if (extra === null || typeof extra !== 'object') return null;
  const value = (extra as Record<string, unknown>)[NOTIFICATION_EXTRA_SESSION_ID];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * 完成通知适配器：只在权限已授予时发通知；任何失败（权限、渠道、调度）都只降级为不发，
 * 不向调用方抛错，更不影响会话运行与未读状态。
 */
export class AndroidCompletionNotifier {
  private channelReady: Promise<void> | null = null;

  constructor(
    private readonly plugin: CompletionNotificationPluginLike,
    private readonly channelImportance: number = 3,
  ) {}

  private ensureChannel(): Promise<void> {
    if (this.channelReady === null) {
      this.channelReady = this.plugin
        .createChannel({
          id: COMPLETION_CHANNEL_ID,
          name: COMPLETION_CHANNEL_NAME,
          description: COMPLETION_CHANNEL_DESCRIPTION,
          importance: this.channelImportance,
        })
        .catch((error: unknown) => {
          this.channelReady = null;
          throw error;
        });
    }
    return this.channelReady;
  }

  /** 发送一条完成通知；返回是否真的发出（未授予权限或失败时为 false）。 */
  async notify(input: CompletionNoticeInput): Promise<boolean> {
    const content = buildCompletionNotification(input);
    if (content === null) return false;
    try {
      const permission = await this.plugin.checkPermissions();
      if (permission.display !== 'granted') return false;
    } catch {
      // 读取权限失败按“未授予”处理：不发通知，但运行不受影响。
      return false;
    }
    try {
      await this.ensureChannel();
      await this.plugin.schedule({
        notifications: [
          {
            id: content.id,
            title: content.title,
            body: content.body,
            channelId: COMPLETION_CHANNEL_ID,
            smallIcon: COMPLETION_NOTIFICATION_ICON,
            extra: { [NOTIFICATION_EXTRA_SESSION_ID]: content.sessionId },
          },
        ],
      });
      return true;
    } catch {
      // 调度失败只影响这条提醒；会话结果与未读仍由协调器维护。
      return false;
    }
  }

  /** 撤掉某会话的完成通知（未读清掉或打开该会话时调用）。 */
  async cancel(sessionId: string): Promise<boolean> {
    try {
      await this.plugin.cancel({ notifications: [{ id: completionNotificationId(sessionId) }] });
      return true;
    } catch {
      // 通知本就不存在或插件不可用：静默跳过，不影响打开会话。
      return false;
    }
  }

}

/**
 * 订阅“点按完成通知”事件（App 还活着时由插件回调）。
 * 返回取消订阅函数；订阅失败时返回空函数，不影响应用启动。
 */
export async function subscribeCompletionNotificationTaps(
  plugin: CompletionNotificationPluginLike,
  onTap: (sessionId: string) => void,
): Promise<() => void> {
  try {
    const handle = await plugin.addListener('localNotificationActionPerformed', (event) => {
      const sessionId = sessionIdFromNotificationExtra(event?.notification?.extra);
      if (sessionId !== null) onTap(sessionId);
    });
    return () => {
      void handle.remove().catch(() => {
        // 页面卸载时监听已随 WebView 销毁，取消失败没有补救动作。
      });
    };
  } catch {
    return () => {};
  }
}
