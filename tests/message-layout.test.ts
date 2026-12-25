import { beforeEach, describe, expect, it } from 'vitest';
import {
  layoutAssistantTurn,
  toolCategoryOf,
  type AssistantTurnLayout,
  type ProcessGroupBlock,
} from '../src/app/message-layout.js';

let toolSequence = 0;

beforeEach(() => {
  toolSequence = 0;
});

function tool(name: string, state = 'output-available', extra: Record<string, unknown> = {}) {
  toolSequence += 1;
  return {
    type: 'dynamic-tool',
    toolName: name,
    toolCallId: `call-${toolSequence}`,
    state,
    input: {},
    ...(state === 'output-available' ? { output: '完成' } : {}),
    ...(state === 'output-error' ? { errorText: '失败了' } : {}),
    ...extra,
  };
}

function reasoning(text: string) {
  return { type: 'reasoning', text };
}

function reply(text: string) {
  return { type: 'text', text };
}

const step = { type: 'step-start' };

function groupsOf(layout: AssistantTurnLayout): ProcessGroupBlock[] {
  return layout.blocks.filter((block): block is ProcessGroupBlock => block.kind === 'process');
}

describe('layoutAssistantTurn', () => {
  it('keeps adjacent thinking and tool calls in one group and starts a new group after each visible reply', () => {
    const layout = layoutAssistantTurn(
      [
        step,
        reasoning('先看第一章'),
        tool('read_document'),
        step,
        reasoning('把新章写进去'),
        tool('write_chapter'),
        reply('已写入。'),
        step,
        reasoning('回读检查'),
        tool('read_document'),
        reply('检查完了。'),
      ],
      { streaming: false },
    );

    expect(layout.blocks.map((block) => block.kind)).toEqual(['process', 'reply', 'process', 'reply']);
    const groups = groupsOf(layout);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.members.map((member) => member.kind)).toEqual(['reasoning', 'tool', 'reasoning', 'tool']);
    expect(
      groups[0]?.members.map((member) => (member.kind === 'reasoning' ? member.text : member.info.name)),
    ).toEqual(['先看第一章', 'read_document', '把新章写进去', 'write_chapter']);
    expect(groups[1]?.members.map((member) => member.kind)).toEqual(['reasoning', 'tool']);
    expect(layout.replies).toEqual(['已写入。', '检查完了。']);
    expect(groups.every((group) => group.closed)).toBe(true);
  });

  it('does not split a process group at model step boundaries', () => {
    const layout = layoutAssistantTurn([
      step,
      reasoning('第一步'),
      step,
      tool('read_document'),
      step,
      reasoning('第二步'),
      step,
      tool('list_entities'),
    ]);

    expect(layout.blocks.map((block) => block.kind)).toEqual(['process']);
    expect(groupsOf(layout)[0]?.members.map((member) => member.kind)).toEqual([
      'reasoning',
      'tool',
      'reasoning',
      'tool',
    ]);
  });

  it('ignores blank reasoning, blank text, and unrecognized parts without creating empty blocks', () => {
    const layout = layoutAssistantTurn([
      reasoning('   '),
      tool('read_document'),
      step,
      reply('\n\n'),
      { type: 'source-url', url: 'https://example.test' },
      null,
      42,
      { type: 'text' },
      { type: 'data-extra', data: { ignored: true } },
      reply('真正的回复'),
      reasoning(''),
    ]);

    expect(layout.blocks.map((block) => block.kind)).toEqual(['process', 'reply']);
    expect(groupsOf(layout)).toHaveLength(1);
    expect(groupsOf(layout)[0]?.members).toHaveLength(1);
    expect(layout.replies).toEqual(['真正的回复']);
  });

  it('keeps the trailing group open while streaming and titles it with the live activity', () => {
    const thinking = layoutAssistantTurn([reasoning('让我想想')], { streaming: true });
    expect(groupsOf(thinking)[0]?.closed).toBe(false);
    expect(groupsOf(thinking)[0]?.activity.title).toBe('正在分析请求');

    const runningTool = layoutAssistantTurn(
      [tool('read_document'), tool('write_chapter', 'input-available')],
      { streaming: true },
    );
    expect(groupsOf(runningTool)[0]?.closed).toBe(false);
    expect(groupsOf(runningTool)[0]?.activity.title).toBe('正在写入作品');

    const betweenSteps = layoutAssistantTurn([tool('read_document'), reasoning('考虑下一步')], {
      streaming: true,
    });
    expect(groupsOf(betweenSteps)[0]?.closed).toBe(false);
    expect(groupsOf(betweenSteps)[0]?.activity.title).toBe('已读取资料，正在思考下一步');
  });

  it('closes a group as soon as a reply appears even while the turn is still streaming', () => {
    const layout = layoutAssistantTurn(
      [tool('read_document'), reply('阶段回复'), reasoning('继续想')],
      { streaming: true },
    );

    expect(layout.blocks.map((block) => block.kind)).toEqual(['process', 'reply', 'process']);
    const groups = groupsOf(layout);
    expect(groups[0]?.closed).toBe(true);
    expect(groups[0]?.activity.title).toBe('已读取资料');
    expect(groups[1]?.closed).toBe(false);
    expect(groups[1]?.activity.title).toBe('正在分析请求');
  });

  it('summarizes a closed group by ranked categories using the DSH wording', () => {
    const twoKinds = layoutAssistantTurn([
      tool('read_document'),
      tool('write_chapter'),
      tool('read_document'),
      reply('完成'),
    ]);
    expect(groupsOf(twoKinds)[0]?.activity.title).toBe('已读取资料并写入作品');

    const threeKinds = layoutAssistantTurn([
      tool('read_document'),
      tool('write_document'),
      tool('search_work'),
      tool('web_search'),
      reply('完成'),
    ]);
    expect(groupsOf(threeKinds)[0]?.activity.title).toBe('已读取资料，写入作品，搜索作品等');

    const analysisOnly = layoutAssistantTurn([reasoning('只在想'), reply('完成')]);
    expect(groupsOf(analysisOnly)[0]?.activity.title).toBe('已完成分析');
  });

  it('classifies known novel-harness tools and treats unknown or external tools as generic tools', () => {
    expect(toolCategoryOf('read_document')).toBe('read');
    expect(toolCategoryOf('list_entities')).toBe('read');
    expect(toolCategoryOf('get_story_context')).toBe('read');
    expect(toolCategoryOf('write_document')).toBe('write');
    expect(toolCategoryOf('save_entity')).toBe('write');
    expect(toolCategoryOf('edit_document')).toBe('edit');
    expect(toolCategoryOf('apply_deai_rewrite')).toBe('edit');
    expect(toolCategoryOf('search_work')).toBe('search');
    expect(toolCategoryOf('semantic_search')).toBe('search');
    expect(toolCategoryOf('web_search')).toBe('webSearch');
    expect(toolCategoryOf('web_fetch')).toBe('webFetch');
    expect(toolCategoryOf('subagent')).toBe('subagents');
    expect(toolCategoryOf('get_goal')).toBe('plan');
    expect(toolCategoryOf('create_goal')).toBe('plan');
    expect(toolCategoryOf('update_goal')).toBe('plan');
    expect(toolCategoryOf('todo_write')).toBe('plan');
    expect(toolCategoryOf('exit_plan_mode')).toBe('plan');
    expect(toolCategoryOf('switch_work')).toBe('tools');
    expect(toolCategoryOf('mcp__files__read_file')).toBe('tools');
    expect(toolCategoryOf('未来新增工具')).toBe('tools');
  });

  it('estimates the step count from step markers or, for legacy messages, from tool calls', () => {
    expect(layoutAssistantTurn([step, step, step, reply('x')]).steps).toBe(3);
    expect(layoutAssistantTurn([tool('write_chapter'), reply('好了')]).steps).toBe(2);
    expect(layoutAssistantTurn([reply('只有一句话')]).steps).toBe(1);
    expect(layoutAssistantTurn([]).steps).toBe(0);
  });

  it('reads tool error details and tolerates malformed parts', () => {
    const layout = layoutAssistantTurn([
      { type: 'dynamic-tool', state: 'input-available' },
      {
        type: 'tool-read_document',
        toolCallId: 'read-1',
        state: 'output-error',
        input: { path: 'chapters/001.md' },
        errorText: '读取失败：文件不存在',
      },
    ]);

    expect(layout.blocks.map((block) => block.kind)).toEqual(['process']);
    const members = groupsOf(layout)[0]?.members ?? [];
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member?.kind).toBe('tool');
    if (member?.kind === 'tool') {
      expect(member.info).toMatchObject({
        name: 'read_document',
        state: 'output-error',
        errorText: '读取失败：文件不存在',
      });
    }
  });
});
