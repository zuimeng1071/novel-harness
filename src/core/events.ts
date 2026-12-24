import { newId } from './ids.js';
import type { HarnessRepository } from './repository.js';
import type { WorkEvent, WorkEventType } from './types.js';

export const WORK_EVENT_LABELS: Readonly<Record<WorkEventType, string>> = {
  chapter_saved: '保存正文',
  chapter_snapshot: '正文快照',
  chapter_rollback: '回滚正文',
  chapter_outline_saved: '保存章纲',
  entity_saved: '保存设定卡',
  entity_state_recorded: '记录设定状态',
  entity_lock_changed: '锁定设定卡',
  entity_deleted: '删除设定卡',
  foreshadow_saved: '记录伏笔',
  foreshadow_resolved: '回收伏笔',
  foreshadow_deleted: '删除伏笔',
  memory_recorded: '记录长期记忆',
  memory_updated: '更新长期记忆',
  memory_deleted: '删除长期记忆',
  document_edited: '编辑文档',
  document_deleted: '删除文档',
  context_compacted: '压缩上下文',
  plan_submitted: '提交计划',
  plan_approved: '批准计划',
  review_annotation_created: '添加批注',
  review_annotation_accepted: '接受批注',
  review_annotation_ignored: '忽略批注',
  deai_rewrite_applied: '应用去AI味改写',
  deai_rewrite_rejected: '拒绝去AI味改写',
  goal_completed: '完成长期目标',
};

export const WORK_EVENT_SUMMARY_MAX_CHARS = 300;
export const WORK_EVENT_DATA_VALUE_MAX_CHARS = 240;

function clipChars(text: string, maxChars: number): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  return chars.length <= maxChars ? chars.join('') : `${chars.slice(0, maxChars - 1).join('')}…`;
}

function sanitizeEventData(
  data: Record<string, unknown> | undefined,
): Record<string, string | number | boolean | null> | undefined {
  if (data === undefined) return undefined;
  const result: Record<string, string | number | boolean | null> = {};
  for (const [rawKey, value] of Object.entries(data)) {
    const key = rawKey.trim().slice(0, 60);
    if (key === '') continue;
    if (typeof value === 'string') result[key] = clipChars(value, WORK_EVENT_DATA_VALUE_MAX_CHARS);
    else if (typeof value === 'number' && Number.isFinite(value)) result[key] = value;
    else if (typeof value === 'boolean' || value === null) result[key] = value;
  }
  return Object.keys(result).length === 0 ? undefined : result;
}

/**
 * 追加一条作品级关键事件（append-only，不修改旧事件）。
 * summary 与 data 字符串值会裁剪长度，保证日志紧凑；写失败向上抛出，不静默吞掉。
 */
export async function appendWorkEvent(
  repo: HarnessRepository,
  input: {
    workId: string;
    type: WorkEventType;
    summary: string;
    data?: Record<string, unknown>;
    at?: number;
  },
): Promise<WorkEvent> {
  const data = sanitizeEventData(input.data);
  const createdAt =
    input.at ??
    Math.max(
      Date.now(),
      (await repo.listWorkEvents(input.workId)).reduce((latest, item) => Math.max(latest, item.createdAt), 0) + 1,
    );
  const event: WorkEvent = {
    id: newId('event'),
    workId: input.workId,
    type: input.type,
    summary: clipChars(input.summary, WORK_EVENT_SUMMARY_MAX_CHARS),
    ...(data === undefined ? {} : { data }),
    createdAt,
  };
  await repo.appendWorkEvent(event);
  return event;
}

/** 把一条 append-only 事件格式化为作者可读的单行文本（时间、类型、摘要）。 */
export function formatWorkEventLine(event: WorkEvent): string {
  const time = new Date(event.createdAt).toLocaleString('zh-CN', { hour12: false });
  return `- ${time} [${WORK_EVENT_LABELS[event.type]}] ${event.summary}（${event.id}）`;
}
