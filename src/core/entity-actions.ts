import type { HarnessRepository } from './repository.js';
import type { WorkEntity } from './types.js';
import { appendWorkEvent } from './events.js';
import { ENTITY_KIND_LABELS } from './entities.js';

/**
 * 锁定/解锁一张设定卡并追加 entity_lock_changed 事件；调用方负责权限、模式与目标唯一性校验。
 * 只修改锁定字段与 updatedAt；解锁时删除 locked/lockedAt，返回写入后的实体。
 */
export async function setEntityLock(
  repo: HarnessRepository,
  workId: string,
  entity: WorkEntity,
  locked: boolean,
  now = Date.now(),
): Promise<WorkEntity> {
  let updated: WorkEntity;
  if (locked) {
    updated = { ...entity, locked: true, lockedAt: now, updatedAt: now };
  } else {
    const { locked: _locked, lockedAt: _lockedAt, ...rest } = entity;
    updated = { ...rest, updatedAt: now };
  }
  await repo.putEntity(updated);
  await appendWorkEvent(repo, {
    workId,
    type: 'entity_lock_changed',
    summary: `${locked ? '锁定' : '解锁'}设定卡 [${ENTITY_KIND_LABELS[entity.kind]}] ${entity.name}`,
    data: { entityId: entity.id, locked },
  });
  return updated;
}
