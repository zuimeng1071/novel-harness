import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { deleteHarnessDatabase, openHarnessDatabase, createIdbRepository } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';
import type { HarnessRepository } from '../src/core/repository.js';
import {
  chapterPath,
  countChars,
  normalizeChapterBody,
  normalizeDocumentPath,
  buildStoryContext,
  nextChapterNo,
} from '../src/core/workspace.js';
import { trimMessagesForModel } from '../src/core/history.js';
import type { ChatMessage } from '../src/core/types.js';

describe('workspace helpers', () => {
  it('normalizes safe markdown document paths', () => {
    expect(normalizeDocumentPath(' outline ')).toBe('outline.md');
    expect(normalizeDocumentPath('chapters\\001-启程')).toBe('chapters/001-启程.md');
    expect(normalizeDocumentPath('a//./b.md')).toBe('a/b.md');
  });

  it('rejects path traversal and absolute paths', () => {
    expect(() => normalizeDocumentPath('../secret.md')).toThrow(/\.\./);
    expect(() => normalizeDocumentPath('/etc/passwd')).toThrow(/相对路径/);
    expect(() => normalizeDocumentPath('C:\\book\\a.md')).toThrow(/相对路径/);
    expect(() => normalizeDocumentPath('')).toThrow(/不能为空/);
  });

  it('counts unicode code points and ignores whitespace', () => {
    expect(countChars('你好，世界\n')).toBe(5);
    expect(countChars('𠀀 a')).toBe(2);
  });

  it('builds chapter paths and computes the next chapter', () => {
    expect(chapterPath(1, '一只碗')).toBe('chapters/001-一只碗.md');
    const docs = [
      { workspaceId: 'w', path: 'chapters/001-a.md', title: 'a', content: '', createdAt: 1, updatedAt: 1 },
      { workspaceId: 'w', path: 'chapters/004-b.md', title: 'b', content: '', createdAt: 1, updatedAt: 1 },
    ];
    expect(nextChapterNo(docs)).toBe(5);
    const context = buildStoryContext(docs, 5);
    expect(context).toContain('第 5 章');
    expect(context).toContain('第 4 章');
  });

  it('strips only a duplicated leading chapter heading and keeps the prose intact', () => {
    expect(normalizeChapterBody('# 第 1 章 一只碗\n\n天刚亮，林青挑满了水缸。', '一只碗')).toBe(
      '天刚亮，林青挑满了水缸。',
    );
    expect(normalizeChapterBody('第1章 一只碗\n天刚亮。', '一只碗')).toBe('天刚亮。');
    expect(normalizeChapterBody('**第 2 章：夜雨**\n\n雨下了一夜。', '夜雨')).toBe('雨下了一夜。');
    expect(normalizeChapterBody('一只碗\n\n天刚亮。', '一只碗')).toBe('天刚亮。');
    expect(normalizeChapterBody('《一只碗》\n\n天刚亮。', '一只碗')).toBe('天刚亮。');
    expect(normalizeChapterBody('第一天清晨，他推开门。\n\n门外没人。', '一只碗')).toBe(
      '第一天清晨，他推开门。\n\n门外没人。',
    );
    expect(normalizeChapterBody('雨夜，他推开门走了进去。\n\n门外没人。', '雨夜')).toBe(
      '雨夜，他推开门走了进去。\n\n门外没人。',
    );
    expect(normalizeChapterBody('第一章写得不好，他删了重写。\n后面还有正文。', '一只碗')).toBe(
      '第一章写得不好，他删了重写。\n后面还有正文。',
    );
    expect(normalizeChapterBody('开头一句。\n# 第 1 章 一只碗\n后面。', '一只碗')).toBe(
      '开头一句。\n# 第 1 章 一只碗\n后面。',
    );
    expect(normalizeChapterBody('# 第 1 章 一只碗\n\n', '一只碗')).toBe('');
    expect(normalizeChapterBody('   ', '一只碗')).toBe('');
  });

  it('trims old history at a user boundary', () => {
    const message = (id: string, role: 'user' | 'assistant', text: string): ChatMessage => ({
      id,
      role,
      parts: [{ type: 'text', text: text.repeat(20) }],
    });
    const trimmed = trimMessagesForModel(
      [message('u1', 'user', 'a'), message('a1', 'assistant', 'b'), message('u2', 'user', 'c'), message('a2', 'assistant', 'd')],
      80,
    );
    expect(trimmed[0]?.role).toBe('user');
    expect(trimmed.at(-1)?.id).toBe('a2');
    expect(trimmed.some((item) => item.id === 'a1')).toBe(false);
  });
});

describe('repository semantics', () => {
  const memory = createMemoryRepository();
  const repos: Array<{ name: string; make: () => Promise<{ repo: HarnessRepository; cleanup: () => Promise<void> }> }> = [
    {
      name: 'memory',
      make: async () => ({ repo: memory, cleanup: async () => memory.reset() }),
    },
    {
      name: 'indexeddb',
      make: async () => {
        const name = `novel-harness-test-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const db = await openHarnessDatabase(name);
        return {
          repo: createIdbRepository(db),
          cleanup: async () => {
            db.close();
            await deleteHarnessDatabase(name);
          },
        };
      },
    },
  ];

  for (const entry of repos) {
    it(`${entry.name}: binds works to sessions and deleting a session keeps work documents`, async () => {
      const { repo, cleanup } = await entry.make();
      try {
        const work = await repo.createWork({ title: '杂役剑式' });
        const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
        expect(session.title).toBe('新会话');
        expect(session.mode).toBe('long');
        expect(session.workspaceId).toBe(work.id);
        expect((await repo.listWorks()).map((item) => item.title)).toContain('杂役剑式');
        expect((await repo.listSessions()).map((s) => s.id)).toContain(session.id);

        await repo.updateSession(session.id, { title: '开书讨论', mode: 'framework' });
        const renamed = await repo.getSession(session.id);
        expect(renamed?.title).toBe('开书讨论');
        expect(renamed?.mode).toBe('framework');
        await repo.updateSession(session.id, { workspaceId: null });
        expect((await repo.getSession(session.id))?.workspaceId).toBeNull();
        await repo.updateSession(session.id, { workspaceId: work.id });

        const now = Date.now();
        await repo.putMessage({
          id: 'm1',
          sessionId: session.id,
          role: 'user',
          parts: [{ type: 'text', text: '第一章' }],
          createdAt: now,
        });
        expect((await repo.listMessages(session.id))[0]?.parts).toEqual([{ type: 'text', text: '第一章' }]);

        await repo.putDocument({
          workspaceId: work.id,
          path: 'chapters/001-启程.md',
          title: '第 1 章 启程',
          content: '正文',
          createdAt: now,
          updatedAt: now,
        });
        expect((await repo.getDocument(work.id, 'chapters/001-启程.md'))?.content).toBe('正文');
        const updated = await repo.getDocument(work.id, 'chapters/001-启程.md');
        await repo.putDocument({ ...updated!, content: '修改后的正文' });
        expect((await repo.getDocument(work.id, 'chapters/001-启程.md'))?.content).toBe('修改后的正文');

        const second = await repo.createSession({ mode: null, workspaceId: work.id });
        await repo.deleteSession(session.id);
        expect(await repo.getSession(session.id)).toBeNull();
        expect(await repo.listMessages(session.id)).toEqual([]);
        // 文档属于作品，不随一场对话删除而消失。
        expect((await repo.getDocument(work.id, 'chapters/001-启程.md'))?.content).toBe('修改后的正文');
        expect(await repo.getWork(work.id)).not.toBeNull();
        expect(await repo.getSession(second.id)).not.toBeNull();

        await repo.updateWork(work.id, { title: '杂役剑式·第一部' });
        expect((await repo.getWork(work.id))?.title).toBe('杂役剑式·第一部');
        await repo.deleteWork(work.id);
        expect(await repo.getWork(work.id)).toBeNull();
        expect(await repo.getDocument(work.id, 'chapters/001-启程.md')).toBeNull();
        expect((await repo.getSession(second.id))?.workspaceId).toBeNull();
      } finally {
        await cleanup();
      }
    });
  }

  afterEach(() => {
    memory.reset();
  });

  it('keeps default model settings and persists normalized overrides', async () => {
    const repo = createMemoryRepository();
    const initial = await repo.getSettings();
    expect(initial.baseUrl).toContain('deepseek');
    await repo.saveSettings({
      baseUrl: ' https://example.test/v1 ',
      apiKey: 'secret-value',
      model: ' my-model ',
      headersJson: '{}',
    });
    const saved = await repo.getSettings();
    expect(saved.baseUrl).toBe('https://example.test/v1');
    expect(saved.model).toBe('my-model');
  });
});
