import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BACK_PRIORITY_MENU,
  BACK_PRIORITY_SETTINGS,
  BACK_PRIORITY_SIDEBAR,
  BACK_PRIORITY_WORKSPACE,
  consumeBackLayer,
  installBackNavigation,
  registerBackLayer,
} from '../src/app/back-navigation.js';

interface StubWindow {
  __novelHost: { setBackIntercept: ReturnType<typeof vi.fn> };
  __novelHandleBack?: () => void;
  addEventListener: (name: string, listener: () => void) => void;
  pagehide?: () => void;
}

function installStubWindow(): StubWindow {
  const stub = {
    __novelHost: { setBackIntercept: vi.fn() },
    __novelHandleBack: undefined,
    addEventListener: (name: string, listener: () => void) => {
      if (name === 'pagehide') stub.pagehide = listener;
    },
  } as StubWindow;
  vi.stubGlobal('window', stub);
  installBackNavigation();
  return stub;
}

function clearLayers(stub: StubWindow): void {
  stub.pagehide?.();
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Android back layer registry', () => {
  it('closes popovers, settings, workspace and sidebar in top-down priority before reaching main', () => {
    const stub = installStubWindow();
    const order: string[] = [];
    expect(stub.__novelHost.setBackIntercept).toHaveBeenLastCalledWith(false);
    expect(typeof stub.__novelHandleBack).toBe('function');

    registerBackLayer(() => order.push('sidebar'), BACK_PRIORITY_SIDEBAR);
    registerBackLayer(() => order.push('workspace'), BACK_PRIORITY_WORKSPACE);
    registerBackLayer(() => order.push('settings'), BACK_PRIORITY_SETTINGS);
    registerBackLayer(() => order.push('menu'), BACK_PRIORITY_MENU);
    expect(stub.__novelHost.setBackIntercept).toHaveBeenLastCalledWith(true);

    stub.__novelHandleBack?.();
    expect(order).toEqual(['menu']);
    expect(stub.__novelHost.setBackIntercept).toHaveBeenLastCalledWith(true);

    stub.__novelHandleBack?.();
    expect(order).toEqual(['menu', 'settings']);
    expect(stub.__novelHost.setBackIntercept).toHaveBeenLastCalledWith(true);

    stub.__novelHandleBack?.();
    expect(order).toEqual(['menu', 'settings', 'workspace']);
    expect(stub.__novelHost.setBackIntercept).toHaveBeenLastCalledWith(true);

    stub.__novelHandleBack?.();
    expect(order).toEqual(['menu', 'settings', 'workspace', 'sidebar']);
    // 最后一个层关闭后，下一次返回键才会落到主页面的“再按一次退出”逻辑。
    expect(stub.__novelHost.setBackIntercept).toHaveBeenLastCalledWith(false);

    stub.__novelHandleBack?.();
    expect(order).toHaveLength(4);
    expect(consumeBackLayer()).toBe(false);
    clearLayers(stub);
  });

  it('removes the top layer before invoking its handler and lets later registrations win ties', () => {
    const stub = installStubWindow();
    const order: string[] = [];
    const offFirst = registerBackLayer(() => order.push('first'), 100);
    const offSecond = registerBackLayer(() => order.push('second'), 100);
    expect(consumeBackLayer()).toBe(true);
    expect(order).toEqual(['second']);
    expect(stub.__novelHost.setBackIntercept).toHaveBeenLastCalledWith(true);
    // Cleanup for an already-consumed layer is a harmless no-op.
    offSecond();
    expect(consumeBackLayer()).toBe(true);
    expect(order).toEqual(['second', 'first']);
    expect(stub.__novelHost.setBackIntercept).toHaveBeenLastCalledWith(false);
    offFirst();
    expect(consumeBackLayer()).toBe(false);
  });

  it('turns intercept off when the last layer unregisters or the page is hidden', () => {
    const stub = installStubWindow();
    const off = registerBackLayer(() => {}, 60);
    expect(stub.__novelHost.setBackIntercept).toHaveBeenLastCalledWith(true);
    off();
    expect(stub.__novelHost.setBackIntercept).toHaveBeenLastCalledWith(false);
    expect(consumeBackLayer()).toBe(false);

    registerBackLayer(() => {}, 100);
    expect(stub.__novelHost.setBackIntercept).toHaveBeenLastCalledWith(true);
    stub.pagehide?.();
    expect(stub.__novelHost.setBackIntercept).toHaveBeenLastCalledWith(false);
    expect(consumeBackLayer()).toBe(false);
  });
});
