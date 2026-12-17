import type { ChatMessage } from '../core/types.js';

/** 只取消息里的可见文本部件：排除推理、工具调用/结果和状态提示。 */
export function messageTextOf(message: ChatMessage): string {
  return (message.parts ?? [])
    .map((part) => {
      const raw = part as { type?: string; text?: string };
      return raw.type === 'text' && typeof raw.text === 'string' ? raw.text : '';
    })
    .filter((text) => text !== '')
    .join('\n\n')
    .trim();
}

/** 可复制文本：压缩提示、空内容、纯错误提示都返回空串（界面不显示复制按钮）。 */
export function copyableTextOf(message: ChatMessage): string {
  if (message.metadata?.compactionNotice === true) return '';
  if (message.role === 'user' && typeof message.metadata?.displayText === 'string' && message.metadata.displayText.trim() !== '') {
    return message.metadata.displayText.trim();
  }
  return messageTextOf(message);
}
