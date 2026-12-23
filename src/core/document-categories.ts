/** 作品文档的分类：按约定路径自动归类，不新增存储字段。 */
export type DocumentCategoryId = 'chapter' | 'outline' | 'setting' | 'working' | 'other';

export interface DocumentCategory {
  id: DocumentCategoryId;
  label: string;
  description: string;
}

export const DOCUMENT_CATEGORIES: readonly DocumentCategory[] = [
  { id: 'chapter', label: '正文', description: '章节正文（chapters/）与短篇（stories/）' },
  { id: 'outline', label: '大纲', description: '全书大纲、故事框架、章纲与脑洞（outlines/、framework.md、outline.md、ideas.md）' },
  { id: 'setting', label: '设定', description: '人物、世界观、文风与写作要求（bible/、style/）' },
  { id: 'working', label: '中间文件', description: '连续性记忆与章节摘要（memory/）' },
  { id: 'other', label: '其他', description: '还没归入以上类别的文档' },
];

const CHAPTER_PREFIXES = ['chapters/', 'stories/'];
const OUTLINE_PREFIXES = ['outlines/'];
const OUTLINE_ROOT_FILES = new Set(['framework.md', 'outline.md', 'ideas.md']);
const SETTING_PREFIXES = ['bible/', 'style/'];
const WORKING_PREFIXES = ['memory/'];

function normalizePath(path: string): string {
  return path.trim().replace(/\\/g, '/').replace(/^\.?\//, '').replace(/^\/+/, '').toLocaleLowerCase();
}

/** 把文档路径映射成类别；无法识别的路径归「其他」。 */
export function classifyDocumentPath(path: string): DocumentCategoryId {
  const normalized = normalizePath(path);
  if (CHAPTER_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return 'chapter';
  if (OUTLINE_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return 'outline';
  if (OUTLINE_ROOT_FILES.has(normalized)) return 'outline';
  if (SETTING_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return 'setting';
  if (WORKING_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return 'working';
  return 'other';
}

export interface DocumentCategoryGroup<T> {
  category: DocumentCategory;
  documents: T[];
}

/** 按固定顺序（正文 → 大纲 → 设定 → 中间文件 → 其他）把文档分组，空类别不返回。 */
export function groupDocumentsByCategory<T extends { path: string }>(
  documents: readonly T[],
): Array<DocumentCategoryGroup<T>> {
  const buckets = new Map<DocumentCategoryId, T[]>();
  for (const document of documents) {
    const id = classifyDocumentPath(document.path);
    const bucket = buckets.get(id);
    if (bucket === undefined) buckets.set(id, [document]);
    else bucket.push(document);
  }
  const groups: Array<DocumentCategoryGroup<T>> = [];
  for (const category of DOCUMENT_CATEGORIES) {
    const items = buckets.get(category.id);
    if (items === undefined || items.length === 0) continue;
    groups.push({
      category,
      documents: [...items].sort((left, right) => left.path.localeCompare(right.path, 'zh-Hans-CN')),
    });
  }
  return groups;
}
