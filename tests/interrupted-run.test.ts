import { describe, expect, it } from 'vitest';
import { isInterruptedRunTail } from '../src/app/interrupted-run.js';
import type { StoredMessage } from '../src/core/types.js';

function message(role: 'user' | 'assistant', status?: 'done' | 'error' | 'interrupted'): StoredMessage {
  return {
    id: `${role}-${status ?? 'plain'}`,
    sessionId: 's1',
    role,
    parts: [{ type: 'text', text: 'x' }],
    ...(status === undefined ? {} : { metadata: { status } }),
    createdAt: 1,
  };
}

describe('isInterruptedRunTail', () => {
  it('is true when the last stored message is an orphan user message and nothing is running', () => {
    expect(isInterruptedRunTail([message('assistant', 'done'), message('user')], false)).toBe(true);
    expect(isInterruptedRunTail([message('user')], false)).toBe(true);
  });

  it('is false while that session still has an active run', () => {
    expect(isInterruptedRunTail([message('user')], true)).toBe(false);
  });

  it('is false after a completed, failed or explicitly interrupted assistant turn', () => {
    expect(isInterruptedRunTail([message('user'), message('assistant', 'done')], false)).toBe(false);
    expect(isInterruptedRunTail([message('user'), message('assistant', 'error')], false)).toBe(false);
    expect(isInterruptedRunTail([message('user'), message('assistant', 'interrupted')], false)).toBe(false);
  });

  it('is false for an empty session', () => {
    expect(isInterruptedRunTail([], false)).toBe(false);
  });
});
