import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { compactSessionContext } from '../src/core/compaction.js';
import {
  AUTO_COMPACT_THRESHOLD_PERCENT_OPTIONS,
  autoCompactThresholdTokens,
  CONTEXT_WINDOW_PRESET_OPTIONS,
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  estimatedCharsForTokens,
  estimateTokensFromChars,
  formatContextWindowLabel,
  kiloTokensToTokens,
  normalizeAutoCompactThresholdPercent,
  normalizeContextWindowTokens,
  tokensToKiloTokens,
} from '../src/core/context-config.js';
import {
  createDefaultModelCatalog,
  createModelProfile,
  normalizeModelCatalog,
  resolveActiveModel,
} from '../src/core/model-catalog.js';
import type { ModelCatalog } from '../src/core/model-catalog.js';
import type { StoredMessage } from '../src/core/types.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

describe('context window and compaction percentage configuration', () => {
  it('exposes K-token presets, converts K tokens, formats labels and clamps windows', () => {
    expect(CONTEXT_WINDOW_PRESET_OPTIONS.map((option) => option.label)).toEqual([
      '32K', '64K', '128K', '256K', '512K', '1M',
    ]);
    expect(CONTEXT_WINDOW_PRESET_OPTIONS.map((option) => option.tokens)).toEqual([
      32_000, 64_000, 128_000, 256_000, 512_000, 1_000_000,
    ]);
    expect(tokensToKiloTokens(128_000)).toBe(128);
    expect(tokensToKiloTokens(12_800)).toBe(12.8);
    expect(kiloTokensToTokens(12.8)).toBe(12_800);
    expect(formatContextWindowLabel(128_000)).toBe('128K');
    expect(formatContextWindowLabel(1_000_000)).toBe('1M');
    expect(formatContextWindowLabel(12_800)).toBe('12.8K');
    expect(normalizeContextWindowTokens(undefined)).toBe(DEFAULT_CONTEXT_WINDOW_TOKENS);
    expect(normalizeContextWindowTokens('bad', 64_000)).toBe(64_000);
    expect(normalizeContextWindowTokens(1_000, 64_000)).toBe(8_000);
    expect(normalizeContextWindowTokens(9_000_000)).toBe(2_000_000);
  });

  it('supports only preset percentages with 60% default and computes thresholds from window tokens', () => {
    expect([...AUTO_COMPACT_THRESHOLD_PERCENT_OPTIONS]).toEqual([50, 60, 70, 80, 90]);
    expect(normalizeAutoCompactThresholdPercent(undefined)).toBe(60);
    expect(normalizeAutoCompactThresholdPercent(65)).toBe(60);
    expect(normalizeAutoCompactThresholdPercent(90)).toBe(90);
    expect(autoCompactThresholdTokens(128_000, 60)).toBe(76_800);
    expect(autoCompactThresholdTokens(32_000, 50)).toBe(16_000);
    expect(autoCompactThresholdTokens(1_000_000, 80)).toBe(800_000);
    expect(estimateTokensFromChars(10_000)).toBe(6_000);
    expect(estimatedCharsForTokens(6_000)).toBe(10_000);
  });

  it('normalizes per-model context windows, preserves explicit values, and defaults new models to 128K', () => {
    const catalog = createDefaultModelCatalog(100);
    expect(catalog.connections[0]!.models.every((model) => model.contextWindowTokens === 128_000)).toBe(true);
    expect(resolveActiveModel(catalog)?.contextWindowTokens).toBe(128_000);

    const normalized = normalizeModelCatalog({
      connections: [
        {
          id: 'c1',
          name: '网关',
          presetId: 'custom',
          baseUrl: 'https://gateway.test/v1',
          apiKey: 'k',
          headersJson: '',
          models: [
            { id: 'm1', modelId: 'model-a', contextWindowTokens: 32_000, createdAt: 1, updatedAt: 1 },
            { id: 'm2', modelId: 'model-b', createdAt: 2, updatedAt: 2 },
            { id: 'm3', modelId: 'model-c', contextWindowTokens: 'bad', createdAt: 3, updatedAt: 3 },
          ],
        },
      ],
      activeConnectionId: 'c1',
      activeModelId: 'm2',
    }, 200, { fallbackContextWindowTokens: 64_000 });
    expect(normalized.connections[0]!.models.map((model) => model.contextWindowTokens)).toEqual([
      32_000, 64_000, 64_000,
    ]);
    expect(resolveActiveModel(normalized)?.contextWindowTokens).toBe(64_000);

    const created = createModelProfile('new-model', 1, 'default', 512_000);
    expect(created.contextWindowTokens).toBe(512_000);
    expect(createModelProfile('default-model', 1).contextWindowTokens).toBe(128_000);
  });

  it('migrates legacy global window from IndexedDB preferences to existing models that lack a window', async () => {
    const name = `novel-harness-context-migration-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await openHarnessDatabase(name);
    try {
      const rawCatalog = {
        connections: [
          {
            id: 'c1',
            name: '旧连接',
            presetId: 'custom',
            baseUrl: 'https://gateway.test/v1',
            apiKey: 'k',
            headersJson: '',
            models: [
              { id: 'm1', modelId: 'model-explicit', contextWindowTokens: 32_000, createdAt: 1, updatedAt: 1 },
              { id: 'm2', modelId: 'model-legacy', createdAt: 2, updatedAt: 2 },
            ],
            createdAt: 1,
            updatedAt: 1,
          },
        ],
        activeConnectionId: 'c1',
        activeModelId: 'm2',
      };
      await db.put('modelCatalog', { key: 'catalog', value: rawCatalog as unknown as ModelCatalog });
      await db.put('settings', {
        key: 'preferences',
        value: {
          autoCompact: true,
          autoCompactThresholdChars: 40_000,
          maxSteps: 8,
          maxRetries: 1,
          contextWindowTokens: 64_000,
        } as never,
      });
      const repo = createIdbRepository(db);
      const catalog = await repo.getModelCatalog();
      expect(catalog?.connections[0]!.models.map((model) => model.contextWindowTokens)).toEqual([32_000, 64_000]);
      expect(resolveActiveModel(catalog!)?.contextWindowTokens).toBe(64_000);
      expect(await repo.getGenerationPreferences()).toEqual({
        autoCompact: true,
        autoCompactThresholdPercent: 60,
        maxRetries: 1,
      });
    } finally {
      db.close();
      await deleteHarnessDatabase(name);
    }
  });

  it('uses percent-of-window thresholds for auto compaction', async () => {
    const settings = { baseUrl: 'https://example.test/v1', apiKey: 'test', model: 'mock', headersJson: '' };
    const seed = async () => {
      const repo = createMemoryRepository();
      const session = await repo.createSession({ mode: 'long' });
      for (let index = 0; index < 4; index += 1) {
        const message: StoredMessage = {
          id: `m${index}`,
          sessionId: session.id,
          role: index % 2 === 0 ? 'user' : 'assistant',
          parts: [{ type: 'text', text: `旧${index}`.repeat(2_500) }],
          createdAt: index + 1,
        };
        await repo.putMessage(message);
      }
      return { repo, session };
    };
    const below = await seed();
    const belowResult = await compactSessionContext({
      repo: below.repo,
      session: below.session,
      settings,
      mode: 'auto',
      contextWindowTokens: 16_000,
      thresholdPercent: 90,
      summarize: async () => '不应调用',
    });
    expect(belowResult.compacted).toBe(false);
    expect(belowResult.reason).toBe('below-threshold');

    const above = await seed();
    const aboveResult = await compactSessionContext({
      repo: above.repo,
      session: above.session,
      settings,
      mode: 'auto',
      contextWindowTokens: 16_000,
      thresholdPercent: 60,
      summarize: async () => '达到百分比的摘要',
    });
    expect(aboveResult.compacted).toBe(true);
    expect(aboveResult.summary).toBe('达到百分比的摘要');
  });
});
