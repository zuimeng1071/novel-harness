/**
 * Android WebView（系统 WebView 版本较旧时）缺少一些现代浏览器 API。
 * 在加载应用前补最小实现；桌面 Chromium 已有原生实现时不会改动。
 */
export function installWebPlatformPolyfills(): void {
  const AbortSignalWithAny = AbortSignal as typeof AbortSignal & {
    any?: (signals: Iterable<AbortSignal>) => AbortSignal;
  };
  if (typeof AbortSignalWithAny.any !== 'function') {
    AbortSignalWithAny.any = (signals: Iterable<AbortSignal>): AbortSignal => {
      const controller = new AbortController();
      for (const signal of signals) {
        if (signal.aborted) {
          controller.abort(signal.reason);
          return controller.signal;
        }
        signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
      }
      return controller.signal;
    };
  }
  if (typeof AbortSignal !== 'undefined' && typeof (AbortSignal.prototype as { throwIfAborted?: unknown }).throwIfAborted !== 'function') {
    Object.defineProperty(AbortSignal.prototype, 'throwIfAborted', {
      configurable: true,
      value(this: AbortSignal): void {
        if (this.aborted) throw this.reason;
      },
    });
  }
}
