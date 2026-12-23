import { describe, expect, it } from 'vitest';
import { runAgentTurn } from '../src/core/agent.js';
import { buildTurnTelemetry, formatCompactTokens, formatRate, formatTps, summarizeSessionUsage } from '../src/core/usage.js';
import type { ModelSettings, StoredMessage, TurnUsageTelemetry } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

const encoder = new TextEncoder();

function usageChunk(usage: Record<string, unknown>): Record<string, unknown> {
  return { id: 'chatcmpl-usage', object: 'chat.completion.chunk', created: 1, model: 'mock-model', choices: [], usage };
}

function chunk(delta: Record<string, unknown>, finish: string | null = null): Record<string, unknown> {
  return {
    id: 'chatcmpl-usage',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function plainStream(text: string, usage: Record<string, unknown>): Response {
  const events = [
    chunk({ role: 'assistant', content: text.slice(0, 4) }),
    chunk({ content: text.slice(4) }),
    chunk({}, 'stop'),
    usageChunk(usage),
  ];
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const settings: ModelSettings = {
  baseUrl: 'https://gateway.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '',
};

function stored(
  id: string,
  role: 'user' | 'assistant',
  text: string,
  createdAt: number,
  extra: Partial<StoredMessage> = {},
): StoredMessage {
  return {
    id,
    sessionId: 'session-1',
    role,
    parts: [{ type: 'text', text }],
    createdAt,
    ...extra,
  };
}

const usageOne: TurnUsageTelemetry = {
  inputTokens: 2200,
  outputTokens: 160,
  totalTokens: 2360,
  cachedInputTokens: 1200,
  reasoningTokens: 30,
  steps: 2,
  responseTimeMs: 3000,
  tps: 53.3,
  contextTokens: 1400,
};

describe('usage telemetry helpers', () => {
  it('aggregates multi-step tokens, cached reads, reasoning, timing and final context size', () => {
    const telemetry = buildTurnTelemetry([
      {
        usage: {
          inputTokens: 1000,
          outputTokens: 60,
          totalTokens: 1060,
          inputTokenDetails: { cacheReadTokens: 400 },
          outputTokenDetails: { reasoningTokens: 10 },
        },
        performance: { responseTimeMs: 1000 },
      },
      {
        usage: {
          inputTokens: 1200,
          outputTokens: 100,
          totalTokens: 1300,
          raw: {
            prompt_cache_hit_tokens: 800,
            completion_tokens_details: { reasoning_tokens: 20 },
          },
        },
        performance: { stepTimeMs: 2000 },
      },
    ]);
    expect(telemetry).toEqual({
      inputTokens: 2200,
      outputTokens: 160,
      totalTokens: 2360,
      cachedInputTokens: 1200,
      reasoningTokens: 30,
      steps: 2,
      responseTimeMs: 3000,
      tps: 53.3,
      contextTokens: 1300,
      peakContextTokens: 1300,
    });
    expect(buildTurnTelemetry([])).toBeNull();
    expect(buildTurnTelemetry([{ usage: {}, performance: {} }])?.tps).toBeNull();
  });

  it('saves real streaming usage on the assistant message and requests usage chunks', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    let requestBody: Record<string, unknown> = {};
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return plainStream('收到，下面是一个简短的写作方向。', {
        prompt_tokens: 1000,
        completion_tokens: 50,
        total_tokens: 1050,
        prompt_tokens_details: { cached_tokens: 600 },
        completion_tokens_details: { reasoning_tokens: 15 },
      });
    }) as typeof fetch;

    const result = await runAgentTurn({ repo, session, userText: '给个方向', settings, fetchImpl });
    expect(result.error).toBeNull();
    expect(requestBody.stream_options).toEqual({ include_usage: true });
    const stored = (await repo.listMessages(session.id)).at(-1)!;
    const usage = stored.metadata?.usage;
    expect(usage).toMatchObject({
      inputTokens: 1000,
      outputTokens: 50,
      totalTokens: 1050,
      cachedInputTokens: 600,
      reasoningTokens: 15,
      steps: 1,
      contextTokens: 1050,
    });
    expect(usage?.responseTimeMs).toBeGreaterThanOrEqual(0);
  });
});

describe('session usage summary', () => {
  it('sums reported usage across the session and uses latest tps/context', () => {
    const messages: StoredMessage[] = [
      stored('u1', 'user', '写第一章', 1),
      stored('a1', 'assistant', '第一章已保存。', 2, {
        metadata: { status: 'done', usage: usageOne },
      }),
      stored('u2', 'user', '再短一点', 3),
      stored('a2', 'assistant', '已缩短。', 4, {
        metadata: {
          status: 'done',
          usage: {
            inputTokens: 1000,
            outputTokens: 100,
            totalTokens: 1100,
            cachedInputTokens: 300,
            reasoningTokens: 0,
            steps: 1,
            responseTimeMs: 3000,
            tps: 33.3,
            contextTokens: 1100,
          },
        },
      }),
      // 压缩提示不是用户轮次也不是助手步骤。
      stored('notice', 'assistant', '上下文已压缩', 5, {
        metadata: { compactionNotice: true },
      }),
    ];
    const summary = summarizeSessionUsage(messages, {
      contextWindowTokens: 128_000,
      contextCutoffMessageId: 'u1',
      contextSummary: '旧摘要',
    });
    expect(summary).toMatchObject({
      turns: 2,
      steps: 3,
      inputTokens: 3200,
      outputTokens: 260,
      totalTokens: 3460,
      cachedInputTokens: 1500,
      cacheHitRate: 46.9,
      tps: 33.3,
      contextTokens: 1100,
      contextWindowTokens: 128_000,
      contextPercent: 1,
      contextEstimated: false,
      hasReportedUsage: true,
    });
  });

  it('falls back to character estimates for legacy messages without token usage', () => {
    const longText = '雨'.repeat(300);
    const summary = summarizeSessionUsage(
      [
        stored('u1', 'user', longText, 1),
        stored('a1', 'assistant', longText, 2, { metadata: { status: 'done' } }),
        stored('err', 'assistant', '失败', 3, { metadata: { status: 'error' } }),
      ],
      { contextWindowTokens: 100, contextSummary: '前情' },
    );
    expect(summary.turns).toBe(1);
    expect(summary.steps).toBe(1);
    expect(summary.totalTokens).toBe(0);
    expect(summary.cacheHitRate).toBeNull();
    expect(summary.tps).toBeNull();
    expect(summary.hasReportedUsage).toBe(false);
    expect(summary.contextEstimated).toBe(true);
    expect(summary.contextTokens).toBeGreaterThan(300);
    expect(summary.contextPercent).toBe(100);
  });

  it('formats compact token counts, cache rates and speeds for the status bar', () => {
    expect(formatCompactTokens(0)).toBe('0');
    expect(formatCompactTokens(999)).toBe('999');
    expect(formatCompactTokens(1000)).toBe('1k');
    expect(formatCompactTokens(1234)).toBe('1.2k');
    expect(formatCompactTokens(12_345)).toBe('12.3k');
    expect(formatCompactTokens(123_456)).toBe('123k');
    expect(formatCompactTokens(1_234_567)).toBe('1.2M');
    expect(formatRate(null)).toBe('—');
    expect(formatRate(46.9)).toBe('46.9%');
    expect(formatRate(50)).toBe('50%');
    expect(formatTps(null)).toBe('—');
    expect(formatTps(12.34)).toBe('12.3');
    expect(formatTps(120)).toBe('120');
  });
});
