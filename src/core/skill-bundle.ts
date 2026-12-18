import {
  createReservedSkillNames,
  createSkillResource,
  isSkillTextResourcePath,
  normalizeSkillResourcePath,
  parseSkillFrontmatterContent,
  SKILL_BUNDLE_MAX_FILES,
  SKILL_IMPORT_MAX,
  SKILL_RESOURCE_MAX_BYTES,
  SKILL_RESOURCE_MAX_FILES,
  SKILL_RESOURCE_TOTAL_BYTES,
  SKILL_ZIP_MAX_BYTES,
  type SkillImportResult,
} from './skills.js';
import type { SkillDraft } from './skills.js';

/** 文件夹或 ZIP 解析后的文本/字节条目；path 保留 Skill 目录层级。 */
export interface SkillBundleFile {
  path: string;
  bytes: Uint8Array;
  mime?: string;
}

/** 平台注入的 raw-deflate 解压器；第二个参数是解压后字节上限（流式读取时即强制中止）。 */
export type SkillZipInflate = (compressed: Uint8Array, maxBytes: number) => Promise<Uint8Array>;

function cleanBundlePath(raw: string): string | null {
  let path = raw.trim().replace(/\\/g, '/');
  while (path.startsWith('./')) path = path.slice(2);
  if (path.startsWith('/') || /^[A-Za-z]:\//.test(path)) return null;
  const parts = path.split('/').filter((part) => part !== '' && part !== '.');
  if (parts.length === 0) return null;
  if (parts.some((part) => part === '..' || /[\u0000-\u001f\u007f]/.test(part))) return null;
  return parts.join('/');
}

function basename(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? path : path.slice(index + 1);
}

function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? '' : path.slice(0, index);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function createWarningCollector(): { warnings: string[]; push: (message: string) => void } {
  const warnings: string[] = [];
  return {
    warnings,
    push(message: string) {
      if (warnings.length < 50) warnings.push(message);
      else if (warnings.length === 50) warnings.push('……警告过多，其余已省略');
    },
  };
}

interface ParsedSkillSlot {
  root: string;
  draft: SkillDraft;
  totalResourceBytes: number;
}

/**
 * 解析标准 Skill 文件夹/ZIP 解开后的文件集合：
 * 每个 basename 为 SKILL.md（大小写不敏感）的文件定义一个 Skill 根目录；
 * 根目录下其余文本文件按最近根目录归属为只读资源，二进制/超限/非法路径跳过并记入 warnings。
 * 不读取文件系统；所有条目都来自浏览器文件选择或 ZIP 解压结果。
 */
export function parseSkillBundle(
  files: readonly SkillBundleFile[],
  options: { reservedNames?: readonly string[] } = {},
): SkillImportResult {
  const collector = createWarningCollector();
  let workFiles = files;
  if (files.length > SKILL_BUNDLE_MAX_FILES) {
    const skillFiles = files.filter((file) => basename(file.path.replace(/\\/g, '/')).toLowerCase() === 'skill.md');
    const otherFiles = files.filter((file) => !skillFiles.includes(file));
    workFiles = [...skillFiles, ...otherFiles].slice(0, SKILL_BUNDLE_MAX_FILES);
    collector.push(
      `文件数量超过 ${SKILL_BUNDLE_MAX_FILES} 个上限，仅保留优先的 SKILL.md 与前 ${SKILL_BUNDLE_MAX_FILES} 个候选文件，其余已跳过`,
    );
  }
  const valid: SkillBundleFile[] = [];
  for (const file of workFiles) {
    const cleaned = cleanBundlePath(file.path);
    if (cleaned === null) {
      collector.push(`已忽略非法路径：${file.path}`);
      continue;
    }
    const lowerParts = cleaned.toLowerCase().split('/');
    if (lowerParts.includes('__macosx') || lowerParts[lowerParts.length - 1] === '.ds_store') continue;
    valid.push({ ...file, path: cleaned });
  }
  const skillEntries = valid.filter((file) => basename(file.path).toLowerCase() === 'skill.md');
  if (skillEntries.length === 0) {
    return {
      ok: false,
      message: '未找到 SKILL.md：标准 Skill 目录需要在根目录或子目录里有一个带 YAML frontmatter 的 SKILL.md',
    };
  }
  if (skillEntries.length > SKILL_IMPORT_MAX) {
    return { ok: false, message: `单次最多导入 ${SKILL_IMPORT_MAX} 个 Skill，请拆分文件夹或压缩包` };
  }
  // 仅系统命令必须避开；是否与已有 Skill/内置预设重名由导入确认弹窗决定（跳过/覆盖/副本）。
  const reserved = createReservedSkillNames(options.reservedNames ?? [], false);
  const slots: ParsedSkillSlot[] = [];
  let skipped = 0;
  for (const entry of skillEntries) {
    const root = dirname(entry.path);
    const fallbackName = root === '' ? '' : basename(root);
    const parsed = parseSkillFrontmatterContent(decodeUtf8(entry.bytes), reserved, {
      filename: basename(entry.path),
      fallbackName,
    });
    if (!parsed.ok) {
      skipped += 1;
      collector.push(`${entry.path}：${parsed.message}`);
      continue;
    }
    for (const warning of parsed.warnings) collector.push(`${entry.path}：${warning}`);
    slots.push({ root, draft: parsed.skills[0]!, totalResourceBytes: 0 });
  }
  if (slots.length === 0) {
    const detail = collector.warnings[0] === undefined ? '' : `：${collector.warnings[0]}`;
    return { ok: false, message: `没有可导入的 Skill${detail}` };
  }
  // 同一根目录下出现重复 SKILL.md 时只保留先出现的槽位。
  const occupiedRoots = new Set<string>();
  const uniqueSlots: ParsedSkillSlot[] = [];
  for (const slot of slots) {
    if (occupiedRoots.has(slot.root)) {
      collector.push(`重复的 SKILL.md 目录已忽略：${slot.root === '' ? '根目录' : slot.root}`);
      skipped += 1;
      continue;
    }
    occupiedRoots.add(slot.root);
    uniqueSlots.push(slot);
  }
  const usableSlots = uniqueSlots;
  const findOwner = (path: string): ParsedSkillSlot | undefined => {
    let best: ParsedSkillSlot | undefined;
    for (const slot of usableSlots) {
      if (slot.root !== '' && !path.startsWith(`${slot.root}/`)) continue;
      if (best === undefined || slot.root.length > best.root.length) best = slot;
    }
    return best;
  };
  for (const entry of valid) {
    if (basename(entry.path).toLowerCase() === 'skill.md') continue;
    const owner = findOwner(entry.path);
    if (owner === undefined) {
      collector.push(`未归属到任何 Skill 的文件已忽略：${entry.path}`);
      continue;
    }
    const relative = owner.root === '' ? entry.path : entry.path.slice(owner.root.length + 1);
    const resourcePath = normalizeSkillResourcePath(relative);
    if (resourcePath === null) {
      collector.push(`已跳过非法资源路径：${entry.path}`);
      continue;
    }
    if (!isSkillTextResourcePath(resourcePath, entry.mime ?? '')) {
      collector.push(`已跳过非文本资源：${resourcePath}`);
      continue;
    }
    if (entry.bytes.byteLength > SKILL_RESOURCE_MAX_BYTES) {
      collector.push(`已跳过超过单文件 ${Math.round(SKILL_RESOURCE_MAX_BYTES / 1024)} KB 上限的资源：${resourcePath}`);
      continue;
    }
    if (owner.draft.resources.length >= SKILL_RESOURCE_MAX_FILES) {
      collector.push(`Skill ${owner.draft.name} 的资源数量超过 ${SKILL_RESOURCE_MAX_FILES} 个上限，已跳过：${resourcePath}`);
      continue;
    }
    if (owner.totalResourceBytes + entry.bytes.byteLength > SKILL_RESOURCE_TOTAL_BYTES) {
      collector.push(`Skill ${owner.draft.name} 的资源总量超过 1 MB 上限，已跳过：${resourcePath}`);
      continue;
    }
    const text = decodeUtf8(entry.bytes);
    if (text.includes('\uFFFD')) {
      collector.push(`已跳过无法按 UTF-8 读取的资源：${resourcePath}`);
      continue;
    }
    const resource = createSkillResource(resourcePath, text);
    if (owner.totalResourceBytes + resource.bytes > SKILL_RESOURCE_TOTAL_BYTES) {
      collector.push(`Skill ${owner.draft.name} 的资源总量超过 1 MB 上限，已跳过：${resourcePath}`);
      continue;
    }
    owner.draft.resources.push(resource);
    owner.totalResourceBytes += resource.bytes;
  }
  for (const slot of usableSlots) {
    slot.draft.resources.sort((left, right) => left.path.localeCompare(right.path));
  }
  return {
    ok: true,
    skills: usableSlots.map((slot) => slot.draft),
    skipped,
    warnings: collector.warnings,
    legacyInput: false,
  };
}

// ── 最小 ZIP 读取器（stored + deflate，支持常见 UTF-8/GBK 文件名） ───────────────

export interface ZipCentralEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function decodeZipName(bytes: Uint8Array, utf8Flag: boolean): string {
  const utf8 = decodeUtf8(bytes);
  if (utf8Flag || !utf8.includes('\uFFFD')) return utf8;
  try {
    return new TextDecoder('gbk').decode(bytes);
  } catch {
    return utf8;
  }
}

function findEndOfCentralDirectory(view: DataView): number {
  const min = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let offset = view.byteLength - 22; offset >= min; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) return offset;
  }
  return -1;
}

function parseCentralEntries(bytes: Uint8Array, view: DataView): ZipCentralEntry[] | string {
  const eocd = findEndOfCentralDirectory(view);
  if (eocd < 0) return '不是有效的 ZIP 文件（未找到中央目录结束标记）';
  const totalEntries = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    return '暂不支持 ZIP64 压缩包，请重新打包为普通 ZIP';
  }
  if (centralOffset + centralSize > bytes.byteLength) return 'ZIP 中央目录损坏或越界';
  const entries: ZipCentralEntry[] = [];
  let offset = centralOffset;
  for (let index = 0; index < totalEntries; index += 1) {
    if (offset + 46 > bytes.byteLength || view.getUint32(offset, true) !== 0x02014b50) {
      return 'ZIP 中央目录条目损坏';
    }
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      return '暂不支持 ZIP64 压缩包，请重新打包为普通 ZIP';
    }
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > bytes.byteLength) return 'ZIP 文件名越界';
    const name = decodeZipName(bytes.subarray(nameStart, nameEnd), (flags & 0x0800) !== 0);
    entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
    offset = nameEnd + extraLength + commentLength;
  }
  return entries;
}

function extractZipEntryData(bytes: Uint8Array, view: DataView, entry: ZipCentralEntry): Uint8Array | string {
  const local = entry.localHeaderOffset;
  if (local + 30 > bytes.byteLength || view.getUint32(local, true) !== 0x04034b50) {
    return `ZIP 本地文件头损坏：${entry.name}`;
  }
  const nameLength = view.getUint16(local + 26, true);
  const extraLength = view.getUint16(local + 28, true);
  const start = local + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > bytes.byteLength) return `ZIP 压缩数据越界：${entry.name}`;
  const compressed = bytes.subarray(start, end);
  if (entry.method === 0) {
    if (entry.uncompressedSize > SKILL_ZIP_MAX_BYTES) return `ZIP 条目超过解压上限：${entry.name}`;
    return compressed;
  }
  if (entry.method !== 8) return `不支持的 ZIP 压缩算法（method ${entry.method}）：${entry.name}`;
  return compressed;
}

async function inflateZipEntry(
  compressed: Uint8Array,
  entryName: string,
  inflateRaw: SkillZipInflate,
): Promise<{ ok: true; data: Uint8Array } | { ok: false; message: string }> {
  try {
    const data = await inflateRaw(compressed, SKILL_ZIP_MAX_BYTES);
    if (data.byteLength > SKILL_ZIP_MAX_BYTES) {
      return { ok: false, message: `ZIP 条目解压后超过 ${SKILL_ZIP_MAX_BYTES / 1024 / 1024} MB 上限：${entryName}` };
    }
    return { ok: true, data };
  } catch (caught) {
    const reason = caught instanceof Error ? caught.message : String(caught);
    return { ok: false, message: `解压 ZIP 条目失败：${entryName}（${reason}）` };
  }
}

/** 解压 ZIP 中可能成为 Skill.md 或文本资源的条目；二进制/超限条目提前跳过并不占解压预算。 */
export async function extractSkillZipFiles(
  bytes: Uint8Array,
  inflateRaw: SkillZipInflate,
): Promise<{ ok: true; files: SkillBundleFile[]; warnings: string[] } | { ok: false; message: string }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parsed = parseCentralEntries(bytes, view);
  if (typeof parsed === 'string') return { ok: false, message: parsed };
  const collector = createWarningCollector();
  const files: SkillBundleFile[] = [];
  let totalBytes = 0;
  for (const entry of parsed) {
    if (entry.name.endsWith('/')) continue;
    const cleaned = cleanBundlePath(entry.name);
    if (cleaned === null) {
      collector.push(`已忽略非法 ZIP 路径：${entry.name}`);
      continue;
    }
    const lowerParts = cleaned.toLowerCase().split('/');
    if (lowerParts.includes('__macosx') || lowerParts[lowerParts.length - 1] === '.ds_store') continue;
    const fileName = basename(cleaned);
    if (fileName.toLowerCase() !== 'skill.md' && !isSkillTextResourcePath(cleaned)) {
      collector.push(`已跳过非文本资源：${cleaned}`);
      continue;
    }
    if (entry.uncompressedSize > SKILL_ZIP_MAX_BYTES) {
      collector.push(`已跳过超过 ${SKILL_ZIP_MAX_BYTES / 1024 / 1024} MB 的 ZIP 条目：${cleaned}`);
      continue;
    }
    if (files.length >= SKILL_BUNDLE_MAX_FILES) {
      collector.push(`ZIP 条目数量超过 ${SKILL_BUNDLE_MAX_FILES} 个上限，其余文本文件已跳过`);
      break;
    }
    if (totalBytes + entry.uncompressedSize > SKILL_ZIP_MAX_BYTES) {
      collector.push('ZIP 文本内容解压总量超过上限，其余文件已跳过');
      break;
    }
    const extracted = extractZipEntryData(bytes, view, entry);
    if (typeof extracted === 'string') {
      collector.push(extracted);
      continue;
    }
    let data = extracted;
    if (entry.method === 8) {
      const inflated = await inflateZipEntry(extracted, cleaned, inflateRaw);
      if (!inflated.ok) {
        collector.push(`已跳过无法解压的条目：${cleaned}（${inflated.message}）`);
        continue;
      }
      data = inflated.data;
    }
    if (data.byteLength > SKILL_ZIP_MAX_BYTES) {
      collector.push(`已跳过超过解压上限的条目：${cleaned}`);
      continue;
    }
    totalBytes += data.byteLength;
    files.push({ path: cleaned, bytes: data, mime: `text/${fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase()}` });
  }
  return { ok: true, files, warnings: collector.warnings };
}

/** 一站式解析 ZIP 压缩包中的标准 Skills；文件夹请直接用 parseSkillBundle。 */
export async function parseSkillZipArchive(
  bytes: Uint8Array,
  options: { reservedNames?: readonly string[]; inflateRaw: SkillZipInflate },
): Promise<SkillImportResult> {
  const extracted = await extractSkillZipFiles(bytes, options.inflateRaw);
  if (!extracted.ok) return extracted;
  const parsed = parseSkillBundle(extracted.files, {
    ...(options.reservedNames === undefined ? {} : { reservedNames: options.reservedNames }),
  });
  if (!parsed.ok) {
    const warningsText = extracted.warnings.length > 0 ? `；${extracted.warnings.slice(0, 3).join('；')}` : '';
    return { ok: false, message: `${parsed.message}${warningsText}` };
  }
  return {
    ...parsed,
    warnings: [...extracted.warnings, ...parsed.warnings],
  };
}
