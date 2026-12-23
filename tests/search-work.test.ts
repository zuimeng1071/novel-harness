import { describe, expect, it } from 'vitest';
import {
  documentSearchTerms,
  querySearchTerms,
  searchWorkDocuments,
  splitSearchChunks,
} from '../src/core/search.js';
import { createWritingTools } from '../src/core/tools.js';
import type { StoredDocument } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

function doc(path: string, content: string, title?: string): StoredDocument {
  return {
    workspaceId: 'work-1',
    path,
    title: title ?? path,
    content,
    createdAt: 1,
    updatedAt: 1,
  };
}

function chapter(no: number, title: string, content: string): StoredDocument {
  return doc(
    `chapters/${String(no).padStart(3, '0')}-${title}.md`,
    content,
    `第 ${no} 章 ${title}`,
  );
}

describe('search tokenization and chunking', () => {
  it('tokenizes Chinese bigrams/unigrams and Latin/digit words case-insensitively', () => {
    expect(querySearchTerms('账册被涂改')).toEqual(['账册', '册被', '被涂', '涂改']);
    expect(querySearchTerms('林')).toEqual(['林']);
    expect(querySearchTerms('井边 API 2025')).toEqual(['井边', 'api', '2025']);
    expect(querySearchTerms('  。，')).toEqual([]);
    expect(documentSearchTerms('林青')).toEqual(['林', '青', '林青']);
    expect(documentSearchTerms('API v2')).toEqual(['api', 'v2']);
  });

  it('splits paragraphs and oversized paragraphs at sentence boundaries', () => {
    expect(splitSearchChunks('第一段\n\n第二段\n\n\n第三段')).toEqual(['第一段', '第二段', '第三段']);
    const long = `${'甲'.repeat(400)}。${'乙'.repeat(400)}`;
    const chunks = splitSearchChunks(long);
    expect(chunks).toHaveLength(2);
    expect(Array.from(chunks[0]!).length).toBe(401);
    expect(chunks[0]!.endsWith('。')).toBe(true);
    expect(Array.from(chunks[1]!).length).toBe(400);
    expect(chunks.join('')).toBe(long);
    const noPunctuation = '丙'.repeat(1_300);
    expect(splitSearchChunks(noPunctuation).map((chunk) => Array.from(chunk).length)).toEqual([600, 600, 100]);
  });
});

describe('searchWorkDocuments BM25 ranking, filters and snippets', () => {
  const docs = [
    chapter(1, '井边', '井边的账册被涂改。\n\n林青挑满了水。'),
    chapter(2, '夜探', '账册藏在井边。\n\n账册的页码不对。'),
    chapter(3, '杂役房', '林青在杂役房劈柴。'),
    doc('bible/characters.md', '林青：左眉有旧疤，知道账册的事。', '人物设定'),
    doc('bible/world.md', '井边有一口古井。', '世界观'),
    doc('notes/empty.md', '   \n\n  ', '空文档'),
    doc('style/latin.md', 'The API returns JSON for the chapter.', '英文样例'),
  ];

  it('ranks chunks matching more query terms higher and returns metadata', () => {
    const result = searchWorkDocuments(docs, '井边 账册');
    expect(result.searchedDocuments).toBe(6);
    expect(result.totalChunks).toBeGreaterThan(0);
    expect(result.hits[0]?.path).toBe('chapters/002-夜探.md');
    expect(result.hits[0]?.chapterNo).toBe(2);
    expect(result.hits[0]?.title).toBe('第 2 章 夜探');
    expect(result.hits[0]?.matchedTerms).toEqual(expect.arrayContaining(['井边', '账册']));
    expect(result.hits.some((hit) => hit.path === 'bible/world.md')).toBe(true);
    expect(result.hits.every((hit) => hit.matchedTerms.length >= 1)).toBe(true);
    expect(result.hits[0]!.score).toBeGreaterThan(result.hits[1]!.score);
  });

  it('filters by path prefix, chapter range and limit while excluding empty docs', () => {
    const prefix = searchWorkDocuments(docs, '账册', { pathPrefix: 'bible/' });
    expect(prefix.hits.map((hit) => hit.path)).toEqual(['bible/characters.md']);
    expect(prefix.searchedDocuments).toBe(2);
    const range = searchWorkDocuments(docs, '账册', { chapterFrom: 2, chapterTo: 2 });
    expect(range.searchedDocuments).toBe(1);
    expect(range.hits.every((hit) => hit.chapterNo === 2)).toBe(true);
    expect(range.hits.length).toBeGreaterThan(0);
    const onlyChapters = searchWorkDocuments(docs, '林青', { chapterFrom: 1 });
    expect(onlyChapters.hits.every((hit) => hit.chapterNo !== null)).toBe(true);
    expect(onlyChapters.hits.some((hit) => hit.path === 'bible/characters.md')).toBe(false);
    const limited = searchWorkDocuments(docs, '井边 账册', { limit: 1 });
    expect(limited.hits).toHaveLength(1);
    const inverted = searchWorkDocuments(docs, '账册', { chapterFrom: 3, chapterTo: 1 });
    expect(inverted.hits).toEqual([]);
  });

  it('matches single Chinese characters and Latin words case-insensitively', () => {
    const single = searchWorkDocuments(docs, '水');
    expect(single.hits.map((hit) => hit.path)).toContain('chapters/001-井边.md');
    expect(single.hits[0]?.matchedTerms).toContain('水');
    const latin = searchWorkDocuments(docs, 'api json');
    expect(latin.hits[0]?.path).toBe('style/latin.md');
    expect(latin.hits[0]?.matchedTerms).toEqual(expect.arrayContaining(['api', 'json']));
    expect(searchWorkDocuments(docs, '不存在的字词').hits).toEqual([]);
    expect(searchWorkDocuments(docs, '。，').hits).toEqual([]);
  });

  it('boosts contiguous phrase matches and builds centered bounded snippets', () => {
    const phraseDocs = [
      chapter(1, '原句', '账册被涂改。'),
      chapter(2, '拆开', '账册在井边被雨淋过之后涂改了。'),
    ];
    const phrase = searchWorkDocuments(phraseDocs, '账册被涂改');
    expect(phrase.hits[0]?.path).toBe('chapters/001-原句.md');
    expect(phrase.hits[0]?.phraseMatched).toBe(true);
    expect(phrase.hits.find((hit) => hit.path === 'chapters/002-拆开.md')?.phraseMatched).toBe(false);

    const long = chapter(3, '长段', `${'甲'.repeat(300)}目标词${'乙'.repeat(300)}`);
    const result = searchWorkDocuments([long], '目标词', { snippetChars: 80 });
    expect(result.hits).toHaveLength(1);
    const snippet = result.hits[0]!.snippet;
    expect(snippet).toContain('目标词');
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.endsWith('…')).toBe(true);
    expect(Array.from(snippet).length).toBeLessThanOrEqual(80);
  });
});

describe('search_work tool integration', () => {
  async function setup(planModeActive = false) {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const docs: StoredDocument[] = [
      { ...chapter(1, '井边', '井边的账册被涂改。\n\n林青挑满了水。'), workspaceId: work.id },
      { ...chapter(2, '夜探', '账册藏在井边。\n\n账册的页码不对。'), workspaceId: work.id },
      {
        workspaceId: work.id,
        path: 'bible/characters.md',
        title: '人物设定',
        content: '林青：左眉有旧疤，知道账册的事。',
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    for (const item of docs) await repo.putDocument(item);
    const tools = createWritingTools(repo, session.id, {
      workspaceId: work.id,
      ...(planModeActive ? { planModeActive: true } : {}),
    });
    return { repo, work, session, tools };
  }

  async function call(
    toolLike: { execute?: (input: never, options: never) => unknown },
    input: Record<string, unknown>,
  ): Promise<string> {
    const execute = toolLike.execute;
    expect(execute).toBeTypeOf('function');
    return String(await execute!(input as never, { toolCallId: 'call-search', messages: [] } as never));
  }

  it('returns path/chapter/snippets and instructs reading the source document', async () => {
    const { tools } = await setup();
    const result = await call(tools.search_work as never, {
      query: '账册',
      pathPrefix: 'chapters/',
      limit: 5,
    });
    expect(result).toContain('全书检索「账册」：返回前 3 条命中');
    expect(result).toContain('过滤：路径前缀 chapters/');
    expect(result).toContain('chapters/');
    expect(result).toContain('第 1 章');
    expect(result).toContain('chapters/001-井边.md');
    expect(result).toContain('片段 #');
    expect(result).toContain('片段：');
    expect(result).toContain('read_document(path=…)');
    expect(result).not.toContain('bible/characters.md');

    const ranged = await call(tools.search_work as never, {
      query: '账册',
      chapterFrom: 2,
      chapterTo: 2,
    });
    expect(ranged).toContain('过滤：章节 2–2');
    expect(ranged).toContain('chapters/002-夜探.md · 第 2 章');
    expect(ranged).not.toContain('chapters/001-井边.md');

    const none = await call(tools.search_work as never, { query: '绝不存在的线索', limit: 3 });
    expect(none).toContain('没有命中');
    expect(none).toContain('检索了 3 篇文档');
  });

  it('validates input, works in plan mode and rejects unbound works', async () => {
    const { tools } = await setup(true);
    const planned = await call(tools.search_work as never, { query: '账册' });
    expect(planned).toContain('全书检索「账册」');
    expect(planned).not.toContain('计划模式');
    expect(await call(tools.search_work as never, { query: '   ' })).toContain('检索关键词不能为空');
    expect(await call(tools.search_work as never, { query: '账册', chapterFrom: 5, chapterTo: 2 })).toContain(
      'chapterFrom 不能大于 chapterTo',
    );
    expect(await call(tools.search_work as never, { query: '账册', limit: 21 })).toContain('limit 需为 1–20');
    expect(await call(tools.search_work as never, { query: '账册', chapterFrom: 0 })).toContain('1–9999');

    const emptyRepo = createMemoryRepository();
    const emptySession = await emptyRepo.createSession({ mode: 'long' });
    const unbound = createWritingTools(emptyRepo, emptySession.id, { workspaceId: null });
    await expect(call(unbound.search_work as never, { query: '账册' })).rejects.toThrow('还没有绑定作品');
  });
});
