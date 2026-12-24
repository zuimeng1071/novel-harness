import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  catalogFromLegacySettings,
  cloneModelCatalog,
  createConnectionFromPreset,
  createDefaultModelCatalog,
  ensureActiveModelSelection,
  isActiveModelConfigured,
  isDefaultLegacySettings,
  normalizeModelCatalog,
  resolveActiveModel,
  type ModelCatalog,
} from '../src/core/model-catalog.js';
import {
  buildModelRequestHeaders,
  fetchModelList,
  parseModelListResponse,
  testModelConnection,
} from '../src/core/model-service.js';
import { DEFAULT_PROVIDER_PRESET_ID, PROVIDER_PRESETS } from '../src/core/provider-presets.js';
import { DEFAULT_MODEL_SETTINGS } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';
import { createIdbRepository, openHarnessDatabase, deleteHarnessDatabase } from '../src/store/db.js';

describe('provider presets and catalog', () => {
  it('ships multiple quick provider templates with DeepSeek as default and no embedded secrets', () => {
    expect(PROVIDER_PRESETS).toHaveLength(11);
    expect(PROVIDER_PRESETS[0]?.id).toBe(DEFAULT_PROVIDER_PRESET_ID);
    expect(PROVIDER_PRESETS.map((preset) => preset.id)).toEqual(
      expect.arrayContaining(['deepseek', 'openai', 'openrouter', 'opencode', 'opencode-go', 'siliconflow', 'ollama', 'custom']),
    );
    expect(PROVIDER_PRESETS.find((preset) => preset.id === 'deepseek')?.baseUrl).toBe('https://api.deepseek.com/v1');
    expect(PROVIDER_PRESETS.find((preset) => preset.id === 'ollama')?.apiKeyOptional).toBe(true);
    expect(PROVIDER_PRESETS.find((preset) => preset.id === 'opencode')?.baseUrl).toBe(
      'https://opencode.ai/inference/openai/v1',
    );
    expect(PROVIDER_PRESETS.find((preset) => preset.id === 'opencode-go')?.baseUrl).toBe(
      'https://opencode.ai/inference/go/openai/v1',
    );
    expect(JSON.stringify(PROVIDER_PRESETS)).not.toMatch(/sk-[A-Za-z0-9]{10,}/);
  });

  it('creates a default connection with profiles and normalizes duplicate/empty entries', () => {
    const defaultCatalog = createDefaultModelCatalog(1000);
    expect(defaultCatalog.connections).toHaveLength(1);
    expect(defaultCatalog.connections[0]?.name).toBe('DeepSeek 官方');
    expect(defaultCatalog.connections[0]?.models.map((model) => model.modelId)).toEqual([
      'deepseek-flash',
      'deepseek-v4-pro',
    ]);
    const resolved = resolveActiveModel(defaultCatalog);
    expect(resolved?.settings.model).toBe('deepseek-flash');
    expect(resolved?.settings.baseUrl).toBe('https://api.deepseek.com/v1');
    expect(resolved?.settings.apiKey).toBe('');

    const normalized = normalizeModelCatalog({
      connections: [
        {
          id: 'dup',
          name: '  ',
          presetId: 'openai',
          baseUrl: 'https://api.openai.com/v1/',
          apiKey: '  key-value  ',
          headersJson: '{}',
          models: [
            { id: 'm1', modelId: ' gpt-a ' },
            { id: 'm1', modelId: 'gpt-a' },
            { id: 'm2', modelId: '' },
            'gpt-b',
          ],
        },
        { id: 'dup', name: '备用', baseUrl: 'https://example.test/v1', models: [] },
      ],
      activeConnectionId: 'missing',
      activeModelId: 'missing',
    });
    expect(normalized.connections).toHaveLength(2);
    expect(normalized.connections[0]?.name).toBe('OpenAI 官方');
    expect(normalized.connections[0]?.apiKey).toBe('key-value');
    expect(normalized.connections[0]?.models.map((model) => model.modelId)).toEqual(['gpt-a', 'gpt-b']);
    expect(normalized.connections[1]?.id).not.toBe('dup');
    expect(normalized.activeConnectionId).toBe(normalized.connections[0]?.id);
    expect(normalized.activeModelId).toBe(normalized.connections[0]?.models[0]?.id);
  });

  it('keeps connections and models distinct and falls back when the active pair disappears', () => {
    const first = createConnectionFromPreset('deepseek', { now: 10 });
    const second = createConnectionFromPreset('openai', { now: 10 });
    second.models.push({ id: 'openai-model', modelId: 'gpt-x', createdAt: 10, updatedAt: 10 });
    const catalog: ModelCatalog = {
      connections: [first, second],
      activeConnectionId: second.id,
      activeModelId: 'openai-model',
    };
    expect(resolveActiveModel(catalog)?.connection.name).toBe('OpenAI 官方');
    expect(resolveActiveModel(catalog)?.settings.model).toBe('gpt-x');

    const removedActive = ensureActiveModelSelection({
      ...catalog,
      connections: [{ ...second, models: [] }, first],
    });
    expect(removedActive.activeConnectionId).toBe(first.id);
    expect(removedActive.activeModelId).toBe(first.models[0]?.id);
    expect(
      resolveActiveModel({ ...catalog, activeConnectionId: first.id, activeModelId: first.models[0]!.id }),
    ).not.toBeNull();
    expect(resolveActiveModel({ ...catalog, activeModelId: 'missing' })).toBeNull();

    const copied = cloneModelCatalog(catalog);
    copied.connections[0]!.name = '改过的草稿';
    expect(catalog.connections[0]!.name).toBe('DeepSeek 官方');
  });

  it('migrates legacy flat settings only when customized, else seeds the default preset catalog', () => {
    expect(isDefaultLegacySettings(DEFAULT_MODEL_SETTINGS)).toBe(true);
    const legacy = catalogFromLegacySettings(
      {
        baseUrl: 'https://my-gateway.test/v1/chat/completions',
        apiKey: 'legacy-key',
        model: 'legacy-model',
        headersJson: '{"X-Route":"old"}',
      },
      50,
    );
    expect(legacy.connections).toHaveLength(1);
    expect(legacy.connections[0]?.presetId).toBe('custom');
    expect(legacy.connections[0]?.baseUrl).toBe('https://my-gateway.test/v1');
    expect(resolveActiveModel(legacy)?.settings).toEqual({
      baseUrl: 'https://my-gateway.test/v1',
      apiKey: 'legacy-key',
      model: 'legacy-model',
      headersJson: '{"X-Route":"old"}',
      reasoningEffort: 'default',
      cacheControl: false,
    });
  });

  it('keeps a normalized universal reasoning effort on each model and defaults invalid values', () => {
    const catalog = createDefaultModelCatalog(100);
    const first = catalog.connections[0]!.models[0]!;
    first.reasoningEffort = 'xhigh';
    expect(resolveActiveModel(catalog)?.settings.reasoningEffort).toBe('xhigh');
    const normalized = normalizeModelCatalog({
      ...catalog,
      connections: catalog.connections.map((connection) => ({
        ...connection,
        models: connection.models.map((model, index) =>
          index === 0 ? { ...model, reasoningEffort: 'turbo' } : model,
        ),
      })),
    });
    expect(normalized.connections[0]?.models.map((model) => model.reasoningEffort)).toEqual([
      'default',
      'default',
    ]);
    expect(resolveActiveModel(normalized)?.settings.reasoningEffort).toBe('default');
  });

  it('keeps the per-connection cache_control opt-in off by default and preserves it across normalization and resolution', () => {
    const catalog = createDefaultModelCatalog(100);
    expect(catalog.connections[0]?.cacheControl).toBe(false);
    expect(resolveActiveModel(catalog)?.settings.cacheControl).toBe(false);
    catalog.connections[0]!.cacheControl = true;
    expect(resolveActiveModel(catalog)?.settings.cacheControl).toBe(true);

    const normalized = normalizeModelCatalog(catalog);
    expect(normalized.connections[0]?.cacheControl).toBe(true);
    expect(cloneModelCatalog(normalized).connections[0]?.cacheControl).toBe(true);

    const legacy = normalizeModelCatalog({
      connections: [{ ...catalog.connections[0]!, cacheControl: undefined }],
    });
    expect(legacy.connections[0]?.cacheControl).toBe(false);
  });

  it('flags the active model as unconfigured when a key-required preset has an empty API key', () => {
    const deepseek = createDefaultModelCatalog(100);
    expect(isActiveModelConfigured(deepseek)).toBe(false);
    deepseek.connections[0]!.apiKey = '  sk-test  ';
    expect(isActiveModelConfigured(deepseek)).toBe(true);
    deepseek.connections[0]!.apiKey = '   ';
    expect(isActiveModelConfigured(deepseek)).toBe(false);

    const local = createConnectionFromPreset('ollama', { now: 10 });
    local.models.push({ id: 'local-model', modelId: 'qwen3', createdAt: 10, updatedAt: 10 });
    expect(
      isActiveModelConfigured({ connections: [local], activeConnectionId: local.id, activeModelId: 'local-model' }),
    ).toBe(true);
    expect(
      isActiveModelConfigured({ connections: [local], activeConnectionId: local.id, activeModelId: null }),
    ).toBe(false);
  });
});

describe('model catalog persistence', () => {
  it('persists connections/models/active pair in memory and IndexedDB', async () => {
    const catalog = createDefaultModelCatalog(100);
    catalog.connections[0]!.apiKey = 'secret';
    catalog.connections[0]!.cacheControl = true;
    catalog.connections[0]!.models.push({
      id: 'extra-model',
      modelId: 'deepseek-extra',
      createdAt: 1,
      updatedAt: 1,
    });
    catalog.activeModelId = 'extra-model';

    const memory = createMemoryRepository();
    expect(await memory.getModelCatalog()).toBeNull();
    await memory.saveModelCatalog(catalog);
    const storedMemory = await memory.getModelCatalog();
    expect(storedMemory?.connections[0]?.apiKey).toBe('secret');
    expect(storedMemory?.connections[0]?.cacheControl).toBe(true);
    expect(storedMemory?.activeModelId).toBe('extra-model');

    const name = `novel-harness-catalog-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await openHarnessDatabase(name);
    try {
      const repo = createIdbRepository(db);
      expect(await repo.getModelCatalog()).toBeNull();
      await repo.saveModelCatalog(catalog);
      const stored = await repo.getModelCatalog();
      expect(stored?.connections).toHaveLength(1);
      expect(stored?.connections[0]?.cacheControl).toBe(true);
      expect(stored?.connections[0]?.models.map((model) => model.modelId)).toEqual([
        'deepseek-flash',
        'deepseek-v4-pro',
        'deepseek-extra',
      ]);
      expect(stored?.activeModelId).toBe('extra-model');
    } finally {
      db.close();
      await deleteHarnessDatabase(name);
    }
  });
});

describe('model connection service', () => {
  const config = {
    baseUrl: 'https://gateway.test/v1/',
    apiKey: 'test-key',
    headersJson: '{"X-Route":"novel"}',
  };

  it('builds auth/custom headers and parses/sorts model lists', async () => {
    const headers = buildModelRequestHeaders(config);
    expect(headers.Authorization).toBe('Bearer test-key');
    expect(headers['X-Route']).toBe('novel');
    expect(headers.Accept).toBe('application/json');
    const override = buildModelRequestHeaders({
      ...config,
      headersJson: '{"authorization":"Custom token","accept":"application/json"}',
    });
    expect(override.authorization).toBe('Custom token');
    expect(override.Authorization).toBeUndefined();

    expect(parseModelListResponse(JSON.stringify({ data: [{ id: 'b' }, { id: 'a' }, { id: 'b' }] }))).toEqual(['a', 'b']);
    expect(() => parseModelListResponse('not json')).toThrow('不是合法 JSON');

    let captured: { url: string; headers: Record<string, string>; method: string } | null = null;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), method: init?.method ?? '', headers: init?.headers as Record<string, string> };
      return new Response(JSON.stringify({ object: 'list', data: [{ id: 'z-model' }, { id: 'a-model' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    const result = await fetchModelList(config, { fetchImpl, timeoutMs: 2000 });
    expect(result.models).toEqual(['a-model', 'z-model']);
    expect(captured).not.toBeNull();
    expect(captured!.url).toBe('https://gateway.test/v1/models');
    expect(captured!.method).toBe('GET');
    expect(captured!.headers.Authorization).toBe('Bearer test-key');
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('tests through /models when available and reports model count', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ data: [{ id: 'm2' }, { id: 'm1' }] }), { status: 200 })) as typeof fetch;
    const result = await testModelConnection(config, { fetchImpl });
    expect(result.ok).toBe(true);
    expect(result.method).toBe('models');
    expect(result.modelCount).toBe(2);
    expect(result.models).toEqual(['m1', 'm2']);
    expect(result.message).toContain('连接成功');
    expect(result.message).toContain('2 个模型');
  });

  it('falls back to a minimal chat request only when /models is unsupported and a model is given', async () => {
    let calls = 0;
    let chatBody: Record<string, unknown> | null = null;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      if (String(input).endsWith('/models')) {
        return new Response(JSON.stringify({ error: { message: 'not found' } }), { status: 404 });
      }
      chatBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), { status: 200 });
    }) as typeof fetch;
    const result = await testModelConnection(config, { modelId: 'writer-model', fetchImpl });
    expect(result.ok).toBe(true);
    expect(result.method).toBe('chat');
    expect(calls).toBe(2);
    expect(result.message).toContain('writer-model');
    expect(chatBody).not.toBeNull();
    expect(chatBody!.model).toBe('writer-model');
    expect(chatBody!.stream).toBe(false);
    expect('temperature' in chatBody!).toBe(false);

    calls = 0;
    const noModel = await testModelConnection(config, { fetchImpl });
    expect(noModel.ok).toBe(false);
    expect(noModel.method).toBe('none');
    expect(calls).toBe(1);
    expect(noModel.message).toContain('先填写或添加一个模型');
  });

  it('maps native-bridge HTTP rejection to a friendly error and still allows chat fallback', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      if (calls === 1) throw new Error('HTTP 404：{"error":{"message":"not found"}}');
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), { status: 200 });
    }) as typeof fetch;
    const result = await testModelConnection(config, { modelId: 'native-model', fetchImpl });
    expect(result.ok).toBe(true);
    expect(result.method).toBe('chat');
    expect(calls).toBe(2);
  });

  it('does not hide 401 errors behind chat fallback', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ error: { message: 'invalid key' } }), { status: 401 });
    }) as typeof fetch;
    const result = await testModelConnection(config, { modelId: 'writer-model', fetchImpl });
    expect(result.ok).toBe(false);
    expect(result.method).toBe('none');
    expect(result.message).toContain('HTTP 401');
    expect(result.message).toContain('API Key');
    expect(calls).toBe(1);
  });

  it('surfaces fetch/network failures and malformed model lists', async () => {
    const badJson = (async () => new Response('<html>gateway</html>', { status: 200 })) as typeof fetch;
    const result = await testModelConnection(config, { fetchImpl: badJson });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('不是合法 JSON');
    await expect(testModelConnection(config, { fetchImpl: badJson, modelId: 'm' })).resolves.toMatchObject({ ok: false });

    const network = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const offline = await testModelConnection(config, { fetchImpl: network });
    expect(offline.ok).toBe(false);
    expect(offline.message).toContain('无法连接到网关');
    expect(offline.message).not.toContain('test-key');
  });
});
