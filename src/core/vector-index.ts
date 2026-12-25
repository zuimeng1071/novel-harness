import type { HarnessRepository } from './repository.js';
import {
  cosineSimilarity,
  EMBEDDING_TIMEOUT_MS,
  embedTexts,
  type EmbeddingRequestOptions,
} from './vector-embed.js';
import {
  isVectorEnabled,
  vectorConfigKey,
  type VectorSearchSettings,
} from './vector-settings.js';
import { splitSearchChunks } from './search.js';
import { ENTITY_KIND_LABELS, orderedEntityStateEvents } from './entities.js';
import { chapterNumberFromPath, listChapterDocs } from './workspace.js';
import type {
  EntityKind,
  EntityStateEvent,
  StoredDocument,
  VectorRecord,
  VectorRecordKind,
  WorkEntity,
} from './types.js';

export const VECTOR_SEARCH_DEFAULT_LIMIT = 5;
export const VECTOR_SEARCH_MAX_LIMIT = 10;
export const VECTOR_SNIPPET_MAX_CHARS = 240;
export const CHAPTER_DUPLICATE_LIMIT = 3;
const SUMMARY_DOC_PATTERN = /^memory\/summary-(\d+)\.md$/i;
const ENTITY_VECTOR_MAX_CHARS = 4_000;
const SUMMARY_SNAPSHOT_MAX_CHARS = 2_000;

export interface VectorOperationOptions extends EmbeddingRequestOptions {
  timeoutMs?: number;
}

export interface VectorIndexStats {
  enabled: boolean;
  total: number;
  reused: number;
  embedded: number;
  changed: boolean;
}

export interface VectorHit {
  kind: VectorRecordKind;
  title: string;
  score: number;
  snippet: string;
  path?: string;
  chapterNo?: number;
  entityId?: string;
}

export type VectorSearchScope = 'all' | 'chapters' | 'summaries' | 'entities';

export type EntityVectorSource = Pick<
  WorkEntity,
  'kind' | 'name' | 'aliases' | 'summary' | 'details'
> & {
  id?: string;
  stateEvents?: EntityStateEvent[];
};

interface DesiredVectorRecord extends Omit<VectorRecord, 'embedding' | 'dims' | 'createdAt' | 'updatedAt'> {
  embedInput: string;
}

function hashText(text: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    first ^= code;
    first = Math.imul(first, 0x01000193);
    second ^= code + 0x9e3779b9 + (second << 6) + (second >>> 2);
    second = Math.imul(second, 0x85ebca6b);
  }
  return `${(first >>> 0).toString(16)}:${(second >>> 0).toString(16)}:${text.length}`;
}

function clipChars(text: string, maxChars: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  return chars.slice(0, maxChars).join('');
}

function flattenSnippet(text: string): string {
  return Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, VECTOR_SNIPPET_MAX_CHARS).join('');
}

/** 识别 `memory/summary-NNN.md` 章节摘要文档并返回章号；非摘要文档返回 null。 */
export function chapterNumberOfSummaryDoc(path: string): number | null {
  const match = SUMMARY_DOC_PATTERN.exec(path);
  if (match === null) return null;
  const value = Number(match[1]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/** 没有独立章节摘要文档时，从正文首尾段提取用于查重的轻量摘要。 */
export function deriveChapterSummary(title: string, content: string): string {
  const paragraphs = content
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/^#{1,6}\s+.*$/gm, '').trim())
    .filter((paragraph) => paragraph !== '');
  if (paragraphs.length === 0) return title.trim();
  const joined = paragraphs.join('\n');
  if (Array.from(joined).length <= 700) return joined;
  const head = clipChars(paragraphs.slice(0, 2).join('\n'), 450);
  const tail = clipChars(paragraphs[paragraphs.length - 1] ?? '', 250);
  return tail === '' || head.includes(tail) ? head : `${head}\n…\n${tail}`;
}

/** 设定卡向量化文本：名称/别名/摘要 + 最近状态 + 详情，按 4000 字截断。 */
export function buildEntityVectorText(entity: EntityVectorSource): string {
  const lines = [`${ENTITY_KIND_LABELS[entity.kind]}：${entity.name}`];
  if (entity.aliases.length > 0) lines.push(`别名：${entity.aliases.join('、')}`);
  if (entity.summary.trim() !== '') lines.push(`摘要：${entity.summary.trim()}`);
  const events = orderedEntityStateEvents(entity.stateEvents ?? []).slice(-6);
  if (events.length > 0) {
    lines.push('最近状态：');
    for (const event of events) lines.push(`- 第 ${event.chapter} 章：${event.content}`);
  }
  if (entity.details.trim() !== '') lines.push(`详情：\n${entity.details.trim()}`);
  return clipChars(lines.join('\n'), ENTITY_VECTOR_MAX_CHARS);
}

export function buildDesiredVectorRecords(
  workId: string,
  documents: readonly StoredDocument[],
  entities: readonly WorkEntity[],
  configKey: string,
): DesiredVectorRecord[] {
  const desired: DesiredVectorRecord[] = [];
  const summaryDocs = new Map<number, StoredDocument>();
  for (const doc of documents) {
    const chapterNo = chapterNumberOfSummaryDoc(doc.path);
    if (chapterNo !== null && doc.content.trim() !== '' && !summaryDocs.has(chapterNo)) {
      summaryDocs.set(chapterNo, doc);
    }
  }
  for (const doc of documents) {
    if (chapterNumberOfSummaryDoc(doc.path) !== null) continue;
    const chapterNo = chapterNumberFromPath(doc.path) ?? undefined;
    splitSearchChunks(doc.content).forEach((chunk, index) => {
      const embedInput = chunk;
      desired.push({
        id: `${workId}|chunk|${doc.path}|${index}`,
        workId,
        kind: 'chunk',
        sourceKey: `doc:${doc.path}`,
        path: doc.path,
        ...(chapterNo === undefined ? {} : { chapterNo }),
        title: doc.title || doc.path,
        text: chunk,
        embedInput,
        configKey,
        contentHash: hashText(embedInput),
      });
    });
  }
  for (const { no, doc } of listChapterDocs(documents)) {
    const explicit = summaryDocs.get(no);
    const summaryIsFresh = explicit !== undefined && explicit.updatedAt >= doc.updatedAt;
    const summaryText = summaryIsFresh
      ? explicit.content.trim()
      : deriveChapterSummary(doc.title, doc.content);
    if (summaryText === '') continue;
    const embedInput = summaryText;
    desired.push({
      id: `${workId}|summary|chapter:${no}`,
      workId,
      kind: 'summary',
      sourceKey: `chapter:${no}`,
      path: doc.path,
      chapterNo: no,
      title: doc.title || `第 ${no} 章`,
      text: clipChars(summaryText, SUMMARY_SNAPSHOT_MAX_CHARS),
      embedInput,
      configKey,
      contentHash: hashText(embedInput),
    });
  }
  for (const entity of entities) {
    const text = buildEntityVectorText(entity);
    if (text === '') continue;
    desired.push({
      id: `${workId}|entity|${entity.id}`,
      workId,
      kind: 'entity',
      sourceKey: `entity:${entity.id}`,
      entityId: entity.id,
      title: `${ENTITY_KIND_LABELS[entity.kind]} · ${entity.name}`,
      text,
      embedInput: text,
      configKey,
      contentHash: hashText(text),
    });
  }
  return desired;
}

const workSyncLocks = new Map<string, Promise<unknown>>();

async function withWorkLock<T>(workId: string, task: () => Promise<T>): Promise<T> {
  const previous = workSyncLocks.get(workId) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(task);
  workSyncLocks.set(workId, run);
  try {
    return await run;
  } finally {
    if (workSyncLocks.get(workId) === run) workSyncLocks.delete(workId);
  }
}

interface VectorEmbeddingPlan {
  embeddings: Array<number[] | null>;
  pending: Array<{ index: number; desired: DesiredVectorRecord }>;
}

function planVectorEmbeddings(
  desired: readonly DesiredVectorRecord[],
  existingById: ReadonlyMap<string, VectorRecord>,
): VectorEmbeddingPlan {
  const plan: VectorEmbeddingPlan = { embeddings: [], pending: [] };
  desired.forEach((item, index) => {
    const prior = existingById.get(item.id);
    const reusable =
      prior !== undefined &&
      prior.configKey === item.configKey &&
      prior.contentHash === item.contentHash &&
      prior.embedding.length > 0;
    plan.embeddings.push(reusable && prior !== undefined ? prior.embedding : null);
    if (!reusable) plan.pending.push({ index, desired: item });
  });
  return plan;
}

async function fillPendingEmbeddings(
  settings: VectorSearchSettings,
  plan: VectorEmbeddingPlan,
  options: VectorOperationOptions,
): Promise<void> {
  if (plan.pending.length === 0) return;
  const vectors = await embedTexts(
    settings,
    plan.pending.map((item) => item.desired.embedInput),
    {
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      timeoutMs: options.timeoutMs ?? EMBEDDING_TIMEOUT_MS,
    },
  );
  plan.pending.forEach((item, index) => {
    plan.embeddings[item.index] = vectors[index] ?? [];
  });
}

function vectorRecordFieldsMatch(prior: VectorRecord | undefined, record: VectorRecord): boolean {
  return (
    prior !== undefined &&
    prior.configKey === record.configKey &&
    prior.contentHash === record.contentHash &&
    prior.dims === record.dims &&
    prior.title === record.title &&
    prior.path === record.path &&
    prior.chapterNo === record.chapterNo &&
    prior.entityId === record.entityId &&
    prior.text === record.text
  );
}

function materializeVectorRecords(
  desired: readonly DesiredVectorRecord[],
  plan: VectorEmbeddingPlan,
  existingById: ReadonlyMap<string, VectorRecord>,
  now: number,
): VectorRecord[] {
  return desired.map((item, index) => {
    const prior = existingById.get(item.id);
    const embedding = plan.embeddings[index] ?? [];
    const { embedInput: _embedInput, ...rest } = item;
    const record: VectorRecord = {
      ...rest,
      embedding,
      dims: embedding.length,
      createdAt: prior?.createdAt ?? now,
      updatedAt: now,
    };
    return vectorRecordFieldsMatch(prior, record) && prior !== undefined
      ? { ...record, updatedAt: prior.updatedAt }
      : record;
  });
}

/** 增量同步当前作品的向量索引；仅对新增/变更内容调用嵌入，必要时清理陈旧记录。 */
export async function syncWorkVectorIndex(
  repo: HarnessRepository,
  workId: string,
  settings: VectorSearchSettings,
  options: VectorOperationOptions = {},
): Promise<VectorIndexStats> {
  if (!isVectorEnabled(settings)) {
    return { enabled: false, total: 0, reused: 0, embedded: 0, changed: false };
  }
  return withWorkLock(workId, async () => {
    const configKey = vectorConfigKey(settings);
    const [documents, entities, existing] = await Promise.all([
      repo.listDocuments(workId),
      repo.listEntities(workId),
      repo.listVectorRecords(workId),
    ]);
    const desired = buildDesiredVectorRecords(workId, documents, entities, configKey);
    const existingById = new Map(existing.map((record) => [record.id, record]));
    const plan = planVectorEmbeddings(desired, existingById);
    await fillPendingEmbeddings(settings, plan, options);
    const now = Date.now();
    const records = materializeVectorRecords(desired, plan, existingById, now);
    const changed =
      plan.pending.length > 0 ||
      records.length !== existing.length ||
      records.some((record) => !vectorRecordFieldsMatch(existingById.get(record.id), record));
    if (changed) await repo.replaceVectorRecords(workId, records);
    return {
      enabled: true,
      total: records.length,
      reused: desired.length - plan.pending.length,
      embedded: plan.pending.length,
      changed,
    };
  });
}

function matchesScope(record: VectorRecord, scope: VectorSearchScope): boolean {
  switch (scope) {
    case 'chapters':
      return record.kind === 'chunk' && record.chapterNo !== undefined;
    case 'summaries':
      return record.kind === 'summary';
    case 'entities':
      return record.kind === 'entity';
    default:
      return true;
  }
}

function toVectorHit(record: VectorRecord, score: number): VectorHit {
  return {
    kind: record.kind,
    title: record.title,
    score,
    snippet: flattenSnippet(record.text),
    ...(record.path === undefined ? {} : { path: record.path }),
    ...(record.chapterNo === undefined ? {} : { chapterNo: record.chapterNo }),
    ...(record.entityId === undefined ? {} : { entityId: record.entityId }),
  };
}

/** 向量检索：先增量同步作品索引，再按语义相似度返回带来源的片段。 */
export async function searchWorkVectors(
  repo: HarnessRepository,
  workId: string,
  query: string,
  settings: VectorSearchSettings,
  scope: VectorSearchScope = 'all',
  limit = VECTOR_SEARCH_DEFAULT_LIMIT,
  options: VectorOperationOptions = {},
): Promise<VectorHit[]> {
  const cleanQuery = query.trim();
  if (cleanQuery === '') throw new Error('检索内容不能为空');
  if (!isVectorEnabled(settings)) throw new Error('向量检索插件未启用或嵌入配置不完整');
  await syncWorkVectorIndex(repo, workId, settings, options);
  const [queryVectors, records] = await Promise.all([
    embedTexts(settings, [cleanQuery], {
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      timeoutMs: options.timeoutMs ?? EMBEDDING_TIMEOUT_MS,
    }),
    repo.listVectorRecords(workId),
  ]);
  const queryVector = queryVectors[0] ?? [];
  const configKey = vectorConfigKey(settings);
  const safeLimit = Math.min(VECTOR_SEARCH_MAX_LIMIT, Math.max(1, Math.trunc(limit)));
  return records
    .filter((record) => record.kind !== undefined && matchesScope(record, scope) && record.configKey === configKey)
    .map((record) => ({ record, score: cosineSimilarity(queryVector, record.embedding) }))
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score || left.record.id.localeCompare(right.record.id))
    .slice(0, safeLimit)
    .map((item) => toVectorHit(item.record, item.score));
}

/** 对比指定章节摘要与其他章节摘要，返回超过阈值的相似章节。 */
export async function findSimilarChapters(
  repo: HarnessRepository,
  workId: string,
  chapterNo: number,
  settings: VectorSearchSettings,
  options: VectorOperationOptions = {},
): Promise<VectorHit[]> {
  if (!isVectorEnabled(settings)) return [];
  await syncWorkVectorIndex(repo, workId, settings, options);
  const configKey = vectorConfigKey(settings);
  const records = (await repo.listVectorRecords(workId)).filter(
    (record) => record.kind === 'summary' && record.configKey === configKey,
  );
  const target = records.find((record) => record.chapterNo === chapterNo);
  if (target === undefined) return [];
  return records
    .filter((record) => record.chapterNo !== chapterNo)
    .map((record) => ({ record, score: cosineSimilarity(target.embedding, record.embedding) }))
    .filter((item) => item.score >= settings.chapterThreshold)
    .sort((left, right) => right.score - left.score || left.record.id.localeCompare(right.record.id))
    .slice(0, CHAPTER_DUPLICATE_LIMIT)
    .map((item) => toVectorHit(item.record, item.score));
}

/** 将候选设定卡与已有设定卡比较，返回超过阈值的相似项。 */
export async function findSimilarEntities(
  repo: HarnessRepository,
  workId: string,
  candidate: EntityVectorSource,
  settings: VectorSearchSettings,
  options: VectorOperationOptions = {},
): Promise<VectorHit[]> {
  if (!isVectorEnabled(settings)) return [];
  await syncWorkVectorIndex(repo, workId, settings, options);
  const configKey = vectorConfigKey(settings);
  const candidateText = buildEntityVectorText(candidate);
  if (candidateText === '') return [];
  const [candidateVectors, records] = await Promise.all([
    embedTexts(settings, [candidateText], {
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      timeoutMs: options.timeoutMs ?? EMBEDDING_TIMEOUT_MS,
    }),
    repo.listVectorRecords(workId),
  ]);
  const candidateVector = candidateVectors[0] ?? [];
  return records
    .filter(
      (record) =>
        record.kind === 'entity' &&
        record.configKey === configKey &&
        (candidate.id === undefined || record.entityId !== candidate.id),
    )
    .map((record) => ({ record, score: cosineSimilarity(candidateVector, record.embedding) }))
    .filter((item) => item.score >= settings.entityThreshold)
    .sort((left, right) => right.score - left.score || left.record.id.localeCompare(right.record.id))
    .slice(0, CHAPTER_DUPLICATE_LIMIT)
    .map((item) => toVectorHit(item.record, item.score));
}

export function formatChapterDuplicateWarning(
  matches: readonly VectorHit[],
  threshold: number,
): string {
  if (matches.length === 0) return '';
  const lines = matches.map(
    (match) =>
      `- ${match.title}（${match.path ?? '未知路径'}）相似度 ${Math.round(match.score * 100)}%：${match.snippet}`,
  );
  return [
    '',
    '',
    `【向量查重预警】新章节摘要与已有章节相似度达到阈值 ${Math.round(threshold * 100)}%：`,
    ...lines,
    '请自行判断：若只是有意呼应、伏笔回扣或回顾前情，可简短向作者说明后保留；若属于重复桥段或剧情，请改写本章后重新调用 write_chapter（会覆盖并留快照）。',
  ].join('\n');
}

export function formatEntityDuplicateWarning(
  matches: readonly VectorHit[],
  threshold: number,
): string {
  if (matches.length === 0) return '';
  const lines = matches.map(
    (match) =>
      `- ${match.title}（id: ${match.entityId ?? '未知'}）相似度 ${Math.round(match.score * 100)}%：${match.snippet}`,
  );
  return [
    `检测到可能重复的新设定（阈值 ${Math.round(threshold * 100)}%）：`,
    ...lines,
    '本次尚未保存。请先用 get_entity 读取候选设定卡详情核对：若是同一对象/重复设定，请改用 save_entity 带 entityId 更新原卡；若确属不同对象，请传 confirmDistinct: true 重新调用 save_entity。',
  ].join('\n');
}

export function vectorKindLabel(kind: VectorRecordKind): string {
  switch (kind) {
    case 'summary':
      return '章节摘要';
    case 'entity':
      return '设定卡';
    default:
      return '正文片段';
  }
}

export function entityKindLabel(kind: EntityKind): string {
  return ENTITY_KIND_LABELS[kind];
}
