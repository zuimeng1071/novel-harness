import { tool } from 'ai';
import { z } from 'zod';
import type { HarnessRepository } from './repository.js';
import type { StoredDocument, Work } from './types.js';
import { renderEntityDigest } from './entities.js';
import { latestChapterFromDocuments, renderForeshadowDigest } from './foreshadows.js';
import {
  buildStoryContext,
  chapterPath,
  countChars,
  listChapterDocs,
  normalizeChapterBody,
  normalizeDocumentPath,
  titleFromPath,
} from './workspace.js';

const MAX_READ_CHARS = 24_000;

function clip(text: string, maxChars: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  return `${chars.slice(0, maxChars).join('')}\n……（输出过长，已截断；可用 offset/limit 继续读）`;
}

export const WRITING_TOOL_LABELS: Readonly<Record<string, string>> = {
  list_works: '查看作品列表',
  create_work: '新建作品',
  switch_work: '切换作品',
  list_documents: '查看作品文档',
  read_document: '读取文档',
  write_document: '写入文档',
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
  list_foreshadows: '查看伏笔看板',
  save_foreshadow: '记录伏笔',
  resolve_foreshadow: '回收伏笔',
  load_skill: '加载 Skill',
  read_skill_file: '读取 Skill 资源',
};

/** 一次对话运行期间的可变绑定：工具可新建/切换作品，下一个工具调用立刻生效。 */
export interface WorkspaceBinding {
  workspaceId: string | null;
  /** 计划模式激活时写操作（含新建/切换作品）被拒绝。 */
  planModeActive?: boolean;
}

/**
 * 当前会话可用的写作工具。没有绑定作品时也能看/新建/切换作品；
 * 读写文档前必须先有绑定。全部通过 repository 操作，core 不接触平台 API。
 */
export function createWritingTools(
  repo: HarnessRepository,
  sessionId: string,
  binding: WorkspaceBinding,
) {
  function planModeRefusal(): string | null {
    return binding.planModeActive === true
      ? '无法执行：当前处于计划模式，不能写入或切换作品；请先通过 exit_plan_mode 提交计划并等待作者批准（或 /plan off 退出计划模式）。'
      : null;
  }

  async function workspaceId(): Promise<string> {
    if (binding.workspaceId === null) {
      throw new Error(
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

  async function saveDocument(pathInput: string, content: string): Promise<StoredDocument> {
    const id = await workspaceId();
    const path = normalizeDocumentPath(pathInput);
    if (content.trim() === '') {
      throw new Error('文档内容不能为空');
    }
    const now = Date.now();
    const existing = await repo.getDocument(id, path);
    const document: StoredDocument = {
      workspaceId: id,
      path,
      title: titleFromPath(path),
      content,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await repo.putDocument(document);
    return document;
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
          throw new Error('switch_work 需要提供 workId 或 title');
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
          throw new Error(`找不到那部作品。现有作品：${available}`);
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
        '读取当前绑定作品里的一份 Markdown 文档。可用 offset（起始行，从 1 开始）与 limit（行数）读长文的一段；默认最多读 400 行。',
      inputSchema: z.object({
        path: z.string().describe('文档路径，例如 outline.md、chapters/001-启程.md'),
        offset: z.number().int().min(1).optional().describe('起始行号，从 1 开始，默认 1'),
        limit: z.number().int().min(1).max(800).optional().describe('最多读取多少行，默认 400'),
      }),
      execute: async ({ path: pathInput, offset, limit }) => {
        const id = await workspaceId();
        const path = normalizeDocumentPath(pathInput);
        const doc = await repo.getDocument(id, path);
        if (doc === null) {
          const docs = await listDocumentsOf(id);
          const available = docs.slice(0, 20).map((item) => item.path).join('、');
          throw new Error(`找不到文档 ${path}${available === '' ? '' : `。现有文档：${available}`}`);
        }
        const lines = doc.content.split('\n');
        const startLine = offset ?? 1;
        const lineCount = limit ?? 400;
        const slice = lines.slice(startLine - 1, startLine - 1 + lineCount);
        const body = clip(slice.join('\n'), MAX_READ_CHARS);
        const lastShown = Math.min(lines.length, startLine - 1 + slice.length);
        return `# ${doc.path}（共 ${countChars(doc.content)} 字，${lines.length} 行；显示第 ${Math.min(startLine, lines.length)}–${lastShown} 行）\n${body}`;
      },
    }),

    write_document: tool({
      description:
        '新建或整篇覆盖当前绑定作品的一份 Markdown 文档。用于保存脑洞、框架、大纲、人物/世界观设定、文风样本、章节摘要、连续性笔记、短篇正文等。',
      inputSchema: z.object({
        path: z.string().describe('相对路径且以 .md 结尾，例如 ideas.md、framework.md、bible/characters.md、memory/summary-001.md、stories/标题.md'),
        content: z.string().describe('完整的 Markdown 文本内容（会整篇覆盖原文件）'),
      }),
      execute: async ({ path, content }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        const saved = await saveDocument(path, content);
        return `已保存 ${saved.path}（${countChars(saved.content)} 字，整篇覆盖）。`;
      },
    }),

    write_chapter: tool({
      description:
        '写入或覆盖当前绑定作品中长篇的某一章正文。保存为 chapters/NNN-标题.md；同章号旧章节文件会被新文件替换。content 只放本章纯正文，不要章节标题或 Markdown 标题；标题单独传 title，开头重复的标题会自动去掉。',
      inputSchema: z.object({
        chapterNo: z.number().int().min(1).max(9999).describe('章节序号，从 1 开始'),
        title: z.string().min(1).max(60).describe('章节标题（不含“第 N 章”）'),
        content: z.string().describe('本章正文全文，纯文本，不含章节标题'),
      }),
      execute: async ({ chapterNo, title, content }) => {
        const refusal = planModeRefusal();
        if (refusal !== null) return refusal;
        const cleanTitle = title.trim();
        if (cleanTitle === '') throw new Error('章节标题不能为空');
        const body = normalizeChapterBody(content, cleanTitle);
        if (body === '') throw new Error('章节正文不能为空');
        const id = await workspaceId();
        const path = chapterPath(chapterNo, cleanTitle);
        const docs = await listDocumentsOf(id);
        const existingChapter = listChapterDocs(docs).filter((item) => item.no === chapterNo);
        for (const old of existingChapter) {
          if (old.doc.path !== path) await repo.deleteDocument(id, old.doc.path);
        }
        const now = Date.now();
        const existing = await repo.getDocument(id, path);
        const doc: StoredDocument = {
          workspaceId: id,
          path,
          title: `第 ${chapterNo} 章 ${cleanTitle}`,
          content: body,
          createdAt: existing?.createdAt ?? existingChapter[0]?.doc.createdAt ?? now,
          updatedAt: now,
        };
        await repo.putDocument(doc);
        return `已保存第 ${chapterNo} 章《${cleanTitle}》到 ${path}（${countChars(body)} 字）。`;
      },
    }),

    get_story_context: tool({
      description:
        '汇总当前绑定作品的写作上下文：故事框架/大纲、人物、世界观、文风参考、连续性记忆、最近章节摘要、上一章结尾，以及结构化设定卡与伏笔看板。写新章前、接着写或改章前先调用它。',
      inputSchema: z.object({
        chapterNo: z.number().int().min(1).max(9999).optional().describe('准备写的章节序号；不传则取已有最大章号 + 1'),
      }),
      execute: async ({ chapterNo }) => {
        const id = await workspaceId();
        const [docs, entities, foreshadows] = await Promise.all([
          listDocumentsOf(id),
          repo.listEntities(id),
          repo.listForeshadows(id),
        ]);
        const sections = [buildStoryContext(docs, chapterNo)];
        const entityDigest = renderEntityDigest(entities);
        if (entityDigest !== '') sections.push(entityDigest);
        const foreshadowDigest = renderForeshadowDigest(foreshadows, latestChapterFromDocuments(docs));
        if (foreshadowDigest !== '') sections.push(foreshadowDigest);
        return sections.join('\n\n');
      },
    }),
  };
}

export type WritingTools = ReturnType<typeof createWritingTools>;
