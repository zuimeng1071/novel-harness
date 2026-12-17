import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createMemoryRepository } from '../src/store/memory.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import type { HarnessRepository } from '../src/core/repository.js';
import type { StoredAttachment } from '../src/core/types.js';

const goal = {
  id: 'goal-abc',
  revision: 3,
  objective: '写完第一卷',
  phase: 'active' as const,
  roundsStarted: 2,
  maxGoalRounds: 12,
  createdAt: 10,
  updatedAt: 20,
};

const attachment: StoredAttachment = {
  id: 'att-1',
  sessionId: 'ignored',
  name: '参考样章.txt',
  mime: 'text/plain',
  bytes: 24,
  chars: 8,
  createdAt: 100,
  text: '雨夜里的样章正文',
};

async function makeRepos(): Promise<Array<{ name: string; repo: HarnessRepository; cleanup: () => Promise<void> }>> {
  const memory = createMemoryRepository();
  const dbName = `novel-harness-task-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const db = await openHarnessDatabase(dbName);
  return [
    { name: 'memory', repo: memory, cleanup: async () => memory.reset() },
    {
      name: 'indexeddb',
      repo: createIdbRepository(db),
      cleanup: async () => {
        db.close();
        await deleteHarnessDatabase(dbName);
      },
    },
  ];
}

describe('task state persistence', () => {
  it('persists goal/plan/todos and attachments and cascades attachment deletion with the session', async () => {
    const repos = await makeRepos();
    for (const { name, repo, cleanup } of repos) {
        try {
          const session = await repo.createSession({ mode: 'long' });
          await repo.updateSession(session.id, {
            goal,
            planMode: true,
            planReview: { plan: '# 第一卷计划\n\n1. 写第一章', submittedAt: 500 },
            todos: [
              { content: '写第一章', status: 'in_progress' },
              { content: '校对', status: 'pending' },
            ],
          });
          const stored = await repo.getSession(session.id);
          expect(stored?.goal, name).toEqual(goal);
          expect(stored?.planMode, name).toBe(true);
          expect(stored?.planReview, name).toEqual({ plan: '# 第一卷计划\n\n1. 写第一章', submittedAt: 500 });
          expect(stored?.todos, name).toEqual([
            { content: '写第一章', status: 'in_progress' },
            { content: '校对', status: 'pending' },
          ]);

          await repo.putAttachment({ ...attachment, sessionId: session.id });
          const other = await repo.createSession({ mode: null });
          await repo.putAttachment({ ...attachment, id: 'att-2', sessionId: other.id, name: '另一份.txt', text: '别的会话' });
          const refs = await repo.listAttachments(session.id);
          expect(refs, name).toEqual([
            {
              id: 'att-1',
              name: '参考样章.txt',
              mime: 'text/plain',
              bytes: 24,
              chars: 8,
              createdAt: 100,
            },
          ]);
          expect(refs[0], name).not.toHaveProperty('text');
          expect((await repo.getAttachment(session.id, 'att-1'))?.text, name).toBe('雨夜里的样章正文');
          expect(await repo.getAttachment(session.id, 'att-2'), name).toBeNull();

          await repo.updateSession(session.id, { goal: { ...goal, phase: 'paused', revision: 4, updatedAt: 30 }, planMode: false, planReview: null });
          const paused = await repo.getSession(session.id);
          expect(paused?.goal?.phase, name).toBe('paused');
          expect(paused?.planMode, name).toBe(false);
          expect(paused?.planReview, name).toBeNull();

          await repo.deleteSession(session.id);
          expect(await repo.listAttachments(session.id), name).toEqual([]);
          expect(await repo.getAttachment(session.id, 'att-1'), name).toBeNull();
          // 另一个会话的附件不受影响。
          expect((await repo.getAttachment(other.id, 'att-2'))?.text, name).toBe('别的会话');
        } finally {
          await cleanup();
        }
    }
  });
});
