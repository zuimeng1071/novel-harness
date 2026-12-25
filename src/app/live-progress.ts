import { isTerminalToolState } from './message-layout.js';

/**
 * 从一条助手消息的 UI 部件中收集已结束工具调用的 id（成功、失败或被拒绝），
 * 按首次出现顺序去重；进行中的工具和未知部件被忽略。
 */
export function finishedToolCallIds(parts: readonly unknown[] | undefined): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const candidate of parts ?? []) {
    if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
    const raw = candidate as { type?: unknown; toolCallId?: unknown; state?: unknown };
    if (typeof raw.type !== 'string') continue;
    if (raw.type !== 'dynamic-tool' && !raw.type.startsWith('tool-')) continue;
    if (typeof raw.toolCallId !== 'string' || typeof raw.state !== 'string') continue;
    if (!isTerminalToolState(raw.state)) continue;
    if (seen.has(raw.toolCallId)) continue;
    seen.add(raw.toolCallId);
    ids.push(raw.toolCallId);
  }
  return ids;
}
