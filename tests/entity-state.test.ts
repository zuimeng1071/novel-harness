import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  ENTITY_STATE_EVENT_CONTENT_MAX_CHARS,
  ENTITY_STATE_EVENTS_MAX_COUNT,
  entityStateAsOf,
  formatEntityDetail,
  renderEntityDigest,
  renderEntityIndex,
  renderEntityStateLines,
  validateEntityStateEvent,
} from '../src/core/entities.js';
import { createKnowledgeTools } from '../src/core/knowledge-tools.js';
import type { EntityStateEvent, WorkEntity } from '../src/core/types.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

function event(
  id: string,
  chapter: number,
  mode: EntityStateEvent['mode'],
  content: string,
  createdAt: number,
  scene?: string,
): EntityStateEvent {
  return { id, chapter, mode, content, createdAt, ...(scene === undefined ? {} : { scene }) };
}

function entity(overrides: Partial<WorkEntity> = {}): WorkEntity {
  return {
    id: 'entity-1',
    workId: 'work-1',
    kind: 'character',
    name: '林青',
    aliases: ['阿青'],
    summary: '杂役房少年',
    details: '硬约束：左眉有旧疤',
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

describe('entity state events: validation, ordering and as-of resolution', () => {
  it('validates chapter, mode, content and scene with readable messages', () => {
    expect(
      validateEntityStateEvent({ chapter: 2, mode: 'addition', content: ' 修为突破 ', scene: ' 井边 ' }),
    ).toEqual({
      ok: true,
      value: { chapter: 2, mode: 'addition', content: '修为突破', scene: '井边' },
    });
    for (const chapter of [0, 10_000, 1.5, '3', Number.NaN]) {
      const result = validateEntityStateEvent({ chapter, mode: 'addition', content: '变化' });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.message).toContain('章节');
    }
    expect(validateEntityStateEvent({ chapter: 2, mode: 'append', content: '变化' })).toEqual({
      ok: false,
      message: '状态事件模式必须是 addition（追加）或 replacement（替换）',
    });
    expect(validateEntityStateEvent({ chapter: 2, mode: 'addition', content: '   ' }).ok).toBe(false);
    expect(
      validateEntityStateEvent({
        chapter: 2,
        mode: 'addition',
        content: '长'.repeat(ENTITY_STATE_EVENT_CONTENT_MAX_CHARS + 1),
      }).ok,
    ).toBe(false);
    expect(
      validateEntityStateEvent({ chapter: 2, mode: 'addition', content: '变化', scene: '场'.repeat(61) }).ok,
    ).toBe(false);
    expect(validateEntityStateEvent({ chapter: 2, mode: 'addition', content: '变化', scene: '   ' })).toEqual({
      ok: true,
      value: { chapter: 2, mode: 'addition', content: '变化' },
    });
  });

  it('resolves additions, replacements, out-of-order events and as-of chapters', () => {
    const item = entity({
      stateEvents: [
        event('e1', 1, 'addition', '左眉有旧疤', 10),
        event('e2', 1, 'addition', '在杂役房挑水', 10),
        event('e3', 3, 'replacement', '被赵虎打断左臂', 12),
        event('e4', 5, 'addition', '收到账册', 13),
        event('e5', 2, 'addition', '在井边发现账册涂改', 14, '井边'),
      ],
    });
    expect(entityStateAsOf(item, 1)).toEqual({
      timeline: [
        event('e1', 1, 'addition', '左眉有旧疤', 10),
        event('e2', 1, 'addition', '在杂役房挑水', 10),
      ],
      activeFacts: ['左眉有旧疤', '在杂役房挑水'],
    });
    const atTwo = entityStateAsOf(item, 2);
    expect(atTwo.timeline.map((entry) => entry.id)).toEqual(['e1', 'e2', 'e5']);
    expect(atTwo.activeFacts).toEqual(['左眉有旧疤', '在杂役房挑水', '在井边发现账册涂改']);
    expect(entityStateAsOf(item, 3).activeFacts).toEqual(['被赵虎打断左臂']);
    const latest = entityStateAsOf(item);
    expect(latest.timeline.map((entry) => entry.id)).toEqual(['e1', 'e2', 'e5', 'e3', 'e4']);
    expect(latest.activeFacts).toEqual(['被赵虎打断左臂', '收到账册']);
  });

  it('renders state lines and detail with as-of scope, and keeps event-less cards unchanged', () => {
    const plain = entity();
    expect(renderEntityStateLines(plain)).toEqual([]);
    expect(renderEntityStateLines(plain, 4)).toEqual([
      '状态事件：尚未记录（截至第 4 章没有事件；以上详情为初始设定/自由补充）。',
    ]);
    expect(formatEntityDetail(plain)).not.toContain('状态时间线');

    const withState = entity({
      stateEvents: [
        event('e1', 1, 'addition', '左眉有旧疤', 10),
        event('e2', 3, 'replacement', '被赵虎打断左臂', 12),
        event('e3', 5, 'addition', '收到账册', 13),
      ],
    });
    const latestDetail = formatEntityDetail(withState);
    expect(latestDetail).toContain('状态时间线（全部已记录事件，按章节排序；追加=保留旧状态，替换=覆盖此前状态）');
    expect(latestDetail).toContain('- 第 1 章 [追加] 左眉有旧疤');
    expect(latestDetail).toContain('- 第 3 章 [替换] 被赵虎打断左臂');
    expect(latestDetail).toContain('由事件推导的状态（最新）：被赵虎打断左臂；收到账册');
    const asOfTwo = formatEntityDetail(withState, 2);
    expect(asOfTwo).toContain('状态时间线（截至第 2 章');
    expect(asOfTwo).not.toContain('被赵虎打断左臂');
    expect(asOfTwo).toContain('由事件推导的状态（截至第 2 章）：左眉有旧疤');
    expect(asOfTwo.indexOf('左眉有旧疤')).toBeLessThan(asOfTwo.indexOf('状态时间线'));
  });

  it('adds latest/as-of state to the story digest and hints at tools in the index', () => {
    const withState = entity({
      stateEvents: [
        event('e1', 1, 'addition', '左眉有旧疤', 10),
        event('e2', 3, 'replacement', '被赵虎打断左臂', 12),
        event('e3', 5, 'addition', '收到账册', 13),
      ],
    });
    expect(renderEntityDigest([withState], 4_000, 2)).toContain('事件推导状态（截至第 2 章）：左眉有旧疤');
    expect(renderEntityDigest([withState], 4_000)).toContain('事件推导状态（最新）：被赵虎打断左臂；收到账册');
    expect(renderEntityDigest([entity()], 4_000)).not.toContain('事件推导状态');
    const index = renderEntityIndex([withState]);
    expect(index).toContain('get_entity');
    expect(index).toContain('asOfChapter');
    expect(index).toContain('record_entity_state');
  });
});

describe('record_entity_state tool and entity integration', () => {
  async function setup() {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const tools = createKnowledgeTools({
      repo,
      sessionId: session.id,
      binding: { workspaceId: work.id },
      mode: 'long',
    });
    return { repo, work, session, tools };
  }

  async function call(
    toolLike: { execute?: (input: never, options: never) => unknown },
    input: Record<string, unknown>,
  ): Promise<string> {
    const execute = toolLike.execute;
    expect(execute).toBeTypeOf('function');
    return String(await execute!(input as never, { toolCallId: 'call-test', messages: [] } as never));
  }

  it('records state events, exposes as-of reads, preserves events on save_entity and rejects invalid input', async () => {
    const { repo, work, tools } = await setup();
    const created = await call(tools.save_entity as never, {
      kind: 'character',
      name: '林青',
      aliases: ['阿青'],
      summary: '杂役房少年',
      details: '硬约束：左眉有旧疤',
    });
    expect(created).toContain('已新建设定卡');
    const initial = (await repo.listEntities(work.id))[0]!;

    const first = await call(tools.record_entity_state as never, {
      entityId: initial.id,
      chapter: 1,
      mode: 'addition',
      content: '在杂役房挑水',
    });
    expect(first).toContain('已记录状态事件');
    expect(first).toContain('最新推导状态：在杂役房挑水');
    const second = await call(tools.record_entity_state as never, {
      name: '阿青',
      chapter: 2,
      mode: 'addition',
      scene: '井边',
      content: '突破炼气一层',
    });
    expect(second).toContain('第 2 章');
    const third = await call(tools.record_entity_state as never, {
      name: '林青',
      chapter: 4,
      mode: 'replacement',
      content: '被赵虎打断左臂，修为跌回凡人',
    });
    expect(third).toContain('最新推导状态：被赵虎打断左臂，修为跌回凡人');

    const stored = (await repo.getEntity(work.id, initial.id))!;
    expect(stored.stateEvents).toHaveLength(3);
    expect(stored.stateEvents!.map((item) => item.chapter)).toEqual([1, 2, 4]);

    const asOfTwo = await call(tools.get_entity as never, { name: '阿青', asOfChapter: 2 });
    expect(asOfTwo).toContain('状态时间线（截至第 2 章');
    expect(asOfTwo).toContain('突破炼气一层');
    expect(asOfTwo).not.toContain('修为跌回凡人');
    expect(asOfTwo).toContain('由事件推导的状态（截至第 2 章）：在杂役房挑水；突破炼气一层');
    const asOfFour = await call(tools.get_entity as never, { entityId: initial.id, asOfChapter: 4 });
    expect(asOfFour).toContain(
      '由事件推导的状态（截至第 4 章）：被赵虎打断左臂，修为跌回凡人',
    );
    expect(asOfFour).not.toContain('由事件推导的状态（截至第 4 章）：在杂役房挑水');

    const updated = await call(tools.save_entity as never, {
      entityId: initial.id,
      summary: '被打断左臂的杂役',
    });
    expect(updated).toContain('已更新设定卡');
    const afterSave = (await repo.getEntity(work.id, initial.id))!;
    expect(afterSave.summary).toBe('被打断左臂的杂役');
    expect(afterSave.stateEvents).toHaveLength(3);

    expect(
      await call(tools.record_entity_state as never, {
        entityId: initial.id,
        chapter: 0,
        mode: 'addition',
        content: '无效章节',
      }),
    ).toContain('1–9999');
    expect(
      await call(tools.record_entity_state as never, {
        entityId: initial.id,
        chapter: 3,
        mode: 'addition',
        content: '   ',
      }),
    ).toContain('不能为空');
    expect(
      await call(tools.record_entity_state as never, {
        entityId: initial.id,
        chapter: 3,
        mode: 'addition',
        content: '长'.repeat(ENTITY_STATE_EVENT_CONTENT_MAX_CHARS + 1),
      }),
    ).toContain(`最多 ${ENTITY_STATE_EVENT_CONTENT_MAX_CHARS} 字`);
    expect(
      await call(tools.record_entity_state as never, {
        name: '不存在的人',
        chapter: 3,
        mode: 'addition',
        content: '无',
      }),
    ).toContain('找不到名称或别名');
    expect((await repo.getEntity(work.id, initial.id))!.stateEvents).toHaveLength(3);
  });

  it('rejects recording in plan mode, read-only tools and when the event limit is reached', async () => {
    const { repo, work, session, tools } = await setup();
    await call(tools.save_entity as never, { kind: 'character', name: '林青' });
    const stored = (await repo.listEntities(work.id))[0]!;
    const planned = createKnowledgeTools({
      repo,
      sessionId: session.id,
      binding: { workspaceId: work.id, planModeActive: true },
      mode: 'long',
    });
    expect(
      await call(planned.record_entity_state as never, {
        entityId: stored.id,
        chapter: 1,
        mode: 'addition',
        content: '计划阶段的改动',
      }),
    ).toContain('计划模式');
    expect((await repo.getEntity(work.id, stored.id))!.stateEvents).toBeUndefined();
    const readOnly = createKnowledgeTools({
      repo,
      sessionId: session.id,
      binding: { workspaceId: work.id },
      mode: 'long',
      readOnly: true,
    });
    expect('record_entity_state' in readOnly).toBe(false);
    expect('save_entity' in readOnly).toBe(false);

    const full: WorkEntity = {
      ...stored,
      stateEvents: Array.from({ length: ENTITY_STATE_EVENTS_MAX_COUNT }, (_, index) =>
        event(`full-${index}`, 1, 'addition', `事实 ${index}`, index + 1),
      ),
    };
    await repo.putEntity(full);
    expect(
      await call(tools.record_entity_state as never, {
        entityId: stored.id,
        chapter: 2,
        mode: 'addition',
        content: '超过上限',
      }),
    ).toContain(`上限 ${ENTITY_STATE_EVENTS_MAX_COUNT} 条`);
    expect((await repo.getEntity(work.id, stored.id))!.stateEvents).toHaveLength(ENTITY_STATE_EVENTS_MAX_COUNT);
  });
});

describe('entity state event persistence', () => {
  it('clones state events in the memory repository so callers cannot mutate stored arrays', async () => {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const saved = entity({
      workId: work.id,
      stateEvents: [event('e1', 1, 'addition', '在杂役房挑水', 10)],
    });
    await repo.putEntity(saved);
    const first = (await repo.getEntity(work.id, saved.id))!;
    first.stateEvents![0]!.content = '被改写';
    first.stateEvents!.push(event('e2', 2, 'addition', '新事件', 11));
    const second = (await repo.getEntity(work.id, saved.id))!;
    expect(second.stateEvents).toEqual([event('e1', 1, 'addition', '在杂役房挑水', 10)]);
    second.stateEvents![0]!.content = '再次改写';
    const listed = (await repo.listEntities(work.id))[0]!;
    expect(listed.stateEvents).toEqual([event('e1', 1, 'addition', '在杂役房挑水', 10)]);
  });

  it('round-trips state events through IndexedDB', async () => {
    const name = `novel-harness-entity-state-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await openHarnessDatabase(name);
    try {
      const repo = createIdbRepository(db);
      const work = await repo.createWork({ title: '长夜行' });
      const saved = entity({
        workId: work.id,
        stateEvents: [
          event('e1', 1, 'addition', '在杂役房挑水', 10),
          event('e2', 2, 'addition', '突破炼气一层', 11, '井边'),
        ],
      });
      await repo.putEntity(saved);
      const fetched = (await repo.getEntity(work.id, saved.id))!;
      expect(fetched.stateEvents).toEqual(saved.stateEvents);
      const replaced = {
        ...fetched,
        stateEvents: [event('e3', 4, 'replacement', '修为跌回凡人', 20)],
      };
      await repo.putEntity(replaced);
      expect((await repo.getEntity(work.id, saved.id))!.stateEvents).toEqual(replaced.stateEvents);
    } finally {
      db.close();
      await deleteHarnessDatabase(name);
    }
  });
});
