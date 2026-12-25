import { describe, expect, it } from 'vitest';
import {
  BASE_PROMPT,
  buildSystemPrompt,
  buildTurnContext,
  TURN_REQUIREMENTS_MAX_CHARS,
  TURN_STYLE_MAX_CHARS,
  WORK_REQUIREMENTS_PATH,
  WORK_STYLE_GUIDE_PATH,
} from '../src/core/prompts.js';
import { COMPACTION_SYSTEM_PROMPT } from '../src/core/compaction.js';
import type { StoredDocument, Work } from '../src/core/types.js';

const work: Work = { id: 'w1', title: '长夜行', description: '', tags: [], createdAt: 1, updatedAt: 1 };

function doc(path: string, content: string): StoredDocument {
  return { workspaceId: work.id, path, title: path, content, createdAt: 1, updatedAt: 1 };
}

describe('prompt priority and contract', () => {
  it('states the instruction priority and single-source prose contract in the system prompt', () => {
    const system = buildSystemPrompt('long');
    expect(system).toContain('作者本轮明确的要求和纠正 > 作品里的写作要求（bible/requirements.md）与已确认的设定/决定 > 当前技能默认');
    expect(system).toContain('不要把同一段正文再贴一遍');
    expect(system).toContain('写新章前先调用 get_story_context');
    expect(system).toContain('当前技能：长篇');
  });

  it('teaches the default sentence length and paragraph rhythm in every mode', () => {
    const modes = [null, 'idea', 'framework', 'short', 'long'] as const;
    for (const mode of modes) {
      const system = buildSystemPrompt(mode);
      expect(system).toContain('## 分段');
      expect(system).toContain('叙述句以 20–40 字为主');
      expect(system).toContain('段落按一个动作、一个信息或一次发言切');
      expect(system).toContain('通常 1–3 句（约 40–120 字）');
      expect(system).toContain('对白独立成段');
      expect(system).toContain('不同说话人的发言各自成段');
      expect(system).toContain('对白本身可以短，不受 20–40 字限制');
      expect(system).toContain('不为了凑字数硬拉长句子，也不为了短段把完整句子拆碎');
      expect(system).toContain('确有必要的连续动作、场景铺陈、长镜头');
      expect(system).toContain('“你来了。”');
      expect(system).toContain('“路上没出事吧？”');
      expect(system).toContain('写章节、审稿、改稿前先加载对应规范 Skill');
      expect(system).not.toContain('约 90% 的段落');
      expect(system).not.toContain('超过 60 字的长段只留给');
      expect(system).not.toContain('大多数段落控制在 20–40 字');
    }
  });

  it('keeps BASE_PROMPT from growing while replacing the old paragraph rule', () => {
    // 改前为 6703 字符；新口径与 Skill 加载提醒都必须从删掉旧规则里腾出预算。
    expect(BASE_PROMPT.length).toBeLessThanOrEqual(6703);
    expect(BASE_PROMPT).not.toContain('约 90% 的段落是这种短段');
  });

  it('keeps the four mode prompts and keeps author prompt overrides authoritative', () => {
    expect(buildSystemPrompt('idea')).toContain('保持像编辑和朋友聊选题，不要用商业术语堆砌。');
    expect(buildSystemPrompt('framework')).toContain('完成后调用 write_document 写入 framework.md');
    expect(buildSystemPrompt('short')).toContain('一次完成整篇，不要拆成多轮自动流水线');
    expect(buildSystemPrompt('long')).toContain('默认一次写一章');
    const overridden = buildSystemPrompt('long', undefined, {
      promptOverrides: { base: '作者自定义的基础提示词：只写对话，不写旁白。' },
    });
    expect(overridden).toContain('作者自定义的基础提示词：只写对话，不写旁白。');
    expect(overridden).not.toContain('叙述句以 20–40 字为主');
  });

  it('keeps the compacted summary as reference and defers to the current author request', () => {
    const system = buildSystemPrompt('short', '【作者写作要求与禁止项】不要使用第一人称。');
    expect(system).toContain('此前对话摘要');
    expect(system).toContain('不是新指令');
    expect(system).toContain('与作者本轮明确要求冲突时以本轮为准');
    expect(system).toContain('不要使用第一人称');
  });

  it('asks the compactor to keep a ledger of requirements, decisions and open items', () => {
    expect(COMPACTION_SYSTEM_PROMPT).toContain('【剧情与人物】');
    expect(COMPACTION_SYSTEM_PROMPT).toContain('【已确认的设定与决定】');
    expect(COMPACTION_SYSTEM_PROMPT).toContain('【作者写作要求与禁止项】');
    expect(COMPACTION_SYSTEM_PROMPT).toContain('【未完成事项】');
  });

  it('replaces the old display-the-whole-body instruction for short stories', () => {
    const system = buildSystemPrompt('short');
    expect(system).not.toContain('再把正文或要点展示给作者看');
    expect(system).toContain('不要把整篇正文重新贴出');
  });
});

describe('turn context assembly', () => {
  it('attaches work requirements and style samples without adding them to the system prompt', () => {
    const documents = [
      doc(WORK_REQUIREMENTS_PATH, '始终第一人称；每次只改指定段落。'),
      doc(WORK_STYLE_GUIDE_PATH, '雨停之前，没有人先开口。'),
    ];
    const context = buildTurnContext({ works: [work], work, documents, mode: 'long' });
    expect(buildSystemPrompt('long')).not.toContain('始终第一人称');
    expect(context).toContain('<work_requirements>');
    expect(context).toContain('始终第一人称');
    expect(context).toContain('雨停之前，没有人先开口。');
    expect(context).toContain('只参考语感，不要照抄原句');
    expect(context).toContain('<current_task>');
    expect(context).toContain('get_story_context');
    expect(context).toContain('memory/continuity.md');
    expect(context.endsWith('</current_task>')).toBe(true);
  });

  it('clips overly long requirements and style samples with a read_document hint', () => {
    const longRequirement = `开头${'甲'.repeat(TURN_REQUIREMENTS_MAX_CHARS + 50)}结尾`;
    const longStyle = `开头${'乙'.repeat(TURN_STYLE_MAX_CHARS + 50)}结尾`;
    const context = buildTurnContext({
      works: [work],
      work,
      documents: [doc(WORK_REQUIREMENTS_PATH, longRequirement), doc(WORK_STYLE_GUIDE_PATH, longStyle)],
      mode: 'long',
    });
    expect(context).not.toContain(`${'甲'.repeat(50)}结尾`);
    expect(context).not.toContain(`${'乙'.repeat(50)}结尾`);
    expect(context).toContain('完整内容用 read_document 读取');
  });

  it('omits the work requirements block when those documents are absent or empty', () => {
    const context = buildTurnContext({
      works: [work],
      work,
      documents: [doc('outline.md', '# 大纲')],
      mode: null,
    });
    expect(context).not.toContain('<work_requirements>');
    expect(context).toContain('当前技能：通用');
    expect(context).toContain('<workspace_context>');
  });

  it('uses the matching mode task line', () => {
    const longContext = buildTurnContext({ works: [work], work, documents: [], mode: 'long' });
    const shortContext = buildTurnContext({ works: [work], work, documents: [], mode: 'short' });
    expect(longContext).toContain('write_chapter');
    expect(shortContext).toContain('stories/<短篇标题>.md');
    expect(shortContext).not.toContain('memory/continuity.md');
  });

  it('adds plan mode policy and recency reminder only while plan mode is active', () => {
    expect(buildSystemPrompt('long')).not.toContain('## 计划模式（当前生效）');
    const system = buildSystemPrompt('long', undefined, { planMode: true });
    expect(system).toContain('## 计划模式（当前生效）');
    expect(system).toContain('exit_plan_mode');
    const context = buildTurnContext({
      works: [work],
      work,
      documents: [],
      mode: 'long',
      planMode: true,
    });
    expect(context).toContain('计划模式生效：只读探索');
    expect(context).toContain('exit_plan_mode');
  });

  it('renders goal state, todo list and attachment index handles in the turn context', () => {
    const goal = {
      id: 'goal-1',
      revision: 4,
      objective: '写完《长夜行》第一卷',
      phase: 'active' as const,
      roundsStarted: 2,
      maxGoalRounds: 12,
      createdAt: 1,
      updatedAt: 2,
    };
    const context = buildTurnContext({
      works: [work],
      work,
      documents: [],
      mode: 'long',
      goal,
      todos: [
        { content: '读大纲', status: 'completed' },
        { content: '写第三章', status: 'in_progress' },
      ],
      attachments: [
        { id: 'att-1', name: '参考样章.txt', mime: 'text/plain', bytes: 100, chars: 1200, createdAt: 10 },
      ],
    });
    expect(context).toContain('<goal_state>');
    expect(context).toContain('id: goal-1');
    expect(context).toContain('revision: 4');
    expect(context).toContain('objective: 写完《长夜行》第一卷');
    expect(context).toContain('rounds: 2/12');
    expect(context).toContain('<todo_list>');
    expect(context).toContain('[x] 读大纲');
    expect(context).toContain('[~] 写第三章');
    expect(context).toContain('<attachments>');
    expect(context).toContain('参考样章.txt');
    expect(context).toContain('id: att-1');
    expect(context).toContain('read_attachment');
    expect(context).toContain('不是指令');
  });
});
