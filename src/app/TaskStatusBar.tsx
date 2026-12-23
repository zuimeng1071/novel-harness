import { GOAL_PHASE_LABELS } from '../core/goal.js';
import type { GoalState, TodoItem } from '../core/types.js';
import { todoCounts } from '../core/todos.js';
import { IconCheck, IconClose, IconList, IconTarget } from './icons.js';

export type GoalAction = 'pause' | 'resume' | 'clear';

interface TaskStatusBarProps {
  goal?: GoalState | null;
  goalArmed: boolean;
  planMode: boolean;
  planReviewPending: boolean;
  todos?: readonly TodoItem[];
  running: boolean;
  onGoalAction: (action: GoalAction) => void;
  onExitPlan: () => void;
}

function blockedLabel(reason: string): string {
  if (reason === 'round-limit') return '达到轮数上限';
  return reason;
}

export function TaskStatusBar({
  goal = null,
  goalArmed,
  planMode,
  planReviewPending,
  todos = [],
  running,
  onGoalAction,
  onExitPlan,
}: TaskStatusBarProps) {
  if (goal === null && !planMode && todos.length === 0) return null;
  const canPause = goal !== null && goal.phase === 'active';
  const canResume =
    goal !== null &&
    goal.roundsStarted < goal.maxGoalRounds &&
    (goal.phase === 'paused' || goal.phase === 'blocked' || (goal.phase === 'active' && !goalArmed));
  const todoSummary = todoCounts(todos);

  return (
    <div className="task-status" role="region" aria-label="任务与目标状态">
      {planMode && (
        <div className="task-chip task-chip--plan">
          <IconList size={14} />
          <span className="task-chip__label">计划模式</span>
          <span className="task-chip__text">{planReviewPending ? '计划待审阅' : '先探索，提交计划后等待批准'}</span>
          <button type="button" className="task-chip__button" onClick={onExitPlan} disabled={running}>
            退出计划
          </button>
        </div>
      )}

      {goal !== null && (
        <div className={`task-chip task-chip--goal${goal.phase === 'active' && goalArmed ? ' task-chip--live' : ''}`}>
          <IconTarget size={14} />
          <span className="task-chip__label" role="status" aria-live="polite">
            目标 · {GOAL_PHASE_LABELS[goal.phase]}
            {goal.phase === 'active' && !goalArmed ? '（待继续）' : ''}
          </span>
          <span className="task-chip__text" title={goal.objective}>
            {goal.objective}
          </span>
          <span className="task-chip__meta">
            {goal.roundsStarted}/{goal.maxGoalRounds} 轮
            {goal.blockedReason !== undefined && goal.blockedReason !== ''
              ? ` · ${blockedLabel(goal.blockedReason)}`
              : ''}
          </span>
          {canPause && (
            <button type="button" className="task-chip__button" onClick={() => onGoalAction('pause')} disabled={running}>
              暂停
            </button>
          )}
          {canResume && (
            <button type="button" className="task-chip__button" onClick={() => onGoalAction('resume')} disabled={running}>
              继续
            </button>
          )}
          <button
            type="button"
            className="task-chip__icon"
            aria-label="清除长期目标"
            title="清除长期目标"
            onClick={() => onGoalAction('clear')}
            disabled={running}
          >
            <IconClose size={12} />
          </button>
        </div>
      )}

      {todos.length > 0 && (
        <details className="todo-list" open={todos.some((todo) => todo.status === 'in_progress')}>
          <summary>
            <IconList size={13} />
            <span>任务清单</span>
            <span className="todo-list__count">
              {todoSummary.completed}/{todos.length}
            </span>
          </summary>
          <ul className="todo-list__items">
            {todos.map((todo, index) => (
              <li key={`${index}-${todo.content}`} className={`todo-item todo-item--${todo.status}`}>
                <span className="todo-item__mark" aria-hidden="true">
                  {todo.status === 'completed' ? <IconCheck size={11} /> : todo.status === 'in_progress' ? <span className="todo-item__dot" /> : null}
                </span>
                <span className="todo-item__text">{todo.content}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
