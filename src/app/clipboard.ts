export interface CopyTextDependencies {
  /** 现代 Clipboard API；不传时读取 navigator.clipboard。 */
  writeClipboard?: (text: string) => Promise<void>;
  /** 旧 WebView 的拷贝兜底；不传时用隐藏 textarea + execCommand。 */
  legacyCopy?: (text: string) => boolean;
}

function defaultWriteClipboard(): ((text: string) => Promise<void>) | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const clipboard = navigator.clipboard;
  if (clipboard === undefined || typeof clipboard.writeText !== 'function') return undefined;
  return (text) => clipboard.writeText(text);
}

function legacyCopyViaTextarea(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '-9999px';
  area.style.opacity = '0';
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  document.body.appendChild(area);
  try {
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    previousFocus?.focus();
  }
}

/**
 * 把文本写入系统剪贴板。必须在用户点击/按键的事件栈里调用：
 * Android WebView 的异步剪贴板写入要求用户手势。现代 API 失败时退回 execCommand。
 */
export async function copyText(text: string, dependencies: CopyTextDependencies = {}): Promise<boolean> {
  if (text === '') return false;
  const writer = dependencies.writeClipboard ?? defaultWriteClipboard();
  if (writer !== undefined) {
    try {
      await writer(text);
      return true;
    } catch {
      // 旧 WebView 没有权限或 API 不接受时继续尝试旧路径
    }
  }
  const legacy = dependencies.legacyCopy ?? legacyCopyViaTextarea;
  try {
    return legacy(text);
  } catch {
    return false;
  }
}
