import { normalizeDocumentPath } from '../core/workspace.js';
import type { PromptDialogOptions } from './dialog-service.js';

export const SESSION_TITLE_MAX_CHARS = 120;

/** 校验会话标题输入：去空白后非空且不超过上限；返回错误文案或 null。 */
export function validateSessionTitleInput(value: string): string | null {
  const title = value.trim();
  if (title === '') return '会话标题不能为空';
  if (Array.from(title).length > SESSION_TITLE_MAX_CHARS) {
    return `会话标题不能超过 ${SESSION_TITLE_MAX_CHARS} 个字`;
  }
  return null;
}

/** 重命名会话的输入弹窗请求：预填当前标题，校验失败时由弹窗留在原地显示原因。 */
export function renameSessionPromptRequest(currentTitle: string): PromptDialogOptions {
  return {
    title: '重命名会话',
    label: '会话标题',
    initialValue: currentTitle,
    confirmLabel: '保存',
    maxLength: SESSION_TITLE_MAX_CHARS,
    validate: validateSessionTitleInput,
  };
}

/** 校验新文档路径：复用工作区路径规范化规则，返回错误文案或 null。 */
export function validateNewDocumentPathInput(value: string): string | null {
  try {
    normalizeDocumentPath(value);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** 新建文档的输入弹窗请求：提示相对路径示例，校验通过后由调用方按同一规则规范化。 */
export function newDocumentPromptRequest(): PromptDialogOptions {
  return {
    title: '新建文档',
    message: '输入工作区内的相对路径，例如 bible/requirements.md（写作要求）、bible/style.md（文风样例）。',
    label: '文档路径',
    placeholder: 'bible/requirements.md',
    confirmLabel: '创建',
    validate: validateNewDocumentPathInput,
  };
}
