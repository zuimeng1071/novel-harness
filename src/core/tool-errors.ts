/** 工具执行保护：把意外运行时异常转成模型可读的工具结果，避免整轮中断。 */

type ToolExecutor = (input: unknown, options: unknown) => unknown;

interface ExecutableTool {
  execute?: ToolExecutor;
}

const TOOL_ERROR_REASON_MAX_CHARS = 300;

/**
 * 工具层业务拒绝（未绑定、参数不合法、找不到目标、计划模式等）。
 * 与意外运行时异常区分：执行保护会把它的 message 原样作为工具结果返回模型。
 */
export class ToolRefusalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolRefusalError';
  }
}

const READ_FIRST_HINTS: Readonly<Record<string, string>> = {
  delete_entity: '先调用 list_entities 核对 entityId 与锁定状态',
  update_story_memory: '先调用 list_story_memory 核对 memoryId 与要改的字段',
  delete_story_memory: '先调用 list_story_memory 核对 memoryId',
  delete_foreshadow: '先调用 list_foreshadows 核对 foreshadowId',
  edit_document: '先调用 read_document 核对原文与路径',
  delete_document: '先调用 list_documents 核对文档路径',
  save_entity: '先调用 get_entity / list_entities 核对设定卡',
  save_foreshadow: '先调用 list_foreshadows 核对伏笔',
  create_work: '先调用 list_works 确认作品是否已创建，再决定是否重试',
};

function errorReason(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message || error.name || '未知错误'
      : typeof error === 'string'
        ? error
        : error === null || error === undefined
          ? '未知错误'
          : String(error);
  const chars = Array.from(raw.replace(/\s+/g, ' ').trim());
  return chars.length <= TOOL_ERROR_REASON_MAX_CHARS
    ? chars.join('')
    : `${chars.slice(0, TOOL_ERROR_REASON_MAX_CHARS - 1).join('')}…`;
}

/** 判断是否为用户/外部取消导致的 AbortError（这类错误继续上抛，不转为工具结果）。 */
export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error && (error.name === 'AbortError' || error.name === 'APIUserAbortError')) ||
    (typeof DOMException !== 'undefined' && error instanceof DOMException && error.name === 'AbortError')
  );
}

/** 把一次工具异常格式化为包含工具名、原因和下一步建议的中文工具结果文本。 */
export function formatToolExecutionError(toolName: string, error: unknown): string {
  const hint = READ_FIRST_HINTS[toolName] ?? '先检查参数和目标是否有效，需要时先用只读工具核对';
  return [
    `工具执行失败：${toolName} 运行异常：${errorReason(error)}。`,
    `下一步：${hint}；确认原因后再决定是否重新调用（系统不会自动重放写操作）；如果仍无法恢复，请如实告诉作者并说明下一步建议。`,
  ].join('\n');
}

/**
 * 给一组 AI SDK 工具统一包上执行保护：execute 抛出的非取消异常会被转成可读的工具结果，
 * 让模型在同一轮内继续并自行修正；只有外部取消（AbortError / 已取消信号）继续向上抛。
 * 返回新对象，不修改入参；未提供 execute 的工具原样保留。
 */
export function wrapToolExecutionErrors<T extends Record<string, unknown>>(tools: T): T {
  const guarded: Record<string, unknown> = {};
  for (const [name, raw] of Object.entries(tools)) {
    if (typeof raw !== 'object' || raw === null) {
      guarded[name] = raw;
      continue;
    }
    const candidate = raw as ExecutableTool;
    if (typeof candidate.execute !== 'function') {
      guarded[name] = raw;
      continue;
    }
    const original = candidate.execute;
    guarded[name] = {
      ...raw,
      execute: async (input: unknown, options: unknown) => {
        if (typeof options === 'object' && options !== null && 'abortSignal' in options) {
          const signal = (options as { abortSignal?: AbortSignal }).abortSignal;
          if (signal?.aborted === true) throw new DOMException('请求已取消', 'AbortError');
        }
        try {
          return await original(input, options);
        } catch (error) {
          if (isAbortError(error)) throw error;
          if (error instanceof ToolRefusalError) return error.message;
          return formatToolExecutionError(name, error);
        }
      },
    };
  }
  return guarded as T;
}
