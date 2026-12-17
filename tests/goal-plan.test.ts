import { describe, expect, it } from 'vitest';
import {
  applyGoalCommand,
  DEFAULT_MAX_GOAL_ROUNDS,
  describeGoal,
  goalCanAutoContinue,
  goalRoundPrompt,
  parseGoalCommand,
} from '../src/core/goal.js';
import { parsePlanCommand, validatePlanMarkdown, PLAN_POLICY } from '../src/core/plan.js';
import { todoCounts, validateTodos } from '../src/core/todos.js';
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_CHARS,
  MAX_ATTACHMENT_FILES,
  sanitizeAttachmentName,
  sliceAttachment,
  validateAttachmentInput,
} from '../src/core/attachments.js';
import type { GoalState } from '../src/core/types.js';

const now = 1_700_000_000_000;

function create(overrides: Partial<GoalState> = {}): GoalState {
  return {
    id: 'goal-1',
    revision: 1,
    objective: '写完《长夜行》第一卷十章',
    phase: 'active',
    roundsStarted: 0,
    maxGoalRounds: DEFAULT_MAX_GOAL_ROUNDS,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('goal command parsing', () => {
  it('parses status, lifecycle words and objectives with literals preserved', () => {
    expect(parseGoalCommand('hello')).toBeNull();
    expect(parseGoalCommand('/goals x')).toBeNull();
    expect(parseGoalCommand('/goal')).toEqual({ kind: 'status' });
    expect(parseGoalCommand('/goal pause')).toEqual({ kind: 'pause' });
    expect(parseGoalCommand('/goal resume')).toEqual({ kind: 'resume' });
    expect(parseGoalCommand('/goal clear')).toEqual({ kind: 'clear' });
    expect(parseGoalCommand('/goal pause after verification')).toEqual({
      kind: 'create',
      objective: 'pause after verification',
    });
    expect(parseGoalCommand('/goal edit 写完第二卷')).toEqual({ kind: 'edit', objective: '写完第二卷' });
    expect(parseGoalCommand('/goal edit')).toEqual({ kind: 'invalid', message: '用法：/goal edit <新的目标描述>' });
    expect(parseGoalCommand('/goal  关于  雨夜   的长线目标 ')).toEqual({
      kind: 'create',
      objective: '关于  雨夜   的长线目标',
    });
    const cleaned = applyGoalCommand(null, parseGoalCommand('/goal  关于  雨夜   的长线目标 ')! as { kind: 'create'; objective: string }, {
      now,
      armed: false,
      newGoalId: () => 'g',
    });
    expect(cleaned.goal?.objective).toBe('关于 雨夜 的长线目标');
  });
});

describe('goal lifecycle', () => {
  it('creates an active goal, arms continuation, and rejects a second unfinished goal', () => {
    const created = applyGoalCommand(null, { kind: 'create', objective: '写完第一卷' }, {
      now,
      armed: false,
      newGoalId: () => 'goal-new',
      maxGoalRounds: 12,
    });
    expect(created.ok).toBe(true);
    expect(created.arm).toBe(true);
    expect(created.changed).toBe(true);
    expect(created.goal).toMatchObject({
      id: 'goal-new',
      revision: 1,
      objective: '写完第一卷',
      phase: 'active',
      roundsStarted: 0,
      maxGoalRounds: 12,
      createdAt: now,
    });
    expect(goalCanAutoContinue(created.goal)).toBe(true);

    const duplicate = applyGoalCommand(created.goal, { kind: 'create', objective: '另一个' }, { now, armed: true });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.error).toContain('已有未完成');
    expect(duplicate.changed).toBe(false);
    expect(duplicate.goal?.objective).toBe('写完第一卷');

    const completed = create({ phase: 'complete' });
    const replaced = applyGoalCommand(completed, { kind: 'create', objective: '新目标' }, {
      now,
      armed: false,
      newGoalId: () => 'goal-2',
    });
    expect(replaced.ok).toBe(true);
    expect(replaced.goal?.id).toBe('goal-2');
    expect(replaced.arm).toBe(true);
  });

  it('validates objective text and caps the round limit', () => {
    expect(applyGoalCommand(null, { kind: 'create', objective: '   ' }, { now, armed: false }).ok).toBe(false);
    const long = applyGoalCommand(null, { kind: 'create', objective: '长'.repeat(601) }, { now, armed: false });
    expect(long.ok).toBe(false);
    expect(long.error).toContain('过长');
    const capped = applyGoalCommand(null, { kind: 'create', objective: '目标' }, {
      now,
      armed: false,
      newGoalId: () => 'g',
      maxGoalRounds: 99_999,
    });
    expect(capped.goal?.maxGoalRounds).toBe(1000);
  });

  it('pauses, resumes, edits, and disarms continuation as appropriate', () => {
    const active = create();
    const paused = applyGoalCommand(active, { kind: 'pause' }, { now: now + 1, armed: true });
    expect(paused.ok).toBe(true);
    expect(paused.goal?.phase).toBe('paused');
    expect(paused.goal?.revision).toBe(2);
    expect(paused.arm).toBe(false);
    expect(goalCanAutoContinue(paused.goal)).toBe(false);

    const resumed = applyGoalCommand(paused.goal, { kind: 'resume' }, { now: now + 2, armed: false });
    expect(resumed.ok).toBe(true);
    expect(resumed.goal?.phase).toBe('active');
    expect(resumed.goal?.revision).toBe(3);
    expect(resumed.arm).toBe(true);

    const activeUnarmed = applyGoalCommand(active, { kind: 'resume' }, { now: now + 3, armed: false });
    expect(activeUnarmed.ok).toBe(true);
    expect(activeUnarmed.changed).toBe(false);
    expect(activeUnarmed.arm).toBe(true);

    const edited = applyGoalCommand(active, { kind: 'edit', objective: '写完两卷' }, { now: now + 4, armed: true });
    expect(edited.ok).toBe(true);
    expect(edited.goal?.objective).toBe('写完两卷');
    expect(edited.goal?.phase).toBe('active');
    expect(edited.arm).toBe(true);
    expect(applyGoalCommand(null, { kind: 'edit', objective: 'x' }, { now, armed: false }).ok).toBe(false);
  });

  it('blocks resume after the round limit and clears cleanly', () => {
    const active = create();
    const exhausted = create({ phase: 'blocked', roundsStarted: 256, maxGoalRounds: 256, blockedReason: 'round-limit' });
    const resumed = applyGoalCommand(exhausted, { kind: 'resume' }, { now, armed: false });
    expect(resumed.ok).toBe(false);
    expect(resumed.error).toContain('最大自动续行轮数');
    expect(goalCanAutoContinue(exhausted)).toBe(false);

    const blocked = create({ phase: 'blocked', roundsStarted: 3, blockedReason: '缺少作者设定' });
    const ok = applyGoalCommand(blocked, { kind: 'resume' }, { now, armed: false });
    expect(ok.ok).toBe(true);
    expect(ok.goal?.phase).toBe('active');
    expect(ok.goal?.blockedReason).toBeUndefined();

    const cleared = applyGoalCommand(active, { kind: 'clear' }, { now, armed: true });
    expect(cleared.goal).toBeNull();
    expect(cleared.arm).toBe(false);
    expect(cleared.notice).toContain('已清除长期目标');

    const status = applyGoalCommand(null, { kind: 'status' }, { now, armed: false });
    expect(status.notice).toContain('当前没有长期目标');
    expect(describeGoal(active, true)).toContain('自动续行已启用');
    expect(describeGoal(active, false)).toContain('自动续行未启用');
  });

  it('builds a bounded goal round prompt with evidence and anti-premature-stop rules', () => {
    const goal = create({ id: 'g-9', revision: 4, objective: '写完第一卷', roundsStarted: 2, maxGoalRounds: 30 });
    const prompt = goalRoundPrompt(goal, 3);
    expect(prompt).toContain('<goal_round round="3" max="30" goal_id="g-9" revision="4">');
    expect(prompt).toContain('长期目标：写完第一卷');
    expect(prompt).toContain('可验证的证据');
    expect(prompt).toContain('连续至少 3 轮');
    expect(prompt).toContain('todo_write');
    expect(prompt).toContain('</goal_round>');
  });
});

describe('plan mode parsing and validation', () => {
  it('parses /plan variants and requires a markdown heading', () => {
    expect(parsePlanCommand('hello')).toBeNull();
    expect(parsePlanCommand('/planner')).toBeNull();
    expect(parsePlanCommand('/plan')).toEqual({ kind: 'activate' });
    expect(parsePlanCommand('/plan off')).toEqual({ kind: 'deactivate' });
    expect(parsePlanCommand('/plan off later')).toEqual({ kind: 'activate_and_send', message: 'off later' });
    expect(parsePlanCommand('/plan 帮我规划第三章')).toEqual({
      kind: 'activate_and_send',
      message: '帮我规划第三章',
    });
    expect(validatePlanMarkdown('# 第三章计划\n\n1. 先读前文')).toBeNull();
    expect(validatePlanMarkdown('## 大纲\n\n步骤')).toBeNull();
    expect(validatePlanMarkdown('没有标题的计划')).toContain('以 # 标题开头');
    expect(validatePlanMarkdown('   ')).toContain('不能为空');
    expect(PLAN_POLICY).toContain('exit_plan_mode');
    expect(PLAN_POLICY).toContain('write_document');
  });
});

describe('todo validation', () => {
  it('normalizes and rejects empty/duplicate or parallel in-progress items', () => {
    const valid = validateTodos([
      { content: ' 读大纲 ', status: 'completed' },
      { content: '写第三章', status: 'in_progress' },
      { content: '核对连续性', status: 'pending' },
    ]);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.todos[0]).toEqual({ content: '读大纲', status: 'completed' });
      expect(todoCounts(valid.todos)).toEqual({ pending: 1, inProgress: 1, completed: 1 });
    }
    expect(validateTodos([{ content: ' ', status: 'pending' }]).ok).toBe(false);
    expect(
      validateTodos([
        { content: '重复', status: 'pending' },
        { content: '重复', status: 'pending' },
      ]).ok,
    ).toBe(false);
    expect(
      validateTodos([
        { content: 'A', status: 'in_progress' },
        { content: 'B', status: 'in_progress' },
      ]).ok,
    ).toBe(false);
    expect(validateTodos([]).ok).toBe(true);
    expect(validateTodos(Array.from({ length: 31 }, (_, index) => ({ content: `任务${index}`, status: 'pending' as const }))).ok).toBe(false);
  });
});

describe('attachment validation and slicing', () => {
  it('accepts text files, strips path components, and rejects binary/empty/oversize input', () => {
    expect(sanitizeAttachmentName('C:\\\\books\\\\参考小说.txt')).toBe('参考小说.txt');
    const ok = validateAttachmentInput({ name: '参考资料.md', mime: '', bytes: 1200, text: '# 第一章\n正文' });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.name).toBe('参考资料.md');
      expect(ok.value.mime).toBe('text/plain');
    }
    expect(validateAttachmentInput({ name: 'a.txt', mime: 'text/plain', bytes: 0, text: '' }).ok).toBe(false);
    expect(validateAttachmentInput({ name: 'a.bin', mime: 'application/octet-stream', bytes: 4, text: 'a\u0000b' }).ok).toBe(false);
    expect(
      validateAttachmentInput({ name: 'big.txt', mime: 'text/plain', bytes: MAX_ATTACHMENT_BYTES + 1, text: 'x' }).ok,
    ).toBe(false);
    expect(
      validateAttachmentInput({ name: 'long.txt', mime: 'text/plain', bytes: 10, text: '字'.repeat(MAX_ATTACHMENT_CHARS + 1) }).ok,
    ).toBe(false);
    expect(MAX_ATTACHMENT_FILES).toBe(5);
  });

  it('reads by unicode code point offset and limit', () => {
    const text = '甲乙丙丁戊己庚辛壬癸';
    expect(sliceAttachment(text, 1, 3)).toEqual({ totalChars: 10, start: 1, end: 3, content: '甲乙丙' });
    expect(sliceAttachment(text, 4, 10)).toEqual({ totalChars: 10, start: 4, end: 10, content: '丁戊己庚辛壬癸' });
    expect(sliceAttachment(text, 99, 5)).toBeNull();
  });
});
