import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { streamText } from 'ai';
import { runAgentTurn } from '../src/core/agent.js';
import { createHarnessModel } from '../src/core/model-http.js';
import {
  DEFAULT_GENERATION_PREFERENCES,
  normalizeGenerationPreferences,
  validateGenerationPreferences,
  type GenerationPreferences,
} from '../src/core/preferences.js';
import {
  applyReasoningToBody,
  normalizeReasoningEffort,
  REASONING_EFFORTS,
  REASONING_EFFORT_LABELS,
  REASONING_EFFORT_OPTIONS,
  reasoningWireFor,
} from '../src/core/reasoning.js';
import type { ModelSettings } from '../src/core/types.js';
import {
  createIdbRepository,
  deleteHarnessDatabase,
  openHarnessDatabase,
} from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

const encoder = new TextEncoder();

function chunk(delta: Record<string, unknown>, finish: string | null = null): Record<string, unknown> {
  return {
    id: 'chatcmpl-reasoning',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function sseResponse(events: ReadonlyArray<Record<string, unknown>>): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function plainStream(text: string): Response {
  return sseResponse([
    chunk({ role: 'assistant', content: text }),
    chunk({}, 'stop'),
    {
      id: 'chatcmpl-reasoning',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'mock-model',
      choices: [],
      usage: { prompt_tokens: 120, completion_tokens: 20, total_tokens: 140 },
    },
  ]);
}

const baseSettings: ModelSettings = {
  baseUrl: 'https://gateway.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '',
};

describe('universal reasoning effort', () => {
  it('exposes the DSH-style superset with labels for every enum value', () => {
    expect(REASONING_EFFORTS).toEqual([
      'default',
      'off',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ]);
    expect(REASONING_EFFORT_OPTIONS.map((option) => option.value)).toEqual([...REASONING_EFFORTS]);
    for (const effort of REASONING_EFFORTS) expect(REASONING_EFFORT_LABELS[effort]).not.toBe('');
    expect(normalizeReasoningEffort('xhigh')).toBe('xhigh');
    expect(normalizeReasoningEffort('turbo')).toBe('default');
    expect(normalizeReasoningEffort(undefined)).toBe('default');
  });

  it('maps the same universal levels to each compatible wire protocol', () => {
    const deepseek = 'https://api.deepseek.com/v1/';
    expect(reasoningWireFor(deepseek, 'default')).toBeNull();
    expect(reasoningWireFor('https://gateway.test/v1', 'default')).toBeNull();
    expect(reasoningWireFor(deepseek, 'off')).toEqual({ thinking: { type: 'disabled' } });
    expect(reasoningWireFor(deepseek, 'minimal')).toEqual({ thinking: { type: 'enabled' }, reasoning_effort: 'low' });
    expect(reasoningWireFor(deepseek, 'low')).toEqual({ thinking: { type: 'enabled' }, reasoning_effort: 'low' });
    expect(reasoningWireFor(deepseek, 'medium')).toEqual({ thinking: { type: 'enabled' }, reasoning_effort: 'high' });
    expect(reasoningWireFor(deepseek, 'high')).toEqual({ thinking: { type: 'enabled' }, reasoning_effort: 'high' });
    expect(reasoningWireFor(deepseek, 'xhigh')).toEqual({ thinking: { type: 'enabled' }, reasoning_effort: 'high' });
    expect(reasoningWireFor(deepseek, 'max')).toEqual({ thinking: { type: 'enabled' }, reasoning_effort: 'max' });

    const gateway = 'http://127.0.0.1:11434/v1';
    expect(reasoningWireFor(gateway, 'off')).toEqual({ reasoning_effort: 'none' });
    for (const effort of ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const) {
      expect(reasoningWireFor(gateway, effort)).toEqual({ reasoning_effort: effort });
    }
    expect(applyReasoningToBody({ model: 'm', stream: true }, deepseek, 'off')).toEqual({
      model: 'm',
      stream: true,
      thinking: { type: 'disabled' },
    });
    const cleaned = applyReasoningToBody({ model: 'm', thinking: { type: 'enabled' }, reasoning_effort: 'max' }, deepseek, 'off');
    expect(cleaned.thinking).toEqual({ type: 'disabled' });
    expect('reasoning_effort' in cleaned).toBe(false);
    expect(applyReasoningToBody({ model: 'm', temperature: 0.7 }, gateway, 'default')).toEqual({
      model: 'm',
      temperature: 0.7,
    });
  });

  async function requestBodyFor(overrides: Partial<ModelSettings>): Promise<Record<string, unknown>> {
    let body: Record<string, unknown> = {};
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return plainStream('好的。');
    }) as typeof fetch;
    const model = createHarnessModel({ ...baseSettings, ...overrides }, fetchImpl);
    const result = streamText({ model, prompt: '你好', maxRetries: 0 });
    expect(await result.text).toBe('好的。');
    return body;
  }

  it('omits reasoning fields on default and sends the mapped fields during real model calls', async () => {
    const defaultBody = await requestBodyFor({ reasoningEffort: 'default' });
    expect('reasoning_effort' in defaultBody).toBe(false);
    expect('thinking' in defaultBody).toBe(false);
    expect('temperature' in defaultBody).toBe(false);

    const gatewayHigh = await requestBodyFor({ reasoningEffort: 'high', baseUrl: 'https://gateway.test/v1' });
    expect(gatewayHigh.reasoning_effort).toBe('high');
    expect('thinking' in gatewayHigh).toBe(false);

    const gatewayOff = await requestBodyFor({ reasoningEffort: 'off', baseUrl: 'https://gateway.test/v1' });
    expect(gatewayOff.reasoning_effort).toBe('none');

    const deepseekHigh = await requestBodyFor({
      reasoningEffort: 'xhigh',
      baseUrl: 'https://api.deepseek.com/v1',
    });
    expect(deepseekHigh.thinking).toEqual({ type: 'enabled' });
    expect(deepseekHigh.reasoning_effort).toBe('high');

    const deepseekOff = await requestBodyFor({
      reasoningEffort: 'off',
      baseUrl: 'https://api.deepseek.com/v1',
    });
    expect(deepseekOff.thinking).toEqual({ type: 'disabled' });
    expect('reasoning_effort' in deepseekOff).toBe(false);
  });
});

describe('generation preferences', () => {
  it('normalizes missing/invalid fields to defaults and clamps numeric ranges', () => {
    expect(normalizeGenerationPreferences(undefined)).toEqual(DEFAULT_GENERATION_PREFERENCES);
    expect(
      normalizeGenerationPreferences({
        autoCompact: false,
        autoCompactThresholdPercent: 70,
        autoCompactThresholdChars: 999_999,
        maxSteps: 99,
        maxRetries: -3,
        contextWindowTokens: 'not-a-number',
      }),
    ).toEqual({
      autoCompact: false,
      autoCompactThresholdPercent: 70,
      maxRetries: 0,
    });
    // 旧版只存了字符阈值/全局窗口/步骤上限的偏好：新字段回退默认 60%，旧字段不再生效。
    expect(
      normalizeGenerationPreferences({ autoCompactThresholdChars: 31_337.6, contextWindowTokens: 64_000, maxSteps: 3 }),
    ).toEqual({
      autoCompact: true,
      autoCompactThresholdPercent: 60,
      maxRetries: 2,
    });
    expect(normalizeGenerationPreferences({ autoCompactThresholdPercent: 65 }).autoCompactThresholdPercent).toBe(60);
    expect(normalizeGenerationPreferences({ autoCompactThresholdPercent: 90 }).autoCompactThresholdPercent).toBe(90);
  });

  it('validates user-entered values before saving', () => {
    expect(validateGenerationPreferences(DEFAULT_GENERATION_PREFERENCES)).toBeNull();
    expect(validateGenerationPreferences({ ...DEFAULT_GENERATION_PREFERENCES, autoCompactThresholdPercent: 65 })).toContain(
      '自动压缩阈值',
    );
    expect(validateGenerationPreferences({ ...DEFAULT_GENERATION_PREFERENCES, autoCompactThresholdPercent: 45 })).toContain(
      '自动压缩阈值',
    );
    expect(validateGenerationPreferences({ ...DEFAULT_GENERATION_PREFERENCES, autoCompactThresholdPercent: 60.5 })).toContain(
      '自动压缩阈值',
    );
    expect(validateGenerationPreferences({ ...DEFAULT_GENERATION_PREFERENCES, maxRetries: 5 })).toContain('自动重试次数');
    expect(validateGenerationPreferences({ ...DEFAULT_GENERATION_PREFERENCES, maxRetries: 1.5 })).toContain('自动重试次数');
  });

  it('persists preferences in memory and IndexedDB, resetting to defaults when absent', async () => {
    const custom: GenerationPreferences = {
      autoCompact: false,
      autoCompactThresholdPercent: 70,
      maxRetries: 1,
    };
    const memory = createMemoryRepository();
    expect(await memory.getGenerationPreferences()).toEqual(DEFAULT_GENERATION_PREFERENCES);
    await memory.saveGenerationPreferences(custom);
    expect(await memory.getGenerationPreferences()).toEqual(custom);
    memory.reset();
    expect(await memory.getGenerationPreferences()).toEqual(DEFAULT_GENERATION_PREFERENCES);

    const name = `novel-harness-preferences-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await openHarnessDatabase(name);
    try {
      const repo = createIdbRepository(db);
      expect(await repo.getGenerationPreferences()).toEqual(DEFAULT_GENERATION_PREFERENCES);
      await repo.saveGenerationPreferences(custom);
      expect(await repo.getGenerationPreferences()).toEqual(custom);
    } finally {
      db.close();
      await deleteHarnessDatabase(name);
    }
  });

  it('keeps calling tools beyond the old eight-step limit until the model finishes naturally', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '杂役剑式' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const toolCallEvents = [
      chunk({
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            index: 0,
            id: 'call_write_chapter',
            type: 'function',
            function: {
              name: 'write_chapter',
              arguments: JSON.stringify({ chapterNo: 1, title: '一只碗', content: '天刚亮，林青挑满了水。' }),
            },
          },
        ],
      }),
      chunk({}, 'tool_calls'),
    ];
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return calls <= 10 ? sseResponse(toolCallEvents) : plainStream('这一轮自然结束。');
    }) as typeof fetch;
    const result = await runAgentTurn({
      repo,
      session,
      userText: '写第一章',
      settings: baseSettings,
      fetchImpl,
      preferences: { maxRetries: 0 },
    });
    expect(result.error).toBeNull();
    expect(calls).toBe(11);
    const messages = await repo.listMessages(session.id);
    expect(messages.at(-1)?.metadata?.usage?.steps).toBe(11);
    expect((await repo.listDocuments(work.id)).map((doc) => doc.path)).toContain('chapters/001-一只碗.md');
  });

  it('honors maxRetries=0 without waiting or replaying', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ error: { message: 'mock overloaded' } }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    const result = await runAgentTurn({
      repo,
      session,
      userText: '写一段',
      settings: baseSettings,
      fetchImpl,
      preferences: { maxRetries: 0 },
    });
    expect(calls).toBe(1);
    expect(result.error).not.toBeNull();
  });

  it('uses autoCompact and the configured threshold in the agent loop', async () => {
    async function seedLongHistory(repo: ReturnType<typeof createMemoryRepository>, sessionId: string): Promise<void> {
      for (let index = 0; index < 8; index += 1) {
        await repo.putMessage({
          id: `h${index}`,
          sessionId,
          role: index % 2 === 0 ? 'user' : 'assistant',
          parts: [{ type: 'text', text: `旧${index}`.repeat(2_500) }],
          createdAt: index + 1,
        });
      }
    }
    const repoOff = createMemoryRepository();
    const sessionOff = await repoOff.createSession({ mode: null });
    await seedLongHistory(repoOff, sessionOff.id);
    let offSummaries = 0;
    const offResult = await runAgentTurn({
      repo: repoOff,
      session: sessionOff,
      userText: '继续写',
      settings: baseSettings,
      contextWindowTokens: 32_000,
      fetchImpl: (async () => plainStream('收到。')) as typeof fetch,
      preferences: { autoCompact: false, autoCompactThresholdPercent: 60, maxRetries: 0 },
      summarize: async () => {
        offSummaries += 1;
        return '不应使用';
      },
    });
    expect(offResult.error).toBeNull();
    expect(offSummaries).toBe(0);
    expect((await repoOff.getSession(sessionOff.id))?.contextSummary).toBeUndefined();

    const repoOn = createMemoryRepository();
    const sessionOn = await repoOn.createSession({ mode: null });
    await seedLongHistory(repoOn, sessionOn.id);
    let onSummaries = 0;
    const onResult = await runAgentTurn({
      repo: repoOn,
      session: sessionOn,
      userText: '继续写',
      settings: baseSettings,
      contextWindowTokens: 32_000,
      fetchImpl: (async () => plainStream('收到。')) as typeof fetch,
      preferences: { autoCompact: true, autoCompactThresholdPercent: 60, maxRetries: 0 },
      summarize: async () => {
        onSummaries += 1;
        return '旧对话摘要';
      },
    });
    expect(onResult.error).toBeNull();
    expect(onSummaries).toBeGreaterThan(1);
    expect((await repoOn.getSession(sessionOn.id))?.contextSummary).toBe('旧对话摘要');
  });
});
