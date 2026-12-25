import {
  isVectorConfigured,
  LOCAL_EMBEDDING_DIMS,
  normalizeVectorBaseUrl,
  type VectorSearchSettings,
} from './vector-settings.js';
import { redactSecrets, summarizeExternalError } from './secret-redaction.js';

export const EMBEDDING_TIMEOUT_MS = 30_000;
export const EMBEDDING_BATCH_SIZE = 16;
export const MAX_EMBEDDING_INPUT_CHARS = 4_000;

export interface EmbeddingRequestOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (const char of input) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** 零依赖本地字符 n-gram 哈希向量：用于离线检索与重复预警，不替代语义嵌入模型。 */
export function localEmbedding(text: string): number[] {
  const vector = new Array<number>(LOCAL_EMBEDDING_DIMS).fill(0);
  const normalized = text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  if (normalized === '') return vector;
  const add = (token: string, weight: number): void => {
    const hash = fnv1a(token);
    const sign = (hash & 0x8000) === 0 ? 1 : -1;
    vector[hash % LOCAL_EMBEDDING_DIMS]! += sign * weight;
  };
  const chars = Array.from(normalized.replace(/[^\p{L}\p{N}]+/gu, ''));
  for (let index = 0; index < chars.length; index += 1) {
    add(chars[index]!, 0.2);
    if (index + 1 < chars.length) add(`${chars[index]}${chars[index + 1]}`, 1);
    if (index + 2 < chars.length) add(`${chars[index]}${chars[index + 1]}${chars[index + 2]}`, 1.4);
  }
  for (const word of normalized.match(/[a-z0-9_]{2,}/g) ?? []) add(`w:${word}`, 1.2);
  const norm = Math.sqrt(vector.reduce((total, value) => total + value * value, 0));
  if (norm === 0) return vector;
  return vector.map((value) => value / norm);
}

export function cosineSimilarity(left: readonly number[], right: readonly number[]): number {
  if (left.length === 0 || left.length !== right.length) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  if (leftNorm === 0 || rightNorm === 0) return 0;
  return dot / Math.sqrt(leftNorm * rightNorm);
}

function describeHttpError(status: number, detail: string, secret: string): string {
  if (status === 401 || status === 403) return `嵌入接口返回 ${status}：API Key 无效或无权限`;
  if (status === 404) return '嵌入接口返回 404：请检查 Base URL 与模型名';
  if (status === 429) return '嵌入接口返回 429：请求过于频繁或额度不足';
  let message = detail.trim();
  if (message !== '') {
    try {
      const parsed = JSON.parse(message) as { error?: { message?: unknown }; message?: unknown };
      if (typeof parsed.error?.message === 'string' && parsed.error.message.trim() !== '') {
        message = parsed.error.message.trim();
      } else if (typeof parsed.message === 'string' && parsed.message.trim() !== '') {
        message = parsed.message.trim();
      }
    } catch {
      // 非 JSON 错误正文按原文截断展示。
    }
  }
  const clipped = summarizeExternalError(message, secret === '' ? [] : [secret], 180);
  return `嵌入接口返回 ${status}${clipped === '' ? '' : `：${clipped}`}`;
}

async function requestEmbeddingBatch(
  settings: VectorSearchSettings,
  texts: readonly string[],
  options: EmbeddingRequestOptions,
): Promise<number[][]> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const controller = new AbortController();
  const timeoutMs = Math.max(1, options.timeoutMs ?? EMBEDDING_TIMEOUT_MS);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = (): void => controller.abort();
  const secrets = [settings.apiKey];
  if (options.signal !== undefined) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const response = await fetchImpl(`${normalizeVectorBaseUrl(settings.baseUrl)}/embeddings`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: settings.model.trim(), input: texts, encoding_format: 'float' }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(describeHttpError(response.status, detail, settings.apiKey));
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new Error('嵌入接口返回的不是合法 JSON');
    }
    const rows = (payload as { data?: unknown }).data;
    if (!Array.isArray(rows) || rows.length !== texts.length) {
      throw new Error('嵌入接口返回的向量数量与输入不一致');
    }
    const ordered = rows
      .map((row, index) => {
        const record = (typeof row === 'object' && row !== null ? row : {}) as { embedding?: unknown; index?: unknown };
        return { embedding: record.embedding, index: typeof record.index === 'number' ? record.index : index };
      })
      .sort((left, right) => left.index - right.index);
    let dims = 0;
    return ordered.map((row) => {
      if (!Array.isArray(row.embedding) || row.embedding.length === 0) {
        throw new Error('嵌入接口返回了空向量');
      }
      const vector = row.embedding.map((value) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          throw new Error('嵌入接口返回了非法向量值');
        }
        return value;
      });
      if (dims === 0) dims = vector.length;
      if (vector.length !== dims) throw new Error('嵌入接口返回的向量维度不一致');
      return vector;
    });
  } catch (error) {
    if (timedOut) throw new Error(`嵌入请求超时（${Math.round(timeoutMs / 1000)} 秒）`);
    if (options.signal?.aborted === true && error instanceof Error && error.name === 'AbortError') {
      throw new Error('嵌入请求已取消');
    }
    throw new Error(redactSecrets(error instanceof Error ? error.message : String(error), secrets));
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

export async function embedTexts(
  settings: VectorSearchSettings,
  texts: readonly string[],
  options: EmbeddingRequestOptions = {},
): Promise<number[][]> {
  if (texts.length === 0) return [];
  if (settings.provider === 'local') return texts.map((text) => localEmbedding(text));
  if (!isVectorConfigured(settings)) throw new Error('嵌入配置不完整：请检查 API Key、Base URL 与模型名');
  const results: number[][] = [];
  const cleanTexts = texts.map((text) => Array.from(text).slice(0, MAX_EMBEDDING_INPUT_CHARS).join('') || '（空）');
  for (let offset = 0; offset < cleanTexts.length; offset += EMBEDDING_BATCH_SIZE) {
    results.push(
      ...(await requestEmbeddingBatch(
        settings,
        cleanTexts.slice(offset, offset + EMBEDDING_BATCH_SIZE),
        options,
      )),
    );
  }
  return results;
}

export async function embedText(
  settings: VectorSearchSettings,
  text: string,
  options: EmbeddingRequestOptions = {},
): Promise<number[]> {
  const [embedding] = await embedTexts(settings, [text], options);
  return embedding ?? [];
}
