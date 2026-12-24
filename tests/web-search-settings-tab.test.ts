import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SettingsDialog } from '../src/app/SettingsDialog.js';
import { WebSearchSettingsPanel } from '../src/app/WebSearchSettingsPanel.js';
import {
  isSettingsDirty,
  prepareWebSearchSettingsForSave,
} from '../src/app/dirty-state.js';
import { createDefaultModelCatalog } from '../src/core/model-catalog.js';
import {
  DEFAULT_GENERATION_PREFERENCES,
  normalizeGenerationPreferences,
} from '../src/core/preferences.js';
import {
  DEFAULT_WEB_SEARCH_BASE_URL,
  normalizeWebSearchSettings,
  type WebSearchSettings,
} from '../src/core/web-search-settings.js';

const NOW = 100;
const preferences = normalizeGenerationPreferences(DEFAULT_GENERATION_PREFERENCES);
const emptySearch: WebSearchSettings = normalizeWebSearchSettings(undefined);

function renderDialog(webSearch?: WebSearchSettings): string {
  const catalog = createDefaultModelCatalog(NOW);
  return renderToStaticMarkup(
    createElement(SettingsDialog, {
      open: true,
      catalog,
      preferences,
      repo: null,
      onClose: () => undefined,
      onSave: () => undefined,
      ...(webSearch === undefined ? {} : { webSearch }),
    }),
  );
}

function renderPanel(
  overrides: Partial<{ value: WebSearchSettings; showKey: boolean }> = {},
): string {
  return renderToStaticMarkup(
    createElement(WebSearchSettingsPanel, {
      value: overrides.value ?? emptySearch,
      showKey: overrides.showKey ?? false,
      onToggleShowKey: () => undefined,
      onChange: () => undefined,
    }),
  );
}

describe('settings dialog web search tab', () => {
  it('adds a 联网搜索 tab between 参数 and Skills', () => {
    const html = renderDialog();
    const positions = [
      html.indexOf('settings-tab-models'),
      html.indexOf('settings-tab-parameters'),
      html.indexOf('settings-tab-webSearch'),
      html.indexOf('settings-tab-skills'),
      html.indexOf('settings-tab-about'),
    ];
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions[1]).toBeLessThan(positions[2]!);
    expect(positions[2]).toBeLessThan(positions[3]!);
    expect(html).toContain('>联网搜索</button>');
    expect(html).toContain('aria-controls="settings-panel-webSearch"');
    expect(html).toContain('role="tab"');
  });

  it('renders unchanged with or without a web search snapshot and keeps normal dialog footer', () => {
    const withoutSnapshot = renderDialog();
    const withSnapshot = renderDialog({
      apiKey: 'sk-local',
      baseUrl: 'https://gateway.example.com/proxy',
    });
    for (const html of [withoutSnapshot, withSnapshot]) {
      expect(html).toContain('保存并使用');
      expect(html).toContain('取消');
      expect(html).not.toContain('sk-local');
    }
  });
});

describe('web search settings panel', () => {
  it('renders a password API key field with an eye toggle and the default official base URL', () => {
    const html = renderPanel();
    expect(html).toContain('联网搜索');
    expect(html).toContain('name="webSearchApiKey"');
    expect(html).toContain('type="password"');
    expect(html).toContain('name="webSearchBaseUrl"');
    expect(html).toContain(`value="${DEFAULT_WEB_SEARCH_BASE_URL}"`);
    expect(html).toContain('aria-label="显示联网搜索 API Key"');
    expect(html).toContain('DeepSeek API Key');
  });

  it('switches the key field to plain text when showKey is enabled', () => {
    const html = renderPanel({
      showKey: true,
      value: { apiKey: 'sk-visible', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL },
    });
    expect(html).toContain('name="webSearchApiKey"');
    expect(html).toContain('type="text"');
    expect(html).not.toContain('type="password"');
    expect(html).toContain('aria-label="隐藏联网搜索 API Key"');
    expect(html).toContain('value="sk-visible"');
  });

  it('explains independence from chat models, billing, sent data and local-only storage', () => {
    const html = renderPanel();
    expect(html).toContain('与对话模型');
    expect(html).toContain('无关');
    expect(html).toContain('计费');
    expect(html).toContain('官方');
    expect(html).toContain('搜索词');
    expect(html).toContain('最近一条用户问题');
    expect(html).toContain('网关');
    expect(html).toContain('只保存在本机');
    expect(html).toMatch(/不写日志|不进导出/);
  });

  it('clearly shows 联网搜索未启用 when the key is blank and explains tools are not registered', () => {
    const blank = renderPanel();
    expect(blank).toContain('联网搜索未启用');
    expect(blank).toContain('不会注册');
    expect(blank).toContain('web_search');
    expect(blank).toContain('web_fetch');

    const whitespace = renderPanel({
      value: { apiKey: '   ', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL },
    });
    expect(whitespace).toContain('联网搜索未启用');

    const enabled = renderPanel({
      value: { apiKey: 'sk-configured', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL },
    });
    expect(enabled).not.toContain('联网搜索未启用');
    expect(enabled).toContain('保存后启用');
  });

  it('renders a configured custom base URL in the input', () => {
    const html = renderPanel({
      value: { apiKey: '', baseUrl: 'https://gateway.example.com/proxy' },
    });
    expect(html).toContain('value="https://gateway.example.com/proxy"');
  });
});

describe('settings dirty detection for web search', () => {
  const catalog = createDefaultModelCatalog(NOW);
  const baseline: WebSearchSettings = {
    apiKey: '',
    baseUrl: DEFAULT_WEB_SEARCH_BASE_URL,
  };

  it('keeps four-argument calls working and treats untouched web search drafts as clean', () => {
    expect(isSettingsDirty(catalog, preferences, catalog, preferences)).toBe(false);
    expect(
      isSettingsDirty(catalog, preferences, catalog, preferences, baseline, baseline),
    ).toBe(false);
    expect(
      isSettingsDirty(catalog, preferences, catalog, preferences, undefined, undefined),
    ).toBe(false);
  });

  it('detects key and base URL edits and reverts once they match the baseline', () => {
    const enabled = { apiKey: 'sk-local', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL };
    expect(isSettingsDirty(catalog, preferences, catalog, preferences, enabled, baseline)).toBe(true);
    expect(isSettingsDirty(catalog, preferences, catalog, preferences, baseline, enabled)).toBe(true);
    expect(isSettingsDirty(catalog, preferences, catalog, preferences, enabled, enabled)).toBe(false);
    expect(
      isSettingsDirty(
        catalog,
        preferences,
        catalog,
        preferences,
        { ...baseline, baseUrl: 'https://gateway.example.com' },
        baseline,
      ),
    ).toBe(true);
    expect(
      isSettingsDirty(
        catalog,
        preferences,
        catalog,
        preferences,
        { apiKey: '  sk-local  ', baseUrl: 'https://api.deepseek.com/' },
        enabled,
      ),
    ).toBe(false);
  });

  it('compares normalized base URLs so pasted tool endpoints and defaults are not dirty', () => {
    for (const baseUrl of [
      'https://api.deepseek.com/',
      'https://api.deepseek.com/v1',
      'https://api.deepseek.com/v1/tools',
      'https://api.deepseek.com/v1/tools/search',
      'https://api.deepseek.com/v1/tools/fetch',
      '',
      '   ',
    ]) {
      expect(
        isSettingsDirty(catalog, preferences, catalog, preferences, { apiKey: '', baseUrl }, baseline),
        baseUrl,
      ).toBe(false);
    }
  });

  it('flags invalid base URL edits and undefined/configured draft differences', () => {
    expect(
      isSettingsDirty(
        catalog,
        preferences,
        catalog,
        preferences,
        { apiKey: '', baseUrl: 'ftp://bad.example' },
        baseline,
      ),
    ).toBe(true);
    expect(
      isSettingsDirty(
        catalog,
        preferences,
        catalog,
        preferences,
        undefined,
        { apiKey: 'sk-local', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL },
      ),
    ).toBe(true);
    expect(
      isSettingsDirty(
        catalog,
        preferences,
        catalog,
        preferences,
        { apiKey: 'sk-local', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL },
        undefined,
      ),
    ).toBe(true);
  });
});

describe('web search save preparation', () => {
  it('normalizes key whitespace and pasted tool endpoints before saving', () => {
    expect(
      prepareWebSearchSettingsForSave({
        apiKey: '  sk-local  ',
        baseUrl: '  https://gateway.example.com/proxy/v1/tools/search/ ',
      }),
    ).toEqual({
      settings: { apiKey: 'sk-local', baseUrl: 'https://gateway.example.com/proxy' },
      error: null,
    });
    expect(prepareWebSearchSettingsForSave({ apiKey: '', baseUrl: '' })).toEqual({
      settings: { apiKey: '', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL },
      error: null,
    });
  });

  it('rejects invalid base URLs with the validator message', () => {
    const bad = prepareWebSearchSettingsForSave({ apiKey: 'sk-local', baseUrl: 'ftp://example.com' });
    expect(bad.error).toMatch(/http/);
    expect(bad.settings).toBeNull();
    const credentials = prepareWebSearchSettingsForSave({
      apiKey: '',
      baseUrl: 'https://user:pass@example.com',
    });
    expect(credentials.error).toContain('账号');
    expect(credentials.settings).toBeNull();
  });
});
