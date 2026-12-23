import { describe, expect, it } from 'vitest';
import { runAgentTurn } from '../src/core/agent.js';
import { projectDialogueHistory } from '../src/core/history-replay.js';
import type { ChatMessage, ModelSettings, StoredMessage } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

const encoder = new TextEncoder();
const settings: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '',
};

function textStream(text: string): Response {
  const chunk = (delta: Record<string, unknown>, finish: string | null = null): Record<string, unknown> => ({
    id: 'chatcmpl-replay',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of [chunk({ role: 'assistant', content: text }), chunk({}, 'stop')]) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

describe('dialogue-only history replay', () => {
  it('keeps dialogue and small tool results, drops reasoning and folds oversized tool outputs', () => {
    const hugeOutput = `HUGE_TOOL_${'巨'.repeat(2_000)}`;
    const messages: ChatMessage[] = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: '作者原文' }] },
      {
        id: 'a1',
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: '内部推理' },
          { type: 'dynamic-tool', toolName: 'read_document', toolCallId: 'call-read', state: 'output-available', input: {}, output: '很长的工具结果' },
          { type: 'dynamic-tool', toolName: 'get_story_context', toolCallId: 'call-context', state: 'output-available', input: {}, output: hugeOutput },
          { type: 'text', text: '这一轮完成了。' },
        ],
      },
      {
        id: 'a2',
        role: 'assistant',
        parts: [{ type: 'dynamic-tool', toolName: 'write_chapter', toolCallId: 'call-write', state: 'output-available', input: {}, output: '已保存' }],
      },
      { id: 'u2', role: 'user', parts: [{ type: 'text', text: '下一轮' }] },
    ];
    const projected = projectDialogueHistory(messages);
    expect(projected.map((message) => message.id)).toEqual(['u1', 'a1', 'a2', 'u2']);
    const assistantParts = projected[1]!.parts as Array<{ type?: string; toolName?: string; output?: unknown }>;
    expect(assistantParts.map((part) => part.type)).toEqual(['dynamic-tool', 'dynamic-tool', 'text']);
    expect(assistantParts[0]!.output).toBe('很长的工具结果');
    expect(String(assistantParts[1]!.output)).toContain('输出已折叠');
    expect(assistantParts[2]).toEqual({ type: 'text', text: '这一轮完成了。' });
    expect(JSON.stringify(projected)).not.toContain('内部推理');
    expect(JSON.stringify(projected)).not.toContain('HUGE_TOOL_');
    expect(JSON.stringify(projected)).not.toContain('巨巨巨巨');
    expect((projected[2]!.parts as unknown[]).length).toBe(1);
  });

  it('keeps previous turns with huge tool results in the send window instead of dropping whole rounds', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    const previousToolMarker = 'TOOL_OUTPUT_MARKER_'.repeat(3_000);
    const stored: StoredMessage[] = [
      {
        id: 'u1',
        sessionId: session.id,
        role: 'user',
        parts: [{ type: 'text', text: '上一轮作者原文：保持大周朝设定。' }],
        createdAt: 1,
      },
      {
        id: 'a1',
        sessionId: session.id,
        role: 'assistant',
        parts: [
          { type: 'dynamic-tool', toolName: 'read_document', toolCallId: 'call-read-long', state: 'output-available', input: {}, output: previousToolMarker },
          { type: 'text', text: '上一轮完成：第一章已保存。' },
        ],
        metadata: { status: 'done' },
        createdAt: 2,
      },
    ];
    for (const message of stored) await repo.putMessage(message);
    let capturedBody = '';
    const result = await runAgentTurn({
      repo,
      session,
      userText: '继续写第二章。',
      settings,
      contextWindowTokens: 32_000,
      preferences: { autoCompact: false, autoCompactThresholdPercent: 60, maxRetries: 0 },
      fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = String(init?.body ?? '');
        return textStream('收到。');
      }) as typeof fetch,
    });
    expect(result.error).toBeNull();
    expect(capturedBody).toContain('上一轮作者原文：保持大周朝设定。');
    expect(capturedBody).toContain('上一轮完成：第一章已保存。');
    expect(capturedBody).toContain('继续写第二章。');
    expect(capturedBody).not.toContain('TOOL_OUTPUT_MARKER_');
    expect(capturedBody).toContain('输出已折叠');
    const fresh = (await repo.getSession(session.id))!;
    expect(fresh.contextManifest?.historyMessages).toBe(3);
    expect(fresh.contextManifest?.historyDroppedMessages).toBe(0);
    expect(fresh.contextManifest?.historyChars).toBeLessThan(1_000);
  });
});
