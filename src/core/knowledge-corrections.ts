import { ENTITY_KIND_LABELS } from './entities.js';
import { appendWorkEvent } from './events.js';
import { MEMORY_SECTION_LABELS, validateMemoryBlockRecord } from './memory-blocks.js';
import type { HarnessRepository } from './repository.js';
import type { MemoryBlock, MemorySection } from './types.js';

/** 纠错类写操作结果：失败时 message 是给模型的可读原因，且不改动数据。 */
export interface CorrectionResult {
  ok: boolean;
  message: string;
}

function rejection(message: string): CorrectionResult {
  return { ok: false, message: `无法执行：${message}` };
}

function clipInline(text: string, maxChars: number): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  return chars.length <= maxChars ? chars.join('') : `${chars.slice(0, maxChars - 1).join('')}…`;
}

/** 删除一张未锁定的设定卡；删除前写 entity_deleted 事件（id/kind/name/summary）。 */
export async function deleteEntityRecord(
  repo: HarnessRepository,
  workId: string,
  rawEntityId: unknown,
): Promise<CorrectionResult> {
  const entityId = String(rawEntityId ?? '').trim();
  if (entityId === '') return rejection('delete_entity 需要提供 entityId；请先用 list_entities 查看可用 id');
  const entity = await repo.getEntity(workId, entityId);
  if (entity === null) return rejection(`找不到设定 ${entityId}；请先用 list_entities 查看可用 id`);
  if (entity.locked === true) {
    return rejection(
      `设定卡「${entity.name}」（id: ${entity.id}）已锁定（作者已锁定），不能删除；请作者明确要求后用 set_entity_lock 解锁后再删除。`,
    );
  }
  const kindLabel = ENTITY_KIND_LABELS[entity.kind];
  await appendWorkEvent(repo, {
    workId,
    type: 'entity_deleted',
    summary: `删除设定卡 [${kindLabel}] ${entity.name}（id: ${entity.id}）：${clipInline(entity.summary, 120) || '（无摘要）'}`,
    data: {
      entityId: entity.id,
      kind: entity.kind,
      name: entity.name,
      summary: entity.summary,
    },
  });
  await repo.deleteEntity(workId, entity.id);
  return {
    ok: true,
    message: `已删除设定卡 [${kindLabel}] ${entity.name}（id: ${entity.id}）；删除事件已记录。`,
  };
}

export interface UpdateStoryMemoryInput {
  memoryId?: unknown;
  section?: MemorySection;
  subject?: string;
  key?: string;
  content?: string;
  sourceChapter?: number;
}

/**
 * 按 memoryId 修改长期记忆的任意字段子集（至少一项），沿用字段校验与数量上限语义；
 * id/createdAt 不变，updatedAt 前进，写 memory_updated 事件。
 */
export async function updateStoryMemoryRecord(
  repo: HarnessRepository,
  workId: string,
  input: UpdateStoryMemoryInput,
): Promise<CorrectionResult> {
  const memoryId = String(input.memoryId ?? '').trim();
  if (memoryId === '') return rejection('update_story_memory 需要提供 memoryId；请先用 list_story_memory 查看可用 id');
  const existing = await repo.getMemoryBlock(workId, memoryId);
  if (existing === null) return rejection(`找不到长期记忆 ${memoryId}；请先用 list_story_memory 查看可用 id`);
  const hasPatch = [
    input.section,
    input.subject,
    input.key,
    input.content,
    input.sourceChapter,
  ].some((value) => value !== undefined);
  if (!hasPatch) {
    return rejection('更新长期记忆需要至少提供 section / subject / key / content / sourceChapter 中的一项');
  }
  const checked = validateMemoryBlockRecord({
    section: input.section ?? existing.section,
    subject: input.subject ?? existing.subject,
    key: input.key !== undefined ? input.key : existing.key,
    content: input.content ?? existing.content,
    sourceChapter: input.sourceChapter ?? existing.sourceChapter,
  });
  if (!checked.ok) return rejection(checked.message);
  const value = checked.value;
  const updated: MemoryBlock = {
    id: existing.id,
    workId: existing.workId,
    section: value.section,
    subject: value.subject,
    ...(value.key === undefined ? {} : { key: value.key }),
    content: value.content,
    sourceChapter: value.sourceChapter,
    createdAt: existing.createdAt,
    updatedAt: Math.max(Date.now(), existing.updatedAt + 1),
  };
  await repo.putMemoryBlock(updated);
  const label = MEMORY_SECTION_LABELS[updated.section];
  await appendWorkEvent(repo, {
    workId,
    type: 'memory_updated',
    summary: `更新长期记忆（id: ${updated.id}）[${label}] ${updated.subject}${updated.key === undefined ? '' : ` · ${updated.key}`}：${clipInline(existing.content, 80)} → ${clipInline(updated.content, 100)}（来源第 ${updated.sourceChapter} 章）`,
    data: {
      memoryId: updated.id,
      section: updated.section,
      subject: updated.subject,
      sourceChapter: updated.sourceChapter,
    },
  });
  const keyText = updated.key === undefined ? '' : ` · ${updated.key}`;
  return {
    ok: true,
    message: `已更新长期记忆（id: ${updated.id}，[${label}] ${updated.subject}${keyText}，来源第 ${updated.sourceChapter} 章）：${updated.content}。`,
  };
}

/** 删除一条长期记忆，写 memory_deleted 事件（分区、对象、内容摘要）。 */
export async function deleteStoryMemoryRecord(
  repo: HarnessRepository,
  workId: string,
  rawMemoryId: unknown,
): Promise<CorrectionResult> {
  const memoryId = String(rawMemoryId ?? '').trim();
  if (memoryId === '') return rejection('delete_story_memory 需要提供 memoryId；请先用 list_story_memory 查看可用 id');
  const existing = await repo.getMemoryBlock(workId, memoryId);
  if (existing === null) return rejection(`找不到长期记忆 ${memoryId}；请先用 list_story_memory 查看可用 id`);
  const label = MEMORY_SECTION_LABELS[existing.section];
  const keyText = existing.key === undefined ? '' : ` · ${existing.key}`;
  await appendWorkEvent(repo, {
    workId,
    type: 'memory_deleted',
    summary: `删除长期记忆 [${label}] ${existing.subject}${keyText}：${existing.content}（来源第 ${existing.sourceChapter} 章）`,
    data: {
      memoryId: existing.id,
      section: existing.section,
      subject: existing.subject,
      sourceChapter: existing.sourceChapter,
    },
  });
  await repo.deleteMemoryBlock(workId, existing.id);
  return {
    ok: true,
    message: `已删除长期记忆（id: ${existing.id}，[${label}] ${existing.subject}${keyText}，来源第 ${existing.sourceChapter} 章）：${existing.content}。`,
  };
}

/** 删除一条伏笔记录，写 foreshadow_deleted 事件（id、埋设章、内容、状态）。 */
export async function deleteForeshadowRecord(
  repo: HarnessRepository,
  workId: string,
  rawForeshadowId: unknown,
): Promise<CorrectionResult> {
  const foreshadowId = String(rawForeshadowId ?? '').trim();
  if (foreshadowId === '') {
    return rejection('delete_foreshadow 需要提供 foreshadowId；请先用 list_foreshadows 查看可用 id');
  }
  const existing = await repo.getForeshadow(workId, foreshadowId);
  if (existing === null) return rejection(`找不到伏笔 ${foreshadowId}；请先用 list_foreshadows 查看可用 id`);
  const chapterText = existing.plantedChapter === null ? '' : `（埋设第 ${existing.plantedChapter} 章）`;
  await appendWorkEvent(repo, {
    workId,
    type: 'foreshadow_deleted',
    summary: `删除伏笔 ${existing.id}${chapterText}：${existing.content}`,
    data: {
      foreshadowId: existing.id,
      plantedChapter: existing.plantedChapter,
      status: existing.status,
    },
  });
  await repo.deleteForeshadow(workId, existing.id);
  return {
    ok: true,
    message: `已删除伏笔（id: ${existing.id}${chapterText}）：${existing.content}。`,
  };
}
