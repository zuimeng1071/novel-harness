import type { StoredMessage } from './types.js';

/** 失败或中断前已成功生效的章节写入（用于重试时提示模型不要重复写同章）。 */
export interface RetryCompletedChapter {
  label: string;
  path: string | null;
}

function userMessageText(message: StoredMessage): string {
  if (message.role !== 'user') return '';
  const texts: string[] = [];
  for (const part of message.parts ?? []) {
    const raw = part as { type?: unknown; text?: unknown };
    if (raw.type === 'text' && typeof raw.text === 'string') texts.push(raw.text);
  }
  return texts.join('\n').trim();
}

/** 找到最近一条有正文的用户消息索引；失败/中断的 assistant 留在其后也应被跳过。 */
export function findRetryUserIndex(messages: readonly StoredMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (userMessageText(messages[index]!) !== '') return index;
  }
  return -1;
}

function successfulOutput(output: unknown): string | null {
  if (typeof output !== 'string') return null;
  const trimmed = output.trim();
  if (trimmed === '' || trimmed.startsWith('无法') || trimmed.startsWith('未执行')) return null;
  return trimmed;
}

function chapterMutationOfPart(
  part: unknown,
): { name: string; input: Record<string, unknown>; output: string } | null {
  if (part === null || typeof part !== 'object') return null;
  const raw = part as {
    type?: unknown;
    toolName?: unknown;
    state?: unknown;
    input?: unknown;
    output?: unknown;
  };
  if (raw.type !== 'dynamic-tool' && !(typeof raw.type === 'string' && raw.type.startsWith('tool-'))) return null;
  const name = raw.type === 'dynamic-tool' ? raw.toolName : raw.type.slice('tool-'.length);
  if (
    name !== 'write_chapter' &&
    name !== 'write_document' &&
    name !== 'apply_deai_rewrite' &&
    name !== 'rollback_chapter'
  ) {
    return null;
  }
  if (raw.state !== 'output-available') return null;
  const output = successfulOutput(raw.output);
  if (output === null) return null;
  const input =
    raw.input !== null && typeof raw.input === 'object'
      ? (raw.input as Record<string, unknown>)
      : {};
  return { name, input, output };
}

function chapterPathIn(text: string): string | null {
  const match = /chapters\/[0-9]+-[^\s（(，,。；;]+\.md/.exec(text);
  return match === null ? null : match[0];
}

function completedWritesInAssistant(message: StoredMessage): RetryCompletedChapter[] {
  if (message.role !== 'assistant') return [];
  const completed: RetryCompletedChapter[] = [];
  for (const part of message.parts ?? []) {
    const hit = chapterMutationOfPart(part);
    if (hit === null) continue;
    if (hit.name === 'write_chapter') {
      const responsePath = chapterPathIn(hit.output);
      const chapterNo =
        typeof hit.input.chapterNo === 'number' && Number.isFinite(hit.input.chapterNo)
          ? Math.trunc(hit.input.chapterNo)
          : null;
      const title = typeof hit.input.title === 'string' ? hit.input.title.trim() : '';
      const label =
        chapterNo === null
          ? responsePath ?? '新章节'
          : `第 ${chapterNo} 章${title === '' ? '' : `《${title}》`}${responsePath === null ? '' : `（${responsePath}）`}`;
      completed.push({ label, path: responsePath });
      continue;
    }
    if (hit.name === 'write_document') {
      const path = typeof hit.input.path === 'string' ? hit.input.path.trim() : '';
      if (/^chapters\/[0-9]+-[^/]+\.md$/.test(path)) {
        completed.push({ label: path, path });
      }
      continue;
    }
    const responsePath = chapterPathIn(hit.output);
    const chapterNo =
      typeof hit.input.chapterNo === 'number' && Number.isFinite(hit.input.chapterNo)
        ? Math.trunc(hit.input.chapterNo)
        : null;
    const label =
      responsePath ?? (chapterNo === null ? null : `第 ${chapterNo} 章`);
    if (label !== null) completed.push({ label, path: responsePath });
  }
  return completed;
}

/** 扫描最近一轮用户消息之后的所有原始 assistant（含失败/中断）中已成功的章节写入，去重保序。 */
export function collectCompletedChapterWrites(messages: readonly StoredMessage[]): RetryCompletedChapter[] {
  const seen = new Set<string>();
  const completed: RetryCompletedChapter[] = [];
  for (const message of messages) {
    for (const write of completedWritesInAssistant(message)) {
      const key = write.path ?? write.label;
      if (seen.has(key)) continue;
      seen.add(key);
      completed.push(write);
    }
  }
  return completed;
}

/** 重试提示追加在模型本轮用户文本后（不写入消息表、不改变界面原文），防止模型重复写已保存章节。 */
export function buildRetryContinuationNote(chapters: readonly RetryCompletedChapter[]): string {
  if (chapters.length === 0) return '';
  const labels = chapters.slice(0, 8).map((chapter) => chapter.label).join('、');
  const more = chapters.length > 8 ? `等 ${chapters.length} 处` : '';
  return [
    '',
    '',
    `【重试上下文】上一轮在失败或中断前已成功保存：${labels}${more}。`,
    '这些章节已经写入并保留，不要再次调用 write_chapter 写入或重写同一章；除非作者明确要求重写，否则请基于已保存结果继续完成剩余步骤。',
  ].join('\n');
}
