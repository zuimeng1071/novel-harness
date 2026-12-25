import type { HarnessRepository } from './repository.js';
import {
  findSimilarChapters,
  findSimilarEntities,
  formatChapterDuplicateWarning,
  formatEntityDuplicateWarning,
  syncWorkVectorIndex,
  type EntityVectorSource,
  type VectorOperationOptions,
} from './vector-index.js';
import {
  isVectorEnabled,
  resolveVectorSettings,
  type VectorSearchSettingsSource,
} from './vector-settings.js';

export interface VectorToolOptions {
  settings: VectorSearchSettingsSource;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

interface ResolvedVectorRuntime {
  settings: ReturnType<typeof resolveVectorSettings>;
  embedOptions: VectorOperationOptions;
}

function resolveRuntime(vector: VectorToolOptions | undefined): ResolvedVectorRuntime | null {
  if (vector === undefined) return null;
  const settings = resolveVectorSettings(vector.settings);
  if (!isVectorEnabled(settings)) return null;
  return {
    settings,
    embedOptions: {
      ...(vector.fetchImpl === undefined ? {} : { fetchImpl: vector.fetchImpl }),
      ...(vector.signal === undefined ? {} : { signal: vector.signal }),
    },
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function vectorNote(label: string, error: unknown): string {
  return `\n\n【${label}】暂不可用：${messageOf(error)}（作品内容已保存；可在设置 → 插件 → 向量检索里检查配置或稍后重试）。`;
}

/** 写入类工具成功后同步作品向量索引；失败不影响内容保存，只附回可读提示。 */
export async function syncVectorToolIndex(
  repo: HarnessRepository,
  workId: string,
  vector: VectorToolOptions | undefined,
): Promise<string> {
  const runtime = resolveRuntime(vector);
  if (runtime === null) return '';
  try {
    await syncWorkVectorIndex(repo, workId, runtime.settings, runtime.embedOptions);
    return '';
  } catch (error) {
    return vectorNote('向量索引', error);
  }
}

/** 章节保存后比对摘要向量，返回给模型的重复预警文本；不会改写正文。 */
export async function chapterDuplicateNote(
  repo: HarnessRepository,
  workId: string,
  chapterNo: number,
  vector: VectorToolOptions | undefined,
): Promise<string> {
  const runtime = resolveRuntime(vector);
  if (runtime === null) return '';
  try {
    const matches = await findSimilarChapters(repo, workId, chapterNo, runtime.settings, runtime.embedOptions);
    return formatChapterDuplicateWarning(matches, runtime.settings.chapterThreshold);
  } catch (error) {
    return vectorNote('向量查重', error);
  }
}

export interface EntityDuplicateCheck {
  blockedMessage: string | null;
  note: string;
}

/** 新建设定卡前查重：高相似返回未保存提示；检查失败不阻断普通保存。 */
export async function checkEntityDuplicateBeforeSave(
  repo: HarnessRepository,
  workId: string,
  candidate: EntityVectorSource,
  vector: VectorToolOptions | undefined,
): Promise<EntityDuplicateCheck> {
  const runtime = resolveRuntime(vector);
  if (runtime === null) return { blockedMessage: null, note: '' };
  try {
    const matches = await findSimilarEntities(repo, workId, candidate, runtime.settings, runtime.embedOptions);
    if (matches.length > 0) {
      return {
        blockedMessage: formatEntityDuplicateWarning(matches, runtime.settings.entityThreshold),
        note: '',
      };
    }
    return { blockedMessage: null, note: '' };
  } catch (error) {
    return {
      blockedMessage: null,
      note: `\n\n【向量去重】未能完成检查：${messageOf(error)}（本次按普通校验继续保存；可在设置 → 插件 → 向量检索里检查配置）。`,
    };
  }
}
