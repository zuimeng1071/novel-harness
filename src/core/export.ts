import type { StoredDocument } from './types.js';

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

function docxParagraph(text: string, options: { bold?: boolean; sizeHalfPoints?: number } = {}): string {
  if (text === '') return '<w:p/>';
  const props = `${options.bold === true ? '<w:b/>' : ''}${
    options.sizeHalfPoints === undefined
      ? ''
      : `<w:sz w:val="${options.sizeHalfPoints}"/><w:szCs w:val="${options.sizeHalfPoints}"/>`
  }`;
  return `<w:p><w:r>${props === '' ? '' : `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function buildDocumentXml(title: string, documents: readonly StoredDocument[]): string {
  const paragraphs: string[] = [docxParagraph(title.trim() || '未命名作品', { bold: true, sizeHalfPoints: 40 })];
  for (const doc of documents) {
    paragraphs.push(docxParagraph(`${doc.title}（${doc.path}）`, { bold: true, sizeHalfPoints: 28 }));
    const lines = doc.content.replace(/\r\n/g, '\n').split('\n');
    for (const line of lines) {
      if (line.trim() === '') {
        paragraphs.push('<w:p/>');
        continue;
      }
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading !== null) {
        const depth = heading[1]!.length;
        const size = depth === 1 ? 32 : depth === 2 ? 28 : 24;
        paragraphs.push(docxParagraph(heading[2]!.trim(), { bold: true, sizeHalfPoints: size }));
      } else if (/^\s*[-*+]\s+/.test(line)) {
        paragraphs.push(docxParagraph(`• ${line.replace(/^\s*[-*+]\s+/, '')}`));
      } else {
        paragraphs.push(docxParagraph(line));
      }
    }
  }
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>',
    paragraphs.join(''),
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>',
    '</w:body></w:document>',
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

/** 最小可用 DOCX（OOXML）生成：标题 + 每份文档/标题/段落，支持中文。 */
export function buildDocxExport(
  title: string,
  documents: readonly StoredDocument[],
  timestamp: number = Date.now(),
): Uint8Array {
  const encoder = new TextEncoder();
  const stamp = isoTime(timestamp);
  const safeTitle = escapeXml(title.trim() || '未命名作品');
  const contentTypes = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
    '</Types>',
  ].join('');
  const rootRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>',
    '</Relationships>',
  ].join('');
  const documentRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>',
  ].join('');
  const coreProps = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    `<dc:title>${safeTitle}</dc:title><dc:creator>Novel Harness</dc:creator><cp:lastModifiedBy>Novel Harness</cp:lastModifiedBy>`,
    `<dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified>`,
    '</cp:coreProperties>',
  ].join('');
  const appProps = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Novel Harness</Application></Properties>',
  ].join('');
  return buildStoredZip(
    [
      { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
      { name: '_rels/.rels', data: encoder.encode(rootRels) },
      { name: 'docProps/core.xml', data: encoder.encode(coreProps) },
      { name: 'docProps/app.xml', data: encoder.encode(appProps) },
      { name: 'word/document.xml', data: encoder.encode(buildDocumentXml(title, documents)) },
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
