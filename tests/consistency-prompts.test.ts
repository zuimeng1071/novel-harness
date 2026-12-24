import { describe, expect, it } from 'vitest';
import { createKnowledgeTools } from '../src/core/knowledge-tools.js';
import { buildSystemPrompt, buildTurnContext } from '../src/core/prompts.js';
import { SESSION_MODES } from '../src/core/session-mode.js';
import { createWritingTools } from '../src/core/tools.js';
import { createMemoryRepository } from '../src/store/memory.js';

describe('long-term consistency guidance in prompts', () => {
  it.each([null, ...SESSION_MODES])('teaches retrieval, synchronization, correction and error handling for mode %s', (mode) => {
    const system = buildSystemPrompt(mode);
    expect(system).toContain('长期一致性');
    expect(system).toContain('get_story_context');
    expect(system).toContain('按需');
    expect(system).toContain('list_entities');
    expect(system).toContain('list_story_memory');
    expect(system).toContain('list_foreshadows');
    expect(system).toContain('search_work');
    expect(system).toContain('save_entity');
    expect(system).toContain('entityId');
    expect(system).toContain('record_entity_state');
    expect(system).toContain('record_story_memory');
    expect(system).toContain('memoryUpdates');
    expect(system).toContain('resolve_foreshadow');
    expect(system).toContain('edit_document');
    expect(system).toContain('update_story_memory');
    expect(system).toContain('delete_entity');
    expect(system).toContain('工具返回错误');
    expect(system).toContain('不要谎称');
    // 引导是提示词而非硬门禁：不得出现不检索就拒绝写入的措辞。
    expect(system).not.toMatch(/未先.{0,8}(不能|禁止)(写入|保存)/);
    expect(system).not.toMatch(/必须先调用\s*get_story_context\s*才能/);
  });

  it.each([null, ...SESSION_MODES])('repeats the loop in the per-turn current task card for mode %s', (mode) => {
    const repo = createMemoryRepository();
    const context = buildTurnContext({
      works: [],
      work: null,
      documents: [],
      mode,
    });
    expect(context).toContain('<current_task>');
    expect(context).toContain('get_story_context');
    expect(context).toContain('按需');
    expect(context).toContain('edit_document');
    expect(context).toContain('update_story_memory');
    expect(context).toContain('工具报错');
    expect(context).toContain('不谎称保存成功');
    expect(context).not.toMatch(/未先.{0,8}(不能|禁止)(写入|保存)/);
    void repo;
  });

  it('guides each tool description on when to query, update, correct or delete', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    const binding = { workspaceId: 'work-1' };
    const writing = createWritingTools(repo, session.id, binding);
    const knowledge = createKnowledgeTools({ repo, sessionId: session.id, binding, mode: 'long' });
    const description = (toolLike: { description?: unknown } | undefined): string =>
      typeof toolLike?.description === 'string' ? toolLike.description : '';

    expect(description(writing.get_story_context)).toContain('写新章');
    expect(description(writing.get_story_context)).toContain('改设定');
    expect(description(writing.read_document)).toContain('edit_document');
    expect(description(writing.write_document)).toContain('edit_document');
    expect(description(writing.write_document)).toContain('delete_document');
    expect(description(writing.search_work)).toContain('前文');
    expect(description(writing.write_chapter)).toContain('get_story_context');
    expect(description(knowledge.save_entity)).toContain('delete_entity');
    expect(description(knowledge.save_entity)).toContain('写错');
    expect(description(knowledge.list_entities)).toContain('delete_entity');
    expect(description(knowledge.delete_entity)).toContain('已锁定');
    expect(description(knowledge.record_story_memory)).toContain('update_story_memory');
    expect(description(knowledge.record_story_memory)).toContain('delete_story_memory');
    expect(description(knowledge.update_story_memory)).toContain('memoryId');
    expect(description(knowledge.update_story_memory)).toContain('至少');
    expect(description(knowledge.delete_story_memory)).toContain('误记');
    expect(description(knowledge.list_story_memory)).toContain('update_story_memory');
    expect(description(knowledge.list_foreshadows)).toContain('delete_foreshadow');
    expect(description(knowledge.resolve_foreshadow)).toContain('delete_foreshadow');
    expect(description(knowledge.delete_foreshadow)).toContain('误记');
    expect(description(writing.edit_document)).toContain('恰好');
    expect(description(writing.edit_document)).toContain('oldText');
    expect(description(writing.delete_document)).toContain('快照');
    expect(description(writing.delete_document)).toContain('批注');
  });
});
