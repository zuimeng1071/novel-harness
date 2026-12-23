import type { GoalState } from '../core/types.js';

/** 生成清除长期目标前的确认文案；过长目标描述按 80 字截断。 */
export function goalClearConfirmMessage(goal: Pick<GoalState, 'objective'>): string {
  const chars = Array.from(goal.objective.replace(/\s+/g, ' ').trim());
  const shown = chars.length <= 80 ? chars.join('') : `${chars.slice(0, 79).join('')}…`;
  return `确定清除长期目标「${shown}」吗？清除后会停止自动续行，且不会保留该目标。`;
}

/** 清除长期目标前向作者确认；没有浏览器 confirm 时默认允许（仅限非浏览器环境）。 */
export function confirmGoalClear(
  goal: Pick<GoalState, 'objective'>,
  confirmImpl?: (message: string) => boolean,
): boolean {
  const ask =
    confirmImpl ??
    (typeof window !== 'undefined' && typeof window.confirm === 'function'
      ? (message: string) => window.confirm(message)
      : () => true);
  return ask(goalClearConfirmMessage(goal));
}
