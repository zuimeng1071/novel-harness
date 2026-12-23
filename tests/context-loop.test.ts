import { describe, expect, it } from 'vitest';
import type { ModelMessage } from 'ai';
import { runAgentTurn } from '../src/core/agent.js';
import {
  autoKeepRecentChars,
  chunkCompactionTranscripts,
  clipCompactionSummary,
  compactionChunkCharLimit,
  compactSessionContext,
} from '../src/core/compaction.js';
import {
  autoCompactThresholdTokens,
  estimateTokensFromChars,
  sendHistoryCharBudget,
  sendHistoryTokensBudget,
} from '../src/core/context-config.js';
import {
  estimateVisibleContextTokens,
  loadVisibleMessagesAfterCutoff,
  messagesAfterCutoff,
  visibleContextChars,
} from '../src/core/history.js';
import { estimateModelMessagesTokens, guardStepContext } from '../src/core/step-context.js';
import type { ModelSettings, StoredMessage, TurnUsageTelemetry } from '../src/core/types.js';
import { summarizeSessionUsage } from '../src/core/usage.js';
import { createMemoryRepository } from '../src/store/memory.js';

const encoder = new TextEncoder();
const settings: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '',
};

function chunk(delta: Record<string, unknown>, finish: string | null = null): Record<string, unknown> {
  return {
    id: 'chatcmpl-context-loop',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function sse(events: unknown[], usage?: Record<string, unknown>): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      if (usage !== undefined) {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ id: 'chatcmpl-context-loop', object: 'chat.completion.chunk', created: 1, model: 'mock-model', choices: [], usage })}\n\n`,
          ),
        );
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function textStream(text: string, usage?: Record<string, unknown>): Response {
  return sse([chunk({ role: 'assistant', content: text }), chunk({}, 'stop')], usage);
}

function toolCallStream(name: string, args: Record<string, unknown>, callId: string, usage?: Record<string, unknown>): Response {
  return sse(
    [
      chunk({
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            index: 0,
            id: callId,
            type: 'function',
            function: { name, arguments: JSON.stringify(args) },
          },
        ],
      }),
      chunk({}, 'tool_calls'),
    ],
    usage,
  );
}

function usage(contextTokens: number): TurnUsageTelemetry {
  return {
    inputTokens: contextTokens,
    outputTokens: 0,
    totalTokens: contextTokens,
    cachedInputTokens: 0,
    reasoningTokens: 0,
    steps: 1,
    responseTimeMs: 1,
    tps: null,
    contextTokens,
  };
}

function stored(
  id: string,
  sessionId: string,
  role: 'user' | 'assistant',
  text: string,
  createdAt: number,
  metadata?: StoredMessage['metadata'],
): StoredMessage {
  return {
    id,
    sessionId,
    role,
    parts: [{ type: 'text', text }],
    createdAt,
    ...(metadata === undefined ? {} : { metadata }),
  };
}

async function seedMessages(
  count: number,
  charsPerMessage: number,
  options: { sessionId: string; prefix?: string; lastAssistantUsage?: number } = { sessionId: '' },
): Promise<ReturnType<typeof createMemoryRepository>> {
  const repo = createMemoryRepository();
  const session = await repo.createSession({ mode: 'long' });
  for (let index = 0; index < count; index += 1) {
    const role = index % 2 === 0 ? 'user' : 'assistant';
    const marker = `MSG-${String(index).padStart(2, '0')}`;
    const body = `${options.prefix ?? ''}${marker}${'旧'.repeat(Math.max(0, charsPerMessage - 2))}`;
    const metadata =
      options.lastAssistantUsage !== undefined && index === count - 1 && role === 'assistant'
        ? { status: 'done' as const, usage: usage(options.lastAssistantUsage) }
        : undefined;
    await repo.putMessage(stored(`m-${index}`, session.id, role, body, index + 1, metadata));
  }
  return repo;
}

describe('window-aware budgets and unified token accounting', () => {
  it('derives send history budgets from window × threshold minus reserve', () => {
    expect(autoCompactThresholdTokens(8_000, 60)).toBe(4_800);
    expect(sendHistoryTokensBudget(8_000, 60)).toBe(3_600);
    expect(sendHistoryCharBudget(8_000, 60)).toBe(6_000);
    expect(sendHistoryTokensBudget(32_000, 60)).toBe(14_400);
    expect(sendHistoryCharBudget(32_000, 60)).toBe(24_000);
    expect(sendHistoryTokensBudget(128_000, 60)).toBe(70_800);
    expect(sendHistoryCharBudget(128_000, 60)).toBe(118_000);
    expect(sendHistoryTokensBudget(1_000_000, 60)).toBe(594_000);
    expect(sendHistoryCharBudget(1_000_000, 60)).toBe(990_000);
    expect(sendHistoryTokensBudget(1_000_000, 60)).toBeGreaterThan(sendHistoryTokensBudget(128_000, 60));
  });

  it('returns window-proportional keep-recent and chunk limits', () => {
    expect(autoKeepRecentChars(8_000, 60)).toBe(2_000);
    expect(autoKeepRecentChars(32_000, 60)).toBe(8_000);
    expect(autoKeepRecentChars(128_000, 60)).toBe(14_000);
    expect(compactionChunkCharLimit(8_000, 60)).toBe(4_000);
    expect(compactionChunkCharLimit(32_000, 60)).toBe(16_000);
    expect(compactionChunkCharLimit(128_000, 60)).toBe(64_000);
    expect(compactionChunkCharLimit(1_000_000, 60)).toBe(80_000);
  });

  it('anchors estimates on trusted provider usage and falls back to char estimates', () => {
    const userOne = stored('u1', 's', 'user', '甲'.repeat(500), 1);
    const assistant = stored('a1', 's', 'assistant', '乙'.repeat(500), 2, {
      status: 'done',
      usage: usage(1_000),
    });
    const userTwo = stored('u2', 's', 'user', '丙'.repeat(500), 3);
    const anchored = estimateVisibleContextTokens([userOne, assistant, userTwo]);
    expect(anchored.estimated).toBe(false);
    expect(anchored.anchoredMessageId).toBe('a1');
    expect(anchored.tokens).toBe(
      1_000 + estimateTokensFromChars(JSON.stringify(userTwo.parts).length),
    );

    const expired = estimateVisibleContextTokens([userOne, assistant, userTwo], {
      contextSummary: '摘要',
      trustedAfter: 2,
    });
    expect(expired.estimated).toBe(true);
    expect(expired.anchoredMessageId).toBeNull();
    expect(expired.tokens).toBe(
      estimateTokensFromChars(visibleContextChars([userOne, assistant, userTwo]) + 2),
    );
    const fallback = estimateVisibleContextTokens([userOne], { contextSummary: '四个字的' });
    expect(fallback.estimated).toBe(true);
    expect(fallback.tokens).toBe(
      estimateTokensFromChars(JSON.stringify(userOne.parts).length + Array.from('四个字的').length),
    );
  });

  it('uses the same anchored accounting in the session usage summary and ignores stale anchors', () => {
    const messages: StoredMessage[] = [
      stored('u1', 's', 'user', '旧'.repeat(100), 1),
      stored('a1', 's', 'assistant', '答'.repeat(100), 2, { status: 'done', usage: usage(1_000) }),
      stored('u2', 's', 'user', '新'.repeat(100), 3),
    ];
    const anchored = summarizeSessionUsage(messages, { contextWindowTokens: 32_000 });
    expect(anchored.contextEstimated).toBe(false);
    expect(anchored.contextTokens).toBe(1_000 + estimateTokensFromChars(JSON.stringify(messages[2]!.parts).length));

    const stale = summarizeSessionUsage(messages, {
      contextWindowTokens: 32_000,
      contextSummary: '摘要',
      contextCompactedAt: 2,
    });
    expect(stale.contextEstimated).toBe(true);
    expect(stale.contextTokens).toBe(
      estimateTokensFromChars(visibleContextChars(messages) + Array.from('摘要').length),
    );
  });

  it('drives auto compaction from the trusted anchor instead of raw character counts', async () => {
    const run = async (anchorTokens: number, userText = '继续写'): Promise<{ summaries: number; summary: string | undefined }> => {
      const repo = await seedMessages(4, 3_500, { sessionId: '', lastAssistantUsage: anchorTokens });
      const session = (await repo.listSessions())[0]!;
      let summaries = 0;
      const result = await runAgentTurn({
        repo,
        session,
        userText,
        settings,
        contextWindowTokens: 8_000,
        fetchImpl: (async () => textStream('收到。', { prompt_tokens: 800, completion_tokens: 10, total_tokens: 810 })) as typeof fetch,
        preferences: { autoCompact: true, autoCompactThresholdPercent: 60, maxRetries: 0 },
        summarize: async () => {
          summaries += 1;
          return '旧对话摘要';
        },
      });
      expect(result.error).toBeNull();
      return { summaries, summary: (await repo.getSession(session.id))?.contextSummary };
    };
    const low = await run(1_000);
    expect(low.summaries).toBe(0);
    expect(low.summary).toBeUndefined();
    const high = await run(9_000);
    expect(high.summaries).toBeGreaterThan(0);
    expect(high.summary).toBe('旧对话摘要');
    const pendingPushesOver = await run(4_700, '新'.repeat(2_000));
    expect(pendingPushesOver.summaries).toBeGreaterThan(0);
    expect(pendingPushesOver.summary).toBe('旧对话摘要');
  });

  it('sends more history for a 1M window than for an 8K window', async () => {
    const run = async (windowTokens: number): Promise<{ body: string; history: string }> => {
      const repo = await seedMessages(30, 8_000, { sessionId: '', prefix: '最早事实：林青藏起半页剑谱。' });
      const session = (await repo.listSessions())[0]!;
      let body = '';
      const result = await runAgentTurn({
        repo,
        session,
        userText: '继续',
        settings,
        contextWindowTokens: windowTokens,
        fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
          body = String(init?.body ?? '');
          return textStream('收到。', { prompt_tokens: 800, completion_tokens: 10, total_tokens: 810 });
        }) as typeof fetch,
        preferences: { autoCompact: false, autoCompactThresholdPercent: 60, maxRetries: 0 },
      });
      expect(result.error).toBeNull();
      const parsed = JSON.parse(body) as { messages: Array<{ role: string; content: unknown }> };
      return { body, history: JSON.stringify(parsed.messages.slice(1)) };
    };
    const small = await run(8_000);
    const large = await run(1_000_000);
    expect(small.history).not.toContain('最早事实');
    expect(large.history).toContain('最早事实');
    expect(large.history.length).toBeGreaterThan(small.history.length + 200_000);
  });
});

describe('lossless chunked compaction', () => {
  it('chunks transcripts without losing content and clips overlong summaries', () => {
    const blocks = [
      stored('m1', 's', 'user', '甲'.repeat(5_000), 1),
      stored('m2', 's', 'assistant', '乙'.repeat(5_000), 2),
    ];
    const chunks = chunkCompactionTranscripts(blocks, 3_000);
    expect(chunks.length).toBeGreaterThan(1);
    for (const part of chunks) expect(Array.from(part).length).toBeLessThanOrEqual(3_000);
    const joined = chunks.join('');
    expect((joined.match(/甲/g) ?? []).length).toBe(5_000);
    expect((joined.match(/乙/g) ?? []).length).toBe(5_000);

    expect(clipCompactionSummary('短摘要')).toBe('短摘要');
    const clipped = clipCompactionSummary('长'.repeat(5_000));
    expect(Array.from(clipped).length).toBe(2_000);
    expect(clipped.endsWith('…')).toBe(true);
  });

  it('compacts a 256K-window history in multiple chunks and covers the earliest content', async () => {
    const repo = await seedMessages(20, 15_000, { sessionId: '' });
    const session = (await repo.listSessions())[0]!;
    const prompts: string[] = [];
    let calls = 0;
    const result = await compactSessionContext({
      repo,
      session,
      settings,
      mode: 'auto',
      contextWindowTokens: 256_000,
      thresholdPercent: 60,
      summarize: async ({ prompt }) => {
        prompts.push(prompt ?? '');
        calls += 1;
        return `块摘要${calls}`;
      },
    });
    expect(result.compacted).toBe(true);
    expect(prompts.length).toBeGreaterThan(3);
    expect(prompts[0]).toContain('MSG-00');
    expect(prompts[1]).toContain('【已有摘要】');
    expect(prompts[1]).toContain('块摘要1');
    const allPrompts = prompts.join('\n');
    for (let index = 0; index < 18; index += 1) {
      expect(allPrompts).toContain(`MSG-${String(index).padStart(2, '0')}`);
    }
    expect(allPrompts).not.toContain('更早的对话内容略');
    expect(result.messageCount).toBe(18);
    expect(result.throughMessageId).toBe('m-17');
    expect(result.summary).toBe(`块摘要${calls}`);
    const fresh = (await repo.getSession(session.id))!;
    expect(fresh.contextCutoffMessageId).toBe('m-17');
    expect(fresh.contextSummary).toBe(`块摘要${calls}`);
    expect(fresh.contextCompactedAt).toBeTypeOf('number');
    const visible = messagesAfterCutoff(await repo.listMessages(session.id), fresh);
    expect(visible.map((message) => message.id)).toEqual(['m-18', 'm-19']);
  });

  it('clips huge model summaries and keeps the post-compaction estimate under the threshold', async () => {
    const repo = await seedMessages(8, 5_000, { sessionId: '' });
    const session = (await repo.listSessions())[0]!;
    const prompts: string[] = [];
    const result = await compactSessionContext({
      repo,
      session,
      settings,
      mode: 'auto',
      contextWindowTokens: 32_000,
      thresholdPercent: 60,
      summarize: async ({ prompt }) => {
        prompts.push(prompt ?? '');
        return '长'.repeat(5_000);
      },
    });
    expect(result.compacted).toBe(true);
    expect(prompts.length).toBeGreaterThan(1);
    expect(prompts[1]).toContain('长'.repeat(1_990));
    expect(Array.from(result.summary).length).toBe(2_000);
    expect(result.summary.endsWith('…')).toBe(true);
    const fresh = (await repo.getSession(session.id))!;
    expect(fresh.contextSummary).toBe(result.summary);
  });

  it('does not move the cutoff or write a summary when a later chunk fails or returns empty', async () => {
    for (const mode of ['empty', 'throw'] as const) {
      const repo = await seedMessages(4, 3_000, { sessionId: '' });
      const session = (await repo.listSessions())[0]!;
      let calls = 0;
      const result = await compactSessionContext({
        repo,
        session,
        settings,
        mode: 'auto',
        contextWindowTokens: 8_000,
        thresholdPercent: 60,
        summarize: async () => {
          calls += 1;
          if (calls === 1) return '第一块摘要';
          if (mode === 'empty') return '   ';
          throw new Error('mock summarizer failure');
        },
      });
      expect(result.compacted, mode).toBe(false);
      expect(result.reason, mode).toBe('failed');
      expect(calls, mode).toBe(2);
      const fresh = (await repo.getSession(session.id))!;
      expect(fresh.contextSummary, mode).toBeUndefined();
      expect(fresh.contextCutoffMessageId, mode).toBeUndefined();
      expect(fresh.contextCompactedAt, mode).toBeUndefined();
      expect(await repo.listMessages(session.id), mode).toHaveLength(4);
    }
  });

  it('returns failed without changing the session when recent raw turns still exceed the threshold', async () => {
    const repo = await seedMessages(3, 6_000, { sessionId: '' });
    const session = (await repo.listSessions())[0]!;
    const result = await compactSessionContext({
      repo,
      session,
      settings,
      mode: 'auto',
      contextWindowTokens: 8_000,
      thresholdPercent: 60,
      summarize: async () => '摘要',
    });
    expect(result.compacted).toBe(false);
    expect(result.reason).toBe('failed');
    expect(result.error).toContain('仍超过阈值');
    const fresh = (await repo.getSession(session.id))!;
    expect(fresh.contextSummary).toBeUndefined();
    expect(fresh.contextCutoffMessageId).toBeUndefined();
    expect(await repo.listMessages(session.id)).toHaveLength(3);
  });

  it('compacts an 8K window below threshold by shrinking the kept recent turns', async () => {
    const repo = await seedMessages(10, 1_600, { sessionId: '' });
    const session = (await repo.listSessions())[0]!;
    const result = await compactSessionContext({
      repo,
      session,
      settings,
      mode: 'auto',
      contextWindowTokens: 8_000,
      thresholdPercent: 60,
      summarize: async () => '小窗摘要',
    });
    expect(result.compacted).toBe(true);
    expect(result.throughMessageId).toBe('m-7');
    expect(result.messageCount).toBe(8);
    const fresh = (await repo.getSession(session.id))!;
    const visible = messagesAfterCutoff(await repo.listMessages(session.id), fresh);
    expect(visible.map((message) => message.id)).toEqual(['m-8', 'm-9']);
    const estimate = estimateVisibleContextTokens(visible, {
      contextSummary: fresh.contextSummary,
      trustedAfter: Number.POSITIVE_INFINITY,
    });
    expect(estimate.tokens).toBeLessThanOrEqual(autoCompactThresholdTokens(8_000, 60));
  });

  it('loads every visible message after the cutoff through paged reads', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    for (let index = 0; index < 130; index += 1) {
      await repo.putMessage(stored(`p-${index}`, session.id, index % 2 === 0 ? 'user' : 'assistant', `消息 ${index}`, index + 1));
    }
    const fresh = (await repo.getSession(session.id))!;
    await repo.updateSession(session.id, { contextCutoffMessageId: 'p-119' });
    const visible = await loadVisibleMessagesAfterCutoff(repo, { id: session.id, contextCutoffMessageId: 'p-119' });
    expect(visible.map((message) => message.id)).toEqual(
      Array.from({ length: 10 }, (_, index) => `p-${120 + index}`),
    );
    expect(fresh.id).toBe(session.id);
  });
});

describe('step-level context guard', () => {
  function userMessage(text: string): ModelMessage {
    return { role: 'user', content: text };
  }

  function toolCall(toolCallId: string, reasoningChars = 0): ModelMessage {
    const content: unknown[] = [];
    if (reasoningChars > 0) content.push({ type: 'reasoning', text: '想'.repeat(reasoningChars) });
    content.push({ type: 'tool-call', toolCallId, toolName: 'read_document', input: { path: 'chapters/001.md' } });
    return { role: 'assistant', content } as ModelMessage;
  }

  function toolResult(toolCallId: string, text: string): ModelMessage {
    return {
      role: 'tool',
      content: [{ type: 'tool-result', toolCallId, toolName: 'read_document', output: { type: 'text', value: text } }],
    } as ModelMessage;
  }

  function expectNoOrphanToolResults(messages: readonly ModelMessage[]): void {
    expect(messages[0]?.role).not.toBe('tool');
    const called = new Set<string>();
    for (const message of messages) {
      if (message.role !== 'assistant' && message.role !== 'tool') continue;
      if (typeof message.content === 'string') continue;
      if (message.role === 'assistant') {
        for (const part of message.content as Array<{ type?: string; toolCallId?: string }>) {
          if (part.type === 'tool-call' && typeof part.toolCallId === 'string') called.add(part.toolCallId);
        }
      } else {
        for (const part of message.content as Array<{ type?: string; toolCallId?: string }>) {
          if (part.type === 'tool-result') expect(called.has(part.toolCallId ?? '')).toBe(true);
        }
      }
    }
  }

  it('leaves messages untouched when the projected next step is below the threshold', () => {
    const messages = [userMessage('写第一章'), toolCall('c1'), toolResult('c1', '短结果')];
    expect(
      guardStepContext({
        messages,
        steps: [{ usage: { inputTokens: 100 }, response: { messages: [toolCall('c2'), toolResult('c2', '短结果')] } }],
        thresholdTokens: 2_000,
      }),
    ).toBeNull();
  });

  it('prunes old tool exchanges/reasoning and clips oversized tool results to the budget', () => {
    const messages: ModelMessage[] = [
      userMessage('长期任务：读完所有章节再总结'),
      toolCall('old-1', 4_000),
      toolResult('old-1', `OLD-A${'旧'.repeat(8_000)}`),
      toolCall('old-2'),
      toolResult('old-2', `OLD-B${'旧'.repeat(8_000)}`),
      toolCall('latest'),
      toolResult('latest', `最新结果${'新'.repeat(24_000)}`),
    ];
    const result = guardStepContext({
      messages,
      steps: [
        {
          usage: { inputTokens: 1_200 },
          response: { messages: [toolCall('latest'), toolResult('latest', `最新结果${'新'.repeat(24_000)}`)] },
        },
      ],
      thresholdTokens: 1_500,
    });
    expect(result).not.toBeNull();
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('OLD-A');
    expect(serialized).not.toContain('OLD-B');
    expect(serialized).not.toContain('想'.repeat(100));
    expect(serialized).toContain('工具结果过长');
    expect(estimateModelMessagesTokens(result!)).toBeLessThanOrEqual(1_500);
    expectNoOrphanToolResults(result!);
  });

  it('drops the oldest messages behind a note when pruning and clipping are not enough', () => {
    const messages: ModelMessage[] = [
      userMessage('开头'.repeat(200)),
      { role: 'assistant', content: '答'.repeat(800) },
      userMessage('问'.repeat(800)),
      { role: 'assistant', content: '最后回答'.repeat(120) },
    ];
    const result = guardStepContext({ messages, steps: [], thresholdTokens: 800 });
    expect(result).not.toBeNull();
    expect(result![0]!.role).toBe('user');
    expect(JSON.stringify(result![0]!.content)).toContain('较早的对话与工具结果');
    expect(estimateModelMessagesTokens(result!)).toBeLessThanOrEqual(800);
    expect(JSON.stringify(result)).not.toContain('开头开头');
  });

  it('clips oversized tool results inside a real tool loop before the next request is sent', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '龙鳞卷' });
    await repo.putDocument({
      workspaceId: work.id,
      path: 'chapters/001.md',
      title: '第一章',
      content: '龙'.repeat(30_000),
      createdAt: 1,
      updatedAt: 1,
    });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const bodies: string[] = [];
    let calls = 0;
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ''));
      calls += 1;
      if (calls === 1) {
        return toolCallStream(
          'read_document',
          { path: 'chapters/001.md', offset: 1, limit: 800 },
          'call-read-long',
          { prompt_tokens: 800, completion_tokens: 40, total_tokens: 840 },
        );
      }
      return textStream('读到了这一章。', { prompt_tokens: 900, completion_tokens: 10, total_tokens: 910 });
    }) as typeof fetch;
    const result = await runAgentTurn({
      repo,
      session,
      userText: '读一遍第一章再总结',
      settings,
      contextWindowTokens: 8_000,
      fetchImpl,
      preferences: { autoCompact: true, autoCompactThresholdPercent: 60, maxRetries: 0 },
    });
    expect(result.error).toBeNull();
    expect(calls).toBe(2);
    const second = bodies[1]!;
    expect(second).toContain('工具结果过长');
    expect(second.includes('龙'.repeat(22_000))).toBe(false);
    expect(bodies[0]!.includes('龙'.repeat(22_000))).toBe(false);
  });
});
