import type { ChatMessage } from './types.js';

/** 取一条消息在上下文里的大致字符开销（含工具结果/输入）。 */
function messageSize(message: ChatMessage): number {
  return JSON.stringify(message.parts ?? []).length;
}

/**
 * 会话很长时只带最近一段历史给模型：从最新往前累计，不超过 maxChars；
 * 必须从 user 消息开始，避免裁剪后留下孤立的 assistant/tool 消息。
 * 长程记忆靠工作区文档（摘要/设定/大纲），不靠无限聊天历史。
 */
export function trimMessagesForModel<T extends ChatMessage>(
  messages: readonly T[],
  maxChars = 60_000,
): T[] {
  if (messages.length === 0) return [];
  let total = 0;
  let start = messages.length;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const size = messageSize(messages[index]!);
    if (start < messages.length && total + size > maxChars) {
      break;
    }
    total += size;
    start = index;
  }
  // 预算切在 assistant/tool 中间时，把与它配对的最近一条 user 补回来；
  // 宁可略超上限，也不要留下开头不是用户消息的残缺轮次。
  while (start > 0 && messages[start]!.role !== 'user') {
    start -= 1;
  }
  return messages.slice(start);
}
