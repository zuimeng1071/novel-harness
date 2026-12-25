import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { createKnowledgeTools } from '../src/core/knowledge-tools.js';
import { createWritingTools, type WorkspaceBinding } from '../src/core/tools.js';
import {
  buildDesiredVectorRecords,
  findSimilarChapters,
  findSimilarEntities,
  searchWorkVectors,
  syncWorkVectorIndex,
} from '../src/core/vector-index.js';
import {
  cosineSimilarity,
  embedTexts,
  localEmbedding,
} from '../src/core/vector-embed.js';
import {
  DEFAULT_VECTOR_BASE_URL,
  isVectorEnabled,
  normalizeVectorBaseUrl,
  normalizeVectorSettings,
  validateVectorSettings,
  vectorConnectionConfigIssue,
  vectorConfigKey,
  type VectorSearchSettings,
} from '../src/core/vector-settings.js';
import { createVectorTools, vectorToolsPromptGuidance } from '../src/core/vector-tools.js';
import { runAgentTurn } from '../src/core/agent.js';
import { buildSystemPrompt } from '../src/core/prompts.js';
import type { ModelSettings, StoredDocument, VectorRecord } from '../src/core/types.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

const NOW = 1_700_000_000_000;
const localSettings: VectorSearchSettings = normalizeVectorSettings({
  enabled: true,
  provider: 'local',
  chapterThreshold: 0.82,
  entityThreshold: 0.86,
});
const apiSettings: VectorSearchSettings = normalizeVectorSettings({
  enabled: true,
  provider: 'api',
  apiKey: 'sk-embed',
  baseUrl: 'https://embed.example/v1/embeddings',
  model: 'text-embedding-test',
});

const CHAPTER_ONE = `林青在雨夜的长街尽头看见一盏没有点亮的灯。他停下脚步，听见身后有人叫他的名字。

风从巷口灌进来，纸灯在门檐下面轻轻摇晃。他攥紧袖中的旧信，没有回头。`;
const CHAPTER_TWO = `林青在雨夜的长街尽头看见一盏没有点亮的灯。他停下脚步，听见身后有人叫他的名字。

风从巷口灌进来，纸灯在门檐下面轻轻摇晃。他攥紧袖中的旧信，还是没有回头。`;
const CHAPTER_THREE = `丹房的炉火从后半夜一直烧到天亮。掌炉弟子把最后一味灵草放进铜鼎，记下火候与时辰。

药香顺着石阶往下走，外门的人排成长队，等着领取这一炉辟谷丹。`;

function docOf(workspaceId: string, path: string, title: string, content: string): StoredDocument {
  return { workspaceId, path, title, content, createdAt: NOW, updatedAt: NOW };
}

async function runTool(
  toolLike: { execute?: unknown } | undefined,
  input: unknown,
): Promise<string> {
  const execute = toolLike?.execute as
    | ((value: unknown, options: { toolCallId: string; messages: [] }) => unknown)
    | undefined;
  if (execute === undefined) throw new Error('tool execute missing');
  return String(await execute(input, { toolCallId: 'call-vector', messages: [] }));
}

describe('vector search settings and local embeddings', () => {
  it('normalizes provider, endpoint and thresholds and validates inputs', () => {
    const settings = normalizeVectorSettings({
      enabled: true,
      provider: 'api',
      apiKey: ' sk-1 ',
      baseUrl: 'https://embed.example/v1/embeddings/',
      model: ' bge-m3 ',
      chapterThreshold: 0.4,
      entityThreshold: 0.995,
    });
    expect(settings).toMatchObject({
      enabled: true,
      provider: 'api',
      apiKey: 'sk-1',
      baseUrl: 'https://embed.example/v1',
      model: 'bge-m3',
      chapterThreshold: 0.5,
      entityThreshold: 0.99,
    });
    expect(normalizeVectorSettings({}).provider).toBe('local');
    expect(normalizeVectorSettings({}).baseUrl).toBe(DEFAULT_VECTOR_BASE_URL);
    expect(normalizeVectorBaseUrl('')).toBe(DEFAULT_VECTOR_BASE_URL);
    expect(normalizeVectorBaseUrl('https://embed.example/v1/embeddings')).toBe('https://embed.example/v1');
    expect(validateVectorSettings({ ...apiSettings, baseUrl: 'ftp://bad' })).toContain('只支持 http:// 或 https://');
    expect(validateVectorSettings({ ...localSettings, baseUrl: 'ftp://bad' })).toBeNull();
    expect(validateVectorSettings({ ...apiSettings, chapterThreshold: 0.3 })).toContain('章节查重阈值');
    expect(isVectorEnabled(localSettings)).toBe(true);
    expect(isVectorEnabled(normalizeVectorSettings({ enabled: true, provider: 'local' }))).toBe(true);
    expect(isVectorEnabled(normalizeVectorSettings({ enabled: true, provider: 'api' }))).toBe(false);
    expect(isVectorEnabled(normalizeVectorSettings({ enabled: true, provider: 'api', apiKey: 'k' }))).toBe(true);
    expect(vectorConfigKey(localSettings)).toBe('local:v1:256');
    expect(vectorConfigKey(apiSettings)).toBe('api:https://embed.example/v1:text-embedding-test');
  });

  it('builds deterministic local vectors and ranks related text above unrelated text', () => {
    const first = localEmbedding(CHAPTER_ONE);
    expect(first).toHaveLength(256);
    expect(localEmbedding(CHAPTER_ONE)).toEqual(first);
    expect(cosineSimilarity(first, localEmbedding(CHAPTER_TWO))).toBeGreaterThan(0.8);
    expect(cosineSimilarity(first, localEmbedding(CHAPTER_THREE))).toBeLessThan(
      cosineSimilarity(first, localEmbedding(CHAPTER_TWO)),
    );
    expect(localEmbedding('')).toEqual(new Array(256).fill(0));
    expect(cosineSimilarity([], [])).toBe(0);
  });

  it('calls OpenAI-compatible embeddings with batch inputs and sorts by index', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return new Response(
        JSON.stringify({
          data: [
            { index: 1, embedding: [1, 0] },
            { index: 0, embedding: [0, 1] },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    const vectors = await embedTexts(apiSettings, ['第一段', '第二段'], { fetchImpl });
    expect(vectors).toEqual([[0, 1], [1, 0]]);
    expect(calls[0]?.url).toBe('https://embed.example/v1/embeddings');
    expect((calls[0]?.init?.headers as Record<string, string>).Authorization).toBe('Bearer sk-embed');
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      model: 'text-embedding-test',
      input: ['第一段', '第二段'],
      encoding_format: 'float',
    });
  });

  it('reports embedding API failures and malformed responses as readable errors', async () => {
    const unauthorized = (async () => new Response('no', { status: 401 })) as typeof fetch;
    await expect(embedTexts(apiSettings, ['x'], { fetchImpl: unauthorized })).rejects.toThrow('API Key 无效');
    const badShape = (async () =>
      new Response(JSON.stringify({ data: [{ index: 0, embedding: [] }] }), { status: 200 })) as typeof fetch;
    await expect(embedTexts(apiSettings, ['x'], { fetchImpl: badShape })).rejects.toThrow('空向量');
    const wrongCount = (async () =>
      new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 2] }] }), { status: 200 })) as typeof fetch;
    await expect(embedTexts(apiSettings, ['x', 'y'], { fetchImpl: wrongCount })).rejects.toThrow(
      '向量数量与输入不一致',
    );
    const echoed = (async () =>
      new Response('gateway rejected key sk-embed', { status: 500 })) as typeof fetch;
    let echoedMessage = '';
    try {
      await embedTexts(apiSettings, ['x'], { fetchImpl: echoed });
    } catch (error) {
      echoedMessage = error instanceof Error ? error.message : String(error);
    }
    expect(echoedMessage).toContain('嵌入接口返回 500');
    expect(echoedMessage).toContain('***');
    expect(echoedMessage).not.toContain('sk-embed');
  });

  it('allows testing an API embedding configuration before the plugin switch is enabled', async () => {
    let called = 0;
    const fetchImpl = (async () => {
      called += 1;
      return new Response(JSON.stringify({ data: [{ index: 0, embedding: [0.5, 0.5] }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    const vectors = await embedTexts({ ...apiSettings, enabled: false }, ['测试'], { fetchImpl });
    expect(vectors).toEqual([[0.5, 0.5]]);
    expect(called).toBe(1);
    await expect(
      embedTexts({ ...apiSettings, enabled: false, apiKey: '' }, ['测试'], { fetchImpl }),
    ).rejects.toThrow('嵌入配置不完整');
  });

  it('validates the raw base URL before a connection test can normalize an invalid address', () => {
    expect(vectorConnectionConfigIssue({ ...apiSettings, baseUrl: 'ftp://embed.example', enabled: false }))
      .toContain('http://');
    expect(vectorConnectionConfigIssue({ ...apiSettings, baseUrl: 'not a url' })).toContain('完整地址');
    expect(vectorConnectionConfigIssue({ ...apiSettings, apiKey: ' ' })).toContain('API Key');
    expect(vectorConnectionConfigIssue({ ...apiSettings, model: ' ' })).toContain('模型');
    expect(vectorConnectionConfigIssue({ ...apiSettings, enabled: false })).toBeNull();
    expect(vectorConnectionConfigIssue(localSettings)).toBeNull();
  });
});

describe('vector index sync, similarity and retrieval', () => {
  it('prefers explicit chapter summary docs and keeps derived summaries otherwise', () => {
    const docs = [
      docOf('w1', 'chapters/001-雨夜.md', '第 1 章 雨夜', CHAPTER_ONE),
      docOf('w1', 'chapters/002-丹房.md', '第 2 章 丹房', CHAPTER_THREE),
      docOf('w1', 'memory/summary-002.md', '第 2 章摘要', '第二章专门写丹房炼丹与领取辟谷丹。'),
    ];
    const records = buildDesiredVectorRecords('w1', docs, [], 'local:v1:256');
    const summaries = records.filter((record) => record.kind === 'summary');
    expect(summaries).toHaveLength(2);
    expect(summaries.find((record) => record.chapterNo === 1)?.text).toContain('林青在雨夜');
    expect(summaries.find((record) => record.chapterNo === 2)?.text).toBe('第二章专门写丹房炼丹与领取辟谷丹。');
    expect(records.some((record) => record.path === 'memory/summary-002.md')).toBe(false);
  });

  it('incrementally indexes chapters and entities, then searches by semantic similarity', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '雨夜行' });
    await repo.putDocument(docOf(work.id, 'chapters/001-雨夜.md', '第 1 章 雨夜', CHAPTER_ONE));
    await repo.putDocument(docOf(work.id, 'chapters/002-旧街.md', '第 2 章 旧街', CHAPTER_TWO));
    await repo.putDocument(docOf(work.id, 'chapters/003-丹房.md', '第 3 章 丹房', CHAPTER_THREE));
    await repo.putEntity({
      id: 'entity-1',
      workId: work.id,
      kind: 'character',
      name: '林青',
      aliases: ['阿青'],
      summary: '雨夜里攥着旧信的年轻剑客',
      details: '左眉有旧疤，习惯把信折成四折藏在袖中，很少主动开口。',
      createdAt: NOW,
      updatedAt: NOW,
    });
    const first = await syncWorkVectorIndex(repo, work.id, localSettings);
    expect(first.enabled).toBe(true);
    expect(first.total).toBeGreaterThanOrEqual(7);
    expect(first.embedded).toBe(first.total);
    const second = await syncWorkVectorIndex(repo, work.id, localSettings);
    expect(second.embedded).toBe(0);
    expect(second.changed).toBe(false);

    const chapterHits = await searchWorkVectors(
      repo,
      work.id,
      '雨夜长街 没点亮的灯 有人叫他的名字',
      localSettings,
      'chapters',
      3,
    );
    expect(chapterHits.length).toBeGreaterThan(0);
    expect(chapterHits.every((hit) => hit.kind === 'chunk' && hit.chapterNo !== undefined)).toBe(true);
    expect(chapterHits[0]?.path).toBe('chapters/001-雨夜.md');

    const entityHits = await searchWorkVectors(repo, work.id, '林青 旧信 雨夜剑客', localSettings, 'entities', 3);
    expect(entityHits[0]).toMatchObject({ kind: 'entity', entityId: 'entity-1' });

    const summaryHits = await searchWorkVectors(repo, work.id, '丹房炉火炼药', localSettings, 'summaries', 3);
    expect(summaryHits[0]?.chapterNo).toBe(3);
    expect(summaryHits.every((hit) => hit.kind === 'summary')).toBe(true);
    const disallowed = await searchWorkVectors(repo, work.id, '雨夜长街', localSettings, 'chapters', 3);
    expect(disallowed.every((hit) => hit.path !== 'memory/summary-002.md')).toBe(true);
  });

  it('detects similar chapter summaries above the configured threshold', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '雨夜行' });
    await repo.putDocument(docOf(work.id, 'chapters/001-雨夜.md', '第 1 章 雨夜', CHAPTER_ONE));
    await repo.putDocument(docOf(work.id, 'chapters/002-旧街.md', '第 2 章 旧街', CHAPTER_TWO));
    await repo.putDocument(docOf(work.id, 'chapters/003-丹房.md', '第 3 章 丹房', CHAPTER_THREE));
    const matches = await findSimilarChapters(repo, work.id, 2, localSettings);
    expect(matches.map((match) => match.chapterNo)).toContain(1);
    expect(matches.some((match) => match.chapterNo === 3)).toBe(false);
    const strict = await findSimilarChapters(repo, work.id, 2, { ...localSettings, chapterThreshold: 0.9999 });
    expect(strict).toEqual([]);
  });

  it('ignores an explicit summary older than the chapter body but prefers a fresh one', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '雨夜行' });
    await repo.putDocument(docOf(work.id, 'chapters/001-雨夜.md', '第 1 章 雨夜', CHAPTER_ONE));
    await repo.putDocument(docOf(work.id, 'chapters/002-旧街.md', '第 2 章 旧街', CHAPTER_TWO));
    await repo.putDocument({
      ...docOf(work.id, 'memory/summary-002.md', '第 2 章摘要', '丹房炉火与辟谷丹。'),
      updatedAt: NOW - 1,
    });
    const fromBody = await findSimilarChapters(repo, work.id, 2, localSettings);
    expect(fromBody.map((match) => match.chapterNo)).toContain(1);

    await repo.putDocument({
      ...docOf(work.id, 'memory/summary-002.md', '第 2 章摘要', '丹房炉火与辟谷丹。'),
      updatedAt: NOW + 5,
    });
    expect(await findSimilarChapters(repo, work.id, 2, localSettings)).toEqual([]);
  });

  it('finds similar entities for dedup and excludes the entity itself', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '雨夜行' });
    const base = {
      kind: 'character' as const,
      name: '林青',
      aliases: ['阿青'],
      summary: '雨夜里攥着旧信的年轻剑客',
      details: '左眉有旧疤，习惯把信折成四折藏在袖中。',
    };
    await repo.putEntity({ id: 'entity-1', workId: work.id, ...base, createdAt: NOW, updatedAt: NOW });
    const matches = await findSimilarEntities(repo, work.id, { ...base, name: '林青（旧稿）' }, localSettings);
    expect(matches[0]?.entityId).toBe('entity-1');
    const self = await findSimilarEntities(repo, work.id, { ...base, id: 'entity-1' }, localSettings);
    expect(self).toEqual([]);
  });

  it('persists vector records in IndexedDB and removes them when the work is deleted', async () => {
    const name = `novel-harness-vector-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await openHarnessDatabase(name);
    try {
      expect(db.version).toBe(12);
      const repo = createIdbRepository(db);
      const work = await repo.createWork({ title: '向量作品' });
      const record: VectorRecord = {
        id: `${work.id}|entity|e1`,
        workId: work.id,
        kind: 'entity',
        sourceKey: 'entity:e1',
        entityId: 'e1',
        title: '人物 · 林青',
        text: '人物：林青',
        embedding: [0.5, 0.5],
        dims: 2,
        configKey: 'local:v1:256',
        contentHash: 'hash',
        createdAt: NOW,
        updatedAt: NOW,
      };
      await repo.replaceVectorRecords(work.id, [record]);
      expect(await repo.listVectorRecords(work.id)).toEqual([record]);
      await repo.deleteWork(work.id);
      expect(await repo.listVectorRecords(work.id)).toEqual([]);
    } finally {
      db.close();
      await deleteHarnessDatabase(name);
    }
  });

  it('upgrades an older v11 database by adding the vectorRecords store', async () => {
    const name = `novel-harness-vector-upgrade-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const old = await openDB(name, 11, {
      upgrade(database) {
        if (!database.objectStoreNames.contains('settings')) {
          database.createObjectStore('settings', { keyPath: 'key' });
        }
      },
    });
    old.close();
    const db = await openHarnessDatabase(name);
    try {
      expect(db.version).toBe(12);
      const repo = createIdbRepository(db);
      const work = await repo.createWork({ title: '升级作品' });
      await repo.replaceVectorRecords(work.id, [{
        id: `${work.id}|summary|chapter:1`,
        workId: work.id,
        kind: 'summary',
        sourceKey: 'chapter:1',
        path: 'chapters/001.md',
        chapterNo: 1,
        title: '第 1 章',
        text: '摘要',
        embedding: [1, 0],
        dims: 2,
        configKey: 'local:v1:256',
        contentHash: 'hash',
        createdAt: NOW,
        updatedAt: NOW,
      }]);
      expect(await repo.listVectorRecords(work.id)).toHaveLength(1);
    } finally {
      db.close();
      await deleteHarnessDatabase(name);
    }
  });
});

describe('vector plugin tools integration', () => {
  it('registers semantic_search only when enabled and guides the model', () => {
    const repo = createMemoryRepository();
    const binding: WorkspaceBinding = { workspaceId: 'w1' };
    expect(createVectorTools({ repo, binding, settings: normalizeVectorSettings({}) })).toEqual({});
    expect(Object.keys(createVectorTools({ repo, binding, settings: localSettings }))).toEqual(['semantic_search']);
    expect(vectorToolsPromptGuidance(false)).toBe('');
    expect(vectorToolsPromptGuidance(true)).toContain('semantic_search');
    expect(buildSystemPrompt('long', undefined, { vectorToolsEnabled: true })).toContain('【向量检索】');
    expect(buildSystemPrompt('long', undefined, { vectorToolsEnabled: false })).not.toContain('【向量检索】');
  });

  it('warns on similar chapters after write_chapter and blocks then confirms a duplicate entity', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '雨夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const binding: WorkspaceBinding = { workspaceId: work.id };
    const vectorOptions = { settings: localSettings };
    const writing = createWritingTools(repo, session.id, binding, vectorOptions);

    const firstChapter = await runTool(writing.write_chapter, {
      chapterNo: 1,
      title: '雨夜',
      content: CHAPTER_ONE,
      memoryUpdates: [{ section: 'timeline', subject: '林青', content: '雨夜长街听到有人叫自己的名字' }],
    });
    expect(firstChapter).toContain('已保存第 1 章');
    expect(firstChapter).not.toContain('向量查重预警');
    const secondChapter = await runTool(writing.write_chapter, {
      chapterNo: 2,
      title: '旧街',
      content: CHAPTER_TWO,
    });
    expect(secondChapter).toContain('已保存第 2 章');
    expect(secondChapter).toContain('向量查重预警');
    expect(secondChapter).toContain('chapters/001-雨夜.md');

    const knowledge = createKnowledgeTools({ repo, sessionId: session.id, binding, mode: 'long', vector: vectorOptions });
    const entityInput = {
      kind: 'character',
      name: '林青',
      aliases: ['阿青'],
      summary: '雨夜里攥着旧信的年轻剑客',
      details: '左眉有旧疤，习惯把信折成四折藏在袖中，很少主动开口。',
    };
    const saved = await runTool(knowledge.save_entity, entityInput);
    expect(saved).toContain('已新建设定卡');
    const duplicateInput = { ...entityInput, name: '林青（少年）', aliases: [] };
    const blocked = await runTool(knowledge.save_entity, duplicateInput);
    expect(blocked).toContain('检测到可能重复的新设定');
    expect(blocked).not.toContain('已新建设定卡');
    expect(await repo.listEntities(work.id)).toHaveLength(1);
    const confirmed = await runTool(knowledge.save_entity, { ...duplicateInput, confirmDistinct: true });
    expect(confirmed).toContain('已新建设定卡');
    expect(await repo.listEntities(work.id)).toHaveLength(2);

    const vectorTools = createVectorTools({ repo, binding, settings: localSettings });
    const hitOutput = await runTool(vectorTools.semantic_search, { query: '雨夜长街的灯', scope: 'chapters', limit: 2 });
    expect(hitOutput).toContain('向量检索命中');
    expect(hitOutput).toContain('chapters/001-雨夜.md');
    const noHit = await runTool(vectorTools.semantic_search, { query: 'x'.repeat(500) });
    expect(noHit).toContain('query 最多 400 字');
  });

  it('warns immediately when a chapter summary document is written or edited to a duplicate summary', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '雨夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    await repo.putDocument(docOf(work.id, 'chapters/001-雨夜.md', '第 1 章 雨夜', CHAPTER_ONE));
    await repo.putDocument(docOf(work.id, 'chapters/002-丹房.md', '第 2 章 丹房', CHAPTER_THREE));
    const binding: WorkspaceBinding = { workspaceId: work.id };
    const writing = createWritingTools(repo, session.id, binding, { settings: localSettings });
    const summaryText = CHAPTER_ONE;
    const written = await runTool(writing.write_document, {
      path: 'memory/summary-002.md',
      content: summaryText,
    });
    expect(written).toContain('已保存 memory/summary-002.md');
    expect(written).toContain('向量查重预警');
    expect(written).toContain('chapters/001-雨夜.md');

    await repo.putDocument(docOf(work.id, 'memory/summary-002.md', '第 2 章摘要', '这炉丹药炼了整整一夜。'));
    await runTool(writing.read_document, { path: 'memory/summary-002.md' });
    const edited = await runTool(writing.edit_document, {
      path: 'memory/summary-002.md',
      oldText: '这炉丹药炼了整整一夜。',
      newText: summaryText,
    });
    expect(edited).toContain('已编辑');
    expect(edited).toContain('向量查重预警');
  });

  it('passes semantic_search and vector guidance to the agent model request', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '雨夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const bodies: Array<Record<string, unknown>> = [];
    const encoder = new TextEncoder();
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const event of [
            {
              id: 'chatcmpl-vector',
              object: 'chat.completion.chunk',
              created: 1,
              model: 'mock-model',
              choices: [{ index: 0, delta: { role: 'assistant', content: '收到。' }, finish_reason: 'stop' }],
            },
          ]) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
          }
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }) as typeof fetch;
    const settings: ModelSettings = {
      baseUrl: 'https://example.test/v1',
      apiKey: 'test-key',
      model: 'mock-model',
      headersJson: '',
    };
    const result = await runAgentTurn({
      repo,
      session,
      userText: '继续写',
      settings,
      fetchImpl,
      vectorSearch: localSettings,
    });
    expect(result.error).toBeNull();
    const messages = bodies[0]?.messages as Array<{ role: string; content: unknown }> | undefined;
    const system = messages?.find((message) => message.role === 'system');
    expect(JSON.stringify(system)).toContain('【向量检索】');
    const toolNames = ((bodies[0]?.tools as Array<{ function?: { name?: string } }>) ?? []).map(
      (item) => item.function?.name,
    );
    expect(toolNames).toContain('semantic_search');
  });
});
