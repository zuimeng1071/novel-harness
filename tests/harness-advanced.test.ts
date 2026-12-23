import { describe, expect, it } from 'vitest';
import { runAgentTurn } from '../src/core/agent.js';
import {
  buildCompactionPrompt,
  compactSessionContext,
  messagesAfterCutoff,
} from '../src/core/compaction.js';
import { createMemoryRepository } from '../src/store/memory.js';
import type { ModelSettings, StoredMessage } from '../src/core/types.js';

const encoder = new TextEncoder();
const settings: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '',
};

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

function chunk(delta: Record<string, unknown>, finish: string | null = null) {
  return {
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function textStream(text: string): Response {
  return sse([
    chunk({ role: 'assistant', content: text }),
    chunk({}, 'stop'),
  ]);
}

function toolCallStream(name: string, args: Record<string, unknown>, callId: string): Response {
  const serialized = JSON.stringify(args);
  const mid = Math.floor(serialized.length / 2);
  return sse([
    chunk({
      role: 'assistant',
      content: null,
      tool_calls: [{ index: 0, id: callId, type: 'function', function: { name, arguments: '' } }],
    }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: serialized.slice(0, mid) } }] }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: serialized.slice(mid) } }] }),
    chunk({}, 'tool_calls'),
  ]);
}

function userMessage(id: string, sessionId: string, text: string, at: number): StoredMessage {
  return { id, sessionId, role: 'user', parts: [{ type: 'text', text }], createdAt: at };
}

describe('works bound from tools', () => {
  it('creates a work for an unbound session and then writes a chapter into it', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    let call = 0;
    const fetchImpl = (async () => {
      call += 1;
      if (call === 1) return toolCallStream('create_work', { title: '长夜行' }, 'call_create');
      if (call === 2) {
        return toolCallStream(
          'write_chapter',
          { chapterNo: 1, title: '灯下', content: '长夜刚起，城门已经落锁。' },
          'call_write',
        );
      }
      return textStream('新书《长夜行》建好了，第一章也写进去了。');
    }) as typeof fetch;

    const result = await runAgentTurn({
      repo,
      session,
      userText: '新建一本书叫长夜行，然后写第一章',
      settings,
      fetchImpl,
    });

    expect(result.error).toBeNull();
    const fresh = await repo.getSession(session.id);
    expect(fresh?.workspaceId).not.toBeNull();
    const works = await repo.listWorks();
    expect(works.map((work) => work.title)).toEqual(['长夜行']);
    expect(fresh?.workspaceId).toBe(works[0]!.id);
    const docs = await repo.listDocuments(works[0]!.id);
    expect(docs[0]?.path).toBe('chapters/001-灯下.md');
    expect(docs[0]?.content).toContain('城门已经落锁');
  });

  it('switches to another work and writes there instead of the old one', async () => {
    const repo = createMemoryRepository();
    const first = await repo.createWork({ title: '甲书' });
    const second = await repo.createWork({ title: '乙书' });
    const session = await repo.createSession({ mode: 'long', workspaceId: first.id });
    let call = 0;
    const fetchImpl = (async () => {
      call += 1;
      if (call === 1) return toolCallStream('switch_work', { title: '乙书' }, 'call_switch');
      if (call === 2) {
        return toolCallStream(
          'write_document',
          { path: 'notes/plan.md', content: '# 乙书计划\n\n从雨夜开始。' },
          'call_doc',
        );
      }
      return textStream('已切到《乙书》，计划写好了。');
    }) as typeof fetch;

    const result = await runAgentTurn({
      repo,
      session,
      userText: '换到乙书，把计划写下',
      settings,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    expect((await repo.getSession(session.id))?.workspaceId).toBe(second.id);
    expect(await repo.listDocuments(first.id)).toEqual([]);
    expect((await repo.listDocuments(second.id))[0]?.path).toBe('notes/plan.md');
    expect(JSON.stringify((await repo.listMessages(session.id)).at(-1)?.parts)).toContain('已切到《乙书》');
  });
});

describe('prompt-cache-friendly assembly', () => {
  it('keeps system and stored user text stable; only the last context message changes per turn', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '杂役剑式' });
    await repo.putDocument({
      workspaceId: work.id,
      path: 'outline.md',
      title: 'outline',
      content: '# 大纲\n\n林青在杂役房藏起半页剑谱。',
      createdAt: 1,
      updatedAt: 1,
    });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const bodies: Array<{ messages: Array<{ role: string; content: unknown }> }> = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: unknown }> });
      return textStream('好的。');
    }) as typeof fetch;

    await runAgentTurn({ repo, session, userText: '先记住我的想法：写杂役逆袭。', settings, fetchImpl });
    const refreshed = (await repo.getSession(session.id))!;
    await runAgentTurn({ repo, session: refreshed, userText: '再说说第一章的节奏。', settings, fetchImpl });

    expect(bodies).toHaveLength(2);
    const first = bodies[0]!.messages;
    const second = bodies[1]!.messages;
    expect(JSON.stringify(first[0]!.content)).toBe(JSON.stringify(second[0]!.content));
    expect(JSON.stringify(first[0]!.content)).not.toContain('workspace_context');
    expect(JSON.stringify(first[1])).toContain('<workspace_context>');
    expect(JSON.stringify(first[1])).toContain('<current_task>');
    expect(first[2]).toEqual({ role: 'user', content: '先记住我的想法：写杂役逆袭。' });
    expect(second[1]).toEqual({ role: 'user', content: '先记住我的想法：写杂役逆袭。' });
    expect(second.at(-1)).toEqual({ role: 'user', content: '再说说第一章的节奏。' });
    const liveContext = second.at(-2) as { role: string; content: string };
    expect(liveContext.role).toBe('user');
    expect(liveContext.content).toContain('<workspace_context>');
    expect(liveContext.content).toContain('outline.md');
    expect(liveContext.content).toContain('<current_task>');
  });

  it('injects work requirements and style samples ahead of the latest author message', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const putDoc = (path: string, content: string) =>
      repo.putDocument({ workspaceId: work.id, path, title: path, content, createdAt: 1, updatedAt: 1 });
    await putDoc('bible/requirements.md', '始终第一人称；每次只改指定段落；不要写现代网络词。');
    await putDoc('bible/style.md', '雨停之前，没有人先开口。');
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    let captured: { messages: Array<{ role: string; content: unknown }> } | null = null;
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      captured = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: unknown }> };
      return textStream('本章开头已经按你的要求写好。');
    }) as typeof fetch;

    const result = await runAgentTurn({
      repo,
      session,
      userText: '按我的要求写第二章开头',
      settings,
      fetchImpl,
    });

    expect(result.error).toBeNull();
    expect(captured).not.toBeNull();
    const messages = captured!.messages;
    const system = String(messages[0]!.content);
    expect(system).toContain('作者本轮明确的要求和纠正');
    expect(system).toContain('不要把同一段正文再贴一遍');
    expect(messages.at(-1)).toEqual({ role: 'user', content: '按我的要求写第二章开头' });
    const context = String(messages.at(-2)!.content);
    expect(context).toContain('<work_requirements>');
    expect(context).toContain('始终第一人称');
    expect(context).toContain('雨停之前，没有人先开口。');
    expect(context).toContain('<current_task>');
    expect(context).toContain('get_story_context');
    expect(context).toContain('memory/continuity.md');
  });
});

describe('context compaction', () => {
  it('manually summarizes visible history without deleting UI messages', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    await repo.putMessage(userMessage('u1', session.id, '我想写一个雨夜故事。', 1));
    await repo.putMessage({
      id: 'a1',
      sessionId: session.id,
      role: 'assistant',
      parts: [{ type: 'text', text: '好，主角想要什么？' }],
      createdAt: 2,
    });
    await repo.putMessage(userMessage('u2', session.id, '主角想找到失踪的姐姐。', 3));
    await repo.putMessage({
      id: 'a2',
      sessionId: session.id,
      role: 'assistant',
      parts: [{ type: 'text', text: '明白。' }],
      createdAt: 4,
    });

    let receivedPrompt = '';
    const result = await compactSessionContext({
      repo,
      session,
      settings,
      mode: 'manual',
      summarize: async ({ prompt }) => {
        receivedPrompt = prompt ?? '';
        return '摘要：作者要写雨夜故事，主角想找到失踪的姐姐。';
      },
    });

    expect(result.compacted).toBe(true);
    expect(result.messageCount).toBe(4);
    expect(receivedPrompt).toContain('主角想找到失踪的姐姐');
    const fresh = (await repo.getSession(session.id))!;
    expect(fresh.contextSummary).toContain('雨夜故事');
    expect(fresh.contextCutoffMessageId).toBe('a2');
    const stored = await repo.listMessages(session.id);
    expect(stored).toHaveLength(5);
    expect(stored[4]?.metadata?.compactionNotice).toBe(true);
    expect(messagesAfterCutoff(stored, fresh)).toEqual([]);

    await repo.putMessage(userMessage('u3', session.id, '继续。', 5));
    const nextVisible = messagesAfterCutoff(await repo.listMessages(session.id), fresh);
    expect(nextVisible.map((message) => message.id)).toEqual(['u3']);
  });

  it('auto mode only compacts older messages above threshold and keeps recent raw turns', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    const big = '这是一段很长的旧对话，需要被压缩掉。'.repeat(700); // ~12.6k chars each
    await repo.putMessage(userMessage('u1', session.id, `旧一 ${big}`, 1));
    await repo.putMessage({
      id: 'a1',
      sessionId: session.id,
      role: 'assistant',
      parts: [{ type: 'text', text: `旧回答一 ${big}` }],
      createdAt: 2,
    });
    await repo.putMessage(userMessage('u2', session.id, `新二 ${big}`, 3));
    await repo.putMessage({
      id: 'a2',
      sessionId: session.id,
      role: 'assistant',
      parts: [{ type: 'text', text: `新回答二 ${big}` }],
      createdAt: 4,
    });

    const seenPrompts: string[] = [];
    const result = await compactSessionContext({
      repo,
      session,
      settings,
      mode: 'auto',
      contextWindowTokens: 32_000,
      thresholdPercent: 50,
      summarize: async ({ prompt }) => {
        seenPrompts.push(prompt ?? '');
        return '自动摘要：保留了旧决定。';
      },
    });
    expect(result.compacted).toBe(true);
    expect(seenPrompts.length).toBeGreaterThan(1);
    expect(seenPrompts.join('\n')).toContain('旧一');
    expect(seenPrompts.join('\n')).toContain('旧回答一');
    const fresh = (await repo.getSession(session.id))!;
    expect(fresh.contextCutoffMessageId).toBe('a1');
    const visible = messagesAfterCutoff(await repo.listMessages(session.id), fresh);
    expect(visible.map((message) => message.id)).toEqual(['u2', 'a2']);
    expect(visible.length).toBe(2);
  });

  it('auto compaction inside a turn feeds the summary into the stable system prompt', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    const big = '旧对话内容。'.repeat(1800); // ~10.8k chars each
    const raw: Array<[string, 'user' | 'assistant', string]> = [
      ['u1', 'user', `旧一 ${big}`],
      ['a1', 'assistant', `旧回答一 ${big}`],
      ['u2', 'user', `新二 ${big}`],
      ['a2', 'assistant', `新回答二 ${big}`],
    ];
    for (let index = 0; index < raw.length; index += 1) {
      const [id, role, text] = raw[index]!;
      await repo.putMessage({
        id,
        sessionId: session.id,
        role,
        parts: [{ type: 'text', text }],
        createdAt: index + 1,
      });
    }
    // 确保自动压缩阈值真的被越过（不同 JSON 转义长度可能略有差异）
    for (let index = 0; index < 4; index += 1) {
      await repo.putMessage({
        id: `extra-${index}`,
        sessionId: session.id,
        role: index % 2 === 0 ? 'user' : 'assistant',
        parts: [{ type: 'text', text: '补充'.repeat(600) }],
        createdAt: 10 + index,
      });
    }
    let summarizeCalls = 0;
    let requestBody: { messages: Array<{ role: string; content: unknown }> } | null = null;
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: unknown }> };
      return textStream('继续写没问题。');
    }) as typeof fetch;

    const result = await runAgentTurn({
      repo,
      session,
      userText: '现在继续。',
      settings,
      contextWindowTokens: 32_000,
      fetchImpl,
      summarize: async () => {
        summarizeCalls += 1;
        return '自动摘要：前文已经确认主角拿到残页。';
      },
    });

    expect(result.error).toBeNull();
    expect(summarizeCalls).toBeGreaterThan(1);
    const fresh = (await repo.getSession(session.id))!;
    expect(fresh.contextSummary).toContain('拿到残页');
    expect(requestBody).not.toBeNull();
    const system = requestBody!.messages[0]!.content;
    expect(JSON.stringify(system)).toContain('拿到残页');
    const serializedMessages = JSON.stringify(requestBody!.messages);
    expect(serializedMessages).not.toContain('旧一');
    expect(serializedMessages).toContain('现在继续');
    expect(serializedMessages).toContain('<workspace_context>');
  });

  it('returns below-threshold for short auto requests and includes tool outcomes in prompts', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: null });
    await repo.putMessage(userMessage('u1', session.id, '你好', 1));
    const short = await compactSessionContext({
      repo,
      session,
      settings,
      mode: 'auto',
      summarize: async () => '不应该被调用',
    });
    expect(short.compacted).toBe(false);
    expect(short.reason).toBe('below-threshold');

    const prompt = buildCompactionPrompt('旧摘要', [{
      id: 'a1',
      sessionId: 's',
      role: 'assistant',
      parts: [
        { type: 'step-start' },
        { type: 'tool-write_chapter', toolCallId: 'c1', state: 'output-available', input: {}, output: '已保存第 1 章' },
        { type: 'text', text: '写好了。' },
      ],
      createdAt: 2,
    } as unknown as StoredMessage]);
    expect(prompt).toContain('旧摘要');
    expect(prompt).toContain('[工具 write_chapter 结果：已保存第 1 章]');
    expect(prompt).toContain('写好了');
  });
});

describe('manual retry', () => {
  it('retries the failed user turn without inserting a duplicate user message', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'idea' });
    const failFetch = (async () =>
      new Response(JSON.stringify({ error: { message: 'invalid key' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;
    const failed = await runAgentTurn({
      repo,
      session,
      userText: '帮我把这个脑洞往下推。',
      settings,
      fetchImpl: failFetch,
    });
    expect(failed.error).toContain('401');
    expect((await repo.listMessages(session.id)).map((message) => message.role)).toEqual(['user']);

    let captured: { messages: Array<{ role: string; content: unknown }> } | null = null;
    const okFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      captured = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: unknown }> };
      return textStream('这次接上了：主角发现账本不对。');
    }) as typeof fetch;
    const fresh = (await repo.getSession(session.id))!;
    const retried = await runAgentTurn({
      repo,
      session: fresh,
      userText: '',
      retryLastUser: true,
      settings,
      fetchImpl: okFetch,
    });
    expect(retried.error).toBeNull();
    const messages = await repo.listMessages(session.id);
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(JSON.stringify(messages[1]!.parts)).toContain('主角发现账本不对');
    expect(captured).not.toBeNull();
    expect(JSON.stringify(captured!.messages).match(/帮我把这个脑洞往下推/g)).toHaveLength(1);
  });

  it('does not feed a failed partial assistant reply back into the retried prompt', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    await repo.updateSession(session.id, { title: '保留的标题' });
    await repo.putMessage(userMessage('u1', session.id, '上一轮写一半失败了，请重试。', 1));
    await repo.putMessage({
      id: 'bad-a1',
      sessionId: session.id,
      role: 'assistant',
      parts: [{ type: 'text', text: '半截错误回复' }],
      metadata: { status: 'error', error: '连接中断' },
      createdAt: 2,
    });
    let captured: { messages: Array<{ role: string; content: unknown }> } | null = null;
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      captured = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: unknown }> };
      return textStream('这次完整重试成功。');
    }) as typeof fetch;
    const fresh = (await repo.getSession(session.id))!;
    const result = await runAgentTurn({
      repo,
      session: fresh,
      userText: '',
      retryLastUser: true,
      settings,
      fetchImpl,
    });
    expect(result.error).toBeNull();
    expect(captured!.messages.map((message) => message.role)).toEqual(['system', 'user', 'user']);
    expect(JSON.stringify(captured!.messages)).not.toContain('半截错误回复');
    expect(JSON.stringify(captured!.messages).match(/上一轮写一半失败了/g)).toHaveLength(1);
    const messages = await repo.listMessages(session.id);
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant', 'assistant']);
    expect((await repo.getSession(session.id))?.title).toBe('保留的标题');
    expect(JSON.stringify(messages[2]!.parts)).toContain('这次完整重试成功');
  });
});
