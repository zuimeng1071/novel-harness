import { tool } from 'ai';
import { z } from 'zod';
import type { HarnessRepository } from './repository.js';
import type { ChapterSnapshot, MemoryBlock, ReviewAnnotation, StoredDocument, Work } from './types.js';
import { renderEntityDigest } from './entities.js';
import { latestChapterFromDocuments, renderForeshadowDigest } from './foreshadows.js';
import { newId } from './ids.js';
import {
  outlineChapterNumberFromPath,
  renderChapterOutlineMarkdown,
  validateChapterContractInput,
} from './chapter-contract.js';
import {
  MEMORY_BLOCKS_MAX_PER_WORK,
  MEMORY_SECTION_LABELS,
  normalizeChapterMemoryUpdates,
} from './memory-blocks.js';
import {
  SEARCH_DEFAULT_LIMIT,
  SEARCH_MAX_LIMIT,
  searchWorkDocuments,
} from './search.js';
import { appendWorkEvent, formatWorkEventLine } from './events.js';
import {
  createChapterSnapshot,
  diffText,
  SNAPSHOT_DIFF_MAX_CHARS,
} from './snapshots.js';
import {
  findQuoteRange,
  formatReviewAnnotationLine,
  REVIEW_MAX_BATCH,
  REVIEW_MAX_OPEN_PER_PATH,
  REVIEW_SEVERITY_LABELS,
  REVIEW_STATUS_LABELS,
  REVIEW_TYPE_LABELS,
  validateReviewDraft,
} from './review.js';
import {
  checkChapterFidelity,
  FIDELITY_FACT_MAX_CHARS,
  FIDELITY_MAX_FACTS,
  FIDELITY_MAX_WORD_RATIO,
  FIDELITY_MIN_WORD_RATIO,
} from './fidelity.js';
import { checkChapterLedger } from './gates.js';
import { acceptReviewAnnotation, ignoreReviewAnnotation } from './review-actions.js';
import { rollbackChapterSnapshot } from './snapshot-actions.js';
import {
  checkDocumentWrite,
  deleteDocumentByPath,
  editDocumentText,
  observeDocument,
  writeDocumentGuarded,
  type DocumentActionResult,
  type DocumentObservations,
} from './document-actions.js';
import { ToolRefusalError } from './tool-errors.js';
import {
  chapterDuplicateNote,
  syncVectorToolIndex,
  type VectorToolOptions,
} from './vector-tool-bridge.js';
import { chapterNumberOfSummaryDoc } from './vector-index.js';
import {
  buildStoryContext,
  chapterPath,
  chapterOutlinePath,
  chapterNumberFromPath,
  countChars,
  listChapterDocs,
  normalizeChapterBody,
  normalizeDocumentPath,
  titleFromPath,
} from './workspace.js';

const MAX_READ_CHARS = 24_000;

function normalizeDocumentPathOrRefuse(pathInput: string): string {
  try {
    return normalizeDocumentPath(pathInput);
  } catch (error) {
    throw new ToolRefusalError(error instanceof Error ? error.message : String(error));
  }
}

function clip(text: string, maxChars: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  return `${chars.slice(0, maxChars).join('')}\n……（输出过长，已截断；可用 offset/limit 继续读）`;
}

function shortPreview(text: string, maxChars: number): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  return chars.length <= maxChars ? chars.join('') : `${chars.slice(0, maxChars - 1).join('')}…`;
}

export const WRITING_TOOL_LABELS: Readonly<Record<string, string>> = {
  list_works: '查看作品列表',
  create_work: '新建作品',
  switch_work: '切换作品',
  list_documents: '查看作品文档',
  read_document: '读取文档',
  write_document: '写入文档',
  edit_document: '局部编辑文档',
  delete_document: '删除文档',
  save_chapter_outline: '保存章纲',
  check_chapter_plan: '校验章纲',
  write_chapter: '写入章节',
  get_story_context: '整理故事上下文',
  get_goal: '查看长期目标',
  create_goal: '创建长期目标',
  update_goal: '更新长期目标',
  exit_plan_mode: '提交计划',
  todo_write: '更新任务清单',
  list_attachments: '查看附件列表',
  read_attachment: '读取附件',
  subagent: '子智能体调研',
  list_entities: '查看设定实体',
  get_entity: '读取设定卡',
  save_entity: '保存设定卡',
  record_entity_state: '记录设定状态',
  set_entity_lock: '锁定设定卡',
  search_work: '全书检索',
  semantic_search: '语义检索',
  list_chapter_snapshots: '查看正文快照',
  diff_chapter_snapshot: '对比正文快照',
  rollback_chapter: '回滚正文快照',
  list_work_events: '查看事件日志',
  add_review_annotations: '添加审稿批注',
  list_review_annotations: '查看审稿批注',
  accept_review_annotation: '接受批注',
  ignore_review_annotation: '忽略批注',
  apply_deai_rewrite: '应用去AI味改写',
  list_story_memory: '查看长期记忆',
  record_story_memory: '记录长期记忆',
  list_foreshadows: '查看伏笔看板',
  save_foreshadow: '记录伏笔',
  resolve_foreshadow: '回收伏笔',
  delete_foreshadow: '删除伏笔',
  delete_entity: '删除设定卡',
  update_story_memory: '更新长期记忆',
  delete_story_memory: '删除长期记忆',
  load_skill: '加载 Skill',
  read_skill_file: '读取 Skill 资源',
};

/** 工具执行步骤的展示名：内置/内置插件按映射，MCP 外部工具显示服务器与原名。 */
export function toolDisplayLabel(name: string): string {
  const known = WRITING_TOOL_LABELS[name];
  if (known !== undefined) return known;
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
  return mcp === null ? name : `MCP ${mcp[1]} · ${mcp[2]}`;
}

/** 一次对话运行期间的可变绑定：工具可新建/切换作品，下一个工具调用立刻生效。 */
export interface WorkspaceBinding {
  workspaceId: string | null;
  /** 计划模式激活时写操作（含新建/切换作品）被拒绝。 */
  planModeActive?: boolean;
  /**
   * 本轮运行的文档观察表（作品 id + 路径 → 读到的 updatedAt）。
   * runAgentTurn 每次运行新建一张；不传时由工具集自己建一张（测试/独立工具集用）。
   */
  documentObservations?: DocumentObservations;
}

/**
 * 当前会话可用的写作工具。没有绑定作品时也能看/新建/切换作品；
 * 读写文档前必须先有绑定。全部通过 repository 操作，core 不接触平台 API。
 */
export function createWritingTools(
  repo: HarnessRepository,
  sessionId: string,
  binding: WorkspaceBinding,
  vector?: VectorToolOptions,
) {
  // 每轮运行一张观察表：本轮 read_document 成功登记，写入成功后更新，轮末随闭包丢弃。
  const observations: DocumentObservations = binding.documentObservations ?? new Map<string, number>();

  function planModeRefusal(): string | null {
    return binding.planModeActive === true
      ? '无法执行：当前处于计划模式，不能写入或切换作品；请先通过 exit_plan_mode 提交计划并等待作者批准（或 /plan off 退出计划模式）。'
      : null;
  }

  async function workspaceId(): Promise<string> {
    if (binding.workspaceId === null) {
      throw new ToolRefusalError(
        '当前对话还没有绑定作品。先用 create_work 新建一部并绑定，或 list_works 看看已有作品再用 switch_work 切换。',
      );
    }
    return binding.workspaceId;
  }

  async function bindWork(work: Work): Promise<void> {
    await repo.updateSession(sessionId, { workspaceId: work.id });
    binding.workspaceId = work.id;
  }

  async function listDocumentsOf(id: string): Promise<StoredDocument[]> {
    return repo.listDocuments(id);
  }

  async function newChapterLedgerRefusal(
    workId: string,
    chapterNo: number,
    docsInput?: StoredDocument[],
  ): Promise<string | null> {
    const docs = docsInput ?? (await listDocumentsOf(workId));
    const chapters = listChapterDocs(docs);
    if (chapters.some((item) => item.no === chapterNo)) return null;
    const previous = chapters.filter((item) => item.no < chapterNo).sort((left, right) => right.no - left.no)[0];
    if (previous === undefined) return null;
    const ledger = await checkChapterLedger(repo, workId, previous.no);
    if (ledger.ok) return null;
    return `无法写入第 ${chapterNo} 章：第 ${previous.no} 章（${previous.doc.path}）写完后还没有更新账本。请先补记来源第 ${previous.no} 章的长期记忆（write_chapter 重写该章时带 memoryUpdates，或调用 record_story_memory），或更新 memory/continuity.md 且有新内容，再继续写下一章。`;
  }

  /**
   * 代理整篇写入（write_document / save_chapter_outline 共用）：必须过先读后写闸门，
   * 覆盖章节旧稿前自动快照，新建不存在文档直接允许。失败返回可读拒绝文案且不改数据。
   */
  async function saveDocument(pathInput: string, content: string, title?: string): Promise<DocumentActionResult> {
    const id = await workspaceId();
    const path = normalizeDocumentPathOrRefuse(pathInput);
    if (content.trim() === '') {
      throw new ToolRefusalError('文档内容不能为空');
    }
    const now = Date.now();
    const existing = await repo.getDocument(id, path);
    const document: StoredDocument = {
      workspaceId: id,
      path,
      title: title ?? titleFromPath(path),
      content,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    return writeDocumentGuarded(repo, id, observations, document, async (current) => {
      if (current !== null && chapterNumberFromPath(path) !== null && current.content !== content) {
        await createChapterSnapshot(repo, {
          workId: id,
          doc: current,
          reason: '覆盖旧稿前自动快照',
          at: now,
        });
      }
    });
  }

  async function formatWorkLine(work: Work, currentId: string | null): Promise<string> {
    const docs = await listDocumentsOf(work.id);
    return `- 《${work.title}》（id: ${work.id}，${docs.length} 份文档）${work.id === currentId ? ' ← 当前' : ''}`;
  }

  return {
    list_works: tool({
      description:
        '列出所有作品（书）以及它们的 id、文档数量，并标出当前对话绑定的是哪一部。想切换作品或确认有哪些作品时调用。',
      inputSchema: z.object({}),
      execute: async () => {
        const works = await repo.listWorks();
        if (works.length === 0) return '还没有任何作品。可以用 create_work 新建一部。';
        const lines: string[] = [];
        for (const work of works) {
          lines.push(await formatWorkLine(work, binding.workspaceId));
        }
        return `作品列表：\n${lines.join('\n')}`;
      },
    }),

    create_work: tool({
      description:
        '新建一部作品（书），并自动把当前对话绑定到它。作者说“新建一本/开个新坑/建一本书叫 X”，或需要开始写一部还没有作品的新书时调用。title 用作者给的名称或一个合适的暂定书名。',
      inputSchema: z.object({
        title: z.string().min(1).max(80).describe('作品名'),
      }),
      execute: async ({ title }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        const work = await repo.createWork({ title });
        await bindWork(work);
        return `已新建作品《${work.title}》（id: ${work.id}）并绑定到当前对话。现在可以往这个作品里写大纲、设定、章节了。`;
      },
    }),

    switch_work: tool({
      description:
        '把当前对话切换到一部已存在的作品（书）。作者说“换到《X》/打开《X》/继续写《X》”时调用；给出 workId 或作品名 title 之一（不确定 id 时先 list_works）。',
      inputSchema: z.object({
        workId: z.string().optional().describe('要切换到的作品 id'),
        title: z.string().optional().describe('要切换到的作品名'),
      }),
      execute: async ({ workId, title }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        if ((workId === undefined || workId.trim() === '') && (title === undefined || title.trim() === '')) {
          throw new ToolRefusalError('switch_work 需要提供 workId 或 title');
        }
        const works = await repo.listWorks();
        const target =
          (workId !== undefined && workId.trim() !== ''
            ? works.find((work) => work.id === workId.trim())
            : undefined) ??
          (title !== undefined && title.trim() !== ''
            ? works.find((work) => work.title === title.trim())
            : undefined);
        if (target === undefined) {
          const available = works.map((work) => `《${work.title}》`).join('、') || '（还没有作品）';
          throw new ToolRefusalError(`找不到那部作品。现有作品：${available}`);
        }
        await bindWork(target);
        const docs = await listDocumentsOf(target.id);
        const listing = docs.length === 0
          ? '这个作品还没有文档。'
          : `已有文档：${docs.slice(0, 15).map((doc) => doc.path).join('、')}${docs.length > 15 ? ' 等' : ''}。`;
        return `已切换到作品《${target.title}》（id: ${target.id}）。${listing}`;
      },
    }),

    list_documents: tool({
      description: '列出当前绑定作品的全部文档（路径、标题、字数）。不确定作品里有哪些文件时先调用它。',
      inputSchema: z.object({}),
      execute: async () => {
        const docs = await listDocumentsOf(await workspaceId());
        if (docs.length === 0) return '当前作品还没有文档。';
        const lines = docs.map(
          (doc) => `- ${doc.path}（${doc.title}，${countChars(doc.content)} 字）`,
        );
        return `当前作品的文档（${docs.length} 份）：\n${lines.join('\n')}`;
      },
    }),

    read_document: tool({
      description:
        '读取当前绑定作品里的一份 Markdown 文档。可用 offset（起始行，从 1 开始）与 limit（行数）读长文的一段；默认最多读 400 行。修改前先用它读清楚；edit_document 需要从原文复制恰好只出现一次的 oldText（包括空白与换行）。',
      inputSchema: z.object({
        path: z.string().describe('文档路径，例如 outline.md、chapters/001-启程.md'),
        offset: z.number().int().min(1).optional().describe('起始行号，从 1 开始，默认 1'),
        limit: z.number().int().min(1).max(800).optional().describe('最多读取多少行，默认 400'),
      }),
      execute: async ({ path: pathInput, offset, limit }) => {
        const id = await workspaceId();
        const path = normalizeDocumentPathOrRefuse(pathInput);
        const doc = await repo.getDocument(id, path);
        if (doc === null) {
          const docs = await listDocumentsOf(id);
          const available = docs.slice(0, 20).map((item) => item.path).join('、');
          throw new ToolRefusalError(`找不到文档 ${path}${available === '' ? '' : `。现有文档：${available}`}`);
        }
        // 本轮读过即登记版本：之后改写这份文档要能对得上这个 updatedAt。
        observeDocument(observations, id, doc);
        const lines = doc.content.split('\n');
        const startLine = offset ?? 1;
        const lineCount = limit ?? 400;
        const slice = lines.slice(startLine - 1, startLine - 1 + lineCount);
        const body = clip(slice.join('\n'), MAX_READ_CHARS);
        const lastShown = Math.min(lines.length, startLine - 1 + slice.length);
        return `# ${doc.path}（共 ${countChars(doc.content)} 字，${lines.length} 行；显示第 ${Math.min(startLine, lines.length)}–${lastShown} 行）\n${body}`;
      },
    }),

    search_work: tool({
        description: `在当前绑定作品的 Markdown 文档（章节、大纲、设定、文风、记忆）中按关键词检索前文情节与前文线索，返回按相关度排序的命中片段（BM25：中文双字/单字、英文/数字按词，连续短语命中加分；确定性、本地、只读，不含向量/语义检索，不搜附件、设定卡和记忆块）。每条命中带文档路径、章节号（仅章节文档）、标题、片段序号、相关度与摘录。片段不是全文：核对、引用或 edit_document 前请按 path 用 read_document 读取原文。可用 pathPrefix（如 chapters/、bible/、outlines/、memory/）、chapterFrom/chapterTo 过滤；limit 默认 ${SEARCH_DEFAULT_LIMIT}、最多 ${SEARCH_MAX_LIMIT}。`,
      inputSchema: z.object({
        query: z.string().min(1).max(200).describe('检索关键词（中文短语/人名/物品/英文词；可用空格分多个词）'),
        pathPrefix: z.string().max(120).optional().describe('可选：只搜该路径前缀，如 chapters/、bible/、outlines/、memory/'),
        chapterFrom: z.number().int().min(1).max(9999).optional().describe('可选：章节号下限（仅章节文档）'),
        chapterTo: z.number().int().min(1).max(9999).optional().describe('可选：章节号上限（仅章节文档）'),
        limit: z.number().int().min(1).max(SEARCH_MAX_LIMIT).optional().describe(`可选：最多返回多少条片段，默认 ${SEARCH_DEFAULT_LIMIT}`),
      }),
      execute: async ({ query, pathPrefix, chapterFrom, chapterTo, limit }) => {
        const cleanQuery = query.trim();
        if (cleanQuery === '') return '无法检索：检索关键词不能为空';
        if (Array.from(cleanQuery).length > 200) return '无法检索：检索关键词最多 200 字';
        const prefix = (pathPrefix ?? '').trim();
        if (Array.from(prefix).length > 120) return '无法检索：pathPrefix 最多 120 字';
        for (const [label, value] of [
          ['chapterFrom', chapterFrom],
          ['chapterTo', chapterTo],
        ] as const) {
          if (value !== undefined && (!Number.isInteger(value) || value < 1 || value > 9999)) {
            return `无法检索：${label} 需为 1–9999 的整数`;
          }
        }
        if (chapterFrom !== undefined && chapterTo !== undefined && chapterFrom > chapterTo) {
          return '无法检索：chapterFrom 不能大于 chapterTo';
        }
        if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > SEARCH_MAX_LIMIT)) {
          return `无法检索：limit 需为 1–${SEARCH_MAX_LIMIT} 的整数`;
        }
        const workId = await workspaceId();
        const docs = await listDocumentsOf(workId);
        const result = searchWorkDocuments(docs, cleanQuery, {
          ...(prefix === '' ? {} : { pathPrefix: prefix }),
          ...(chapterFrom === undefined ? {} : { chapterFrom }),
          ...(chapterTo === undefined ? {} : { chapterTo }),
          ...(limit === undefined ? {} : { limit }),
        });
        const filterNotes: string[] = [];
        if (prefix !== '') filterNotes.push(`路径前缀 ${prefix}`);
        if (chapterFrom !== undefined || chapterTo !== undefined) {
          filterNotes.push(`章节 ${chapterFrom ?? 1}–${chapterTo ?? '最新'}`);
        }
        const filterText = filterNotes.length === 0 ? '' : `；过滤：${filterNotes.join('；')}`;
        if (result.hits.length === 0) {
          return `全书检索「${cleanQuery}」没有命中（检索了 ${result.searchedDocuments} 篇文档 / ${result.totalChunks} 个片段${filterText}）。可换关键词、放宽 pathPrefix 或章节范围，或先用 list_documents 查看文档列表。`;
        }
        const lines = [
          `全书检索「${cleanQuery}」：返回前 ${result.hits.length} 条命中（共检索 ${result.searchedDocuments} 篇文档 / ${result.totalChunks} 个片段${filterText}）。`,
        ];
        result.hits.forEach((hit, index) => {
          const chapter = hit.chapterNo === null ? '' : ` · 第 ${hit.chapterNo} 章`;
          const phrase = hit.phraseMatched ? '，连续短语命中' : '';
          lines.push(
            `${index + 1}. ${hit.path}${chapter}（${hit.title}；片段 #${hit.chunkIndex + 1}，相关度 ${hit.score.toFixed(2)}${phrase}）`,
            `   片段：${hit.snippet}`,
          );
        });
        lines.push('以上只是命中片段，不是全文；引用、改写或核对细节前请用 read_document(path=…) 读取原文档（可带 offset/limit）。');
        return lines.join('\n');
      },
    }),

    list_chapter_snapshots: tool({
      description: `列出当前绑定作品的正文快照（只读；覆盖旧章或回滚前自动留存，最新在前）。可按 path 与 chapterNo 过滤；返回快照 id、路径/章号/标题、字数、时间、原因。快照只保存旧稿原文，不替代正文；看差异用 diff_chapter_snapshot，回滚用 rollback_chapter（需作者明确要求）。`,
      inputSchema: z.object({
        path: z.string().max(160).optional().describe('可选：只看某个章节文档路径，如 chapters/001-一只碗.md'),
        chapterNo: z.number().int().min(1).max(9999).optional().describe('可选：只看某个章号的快照'),
        limit: z.number().int().min(1).max(30).optional().describe('可选：最多返回条数，默认 10'),
      }),
      execute: async ({ path, chapterNo, limit }) => {
        const workId = await workspaceId();
        const cleanPath = (path ?? '').trim();
        const all = await repo.listChapterSnapshots(workId, cleanPath === '' ? undefined : normalizeDocumentPathOrRefuse(cleanPath));
        const filtered = chapterNo === undefined ? all : all.filter((snapshot) => snapshot.chapterNo === chapterNo);
        if (filtered.length === 0) {
          return `当前作品没有符合条件的正文快照${cleanPath === '' && chapterNo === undefined ? '' : `（path=${cleanPath || '任意'}，chapterNo=${chapterNo ?? '任意'}）`}。覆盖旧章前会自动留快照，也可用 rollback_chapter 回滚已有快照。`;
        }
        const max = limit ?? 10;
        const visible = filtered.slice(0, max);
        const lines = [
          `正文快照（${filtered.length} 份，最新在前；显示前 ${visible.length} 份；同一路径最多保留 20 份）：`,
        ];
        for (const snapshot of visible) {
          const time = new Date(snapshot.createdAt).toLocaleString('zh-CN', { hour12: false });
          lines.push(
            `- ${snapshot.id} · ${snapshot.path}（第 ${snapshot.chapterNo} 章《${snapshot.title.replace(/^第\s*\d+\s*章\s*/, '')}》${countChars(snapshot.content)} 字）· ${time} · 原因：${snapshot.reason}`,
          );
        }
        if (filtered.length > visible.length) {
          lines.push(`（还有 ${filtered.length - visible.length} 份未列出，可加 path/chapterNo 或提高 limit）`);
        }
        return lines.join('\n');
      },
    }),

    diff_chapter_snapshot: tool({
      description: `对比正文快照与当前文档并输出行级差异（只读，不修改正文）。传 snapshotId 指定快照，或只传 path 对比该路径最新快照；输出新增/删除行数与带上下文的 unified diff（过长会截断）。确认要恢复时再用 rollback_chapter。`,
      inputSchema: z.object({
        snapshotId: z.string().max(80).optional().describe('可选：快照 id（来自 list_chapter_snapshots 或覆盖章节时的返回）'),
        path: z.string().max(160).optional().describe('可选：未传 snapshotId 时使用；对比该路径最新快照'),
      }),
      execute: async ({ snapshotId, path }) => {
        const workId = await workspaceId();
        const cleanId = (snapshotId ?? '').trim();
        const cleanPath = (path ?? '').trim();
        let snapshot: ChapterSnapshot | null = null;
        if (cleanId !== '') {
          snapshot = await repo.getChapterSnapshot(workId, cleanId);
          if (snapshot === null) return `无法对比：当前作品找不到快照 ${cleanId}；先用 list_chapter_snapshots 查看可用快照 id。`;
        } else if (cleanPath !== '') {
          const list = await repo.listChapterSnapshots(workId, normalizeDocumentPathOrRefuse(cleanPath));
          snapshot = list[0] ?? null;
          if (snapshot === null) return `无法对比：${cleanPath} 还没有正文快照。`;
        } else {
          return '无法对比：请提供 snapshotId 或 path（至少一个）。';
        }
        const current = await repo.getDocument(workId, snapshot.path);
        const diff = diffText(snapshot.content, current?.content ?? '', {
          maxChars: SNAPSHOT_DIFF_MAX_CHARS,
        });
        const snapshotTime = new Date(snapshot.createdAt).toLocaleString('zh-CN', { hour12: false });
        if (diff.identical) {
          return `快照 ${snapshot.id}（${snapshot.path}，第 ${snapshot.chapterNo} 章，${snapshotTime}）与当前文档内容一致，没有差异。`;
        }
        const lines = [
          `正文快照对比：${snapshot.path}（第 ${snapshot.chapterNo} 章《${snapshot.title.replace(/^第\s*\d+\s*章\s*/, '')}》）`,
          `快照：${snapshot.id} · ${snapshotTime} · 原因：${snapshot.reason} · ${countChars(snapshot.content)} 字`,
          `当前：${current === null ? '（文档当前不存在）' : `${countChars(current.content)} 字`} · 共 +${diff.added} 行 / -${diff.removed} 行${diff.truncated ? '（输出已按字符上限截断）' : ''}`,
          '--- 快照（旧）',
          '+++ 当前（新）',
          diff.text,
          '以上为只读差异；确认要恢复旧稿时再由作者明确要求调用 rollback_chapter(snapshotId=…)。',
        ];
        return lines.join('\n');
      },
    }),

    rollback_chapter: tool({
      description: `把某一章正文回滚到指定快照：将快照的原文和标题写回其原路径（同一章号）；回滚前若当前稿与快照不同，会先自动留一份「回滚前自动快照」以便再次回滚。只有在作者明确要求回滚确认后才调用；只读模式/计划模式会被拒绝。`,
      inputSchema: z.object({
        snapshotId: z.string().min(1).max(80).describe('要恢复到哪一份快照（id 来自 list_chapter_snapshots 或自动快照提示）'),
      }),
      execute: async ({ snapshotId }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        const workId = await workspaceId();
        return (await rollbackChapterSnapshot(repo, workId, snapshotId)).message;
      },
    }),

    list_work_events: tool({
      description: '查看当前作品的关键事件日志（append-only，最新在前）：保存正文、正文快照、回滚、章纲、设定卡/状态事件、伏笔、长期记忆、上下文压缩、计划提交/批准等。只读；用于回溯“改了什么、何时改的”。',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(50).optional().describe('可选：最多返回多少条，默认 20'),
      }),
      execute: async ({ limit }) => {
        const workId = await workspaceId();
        const events = await repo.listWorkEvents(workId);
        if (events.length === 0) return '当前作品还没有关键事件记录。';
        const max = limit ?? 20;
        const selected = events.slice(-max).reverse();
        const lines = [
          `当前作品关键事件（共 ${events.length} 条，最新在前，显示 ${selected.length} 条；append-only）：`,
          ...selected.map(formatWorkEventLine),
        ];
        return lines.join('\n');
      },
    }),

    add_review_annotations: tool({
      description: `给当前作品的章节正文添加结构化审稿批注（不修改正文；待作者逐条接受或忽略）。每条必须给：path（chapters/NNN-标题.md）、type（continuity/character/logic/pacing/style/typo/foreshadow/other）、severity（high/medium/low）、quote（逐字来自当前正文的原文证据，尽量选唯一的短句）、replacement（建议改法；空字符串表示删除该片段）、可选 note（为什么/如何改）与可选 start（0 开始的字符偏移，quote 在文中出现多次或需精确指定时给）。一次最多 ${REVIEW_MAX_BATCH} 条；同一文档待处理批注最多 ${REVIEW_MAX_OPEN_PER_PATH} 条。quote 必须与当前正文完全一致，否则整批拒绝、不落任何一条；只在正文真的保存后调用，不要用批注代替修改。`,
      inputSchema: z.object({
        annotations: z
          .array(
            z.object({
              path: z.string().max(160).describe('章节文档路径，如 chapters/002-井边.md'),
              type: z
                .enum(['continuity', 'character', 'logic', 'pacing', 'style', 'typo', 'foreshadow', 'other'])
                .describe('批注类型'),
              severity: z.enum(['high', 'medium', 'low']).describe('严重度'),
              quote: z.string().max(1_000).describe('逐字来自当前正文的原文证据'),
              replacement: z.string().max(2_000).describe('建议改法（替换这段原文；空字符串表示删除）'),
              note: z.string().max(600).optional().describe('可选：问题说明与修改理由'),
              start: z.number().int().min(0).optional().describe('可选：quote 在文档中的 0 开始字符偏移'),
            }),
          )
          .min(1)
          .max(REVIEW_MAX_BATCH),
      }),
      execute: async ({ annotations }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        const workId = await workspaceId();
        if (!Array.isArray(annotations) || annotations.length === 0) return '无法添加批注：至少提供一条批注';
        if (annotations.length > REVIEW_MAX_BATCH) {
          return `无法添加批注：一次最多 ${REVIEW_MAX_BATCH} 条`;
        }
        const docs = await listDocumentsOf(workId);
        const existing = await repo.listReviewAnnotations(workId);
        const openCounts = new Map<string, number>();
        for (const item of existing) {
          if (item.status === 'open') openCounts.set(item.path, (openCounts.get(item.path) ?? 0) + 1);
        }
        const base = Date.now();
        const created: ReviewAnnotation[] = [];
        const contentByPath = new Map<string, string>();
        for (let index = 0; index < annotations.length; index += 1) {
          const raw = annotations[index]!;
          const checked = validateReviewDraft({
            type: raw.type,
            severity: raw.severity,
            quote: raw.quote,
            replacement: raw.replacement,
            note: raw.note,
          });
          if (!checked.ok) return `无法添加批注（第 ${index + 1} 条）：${checked.message}`;
          let path: string;
          try {
            path = normalizeDocumentPath(raw.path);
          } catch (error) {
            return `无法添加批注（第 ${index + 1} 条）：${error instanceof Error ? error.message : String(error)}`;
          }
          const chapterNo = chapterNumberFromPath(path);
          if (chapterNo === null) {
            return `无法添加批注（第 ${index + 1} 条）：只支持章节正文文档（chapters/NNN-标题.md），收到 ${path}`;
          }
          const doc = docs.find((item) => item.path === path);
          if (doc === undefined) {
            return `无法添加批注（第 ${index + 1} 条）：找不到文档 ${path}`;
          }
          const range = findQuoteRange(doc.content, checked.value.quote, raw.start);
          if (!range.ok) return `无法添加批注（第 ${index + 1} 条，${path}）：${range.message}`;
          const openCount = (openCounts.get(path) ?? 0) + 1;
          if (openCount > REVIEW_MAX_OPEN_PER_PATH) {
            return `无法添加批注：${path} 的待处理批注已达上限 ${REVIEW_MAX_OPEN_PER_PATH} 条，请先接受或忽略已有批注`;
          }
          openCounts.set(path, openCount);
          contentByPath.set(path, doc.content);
          created.push({
            id: newId('review'),
            workId,
            path,
            chapterNo,
            type: checked.value.type,
            severity: checked.value.severity,
            start: range.start,
            end: range.end,
            quote: checked.value.quote,
            replacement: checked.value.replacement,
            note: checked.value.note,
            status: 'open',
            createdAt: base + index,
            updatedAt: base + index,
          });
        }
        for (const annotation of created) {
          await repo.putReviewAnnotation(annotation);
          await appendWorkEvent(repo, {
            workId,
            type: 'review_annotation_created',
            summary: `添加批注 [${REVIEW_SEVERITY_LABELS[annotation.severity]}/${REVIEW_TYPE_LABELS[annotation.type]}] ${annotation.path}：${shortPreview(annotation.quote, 50)} → ${annotation.replacement === '' ? '（删除）' : `“${shortPreview(annotation.replacement, 50)}”`}`,
            data: {
              annotationId: annotation.id,
              path: annotation.path,
              type: annotation.type,
              severity: annotation.severity,
            },
          });
        }
        const lines = created.map((annotation) =>
          formatReviewAnnotationLine(annotation, contentByPath.get(annotation.path)),
        );
        return `已添加 ${created.length} 条审稿批注（待处理；不修改正文。请作者逐条决定接受或忽略）：\n${lines.join('\n')}`;
      },
    }),

    list_review_annotations: tool({
      description: `列出当前作品的审稿批注（只读；可按 path、chapterNo、status 过滤；默认只看待处理 open，limit 默认 20、最多 50）。每条显示 id、严重度/类型、位置（行列与字符偏移）、原文证据、建议改法与说明；处理批注前先读它。`,
      inputSchema: z.object({
        path: z.string().max(160).optional().describe('可选：只看某章节文档'),
        chapterNo: z.number().int().min(1).max(9999).optional().describe('可选：只看某章的批注'),
        status: z.enum(['open', 'accepted', 'ignored', 'all']).optional().describe('可选：状态过滤，默认 open'),
        limit: z.number().int().min(1).max(50).optional().describe('可选：最多返回条数，默认 20'),
      }),
      execute: async ({ path, chapterNo, status, limit }) => {
        const workId = await workspaceId();
        const cleanPath = (path ?? '').trim();
        const normalized = cleanPath === '' ? undefined : normalizeDocumentPathOrRefuse(cleanPath);
        const [all, docs] = await Promise.all([
          repo.listReviewAnnotations(workId, normalized),
          listDocumentsOf(workId),
        ]);
        const wantedStatus = status ?? 'open';
        const filtered = all
          .filter((item) => wantedStatus === 'all' || item.status === wantedStatus)
          .filter((item) => chapterNo === undefined || item.chapterNo === chapterNo);
        if (filtered.length === 0) {
          const statusText = wantedStatus === 'all' ? '全部' : REVIEW_STATUS_LABELS[wantedStatus];
          return `没有符合条件的审稿批注（状态：${statusText}${normalized === undefined ? '' : `，路径：${normalized}`}${chapterNo === undefined ? '' : `，第 ${chapterNo} 章`}）。`;
        }
        const max = limit ?? 20;
        const selected = [...filtered].reverse().slice(0, max);
        const contentByPath = new Map(docs.map((doc) => [doc.path, doc.content]));
        const statusText = wantedStatus === 'all' ? '全部' : REVIEW_STATUS_LABELS[wantedStatus];
        const lines = [
          `审稿批注（状态：${statusText}；共 ${filtered.length} 条，显示 ${selected.length} 条，最新在前）：`,
          ...selected.map((item) => formatReviewAnnotationLine(item, contentByPath.get(item.path))),
        ];
        return lines.join('\n');
      },
    }),

    accept_review_annotation: tool({
      description: `接受一条待处理审稿批注并把建议改法写回正文（只有作者明确要求接受该条时才调用；一次一条）。改正文前本轮必须先用 read_document 读过这份文档（其他会话改过会拒绝并提示重读）。会重新校验原文证据仍存在；修改前自动留存正文快照并写事件，可再用 rollback_chapter 撤销；同时平移同文档其它待处理批注的偏移。原文已变化/不唯一时拒绝且不改正文。`,
      inputSchema: z.object({
        annotationId: z.string().min(1).max(80).describe('审稿批注 id'),
      }),
      execute: async ({ annotationId }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        const workId = await workspaceId();
        return (await acceptReviewAnnotation(repo, workId, annotationId, Date.now(), observations)).message;
      },
    }),

    ignore_review_annotation: tool({
      description: '忽略（不采纳）一条待处理审稿批注：只把批注状态改为已忽略并写事件，不改正文、不留快照。只有作者明确要求忽略该条时才调用。',
      inputSchema: z.object({
        annotationId: z.string().min(1).max(80).describe('审稿批注 id'),
      }),
      execute: async ({ annotationId }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        const workId = await workspaceId();
        return (await ignoreReviewAnnotation(repo, workId, annotationId)).message;
      },
    }),

    apply_deai_rewrite: tool({
      description: `提交去 AI 味/去机器腔后的整章修订稿并执行保真门禁（只有原稿已保存、且确实要在保留事实的前提下改写整章时调用；先加载适用的去 AI 味 Skill 作为指引；改前本轮必须先用 read_document 读过原稿，其他会话改过会拒绝并提示重读）。自动校验：字数比例 ${Math.round(FIDELITY_MIN_WORD_RATIO * 100)}%–${Math.round(FIDELITY_MAX_WORD_RATIO * 100)}%、原稿阿拉伯数字事实不增不减、原稿中出现的设定卡人物名/别名不丢失、facts 指定事实逐字保留、章末钩子（最后一段末尾至多 160 字）逐字不变。全部通过才替换当前章正文，替换前自动留快照并可回滚；任一项失败则不写正文（原稿保持不变、不留快照）并返回失败清单。content 是整章纯正文，不要章节标题或 Markdown 标题。不要用它绕过普通写章；未通过时不要改用 write_chapter 静默覆盖原稿。`,
      inputSchema: z.object({
        chapterNo: z.number().int().min(1).max(9999).describe('要改写的章节号（当前正文已保存）'),
        content: z.string().max(200_000).describe('去 AI 味后的整章修订正文全文（纯正文，不含章节标题）'),
        facts: z
          .array(z.string().max(FIDELITY_FACT_MAX_CHARS))
          .max(FIDELITY_MAX_FACTS)
          .optional()
          .describe('可选：必须逐字保留的事实/短语列表（如“左眉有旧疤”“还剩 10 颗筑基丹”）'),
      }),
      execute: async ({ chapterNo, content, facts }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        if (!Number.isInteger(chapterNo) || chapterNo < 1 || chapterNo > 9999) {
          return '无法改写：chapterNo 需为 1–9999 的整数';
        }
        if (typeof content !== 'string' || content.trim() === '' || Array.from(content).length > 200_000) {
          return '无法改写：修订正文不能为空且最多 200000 字';
        }
        let cleanFacts: string[] = [];
        if (facts !== undefined) {
          if (!Array.isArray(facts)) return '无法改写：facts 需为字符串数组';
          if (facts.length > FIDELITY_MAX_FACTS) return `无法改写：facts 最多 ${FIDELITY_MAX_FACTS} 项`;
          for (const raw of facts) {
            if (typeof raw !== 'string') return '无法改写：facts 每项需为文字';
            const fact = raw.replace(/\s+/g, ' ').trim();
            if (fact === '') continue;
            if (Array.from(fact).length > FIDELITY_FACT_MAX_CHARS) {
              return `无法改写：单条事实最多 ${FIDELITY_FACT_MAX_CHARS} 字`;
            }
            if (!cleanFacts.includes(fact)) cleanFacts.push(fact);
          }
        }
        const workId = await workspaceId();
        const docs = await listDocumentsOf(workId);
        const current = listChapterDocs(docs).find((item) => item.no === chapterNo)?.doc;
        if (current === undefined) {
          return `无法改写：当前作品找不到第 ${chapterNo} 章的正文文档（chapters/NNN-*.md）；请先用 write_chapter 保存原稿。`;
        }
        const gate = await checkDocumentWrite(repo, workId, observations, current.path);
        if (!gate.ok) return gate.message;
        const title = current.title.replace(/^第\s*\d+\s*章\s*/, '');
        const revised = normalizeChapterBody(content, title);
        if (revised === '') return '改写未应用：修订正文为空（原稿保持不变，未写正文、未留快照）。';
        const entities = await repo.listEntities(workId);
        const protectedTerms = entities.flatMap((entity) => [entity.name, ...entity.aliases]);
        const result = checkChapterFidelity({
          original: current.content,
          revised,
          protectedTerms,
          facts: cleanFacts,
        });
        if (!result.ok) {
          await appendWorkEvent(repo, {
            workId,
            type: 'deai_rewrite_rejected',
            summary: `拒绝去 AI 味改写 ${current.path}：${result.violations.map((item) => item.message).join('；')}`,
            data: {
              path: current.path,
              chapterNo,
              codes: result.violations.map((item) => item.code).join(','),
              originalChars: result.originalChars,
              revisedChars: result.revisedChars,
            },
          });
          return [
            `改写未应用：保真校验未通过（原稿 ${current.path} 保持不变，未写正文、未留快照）。`,
            `字数：原稿 ${result.originalChars} → 改稿 ${result.revisedChars} 字（${(result.ratio * 100).toFixed(2)}%，要求 ${Math.round(FIDELITY_MIN_WORD_RATIO * 100)}%–${Math.round(FIDELITY_MAX_WORD_RATIO * 100)}%）；章末钩子：${result.endHook.preserved ? '保持' : '未保持'}；数字事实：${result.facts.missingNumbers.length === 0 && result.facts.addedNumbers.length === 0 ? '一致' : '不一致'}。`,
            '未通过项：',
            ...result.violations.map((item) => `- ${item.message}`),
            '请保留原稿事实/数字/人物称谓、字数比例与章末钩子后修改再提交；无法兼顾时放弃改写，不要用 write_chapter 绕过校验。',
          ].join('\n');
        }
        if (revised === current.content) {
          return `保真校验通过，但修订稿与原稿完全一致，未修改正文（${current.path}，${result.originalChars} 字）。`;
        }
        const now = Date.now();
        const snapshot = await createChapterSnapshot(repo, {
          workId,
          doc: current,
          reason: '去 AI 味改写前自动快照',
          at: now,
        });
        const written = await writeDocumentGuarded(repo, workId, observations, {
          ...current,
          content: revised,
          updatedAt: now,
        });
        if (!written.ok) return written.message;
        await appendWorkEvent(repo, {
          workId,
          type: 'deai_rewrite_applied',
          summary: `应用去 AI 味改写 ${current.path}：${result.originalChars}→${result.revisedChars} 字（${(result.ratio * 100).toFixed(2)}%）；保真校验通过；修改前快照 ${snapshot.id}`,
          data: {
            path: current.path,
            chapterNo,
            snapshotId: snapshot.id,
            originalChars: result.originalChars,
            revisedChars: result.revisedChars,
            factCount: cleanFacts.length,
          },
        });
        const numberCount = Object.values(result.facts.originalNumbers).reduce((sum, count) => sum + count, 0);
        const protectedCount = protectedTerms.filter(
          (term) => term !== '' && current.content.includes(term),
        ).length;
        return `已应用去 AI 味改写第 ${chapterNo} 章《${title}》：${current.path}；字数 ${result.originalChars}→${result.revisedChars}（${(result.ratio * 100).toFixed(2)}%）；数字事实 ${numberCount} 处一致，受保护称谓 ${protectedCount} 个保留${cleanFacts.length > 0 ? `，指定事实 ${cleanFacts.length} 项逐字保留` : ''}，章末钩子保持不变。改写前已自动留快照 ${snapshot.id}（可用 diff_chapter_snapshot 查看差异，或用 rollback_chapter 回滚）；事件日志已记录。${await syncVectorToolIndex(repo, workId, vector)}`;
      },
    }),

    write_document: tool({
      description:
        '新建或整篇重写当前绑定作品的一份 Markdown 文档，用于保存脑洞、框架、大纲、人物/世界观设定、文风样本、章节摘要、连续性笔记、短篇正文等。只是小改动时优先用 edit_document（按原文精确替换，不用重写全文）；覆盖已有文档前本轮必须先用 read_document 读过原文（其他会话改过会拒绝并提示重读）；整篇重写或新建才用本工具；确属废弃文档才用 delete_document 删除。',
      inputSchema: z.object({
        path: z.string().describe('相对路径且以 .md 结尾，例如 ideas.md、framework.md、bible/characters.md、memory/summary-001.md、stories/标题.md'),
        content: z.string().describe('完整的 Markdown 文本内容（会整篇覆盖原文件）'),
      }),
        execute: async ({ path, content }) => {
          const refusal = planModeRefusal();
          if (refusal !== null) return refusal;
          const normalizedPath = normalizeDocumentPathOrRefuse(path);
          const chapterNo = chapterNumberFromPath(normalizedPath);
          if (chapterNo !== null) {
            // 先看闸门再看账本：未读的已有章节要优先拿到“先 read_document”的提示。
            const gate = await checkDocumentWrite(repo, await workspaceId(), observations, normalizedPath);
            if (!gate.ok) return gate.message;
            const ledgerRefusal = await newChapterLedgerRefusal(await workspaceId(), chapterNo);
            if (ledgerRefusal !== null) return ledgerRefusal;
          }
          const saved = await saveDocument(path, content);
          if (!saved.ok || saved.document === undefined) return saved.message;
          const savedDoc = saved.document;
          const savedChapterNo = chapterNumberFromPath(savedDoc.path);
          const summaryChapterNo = chapterNumberOfSummaryDoc(savedDoc.path);
          const workId = await workspaceId();
          if (savedChapterNo !== null) {
            await appendWorkEvent(repo, {
              workId,
              type: 'chapter_saved',
              summary: `通过文档写入保存章节 ${savedDoc.path}（${countChars(savedDoc.content)} 字）`,
              data: { path: savedDoc.path, chapterNo: savedChapterNo, chars: countChars(savedDoc.content) },
            });
            return `已保存 ${savedDoc.path}（${countChars(savedDoc.content)} 字，整篇覆盖）。${await chapterDuplicateNote(repo, workId, savedChapterNo, vector)}`;
          }
          if (summaryChapterNo !== null) {
            return `已保存 ${savedDoc.path}（${countChars(savedDoc.content)} 字，整篇覆盖）。${await chapterDuplicateNote(repo, workId, summaryChapterNo, vector)}`;
          }
          return `已保存 ${savedDoc.path}（${countChars(savedDoc.content)} 字，整篇覆盖）。${await syncVectorToolIndex(repo, workId, vector)}`;
      },
    }),

    edit_document: tool({
      description:
        '对当前绑定作品的一份 Markdown 文档做精确局部编辑：把恰好出现一次的 oldText 原样替换为 newText（支持多行，newText 可为空串表示删除该片段）。编辑已有文档前本轮必须先用 read_document 读过原文（其他会话改过会拒绝并提示重读）。oldText 必须非空且在当前正文中恰好出现一次；找不到或出现多次都会拒绝且不改文档，此时先用 read_document 读清楚，再提供更长、唯一的上下文。替换后整篇为空会被拒绝，应改用 delete_document。修改章节正文前会自动留快照可回滚；非章节文档会记录作品事件。小改动优先用本工具，不要动辄整篇覆盖。',
      inputSchema: z.object({
        path: z.string().max(160).describe('文档路径，例如 outline.md、chapters/001-启程.md'),
        oldText: z.string().describe('要替换的原文，必须非空且在文档中恰好出现一次（包括空白与换行逐字匹配）'),
        newText: z.string().describe('替换后的文本；传空字符串表示删除 oldText 片段'),
      }),
      execute: async ({ path, oldText, newText }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        const workId = await workspaceId();
        const result = await editDocumentText(repo, workId, { path, oldText, newText }, observations);
        if (!result.ok) return result.message;
        const normalizedPath = normalizeDocumentPathOrRefuse(path);
        const chapterNo = chapterNumberFromPath(normalizedPath);
        const summaryChapterNo = chapterNumberOfSummaryDoc(normalizedPath);
        const vectorNote = chapterNo !== null
          ? await chapterDuplicateNote(repo, workId, chapterNo, vector)
          : summaryChapterNo !== null
            ? await chapterDuplicateNote(repo, workId, summaryChapterNo, vector)
            : await syncVectorToolIndex(repo, workId, vector);
        return `${result.message}${vectorNote}`;
      },
    }),

    delete_document: tool({
      description:
        '删除当前绑定作品的一份 Markdown 文档（按规范化后的路径）。只用于确属废弃、误建或不再需要的文档；不确定时先向作者确认。删除章节正文前会自动留快照可回滚；其他文档会记录作品事件；同时清理该路径下的审稿批注，避免孤儿批注。文档不存在时返回错误且不改任何内容。',
      inputSchema: z.object({
        path: z.string().max(160).describe('要删除的文档路径，例如 notes/废弃大纲.md'),
      }),
      execute: async ({ path }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        const workId = await workspaceId();
        const result = await deleteDocumentByPath(repo, workId, path);
        if (!result.ok) return result.message;
        return `${result.message}${await syncVectorToolIndex(repo, workId, vector)}`;
      },
    }),

    save_chapter_outline: tool({
      description:
        '写正文前保存/更新第 N 章的章纲契约到 outlines/NNN-标题.md（同章旧章纲文件会被替换）。覆盖已有章纲前本轮必须先用 read_document 读过；新建章纲不需要。核心事件 coreEvent 必填；POV、冲突/阻碍、反转/转折、爽点/回报、章末钩子、目标字数、关联伏笔均为可选——不需要的字段不要传（例如非爽文可不传 coolPoint），缺失即不进入契约。notes 可写场景节拍等补充 Markdown（不是正文）。保存后 get_story_context 准备该章时会自动带出本章契约；正文仍用 write_chapter 保存。',
      inputSchema: z.object({
        chapterNo: z.number().int().min(1).max(9999).describe('章号，从 1 开始'),
        title: z.string().min(1).max(60).describe('章标题（不含“第 N 章”）'),
        coreEvent: z.string().min(1).max(600).describe('本章必须发生/交付的核心事件'),
        pov: z.string().max(120).optional().describe('可选：主要视角人物'),
        conflict: z.string().max(400).optional().describe('可选：冲突/阻碍'),
        twist: z.string().max(400).optional().describe('可选：反转/转折'),
        coolPoint: z.string().max(400).optional().describe('可选：爽点/回报（该题材不用就不传）'),
        endHook: z.string().max(400).optional().describe('可选：章末钩子'),
        targetWords: z.number().int().min(100).max(20_000).optional().describe('可选：目标字数'),
        foreshadows: z.array(z.string().max(80)).max(20).optional().describe('可选：关联伏笔 id/标签数组'),
        notes: z.string().max(4_000).optional().describe('可选：场景节拍等补充 Markdown，不是正文'),
      }),
      execute: async ({
        chapterNo,
        title,
        coreEvent,
        pov,
        conflict,
        twist,
        coolPoint,
        endHook,
        targetWords,
        foreshadows,
        notes,
      }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        const checked = validateChapterContractInput({
          chapterNo,
          title,
          coreEvent,
          pov,
          conflict,
          twist,
          coolPoint,
          endHook,
          targetWords,
          foreshadows,
          notes,
        });
        if (!checked.ok) return `无法保存章纲：${checked.message}`;
        const id = await workspaceId();
        const path = chapterOutlinePath(chapterNo, checked.value.title ?? title);
        // 归档旧章纲之前先过闸门：目标章纲本轮没读过就直接拒绝，不做半截归档。
        const gate = await checkDocumentWrite(repo, id, observations, path);
        if (!gate.ok) return gate.message;
        const docs = await listDocumentsOf(id);
        const archivedOutlines: string[] = [];
        const archivedAt = Date.now();
        for (const doc of docs) {
          if (outlineChapterNumberFromPath(doc.path) === chapterNo && doc.path !== path) {
            const baseName = doc.path.split('/').pop() ?? `outline-${chapterNo}.md`;
            const archivePath = `outlines/archive/${archivedAt}-${baseName}`;
            const archived = await writeDocumentGuarded(repo, id, observations, {
              ...doc,
              path: archivePath,
              title: `旧章纲归档 · ${doc.title}`,
              updatedAt: archivedAt,
            });
            if (!archived.ok) return `无法归档旧章纲 ${doc.path}：${archived.message}`;
            await repo.deleteDocument(id, doc.path);
            archivedOutlines.push(archivePath);
          }
        }
        const content = renderChapterOutlineMarkdown(checked.value, checked.notes);
        const saved = await saveDocument(path, content, `第 ${chapterNo} 章 章纲：${checked.value.title ?? title}`);
        if (!saved.ok || saved.document === undefined) return saved.message;
        const savedOutline = saved.document;
        const fields: string[] = ['核心事件'];
        if (checked.value.pov !== undefined) fields.push('POV');
        if (checked.value.conflict !== undefined) fields.push('冲突/阻碍');
        if (checked.value.twist !== undefined) fields.push('反转/转折');
        if (checked.value.coolPoint !== undefined) fields.push('爽点/回报');
        if (checked.value.endHook !== undefined) fields.push('章末钩子');
        if (checked.value.targetWords !== undefined) fields.push('目标字数');
        if (checked.value.foreshadows !== undefined) fields.push('关联伏笔');
        await appendWorkEvent(repo, {
          workId: id,
          type: 'chapter_outline_saved',
          summary: `保存第 ${chapterNo} 章章纲到 ${savedOutline.path}（核心事件：${checked.value.coreEvent}）`,
          data: { path: savedOutline.path, chapterNo, title: checked.value.title ?? title },
        });
        const archiveNote = archivedOutlines.length === 0 ? '' : `；旧章纲已归档到 ${archivedOutlines.join('、')}，不会丢失`;
        return `已保存第 ${chapterNo} 章章纲到 ${savedOutline.path}（契约字段：${fields.join('、')}${checked.notes === '' ? '' : `；补充备注 ${countChars(checked.notes)} 字`}）${archiveNote}。准备写该章时 get_story_context 会自动带出本章契约；正文仍用 write_chapter 保存。`;
      },
    }),

    write_chapter: tool({
      description:
        '写入或覆盖当前绑定作品中长篇的某一章正文。写新章、续写或改章前先用 get_story_context，并按需核对相关设定卡、长期记忆、伏笔、章纲与前文；覆盖已有章节前本轮必须先用 read_document 读过该章正文，其他会话改过会拒绝并提示重读。正文出现新事实或变化时同步更新对应长期记录。保存为 chapters/NNN-标题.md；同章号旧章节文件会被新文件替换，覆盖前如旧稿内容不同会自动留正文快照（可用 list_chapter_snapshots / diff_chapter_snapshot / rollback_chapter）。content 只放本章纯正文，不要章节标题或 Markdown 标题；标题单独传 title，开头重复的标题会自动去掉。可选 memoryUpdates：本章写完后要写入分区长期记忆的事实/状态/未决冲突（section/subject/key?/content，最多 10 条；来源章自动取本章章号），与正文一并保存，不改动正文和旧记忆块；旧记录写错时改用 update_story_memory / delete_story_memory 修正，不要重复追加。',
      inputSchema: z.object({
        chapterNo: z.number().int().min(1).max(9999).describe('章节序号，从 1 开始'),
        title: z.string().min(1).max(60).describe('章节标题（不含“第 N 章”）'),
        content: z.string().describe('本章正文全文，纯文本，不含章节标题'),
        memoryUpdates: z
          .array(
            z.object({
              section: z.enum(['character', 'item', 'timeline', 'foreshadow', 'conflict']).describe('记忆分区'),
              subject: z.string().max(120).describe('对象名，如人物名、物品名、时间线主题'),
              key: z.string().max(80).optional().describe('可选属性名，如「当前状态」「数量」'),
              content: z.string().max(1_000).describe('本章出现的事实/变化'),
            }),
          )
          .max(10)
          .optional()
          .describe('可选：随本章保存的长期记忆更新（来源章自动为本章章号）'),
      }),
      execute: async ({ chapterNo, title, content, memoryUpdates }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        const cleanTitle = title.trim();
        if (cleanTitle === '') throw new ToolRefusalError('章节标题不能为空');
        const body = normalizeChapterBody(content, cleanTitle);
        if (body === '') throw new ToolRefusalError('章节正文不能为空');
        const memoryChecked = normalizeChapterMemoryUpdates(memoryUpdates);
        if (!memoryChecked.ok) throw new ToolRefusalError(memoryChecked.message);
        const id = await workspaceId();
        const existingMemory = memoryChecked.values.length > 0 ? await repo.listMemoryBlocks(id) : [];
        if (existingMemory.length + memoryChecked.values.length > MEMORY_BLOCKS_MAX_PER_WORK) {
          throw new ToolRefusalError(
            `本章附带 ${memoryChecked.values.length} 条长期记忆，会超过每部作品上限 ${MEMORY_BLOCKS_MAX_PER_WORK} 条；请减少或合并`,
          );
        }
        const path = chapterPath(chapterNo, cleanTitle);
        const gate = await checkDocumentWrite(repo, id, observations, path);
        if (!gate.ok) return gate.message;
        const docs = await listDocumentsOf(id);
        const existingChapter = listChapterDocs(docs).filter((item) => item.no === chapterNo);
        // 同章号换了标题时旧稿也会被替换（归档快照后删除）：旧稿同样是“要改的已有文档”，
        // 本轮没读过或读后被改过就不许顶着旧章节写新标题，否则会静默吞掉别的会话的修改。
        for (const old of existingChapter) {
          if (old.doc.path === path) continue;
          const oldGate = await checkDocumentWrite(repo, id, observations, old.doc.path);
          if (!oldGate.ok) return oldGate.message;
        }
        const ledgerRefusal = await newChapterLedgerRefusal(id, chapterNo, docs);
        if (ledgerRefusal !== null) return ledgerRefusal;
        const now = Date.now();
        const archivedSnapshots: ChapterSnapshot[] = [];
        for (const old of existingChapter) {
          if (old.doc.path !== path || old.doc.content !== body) {
            archivedSnapshots.push(
              await createChapterSnapshot(repo, {
                workId: id,
                doc: old.doc,
                reason: '覆盖旧稿前自动快照',
                at: now,
              }),
            );
          }
        }
        const existing = await repo.getDocument(id, path);
        const doc: StoredDocument = {
          workspaceId: id,
          path,
          title: `第 ${chapterNo} 章 ${cleanTitle}`,
          content: body,
          createdAt: existing?.createdAt ?? existingChapter[0]?.doc.createdAt ?? now,
          updatedAt: now,
        };
        const written = await writeDocumentGuarded(repo, id, observations, doc);
        if (!written.ok) return written.message;
        for (const old of existingChapter) {
          if (old.doc.path !== path) await repo.deleteDocument(id, old.doc.path);
        }
        const savedMemories: MemoryBlock[] = [];
        let duplicateMemories = 0;
        for (const update of memoryChecked.values) {
          const duplicate =
            existingMemory.some(
              (block) =>
                block.section === update.section &&
                block.subject === update.subject &&
                (block.key ?? '') === (update.key ?? '') &&
                block.sourceChapter === chapterNo &&
                block.content === update.content,
            ) ||
            savedMemories.some(
              (block) =>
                block.section === update.section &&
                block.subject === update.subject &&
                (block.key ?? '') === (update.key ?? '') &&
                block.content === update.content,
            );
          if (duplicate) {
            duplicateMemories += 1;
            continue;
          }
          const block: MemoryBlock = {
            id: newId('memory'),
            workId: id,
            ...update,
            sourceChapter: chapterNo,
            createdAt: now,
            updatedAt: now,
          };
          await repo.putMemoryBlock(block);
          savedMemories.push(block);
        }
        for (const block of savedMemories) {
          await appendWorkEvent(repo, {
            workId: id,
            type: 'memory_recorded',
            summary: `记录长期记忆 [${MEMORY_SECTION_LABELS[block.section]}] ${block.subject}${block.key === undefined ? '' : ` · ${block.key}`}：${block.content}（来源第 ${block.sourceChapter} 章）`,
            data: {
              memoryId: block.id,
              section: block.section,
              subject: block.subject,
              sourceChapter: block.sourceChapter,
            },
          });
        }
        const snapshotIds = archivedSnapshots.map((snapshot) => snapshot.id);
        await appendWorkEvent(repo, {
          workId: id,
          type: 'chapter_saved',
          summary: `保存第 ${chapterNo} 章《${cleanTitle}》到 ${path}（${countChars(body)} 字）`,
          data: {
            path,
            chapterNo,
            chars: countChars(body),
            snapshotIds: snapshotIds.join(','),
            memoryCount: savedMemories.length,
          },
        });
        const memoryNote =
          savedMemories.length + duplicateMemories === 0
            ? ''
            : `；同时记录 ${savedMemories.length} 条长期记忆${
                savedMemories.length > 0
                  ? `（${[...new Set(savedMemories.map((block) => MEMORY_SECTION_LABELS[block.section]))].join('、')}）`
                  : ''
              }${duplicateMemories > 0 ? `，跳过 ${duplicateMemories} 条重复` : ''}`;
        const snapshotNote =
          snapshotIds.length === 0
            ? ''
            : `；覆盖前的旧稿已自动存为快照 ${snapshotIds.join('、')}（可用 diff_chapter_snapshot 查看差异）`;
        return `已保存第 ${chapterNo} 章《${cleanTitle}》到 ${path}（${countChars(body)} 字）${memoryNote}${snapshotNote}。${await chapterDuplicateNote(repo, id, chapterNo, vector)}`;
      },
    }),

    get_story_context: tool({
      description:
        '汇总当前绑定作品的写作上下文：故事框架/大纲/本章契约、人物、世界观、文风参考、连续性记忆、分区长期记忆（截至已有最新章）、最近章节摘要、上一章结尾，以及结构化设定卡与伏笔看板。写新章、续写、改章或改设定前先调用它；再按需用 list_entities/get_entity、list_story_memory、list_foreshadows、search_work/read_document 补充这一章真正相关的资料，不必每次把所有资料都调一遍。',
      inputSchema: z.object({
        chapterNo: z.number().int().min(1).max(9999).optional().describe('准备写的章节序号；不传则取已有最大章号 + 1'),
      }),
      execute: async ({ chapterNo }) => {
        const id = await workspaceId();
        const [docs, entities, foreshadows, memoryBlocks] = await Promise.all([
          listDocumentsOf(id),
          repo.listEntities(id),
          repo.listForeshadows(id),
          repo.listMemoryBlocks(id),
        ]);
        const sections = [buildStoryContext(docs, chapterNo, memoryBlocks)];
        const latestChapter = latestChapterFromDocuments(docs);
        const entityDigest = renderEntityDigest(entities, undefined, latestChapter > 0 ? latestChapter : undefined);
        if (entityDigest !== '') sections.push(entityDigest);
        const foreshadowDigest = renderForeshadowDigest(foreshadows, latestChapter);
        if (foreshadowDigest !== '') sections.push(foreshadowDigest);
        return sections.join('\n\n');
      },
    }),
  };
}

export type WritingTools = ReturnType<typeof createWritingTools>;
