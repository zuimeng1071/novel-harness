/** 亮 / 暗主题：首次跟随系统，手动切换后把选择记在本机。 */

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'novel-harness:theme:v1';
export const THEME_COLOR: Record<ThemeMode, string> = {
  light: '#f5f1e8',
  dark: '#171411',
};
const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

export interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ThemeMediaQueryList {
  matches: boolean;
  addEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void;
}

export type ThemeMediaQuery = (query: string) => ThemeMediaQueryList;

/** applyTheme 只需要的最小文档形状，便于无 DOM 环境测试。 */
export interface ThemeDocument {
  documentElement: { dataset: Record<string, string | undefined> };
  querySelector(selector: string): { setAttribute(name: string, value: string): void } | null;
}

function browserStorage(): ThemeStorage | null {
  try {
    const scope = globalThis as unknown as { localStorage?: ThemeStorage | null };
    return scope.localStorage ?? null;
  } catch {
    // 隐私模式或受限 WebView 可能禁止访问 localStorage：退化为跟随系统、不持久化。
    return null;
  }
}

function defaultMediaQuery(): ThemeMediaQuery | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return (query) => window.matchMedia(query);
}

function defaultDocument(): ThemeDocument | null {
  return typeof document === 'undefined' ? null : (document as unknown as ThemeDocument);
}

/** 解析已保存的主题文本；非法值返回 null（按未保存处理）。 */
export function parseStoredTheme(raw: string | null | undefined): ThemeMode | null {
  return raw === 'light' || raw === 'dark' ? raw : null;
}

/** 读取用户手动选择；无记录 / 值损坏 / 存储不可用时返回 null。 */
export function readStoredTheme(storage?: ThemeStorage | null): ThemeMode | null {
  const target = storage === undefined ? browserStorage() : storage;
  if (target === null) return null;
  try {
    return parseStoredTheme(target.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** 写入用户手动选择；返回是否成功持久化。 */
export function writeStoredTheme(theme: ThemeMode, storage?: ThemeStorage | null): boolean {
  const target = storage === undefined ? browserStorage() : storage;
  if (target === null) return false;
  try {
    target.setItem(THEME_STORAGE_KEY, theme);
    return true;
  } catch {
    return false;
  }
}

/** 读取系统偏好；缺少 matchMedia 或读取失败时回落到亮色。 */
export function resolveSystemTheme(mediaQuery?: ThemeMediaQuery | null): ThemeMode {
  const query = mediaQuery === undefined ? defaultMediaQuery() : mediaQuery;
  if (query === null) return 'light';
  try {
    return query(DARK_SCHEME_QUERY).matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** 有手动记录时以记录为准，否则跟随系统。 */
export function resolveInitialTheme(stored: ThemeMode | null, system: ThemeMode): ThemeMode {
  return stored ?? system;
}

/** 把主题写到根元素 data-theme 并同步浏览器地址栏主题色。 */
export function applyTheme(theme: ThemeMode, doc?: ThemeDocument | null): void {
  const target = doc === undefined ? defaultDocument() : doc;
  if (target === null) return;
  target.documentElement.dataset.theme = theme;
  target.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
}

/** 启动入口在首次渲染前调用，避免暗色系统下先闪一下亮色。 */
export function initTheme(): ThemeMode {
  const theme = resolveInitialTheme(readStoredTheme(), resolveSystemTheme());
  applyTheme(theme);
  return theme;
}

export interface ThemeController {
  getSnapshot(): ThemeMode;
  subscribe(listener: () => void): () => void;
  toggle(): void;
}

export interface ThemeControllerOptions {
  storage?: ThemeStorage | null;
  mediaQuery?: ThemeMediaQuery | null;
  doc?: ThemeDocument | null;
}

/**
 * 创建主题控制器：立即应用解析出的主题，toggle 时写入本机记录；
 * 用户尚未手动选择时跟随系统偏好变化，手动选择后不再被系统覆盖。
 */
export function createThemeController(options: ThemeControllerOptions = {}): ThemeController {
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const query = options.mediaQuery === undefined ? defaultMediaQuery() : options.mediaQuery;
  const doc = options.doc === undefined ? defaultDocument() : options.doc;
  const listeners = new Set<() => void>();
  let theme = resolveInitialTheme(readStoredTheme(storage), resolveSystemTheme(query));
  applyTheme(theme, doc);

  function setTheme(next: ThemeMode): void {
    if (next === theme) return;
    theme = next;
    applyTheme(theme, doc);
    for (const listener of listeners) listener();
  }

  if (query !== null) {
    try {
      const media = query(DARK_SCHEME_QUERY);
      media.addEventListener?.('change', (event) => {
        if (readStoredTheme(storage) === null) setTheme(event.matches ? 'dark' : 'light');
      });
    } catch {
      // 某些受限环境不提供系统主题监听；保持初始主题即可。
    }
  }

  return {
    getSnapshot: () => theme,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    toggle() {
      const next: ThemeMode = theme === 'light' ? 'dark' : 'light';
      writeStoredTheme(next, storage);
      setTheme(next);
    },
  };
}

/** 全局主题控制器；App 通过 useSyncExternalStore 订阅，侧栏按钮调用 toggle。 */
export const themeController: ThemeController = createThemeController();
