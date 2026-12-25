import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage } from '../src/core/types.js';
import { MessageView } from '../src/app/MessageView.js';

vi.mock('../src/app/markdown.js', () => ({
  renderMarkdown: (text: string) => `<p>${text.replace(/\n/g, '<br>')}</p>`,
}));

let callSequence = 0;

beforeEach(() => {
  callSequence = 0;
});

function toolPart(name: string, state = 'output-available') {
  callSequence += 1;
  return {
    type: 'dynamic-tool',
    toolName: name,
    toolCallId: `call-${callSequence}`,
    state,
    input: {},
    ...(state === 'output-available' ? { output: '完成' } : {}),
    ...(state === 'output-error' ? { errorText: '失败了' } : {}),
  };
}

function assistantMessage(parts: unknown[], metadata?: ChatMessage['metadata']): ChatMessage {
  return {
    id: `assistant-${callSequence}`,
    role: 'assistant',
    parts: parts as ChatMessage['parts'],
    ...(metadata === undefined ? {} : { metadata }),
  };
}

function render(message: ChatMessage, options: { streaming?: boolean; runStatus?: string | null } = {}): string {
  return renderToStaticMarkup(
    createElement(MessageView, {
      message,
      onOpenWorkspace: () => undefined,
      ...(options.streaming === undefined ? {} : { streaming: options.streaming }),
      ...(options.runStatus === undefined ? {} : { runStatus: options.runStatus }),
    }),
  );
}

describe('MessageView process groups and inline replies', () => {
  it('renders thinking and tools in real order around explicitly placed replies', () => {
    const message = assistantMessage(
      [
        { type: 'step-start' },
        { type: 'reasoning', text: '先看第一章' },
        toolPart('read_document'),
        { type: 'step-start' },
        { type: 'reasoning', text: '把新章写进去' },
        toolPart('write_chapter'),
        { type: 'text', text: '阶段回复。' },
        { type: 'step-start' },
        { type: 'reasoning', text: '回读检查' },
        toolPart('read_document'),
        { type: 'text', text: '最终回答。' },
      ],
    );

    const html = render(message, { streaming: true });
    const order = ['先看第一章', '读取文档', '把新章写进去', '写入章节', '阶段回复。', '回读检查', '最终回答。'];
    const positions = order.map((text) => html.indexOf(text));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((left, right) => left - right)).toEqual(positions);
    expect(html).toContain('class="process-group"');
    expect(html).toContain('process-row--reasoning');
    expect(html).not.toContain('执行过程');
    expect(html).toContain('<p>阶段回复。</p>');
    expect(html).toContain('<p>最终回答。</p>');
  });

  it('shows replies from a legacy text-only message directly without a body disclosure', () => {
    const html = render(assistantMessage([{ type: 'text', text: '只有正文。' }]));

    expect(html).toContain('<p>只有正文。</p>');
    expect(html).not.toContain('<details');
  });
});

describe('MessageView whole-turn folding', () => {
  const completedParts = [
    { type: 'step-start' },
    { type: 'reasoning', text: '先读资料' },
    toolPart('read_document'),
    { type: 'text', text: '阶段回复。' },
    { type: 'step-start' },
    { type: 'reasoning', text: '再写新章' },
    toolPart('write_chapter'),
    { type: 'text', text: '最终回答。' },
  ];

  it('folds every process group behind a completed control while keeping all replies visible', () => {
    const message = assistantMessage(completedParts, { status: 'done' });
    const html = render(message);

    expect(html).toContain('class="turn-process"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/class="turn-process"[^>]*aria-controls="[^"]+"/);
    expect(html).toContain('已完成 · 2 步');
    expect(html).toContain('<p>阶段回复。</p>');
    expect(html).toContain('<p>最终回答。</p>');
    expect(html).not.toContain('先读资料');
    expect(html).not.toContain('再写新章');
    expect(html).not.toContain('读取文档');
    expect(html).not.toContain('class="process-group"');
    expect(html).not.toContain('class="process-row');
  });

  it('shows process groups and the live activity while the turn is streaming', () => {
    const message = assistantMessage([
      { type: 'step-start' },
      { type: 'reasoning', text: '先看设定' },
      toolPart('read_document'),
      { type: 'text', text: '阶段回复。' },
      { type: 'step-start' },
      { type: 'reasoning', text: '准备写入' },
      toolPart('write_chapter', 'input-available'),
    ]);
    const html = render(message, { streaming: true });
    const order = ['先看设定', '阶段回复。', '准备写入'];
    const positions = order.map((text) => html.indexOf(text));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((left, right) => left - right)).toEqual(positions);
    expect(html).toContain('已读取资料');
    expect(html).toContain('正在写入作品');
    expect(html).toContain('data-running="true"');
    expect(html).toContain('role="status"');
    expect(html).not.toContain('class="turn-process"');
  });

  it('keeps process groups visible and offers no fold control when stopped or failed', () => {
    const base = assistantMessage(completedParts);
    const stopped = render({ ...base, metadata: { status: 'interrupted' } });
    expect(stopped).toContain('先读资料');
    expect(stopped).toContain('class="process-group"');
    expect(stopped).not.toContain('class="turn-process"');
    expect(stopped).toContain('已停止，保留了已经生成的部分。');

    const failed = render({ ...base, metadata: { status: 'error', error: '网关超时' } });
    expect(failed).toContain('再写新章');
    expect(failed).toContain('class="process-group"');
    expect(failed).not.toContain('class="turn-process"');
    expect(failed).toContain('这次回复没有完整结束：网关超时');
  });

  it('has no completed control for a text-only reply', () => {
    const completed = render(assistantMessage([{ type: 'text', text: '只是一段话。' }], { status: 'done' }));
    expect(completed).toContain('<p>只是一段话。</p>');
    expect(completed).not.toContain('class="turn-process"');
  });

  it('keeps the completed control when a turn has process groups but no reply', () => {
    const message = assistantMessage(
      [{ type: 'step-start' }, { type: 'reasoning', text: '只做了准备' }, toolPart('read_document')],
      { status: 'done' },
    );
    const html = render(message);
    expect(html).toContain('class="turn-process"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('只做了准备');
    expect(html).not.toContain('这次回复没有内容。');
  });

  it('keeps the saved-artifact strip and retry notice visible after the turn folds', () => {
    const message = assistantMessage(
      [
        { type: 'step-start' },
        { type: 'reasoning', text: '准备保存' },
        toolPart('write_document'),
        { type: 'text', text: '已经保存好了。' },
      ],
      { status: 'done', retries: 2 },
    );
    const html = render(message);

    expect(html).toContain('已保存到作品');
    expect(html).toContain('请求在输出前自动重试 2 次后成功。');
    expect(html).toContain('<p>已经保存好了。</p>');
    expect(html).not.toContain('准备保存');
  });
});

describe('MessageView goal-round trigger', () => {
  const rawPrompt = '<goal_round round="2" max="8">\n继续完成第一卷。\n</goal_round>';

  it('opens a goal round with a collapsed “继续执行目标” trigger instead of a user bubble', () => {
    const message: ChatMessage = {
      id: 'goal-round-2',
      role: 'user',
      parts: [{ type: 'text', text: rawPrompt }],
      metadata: { goalRound: 2, goalRoundMax: 8 },
    };
    const html = render(message);

    expect(html).toContain('class="turn-trigger"');
    expect(html).toContain('继续执行目标');
    expect(html).toContain('第 2/8 轮');
    expect(html).toContain('这条通知触发了本轮回复。');
    expect(html).toContain('继续完成第一卷。');
    expect(html).toContain('&lt;goal_round');
    expect(html).not.toContain('message__bubble');
    expect(html).not.toContain('message__actions');
    expect(html).not.toContain('长期目标续行');
    expect(html).not.toMatch(/<details[^>]*\bopen\b/);
  });

  it('omits the round cap when the continuation has none', () => {
    const message: ChatMessage = {
      id: 'goal-round-1',
      role: 'user',
      parts: [{ type: 'text', text: '继续。' }],
      metadata: { goalRound: 1 },
    };
    const html = render(message);
    expect(html).toContain('继续执行目标');
    expect(html).toContain('第 1 轮');
    expect(html).not.toContain('第 1/');
  });

  it('keeps ordinary user messages as bubbles', () => {
    const message: ChatMessage = {
      id: 'user-plain',
      role: 'user',
      parts: [{ type: 'text', text: '开始写第一卷。' }],
    };
    const html = render(message);
    expect(html).toContain('message__bubble');
    expect(html).toContain('开始写第一卷。');
    expect(html).not.toContain('turn-trigger');
  });
});
