import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SettingsDialog } from '../src/app/SettingsDialog.js';
import { isSettingsDirty } from '../src/app/dirty-state.js';
import { PluginDetail, PluginsSettings } from '../src/app/plugins/PluginsSettings.js';
import {
  loadPluginSettings,
  normalizePluginSettings,
  PLUGIN_DEFINITIONS,
  preparePluginSettingsForSave,
  WEB_SEARCH_PLUGIN,
  type PluginSettingsMap,
} from '../src/app/plugins/registry.js';
import { createDefaultModelCatalog } from '../src/core/model-catalog.js';
import {
  DEFAULT_GENERATION_PREFERENCES,
  normalizeGenerationPreferences,
} from '../src/core/preferences.js';
import {
  DEFAULT_WEB_SEARCH_BASE_URL,
  normalizeWebSearchSettings,
  WEB_SEARCH_PLUGIN_ID,
} from '../src/core/web-search-settings.js';
import { VECTOR_PLUGIN_ID } from '../src/core/vector-settings.js';
import { createMemoryRepository } from '../src/store/memory.js';

const NOW = 100;
const preferences = normalizeGenerationPreferences(DEFAULT_GENERATION_PREFERENCES);
const emptyPlugins = normalizePluginSettings(undefined);

function webSearchEntry(overrides: Partial<{ apiKey: string; baseUrl: string; enabled: boolean }> = {}) {
  return {
    apiKey: '',
    baseUrl: DEFAULT_WEB_SEARCH_BASE_URL,
    enabled: false,
    ...overrides,
  };
}

function pluginsWith(entry: ReturnType<typeof webSearchEntry>): PluginSettingsMap {
  return { [WEB_SEARCH_PLUGIN_ID]: entry };
}

function renderDialog(pluginSettings?: PluginSettingsMap): string {
  const catalog = createDefaultModelCatalog(NOW);
  return renderToStaticMarkup(
    createElement(SettingsDialog, {
      open: true,
      catalog,
      preferences,
      repo: null,
      onClose: () => undefined,
      onSave: () => undefined,
      ...(pluginSettings === undefined ? {} : { pluginSettings }),
    }),
  );
}

function renderList(values: PluginSettingsMap = emptyPlugins): string {
  return renderToStaticMarkup(
    createElement(PluginsSettings, { values, onChange: () => undefined }),
  );
}

function renderDetail(values: PluginSettingsMap): string {
  return renderToStaticMarkup(
    createElement(PluginDetail, {
      plugin: WEB_SEARCH_PLUGIN,
      values,
      onChange: () => undefined,
      onBack: () => undefined,
    }),
  );
}

describe('settings dialog plugin tab', () => {
  it('replaces the web search tab with a plugins tab between parameters and skills', () => {
    const html = renderDialog();
    const positions = [
      html.indexOf('settings-tab-models'),
      html.indexOf('settings-tab-parameters'),
      html.indexOf('settings-tab-plugins'),
      html.indexOf('settings-tab-skills'),
      html.indexOf('settings-tab-about'),
    ];
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions[1]).toBeLessThan(positions[2]!);
    expect(positions[2]).toBeLessThan(positions[3]!);
    expect(html).toContain('>插件</button>');
    expect(html).toContain('aria-controls="settings-panel-plugins"');
    expect(html).not.toContain('settings-tab-webSearch');
    expect(html).not.toContain('联网搜索</button>');
  });

  it('keeps the normal dialog footer and does not leak saved keys into other tabs', () => {
    const html = renderDialog(
      pluginsWith({ apiKey: 'sk-local', baseUrl: 'https://gateway.example.com', enabled: true }),
    );
    expect(html).toContain('保存并使用');
    expect(html).toContain('取消');
    expect(html).not.toContain('sk-local');
  });
});

describe('plugins list', () => {
  it('renders the title, built-in section and the single web search row with a switch', () => {
    const html = renderList();
    expect(html).toContain('PLUGINS');
    expect(html).toContain('按需启用和配置扩展能力');
    expect(html).toContain('内置插件');
    expect(html).toContain('联网搜索');
    expect(html).toContain('让模型按需搜索公开互联网并抓取网页资料。');
    expect(html).toContain('aria-label="启用「联网搜索」插件"');
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-label="配置插件 联网搜索"');
    expect(html).not.toContain('已安装');
    expect(html).not.toContain('发现');
    expect(html).not.toContain('checked=""');
  });

  it('shows the switch as checked only for an enabled configuration with a key', () => {
    const enabled = renderList(
      pluginsWith({ apiKey: 'sk-local', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL, enabled: true }),
    );
    expect(enabled).toContain('checked=""');
    expect(enabled).toContain('plugin-row--active');

    const pendingKey = renderList(pluginsWith({ apiKey: '', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL, enabled: true }));
    expect(pendingKey).not.toContain('checked=""');
    expect(pendingKey).not.toContain('plugin-row--active');
  });
});

describe('web search plugin detail page', () => {
  it('renders a back affordance, title, summary and the two config fields without long inline copy', () => {
    const html = renderDetail(emptyPlugins);
    expect(html).toContain('插件');
    expect(html).toContain('联网搜索');
    expect(html).toContain('让模型按需搜索公开互联网并抓取网页资料。');
    expect(html).toContain('name="webSearchApiKey"');
    expect(html).toContain('type="password"');
    expect(html).toContain('aria-label="显示联网搜索 API Key"');
    expect(html).toContain('name="webSearchBaseUrl"');
    expect(html).toContain(`placeholder="${DEFAULT_WEB_SEARCH_BASE_URL}"`);
    expect(html).toContain('aria-label="查看说明：联网搜索计费、数据与隐私"');
    expect(html).toContain('计费、数据与隐私');
    expect(html).toContain('未启用：打开插件开关并保存后生效。');
    expect(html).not.toContain('按成功请求计费');
    expect(html).not.toContain('不会注册');
  });

  it('explains the pending key state and the enabled state after save', () => {
    const pending = renderDetail(pluginsWith(webSearchEntry({ enabled: true })));
    expect(pending).toContain('还差 API Key：填写并保存后启用。');

    const enabled = renderDetail(
      pluginsWith(webSearchEntry({ apiKey: 'sk-local', enabled: true })),
    );
    expect(enabled).toContain('已启用：保存后模型可在需要时调用联网搜索。');
    expect(enabled).toContain('value="sk-local"');
  });
});

describe('plugin registry contract', () => {
  it('registers the built-in web search and vector search plugins', () => {
    expect(PLUGIN_DEFINITIONS.map((plugin) => plugin.id)).toEqual([WEB_SEARCH_PLUGIN_ID, VECTOR_PLUGIN_ID]);
    expect(WEB_SEARCH_PLUGIN.name).toBe('联网搜索');
    expect(PLUGIN_DEFINITIONS.find((plugin) => plugin.id === VECTOR_PLUGIN_ID)?.name).toBe('向量检索');
  });

  it('toggles the switch independently of the saved key and reports effective state', () => {
    const off = webSearchEntry({ apiKey: 'sk-local', enabled: false });
    const on = WEB_SEARCH_PLUGIN.setEnabled(off, true) as ReturnType<typeof webSearchEntry>;
    expect(on).toMatchObject({ apiKey: 'sk-local', enabled: true });
    expect(WEB_SEARCH_PLUGIN.isEnabled(on)).toBe(true);
    const turnedOff = WEB_SEARCH_PLUGIN.setEnabled(on, false) as ReturnType<typeof webSearchEntry>;
    expect(turnedOff).toMatchObject({ apiKey: 'sk-local', enabled: false });

    const pending = WEB_SEARCH_PLUGIN.setEnabled(webSearchEntry({ enabled: false }), true) as ReturnType<
      typeof webSearchEntry
    >;
    expect(pending.enabled).toBe(true);
    expect(WEB_SEARCH_PLUGIN.isEnabled(pending)).toBe(false);
  });

  it('compares whitespace and normalized URLs as clean, but keeps invalid edits dirty', () => {
    const catalog = createDefaultModelCatalog(NOW);
    const baseline = pluginsWith(webSearchEntry({ apiKey: 'sk-local', enabled: true }));
    const spaced = pluginsWith(
      webSearchEntry({
        apiKey: '  sk-local  ',
        baseUrl: 'https://api.deepseek.com/v1/tools/search/',
        enabled: true,
      }),
    );
    expect(WEB_SEARCH_PLUGIN.comparable(normalizePluginSettings(spaced)[WEB_SEARCH_PLUGIN_ID])).toEqual(
      WEB_SEARCH_PLUGIN.comparable(normalizePluginSettings(baseline)[WEB_SEARCH_PLUGIN_ID]),
    );
    expect(
      isSettingsDirty(
        catalog,
        preferences,
        catalog,
        preferences,
        spaced,
        baseline,
      ),
    ).toBe(false);
    const invalid = pluginsWith(webSearchEntry({ apiKey: 'sk-local', baseUrl: 'ftp://bad', enabled: true }));
    expect(
      isSettingsDirty(
        catalog,
        preferences,
        catalog,
        preferences,
        invalid,
        baseline,
      ),
    ).toBe(true);
  });

  it('detects plugin switch, key and address changes in settings dirty checks', () => {
    const catalog = createDefaultModelCatalog(NOW);
    const args = [catalog, preferences, catalog, preferences] as const;
    expect(isSettingsDirty(...args)).toBe(false);
    expect(isSettingsDirty(...args, emptyPlugins, emptyPlugins)).toBe(false);
    const enabled = pluginsWith(webSearchEntry({ apiKey: 'sk-local', enabled: true }));
    expect(isSettingsDirty(...args, enabled, emptyPlugins)).toBe(true);
    expect(isSettingsDirty(...args, emptyPlugins, enabled)).toBe(true);
    expect(isSettingsDirty(...args, enabled, enabled)).toBe(false);
    const movedBase = pluginsWith(webSearchEntry({ baseUrl: 'https://gateway.example.com', enabled: true }));
    expect(isSettingsDirty(...args, movedBase, enabled)).toBe(true);
  });

  it('prepares normalized plugin settings and reports readable validation errors first', () => {
    const raw = pluginsWith(
      webSearchEntry({
        apiKey: '  sk-local  ',
        baseUrl: 'https://gateway.example.com/proxy/v1/tools/search/',
        enabled: true,
      }),
    );
    expect(preparePluginSettingsForSave(raw)).toEqual({
      settings: normalizePluginSettings(
        pluginsWith({
          apiKey: 'sk-local',
          baseUrl: 'https://gateway.example.com/proxy',
          enabled: true,
        }),
      ),
      error: null,
      pluginId: null,
    });

    const bad = preparePluginSettingsForSave(
      pluginsWith(webSearchEntry({ apiKey: 'sk-local', baseUrl: 'ftp://example.com', enabled: true })),
    );
    expect(bad.settings).toBeNull();
    expect(bad.pluginId).toBe(WEB_SEARCH_PLUGIN_ID);
    expect(bad.error).toContain('联网搜索');
    expect(bad.error).toContain('http');
  });

  it('normalizes loading from the repository and keeps default plugins when unconfigured', async () => {
    const repo = createMemoryRepository();
    expect(await loadPluginSettings(repo)).toEqual(emptyPlugins);
    await repo.savePluginSettings(WEB_SEARCH_PLUGIN_ID, normalizeWebSearchSettings({ apiKey: ' sk-r ', baseUrl: '', enabled: true }));
    expect(await loadPluginSettings(repo)).toEqual(
      normalizePluginSettings(
        pluginsWith({ apiKey: 'sk-r', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL, enabled: true }),
      ),
    );
  });
});
