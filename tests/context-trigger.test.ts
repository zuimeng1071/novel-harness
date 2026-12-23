import { describe, expect, it } from 'vitest';
import { runAgentTurn } from '../src/core/agent.js';
import { reportedContextUsage } from '../src/core/history.js';
import type { ModelSettings, StoredMessage, TurnUsageTelemetry } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

const encoder = new TextEncoder();
const settings: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '',
};

function sse(events: unknown[], usage?: Record<string, unknown>): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      if (usage !== undefined) {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ id: 'chatcmpl-trigger', object: 'chat.completion.chunk', created: 1, model: 'mock-model', choices: [], usage })}\n\n`,
          ),
        );
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function textStream(text: string, usage: Record<string, unknown>): Response {
  const chunk = (delta: Record<string, unknown>, finish: string | null = null): Record<string, unknown> => ({
    id: 'chatcmpl-trigger',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  return sse([chunk({ role: 'assistant', content: text }), chunk({}, 'stop')], usage);
}

function stored(
  id: string,
  sessionId: string,
  role: 'user' | 'assistant',
  chars: number,
  createdAt: number,
  metadata?: StoredMessage['metadata'],
): StoredMessage {
  return {
    id,
    sessionId,
    role,
    parts: [{ type: 'text', text: `${id}-${'旧'.repeat(Math.max(0, chars - id.length - 1))}` }],
    createdAt,
    ...(metadata === undefined ? {} : { metadata }),
  };
}

function usageReport(reported: { contextTokens: number; peakContextTokens?: number }): TurnUsageTelemetry {
  return {
    inputTokens: reported.contextTokens,
    outputTokens: 0,
    totalTokens: reported.contextTokens,
    cachedInputTokens: 0,
    reasoningTokens: 0,
    steps: 2,
    responseTimeMs: 1,
    tps: null,
    contextTokens: reported.contextTokens,
    ...(reported.peakContextTokens === undefined ? {} : { peakContextTokens: reported.peakContextTokens }),
  };
}

async function seedSession(reported: { contextTokens: number; peakContextTokens?: number }) {
  const repo = createMemoryRepository();
  const session = await repo.createSession({ mode: 'long' });
  for (let index = 0; index < 4; index += 1) {
    const role = index % 2 === 0 ? 'user' : 'assistant';
    const metadata =
      index === 3 ? { status: 'done' as const, usage: usageReport(reported) } : undefined;
    await repo.putMessage(stored(`m-${index}`, session.id, role, 3_500, index + 1, metadata));
  }
  return { repo, session };
}

async function runTurn(reported: { contextTokens: number; peakContextTokens?: number }) {
  const { repo, session } = await seedSession(reported);
  let summaries = 0;
  let prompts: string[] = [];
  const result = await runAgentTurn({
    repo,
    session,
    userText: '继续写下一章，保持约束。',
    settings,
    contextWindowTokens: 32_000,
    preferences: { autoCompact: true, autoCompactThresholdPercent: 60, maxRetries: 0 },
    fetchImpl: (async () =>
      textStream('收到。', { prompt_tokens: 500, completion_tokens: 10, total_tokens: 510 })) as typeof fetch,
    summarize: async ({ prompt }) => {
      summaries += 1;
      prompts.push(prompt ?? '');
      return '压缩摘要：保留主角旧疤与筑基丹十颗的硬约束。';
    },
  });
  const fresh = await repo.getSession(session.id);
  return { result, fresh, summaries, prompts };
}

describe('cross-turn auto compaction trigger', () => {
  it('reports both last-step context and peak context from trusted provider usage', () => {
    const messages: StoredMessage[] = [
      stored('m-0', 's', 'user', 50, 1),
      stored('m-1', 's', 'assistant', 50, 2, { status: 'done', usage: usageReport({ contextTokens: 16_603, peakContextTokens: 22_554 }) }),
      stored('m-2', 's', 'user', 50, 3),
    ];
    expect(reportedContextUsage(messages)).toEqual({
      anchorMessageId: 'm-1',
      anchorTokens: 16_603,
      peakTokens: 22_554,
    });
    expect(reportedContextUsage(messages, { trustedAfter: 2 })).toBeNull();
    const legacy = [stored('m-1', 's', 'assistant', 50, 2, { status: 'done', usage: usageReport({ contextTokens: 16_603 }) })];
    expect(reportedContextUsage(legacy)).toEqual({
      anchorMessageId: 'm-1',
      anchorTokens: 16_603,
      peakTokens: 16_603,
    });
  });

  it('does not compact when both final and peak usage stay below the threshold', async () => {
    const run = await runTurn({ contextTokens: 16_000, peakContextTokens: 18_000 });
    expect(run.result.error).toBeNull();
    expect(run.summaries).toBe(0);
    expect(run.fresh?.contextSummary).toBeUndefined();
  });

  it('compacts before the next turn when the final step was under threshold but the turn peak crossed it', async () => {
    // 真实轻量基线形态：末步 16,603 < 32K×60%=19,200，但轮内峰值 22,554 已越过阈值；
    // 下一轮首步会重新发送完整历史，因此必须在发送前压缩而不能信末步锚点。
    const run = await runTurn({ contextTokens: 16_603, peakContextTokens: 22_554 });
    expect(run.result.error).toBeNull();
    expect(run.summaries).toBeGreaterThan(0);
    expect(run.fresh?.contextSummary).toContain('硬约束');
    expect(run.fresh?.contextCutoffMessageId).toBe('m-1');
    expect(run.prompts[0]).toContain('m-0');
    expect(run.prompts.join('\n')).toContain('m-1');
  });
});
