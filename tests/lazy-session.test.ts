import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { HarnessRepository } from '../src/core/repository.js';
import {
  applyDraftSessionPatch,
  createDraftSession,
  draftPersistPatch,
  hasDraftPersistPatch,
  NEW_SESSION_TITLE,
} from '../src/app/session-draft.js';
import { createIdbRepository, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

function repoBackends(): Array<{ name: string; make: () => Promise<HarnessRepository> }> {
  let counter = 0;
  return [
    { name: 'memory', make: async () => createMemoryRepository() },
    {
      name: 'indexeddb',
      make: async () => {
        counter += 1;
        const db = await openHarnessDatabase(`novel-harness-lazy-session-${counter}`);
        return createIdbRepository(db);
      },
    },
  ];
}

describe('in-memory draft sessions', () => {
  it('creates a blank unsaved session shape', () => {
    expect(createDraftSession('draft-1', 100)).toEqual({
      id: 'draft-1',
      title: NEW_SESSION_TITLE,
      mode: null,
      workspaceId: null,
      createdAt: 100,
      updatedAt: 100,
    });
  });

  it('applies mode, work, plan and goal patches without mutating the previous draft', () => {
    const draft = createDraftSession('draft-1', 100);
    const goal = {
      id: 'goal-1',
      revision: 1,
      objective: '写完第一卷',
      phase: 'active' as const,
      roundsStarted: 0,
      maxGoalRounds: 3,
      createdAt: 150,
      updatedAt: 150,
    };
    const patched = applyDraftSessionPatch(
      draft,
      {
        mode: 'long',
        workspaceId: 'work-1',
        planMode: true,
        planReview: { plan: '先写第一章', submittedAt: 160 },
        goal,
        todos: [{ content: '列大纲', status: 'pending' }],
      },
      200,
    );
    expect(draft.mode).toBeNull();
    expect(draft.workspaceId).toBeNull();
    expect(patched).toMatchObject({
      mode: 'long',
      workspaceId: 'work-1',
      planMode: true,
      planReview: { plan: '先写第一章', submittedAt: 160 },
      goal,
      todos: [{ content: '列大纲', status: 'pending' }],
      updatedAt: 200,
    });
    expect(patched.todos).not.toBe(draft.todos);

    const cleared = applyDraftSessionPatch(
      patched,
      { mode: null, workspaceId: null, goal: null, planReview: null, planMode: false },
      300,
    );
    expect(cleared).toMatchObject({
      mode: null,
      workspaceId: null,
      goal: null,
      planReview: null,
      planMode: false,
      updatedAt: 300,
    });
    expect(patched.mode).toBe('long');
  });

  it('only emits extra persistence fields for non-blank draft state', () => {
    const draft = createDraftSession('draft-1', 100);
    expect(draftPersistPatch(draft)).toEqual({});
    expect(hasDraftPersistPatch({})).toBe(false);

    const withState = applyDraftSessionPatch(
      draft,
      { mode: 'short', workspaceId: 'work-1', planMode: true, goal: null },
      200,
    );
    const patch = draftPersistPatch(withState);
    expect(patch).toEqual({ planMode: true, goal: null });
    expect(hasDraftPersistPatch(patch)).toBe(true);
  });
});

describe.each(repoBackends())('session creation with an explicit draft id ($name)', ({ make }) => {
  it('persists the draft under the same id with its carried mode and work', async () => {
    const repo = await make();
    const draft = applyDraftSessionPatch(
      createDraftSession('session-draft-fixed-id', 100),
      { mode: 'long', workspaceId: 'work-1' },
      200,
    );
    const created = await repo.createSession({
      id: draft.id,
      mode: draft.mode,
      workspaceId: draft.workspaceId,
    });
    expect(created.id).toBe(draft.id);
    expect(await repo.getSession(draft.id)).toMatchObject({
      id: draft.id,
      title: NEW_SESSION_TITLE,
      mode: 'long',
      workspaceId: 'work-1',
    });
    expect((await repo.listSessions()).map((session) => session.id)).toContain(draft.id);
  });

  it('still generates a unique id when none is supplied', async () => {
    const repo = await make();
    const first = await repo.createSession({ mode: null });
    const second = await repo.createSession({ mode: null });
    expect(first.id).not.toBe(second.id);
  });
});
