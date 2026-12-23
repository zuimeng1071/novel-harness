import type { MemoryBlock, StoredDocument } from './types.js';
import { findChapterContract, renderChapterContractForPrompt } from './chapter-contract.js';
import { renderMemoryBlockDigest } from './memory-blocks.js';

/** 去空白后的字数（按 Unicode 码点，不按 UTF-16 码元；含中文标点）。 */
export function countChars(text: string): number {
  return Array.from(text.replace(/\s/g, '')).length;
}

function clip(text: string, maxChars: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  return `${chars.slice(0, maxChars).join('')}\n……（内容较长，已截断）`;
}

/** 校验/规范化工作区文档路径：安全相对路径、必须 .md。 */
export function normalizeDocumentPath(raw: string): string {
  if (typeof raw !== 'string') {
    throw new Error('文档路径必须是文本');
  }
  let text = raw.trim().replace(/\\/g, '/');
  if (text === '') throw new Error('文档路径不能为空');
  if (/[\u0000-\u001f\u007f]/.test(text)) throw new Error('文档路径不能包含控制字符');
  if (text.startsWith('/') || /^[a-zA-Z]:/.test(text)) {
    throw new Error('文档路径必须是工作区内的相对路径');
  }
  const parts: string[] = [];
  for (const part of text.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') throw new Error('文档路径不能包含 ..');
    if (part.length > 80) throw new Error('文档路径的单个目录名过长');
    parts.push(part);
  }
  if (parts.length === 0) throw new Error('文档路径不能为空');
  text = parts.join('/');
  if (!text.toLowerCase().endsWith('.md')) text = `${text}.md`;
  if (text.length > 160) throw new Error('文档路径过长');
  return text;
}

export function titleFromPath(path: string): string {
  const file = path.split('/').pop() ?? path;
  return file.replace(/\.md$/i, '');
}

/** 把标题压成安全文件名片段；中文原样保留。 */
export function safeTitleSegment(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  const chars = Array.from(cleaned).slice(0, 30);
  return chars.length === 0 ? 'untitled' : chars.join('');
}

export function chapterNumberFromPath(path: string): number | null {
  const match = /^chapters\/(\d+)-/.exec(path);
  if (match === null) return null;
  const value = Number(match[1]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function listChapterDocs(documents: readonly StoredDocument[]): Array<{ no: number; doc: StoredDocument }> {
  return documents
    .map((doc) => ({ no: chapterNumberFromPath(doc.path), doc }))
    .filter((item): item is { no: number; doc: StoredDocument } => item.no !== null)
    .sort((a, b) => a.no - b.no);
}

export function nextChapterNo(documents: readonly StoredDocument[]): number {
  return listChapterDocs(documents).reduce((max, item) => Math.max(max, item.no), 0) + 1;
}

export function chapterPath(chapterNo: number, title: string): string {
  const no = Math.trunc(chapterNo);
  return `chapters/${String(no).padStart(3, '0')}-${safeTitleSegment(title)}.md`;
}

/** 章纲文档约定路径：outlines/NNN-标题.md（与 chapters/NNN-标题.md 平行）。 */
export function chapterOutlinePath(chapterNo: number, title: string): string {
  const no = Math.trunc(chapterNo);
  return `outlines/${String(no).padStart(3, '0')}-${safeTitleSegment(title)}.md`;
}

const CHAPTER_HEADING_MAX_CHARS = 60;
const CHINESE_NUMBER_CHARS = '0-9０-９零〇一二三四五六七八九十百千万两';

function stripHeadingDecorations(line: string): string {
  let text = line.trim();
  text = text.replace(/^#{1,6}\s*/, '');
  const bold = /^\*\*(.+)\*\*$/.exec(text);
  if (bold !== null) text = bold[1]!.trim();
  const underline = /^__(.+)__$/.exec(text);
  if (underline !== null) text = underline[1]!.trim();
  return text;
}

function normalizeTitleForMatch(text: string): string {
  return text.replace(/\s+/g, '').replace(/[《》〈〉「」『』"“”'‘’]/g, '');
}

/**
 * 去掉 write_chapter 正文开头重复的章节标题（Markdown 标题、「第 N 章」或书名式标题），
 * 只处理首个非空行且限制长度，避免误删正文。正文其余部分逐字保留。
 */
export function normalizeChapterBody(raw: string, title: string): string {
  const text = raw.replace(/\r\n?/g, '\n').trim();
  if (text === '') return '';
  const lines = text.split('\n');
  const firstLine = lines[0]!.trim();
  if (firstLine === '' || Array.from(firstLine).length > CHAPTER_HEADING_MAX_CHARS) return text;
  const heading = stripHeadingDecorations(firstLine);
  const compactHeading = heading.replace(/\s+/g, '');
  const compactTitle = title.replace(/\s+/g, '');
  const isChapterHeading = new RegExp(`^第[${CHINESE_NUMBER_CHARS}]+章(?:[\\s:：、.．·—\\-]|$).*$`).test(
    compactHeading,
  );
  const withoutChapterPrefix = compactHeading
    .replace(new RegExp(`^第[${CHINESE_NUMBER_CHARS}]+章`), '')
    .replace(/^[:：、.．·—\\-]+/, '');
  const matchesTitle =
    compactTitle !== '' && normalizeTitleForMatch(withoutChapterPrefix) === normalizeTitleForMatch(compactTitle);
  if (!isChapterHeading && !matchesTitle) return text;
  return lines.slice(1).join('\n').trim();
}

function getDoc(documents: readonly StoredDocument[], path: string): StoredDocument | undefined {
  return documents.find((doc) => doc.path.toLowerCase() === path.toLowerCase());
}

/**
 * 给写章准备的短上下文：大纲/框架、设定、文风、连续性、摘要与上一章结尾。
 * 纯函数，只读文档，不评价不阻断；模型仍可再用 read_document 看细节。
 */
export function buildStoryContext(
  documents: readonly StoredDocument[],
  chapterNoInput?: number,
  memoryBlocks: readonly MemoryBlock[] = [],
): string {
  if (documents.length === 0) {
    return '工作区还没有文档。可以先和作者确认想法，直接开始写或一起搭框架。';
  }
  const chapters = listChapterDocs(documents);
  const nextNo = chapterNoInput ?? nextChapterNo(documents);
  const sections: string[] = [`【准备写】第 ${nextNo} 章`];

  const outlinePaths = ['framework.md', 'outline.md'];
  for (const path of outlinePaths) {
    const doc = getDoc(documents, path);
    if (doc !== undefined) {
      sections.push(`【${path === 'framework.md' ? '故事框架' : '全书大纲'}】\n${clip(doc.content, 5500)}`);
    }
  }
  const extraOutlines = documents.filter((doc) => /^(outline|framework)(\/|-)/.test(doc.path) && !outlinePaths.includes(doc.path));
  for (const doc of extraOutlines.slice(0, 2)) {
    sections.push(`【${doc.path}】\n${clip(doc.content, 2500)}`);
  }
  const contractHit = findChapterContract(documents, nextNo);
  if (contractHit !== null) {
    sections.push(
      `【本章契约（第 ${nextNo} 章，来自 ${contractHit.doc.path}）】\n${renderChapterContractForPrompt(contractHit.contract)}`,
    );
  }

  const biblePaths: Array<[string, string]> = [
    ['bible/characters.md', '人物设定'],
    ['bible/world.md', '世界观'],
    ['bible/style.md', '文风参考（只参考语感，不要照抄原句）'],
  ];
  for (const [path, label] of biblePaths) {
    const doc = getDoc(documents, path);
    if (doc !== undefined) {
      sections.push(`【${label}】\n${clip(doc.content, 3000)}`);
    }
  }
  const styleDocs = documents.filter((doc) => doc.path.startsWith('style/')).slice(0, 2);
  for (const doc of styleDocs) {
    sections.push(`【文风参考：${doc.path}】\n${clip(doc.content, 2000)}`);
  }

  const continuity = getDoc(documents, 'memory/continuity.md');
  if (continuity !== undefined) {
    sections.push(`【连续性记忆】\n${clip(continuity.content, 3000)}`);
  }
  if (memoryBlocks.length > 0) {
    const memoryDigest = renderMemoryBlockDigest(memoryBlocks, {
      maxChars: 1_800,
      asOfChapter: nextNo - 1,
    });
    if (memoryDigest !== '') sections.push(memoryDigest);
  }
  const summaries = documents
    .filter((doc) => /^memory\/summary-\d+\.md$/i.test(doc.path))
    .sort((a, b) => a.path.localeCompare(b.path))
    .slice(-2);
  if (summaries.length > 0) {
    sections.push(
      `【最近章节摘要】\n${summaries.map((doc) => `${doc.title}：\n${clip(doc.content, 1200)}`).join('\n')}`,
    );
  }

  if (chapters.length > 0) {
    sections.push(`【已有章节】\n${chapters.map((item) => `- 第 ${item.no} 章：${item.doc.title}（${item.doc.path}）`).join('\n')}`);
    const previous = [...chapters].reverse().find((item) => item.no < nextNo) ?? chapters[chapters.length - 1];
    if (previous !== undefined) {
      const chars = Array.from(previous.doc.content);
      const tail = chars.slice(-1500).join('');
      sections.push(`【上一章结尾（第 ${previous.no} 章）】\n${tail}`);
    }
  }

  const notes = documents.filter((doc) => doc.path.startsWith('notes/')).slice(0, 2);
  for (const doc of notes) {
    sections.push(`【笔记：${doc.path}】\n${clip(doc.content, 2000)}`);
  }

  return sections.join('\n\n');
}
