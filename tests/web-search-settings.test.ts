import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { HarnessRepository } from '../src/core/repository.js';
import {
  DEFAULT_WEB_SEARCH_BASE_URL,
  isWebSearchEnabled,
  normalizeWebSearchBaseUrl,
  normalizeWebSearchSettings,
  validateWebSearchBaseUrl,
} from '../src/core/web-search-settings.js';
import { createMemoryRepository } from '../src/store/memory.js';
import { createIdbRepository, openHarnessDatabase } from '../src/store/db.js';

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
  it('defaults to an empty key and the official DeepSeek base URL', () => {
    expect(normalizeWebSearchSettings(undefined)).toEqual({
      apiKey: '',
      baseUrl: DEFAULT_WEB_SEARCH_BASE_URL,
    });
    expect(DEFAULT_WEB_SEARCH_BASE_URL).toBe('https://api.deepseek.com');
    expect(isWebSearchEnabled({ apiKey: '' })).toBe(false);
    expect(isWebSearchEnabled({ apiKey: '   ' })).toBe(false);
    expect(isWebSearchEnabled({ apiKey: ' sk-test ' })).toBe(true);
  });

  it('trims the key and normalizes base URLs including pasted tool endpoints', () => {
    expect(normalizeWebSearchSettings({ apiKey: '  sk-test  ', baseUrl: '' })).toEqual({
      apiKey: 'sk-test',
      baseUrl: DEFAULT_WEB_SEARCH_BASE_URL,
    });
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
    expect(normalizeWebSearchSettings({ apiKey: 'sk-test', baseUrl: 'ftp://bad' }).baseUrl).toBe(
      DEFAULT_WEB_SEARCH_BASE_URL,
    );
  });
});

describe.each(repoBackends())('web search settings repository ($name)', ({ make }) => {
  it('starts unconfigured and persists key and base URL independently', async () => {
    const repo = await make();
    expect(await repo.getWebSearchSettings()).toEqual({ apiKey: '', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL });
    await repo.saveWebSearchSettings({ apiKey: '  sk-local-secret  ', baseUrl: 'https://api.deepseek.com/v1/tools/search' });
    expect(await repo.getWebSearchSettings()).toEqual({ apiKey: 'sk-local-secret', baseUrl: 'https://api.deepseek.com' });
    await repo.saveWebSearchSettings({ apiKey: '', baseUrl: '' });
    expect(await repo.getWebSearchSettings()).toEqual({ apiKey: '', baseUrl: DEFAULT_WEB_SEARCH_BASE_URL });
  });

  it('does not disturb model settings or generation preferences', async () => {
    const repo = await make();
    const beforeCatalog = await repo.getModelCatalog();
    const beforePreferences = await repo.getGenerationPreferences();
    await repo.saveWebSearchSettings({ apiKey: 'sk-only-for-search', baseUrl: 'https://api.deepseek.com' });
    expect(await repo.getModelCatalog()).toEqual(beforeCatalog);
    expect(await repo.getGenerationPreferences()).toEqual(beforePreferences);
    expect((await repo.getSettings()).apiKey).toBe('');
  });
});
