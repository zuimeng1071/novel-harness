import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Sidebar } from '../src/app/Sidebar.js';
import {
  applyTheme,
  createThemeController,
  parseStoredTheme,
  readStoredTheme,
  resolveInitialTheme,
  resolveSystemTheme,
  THEME_COLOR,
  THEME_STORAGE_KEY,
  writeStoredTheme,
  type ThemeDocument,
  type ThemeMediaQuery,
  type ThemeStorage,
} from '../src/app/theme.js';

function memoryStorage(initial: Record<string, string> = {}): ThemeStorage & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

function fakeDocument(): ThemeDocument & {
  dataset: Record<string, string | undefined>;
  meta: { content: string | null };
} {
  const dataset: Record<string, string | undefined> = {};
  const meta = {
    content: null as string | null,
    setAttribute(name: string, value: string) {
      if (name === 'content') this.content = value;
    },
  };
  return {
    documentElement: { dataset },
    dataset,
    meta,
    querySelector: (selector) => (selector === 'meta[name="theme-color"]' ? meta : null),
  };
}

describe('theme resolution and storage', () => {
  it('accepts only light / dark stored values and treats anything else as unset', () => {
    expect(parseStoredTheme('light')).toBe('light');
    expect(parseStoredTheme('dark')).toBe('dark');
    expect(parseStoredTheme('system')).toBeNull();
    expect(parseStoredTheme('')).toBeNull();
    expect(parseStoredTheme(null)).toBeNull();
  });

  it('prefers a manual choice over the system preference and falls back when unset', () => {
    expect(resolveInitialTheme('dark', 'light')).toBe('dark');
    expect(resolveInitialTheme('light', 'dark')).toBe('light');
    expect(resolveInitialTheme(null, 'dark')).toBe('dark');
    expect(resolveInitialTheme(null, 'light')).toBe('light');
  });

  it('reads the system preference and degrades to light without matchMedia', () => {
    expect(resolveSystemTheme(((query: string) => ({ matches: query.includes('dark') })))).toBe('dark');
    expect(resolveSystemTheme(((query: string) => ({ matches: query.includes('dark') })))).toBe('dark');
    expect(resolveSystemTheme(() => ({ matches: false }))).toBe('light');
    expect(resolveSystemTheme(null)).toBe('light');
    expect(
      resolveSystemTheme(() => {
        throw new Error('unsupported');
      }),
    ).toBe('light');
  });

  it('persists and reads the manual choice without touching other keys', () => {
    const storage = memoryStorage({ 'other': 'keep' });
    expect(readStoredTheme(storage)).toBeNull();
    expect(writeStoredTheme('dark', storage)).toBe(true);
    expect(storage.data.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(readStoredTheme(storage)).toBe('dark');
    expect(storage.data.get('other')).toBe('keep');
    expect(readStoredTheme(null)).toBeNull();
    expect(writeStoredTheme('light', null)).toBe(false);
    const failing: ThemeStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readStoredTheme(failing)).toBeNull();
    expect(writeStoredTheme('dark', failing)).toBe(false);
  });

  it('applies data-theme and the browser theme-color meta', () => {
    const doc = fakeDocument();
    applyTheme('dark', doc);
    expect(doc.dataset.theme).toBe('dark');
    expect(doc.meta.content).toBe(THEME_COLOR.dark);
    applyTheme('light', doc);
    expect(doc.dataset.theme).toBe('light');
    expect(doc.meta.content).toBe(THEME_COLOR.light);
    expect(() => applyTheme('dark', null)).not.toThrow();
  });
});

describe('theme controller', () => {
  it('starts from the system preference, toggles, persists and notifies subscribers', () => {
    const storage = memoryStorage();
    const doc = fakeDocument();
    const controller = createThemeController({
      storage,
      doc,
      mediaQuery: () => ({ matches: true }),
    });
    expect(controller.getSnapshot()).toBe('dark');
    expect(doc.dataset.theme).toBe('dark');
    let notifications = 0;
    const unsubscribe = controller.subscribe(() => {
      notifications += 1;
    });
    controller.toggle();
    expect(controller.getSnapshot()).toBe('light');
    expect(storage.data.get(THEME_STORAGE_KEY)).toBe('light');
    expect(doc.dataset.theme).toBe('light');
    expect(doc.meta.content).toBe(THEME_COLOR.light);
    expect(notifications).toBe(1);
    unsubscribe();
    controller.toggle();
    expect(notifications).toBe(1);
    expect(controller.getSnapshot()).toBe('dark');
  });

  it('restores the stored choice even when the system prefers the other theme', () => {
    const storage = memoryStorage({ [THEME_STORAGE_KEY]: 'light' });
    const controller = createThemeController({
      storage,
      doc: fakeDocument(),
      mediaQuery: () => ({ matches: true }),
    });
    expect(controller.getSnapshot()).toBe('light');
    controller.toggle();
    expect(controller.getSnapshot()).toBe('dark');
    expect(storage.data.get(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('follows system changes only while the user has not made a manual choice', () => {
    const storage = memoryStorage();
    const mediaState: { listener: ((event: { matches: boolean }) => void) | null } = { listener: null };
    const mediaQuery: ThemeMediaQuery = () => ({
      matches: false,
      addEventListener: (_type, next) => {
        mediaState.listener = next;
      },
    });
    const controller = createThemeController({ storage, doc: fakeDocument(), mediaQuery });
    expect(controller.getSnapshot()).toBe('light');
    mediaState.listener?.({ matches: true });
    expect(controller.getSnapshot()).toBe('dark');
    controller.toggle();
    expect(storage.data.get(THEME_STORAGE_KEY)).toBe('light');
    mediaState.listener?.({ matches: true });
    expect(controller.getSnapshot()).toBe('light');
  });
});

describe('sidebar theme toggle', () => {
  const noop = (): void => undefined;
  function renderSidebar(theme: 'light' | 'dark'): string {
    return renderToStaticMarkup(
      createElement(Sidebar, {
        sessions: [],
        works: [],
        repo: null,
        currentId: null,
        settings: null,
        theme,
        onToggleTheme: noop,
        open: false,
        onClose: noop,
        onNew: noop,
        onSelect: noop,
        onRename: noop,
        onDelete: noop,
        onOpenSettings: noop,
      }),
    );
  }

  it('offers switching to dark mode with a moon icon while light', () => {
    const html = renderSidebar('light');
    expect(html).toContain('class="sidebar__theme-toggle"');
    expect(html).toContain('aria-label="切换到暗色模式"');
    expect(html).toContain('title="切换到暗色模式"');
  });

  it('offers switching to light mode with a sun icon while dark', () => {
    const html = renderSidebar('dark');
    expect(html).toContain('aria-label="切换到亮色模式"');
    expect(html).toContain('title="切换到亮色模式"');
    expect(html).toContain('class="sidebar__theme-toggle"');
  });
});
