import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AndroidBackgroundSettings } from '../src/app/AndroidBackgroundSettings.js';
import { SettingsParameters } from '../src/app/SettingsParameters.js';
import { DEFAULT_GENERATION_PREFERENCES } from '../src/core/preferences.js';

const NOOP = (): void => undefined;

function renderSection(status: {
  notification: 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale' | 'unknown';
  batteryOptimization: 'exempt' | 'optimized' | 'unknown';
  foregroundError: string | null;
}): string {
  return renderToStaticMarkup(
    createElement(AndroidBackgroundSettings, {
      status,
      onRefresh: NOOP,
      onRequestNotifications: NOOP,
      onRequestBatteryExemption: NOOP,
      onOpenBatterySettings: NOOP,
    }),
  );
}

describe('设置里的 Android「后台运行」区块', () => {
  it('显示通知权限与电池优化的实时状态、对应按钮和国产 ROM 文字引导', () => {
    const html = renderSection({ notification: 'granted', batteryOptimization: 'optimized', foregroundError: null });
    expect(html).toContain('后台运行');
    expect(html).toContain('通知权限');
    expect(html).toContain('已授予');
    expect(html).toContain('申请通知权限');
    expect(html).toContain('电池优化');
    expect(html).toContain('仍受系统优化');
    expect(html).toContain('忽略电池优化');
    expect(html).toContain('打开电池优化设置');
    expect(html).toContain('刷新状态');
    expect(html).toContain('自启动');
    expect(html).toContain('省电策略');
    expect(html).toContain('App 不会代你修改这些系统设置');
  });

  it('未授权 / 已豁免时显示对应状态，已豁免时不再引导忽略电池优化', () => {
    const html = renderSection({ notification: 'denied', batteryOptimization: 'exempt', foregroundError: null });
    expect(html).toContain('未授予');
    expect(html).toContain('已忽略（不受系统限制）');
    expect(html).toMatch(/disabled=""[^>]*>忽略电池优化/);
    // 未授权时仍可再点「申请通知权限」
    expect(html).not.toMatch(/disabled=""[^>]*>申请通知权限/);
  });

  it('前台服务启动失败时在区块里提示降级，不隐藏状态', () => {
    const html = renderSection({
      notification: 'granted',
      batteryOptimization: 'exempt',
      foregroundError: '系统不允许启动前台服务',
    });
    expect(html).toContain('后台保活服务未能启动：系统不允许启动前台服务');
    expect(html).toContain('运行仍会继续');
  });

  it('区块放在「参数」Tab：只有调用方传入时才渲染', () => {
    const baseProps = {
      value: DEFAULT_GENERATION_PREFERENCES,
      contextWindowTokens: 128_000,
      onChange: NOOP,
    };
    const desktop = renderToStaticMarkup(createElement(SettingsParameters, baseProps));
    expect(desktop).not.toContain('后台运行');
    expect(desktop).not.toContain('忽略电池优化');

    const android = renderToStaticMarkup(
      createElement(SettingsParameters, {
        ...baseProps,
        androidBackground: createElement(AndroidBackgroundSettings, {
          status: { notification: 'granted', batteryOptimization: 'exempt', foregroundError: null },
          onRefresh: NOOP,
          onRequestNotifications: NOOP,
          onRequestBatteryExemption: NOOP,
          onOpenBatterySettings: NOOP,
        }),
      }),
    );
    expect(android).toContain('后台运行');
    expect(android).toContain('已授予');
    expect(android).toContain('已忽略（不受系统限制）');
    // 原有参数仍然在
    expect(android).toContain('自动压缩');
    expect(android).toContain('重试');
  });
});
