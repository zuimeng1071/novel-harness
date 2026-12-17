import type { AttachmentRef, StoredAttachment } from './types.js';

export const MAX_ATTACHMENT_FILES = 5;
export const MAX_ATTACHMENT_BYTES = 4_000_000;
export const MAX_ATTACHMENT_CHARS = 1_000_000;
export const MAX_ATTACHMENT_NAME_CHARS = 120;
export const ATTACHMENT_READ_DEFAULT_CHARS = 24_000;
export const ATTACHMENT_READ_MAX_CHARS = 50_000;

/** 输入区待发送附件（正文文本；二进制/扫描件不在本轮范围）。 */
export interface AttachmentInput {
  name: string;
  mime: string;
  bytes: number;
  text: string;
}

export type AttachmentValidation = { ok: true; value: AttachmentInput } | { ok: false; message: string };

export function sanitizeAttachmentName(raw: string): string {
  const base = raw.replace(/\\/g, '/').split('/').pop() ?? '';
  return base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_ATTACHMENT_NAME_CHARS);
}

/** 校验上传文本；拒绝空文件、二进制（NUL）、超大文件与过长名字。 */
export function validateAttachmentInput(input: AttachmentInput): AttachmentValidation {
  const name = sanitizeAttachmentName(input.name);
  if (name === '') return { ok: false, message: '文件名不能为空' };
  if (!Number.isFinite(input.bytes) || input.bytes < 0) return { ok: false, message: `文件「${name}」大小无效` };
  if (input.bytes > MAX_ATTACHMENT_BYTES) {
    return { ok: false, message: `文件「${name}」超过 ${Math.round(MAX_ATTACHMENT_BYTES / 1_000_000)} MB 上限` };
  }
  if (input.text.length === 0) return { ok: false, message: `文件「${name}」是空的` };
  if (input.text.includes('\u0000')) {
    return { ok: false, message: `文件「${name}」看起来是二进制文件；目前只支持文本类文件` };
  }
  const chars = Array.from(input.text).length;
  if (chars > MAX_ATTACHMENT_CHARS) {
    return { ok: false, message: `文件「${name}」超过 ${MAX_ATTACHMENT_CHARS.toLocaleString()} 字上限` };
  }
  const mime = input.mime.trim().slice(0, 120) || 'text/plain';
  return { ok: true, value: { name, mime, bytes: Math.trunc(input.bytes), text: input.text } };
}

export function attachmentRefOf(attachment: StoredAttachment): AttachmentRef {
  return {
    id: attachment.id,
    name: attachment.name,
    mime: attachment.mime,
    bytes: attachment.bytes,
    chars: attachment.chars,
    createdAt: attachment.createdAt,
  };
}

export function formatAttachmentLines(refs: readonly AttachmentRef[], max = 30): string[] {
  const visible = refs.slice(0, max);
  const lines = visible.map(
    (ref) => `- ${ref.name}（id: ${ref.id}，${ref.chars.toLocaleString()} 字，${ref.createdAt}）`,
  );
  if (refs.length > visible.length) lines.push(`- ……还有 ${refs.length - visible.length} 个附件`);
  return lines;
}

export interface AttachmentSlice {
  totalChars: number;
  start: number;
  end: number;
  content: string;
}

/** 按字符（Unicode 码点）读取附件片段；offset 从 1 开始。 */
export function sliceAttachment(text: string, offset = 1, limit = ATTACHMENT_READ_DEFAULT_CHARS): AttachmentSlice | null {
  const chars = Array.from(text);
  const total = chars.length;
  const startIndex = Math.max(0, Math.trunc(offset) - 1);
  if (startIndex >= total) return null;
  const clippedLimit = Math.max(1, Math.min(ATTACHMENT_READ_MAX_CHARS, Math.trunc(limit)));
  const endIndex = Math.min(total, startIndex + clippedLimit);
  return { totalChars: total, start: startIndex + 1, end: endIndex, content: chars.slice(startIndex, endIndex).join('') };
}
