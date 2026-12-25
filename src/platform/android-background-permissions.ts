/** 本机 localStorage 标记：只记录“首次后台运行说明已经弹过”，不写业务数据库。 */
export const BACKGROUND_INTRO_STORAGE_KEY = 'novel-harness:android-background-intro-v1';

export type NotificationPermissionState = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale' | 'unknown';
export type BatteryOptimizationState = 'exempt' | 'optimized' | 'unknown';

export interface BackgroundPermissionSnapshot {
  notification: NotificationPermissionState;
  batteryOptimization: BatteryOptimizationState;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface LocalNotificationsPermissionPlugin {
  checkPermissions(): Promise<{ display: string }>;
  requestPermissions(): Promise<{ display: string }>;
}

export interface BatteryOptimizationPluginLike {
  isBatteryOptimizationEnabled(): Promise<{ enabled: boolean }>;
  requestIgnoreBatteryOptimization(): Promise<void>;
  openBatteryOptimizationSettings(): Promise<void>;
}

export interface BackgroundPermissionDeps {
  localNotifications: LocalNotificationsPermissionPlugin;
  batteryOptimization: BatteryOptimizationPluginLike;
  /** 应用内首次说明；返回 true 表示作者选择继续去申请权限。 */
  explain: () => Promise<boolean>;
  /** 缺省用 localStorage；传 null 表示只在本次进程内记住已弹过。 */
  storage?: KeyValueStorage | null;
}

export interface BackgroundPermissionController {
  /** 实时从系统读取权限状态（不缓存成“已授权”）。 */
  getSnapshot(): Promise<BackgroundPermissionSnapshot>;
  requestNotificationPermission(): Promise<NotificationPermissionState>;
  requestBatteryExemption(): Promise<BatteryOptimizationState>;
  openBatterySettings(): Promise<void>;
  /** 首次真正开始生成时调用：只说明一次，再按顺序申请通知权限、引导忽略电池优化。 */
  runFirstRunIntro(): Promise<boolean>;
}

const KNOWN_NOTIFICATION_STATES: readonly NotificationPermissionState[] = [
  'granted',
  'denied',
  'prompt',
  'prompt-with-rationale',
];

function toNotificationState(value: unknown): NotificationPermissionState {
  return KNOWN_NOTIFICATION_STATES.includes(value as NotificationPermissionState)
    ? (value as NotificationPermissionState)
    : 'unknown';
}

export function defaultBackgroundIntroStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function hasSeenBackgroundIntro(storage: KeyValueStorage | null = defaultBackgroundIntroStorage()): boolean {
  if (storage === null) return false;
  try {
    return storage.getItem(BACKGROUND_INTRO_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** 权限状态不落库；这里只写一个“已说明过”的本机标记。 */
export function markBackgroundIntroSeen(storage: KeyValueStorage | null = defaultBackgroundIntroStorage()): void {
  if (storage === null) return;
  try {
    storage.setItem(BACKGROUND_INTRO_STORAGE_KEY, '1');
  } catch {
    // 本机存储不可用时只在本进程内避免重复弹；不阻断后续运行。
  }
}

/**
 * 后台运行权限控制器：通知权限与电池优化状态每次都从系统实时读取。
 * 申请被拒绝、插件不可用（例如旧系统）都只是返回真实状态，不阻断运行。
 */
export function createBackgroundPermissionController(
  deps: BackgroundPermissionDeps,
): BackgroundPermissionController {
  const { localNotifications, batteryOptimization, explain } = deps;
  const storage = deps.storage === undefined ? defaultBackgroundIntroStorage() : deps.storage;
  let introSeenInMemory = hasSeenBackgroundIntro(storage);
  let introPromise: Promise<boolean> | null = null;

  async function checkNotification(): Promise<NotificationPermissionState> {
    try {
      return toNotificationState((await localNotifications.checkPermissions()).display);
    } catch {
      return 'unknown';
    }
  }

  async function checkBattery(): Promise<BatteryOptimizationState> {
    try {
      return (await batteryOptimization.isBatteryOptimizationEnabled()).enabled ? 'optimized' : 'exempt';
    } catch {
      return 'unknown';
    }
  }

  async function requestNotificationPermission(): Promise<NotificationPermissionState> {
    try {
      return toNotificationState((await localNotifications.requestPermissions()).display);
    } catch {
      return checkNotification();
    }
  }

  async function requestBatteryExemption(): Promise<BatteryOptimizationState> {
    const before = await checkBattery();
    if (before === 'exempt') return before;
    try {
      await batteryOptimization.requestIgnoreBatteryOptimization();
    } catch {
      try {
        await batteryOptimization.openBatteryOptimizationSettings();
      } catch {
        // 两种系统入口都打不开时保持真实状态，设置页里可再次尝试。
        return checkBattery();
      }
    }
    return checkBattery();
  }

  async function openBatterySettings(): Promise<void> {
    try {
      await batteryOptimization.openBatteryOptimizationSettings();
    } catch {
      // 系统页打不开时静默保留当前状态，下一次刷新仍读取真实值。
    }
  }

  async function runIntro(): Promise<boolean> {
    introSeenInMemory = true;
    markBackgroundIntroSeen(storage);
    let accepted = false;
    try {
      accepted = await explain();
    } catch {
      accepted = false;
    }
    if (!accepted) return true;
    await requestNotificationPermission();
    if ((await checkBattery()) === 'optimized') await requestBatteryExemption();
    return true;
  }

  return {
    async getSnapshot(): Promise<BackgroundPermissionSnapshot> {
      const [notification, batteryOptimizationState] = await Promise.all([checkNotification(), checkBattery()]);
      return { notification, batteryOptimization: batteryOptimizationState };
    },
    requestNotificationPermission,
    requestBatteryExemption,
    openBatterySettings,
    runFirstRunIntro(): Promise<boolean> {
      if (introSeenInMemory) return Promise.resolve(false);
      if (introPromise === null) {
        introPromise = runIntro().finally(() => {
          introPromise = null;
        });
      }
      return introPromise;
    },
  };
}
