import { describe, expect, it } from 'vitest';
import { createKnowledgeTools } from '../src/core/knowledge-tools.js';
import type { Foreshadow, MemoryBlock, WorkEntity } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

function entity(workId: string, overrides: Partial<WorkEntity> = {}): WorkEntity {
  return {
    id: 'entity-1',
    workId,
    kind: 'character',
    name: '林青',
    aliases: ['阿青'],
    summary: '杂役房少年，左眉有旧疤。',
    details: '硬约束：左眉有旧疤。',
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

function memory(workId: string, overrides: Partial<MemoryBlock> = {}): MemoryBlock {
  return {
    id: 'memory-1',
    workId,
    section: 'item',
    subject: '筑基丹',
    key: '数量',
    content: '还剩 10 颗',
    sourceChapter: 2,
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

function hook(workId: string, overrides: Partial<Foreshadow> = {}): Foreshadow {
  return {
    id: 'foreshadow-1',
    workId,
    content: '赵虎账册里被涂改的一页。',
    plantedChapter: 1,
    status: 'open',
    resolvedChapter: null,
    resolution: '',
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

async function call(
  toolLike: { execute?: (input: never, options: never) => unknown },
  input: Record<string, unknown>,
): Promise<string> {
  const execute = toolLike.execute;
  expect(execute).toBeTypeOf('function');
  return String(await execute!(input as never, { toolCallId: 'call-correction', messages: [] } as never));
}

async function setup() {
  const repo = createMemoryRepository();
  const work = await repo.createWork({ title: '长夜行' });
  const other = await repo.createWork({ title: '雨夜行' });
  const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
  const tools = createKnowledgeTools({
    repo,
    sessionId: session.id,
    binding: { workspaceId: work.id },
    mode: 'long',
  });
  return { repo, work, other, session, tools };
}

describe('delete_entity', () => {
  it('deletes an unlocked entity, records a traceable event and removes it from later reads', async () => {
    const { repo, work, tools } = await setup();
    await repo.putEntity(entity(work.id));
    const result = await call(tools.delete_entity as never, { entityId: 'entity-1' });
    expect(result).toContain('已删除设定卡');
    expect(result).toContain('林青');
    expect(await repo.listEntities(work.id)).toEqual([]);
    const events = await repo.listWorkEvents(work.id);
    const deleted = events.find((event) => event.type === 'entity_deleted');
    expect(deleted).toBeDefined();
    expect(deleted?.summary).toContain('林青');
    expect(deleted?.summary).toContain('左眉有旧疤');
    expect(deleted?.data).toMatchObject({
      entityId: 'entity-1',
      kind: 'character',
      name: '林青',
    });
  });

  it('refuses locked entities and does not delete or log them', async () => {
    const { repo, work, tools } = await setup();
    await repo.putEntity(entity(work.id, { locked: true, lockedAt: 50 }));
    const result = await call(tools.delete_entity as never, { entityId: 'entity-1' });
    expect(result).toContain('已锁定');
    expect(result).toContain('解锁');
    expect(await repo.getEntity(work.id, 'entity-1')).not.toBeNull();
    expect((await repo.listWorkEvents(work.id)).some((event) => event.type === 'entity_deleted')).toBe(false);
  });

  it('returns readable errors for missing ids, bad args, other works and plan mode', async () => {
    const { repo, work, other, tools } = await setup();
    await repo.putEntity(entity(other.id, { id: 'other-entity', name: '周砚' }));
    await repo.putEntity(entity(work.id));
    expect(await call(tools.delete_entity as never, { entityId: 'nope' })).toBe(
      '无法执行：找不到设定 nope；请先用 list_entities 查看可用 id',
    );
    expect(await call(tools.delete_entity as never, { entityId: '   ' })).toContain('entityId');
    // 另一部作品的同名 id 不能跨作品删除。
    expect(await call(tools.delete_entity as never, { entityId: 'other-entity' })).toContain('找不到设定');
    expect(await repo.getEntity(other.id, 'other-entity')).not.toBeNull();

    const planned = createKnowledgeTools({
      repo,
      sessionId: 's-plan',
      binding: { workspaceId: work.id, planModeActive: true },
      mode: 'long',
    });
    const refusal = await call(planned.delete_entity as never, { entityId: 'entity-1' });
    expect(refusal).toContain('计划模式');
    expect(await repo.getEntity(work.id, 'entity-1')).not.toBeNull();
  });

  it('is only registered for modes and roles that may write this class of knowledge', async () => {
    const { repo, work, session, tools } = await setup();
    expect('delete_entity' in tools).toBe(true);
    const readOnly = createKnowledgeTools({
      repo,
      sessionId: session.id,
      binding: { workspaceId: work.id },
      mode: 'long',
      readOnly: true,
    });
    expect('delete_entity' in readOnly).toBe(false);
    expect('update_story_memory' in readOnly).toBe(false);
    expect('delete_story_memory' in readOnly).toBe(false);
    expect('delete_foreshadow' in readOnly).toBe(false);
    for (const toolName of ['delete_entity', 'update_story_memory', 'delete_story_memory', 'delete_foreshadow']) {
      expect(toolName in createKnowledgeTools({ repo, sessionId: session.id, binding: { workspaceId: work.id }, mode: 'idea' })).toBe(false);
    }
    const short = createKnowledgeTools({ repo, sessionId: session.id, binding: { workspaceId: work.id }, mode: 'short' });
    expect('delete_entity' in short).toBe(false);
    expect('update_story_memory' in short).toBe(false);
    expect('delete_story_memory' in short).toBe(false);
    expect('delete_foreshadow' in short).toBe(true);
  });
});

describe('story memory update and delete', () => {
  it('updates only the supplied fields, validates limits, keeps id/createdAt and logs the change', async () => {
    const { repo, work, tools } = await setup();
    await repo.putMemoryBlock(memory(work.id));
    const result = await call(tools.update_story_memory as never, {
      memoryId: 'memory-1',
      content: '  还剩 7 颗  ',
      section: 'item',
      subject: '筑基丹',
      key: '库存',
      sourceChapter: 3,
    });
    expect(result).toContain('已更新长期记忆');
    expect(result).toContain('还剩 7 颗');
    const updated = await repo.getMemoryBlock(work.id, 'memory-1');
    expect(updated).toMatchObject({
      id: 'memory-1',
      workId: work.id,
      section: 'item',
      subject: '筑基丹',
      key: '库存',
      content: '还剩 7 颗',
      sourceChapter: 3,
      createdAt: 100,
    });
    expect(updated!.updatedAt).toBeGreaterThanOrEqual(100);
    const event = (await repo.listWorkEvents(work.id)).find((item) => item.type === 'memory_updated');
    expect(event?.summary).toContain('还剩 7 颗');
    expect(event?.data).toMatchObject({ memoryId: 'memory-1', section: 'item', subject: '筑基丹', sourceChapter: 3 });
    // 只改 key 时其它字段保留。
    await call(tools.update_story_memory as never, { memoryId: 'memory-1', key: '' });
    const cleared = await repo.getMemoryBlock(work.id, 'memory-1');
    expect(cleared?.key).toBeUndefined();
    expect(cleared?.content).toBe('还剩 7 颗');
  });

  it('rejects empty patches, invalid fields and unknown ids without changing data', async () => {
    const { repo, work, tools } = await setup();
    await repo.putMemoryBlock(memory(work.id));
    expect(await call(tools.update_story_memory as never, { memoryId: 'memory-1' })).toContain('至少');
    expect(await call(tools.update_story_memory as never, { memoryId: 'memory-1', content: '   ' })).toContain('内容不能为空');
    expect(await call(tools.update_story_memory as never, { memoryId: 'memory-1', subject: '人'.repeat(61) })).toContain('最多');
    expect(await call(tools.update_story_memory as never, { memoryId: 'memory-1', key: 'k'.repeat(41) })).toContain('最多');
    expect(await call(tools.update_story_memory as never, { memoryId: 'memory-1', content: '字'.repeat(401) })).toContain('最多');
    expect(await call(tools.update_story_memory as never, { memoryId: 'memory-1', sourceChapter: 0 })).toContain('来源章');
    expect(await call(tools.update_story_memory as never, { memoryId: 'missing', content: 'x' })).toBe(
      '无法执行：找不到长期记忆 missing；请先用 list_story_memory 查看可用 id',
    );
    expect(await call(tools.update_story_memory as never, { memoryId: '  ', content: 'x' })).toContain('memoryId');
    expect((await repo.getMemoryBlock(work.id, 'memory-1'))?.content).toBe('还剩 10 颗');
    expect(await repo.getMemoryBlock(work.id, 'missing')).toBeNull();
  });

  it('deletes a memory block with a traceable event and removes it from subsequent reads', async () => {
    const { repo, work, other, tools } = await setup();
    await repo.putMemoryBlock(memory(work.id));
    await repo.putMemoryBlock(memory(other.id, { id: 'other-memory', subject: '周砚', content: '另一部作品的记忆' }));
    expect(await call(tools.delete_story_memory as never, { memoryId: 'other-memory' })).toContain('找不到');
    expect(await repo.getMemoryBlock(other.id, 'other-memory')).not.toBeNull();
    const result = await call(tools.delete_story_memory as never, { memoryId: 'memory-1' });
    expect(result).toContain('已删除长期记忆');
    expect(result).toContain('筑基丹');
    expect(await repo.getMemoryBlock(work.id, 'memory-1')).toBeNull();
    const event = (await repo.listWorkEvents(work.id)).find((item) => item.type === 'memory_deleted');
    expect(event?.summary).toContain('筑基丹');
    expect(event?.summary).toContain('还剩 10 颗');
    expect(event?.data).toMatchObject({ memoryId: 'memory-1', section: 'item', subject: '筑基丹', sourceChapter: 2 });
    expect(await call(tools.delete_story_memory as never, { memoryId: 'memory-1' })).toContain('找不到');
    expect(await call(tools.delete_story_memory as never, { memoryId: '  ' })).toContain('memoryId');
  });
});

describe('delete_foreshadow', () => {
  it('deletes the entry, logs what was deleted and refuses missing/other-work ids', async () => {
    const { repo, work, other, tools } = await setup();
    await repo.putForeshadow(hook(work.id));
    await repo.putForeshadow(hook(other.id, { id: 'other-hook', content: '另一部的伏笔' }));
    expect(await call(tools.delete_foreshadow as never, { foreshadowId: 'other-hook' })).toContain('找不到');
    expect(await repo.getForeshadow(other.id, 'other-hook')).not.toBeNull();
    const result = await call(tools.delete_foreshadow as never, { foreshadowId: 'foreshadow-1' });
    expect(result).toContain('已删除伏笔');
    expect(result).toContain('被涂改的一页');
    expect(await repo.getForeshadow(work.id, 'foreshadow-1')).toBeNull();
    const event = (await repo.listWorkEvents(work.id)).find((item) => item.type === 'foreshadow_deleted');
    expect(event?.summary).toContain('被涂改的一页');
    expect(event?.data).toMatchObject({ foreshadowId: 'foreshadow-1', plantedChapter: 1 });
    expect(await call(tools.delete_foreshadow as never, { foreshadowId: 'foreshadow-1' })).toBe(
      '无法执行：找不到伏笔 foreshadow-1；请先用 list_foreshadows 查看可用 id',
    );
    expect(await call(tools.delete_foreshadow as never, { foreshadowId: ' ' })).toContain('foreshadowId');
  });

  it('rejects deletes in plan mode without touching the board', async () => {
    const { repo, work } = await setup();
    await repo.putForeshadow(hook(work.id));
    const planned = createKnowledgeTools({
      repo,
      sessionId: 's-plan',
      binding: { workspaceId: work.id, planModeActive: true },
      mode: 'long',
    });
    expect(await call(planned.delete_foreshadow as never, { foreshadowId: 'foreshadow-1' })).toContain('计划模式');
    expect(await repo.getForeshadow(work.id, 'foreshadow-1')).not.toBeNull();
  });
});
