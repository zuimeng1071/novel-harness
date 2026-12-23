import type { StoredDocument } from './types.js';
import { chapterNumberFromPath } from './workspace.js';

export const SEARCH_DEFAULT_LIMIT = 5;
export const SEARCH_MAX_LIMIT = 20;
export const SEARCH_SNIPPET_MAX_CHARS = 160;
export const SEARCH_CHUNK_MAX_CHARS = 600;
export const SEARCH_BM25_K1 = 1.2;
export const SEARCH_BM25_B = 0.75;
export const SEARCH_PHRASE_BONUS = 1.5;

export interface SearchWorkOptions {
  limit?: number;
  pathPrefix?: string;
  chapterFrom?: number;
  chapterTo?: number;
  snippetChars?: number;
}

export interface SearchHit {
  path: string;
  title: string;
  chapterNo: number | null;
  chunkIndex: number;
  score: number;
  snippet: string;
  matchedTerms: string[];
  phraseMatched: boolean;
}

export interface SearchWorkResult {
  query: string;
  hits: SearchHit[];
  searchedDocuments: number;
  totalChunks: number;
}

interface IndexedChunk {
  doc: StoredDocument;
  chapterNo: number | null;
  chunkIndex: number;
  text: string;
  compact: string;
  termFreq: Map<string, number>;
  length: number;
}

function isCjkRun(run: string): boolean {
  return /^[\u3400-\u9fff\uf900-\ufaff]+$/.test(run);
}

function runsOf(lower: string): string[] {
  return lower.match(/[a-z0-9_]+|[\u3400-\u9fff\uf900-\ufaff]+/g) ?? [];
}

/**
 * 查询词项：中文连续段取双字 bigram（单字段保留单字），英文/数字按词。
 * 例：「账册被涂改」→ 账册/册被/被涂/涂改；「井边 api」→ 井边/api。
 */
export function querySearchTerms(query: string): string[] {
  const terms: string[] = [];
  for (const run of runsOf(query.toLowerCase())) {
    if (!isCjkRun(run)) {
      terms.push(run);
      continue;
    }
    const chars = Array.from(run);
    if (chars.length === 1) {
      terms.push(chars[0]!);
      continue;
    }
    for (let index = 0; index < chars.length - 1; index += 1) {
      terms.push(`${chars[index]}${chars[index + 1]}`);
    }
  }
  return [...new Set(terms)];
}

/**
 * 文档词项：中文同时保留 unigram + bigram（让单字查询也能命中），英文/数字按词。
 */
export function documentSearchTerms(text: string): string[] {
  const terms: string[] = [];
  for (const run of runsOf(text.toLowerCase())) {
    if (!isCjkRun(run)) {
      terms.push(run);
      continue;
    }
    const chars = Array.from(run);
    for (const char of chars) terms.push(char);
    for (let index = 0; index < chars.length - 1; index += 1) {
      terms.push(`${chars[index]}${chars[index + 1]}`);
    }
  }
  return terms;
}

function compactForPhrase(text: string): string {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

/**
 * 段落优先切块：空行分段；单段超过 600 字时再按句末标点/换行切到 ≤600 字。
 */
export function splitSearchChunks(content: string): string[] {
  const normalized = content.replace(/\r\n?/g, '\n');
  const blocks = normalized
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block !== '');
  const chunks: string[] = [];
  const boundaryChars = new Set(Array.from('。！？；\n.!?;'));
  for (const block of blocks) {
    const chars = Array.from(block);
    if (chars.length <= SEARCH_CHUNK_MAX_CHARS) {
      chunks.push(block);
      continue;
    }
    let start = 0;
    while (start < chars.length) {
      const remaining = chars.length - start;
      let cut = Math.min(SEARCH_CHUNK_MAX_CHARS, remaining);
      if (remaining > SEARCH_CHUNK_MAX_CHARS) {
        const window = chars.slice(start, start + SEARCH_CHUNK_MAX_CHARS);
        let boundary = -1;
        const minBoundary = Math.floor(SEARCH_CHUNK_MAX_CHARS / 2);
        for (let index = SEARCH_CHUNK_MAX_CHARS - 1; index >= minBoundary; index -= 1) {
          if (boundaryChars.has(window[index]!)) {
            boundary = index + 1;
            break;
          }
        }
        if (boundary > 0) cut = boundary;
      }
      const chunk = chars.slice(start, start + cut).join('').trim();
      if (chunk !== '') chunks.push(chunk);
      start += cut;
    }
  }
  return chunks;
}

function buildSnippet(chunkText: string, query: string, terms: readonly string[], maxChars: number): string {
  const flat = chunkText.replace(/\s+/g, ' ').trim();
  const chars = Array.from(flat);
  if (chars.length <= maxChars) return flat;
  const lower = flat.toLowerCase();
  const probes = [
    query.trim().toLowerCase(),
    ...[...terms].sort((left, right) => right.length - left.length),
  ].filter((probe) => probe !== '');
  let position = -1;
  let probeLength = 0;
  for (const probe of probes) {
    const found = lower.indexOf(probe);
    if (found >= 0) {
      position = found;
      probeLength = probe.length;
      break;
    }
  }
  if (position < 0) return `${chars.slice(0, maxChars - 1).join('')}…`;
  const before = Math.max(0, position - Math.floor((maxChars - probeLength) / 2));
  const start = Array.from(flat.slice(0, before)).length;
  let end = Math.min(chars.length, start + Math.max(1, maxChars - 2));
  if (end >= chars.length) end = chars.length;
  return `${start > 0 ? '…' : ''}${chars.slice(start, end).join('')}${end < chars.length ? '…' : ''}`;
}

function normalizeLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return SEARCH_DEFAULT_LIMIT;
  return Math.min(SEARCH_MAX_LIMIT, Math.max(1, Math.trunc(value)));
}

/**
 * 在当前作品的 Markdown 文档里做 BM25 检索（纯函数、只读、确定性）。
 * 中文按双字/单字词，英文数字按词；连续短语命中加分；返回带路径/章号/片段的命中。
 */
export function searchWorkDocuments(
  documents: readonly StoredDocument[],
  query: string,
  options: SearchWorkOptions = {},
): SearchWorkResult {
  const cleanQuery = query.trim();
  const prefix = (options.pathPrefix ?? '').trim().toLowerCase();
  const from =
    options.chapterFrom !== undefined && Number.isInteger(options.chapterFrom) && options.chapterFrom > 0
      ? options.chapterFrom
      : undefined;
  const to =
    options.chapterTo !== undefined && Number.isInteger(options.chapterTo) && options.chapterTo > 0
      ? options.chapterTo
      : undefined;
  const chapterFilterActive = from !== undefined || to !== undefined;
  const filteredDocs = documents.filter((doc) => {
    if (doc.content.trim() === '') return false;
    if (prefix !== '' && !doc.path.toLowerCase().startsWith(prefix)) return false;
    if (chapterFilterActive) {
      const chapterNo = chapterNumberFromPath(doc.path);
      if (chapterNo === null) return false;
      if (from !== undefined && chapterNo < from) return false;
      if (to !== undefined && chapterNo > to) return false;
    }
    return true;
  });

  const chunks: IndexedChunk[] = [];
  for (const doc of filteredDocs) {
    const chapterNo = chapterNumberFromPath(doc.path);
    splitSearchChunks(doc.content).forEach((text, chunkIndex) => {
      const terms = documentSearchTerms(text);
      const termFreq = new Map<string, number>();
      for (const term of terms) termFreq.set(term, (termFreq.get(term) ?? 0) + 1);
      chunks.push({
        doc,
        chapterNo,
        chunkIndex,
        text,
        compact: compactForPhrase(text),
        termFreq,
        length: terms.length,
      });
    });
  }
  const queryTerms = querySearchTerms(cleanQuery);
  if (chunks.length === 0 || queryTerms.length === 0 || (from !== undefined && to !== undefined && from > to)) {
    return { query: cleanQuery, hits: [], searchedDocuments: filteredDocs.length, totalChunks: chunks.length };
  }

  const documentFrequency = new Map<string, number>();
  for (const chunk of chunks) {
    for (const term of queryTerms) {
      if (chunk.termFreq.has(term)) {
        documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
      }
    }
  }
  const totalChunks = chunks.length;
  const averageLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0) / totalChunks;
  const compactQuery = compactForPhrase(cleanQuery);
  const limit = normalizeLimit(options.limit);
  const snippetChars = Math.min(
    SEARCH_SNIPPET_MAX_CHARS,
    Math.max(40, Math.trunc(options.snippetChars ?? 120)),
  );
  const hits: SearchHit[] = [];
  for (const chunk of chunks) {
    let score = 0;
    const matchedTerms: string[] = [];
    for (const term of queryTerms) {
      const frequency = chunk.termFreq.get(term) ?? 0;
      if (frequency === 0) continue;
      matchedTerms.push(term);
      const df = documentFrequency.get(term) ?? 0;
      const idf = Math.log(1 + (totalChunks - df + 0.5) / (df + 0.5));
      const normLength = averageLength > 0 ? chunk.length / averageLength : 1;
      score += idf * ((frequency * (SEARCH_BM25_K1 + 1)) / (frequency + SEARCH_BM25_K1 * (1 - SEARCH_BM25_B + SEARCH_BM25_B * normLength)));
    }
    const phraseMatched = compactQuery.length >= 2 && chunk.compact.includes(compactQuery);
    if (phraseMatched) score += SEARCH_PHRASE_BONUS;
    if (score <= 0) continue;
    hits.push({
      path: chunk.doc.path,
      title: chunk.doc.title,
      chapterNo: chunk.chapterNo,
      chunkIndex: chunk.chunkIndex,
      score,
      snippet: buildSnippet(chunk.text, cleanQuery, queryTerms, snippetChars),
      matchedTerms,
      phraseMatched,
    });
  }
  hits.sort(
    (left, right) =>
      right.score - left.score ||
      left.path.localeCompare(right.path) ||
      left.chunkIndex - right.chunkIndex,
  );
  return {
    query: cleanQuery,
    hits: hits.slice(0, limit),
    searchedDocuments: filteredDocs.length,
    totalChunks,
  };
}
