import { NoSuchToolError } from 'ai';
import { describe, expect, it } from 'vitest';
import { runAgentTurn } from '../src/core/agent.js';
import { repairNamespacedToolCall, resolveAvailableToolName } from '../src/core/tool-name-repair.js';
import type { ModelSettings } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

const encoder = new TextEncoder();

function sse(events: unknown[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function chunk(delta: Record<string, unknown>, finish: string | null = null): Record<string, unknown> {
  return {
    id: 'chatcmpl-tool-name',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function toolCallStream(name: string, args: Record<string, unknown>): Response {
  return sse([
    chunk({
      role: 'assistant',
      content: null,
      tool_calls: [
        { index: 0, id: 'call_save_entity', type: 'function', function: { name, arguments: JSON.stringify(args) } },
      ],
    }),
    chunk({}, 'tool_calls'),
  ]);
}

function textStream(text: string): Response {
  return sse([chunk({ role: 'assistant', content: text }), chunk({}, 'stop')]);
}

const settings: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '',
};

describe('namespaced model tool names', () => {
  it('resolves only namespaced or padded names whose bare suffix is an offered tool', () => {
    const offered = ['write_document', 'save_entity', 'list_works'];
    expect(resolveAvailableToolName('save_entity', offered)).toBe('save_entity');
    expect(resolveAvailableToolName(' save_entity ', offered)).toBe('save_entity');
    expect(resolveAvailableToolName('api:save_entity', offered)).toBe('save_entity');
    expect(resolveAvailableToolName('default_api:write_document', offered)).toBe('write_document');
    expect(resolveAvailableToolName('functions.write_document', offered)).toBe('write_document');
    expect(resolveAvailableToolName('api:delete_entity', offered)).toBeNull();
    expect(resolveAvailableToolName('save_entity_extra', offered)).toBeNull();
    expect(resolveAvailableToolName(':save_entity', offered)).toBeNull();
  });

  it('repairs only the unavailable-tool error and preserves the rest of the call', () => {
    const toolCall = { toolCallId: 'call_1', toolName: 'api:save_entity', input: '{"name":"林渊"}' };
    const error = new NoSuchToolError({ toolName: 'api:save_entity', availableTools: ['save_entity'] });
    expect(repairNamespacedToolCall(toolCall, ['save_entity'], error)).toEqual({
      ...toolCall,
      toolName: 'save_entity',
    });
    expect(repairNamespacedToolCall(toolCall, ['save_entity'], new Error('别的问题'))).toBeNull();
    expect(repairNamespacedToolCall(toolCall, ['list_works'], error)).toBeNull();
  });

  it('executes api:save_entity as the available save_entity tool and feeds its result back', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '归墟录' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const requests: Array<Record<string, unknown>> = [];
    let call = 0;
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      call += 1;
      if (call === 1) {
        return toolCallStream('api:save_entity', {
          kind: 'character',
          name: '林渊',
          summary: '守灯人',
        });
      }
      return textStream('林渊的设定卡已经保存。');
    }) as typeof fetch;

    const result = await runAgentTurn({
      repo,
      session,
      userText: '把林渊保存为设定卡',
      settings,
      fetchImpl,
    });

    expect(result.error).toBeNull();
    expect(requests).toHaveLength(2);
    expect(JSON.stringify(requests[1])).toContain('已新建设定卡');
    expect((await repo.listEntities(work.id)).map((entity) => entity.name)).toEqual(['林渊']);
    const stored = await repo.listMessages(session.id);
    const parts = stored.at(-1)?.parts ?? [];
    expect(JSON.stringify(parts)).not.toContain('unavailable tool');
    expect(parts.some((part) => (part as { type?: string; state?: string }).type === 'tool-save_entity'
      && (part as { state?: string }).state === 'output-available')).toBe(true);
  });
});
