import type { RunSettlement, SessionRunCoordinator } from './session-run-coordinator.js';

export interface ForegroundRunCountTarget {
  sync(activeRunCount: number): Promise<void>;
}

export interface CompletionNoticeTarget {
  notify(input: {
    sessionId: string;
    kind: RunSettlement['kind'];
    error: string | null;
    reasonText: string | null;
    sessionTitle: string | null;
  }): Promise<boolean>;
  cancel(sessionId: string): Promise<boolean>;
}

export interface FirstRunIntroTarget {
  /** 首次真正开始生成时调用；内部只说明 / 申请一次，不抛出。 */
  runFirstRunIntro(): Promise<boolean>;
}

export interface BackgroundRuntimeDeps {
  coordinator: SessionRunCoordinator;
  foreground: ForegroundRunCountTarget;
  notifier: CompletionNoticeTarget;
  /** 仅 Android 注入；桌面 / 浏览器为 null，不弹说明。 */
  permissions: FirstRunIntroTarget | null;
  /** 读取会话标题（取不到时返回 null，通知标题会兜底）。 */
  readSessionTitle: (sessionId: string) => Promise<string | null>;
  /** 切到通知对应的会话（hook 负责等 ready 后执行）。 */
  openSession: (sessionId: string) => void;
  /** 仅 Android 为 true。 */
  isAndroid: boolean;
  /** 仅 Android 注入：有活动运行时通知原生把 WebView 当作可见（防长时间后台挂起渲染进程）。 */
  setWebViewRunActive?: (active: boolean) => void;
}

/**
 * 后台运行胶水层：把协调器（纯逻辑）接到前台服务、完成通知与首次权限说明。
 *
 * - 前台服务生命周期只跟协调器的活动运行数走：0→1 启动、变化时更新会话数、归零停止。
 * - 完成通知只在“整段运行结算且那一刻会话不可见”时发；用户主动停止的 aborted 不会到这里，
 *   即便到了也不发。可见性判定复用协调器结算时的同一份观察状态。
 * - 首次说明只尝试一次（协调器第一次出现活动运行）；拒绝不影响运行。
 */
export class BackgroundRunRuntime {
  private unsubscribe: (() => void) | null = null;
  private lastRunCount = -1;
  private introStarted = false;
  private disposed = false;

  constructor(private readonly deps: BackgroundRuntimeDeps) {}

  /** 开始跟随协调器的活动运行数。 */
  start(): void {
    if (this.unsubscribe !== null) return;
    this.disposed = false;
    this.lastRunCount = -1;
    this.unsubscribe = this.deps.coordinator.subscribe(() => {
      this.handleCoordinatorChange();
    });
    this.handleCoordinatorChange();
  }

  stop(): void {
    this.disposed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    // 页面卸载时协调器会中止所有运行；主动把常驻通知收掉，避免留下孤儿通知。
    if (this.lastRunCount > 0) {
    this.lastRunCount = 0;
    this.deps.setWebViewRunActive?.(false);
      void this.deps.foreground.sync(0).catch(() => {
        // 前台服务停止失败不影响页面卸载。
      });
    }
  }

  private handleCoordinatorChange(): void {
    if (this.disposed) return;
    const count = this.deps.coordinator.getRunningSessionIds().length;
    if (count === this.lastRunCount) return;
    this.lastRunCount = count;
    this.deps.setWebViewRunActive?.(count > 0);
    void this.deps.foreground.sync(count).catch(() => {
      // 适配器本身已经降级；这里只防止未处理的 Promise 拒绝。
    });
    if (count > 0) this.maybeRunFirstRunIntro();
  }

  private maybeRunFirstRunIntro(): void {
    if (!this.deps.isAndroid || this.introStarted || this.deps.permissions === null) return;
    this.introStarted = true;
    void this.deps.permissions.runFirstRunIntro().catch(() => {
      // 首次说明 / 权限申请失败不阻断正在进行的运行。
    });
  }

  /** 由协调器 onSettled 调用：每个会话的整段连续运行只结算一次。 */
  handleSettled(settlement: RunSettlement): void {
    if (this.disposed) return;
    if (settlement.kind === 'aborted') return;
    if (this.deps.coordinator.isSessionObserved(settlement.sessionId)) return;
    void this.notifySettled(settlement);
  }

  private async notifySettled(settlement: RunSettlement): Promise<void> {
    let sessionTitle: string | null = null;
    try {
      sessionTitle = await this.deps.readSessionTitle(settlement.sessionId);
    } catch {
      sessionTitle = null;
    }
    try {
      await this.deps.notifier.notify({
        sessionId: settlement.sessionId,
        kind: settlement.kind,
        error: settlement.error,
        reasonText: settlement.reasonText,
        sessionTitle,
      });
    } catch {
      // 通知失败不影响会话结算与侧栏未读。
    }
  }

  /** 点按完成通知：清未读、撤通知并直达对应会话（冷启动由 hook 等 ready 后再切）。 */
  async handleNotificationTap(sessionId: string): Promise<void> {
    this.deps.coordinator.clearUnread(sessionId);
    try {
      await this.deps.notifier.cancel(sessionId);
    } catch {
      // 通知已自动消失时取消失败可忽略。
    }
    this.deps.openSession(sessionId);
  }

  /** 打开（切到）某个会话时撤掉它的完成通知；未读由协调器的可见状态清除。 */
  handleSessionOpened(sessionId: string): void {
    void this.deps.notifier.cancel(sessionId).catch(() => {
      // 没有对应通知时取消失败可忽略。
    });
  }
}
