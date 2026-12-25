export interface AndroidFileBridge {
  /** 保存导出文件；新版本返回 JSON（含展示路径与可交给其他应用的 URI），旧版 `ok:path` 也兼容。 */
  saveFile(name: string, mimeType: string, base64: string): string;
  /** 用系统“选择应用打开”选择器打开刚导出的文件；返回 `ok` 或 `error:原因`。 */
  openFile?: (uri: string, mimeType: string) => string;
}

interface AndroidHostInsets {
  /** 返回 JSON：{ top, bottom, keyboard }，单位 CSS px；由 MainActivity 注入。 */
  getInsets?: () => string;
  /** 由 JS 告知原生当前是否有菜单/弹层可消费返回键。 */
  setBackIntercept?: (active: boolean) => void;
  /** 有 / 没有正在运行的会话：原生据此在后台期间保持 WebView 被视为可见，避免长后台挂起 JS。 */
  setBackgroundRunActive?: (active: boolean) => void;
  /** 真实前后台状态（不受后台保活时 WebView 可见性 workaround 影响）；仅 Android 壳提供。 */
  isAppInForeground?: () => boolean;
  /**
   * 冷启动时用户点按了完成通知：返回通知 extra 里的 sessionId 并清空原生暂存；
   * 没有待处理的通知时返回空串。仅 Android 壳提供。
   */
  consumeNotificationLaunchSessionId?: () => string;
}

declare global {
  interface Window {
    __novelSetKeyboardInset?: (px: number) => void;
    __novelSetSafeInsets?: (insets: { top: number; bottom: number }) => void;
    __novelHost?: AndroidHostInsets;
    __novelFiles?: AndroidFileBridge;
  }
}

function cssPixels(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

/**
 * 接收 Android 原生壳推来的 IME / 系统栏高度，写成 CSS 变量（--native-safe-* 与 --kb-inset）。
 * 同时主动从 __novelHost.getInsets() 拉一次：首屏加载时原生可能已经把 insets 推过一遍但
 * 网页函数还没注册，只靠回调会丢失，主动拉取保证状态栏/导航栏留白一定生效。
 * 浏览器和桌面端不会调用这些 API（无副作用）。
 */
export function installAndroidEnvironment(): void {
  const root = document.documentElement;
  let lastKeyboard = -1;

  const applyKeyboard = (value: unknown): void => {
    const px = cssPixels(value);
    if (px === null || px === lastKeyboard) return;
    lastKeyboard = px;
    root.style.setProperty('--kb-inset', `${px}px`);
  };

  const applySafeInsets = (top: unknown, bottom: unknown): void => {
    const safeTop = cssPixels(top);
    const safeBottom = cssPixels(bottom);
    if (safeTop !== null) root.style.setProperty('--native-safe-top', `${safeTop}px`);
    if (safeBottom !== null) root.style.setProperty('--native-safe-bottom', `${safeBottom}px`);
  };

  window.__novelSetKeyboardInset = (px) => {
    applyKeyboard(px);
  };
  window.__novelSetSafeInsets = (insets) => {
    if (insets === null || typeof insets !== 'object') return;
    applySafeInsets(insets.top, insets.bottom);
  };

  const pullInsets = (): void => {
    const host = window.__novelHost;
    if (host === undefined || typeof host.getInsets !== 'function') return;
    try {
      const parsed = JSON.parse(String(host.getInsets())) as {
        top?: unknown;
        bottom?: unknown;
        keyboard?: unknown;
      };
      applySafeInsets(parsed.top, parsed.bottom);
      applyKeyboard(parsed.keyboard);
    } catch {
      // 非 Android 容器或旧壳没有该方法：保持 env()/默认值
    }
  };

  const onVisibility = (): void => {
    if (!document.hidden) pullInsets();
  };
  pullInsets();
  window.addEventListener('pageshow', pullInsets);
  window.addEventListener('focus', pullInsets);
  window.addEventListener('resize', pullInsets);
  window.addEventListener('orientationchange', pullInsets);
  document.addEventListener('visibilitychange', onVisibility);
  // 首屏布局/系统栏 insets 可能在页面脚本执行之后才完成分发，补拉两次兜底。
  window.setTimeout(pullInsets, 120);
  window.setTimeout(pullInsets, 600);
}
