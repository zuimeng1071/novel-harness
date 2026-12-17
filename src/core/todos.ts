import type { TodoItem, TodoStatus } from './types.js';

export const TODOS_MAX_ITEMS = 30;
export const TODO_CONTENT_MAX_CHARS = 120;
export const TODO_STATUSES: readonly TodoStatus[] = ['pending', 'in_progress', 'completed'];

export const TODO_STATUS_LABELS: Readonly<Record<TodoStatus, string>> = {
  pending: '待办',
  in_progress: '进行中',
  completed: '已完成',
};

export type TodoValidation =
  | { ok: true; todos: TodoItem[] }
  | { ok: false; message: string };

/** 校验整表替换输入：非空、去重、最多一个 in_progress。 */
export function validateTodos(input: readonly TodoItem[]): TodoValidation {
  if (input.length > TODOS_MAX_ITEMS) {
    return { ok: false, message: `任务清单最多 ${TODOS_MAX_ITEMS} 项` };
  }
  const seen = new Set<string>();
  const todos: TodoItem[] = [];
  let inProgress = 0;
  for (const item of input) {
    const content = item.content.replace(/\s+/g, ' ').trim();
    if (content === '') return { ok: false, message: '任务描述不能为空' };
    if (Array.from(content).length > TODO_CONTENT_MAX_CHARS) {
      return { ok: false, message: `任务描述最多 ${TODO_CONTENT_MAX_CHARS} 字` };
    }
    if (seen.has(content)) return { ok: false, message: `任务描述重复：${content}` };
    seen.add(content);
    if (!TODO_STATUSES.includes(item.status)) return { ok: false, message: '任务状态无效' };
    if (item.status === 'in_progress') inProgress += 1;
    todos.push({ content, status: item.status });
  }
  if (inProgress > 1) return { ok: false, message: '同时只能有一项进行中的任务' };
  return { ok: true, todos };
}

export function todoCounts(todos: readonly TodoItem[]): { pending: number; inProgress: number; completed: number } {
  let pending = 0;
  let inProgress = 0;
  let completed = 0;
  for (const todo of todos) {
    if (todo.status === 'completed') completed += 1;
    else if (todo.status === 'in_progress') inProgress += 1;
    else pending += 1;
  }
  return { pending, inProgress, completed };
}

export function renderTodoList(todos: readonly TodoItem[]): string {
  if (todos.length === 0) return '';
  const lines = todos.map((todo) => {
    const mark = todo.status === 'completed' ? '[x]' : todo.status === 'in_progress' ? '[~]' : '[ ]';
    return `- ${mark} ${todo.content}`;
  });
  return ['<todo_list>', ...lines, '</todo_list>'].join('\n');
}
