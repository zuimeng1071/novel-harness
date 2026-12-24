import type { Work } from '../core/types.js';
import type { ConfirmDialogOptions } from './dialog-service.js';

/** 删除作品前的统一危险确认：写清永久删除范围与聊天记录的保留方式。 */
export function workDeleteConfirmRequest(work: Pick<Work, 'title'>): ConfirmDialogOptions {
  return {
    title: `删除作品《${work.title}》？`,
    message:
      '将永久删除这部作品的文档（章节、大纲、设定等）、设定卡、伏笔、长期记忆、正文快照、作品事件和审稿批注。',
    details: ['引用它的会话会解除绑定，聊天记录保留。', '此操作不能撤销。'],
    confirmLabel: '删除作品',
    tone: 'danger',
  };
}
