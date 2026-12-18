import {
  isSkillTextResourcePath,
  parseSkillImport,
  SKILL_BUNDLE_MAX_FILES,
  SKILL_RESOURCE_MAX_BYTES,
  SKILL_ZIP_MAX_BYTES,
  type SkillDraft,
  type SkillImportResult,
} from '../core/skills.js';
import { parseSkillBundle, parseSkillZipArchive, type SkillBundleFile } from '../core/skill-bundle.js';
import { inflateRawWithCap } from '../platform/zip.js';

export const SKILL_IMPORT_MAX_BYTES = 2_000_000;
export const SKILL_RESOURCE_MAX_LABEL = `${Math.round(SKILL_RESOURCE_MAX_BYTES / 1024)} KB`;
export const SKILL_ZIP_MAX_LABEL = `${Math.round(SKILL_ZIP_MAX_BYTES / 1024 / 1024)} MB`;

function baseNameOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? path : path.slice(slash + 1);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface SingleFileParseOutcome {
  drafts: SkillDraft[];
  warnings: string[];
  legacyInput: boolean;
}

/** 解析用户在单文件/旧格式入口选择的文件（调用方应只允许单选）。 */
export async function parseSingleSkillFiles(files: readonly File[]): Promise<SingleFileParseOutcome> {
  const drafts: SkillDraft[] = [];
  const warnings: string[] = [];
  let legacyInput = false;
  let hadStandard = false;
  for (const file of files) {
    if (file.size > SKILL_IMPORT_MAX_BYTES) {
      warnings.push(`「${file.name}」超过 2 MB 上限，已跳过`);
      continue;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      warnings.push(`无法读取文件「${file.name}」`);
      continue;
    }
    const parsed = parseSkillImport(text, { filename: file.name, reserveBuiltins: false });
    if (!parsed.ok) {
      warnings.push(`${file.name}：${parsed.message}`);
      continue;
    }
    for (const warning of parsed.warnings) warnings.push(`${file.name}：${warning}`);
    drafts.push(...parsed.skills);
    legacyInput = legacyInput || parsed.legacyInput;
    hadStandard = hadStandard || !parsed.legacyInput;
  }
  return { drafts, warnings, legacyInput: legacyInput && !hadStandard };
}

/** 读取并解析 ZIP 压缩包里的标准 Skills；错误转为 result.ok=false。 */
export async function parseZipSkillArchive(file: File): Promise<SkillImportResult> {
  if (file.size > SKILL_ZIP_MAX_BYTES) {
    return { ok: false, message: `ZIP 超过 ${SKILL_ZIP_MAX_LABEL} 上限` };
  }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return await parseSkillZipArchive(bytes, { inflateRaw: inflateRawWithCap });
  } catch (caught) {
    return { ok: false, message: messageOf(caught) };
  }
}

interface FolderCandidate {
  file: File;
  path: string;
  isSkillMd: boolean;
}

/** 解析文件夹选择结果：跳过垃圾/二进制/超限条目，保留 SKILL.md 优先的候选并转成标准 bundle。 */
export async function parseFolderSkillFiles(
  files: readonly File[],
): Promise<{ result: SkillImportResult; warnings: string[] }> {
  const warnings: string[] = [];
  const candidates: FolderCandidate[] = [];
  for (const file of files) {
    const relative = file as File & { webkitRelativePath?: string };
    const path = relative.webkitRelativePath !== undefined && relative.webkitRelativePath !== ''
      ? relative.webkitRelativePath
      : file.name;
    const lower = path.toLowerCase();
    if (lower.includes('/.ds_store') || lower.includes('__macosx/') || lower.endsWith('/.ds_store')) continue;
    const isSkillMd = baseNameOf(path).toLowerCase() === 'skill.md';
    if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.split(/[\\/]/).includes('..')) {
      warnings.push(`已忽略非法路径：${path}`);
      continue;
    }
    if (!isSkillMd && !isSkillTextResourcePath(path, file.type)) {
      warnings.push(`已跳过非文本资源：${path}`);
      continue;
    }
    if (isSkillMd && file.size > SKILL_IMPORT_MAX_BYTES) {
      warnings.push(`已跳过超过 2 MB 的 SKILL.md：${path}`);
      continue;
    }
    if (!isSkillMd && file.size > SKILL_RESOURCE_MAX_BYTES) {
      warnings.push(`已跳过超过单文件 ${SKILL_RESOURCE_MAX_LABEL} 上限的资源：${path}`);
      continue;
    }
    candidates.push({ file, path, isSkillMd });
  }
  let selectedCandidates = candidates;
  if (candidates.length > SKILL_BUNDLE_MAX_FILES) {
    const skillCandidates = candidates.filter((candidate) => candidate.isSkillMd);
    const resourceCandidates = candidates.filter((candidate) => !candidate.isSkillMd);
    selectedCandidates = [...skillCandidates, ...resourceCandidates].slice(0, SKILL_BUNDLE_MAX_FILES);
    warnings.push(
      `文件数量超过 ${SKILL_BUNDLE_MAX_FILES} 个上限，仅保留优先的 SKILL.md 与前 ${SKILL_BUNDLE_MAX_FILES} 个候选文本文件，其余已跳过`,
    );
  }
  const entries: SkillBundleFile[] = [];
  let totalRead = 0;
  for (const { file, path } of selectedCandidates) {
    if (totalRead + file.size > SKILL_ZIP_MAX_BYTES) {
      warnings.push(`文本内容总量超过 ${SKILL_ZIP_MAX_LABEL} 上限，其余文件已跳过`);
      break;
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      warnings.push(`无法读取文件：${path}`);
      continue;
    }
    totalRead += bytes.byteLength;
    entries.push({ path, bytes, ...(file.type === '' ? {} : { mime: file.type }) });
  }
  return { result: parseSkillBundle(entries), warnings };
}
