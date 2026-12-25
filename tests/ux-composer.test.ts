import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SessionMode } from '../src/core/session-mode.js';
import { filterSlashItems } from '../src/core/slash-commands.js';
import type { ChatMessage } from '../src/core/types.js';
import { isCompactTouchComposer, shouldSubmitOnEnter } from '../src/app/composer-keys.js';
import {
  draftStorageKey,
  loadSessionDraft,
  saveSessionDraft,
  type DraftStorage,
} from '../src/app/draft-storage.js';
import { goalClearConfirmMessage, goalClearConfirmRequest } from '../src/app/goal-confirm.js';
import { authorFriendlyError, isUnboundWorkError } from '../src/app/message-errors.js';
import { shouldRestorePlanAfterApproval } from '../src/app/plan-approval.js';
import { MessageView } from '../src/app/MessageView.js';

vi.mock('../src/app/markdown.js', () => ({
  renderMarkdown: (text: string) => `<p>${text.replace(/\n/g, '<br>')}</p>`,
}));

function memoryStorage(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe('session draft persistence', () => {
  it('saves, restores and clears draft plus pending attachments per session', () => {
    const storage = memoryStorage();
    const attachment = { name: '参考.md', mime: 'text/markdown', bytes: 12, text: '雨夜设定' };
    expect(saveSessionDraft(storage, 's1', '写一段雨夜', [attachment])).toBe(true);
    expect(loadSessionDraft(storage, 's1')).toEqual({ draft: '写一段雨夜', pending: [attachment] });
    expect(loadSessionDraft(storage, 's2')).toEqual({ draft: '', pending: [] });
    expect(draftStorageKey('s1')).toBe('novel-harness:draft:v1:s1');
    expect(saveSessionDraft(storage, 's1', '', [])).toBe(true);
    expect(storage.data.has(draftStorageKey('s1'))).toBe(false);
    expect(loadSessionDraft(storage, 's1')).toEqual({ draft: '', pending: [] });
    expect(loadSessionDraft(null, 's1')).toEqual({ draft: '', pending: [] });
    expect(loadSessionDraft(storage, '')).toEqual({ draft: '', pending: [] });
    expect(saveSessionDraft(storage, '', 'abc', [])).toBe(false);
  });

  it('falls back safely on corrupt data or storage failures and filters invalid attachments', () => {
    const storage = memoryStorage();
    storage.data.set(draftStorageKey('bad'), '{not json');
    expect(loadSessionDraft(storage, 'bad')).toEqual({ draft: '', pending: [] });
    storage.data.set(draftStorageKey('null'), 'null');
    expect(loadSessionDraft(storage, 'null')).toEqual({ draft: '', pending: [] });
    storage.data.set(
      draftStorageKey('mixed'),
      JSON.stringify({
        draft: '保留草稿',
        pending: [
          { name: 'ok.md', mime: 'text/markdown', bytes: 3, text: '正文' },
          { name: '', mime: 'text/plain', bytes: 2, text: '坏名字' },
          { name: 'empty.md', mime: 'text/plain', bytes: 0, text: '' },
          { name: 'binary.bin', mime: 'application/octet-stream', bytes: 2, text: 'a\u0000b' },
          { name: 'bad-shape.md', mime: 'text/plain', bytes: '3', text: '数值类型错' },
          ...Array.from({ length: 8 }, (_, index) => ({
            name: `extra-${index}.md`,
            mime: 'text/markdown',
            bytes: 2,
            text: '内容',
          })),
        ],
      }),
    );
    const loaded = loadSessionDraft(storage, 'mixed');
    expect(loaded.draft).toBe('保留草稿');
    expect(loaded.pending).toHaveLength(5);
    expect(loaded.pending[0]).toMatchObject({ name: 'ok.md', text: '正文' });

    const failing: DraftStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadSessionDraft(failing, 's1')).toEqual({ draft: '', pending: [] });
    expect(saveSessionDraft(failing, 's1', '草稿', [])).toBe(false);
    expect(saveSessionDraft(failing, 's1', '', [])).toBe(false);
  });
});

describe('composer keyboard rules', () => {
  it('detects compact or coarse-pointer layouts', () => {
    expect(isCompactTouchComposer(360, false)).toBe(true);
    expect(isCompactTouchComposer(720, false)).toBe(true);
    expect(isCompactTouchComposer(721, false)).toBe(false);
    expect(isCompactTouchComposer(1280, true)).toBe(true);
    expect(isCompactTouchComposer(1280, false)).toBe(false);
    expect(isCompactTouchComposer(undefined, false)).toBe(false);
  });

  it('sends on desktop Enter, keeps Shift+Enter newline, and uses newline on touch layouts', () => {
    const desktop = { isTouchLayout: false };
    const touch = { isTouchLayout: true };
    expect(shouldSubmitOnEnter({ key: 'Enter', shiftKey: false }, desktop)).toBe(true);
    expect(shouldSubmitOnEnter({ key: 'Enter', shiftKey: true }, desktop)).toBe(false);
    expect(shouldSubmitOnEnter({ key: 'Enter', shiftKey: false, altKey: true }, desktop)).toBe(false);
    expect(shouldSubmitOnEnter({ key: 'Enter', shiftKey: false, isComposing: true }, desktop)).toBe(false);
    expect(shouldSubmitOnEnter({ key: 'a', shiftKey: false }, desktop)).toBe(false);
    expect(shouldSubmitOnEnter({ key: 'Enter', shiftKey: false }, touch)).toBe(false);
    expect(shouldSubmitOnEnter({ key: 'Enter', shiftKey: true }, touch)).toBe(false);
    expect(shouldSubmitOnEnter({ key: 'Enter', shiftKey: false, ctrlKey: true }, touch)).toBe(true);
    expect(shouldSubmitOnEnter({ key: 'Enter', shiftKey: false, metaKey: true }, touch)).toBe(true);
    expect(shouldSubmitOnEnter({ key: 'Enter', shiftKey: true, ctrlKey: true }, touch)).toBe(false);
  });
});

describe('unbound-work errors, goal clear confirmation and goal slash entry', () => {
  it('restores the pending plan when approval turn never starts or ends with an API error', () => {
    expect(shouldRestorePlanAfterApproval({ started: false, observed: false, failed: false })).toBe(true);
    expect(shouldRestorePlanAfterApproval({ started: true, observed: true, failed: true })).toBe(true);
    expect(shouldRestorePlanAfterApproval({ started: true, observed: true, failed: false })).toBe(false);
    expect(shouldRestorePlanAfterApproval({ started: true, observed: false, failed: false })).toBe(false);
  });

  it('turns unbound-work errors into author-facing copy with a binding CTA flag', () => {
    const raw = '当前对话还没有绑定作品。先用 create_work 新建一部并绑定，或 list_works 看看已有作品再用 switch_work 切换。';
    expect(isUnboundWorkError(raw)).toBe(true);
    expect(isUnboundWorkError('普通错误')).toBe(false);
    expect(authorFriendlyError(raw)).toBe('当前对话还没有绑定作品。请先新建一部作品或选择已有作品，再继续写作。');
    expect(authorFriendlyError(raw)).not.toContain('create_work');
    expect(authorFriendlyError('模型接口返回 500')).toBe('模型接口返回 500');
  });

  it('builds a dangerous clear-goal confirmation and truncates long objectives', () => {
    expect(goalClearConfirmMessage({ objective: '写完第一卷' })).toContain('「写完第一卷」');
    expect(goalClearConfirmMessage({ objective: '写完第一卷' })).toContain('确定清除长期目标');
    const longMessage = goalClearConfirmMessage({ objective: '长'.repeat(120) });
    expect(longMessage).toContain('…');
    expect(Array.from(longMessage).length).toBeLessThan(140);
    const request = goalClearConfirmRequest({ objective: '写完第一卷' });
    expect(request.title).toBe('清除长期目标？');
    expect(request.tone).toBe('danger');
    expect(request.confirmLabel).toBe('清除目标');
    expect(request.cancelLabel).toBe('保留目标');
    expect(request.message).toContain('「写完第一卷」');
  });

  it('adds a start-goal item to the slash palette without disturbing existing command order', () => {
    const items = filterSlashItems('/', [], SessionMode.Long);
    expect(items.slice(0, 3).map((item) => item.token)).toEqual(['/goal', '/goal resume', '/goal pause']);
    const start = items.find((item) => item.id === 'goal-start');
    expect(start).toMatchObject({
      kind: 'command',
      token: '/goal',
      label: '开始长期目标…',
      insertText: '/goal ',
    });
    expect(filterSlashItems('/goal', [], SessionMode.Long).some((item) => item.id === 'goal-start')).toBe(true);
    expect(filterSlashItems('/pl', [], SessionMode.Long).map((item) => item.token)).toEqual(['/plan', '/plan off']);
  });
});

describe('MessageView defaults and unbound-work CTA', () => {
  it('renders the final body directly without a collapsible body block', () => {
    const message: ChatMessage = {
      id: 'm1',
      role: 'assistant',
      parts: [{ type: 'text', text: '最终正文第一段。\n\n第二段。' }],
    };
    const html = renderToStaticMarkup(createElement(MessageView, { message }));
    expect(html).toContain('最终正文第一段');
    expect(html).toContain('第二段');
    expect(html).not.toContain('<details');
    expect(html).not.toContain('message-block--body');
  });

  it('shows a friendly unbound-work message and binding button inside tool details', () => {
    const message: ChatMessage = {
      id: 'm2',
      role: 'assistant',
      parts: [
        {
          type: 'dynamic-tool',
          toolName: 'write_chapter',
          toolCallId: 'call1',
          state: 'output-error',
          input: { chapterNo: 1 },
          errorText: '当前对话还没有绑定作品。先用 create_work 新建一部并绑定。',
        },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(MessageView, { message, streaming: true, onOpenWorkspace: () => undefined }),
    );
    expect(html).toContain('需要绑定作品');
    expect(html).toContain('去绑定作品');
    expect(html).toContain('当前对话还没有绑定作品。请先新建一部作品或选择已有作品，再继续写作。');
    expect(html).not.toContain('create_work');
  });

  it('shows refusal text instead of a generic tool failure', () => {
    const message: ChatMessage = {
      id: 'm3',
      role: 'assistant',
      parts: [
        {
          type: 'dynamic-tool',
          toolName: 'write_chapter',
          toolCallId: 'call2',
          state: 'output-available',
          input: {},
          output: '无法执行：当前处于计划模式，不能写入。',
        },
      ],
    };
    const html = renderToStaticMarkup(createElement(MessageView, { message, streaming: true }));
    expect(html).toContain('无法执行：当前处于计划模式，不能写入。');
    expect(html).toContain('未执行');
  });
});
