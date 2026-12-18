import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { compactSessionContext } from '../src/core/compaction.js';
import {
  loadRecentMessageWindow,
  loadRecentVisibleMessages,
  messagesAfterCutoff,
} from '../src/core/history.js';
import type { HarnessRepository } from '../src/core/repository.js';
import type { StoredMessage } from '../src/core/types.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

function stored(sessionId: string, id: string, createdAt: number): StoredMessage {
  return {
    id,
    sessionId,
    role: 'user',
    parts: [{ type: 'text', text: `消息 ${id}` }],
    createdAt,
  };
}

async function eachRepo(run: (name: string, repo: HarnessRepository) => Promise<void>): Promise<void> {
  const memory = createMemoryRepository();
  const dbName = `novel-harness-paging-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const db = await openHarnessDatabase(dbName);
  try {
    await run('memory', memory);
    await run('indexeddb', createIdbRepository(db));
  } finally {
    db.close();
    await deleteHarnessDatabase(dbName);
  }
}

async function seed(repo: HarnessRepository): Promise<string> {
  const session = await repo.createSession({ mode: null });
  const other = await repo.createSession({ mode: null });
  const rows = [
    stored(session.id, 'm-c', 100),
    stored(session.id, 'm-a', 100),
    stored(session.id, 'm-b', 100),
    stored(session.id, 'm-d', 200),
    stored(session.id, 'm-f', 300),
    stored(session.id, 'm-e', 300),
    stored(session.id, 'notice', 400),
    stored(other.id, 'other-1', 100),
  ];
  for (const row of rows) await repo.putMessage(row);
  return session.id;
}

describe('message cursor pagination (memory + IndexedDB)', () => {
  it('walks every page backwards without duplicates or gaps, including same-timestamp ties', async () => {
    await eachRepo(async (name, repo) => {
      const sessionId = await seed(repo);
      const everything = await repo.listMessages(sessionId);
      expect(everything.map((message) => message.id), name).toEqual([
        'm-a', 'm-b', 'm-c', 'm-d', 'm-e', 'm-f', 'notice',
      ]);
      const pages: string[][] = [];
      let before: { createdAt: number; id: string } | undefined;
      for (let guard = 0; guard < 10; guard += 1) {
        const page = await repo.listMessagePage(sessionId, {
          limit: 2,
          ...(before === undefined ? {} : { before }),
        });
        pages.push(page.messages.map((message) => message.id));
        expect(page.hasMore, name).toBe(pages.length < 4);
        if (!page.hasMore) break;
        const oldest = page.messages[0]!;
        before = { createdAt: oldest.createdAt, id: oldest.id };
      }
      expect(pages, name).toEqual([
        ['m-f', 'notice'],
        ['m-d', 'm-e'],
        ['m-b', 'm-c'],
        ['m-a'],
      ]);
      const rebuilt = pages.reverse().flat();
      expect(rebuilt, name).toEqual(everything.map((message) => message.id));
      expect(await repo.countMessages(sessionId), name).toBe(7);
      const empty = await repo.listMessagePage('missing-session', { limit: 30 });
      expect(empty, name).toEqual({ messages: [], hasMore: false });
      expect(await repo.countMessages('missing-session'), name).toBe(0);
    });
  });

  it('clamps page limits and rejects malformed cursors', async () => {
    await eachRepo(async (name, repo) => {
      const sessionId = await seed(repo);
      const single = await repo.listMessagePage(sessionId, { limit: 0 });
      expect(single.messages.map((message) => message.id), name).toEqual(['notice']);
      expect(single.hasMore, name).toBe(true);
      const huge = await repo.listMessagePage(sessionId, { limit: 1000 });
      expect(huge.messages, name).toHaveLength(7);
      expect(huge.hasMore, name).toBe(false);
      const fallback = await repo.listMessagePage(sessionId, { limit: Number.NaN });
      expect(fallback.messages, name).toHaveLength(7);
      await expect(
        repo.listMessagePage(sessionId, { limit: 30, before: { createdAt: Number.NaN, id: 'x' } }),
        name,
      ).rejects.toThrow('消息分页游标无效');
      await expect(
        repo.listMessagePage(sessionId, { limit: 30, before: { createdAt: 100, id: '' } }),
        name,
      ).rejects.toThrow('消息分页游标无效');
    });
  });

  it('moves internal reads to paged queries and keeps existing listMessages only for compatibility', async () => {
    const dbName = `novel-harness-paging-upgrade-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const old = await openDB(dbName, 7, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('messages')) {
          const store = db.createObjectStore('messages', { keyPath: 'id' });
          store.createIndex('by-session', 'sessionId');
        }
      },
    });
    await old.put('messages', stored('s1', 'old-2', 200));
    await old.put('messages', stored('s1', 'old-1', 100));
    old.close();
    const upgraded = await openHarnessDatabase(dbName);
    try {
      expect(upgraded.version).toBe(8);
      const repo = createIdbRepository(upgraded);
      const page = await repo.listMessagePage('s1', { limit: 1 });
      expect(page).toEqual({ messages: [stored('s1', 'old-2', 200)], hasMore: true });
      const older = await repo.listMessagePage('s1', {
        limit: 1,
        before: { createdAt: 200, id: 'old-2' },
      });
      expect(older).toEqual({ messages: [stored('s1', 'old-1', 100)], hasMore: false });
      expect(await repo.countMessages('s1')).toBe(2);
    } finally {
      upgraded.close();
      await deleteHarnessDatabase(dbName);
    }
  });
});

function bigMessage(sessionId: string, index: number, chars: number): StoredMessage {
  return {
    id: `m-${String(index).padStart(4, '0')}`,
    sessionId,
    role: index % 2 === 0 ? 'user' : 'assistant',
    parts: [{ type: 'text', text: `${index}:` + '字'.repeat(chars) }],
    createdAt: 1000 + index,
  };
}

function boundedRepo(base: HarnessRepository): {
  repo: HarnessRepository;
  pageCalls: Array<{ limit: number; before?: { createdAt: number; id: string } }>;
  fullReads: () => number;
} {
  const pageCalls: Array<{ limit: number; before?: { createdAt: number; id: string } }> = [];
  let fullReads = 0;
  const repo: HarnessRepository = {
    ...base,
    listMessagePage: async (sessionId, options) => {
      pageCalls.push(options);
      return base.listMessagePage(sessionId, options);
    },
    listMessages: async () => {
      fullReads += 1;
      throw new Error('生产路径不应全量读取消息');
    },
  };
  return { repo, pageCalls, fullReads: () => fullReads };
}

describe('bounded model context and compaction reads', () => {
  it('reads only enough newest pages to satisfy the window budget', async () => {
    const base = createMemoryRepository();
    const session = await base.createSession({ mode: 'long' });
    for (let index = 0; index < 120; index += 1) await base.putMessage(bigMessage(session.id, index, 1_000));
    const { repo, pageCalls, fullReads } = boundedRepo(base);
    const window = await loadRecentMessageWindow(repo, session.id, { pageSize: 5, minChars: 1500 });
    expect(window.messages).toHaveLength(5);
    expect(window.reachedStart).toBe(false);
    expect(pageCalls).toHaveLength(1);
    expect(fullReads()).toBe(0);

    const visible = await loadRecentVisibleMessages(repo, session, { budgetChars: 2_000 });
    expect(visible.length).toBeGreaterThan(5);
    expect(visible.length).toBeLessThan(120);
    expect(pageCalls.length).toBeLessThan(4);
    expect(fullReads()).toBe(0);
  });

  it('compacts a very large session through bounded pages without calling full listMessages', async () => {
    const base = createMemoryRepository();
    const session = await base.createSession({ mode: 'long' });
    for (let index = 0; index < 200; index += 1) await base.putMessage(bigMessage(session.id, index, 1_500));
    const { repo, pageCalls, fullReads } = boundedRepo(base);
    const fresh = (await repo.getSession(session.id))!;
    const result = await compactSessionContext({
      repo,
      session: fresh,
      settings: { baseUrl: 'http://127.0.0.1:1/v1', apiKey: '', model: 'mock', headersJson: '' },
      mode: 'auto',
      contextWindowTokens: 40_000,
      thresholdPercent: 50,
      summarize: async () => '这是有界压缩的摘要。',
    });
    expect(result.compacted).toBe(true);
    expect(result.throughMessageId).not.toBeNull();
    expect(pageCalls.length).toBeLessThan(Math.ceil(200 / 30));
    expect(fullReads()).toBe(0);
    const updated = (await repo.getSession(session.id))!;
    expect(updated.contextSummary).toBe('这是有界压缩的摘要。');
    expect(updated.contextCutoffMessageId).toBe(result.throughMessageId);
    expect(result.beforeChars).toBeGreaterThan(100_000);
    expect(result.messageCount).toBeGreaterThan(3);

    // 压缩后的 cutoff 让后续可见窗口只保留摘要之后的最近消息。
    const after = await loadRecentVisibleMessages(repo, updated, { budgetChars: 4_000 });
    expect(after.length).toBeGreaterThan(0);
    expect(messagesAfterCutoff(await base.listMessages(session.id), updated).length).toBe(after.length);
  });
});
