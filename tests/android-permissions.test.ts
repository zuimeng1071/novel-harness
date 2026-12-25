import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_INTRO_STORAGE_KEY,
  createBackgroundPermissionController,
  hasSeenBackgroundIntro,
  markBackgroundIntroSeen,
  type BatteryOptimizationPluginLike,
  type KeyValueStorage,
  type LocalNotificationsPermissionPlugin,
} from '../src/platform/android-background-permissions.js';

function createMemoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

interface PermissionFakeOptions {
  notification?: string;
  requestNotificationResult?: string;
  batteryOptimizationEnabled?: boolean;
  failRequestBattery?: boolean;
  failOpenBattery?: boolean;
  failCheckNotification?: boolean;
  failCheckBattery?: boolean;
  batteryBecomesExemptAfterRequest?: boolean;
}

function createFakes(options: PermissionFakeOptions = {}) {
  const state = {
    notification: options.notification ?? 'prompt',
    requestNotificationResult: options.requestNotificationResult ?? 'granted',
    batteryOptimizationEnabled: options.batteryOptimizationEnabled ?? true,
  };
  const calls: string[] = [];
  const localNotifications: LocalNotificationsPermissionPlugin = {
    async checkPermissions() {
      calls.push('checkNotification');
      if (options.failCheckNotification === true) throw new Error('无法读取通知权限');
      return { display: state.notification };
    },
    async requestPermissions() {
      calls.push('requestNotification');
      state.notification = state.requestNotificationResult;
      return { display: state.notification };
    },
  };
  const batteryOptimization: BatteryOptimizationPluginLike = {
    async isBatteryOptimizationEnabled() {
      calls.push('checkBattery');
      if (options.failCheckBattery === true) throw new Error('无法读取电池优化状态');
      return { enabled: state.batteryOptimizationEnabled };
    },
    async requestIgnoreBatteryOptimization() {
      calls.push('requestIgnoreBattery');
      if (options.failRequestBattery === true) throw new Error('无系统弹窗');
      if (options.batteryBecomesExemptAfterRequest === true) state.batteryOptimizationEnabled = false;
    },
    async openBatteryOptimizationSettings() {
      calls.push('openBatterySettings');
      if (options.failOpenBattery === true) throw new Error('无法打开系统页');
    },
  };
  return { localNotifications, batteryOptimization, calls, state };
}

describe('首次后台运行说明与权限申请', () => {
  it('第一次真正开始生成：先应用内说明，再申请通知权限，再引导忽略电池优化；只弹一次', async () => {
    const fakes = createFakes();
    const storage = createMemoryStorage();
    let explained = 0;
    const controller = createBackgroundPermissionController({
      localNotifications: fakes.localNotifications,
      batteryOptimization: fakes.batteryOptimization,
      explain: async () => {
        explained += 1;
        fakes.calls.push('explain');
        return true;
      },
      storage,
    });

    await expect(controller.runFirstRunIntro()).resolves.toBe(true);
    expect(explained).toBe(1);
    expect(storage.data.get(BACKGROUND_INTRO_STORAGE_KEY)).toBe('1');
    expect(fakes.calls.indexOf('explain')).toBeLessThan(fakes.calls.indexOf('requestNotification'));
    expect(fakes.calls.indexOf('requestNotification')).toBeLessThan(fakes.calls.indexOf('requestIgnoreBattery'));
    expect(fakes.calls).toContain('requestIgnoreBattery');

    const callsAfterFirst = [...fakes.calls];
    await expect(controller.runFirstRunIntro()).resolves.toBe(false);
    expect(explained).toBe(1);
    expect(fakes.calls).toEqual(callsAfterFirst);
  });

  it('应用内说明被拒绝（暂不设置）：标记已说明，不再申请任何权限，但仍可继续运行', async () => {
    const fakes = createFakes();
    const storage = createMemoryStorage();
    const controller = createBackgroundPermissionController({
      localNotifications: fakes.localNotifications,
      batteryOptimization: fakes.batteryOptimization,
      explain: async () => false,
      storage,
    });

    await expect(controller.runFirstRunIntro()).resolves.toBe(true);
    expect(storage.data.get(BACKGROUND_INTRO_STORAGE_KEY)).toBe('1');
    expect(fakes.calls).not.toContain('requestNotification');
    expect(fakes.calls).not.toContain('requestIgnoreBattery');
    await expect(controller.runFirstRunIntro()).resolves.toBe(false);
  });

  it('系统权限被拒绝：不抛错、不重复弹，实时状态显示真实结果', async () => {
    const fakes = createFakes({ requestNotificationResult: 'denied' });
    const storage = createMemoryStorage();
    const controller = createBackgroundPermissionController({
      localNotifications: fakes.localNotifications,
      batteryOptimization: fakes.batteryOptimization,
      explain: async () => true,
      storage,
    });

    await expect(controller.runFirstRunIntro()).resolves.toBe(true);
    await expect(controller.getSnapshot()).resolves.toEqual({
      notification: 'denied',
      batteryOptimization: 'optimized',
    });
    await expect(controller.runFirstRunIntro()).resolves.toBe(false);
  });

  it('本机已标记说明过：不再弹说明；并发触发也只会说明一次', async () => {
    const fakes = createFakes();
    const storage = createMemoryStorage();
    markBackgroundIntroSeen(storage);
    expect(hasSeenBackgroundIntro(storage)).toBe(true);
    let explained = 0;
    const controller = createBackgroundPermissionController({
      localNotifications: fakes.localNotifications,
      batteryOptimization: fakes.batteryOptimization,
      explain: async () => {
        explained += 1;
        return true;
      },
      storage,
    });
    await expect(controller.runFirstRunIntro()).resolves.toBe(false);
    expect(explained).toBe(0);

    const freshFakes = createFakes();
    let freshExplained = 0;
    const fresh = createBackgroundPermissionController({
      localNotifications: freshFakes.localNotifications,
      batteryOptimization: freshFakes.batteryOptimization,
      explain: async () => {
        freshExplained += 1;
        return true;
      },
      storage: createMemoryStorage(),
    });
    await Promise.all([fresh.runFirstRunIntro(), fresh.runFirstRunIntro(), fresh.runFirstRunIntro()]);
    expect(freshExplained).toBe(1);
  });

  it('本机存储不可用时只在本次进程内记住已说明；说明回调抛错也不阻断运行', async () => {
    const fakes = createFakes();
    let explained = 0;
    const controller = createBackgroundPermissionController({
      localNotifications: fakes.localNotifications,
      batteryOptimization: fakes.batteryOptimization,
      explain: async () => {
        explained += 1;
        throw new Error('弹窗不可用');
      },
      storage: null,
    });

    await expect(controller.runFirstRunIntro()).resolves.toBe(true);
    await expect(controller.runFirstRunIntro()).resolves.toBe(false);
    expect(explained).toBe(1);
    expect(fakes.calls).not.toContain('requestNotification');
    expect(fakes.calls).not.toContain('requestIgnoreBattery');
  });

  it('存储读写抛错时视为未标记，不向上抛出', () => {
    const broken: KeyValueStorage = {
      getItem: () => {
        throw new Error('storage 被禁用');
      },
      setItem: () => {
        throw new Error('storage 被禁用');
      },
    };
    expect(hasSeenBackgroundIntro(broken)).toBe(false);
    expect(() => markBackgroundIntroSeen(broken)).not.toThrow();
  });
});

describe('权限状态实时读取与电池优化引导', () => {
  it('每次都从系统重新读取，不缓存成“已授权”', async () => {
    const fakes = createFakes({ notification: 'prompt' });
    const controller = createBackgroundPermissionController({
      localNotifications: fakes.localNotifications,
      batteryOptimization: fakes.batteryOptimization,
      explain: async () => false,
      storage: createMemoryStorage(),
    });
    await expect(controller.getSnapshot()).resolves.toEqual({
      notification: 'prompt',
      batteryOptimization: 'optimized',
    });
    fakes.state.notification = 'granted';
    fakes.state.batteryOptimizationEnabled = false;
    await expect(controller.getSnapshot()).resolves.toEqual({
      notification: 'granted',
      batteryOptimization: 'exempt',
    });
  });

  it('读取失败或未知状态归为 unknown，不抛错', async () => {
    const fakes = createFakes({ failCheckNotification: true, failCheckBattery: true, notification: 'weird' });
    const controller = createBackgroundPermissionController({
      localNotifications: fakes.localNotifications,
      batteryOptimization: fakes.batteryOptimization,
      explain: async () => false,
      storage: createMemoryStorage(),
    });
    await expect(controller.getSnapshot()).resolves.toEqual({
      notification: 'unknown',
      batteryOptimization: 'unknown',
    });
    await expect(controller.requestNotificationPermission()).resolves.toBe('granted');
  });

  it('忽略电池优化：已豁免时不重复请求；请求成功后返回 exempt', async () => {
    const exempt = createFakes({ batteryOptimizationEnabled: false });
    const exemptController = createBackgroundPermissionController({
      localNotifications: exempt.localNotifications,
      batteryOptimization: exempt.batteryOptimization,
      explain: async () => false,
      storage: createMemoryStorage(),
    });
    await expect(exemptController.requestBatteryExemption()).resolves.toBe('exempt');
    expect(exempt.calls).not.toContain('requestIgnoreBattery');

    const fakes = createFakes({ batteryBecomesExemptAfterRequest: true });
    const controller = createBackgroundPermissionController({
      localNotifications: fakes.localNotifications,
      batteryOptimization: fakes.batteryOptimization,
      explain: async () => false,
      storage: createMemoryStorage(),
    });
    await expect(controller.requestBatteryExemption()).resolves.toBe('exempt');
    expect(fakes.calls).toContain('requestIgnoreBattery');
    expect(fakes.calls).not.toContain('openBatterySettings');
  });

  it('直接请求豁免不可用时退回打开系统电池优化设置页', async () => {
    const fakes = createFakes({ failRequestBattery: true });
    const controller = createBackgroundPermissionController({
      localNotifications: fakes.localNotifications,
      batteryOptimization: fakes.batteryOptimization,
      explain: async () => false,
      storage: createMemoryStorage(),
    });
    await expect(controller.requestBatteryExemption()).resolves.toBe('optimized');
    expect(fakes.calls).toContain('requestIgnoreBattery');
    expect(fakes.calls).toContain('openBatterySettings');
  });

  it('两种电池优化入口都失败时保持真实状态且不抛错；单独打开设置页失败也不抛错', async () => {
    const fakes = createFakes({ failRequestBattery: true, failOpenBattery: true });
    const controller = createBackgroundPermissionController({
      localNotifications: fakes.localNotifications,
      batteryOptimization: fakes.batteryOptimization,
      explain: async () => false,
      storage: createMemoryStorage(),
    });
    await expect(controller.requestBatteryExemption()).resolves.toBe('optimized');
    await expect(controller.openBatterySettings()).resolves.toBeUndefined();
  });
});
