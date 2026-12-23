import type { ChatMessage } from './types.js';

/** 旧轮次回放时保留的工具输出上限（字符）；超过就折叠为短提示，避免单条工具结果把对话历史挤掉。 */
export const HISTORY_TOOL_OUTPUT_MAX_CHARS = 1_200;

function serializedChars(value: unknown): number {
  if (typeof value === 'string') return Array.from(value).length;
  try {
    return Array.from(JSON.stringify(value ?? '')).length;
  } catch {
    return 0;
  }
}

/**
 * 旧轮次历史回放：user 原文保留；assistant 去掉思考、保留正文与工具调用/结果配对。
 * 输出超过 HISTORY_TOOL_OUTPUT_MAX_CHARS 的工具结果折叠为短提示（内容已落库，可通过工具/工作区文档重读）；
 * 小于上限的结果（如已保存章节路径、简短确认）原样保留，维持“下一轮能回放上一轮工具结果”的契约。
 */
export function dialogueHistoryMessage(message: ChatMessage): ChatMessage | null {
  if (message.role === 'user') return message;
  if (message.role !== 'assistant') return null;
  const parts: unknown[] = [];
  for (const part of message.parts ?? []) {
    const raw = part as {
      type?: unknown;
      text?: unknown;
      toolName?: unknown;
      state?: unknown;
      output?: unknown;
    };
    if (raw.type === 'text') {
      if (typeof raw.text === 'string' && raw.text.trim() !== '') parts.push(part);
      continue;
    }
    if (raw.type === 'reasoning') continue;
    const isTool =
      raw.type === 'dynamic-tool' || (typeof raw.type === 'string' && raw.type.startsWith('tool-'));
    if (!isTool) continue;
    if (raw.state === 'output-available' && raw.output !== undefined) {
      const chars = serializedChars(raw.output);
      if (chars > HISTORY_TOOL_OUTPUT_MAX_CHARS) {
        const name = typeof raw.toolName === 'string' ? raw.toolName : String(raw.type).slice(5);
        parts.push({
          ...(part as Record<string, unknown>),
          output: `【上一轮工具 ${name || 'tool'} 的输出已折叠（原 ${chars} 字）；需要时请重新调用工具或读取工作区文档】`,
        });
        continue;
      }
    }
    parts.push(part);
  }
  if (parts.length === 0) return null;
  return { ...message, parts: parts as ChatMessage['parts'] };
}

/** 把一段可见历史投影为发送给模型的旧轮次历史（保留顺序、过滤空 assistant、折叠超长工具输出）。 */
export function projectDialogueHistory(messages: readonly ChatMessage[]): ChatMessage[] {
  const projected: ChatMessage[] = [];
  for (const message of messages) {
    const plain = dialogueHistoryMessage(message);
    if (plain !== null) projected.push(plain);
  }
  return projected;
}
