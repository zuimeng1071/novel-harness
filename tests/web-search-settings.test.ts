import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { HarnessRepository } from '../src/core/repository.js';
import {
  DEFAULT_WEB_SEARCH_BASE_URL,
  isWebSearchEnabled,
  normalizeWebSearchBaseUrl,
  normalizeWebSearchSettings,
  validateWebSearchBaseUrl,
  WEB_SEARCH_PLUGIN_ID,
} from '../src/core/web-search-settings.js';
import { createIdbRepository, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

function repoBackends(): Array<{ name: string; make: () => Promise<HarnessRepository> }> {
  let counter = 0;
  return [
    { name: 'memory', make: async () => createMemoryRepository() },
    {
      name: 'indexeddb',
      make: async () => {
        counter += 1;
        const db = await openHarnessDatabase(`novel-harness-web-search-settings-${counter}`);
        return createIdbRepository(db);
      },
    },
  ];
}

describe('web search settings normalization', () => {
  it('defaults to a disabled plugin with an empty key and the official DeepSeek base URL', () => {
    expect(normalizeWebSearchSettings(undefined)).toEqual({
      apiKey: '',
      baseUrl: DEFAULT_WEB_SEARCH_BASE_URL,
      enabled: false,
    });
    expect(DEFAULT_WEB_SEARCH_BASE_URL).toBe('https://api.deepseek.com');
  });

  it('enables only when the plugin switch is on and the key is non-empty', () => {
    expect(isWebSearchEnabled(undefined)).toBe(false);
    expect(isWebSearchEnabled({ apiKey: '', enabled: true })).toBe(false);
    expect(isWebSearchEnabled({ apiKey: '   ', enabled: true })).toBe(false);
    expect(isWebSearchEnabled({ apiKey: ' sk-test ', enabled: false })).toBe(false);
    expect(isWebSearchEnabled({ apiKey: ' sk-test ', enabled: true })).toBe(true);
  });

  it('infers the switch from the key for legacy data and forces empty keys off', () => {
    expect(normalizeWebSearchSettings({ apiKey: 'sk-legacy', baseUrl: '' })).toEqual({
      apiKey: 'sk-legacy',
      baseUrl: DEFAULT_WEB_SEARCH_BASE_URL,
      enabled: true,
    });
    expect(normalizeWebSearchSettings({ apiKey: '', baseUrl: '' }).enabled).toBe(false);
    expect(
      normalizeWebSearchSettings({ apiKey: 'sk-test', baseUrl: '', enabled: false }).enabled,
    ).toBe(false);
    expect(
      normalizeWebSearchSettings({ apiKey: '  sk-test  ', baseUrl: '', enabled: true }),
    ).toEqual({
      apiKey: 'sk-test',
      baseUrl: DEFAULT_WEB_SEARCH_BASE_URL,
      enabled: true,
    });
    expect(
      normalizeWebSearchSettings({ apiKey: '   ', baseUrl: '', enabled: true }).enabled,
    ).toBe(false);
  });

  it('trims the key and normalizes base URLs including pasted tool endpoints', () => {
    const cases: Array<[string, string]> = [
      ['https://api.deepseek.com/', 'https://api.deepseek.com'],
      ['https://api.deepseek.com/v1/tools', 'https://api.deepseek.com'],
      ['https://api.deepseek.com/v1/tools/search', 'https://api.deepseek.com'],
      ['https://api.deepseek.com/v1/tools/fetch', 'https://api.deepseek.com'],
      ['https://gateway.example.com/deepseek/v1/tools/search/', 'https://gateway.example.com/deepseek'],
      ['https://gateway.example.com/base', 'https://gateway.example.com/base'],
      ['http://127.0.0.1:8787', 'http://127.0.0.1:8787'],
    ];
    for (const [input, expected] of cases) {
      expect(normalizeWebSearchBaseUrl(input)).toBe(expected);
    }
  });

  it('rejects invalid, non-http(s) and credential-bearing URLs with readable messages', () => {
    expect(validateWebSearchBaseUrl('')).toBeNull();
    expect(validateWebSearchBaseUrl('https://api.deepseek.com')).toBeNull();
    expect(validateWebSearchBaseUrl('ftp://example.com')).toContain('http');
    expect(validateWebSearchBaseUrl('not a url')).toContain('完整地址');
    expect(validateWebSearchBaseUrl('https://user:pass@example.com')).toContain('账号');
    expect(() => normalizeWebSearchBaseUrl('javascript:alert(1)')).toThrow();
    expect(
      normalizeWebSearchSettings({ apiKey: 'sk-test', baseUrl: 'ftp://bad', enabled: true }).baseUrl,
    ).toBe(DEFAULT_WEB_SEARCH_BASE_URL);
  });
});

describe.each(repoBackends())('plugin settings repository ($name)', ({ make }) => {
  it('starts unconfigured and persists the web search config under its plugin id', async () => {
    const repo = await make();
    expect(await repo.getPluginSettings(WEB_SEARCH_PLUGIN_ID)).toBeNull();
    const saved = normalizeWebSearchSettings({
      apiKey: '  sk-local-secret  ',
      baseUrl: 'https://api.deepseek.com/v1/tools/search',
      enabled: true,
    });
    await repo.savePluginSettings(WEB_SEARCH_PLUGIN_ID, saved);
    expect(await repo.getPluginSettings(WEB_SEARCH_PLUGIN_ID)).toEqual({
      apiKey: 'sk-local-secret',
      baseUrl: 'https://api.deepseek.com',
      enabled: true,
    });
    await repo.savePluginSettings(WEB_SEARCH_PLUGIN_ID, { ...saved, enabled: false });
    expect(await repo.getPluginSettings(WEB_SEARCH_PLUGIN_ID)).toMatchObject({
      apiKey: 'sk-local-secret',
      enabled: false,
    });
    await repo.savePluginSettings(WEB_SEARCH_PLUGIN_ID, normalizeWebSearchSettings({ apiKey: '', baseUrl: '' }));
    expect(await repo.getPluginSettings(WEB_SEARCH_PLUGIN_ID)).toEqual({
      apiKey: '',
      baseUrl: DEFAULT_WEB_SEARCH_BASE_URL,
      enabled: false,
    });
  });

  it('isolates plugin configurations from each other and from model settings', async () => {
    const repo = await make();
    const beforeCatalog = await repo.getModelCatalog();
    const beforePreferences = await repo.getGenerationPreferences();
    await repo.savePluginSettings(WEB_SEARCH_PLUGIN_ID, {
      apiKey: 'sk-only-for-search',
      baseUrl: 'https://api.deepseek.com',
      enabled: true,
    });
    await repo.savePluginSettings('vector-search', { index: 'local' });
    expect(await repo.getPluginSettings('vector-search')).toEqual({ index: 'local' });
    expect(await repo.getPluginSettings('unknown-plugin')).toBeNull();
    expect(await repo.getModelCatalog()).toEqual(beforeCatalog);
    expect(await repo.getGenerationPreferences()).toEqual(beforePreferences);
    expect((await repo.getSettings()).apiKey).toBe('');
  });
});

describe('legacy web search storage compatibility', () => {
  it('reads a legacy memory seed through the plugin API and infers enabled state', async () => {
    const repo = createMemoryRepository({
      webSearch: { apiKey: 'sk-legacy', baseUrl: 'https://gateway.example.com' },
    });
    expect(await repo.getPluginSettings(WEB_SEARCH_PLUGIN_ID)).toEqual({
      apiKey: 'sk-legacy',
      baseUrl: 'https://gateway.example.com',
      enabled: true,
    });
  });

  it('falls back to the old IndexedDB webSearch key until the plugin key is saved', async () => {
    const db = await openHarnessDatabase('novel-harness-web-search-legacy');
    await db.put('settings', {
      key: 'webSearch',
      value: { apiKey: 'sk-legacy', baseUrl: 'https://gateway.example.com' },
    });
    const repo = createIdbRepository(db);
    expect(await repo.getPluginSettings(WEB_SEARCH_PLUGIN_ID)).toEqual({
      apiKey: 'sk-legacy',
      baseUrl: 'https://gateway.example.com',
    });
    expect(normalizeWebSearchSettings(await repo.getPluginSettings(WEB_SEARCH_PLUGIN_ID)).enabled).toBe(true);

    await repo.savePluginSettings(WEB_SEARCH_PLUGIN_ID, {
      apiKey: 'sk-new',
      baseUrl: DEFAULT_WEB_SEARCH_BASE_URL,
      enabled: false,
    });
    expect(await repo.getPluginSettings(WEB_SEARCH_PLUGIN_ID)).toEqual({
      apiKey: 'sk-new',
      baseUrl: DEFAULT_WEB_SEARCH_BASE_URL,
      enabled: false,
    });
  });
});
