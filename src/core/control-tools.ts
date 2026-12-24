import { tool } from 'ai';
import { z } from 'zod';
import { createAttachmentTools } from './attachment-tools.js';
import { applyGoalCommand, DEFAULT_MAX_GOAL_ROUNDS, MAX_GOAL_OBJECTIVE_CHARS, MAX_GOAL_ROUNDS_LIMIT } from './goal.js';
import { newId } from './ids.js';
import { PLAN_EXIT_TOOL_DESCRIPTION, validatePlanMarkdown } from './plan.js';
import type { HarnessRepository } from './repository.js';
import { createSubagentTool } from './subagent.js';
import { ToolRefusalError } from './tool-errors.js';
import { appendWorkEvent } from './events.js';
import { checkGoalCompletionEvidence } from './gates.js';
import { TODO_CONTENT_MAX_CHARS, TODOS_MAX_ITEMS, todoCounts, validateTodos } from './todos.js';
import type { GoalState, ModelSettings, TodoItem } from './types.js';
import type { WorkspaceBinding } from './tools.js';
import type { WebSearchSettingsSource } from './web-search-settings.js';

export interface ControlToolOptions {
  repo: HarnessRepository;
  sessionId: string;
  binding: WorkspaceBinding;
  settings: ModelSettings;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  retryAttempts?: number;
  /** 本轮是否由 goal 自动续行触发：只允许 complete/blocked，不允许创建/改/暂停/恢复目标。 */
  goalRound?: boolean;
  /** 联网搜索配置：传给只读子智能体，仅 Key 非空时注册联网工具。 */
  webSearch?: WebSearchSettingsSource;
  /** 当前会话最近一条用户原文，用于联网搜索的 ori_question。 */
  recentUserText?: string;
}

function goalSnapshot(goal: GoalState | null | undefined) {
  if (goal === null || goal === undefined) return null;
  return {
    id: goal.id,
    revision: goal.revision,
    objective: goal.objective,
    phase: goal.phase,
    roundsStarted: goal.roundsStarted,
    maxGoalRounds: goal.maxGoalRounds,
    ...(goal.blockedReason === undefined ? {} : { blockedReason: goal.blockedReason }),
  };
}

function rejection(message: string): string {
  return `无法执行：${message}`;
}

/**
 * agent 控制面工具：长期目标、计划模式提交、任务清单、只读附件与子智能体。
 * 所有状态都落到会话记录（SQLite/IndexedDB 抽象仓库）中，和写作工具一样可测试。
 */
export function createControlTools(options: ControlToolOptions) {
  const { repo, sessionId } = options;

  async function currentSession() {
    const session = await repo.getSession(sessionId);
    if (session === null) throw new ToolRefusalError('当前会话不存在');
    return session;
  }

  async function saveGoal(goal: GoalState | null): Promise<void> {
    await repo.updateSession(sessionId, { goal });
  }

  return {
    get_goal: tool({
      description: '读取当前会话的长期目标（id、revision、目标、phase、已开始/最大轮数、受阻原因）。没有目标时返回 { "goal": null }。',
      inputSchema: z.object({}),
      execute: async () => {
        const session = await currentSession();
        return JSON.stringify({ goal: goalSnapshot(session.goal) }, null, 2);
      },
    }),

    create_goal: tool({
      description: `仅在作者明确要求建立长期目标（例如“把这本书写到完结/连续写完这十章”或授权长期推进）时创建。objective 为可验收的完成目标；可选 maxGoalRounds 默认 ${DEFAULT_MAX_GOAL_ROUNDS}，最多 ${MAX_GOAL_ROUNDS_LIMIT}。已有未完成目标时会拒绝；完成或清除后才能新建。自动续行轮次中不能创建目标。`,
      inputSchema: z.object({
        objective: z.string().min(1).max(MAX_GOAL_OBJECTIVE_CHARS).describe('长期目标的完成条件'),
        maxGoalRounds: z.number().int().min(1).max(MAX_GOAL_ROUNDS_LIMIT).optional().describe('最多自动续行轮数'),
      }),
      execute: async ({ objective, maxGoalRounds }) => {
        if (options.goalRound === true) {
          return rejection('自动续行轮次中不能创建长期目标；只有作者直接要求时才能创建');
        }
        const session = await currentSession();
        const result = applyGoalCommand(session.goal, { kind: 'create', objective }, {
          now: Date.now(),
          armed: false,
          newGoalId: () => newId('goal'),
          ...(maxGoalRounds === undefined ? {} : { maxGoalRounds }),
        });
        if (!result.ok) return rejection(result.error ?? '无法创建长期目标');
        await saveGoal(result.goal);
        return JSON.stringify({ goal: goalSnapshot(result.goal) }, null, 2);
      },
    }),

    update_goal: tool({
      description: `更新当前长期目标，必须先用 get_goal 读取并带上精确的 goalId 与 revision（revision 过期会被拒绝）。action：edit（改 objective/maxGoalRounds，只能作者直接轮次）、pause/resume（作者直接轮次）、complete（有可验证证据证明目标已完成；代码会硬校验：会话绑定作品且有章节时，最新章账本必须已更新且没有待处理的高严重度审稿批注，否则拒绝且不改目标状态）、blocked（同一具体阻塞连续至少 3 轮才可；需 blockedReason）。自动续行轮次只允许 complete 或 blocked。`,
      inputSchema: z.object({
        goalId: z.string().min(1),
        revision: z.number().int().min(1),
        action: z.enum(['edit', 'pause', 'resume', 'complete', 'blocked']),
        objective: z.string().max(MAX_GOAL_OBJECTIVE_CHARS).optional(),
        maxGoalRounds: z.number().int().min(1).max(MAX_GOAL_ROUNDS_LIMIT).optional(),
        blockedReason: z.string().max(500).optional(),
      }),
      execute: async ({ goalId, revision, action, objective, maxGoalRounds, blockedReason }) => {
        const session = await currentSession();
        const current = session.goal;
        if (current === null || current === undefined) {
          return rejection('当前没有长期目标；请先 get_goal 或 /goal 创建');
        }
        if (current.id !== goalId || current.revision !== revision) {
          return rejection(
            `目标状态已变化（当前 id=${current.id} revision=${current.revision}）；请先 get_goal 再重试`,
          );
        }
        if (options.goalRound === true && action !== 'complete' && action !== 'blocked') {
          return rejection('自动续行轮次中只能 complete 或 blocked；创建/编辑/暂停/恢复目标由作者命令负责');
        }
        const now = Date.now();
        let next: GoalState;
        let completedLatestChapter: number | null = null;
        if (action === 'edit') {
          const cleanObjective = (objective ?? '').replace(/\s+/g, ' ').trim();
          if (cleanObjective === '' && maxGoalRounds === undefined) {
            return rejection('edit 需要提供新的 objective 或 maxGoalRounds');
          }
          next = {
            ...current,
            ...(cleanObjective === '' ? {} : { objective: Array.from(cleanObjective).slice(0, MAX_GOAL_OBJECTIVE_CHARS).join('') }),
            ...(maxGoalRounds === undefined ? {} : { maxGoalRounds }),
            revision: current.revision + 1,
            updatedAt: now,
          };
        } else if (action === 'pause') {
          const { blockedReason: _old, ...rest } = current;
          next = { ...rest, phase: 'paused', revision: current.revision + 1, updatedAt: now };
        } else if (action === 'resume') {
          if (current.phase === 'complete') return rejection('目标已完成，无法恢复');
          if (current.roundsStarted >= current.maxGoalRounds) {
            return rejection('已达到最大自动续行轮数，无法恢复');
          }
          const { blockedReason: _old, ...rest } = current;
          next = { ...rest, phase: 'active', revision: current.revision + 1, updatedAt: now };
        } else if (action === 'complete') {
          const evidence = await checkGoalCompletionEvidence(repo, session);
          if (!evidence.ok) {
            return rejection(
              `目标尚不能标记完成（原目标保持 ${current.phase}，revision ${current.revision}）：${evidence.reasons.join('；')}。补齐证据后再调用 update_goal(complete)。`,
            );
          }
          completedLatestChapter = evidence.latestChapterNo;
          const { blockedReason: _old, ...rest } = current;
          next = { ...rest, phase: 'complete', revision: current.revision + 1, updatedAt: now };
        } else {
          const reason = (blockedReason ?? '').replace(/\s+/g, ' ').trim();
          if (reason === '') return rejection('action 为 blocked 时必须提供非空的 blockedReason');
          if (Array.from(reason).length > 500) return rejection('blockedReason 最多 500 字');
          if (options.goalRound === true && current.roundsStarted < 3) {
            return rejection('同一阻塞至少连续 3 轮之后才能标记 blocked；请继续尝试或如实汇报剩余工作');
          }
          next = { ...current, phase: 'blocked', blockedReason: reason, revision: current.revision + 1, updatedAt: now };
        }
        await saveGoal(next);
        if (action === 'complete' && session.workspaceId !== null) {
          await appendWorkEvent(repo, {
            workId: session.workspaceId,
            type: 'goal_completed',
            summary: `长期目标完成：${current.objective}`,
            data: {
              goalId: next.id,
              revision: next.revision,
              latestChapterNo: completedLatestChapter,
            },
          });
        }
        return JSON.stringify({ goal: goalSnapshot(next) }, null, 2);
      },
    }),

    exit_plan_mode: tool({
      description: PLAN_EXIT_TOOL_DESCRIPTION,
      inputSchema: z.object({
        plan: z.string().min(1).describe('完整计划 Markdown，第一行以 # 标题开头'),
      }),
      execute: async ({ plan }) => {
        const session = await currentSession();
        if (session.planMode !== true) return rejection('当前不在计划模式，不能提交计划');
        const error = validatePlanMarkdown(plan);
        if (error !== null) return rejection(error);
        await repo.updateSession(sessionId, {
          planReview: { plan: plan.trim(), submittedAt: Date.now() },
        });
        if (session.workspaceId !== null) {
          await appendWorkEvent(repo, {
            workId: session.workspaceId,
            type: 'plan_submitted',
            summary: `提交计划等待作者审阅（${plan.trim().length} 字）`,
            data: { sessionId, chars: plan.trim().length },
          });
        }
        return '计划已提交，等待作者审阅。本轮不要继续执行计划或修改作品；作者批准后的下一轮才会解除计划模式。';
      },
    }),

    todo_write: tool({
      description: `整表替换当前会话的任务清单（最多 ${TODOS_MAX_ITEMS} 项；每项 content 最多 ${TODO_CONTENT_MAX_CHARS} 字，status 为 pending / in_progress / completed，同时最多一个 in_progress）。多步长任务开始时先拆解，推进中及时更新；传空数组可清空。`,
      inputSchema: z.object({
        todos: z
          .array(
            z.object({
              content: z.string().describe('简短、可验证的任务描述'),
              status: z.enum(['pending', 'in_progress', 'completed']).describe('任务状态'),
            }),
          )
          .max(TODOS_MAX_ITEMS)
          .describe('完整的新任务清单（替换旧清单）'),
      }),
      execute: async ({ todos }) => {
        const checked = validateTodos(todos as TodoItem[]);
        if (!checked.ok) return rejection(checked.message);
        await repo.updateSession(sessionId, { todos: checked.todos });
        const counts = todoCounts(checked.todos);
        return `已更新任务清单：${counts.pending} 待办，${counts.inProgress} 进行中，${counts.completed} 已完成。`;
      },
    }),

    ...createSubagentTool({
      repo,
      sessionId,
      binding: options.binding,
      settings: options.settings,
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      ...(options.retryAttempts === undefined ? {} : { retryAttempts: options.retryAttempts }),
      ...(options.webSearch === undefined ? {} : { webSearch: options.webSearch }),
      ...(options.recentUserText === undefined ? {} : { recentUserText: options.recentUserText }),
    }),
    ...createAttachmentTools(repo, sessionId),
  };
}
