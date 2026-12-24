import type { GoalState } from '../core/types.js';
import type { ConfirmDialogOptions } from './dialog-service.js';

/** 生成清除长期目标前的确认文案；过长目标描述按 80 字截断。 */
export function goalClearConfirmMessage(goal: Pick<GoalState, 'objective'>): string {
  const chars = Array.from(goal.objective.replace(/\s+/g, ' ').trim());
  const shown = chars.length <= 80 ? chars.join('') : `${chars.slice(0, 79).join('')}…`;
  return `确定清除长期目标「${shown}」吗？清除后会停止自动续行，且不会保留该目标。`;
}

/** 清除长期目标前的统一危险确认请求。 */
export function goalClearConfirmRequest(goal: Pick<GoalState, 'objective'>): ConfirmDialogOptions {
  return {
    title: '清除长期目标？',
    message: goalClearConfirmMessage(goal),
    confirmLabel: '清除目标',
    cancelLabel: '保留目标',
    tone: 'danger',
  };
}
