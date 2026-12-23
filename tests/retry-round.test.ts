import { describe, expect, it } from 'vitest';
import { runAgentTurn } from '../src/core/agent.js';
import { loadRecentRawMessagesForRetry, messagesAfterCutoff } from '../src/core/history.js';
import {
  buildRetryContinuationNote,
  collectCompletedChapterWrites,
  findRetryUserIndex,
} from '../src/core/retry.js';
import type { ModelSettings, StoredMessage } from '../src/core/types.js';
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
    id: 'chatcmpl-retry',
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

function message(
  id: string,
  sessionId: string,
  role: 'user' | 'assistant',
  parts: unknown[],
  createdAt: number,
  metadata?: StoredMessage['metadata'],
): StoredMessage {
  return {
    id,
    sessionId,
    role,
    parts: parts as StoredMessage['parts'],
    createdAt,
    ...(metadata === undefined ? {} : { metadata }),
  };
}

function writeChapterPart(chapterNo: number, title: string, path: string, state = 'output-available', output?: string) {
  return {
    type: 'dynamic-tool',
    toolName: 'write_chapter',
    toolCallId: `call-${chapterNo}`,
    state,
    input: { chapterNo, title, content: '正文' },
    output: output ?? `已保存第 ${chapterNo} 章《${title}》到 ${path}（600 字）。`,
  };
}

describe('retry helper rules', () => {
  it('finds the latest user message even when interrupted or failed assistant messages follow it', () => {
    const messages = [
      message('u1', 's', 'user', [{ type: 'text', text: '第一轮' }], 1),
      message('a1', 's', 'assistant', [{ type: 'text', text: '完成' }], 2, { status: 'done' }),
      message('u2', 's', 'user', [{ type: 'text', text: '第二轮' }], 3),
      message('a2', 's', 'assistant', [{ type: 'text', text: '半截' }], 4, { status: 'interrupted' }),
    ];
    expect(findRetryUserIndex(messages)).toBe(2);
    expect(findRetryUserIndex(messages.slice(0, 3))).toBe(2);
    expect(findRetryUserIndex([message('a0', 's', 'assistant', [{ type: 'text', text: '无用户' }], 1)])).toBe(-1);
  });

  it('collects only successful chapter writes from failed/partial turns and dedups by path', () => {
    const failedAttempt = message(
      'a-failed',
      's',
      'assistant',
      [
        writeChapterPart(1, '一只碗', 'chapters/001-一只碗.md'),
        writeChapterPart(2, '井边', 'chapters/002-井边.md', 'output-error', '半截失败'),
        {
          type: 'dynamic-tool',
          toolName: 'write_document',
          state: 'output-available',
          input: { path: 'chapters/001-一只碗.md', content: '重复路径' },
          output: '已保存文档 chapters/001-一只碗.md',
        },
        {
          type: 'tool-apply_deai_rewrite',
          state: 'output-available',
          input: { chapterNo: 1, content: '改写' },
          output: '已应用去 AI 味改写第 1 章《一只碗》：chapters/001-一只碗.md；字数 600→610；',
        },
        {
          type: 'tool-write_chapter',
          state: 'output-available',
          input: { chapterNo: 3, title: '夜探账房', content: '正文' },
          output: '无法写入第 3 章：账本未更新。',
        },
        {
          type: 'dynamic-tool',
          toolName: 'write_chapter',
          state: 'output-available',
          input: { chapterNo: 4, title: '筑基丹', content: '正文' },
          output: '已保存第 4 章《筑基丹》到 chapters/004-筑基丹.md（700 字）。',
        },
      ],
      2,
      { status: 'error', error: '连接中断' },
    );
    const completed = collectCompletedChapterWrites([failedAttempt]);
    expect(completed.map((item) => item.path)).toEqual([
      'chapters/001-一只碗.md',
      'chapters/004-筑基丹.md',
    ]);
    const note = buildRetryContinuationNote(completed);
    expect(note).toContain('chapters/001-一只碗.md');
    expect(note).toContain('chapters/004-筑基丹.md');
    expect(note).not.toContain('chapters/002-井边.md');
    expect(note).not.toContain('chapters/003');
    expect(note).toContain('不要再次调用 write_chapter');
    expect(note).toContain('继续完成剩余步骤');
    expect(buildRetryContinuationNote([])).toBe('');
  });
});

describe('manual retry by round after partial output', () => {
  it('keeps raw error assistant available to retry loading while normal history hides it', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    await repo.putMessage(message('u1', session.id, 'user', [{ type: 'text', text: '写第一章' }], 1));
    await repo.putMessage(
      message('a1', session.id, 'assistant', [{ type: 'text', text: '半截正文' }], 2, {
        status: 'error',
        error: '连接中断',
      }),
    );
    const raw = await loadRecentRawMessagesForRetry(repo, session, { budgetChars: 10_000 });
    expect(raw.map((item) => item.id)).toEqual(['u1', 'a1']);
    expect(raw[1]!.metadata?.status).toBe('error');
    expect(messagesAfterCutoff(raw, session).map((item) => item.id)).toEqual(['u1']);
  });

  it('retries the last user round after an interrupted partial assistant instead of failing on last-role check', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    await repo.putMessage(message('u1', session.id, 'user', [{ type: 'text', text: '写完这章并交给作者。' }], 1));
    await repo.putMessage(
      message('a1', session.id, 'assistant', [{ type: 'text', text: '写到一半被作者停止的半段。' }], 2, {
        status: 'interrupted',
      }),
    );
    let captured = '';
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      captured = String(init?.body ?? '');
      return textStream('这次继续完成。');
    }) as typeof fetch;
    const result = await runAgentTurn({
      repo,
      session: (await repo.getSession(session.id))!,
      userText: '',
      retryLastUser: true,
      settings,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    const request = JSON.parse(captured) as { messages: Array<{ role: string; content: unknown }> };
    expect(request.messages.some((item) => item.role === 'assistant')).toBe(false);
    expect((captured.match(/写完这章并交给作者/g) ?? []).length).toBe(1);
    expect(captured).not.toContain('写到一半被作者停止的半段');
    const stored = await repo.listMessages(session.id);
    expect(stored.map((item) => [item.role, item.metadata?.status])).toEqual([
      ['user', undefined],
      ['assistant', 'interrupted'],
      ['assistant', 'done'],
    ]);
    expect(JSON.stringify(stored[2]!.parts)).toContain('这次继续完成');
  });

  it('adds a continuation note for already-written chapters and keeps the author text unchanged in storage', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    const authorText = '写第一章并更新记忆。';
    await repo.putMessage(message('u1', session.id, 'user', [{ type: 'text', text: authorText }], 1));
    await repo.putMessage(
      message(
        'a1',
        session.id,
        'assistant',
        [
          writeChapterPart(1, '一只碗', 'chapters/001-一只碗.md'),
          { type: 'text', text: '半截错误回复，不应传给模型。' },
        ],
        2,
        { status: 'error', error: '连接中断' },
      ),
    );
    let capturedBody: { messages: Array<{ role: string; content: unknown }> } | null = null;
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? '')) as typeof capturedBody;
      return textStream('第一章已保留，接下来继续。');
    }) as typeof fetch;
    const result = await runAgentTurn({
      repo,
      session: (await repo.getSession(session.id))!,
      userText: '',
      retryLastUser: true,
      settings,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    const serialized = JSON.stringify(capturedBody);
    expect(serialized.match(/写第一章并更新记忆/g)).toHaveLength(1);
    expect(serialized).toContain('chapters/001-一只碗.md');
    expect(serialized).toContain('不要再次调用 write_chapter');
    expect(serialized).not.toContain('半截错误回复');
    const stored = await repo.listMessages(session.id);
    expect(stored.map((item) => item.role)).toEqual(['user', 'assistant', 'assistant']);
    expect(JSON.stringify(stored[0]!.parts)).toContain(authorText);
    expect(JSON.stringify(stored[0]!.parts)).not.toContain('重试上下文');
    expect(JSON.stringify(stored[2]!.parts)).toContain('第一章已保留');
  });
});
