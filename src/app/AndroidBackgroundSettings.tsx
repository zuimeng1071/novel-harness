import type {
  BatteryOptimizationState,
  NotificationPermissionState,
} from '../platform/android-background-permissions.js';
import { InfoTip } from './InfoTip.js';

export interface AndroidBackgroundStatusView {
  notification: NotificationPermissionState;
  batteryOptimization: BatteryOptimizationState;
  /** 前台服务最近一次启动 / 停止失败的原因；null 表示正常。 */
  foregroundError: string | null;
}

interface AndroidBackgroundSettingsProps {
  status: AndroidBackgroundStatusView;
  onRefresh: () => void;
  onRequestNotifications: () => void;
  onRequestBatteryExemption: () => void;
  onOpenBatterySettings: () => void;
}

type StatusTone = 'ok' | 'warn' | 'unknown';

const NOTIFICATION_STATUS: Record<NotificationPermissionState, { label: string; tone: StatusTone }> = {
  granted: { label: '已授予', tone: 'ok' },
  denied: { label: '未授予', tone: 'warn' },
  prompt: { label: '尚未申请', tone: 'warn' },
  'prompt-with-rationale': { label: '未授予，可再次申请', tone: 'warn' },
  unknown: { label: '未知', tone: 'unknown' },
};

const BATTERY_STATUS: Record<BatteryOptimizationState, { label: string; tone: StatusTone }> = {
  exempt: { label: '已忽略（不受系统限制）', tone: 'ok' },
  optimized: { label: '仍受系统优化', tone: 'warn' },
  unknown: { label: '未知', tone: 'unknown' },
};

/**
 * 设置 →「参数」Tab 里的 Android 专属「后台运行」区块。
 * 状态由调用方每次从系统实时读取后传入；桌面与浏览器不渲染这个组件。
 */
export function AndroidBackgroundSettings({
  status,
  onRefresh,
  onRequestNotifications,
  onRequestBatteryExemption,
  onOpenBatterySettings,
}: AndroidBackgroundSettingsProps) {
  const notification = NOTIFICATION_STATUS[status.notification];
  const battery = BATTERY_STATUS[status.batteryOptimization];
  return (
    <section className="param-section background-section" aria-label="后台运行">
      <div className="param-section__head">
        <h3>
          后台运行
          <InfoTip label="后台运行说明">
            Android 上切到后台或锁屏时，应用靠前台服务和常驻通知保持生成不中断；整段运行停下且你没在看那个会话时，会发一条完成或失败通知。拒绝权限也能照常使用，只是系统可能更早挂起后台运行。
          </InfoTip>
        </h3>
        <p>仅在 Android 上生效：切到后台或锁屏后继续生成，整段运行停下时提醒你。</p>
      </div>
      <div className="param-card background-card">
        <div className="background-row">
          <div className="background-row__copy">
            <strong>通知权限</strong>
            <span className="background-row__hint">
              用于常驻运行通知与完成 / 失败提醒。Android 13 及以上需要授权；旧版本默认允许。
            </span>
          </div>
          <div className="background-row__actions">
            <span className={`background-status background-status--${notification.tone}`}>{notification.label}</span>
            <button
              type="button"
              className="button button--ghost button--small"
              onClick={onRequestNotifications}
              disabled={status.notification === 'granted'}
            >
              申请通知权限
            </button>
          </div>
        </div>

        <div className="background-row">
          <div className="background-row__copy">
            <strong>电池优化</strong>
            <span className="background-row__hint">
              若系统仍优化本应用，锁屏后可能被限制网络或挂起；忽略电池优化后后台续跑更稳。
            </span>
          </div>
          <div className="background-row__actions">
            <span className={`background-status background-status--${battery.tone}`}>{battery.label}</span>
            <button
              type="button"
              className="button button--ghost button--small"
              onClick={onRequestBatteryExemption}
              disabled={status.batteryOptimization === 'exempt'}
            >
              忽略电池优化
            </button>
            <button type="button" className="button button--ghost button--small" onClick={onOpenBatterySettings}>
              打开电池优化设置
            </button>
          </div>
        </div>

        {status.foregroundError !== null && (
          <p className="background-warning" role="status">
            后台保活服务未能启动：{status.foregroundError}。运行仍会继续，但切到后台后系统可能提前挂起。
          </p>
        )}

        <div className="background-row background-row--footer">
          <p className="background-rom-guide">
            国产系统（小米、华为、荣耀、OPPO、vivo 等）还需要手动检查：系统设置 → 应用管理 → Novel Harness →
            自启动 / 后台运行 → 允许；电池 → 省电策略 / 后台耗电管理 → 无限制。App 不会代你修改这些系统设置，也无法保证在强杀策略下一定存活。
          </p>
          <button type="button" className="button button--ghost button--small" onClick={onRefresh}>
            刷新状态
          </button>
        </div>
      </div>
    </section>
  );
}
