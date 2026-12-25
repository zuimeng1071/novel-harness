import type { StoredMessage } from '../core/types.js';

/**
 * 会话最后一条落库消息是用户消息、且当前没有活动运行：上一次运行在助手终态落盘之前
 * 被进程终止（或被刷新打断）。正常完成 / 报错 / 停止都会留下一条助手消息，不会命中。
 */
export function isInterruptedRunTail(
  messages: readonly StoredMessage[],
  running: boolean,
): boolean {
  if (running) return false;
  const last = messages.at(-1);
  return last !== undefined && last.role === 'user';
}
