import type { StoredDocument } from './types.js';
import { titleFromPath } from './workspace.js';

export type ExportFormat = 'txt' | 'md' | 'docx' | 'json';

export interface ExportFormatOption {
  id: ExportFormat;
  label: string;
  extension: string;
  mime: string;
}

export const EXPORT_FORMATS: readonly ExportFormatOption[] = [
  { id: 'txt', label: '导出 txt', extension: 'txt', mime: 'text/plain;charset=utf-8' },
  { id: 'md', label: '导出 md', extension: 'md', mime: 'text/markdown;charset=utf-8' },
  {
    id: 'docx',
    label: '导出 docx',
    extension: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  { id: 'json', label: '导出 json', extension: 'json', mime: 'application/json;charset=utf-8' },
];

export function exportFileStem(title: string): string {
  return title.replace(/[\\/:*?"<>|]/g, '_').trim() || 'novel-harness';
}

/**
 * 导出标题只取文章/作品标题：优先绑定作品标题，未绑定才回退首篇文档标题或「未命名作品」；
 * 绝不使用会话标题（聊天标题只是对话摘要，不是文章标题）。
 */
export function resolveExportTitle(workTitle: string, documents: readonly StoredDocument[]): string {
  const articleTitle = workTitle.trim();
  if (articleTitle !== '') return articleTitle;
  const firstDocumentTitle = documents[0]?.title.trim() ?? '';
  return firstDocumentTitle !== '' ? firstDocumentTitle : '未命名作品';
}

function isoTime(now: number | Date | undefined): string {
  const date = now === undefined ? new Date() : now instanceof Date ? now : new Date(now);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

/** 纯文本导出：书名 + 每份文档的路径/标题分隔标题 + 原文。 */
export function buildTxtExport(title: string, documents: readonly StoredDocument[]): string {
  const sections = documents.map(
    (doc) => `===== ${doc.title}（${doc.path}） =====\n\n${doc.content.trim()}`,
  );
  return [`《${title.trim() || '未命名作品'}》`, ...sections].join('\n\n').trimEnd() + '\n';
}

/** Markdown 导出：每份文档前加 HTML 注释路径，便于整本粘回或拆分。 */
export function buildMdExport(title: string, documents: readonly StoredDocument[]): string {
  const body = documents
    .map((doc) => `<!-- ${doc.path} -->\n\n${doc.content.trim()}\n`)
    .join('\n---\n\n');
  return `# ${title.trim() || '未命名作品'}\n\n${body}`;
}

/** JSON 导出：保留文档路径、标题、内容与时间戳。 */
export function buildJsonExport(
  title: string,
  documents: readonly StoredDocument[],
  exportedAt: string = new Date().toISOString(),
): string {
  return JSON.stringify({ title, exportedAt, documents }, null, 2);
}

function escapeXml(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 没有任何可导出的正文（chapters/ 或 stories/）时固定抛出这条提示，界面直接展示给作者。 */
export const DOCX_NO_CHAPTERS_MESSAGE =
  '还没有正文（chapters/ 或 stories/），DOCX 只导出这两类目录下的非空 .md 文档。';

export class ExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExportError';
  }
}

const DOCX_XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const DOCX_WORD_NAMESPACE = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const DOCX_HEADING_STYLE_ID = 'Heading1';
const DOCX_NORMAL_STYLE_ID = 'Normal';
const DOCX_CHAPTER_PREFIX = /^第\s*[0-9０-９零〇一二两三四五六七八九十百千万]+\s*章\s*[:：、.\-—]?\s*/;

/** 一个导出到 DOCX 的正文块；stories/ 短篇不参与章节编号，chapterNo 为 null。 */
export interface DocxSection {
  /** 导出顺序的连续章号，从 1 开始（与旧 Java 版一致）；stories/ 短篇为 null。 */
  chapterNo: number | null;
  heading: string;
  lines: readonly string[];
}

export interface DocxChapter extends DocxSection {
  /** chapters/ 章节按导出顺序连续重排的章号。 */
  chapterNo: number;
}

/** chapters/ 下以数字开头的（含 000 序章）按章号排；无编号的番外等排在后面按路径排。 */
function exportChapterNumber(path: string): number | null {
  const match = /^chapters\/(\d+)-/i.exec(path);
  if (match === null) return null;
  const value = Number(match[1]);
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function isExportableChapterPath(path: string): boolean {
  return /^chapters\/.+\.md$/i.test(path.replace(/\\/g, '/').replace(/^\.?\//, ''));
}

/**
 * 可导出 DOCX 的正文：chapters/ 下所有内容非空的 .md（不要求数字编号，000-序章和无编号番外也算），
 * 有编号的按章号升序，无编号的排在其后按路径排序。分类里的「正文」与这里的导出资格保持一致。
 */
export function exportChapterDocuments(documents: readonly StoredDocument[]): StoredDocument[] {
  return documents
    .filter((doc) => isExportableChapterPath(doc.path) && doc.content.trim() !== '')
    .map((doc) => ({
      doc,
      number: exportChapterNumber(doc.path.replace(/\\/g, '/').replace(/^\.?\//, '')),
    }))
    .sort((left, right) => {
      if (left.number !== null && right.number !== null) {
        return left.number - right.number || left.doc.path.localeCompare(right.doc.path, 'zh-Hans-CN');
      }
      if (left.number !== null) return -1;
      if (right.number !== null) return 1;
      return left.doc.path.localeCompare(right.doc.path, 'zh-Hans-CN');
    })
    .map((item) => item.doc);
}

function normalizeExportPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.?\//, '');
}

function isExportableStoryPath(path: string): boolean {
  return /^stories\/.+\.md$/i.test(normalizeExportPath(path));
}

/** stories/ 下内容非空的 .md，按路径中文排序；短篇不参与 chapters/ 的章号重排。 */
export function exportStoryDocuments(documents: readonly StoredDocument[]): StoredDocument[] {
  return documents
    .filter((doc) => isExportableStoryPath(doc.path) && doc.content.trim() !== '')
    .sort((left, right) =>
      normalizeExportPath(left.path).localeCompare(normalizeExportPath(right.path), 'zh-Hans-CN'),
    );
}

/** 故事标题优先用文档 title；title 为空或仍是文件名时回退到文件名去扩展名、去前导编号。 */
function storyDisplayTitle(doc: StoredDocument): string {
  const title = doc.title.replace(/[\r\n\t]+/g, ' ').trim();
  const fileStem = titleFromPath(normalizeExportPath(doc.path));
  if (title !== '' && title !== fileStem) return title;
  return fileStem.replace(/^\d+[-_ ]*/, '').trim() || fileStem || '未命名短篇';
}

function docxContentLines(content: string): string[] {
  return content
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/** 取可导出的 chapters/ 正文，按导出顺序重排为 1..N，并准备好每章标题与正文行。 */
export function docxChapters(documents: readonly StoredDocument[]): DocxChapter[] {
  return exportChapterDocuments(documents).map((doc, index) => {
    const chapterNo = index + 1;
    return {
      chapterNo,
      heading: formatDocxChapterHeading(chapterNo, chapterDisplayTitle(doc)),
      lines: docxContentLines(doc.content),
    };
  });
}

/** 取可导出的 stories/ 短篇：故事标题直接作 Heading1（不加“第N章”），正文行作为 Normal 段落。 */
export function docxStories(documents: readonly StoredDocument[]): DocxSection[] {
  return exportStoryDocuments(documents).map((doc) => ({
    chapterNo: null,
    heading: storyDisplayTitle(doc),
    lines: docxContentLines(doc.content),
  }));
}

/** DOCX 的全部正文块：chapters/ 在前（连续编号 1..N），stories/ 在后（按路径排序、不编号）。 */
export function docxSections(documents: readonly StoredDocument[]): DocxSection[] {
  return [...docxChapters(documents), ...docxStories(documents)];
}

export interface ExportableDocumentCounts {
  chapterCount: number;
  storyCount: number;
  totalCount: number;
}

/** 可导出 DOCX 的正文数量：chapters/ 章节与 stories/ 短篇都算，空内容不计。 */
export function exportableDocumentCounts(documents: readonly StoredDocument[]): ExportableDocumentCounts {
  const chapterCount = exportChapterDocuments(documents).length;
  const storyCount = exportStoryDocuments(documents).length;
  return { chapterCount, storyCount, totalCount: chapterCount + storyCount };
}

/** 可导出 DOCX 的正文块总数（chapters/ 章节数 + stories/ 短篇数），界面用它提示当前能导出多少正文。 */
export function exportableDocumentCount(documents: readonly StoredDocument[]): number {
  return exportableDocumentCounts(documents).totalCount;
}

/** 导出下拉里的 DOCX 提示：说明两类正文的标题规则，并按实际情况给出可导出计数。 */
export function formatDocxExportHint(documents: readonly StoredDocument[]): string {
  const { chapterCount, storyCount } = exportableDocumentCounts(documents);
  const rules = 'chapters/ 章节（连续编号「第N章」）与 stories/ 短篇（故事标题，不编号）';
  if (chapterCount > 0 && storyCount > 0) {
    return `DOCX 导出：${rules}；当前可导出 ${chapterCount} 章正文、${storyCount} 篇短篇。`;
  }
  if (chapterCount > 0) {
    return `DOCX 导出：${rules}；当前可导出 ${chapterCount} 章正文，stories/ 暂无短篇。`;
  }
  if (storyCount > 0) {
    return `DOCX 导出：${rules}；当前可导出 ${storyCount} 篇短篇，chapters/ 暂无章节。`;
  }
  return `DOCX 导出：${rules}；当前还没有可导出的正文。`;
}

/** 章节标题「第N章 标题」：去掉文档标题里重复的“第N章”前缀与 Markdown # 修饰，单行化。 */
export function formatDocxChapterHeading(chapterNo: number, title: string): string {
  const clean = title
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .replace(/^#{1,6}\s*/, '')
    .replace(DOCX_CHAPTER_PREFIX, '')
    .trim();
  return clean === '' ? `第${chapterNo}章` : `第${chapterNo}章 ${clean}`;
}

/** 写章时文档标题是「第 1 章 夜雨」；手动新建的章节标题可能还是文件名「001-夜雨」，都清理成纯标题。 */
function chapterDisplayTitle(doc: StoredDocument): string {
  const title = doc.title.replace(/[\r\n\t]+/g, ' ').trim();
  if (title !== '' && title !== titleFromPath(doc.path)) return title;
  return titleFromPath(doc.path).replace(/^\d+[-_ ]*/, '').trim();
}

/** 按旧 Java `DocxChapterWriter` 的段落写法：正文段落用 Normal，章标题用 Heading1。 */
function docxParagraph(styleId: string, text: string): string {
  return `<w:p><w:pPr><w:pStyle w:val="${styleId}"/></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function buildDocumentXml(sections: readonly DocxSection[]): string {
  const paragraphs: string[] = [];
  for (const section of sections) {
    paragraphs.push(docxParagraph(DOCX_HEADING_STYLE_ID, section.heading));
    for (const line of section.lines) paragraphs.push(docxParagraph(DOCX_NORMAL_STYLE_ID, line));
  }
  return [
    DOCX_XML_DECLARATION,
    `<w:document xmlns:w="${DOCX_WORD_NAMESPACE}"><w:body>`,
    paragraphs.join(''),
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>',
    '</w:body></w:document>',
  ].join('');
}

/**
 * 对齐旧 Java `DocxChapterWriter.ensureStyles`：Normal 为正文样式，
 * Heading1 与 Word 内置「heading 1」同 id、同内置名，按 id 或样式名拆章的导入器都能识别。
 */
function buildDocxStylesXml(): string {
  return [
    DOCX_XML_DECLARATION,
    `<w:styles xmlns:w="${DOCX_WORD_NAMESPACE}">`,
    `<w:style w:type="paragraph" w:default="1" w:styleId="${DOCX_NORMAL_STYLE_ID}">`,
    '<w:name w:val="Normal"/>',
    '</w:style>',
    `<w:style w:type="paragraph" w:styleId="${DOCX_HEADING_STYLE_ID}">`,
    '<w:name w:val="heading 1"/>',
    `<w:basedOn w:val="${DOCX_NORMAL_STYLE_ID}"/>`,
    `<w:next w:val="${DOCX_NORMAL_STYLE_ID}"/>`,
    '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr>',
    '<w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr>',
    '</w:style>',
    '</w:styles>',
  ].join('');
}

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

/** 标准 CRC-32（ZIP 所用多项式 0xEDB88320）。 */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntryInput {
  name: string;
  data: Uint8Array;
}

function dosDateTime(timestamp: number): { time: number; date: number } {
  const date = new Date(timestamp);
  const valid = Number.isNaN(date.getTime()) ? new Date(2026, 0, 1) : date;
  const year = Math.max(1980, valid.getFullYear());
  return {
    time: (valid.getHours() << 11) | (valid.getMinutes() << 5) | (valid.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((valid.getMonth() + 1) << 5) | valid.getDate(),
  };
}

/** 生成不压缩（store）的 ZIP；DOCX 只是特定 XML 文件的 ZIP 包，避免引入额外依赖。 */
export function buildStoredZip(entries: readonly ZipEntryInput[], timestamp: number = Date.now()): Uint8Array {
  const encoder = new TextEncoder();
  const { time, date } = dosDateTime(timestamp);
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const checksum = crc32(entry.data);
    const local = new Uint8Array(30 + name.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x0800, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, time, true);
    view.setUint16(12, date, true);
    view.setUint32(14, checksum, true);
    view.setUint32(18, entry.data.length, true);
    view.setUint32(22, entry.data.length, true);
    view.setUint16(26, name.length, true);
    view.setUint16(28, 0, true);
    local.set(name, 30);
    chunks.push(local, entry.data);

    const dir = new Uint8Array(46 + name.length);
    const dirView = new DataView(dir.buffer);
    dirView.setUint32(0, 0x02014b50, true);
    dirView.setUint16(4, 20, true);
    dirView.setUint16(6, 20, true);
    dirView.setUint16(8, 0x0800, true);
    dirView.setUint16(10, 0, true);
    dirView.setUint16(12, time, true);
    dirView.setUint16(14, date, true);
    dirView.setUint32(16, checksum, true);
    dirView.setUint32(20, entry.data.length, true);
    dirView.setUint32(24, entry.data.length, true);
    dirView.setUint16(28, name.length, true);
    dirView.setUint16(30, 0, true);
    dirView.setUint16(32, 0, true);
    dirView.setUint16(34, 0, true);
    dirView.setUint16(36, 0, true);
    dirView.setUint32(38, 0, true);
    dirView.setUint32(42, offset, true);
    dir.set(name, 46);
    central.push(dir);
    offset += local.length + entry.data.length;
  }
  const centralSize = central.reduce((total, chunk) => total + chunk.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  endView.setUint16(20, 0, true);
  const output = new Uint8Array(offset + centralSize + end.length);
  let cursor = 0;
  for (const chunk of [...chunks, ...central, end]) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  return output;
}

/**
 * 章节式 DOCX（OOXML）生成，格式对齐旧 Java 项目 `DocxChapterWriter`：
 * 书名只进文档属性；chapters/ 章节「第N章 标题」用 Heading1 并按导出顺序重排 1..N，
 * stories/ 短篇用故事标题作 Heading1 且排在 chapters/ 之后、不参与编号；正文按非空行用 Normal 段落。
 * 只导出这两类目录下的非空 .md；完全没有正文时抛出提示，不生成伪章节。
 */
export function buildDocxExport(
  title: string,
  documents: readonly StoredDocument[],
  timestamp: number = Date.now(),
): Uint8Array {
  const sections = docxSections(documents);
  if (sections.length === 0) throw new ExportError(DOCX_NO_CHAPTERS_MESSAGE);
  const encoder = new TextEncoder();
  const stamp = isoTime(timestamp);
  const safeTitle = escapeXml(title.trim() || '未命名作品');
  const contentTypes = [
    DOCX_XML_DECLARATION,
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
    '</Types>',
  ].join('');
  const rootRels = [
    DOCX_XML_DECLARATION,
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>',
    '</Relationships>',
  ].join('');
  const documentRels = [
    DOCX_XML_DECLARATION,
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '</Relationships>',
  ].join('');
  const coreProps = [
    DOCX_XML_DECLARATION,
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    `<dc:title>${safeTitle}</dc:title><dc:creator>Novel Harness</dc:creator><cp:lastModifiedBy>Novel Harness</cp:lastModifiedBy>`,
    `<dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified>`,
    '</cp:coreProperties>',
  ].join('');
  const appProps = [
    DOCX_XML_DECLARATION,
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Novel Harness</Application></Properties>',
  ].join('');
  return buildStoredZip(
    [
      { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
      { name: '_rels/.rels', data: encoder.encode(rootRels) },
      { name: 'docProps/core.xml', data: encoder.encode(coreProps) },
      { name: 'docProps/app.xml', data: encoder.encode(appProps) },
      { name: 'word/document.xml', data: encoder.encode(buildDocumentXml(sections)) },
      { name: 'word/styles.xml', data: encoder.encode(buildDocxStylesXml()) },
      { name: 'word/_rels/document.xml.rels', data: encoder.encode(documentRels) },
    ],
    timestamp,
  );
}

export interface ExportFile {
  fileName: string;
  mime: string;
  bytes: Uint8Array;
}

export function buildExportFile(
  format: ExportFormat,
  title: string,
  documents: readonly StoredDocument[],
  now: number | Date = Date.now(),
): ExportFile {
  const option = EXPORT_FORMATS.find((item) => item.id === format)!;
  const timestamp = now instanceof Date ? now.getTime() : now;
  const stampIso = isoTime(timestamp);
  const encoder = new TextEncoder();
  let bytes: Uint8Array;
  if (format === 'docx') bytes = buildDocxExport(title, documents, timestamp);
  else if (format === 'txt') bytes = encoder.encode(buildTxtExport(title, documents));
  else if (format === 'md') bytes = encoder.encode(buildMdExport(title, documents));
  else bytes = encoder.encode(buildJsonExport(title, documents, stampIso));
  return {
    fileName: `${exportFileStem(title)}.${option.extension}`,
    mime: option.mime,
    bytes,
  };
}
