import { describe, expect, it } from 'vitest';
import type { AttachmentInput } from '../src/core/attachments.js';
import { createComposerSubmitter } from '../src/app/composer-submission.js';

const FILE: AttachmentInput = { name: '参考.md', mime: 'text/markdown', bytes: 12, text: '雨夜设定' };

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface ComposerState {
  draft: string;
  attachments: readonly AttachmentInput[];
  sending: boolean;
  error: string | null;
}

function createHarness() {
  const state: ComposerState = { draft: '写第一章', attachments: [FILE], sending: false, error: null };
  const events: string[] = [];
  let current = true;
  const submitter = createComposerSubmitter({
    isCurrent: () => current,
    onSendingChange: (sending) => {
      state.sending = sending;
      events.push(sending ? 'sending' : 'idle');
    },
    onAccepted: () => {
      state.draft = '';
      state.attachments = [];
      state.error = null;
      events.push('cleared');
    },
    onError: (message) => {
      state.error = message;
      events.push('error');
    },
  });
  const resetDraft = (draft: string): void => {
    state.draft = draft;
  };
  const detach = (): void => {
    current = false;
  };
  return { state, events, submitter, resetDraft, detach };
}

describe('composer submission lifecycle', () => {
  it('keeps the draft while awaiting admission, then clears at acceptance without waiting for the turn', async () => {
    const deferred = createDeferred<boolean>();
    const { state, events, submitter } = createHarness();
    const accepts: Array<() => void> = [];
    const running = submitter.submit({ text: '写第一章', attachments: [FILE] }, async (_snapshot, accept) => {
      accepts.push(accept);
      return deferred.promise;
    });
    expect(state).toMatchObject({ draft: '写第一章', attachments: [FILE], sending: true, error: null });
    expect(events).toEqual(['sending']);

    accepts[0]!();
    expect(state).toMatchObject({ draft: '', attachments: [], sending: false, error: null });
    expect(events).toEqual(['sending', 'idle', 'cleared']);

    deferred.resolve(true);
    await expect(running).resolves.toBe(true);
    expect(state).toMatchObject({ draft: '', attachments: [], sending: false });
  });

  it('clears immediately on acceptance and leaves later typing alone when the turn settles', async () => {
    const deferred = createDeferred<boolean>();
    const { state, events, submitter, resetDraft } = createHarness();
    const running = submitter.submit({ text: '写第一章', attachments: [FILE] }, async (_snapshot, accept) => {
      accept();
      accept();
      return deferred.promise;
    });
    expect(state).toMatchObject({ draft: '', attachments: [], sending: false, error: null });
    expect(events.filter((event) => event === 'cleared')).toHaveLength(1);

    resetDraft('下一句先写在这');
    deferred.resolve(true);
    await expect(running).resolves.toBe(true);
    expect(state).toMatchObject({ draft: '下一句先写在这', sending: false, error: null });
    expect(events.filter((event) => event === 'cleared')).toHaveLength(1);
  });

  it('does not write an error into the composer when the send throws after acceptance', async () => {
    const { state, events, submitter, resetDraft } = createHarness();
    const running = submitter.submit({ text: '写第一章', attachments: [FILE] }, async (_snapshot, accept) => {
      accept();
      resetDraft('运行中写的新草稿');
      throw new Error('整轮运行中抛出的错误');
    });
    await expect(running).resolves.toBe(true);
    expect(state).toMatchObject({ draft: '运行中写的新草稿', attachments: [], sending: false, error: null });
    expect(events).not.toContain('error');
  });

  it('keeps the draft, unlocks input and reports the message when admission throws or returns false', async () => {
    const throwing = createHarness();
    const rejected = throwing.submitter.submit({ text: '写第一章', attachments: [FILE] }, async () => {
      throw new Error('附件保存失败');
    });
    await expect(rejected).resolves.toBe(false);
    expect(throwing.state).toMatchObject({ draft: '写第一章', attachments: [FILE], sending: false, error: '附件保存失败' });
    expect(throwing.events).not.toContain('cleared');

    const refusing = createHarness();
    const lateAccepts: Array<() => void> = [];
    const refused = refusing.submitter.submit({ text: '写第一章', attachments: [FILE] }, async (_snapshot, accept) => {
      lateAccepts.push(accept);
      return false;
    });
    await expect(refused).resolves.toBe(false);
    // A callback invoked after settlement must not clear the preserved draft.
    lateAccepts[0]!();
    expect(refusing.state).toMatchObject({ draft: '写第一章', attachments: [FILE], sending: false });
    expect(refusing.events).not.toContain('cleared');
  });

  it('refuses a second submission while one is in flight and accepts again after it settles', async () => {
    const deferred = createDeferred<boolean>();
    const { submitter } = createHarness();
    let firstSendCalls = 0;
    let secondSendCalls = 0;
    const first = submitter.submit({ text: '第一条', attachments: [] }, async (_snapshot, accept) => {
      firstSendCalls += 1;
      accept();
      return deferred.promise;
    });
    const second = await submitter.submit({ text: '第二条', attachments: [] }, async () => {
      secondSendCalls += 1;
      return true;
    });
    expect(second).toBe(false);
    expect(secondSendCalls).toBe(0);
    expect(firstSendCalls).toBe(1);
    deferred.resolve(true);
    await expect(first).resolves.toBe(true);

    const third = await submitter.submit({ text: '第三条', attachments: [] }, async (_snapshot, accept) => {
      accept();
      return true;
    });
    expect(third).toBe(true);
  });

  it('ignores acceptance, failure and unlock writes from a detached composer', async () => {
    const deferred = createDeferred<boolean>();
    const { state, events, submitter, detach } = createHarness();
    const accepts: Array<() => void> = [];
    const running = submitter.submit({ text: '写第一章', attachments: [FILE] }, async (_snapshot, accept) => {
      accepts.push(accept);
      return deferred.promise;
    });
    detach();
    const before = { ...state };
    const eventCount = events.length;
    accepts[0]!();
    deferred.resolve(false);
    await expect(running).resolves.toBe(false);
    expect(state).toEqual(before);
    expect(events).toHaveLength(eventCount);
  });
});
