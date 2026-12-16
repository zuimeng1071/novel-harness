export interface AndroidFileBridge {
  saveFile(name: string, mimeType: string, base64: string): string;
}

declare global {
  interface Window {
    __novelSetKeyboardInset?: (px: number) => void;
    __novelSetSafeInsets?: (insets: { top: number; bottom: number }) => void;
    __novelFiles?: AndroidFileBridge;
  }
}

/**
 * 接收 Android 原生壳推来的 IME / 系统栏高度，写成 CSS 变量。
 * 浏览器和桌面端不会调用这些函数（无副作用）。
 */
export function installAndroidEnvironment(): void {
  window.__novelSetKeyboardInset = (px) => {
    if (!Number.isFinite(px) || px < 0) return;
    document.documentElement.style.setProperty('--kb-inset', `${Math.round(px)}px`);
  };
  window.__novelSetSafeInsets = ({ top, bottom }) => {
    if (Number.isFinite(top) && top >= 0) {
      document.documentElement.style.setProperty('--safe-top', `${Math.round(top)}px`);
    }
    if (Number.isFinite(bottom) && bottom >= 0) {
      document.documentElement.style.setProperty('--safe-bottom', `${Math.round(bottom)}px`);
    }
  };
}
