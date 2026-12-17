import type { GoalState } from './types.js';

export const DEFAULT_MAX_GOAL_ROUNDS = 256;
export const MAX_GOAL_ROUNDS_LIMIT = 1000;
export const MAX_GOAL_OBJECTIVE_CHARS = 600;

export const GOAL_PHASE_LABELS: Readonly<Record<GoalState['phase'], string>> = {
  active: '进行中',
  paused: '已暂停',
  blocked: '受阻',
  complete: '已完成',
};

export type GoalCommand =
  | { kind: 'status' }
  | { kind: 'create'; objective: string }
  | { kind: 'edit'; objective: string }
  | { kind: 'pause' }
  | { kind: 'resume' }
  | { kind: 'clear' }
  | { kind: 'invalid'; message: string };

export interface GoalCommandResult {
  ok: boolean;
  goal: GoalState | null;
  changed: boolean;
  /** 是否应启用自动续行（目标 active 且由命令/流程授权）。 */
  arm: boolean;
  notice: string;
  error?: string;
}

export interface GoalCommandContext {
  now: number;
  armed: boolean;
  newGoalId?: () => string;
  maxGoalRounds?: number;
}

function cleanObjective(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/** 解析 `/goal ...`；非 /goal 输入返回 null（交给普通消息或其它命令）。 */
export function parseGoalCommand(input: string): GoalCommand | null {
  const text = input.trim();
  if (!/^\/goal(?:\s|$)/.test(text)) return null;
  const rest = text.slice('/goal'.length).trim();
  if (rest === '') return { kind: 'status' };
  if (rest === 'pause') return { kind: 'pause' };
  if (rest === 'resume') return { kind: 'resume' };
  if (rest === 'clear') return { kind: 'clear' };
  if (rest === 'edit') return { kind: 'invalid', message: '用法：/goal edit <新的目标描述>' };
  const editMatch = /^edit\s+([\s\S]+)$/.exec(rest);
  if (editMatch !== null) return { kind: 'edit', objective: editMatch[1]!.trim() };
  return { kind: 'create', objective: rest };
}

export function goalUsage(): string {
  return '用法：/goal <目标> 创建并开始推进；/goal 查看状态；/goal pause 暂停；/goal resume 继续；/goal edit <目标> 修改；/goal clear 清除。';
}

export function describeGoal(goal: GoalState | null | undefined, armed: boolean): string {
  if (goal === null || goal === undefined) {
    return `当前没有长期目标。${goalUsage()}`;
  }
  const lines = [
    `长期目标：${goal.objective}`,
    `状态：${GOAL_PHASE_LABELS[goal.phase]} · 自动续行${armed && goal.phase === 'active' ? '已启用' : '未启用'} · 已开始 ${goal.roundsStarted}/${goal.maxGoalRounds} 轮`,
  ];
  if (goal.blockedReason !== undefined && goal.blockedReason !== '') {
    lines.push(`受阻原因：${goal.blockedReason}`);
  }
  return lines.join('\n');
}

function reject(current: GoalState | null | undefined, armed: boolean, message: string): GoalCommandResult {
  return { ok: false, goal: current ?? null, changed: false, arm: armed, notice: message, error: message };
}

function validObjective(raw: string): { ok: true; value: string } | { ok: false; message: string } {
  const value = cleanObjective(raw);
  if (value === '') return { ok: false, message: '目标描述不能为空。' };
  if (Array.from(value).length > MAX_GOAL_OBJECTIVE_CHARS) {
    return { ok: false, message: `目标描述过长（最多 ${MAX_GOAL_OBJECTIVE_CHARS} 字）。` };
  }
  return { ok: true, value };
}

function nextRevision(goal: GoalState, now: number, patch: Partial<GoalState>): GoalState {
  return { ...goal, ...patch, revision: goal.revision + 1, updatedAt: now };
}

/** 应用 `/goal` 命令到当前 goal；纯函数，便于测试。 */
export function applyGoalCommand(
  current: GoalState | null | undefined,
  command: GoalCommand,
  context: GoalCommandContext,
): GoalCommandResult {
  const armed = context.armed;
  const existing = current ?? null;
  switch (command.kind) {
    case 'status':
      return { ok: true, goal: existing, changed: false, arm: armed, notice: describeGoal(existing, armed) };
    case 'invalid':
      return reject(existing, armed, command.message);
    case 'clear':
      if (existing === null) {
        return { ok: true, goal: null, changed: false, arm: false, notice: '当前没有长期目标。' };
      }
      return { ok: true, goal: null, changed: true, arm: false, notice: '已清除长期目标。' };
    case 'create': {
      if (existing !== null && existing.phase !== 'complete') {
        return reject(
          existing,
          armed,
          '已有未完成的长期目标；请先 /goal resume、pause 或 clear，或用 /goal edit 修改当前目标。',
        );
      }
      const objective = validObjective(command.objective);
      if (!objective.ok) return reject(existing, armed, objective.message);
      const rounds = context.maxGoalRounds ?? DEFAULT_MAX_GOAL_ROUNDS;
      const id = (context.newGoalId ?? (() => `goal-${Math.random().toString(36).slice(2, 10)}`))();
      const created: GoalState = {
        id,
        revision: 1,
        objective: objective.value,
        phase: 'active',
        roundsStarted: 0,
        maxGoalRounds: Math.min(MAX_GOAL_ROUNDS_LIMIT, Math.max(1, Math.trunc(rounds))),
        createdAt: context.now,
        updatedAt: context.now,
      };
      return {
        ok: true,
        goal: created,
        changed: true,
        arm: true,
        notice: `已创建长期目标，将自动续行（最多 ${created.maxGoalRounds} 轮）：${created.objective}`,
      };
    }
    case 'edit': {
      if (existing === null) return reject(null, armed, '当前没有可编辑的长期目标。');
      const objective = validObjective(command.objective);
      if (!objective.ok) return reject(existing, armed, objective.message);
      const goal = nextRevision(existing, context.now, { objective: objective.value });
      return {
        ok: true,
        goal,
        changed: true,
        arm: goal.phase === 'active' && armed,
        notice: `已更新长期目标：${goal.objective}`,
      };
    }
    case 'pause': {
      if (existing === null) return reject(null, armed, '当前没有长期目标。');
      if (existing.phase === 'paused') {
        return { ok: true, goal: existing, changed: false, arm: false, notice: '长期目标已处于暂停状态。' };
      }
      if (existing.phase === 'complete') return reject(existing, armed, '目标已完成，无法暂停。');
      const goal = nextRevision(existing, context.now, { phase: 'paused' });
      return { ok: true, goal, changed: true, arm: false, notice: '已暂停长期目标并停用自动续行。' };
    }
    case 'resume': {
      if (existing === null) return reject(null, armed, '当前没有可继续的长期目标。');
      if (existing.phase === 'complete') return reject(existing, armed, '目标已完成；可用 /goal clear 后创建新目标。');
      if (existing.roundsStarted >= existing.maxGoalRounds) {
        return reject(
          existing,
          armed,
          `已达到最大自动续行轮数（${existing.maxGoalRounds}）；请 /goal clear 后创建新目标，或用 update_goal 提高上限。`,
        );
      }
      if (existing.phase === 'active') {
        return {
          ok: true,
          goal: existing,
          changed: false,
          arm: true,
          notice: `已重新启用自动续行（已开始 ${existing.roundsStarted}/${existing.maxGoalRounds} 轮）。`,
        };
      }
      const { blockedReason: _blocked, ...rest } = existing;
      const goal: GoalState = { ...rest, phase: 'active', revision: existing.revision + 1, updatedAt: context.now };
      return {
        ok: true,
        goal,
        changed: true,
        arm: true,
        notice: `已继续长期目标（已开始 ${goal.roundsStarted}/${goal.maxGoalRounds} 轮）。`,
      };
    }
  }
}

export function goalCanAutoContinue(goal: GoalState | null | undefined): boolean {
  return goal !== null && goal !== undefined && goal.phase === 'active' && goal.roundsStarted < goal.maxGoalRounds;
}

/** 一轮自动续行发给模型的 user 消息（会按普通 user 消息落库，但界面以紧凑续行条显示）。 */
export function goalRoundPrompt(goal: GoalState, roundNo: number): string {
  return [
    `<goal_round round="${roundNo}" max="${goal.maxGoalRounds}" goal_id="${goal.id}" revision="${goal.revision}">`,
    `长期目标：${goal.objective}`,
    `这是自动续行的第 ${roundNo}/${goal.maxGoalRounds} 轮。请以当前工作区、已有工具结果和持久状态为准继续推进：`,
    '1. 先核对目标是否已经真正完成；只有拿到可验证的证据才调用 update_goal(action: "complete")，并在回复中写明证据。',
    '2. 只有同一个具体阻塞条件连续至少 3 轮仍无法解除时，才调用 update_goal(action: "blocked", blocked_reason: "具体阻塞条件与已尝试办法")；困难、不确定或有剩余工作不算受阻。',
    '3. 否则直接完成下一项最必要的实质工作，不要只复述计划或询问是否继续；多步工作用 todo_write 维护清单。',
    '4. 结束时用简短中文汇报本轮已完成、证据和剩余事项。',
    '</goal_round>',
  ].join('\n');
}
