import { describe, expect, it } from 'vitest';
import {
  buildSystemPrompt,
  buildTurnContext,
  TURN_REQUIREMENTS_MAX_CHARS,
  TURN_STYLE_MAX_CHARS,
  WORK_REQUIREMENTS_PATH,
  WORK_STYLE_GUIDE_PATH,
} from '../src/core/prompts.js';
import { COMPACTION_SYSTEM_PROMPT } from '../src/core/compaction.js';
import type { StoredDocument, Work } from '../src/core/types.js';

const work: Work = { id: 'w1', title: '长夜行', createdAt: 1, updatedAt: 1 };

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
});
