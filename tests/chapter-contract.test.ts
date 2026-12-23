import { describe, expect, it } from 'vitest';
import {
  findChapterContract,
  parseChapterContract,
  renderChapterContractForPrompt,
  renderChapterOutlineMarkdown,
  validateChapterContractInput,
  type ChapterContract,
} from '../src/core/chapter-contract.js';
import { createWritingTools } from '../src/core/tools.js';
import { buildStoryContext, chapterOutlinePath } from '../src/core/workspace.js';
import type { StoredDocument } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

function outlineDoc(path: string, content: string): StoredDocument {
  return { workspaceId: 'work-1', path, title: path, content, createdAt: 1, updatedAt: 1 };
}

const fullContract: ChapterContract = {
  chapter: 2,
  title: '井边',
  pov: '林青',
  coreEvent: '林青在井边发现账册被涂改',
  conflict: '赵虎盯着账册不放',
  twist: '账册页码与上月不符',
  coolPoint: '林青抓住赵虎的把柄',
  endHook: '身后传来脚步声',
  targetWords: 2_500,
  foreshadows: ['foreshadow-1', 'foreshadow-2'],
};

describe('chapter contract validation, rendering and parsing', () => {
  it('validates required fields and treats optional missing/blank fields as disabled', () => {
    const full = validateChapterContractInput({
      chapterNo: 2,
      title: ' 井边 ',
      coreEvent: ' 林青发现账册被涂改 ',
      pov: ' 林青 ',
      conflict: '',
      twist: '  ',
      coolPoint: '抓住把柄',
      targetWords: 2_500,
      foreshadows: ['foreshadow-1', ' foreshadow-1 ', 'foreshadow-2'],
      notes: '  场景节拍\n- 开场 ',
    });
    expect(full.ok).toBe(true);
    if (full.ok) {
      expect(full.value).toEqual({
        chapter: 2,
        title: '井边',
        pov: '林青',
        coreEvent: '林青发现账册被涂改',
        coolPoint: '抓住把柄',
        targetWords: 2_500,
        foreshadows: ['foreshadow-1', 'foreshadow-2'],
      });
      expect(full.notes).toBe('场景节拍\n- 开场');
    }
    for (const chapterNo of [0, 10_000, 1.5, '2']) {
      const result = validateChapterContractInput({ chapterNo, title: '井边', coreEvent: '发现账册' });
      expect(result.ok).toBe(false);
    }
    expect(validateChapterContractInput({ chapterNo: 2, title: '  ', coreEvent: '事件' }).ok).toBe(false);
    expect(validateChapterContractInput({ chapterNo: 2, title: '井边', coreEvent: ' ' }).ok).toBe(false);
    expect(
      validateChapterContractInput({ chapterNo: 2, title: '井边', coreEvent: '事件', targetWords: 99 }).ok,
    ).toBe(false);
    expect(
      validateChapterContractInput({ chapterNo: 2, title: '井边', coreEvent: '事件', targetWords: 20_001 }).ok,
    ).toBe(false);
    expect(
      validateChapterContractInput({
        chapterNo: 2,
        title: '井边',
        coreEvent: '事件',
        foreshadows: Array.from({ length: 21 }, (_, index) => `f-${index}`),
      }).ok,
    ).toBe(false);
    expect(
      validateChapterContractInput({ chapterNo: 2, title: '井边', coreEvent: '事件', notes: '注'.repeat(4_001) }).ok,
    ).toBe(false);
  });

  it('round-trips a full contract through Markdown and omits disabled optional fields', () => {
    const markdown = renderChapterOutlineMarkdown(fullContract, '## 场景节拍\n\n- 开场：井边\n- 收束：脚步声');
    expect(markdown.startsWith('---\ntype: chapter-outline\n')).toBe(true);
    expect(markdown).toContain('cool_point: 林青抓住赵虎的把柄');
    expect(markdown).toContain('foreshadows: [foreshadow-1, foreshadow-2]');
    expect(markdown).toContain('# 第 2 章 章纲：井边');
    expect(markdown).toContain('- 开场：井边');
    expect(parseChapterContract(markdown)).toEqual({ contract: fullContract, problems: [] });

    const minimal: ChapterContract = { chapter: 3, coreEvent: '林青夜里翻看账册' };
    const minimalMarkdown = renderChapterOutlineMarkdown(minimal);
    expect(minimalMarkdown).not.toContain('cool_point');
    expect(minimalMarkdown).not.toContain('end_hook');
    expect(minimalMarkdown).not.toContain('target_words');
    expect(minimalMarkdown).not.toContain('pov:');
    expect(parseChapterContract(minimalMarkdown)).toEqual({ contract: minimal, problems: [] });
    const prompt = renderChapterContractForPrompt(minimal);
    expect(prompt).toContain('核心事件：林青夜里翻看账册');
    expect(prompt).not.toContain('爽点');
    expect(prompt).not.toContain('章末钩子');
    expect(prompt).not.toContain('POV');
  });

  it('tolerantly parses partial/invalid frontmatter without throwing', () => {
    expect(parseChapterContract('# 没有 frontmatter 的大纲')).toEqual({ contract: {}, problems: [] });
    const parsed = parseChapterContract(
      [
        '---',
        'chapter: abc',
        'title: "带引号的标题"',
        "pov: '林青'",
        'core_event: 事情发生',
        'target_words: 50',
        'cool_point: 爽点保留',
        'foreshadows: [甲, 乙、甲]',
        'unknown_key: 忽略',
        '---',
        '正文不受影响',
      ].join('\n'),
    );
    expect(parsed.contract).toEqual({
      title: '带引号的标题',
      pov: '林青',
      coreEvent: '事情发生',
      coolPoint: '爽点保留',
      foreshadows: ['甲', '乙'],
    });
    expect(parsed.problems).toHaveLength(2);
  });

  it('finds the contract for a chapter by outline path and requires core_event', () => {
    const markdown = renderChapterOutlineMarkdown(fullContract, '- 备注');
    const hit = findChapterContract([outlineDoc('outlines/002-井边.md', markdown)], 2);
    expect(hit?.contract).toEqual(fullContract);
    expect(findChapterContract([outlineDoc('outlines/002-井边.md', markdown)], 3)).toBeNull();
    expect(
      findChapterContract(
        [outlineDoc('outlines/002-井边.md', '---\nchapter: 3\ncore_event: 错章\n---\n')],
        2,
      ),
    ).toBeNull();
    expect(findChapterContract([outlineDoc('outlines/002-井边.md', '---\nchapter: 2\ntitle: 井边\n---\n')], 2)).toBeNull();
    const fallback = findChapterContract([outlineDoc('outlines/004-夜探账房.md', '---\ncore_event: 夜探账房\n---\n')], 4);
    expect(fallback?.contract.title).toBe('夜探账房');
    expect(chapterOutlinePath(4, '夜探账房')).toBe('outlines/004-夜探账房.md');
  });

  it('injects only the matching chapter contract into the story context', () => {
    const minimal: ChapterContract = {
      chapter: 2,
      title: '井边',
      pov: '林青',
      coreEvent: '发现账册被涂改',
      endHook: '身后传来脚步声',
    };
    const docs = [
      outlineDoc('chapters/001-一只碗.md', '# 第 1 章 一只碗\n\n天刚亮。'),
      outlineDoc('outlines/001-一只碗.md', renderChapterOutlineMarkdown({ chapter: 1, coreEvent: '打碎一只碗' })),
      outlineDoc('outlines/002-井边.md', renderChapterOutlineMarkdown(minimal, '## 节拍\n- 井边')),
    ];
    const context = buildStoryContext(docs);
    expect(context).toContain('【准备写】第 2 章');
    expect(context).toContain('【本章契约（第 2 章，来自 outlines/002-井边.md）】');
    expect(context).toContain('核心事件：发现账册被涂改');
    expect(context).toContain('章末钩子：身后传来脚步声');
    expect(context).not.toContain('爽点/回报');
    expect(context).not.toContain('打碎一只碗');
    const otherChapter = buildStoryContext(docs, 3);
    expect(otherChapter).toContain('【准备写】第 3 章');
    expect(otherChapter).not.toContain('【本章契约');
  });
});

describe('save_chapter_outline tool integration', () => {
  async function setup(planModeActive = false) {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const binding = { workspaceId: work.id, ...(planModeActive ? { planModeActive: true } : {}) };
    const tools = createWritingTools(repo, session.id, binding);
    return { repo, work, session, tools };
  }

  async function call(
    toolLike: { execute?: (input: never, options: never) => unknown },
    input: Record<string, unknown>,
  ): Promise<string> {
    const execute = toolLike.execute;
    expect(execute).toBeTypeOf('function');
    return String(await execute!(input as never, { toolCallId: 'call-outline', messages: [] } as never));
  }

  it('saves an outline document, replaces an old outline for the same chapter, and appears in get_story_context', async () => {
    const { repo, work, tools } = await setup();
    await repo.putDocument({
      workspaceId: work.id,
      path: 'chapters/001-一只碗.md',
      title: '第 1 章 一只碗',
      content: '天刚亮，林青挑满了水。',
      createdAt: 1,
      updatedAt: 1,
    });
    const saved = await call(tools.save_chapter_outline as never, {
      chapterNo: 2,
      title: '井边',
      coreEvent: '林青在井边发现账册被涂改',
      pov: '林青',
      conflict: '赵虎盯着账册',
      endHook: '身后传来脚步声',
      targetWords: 2_500,
      foreshadows: ['foreshadow-1'],
      notes: '## 节拍\n\n- 井边发现账册',
    });
    expect(saved).toContain('已保存第 2 章章纲到 outlines/002-井边.md');
    expect(saved).toContain('契约字段：核心事件、POV、冲突/阻碍、章末钩子、目标字数、关联伏笔');
    expect(saved).not.toContain('爽点/回报');
    const doc = (await repo.getDocument(work.id, 'outlines/002-井边.md'))!;
    expect(doc.title).toBe('第 2 章 章纲：井边');
    expect(parseChapterContract(doc.content)).toEqual({
      contract: {
        chapter: 2,
        title: '井边',
        pov: '林青',
        coreEvent: '林青在井边发现账册被涂改',
        conflict: '赵虎盯着账册',
        endHook: '身后传来脚步声',
        targetWords: 2_500,
        foreshadows: ['foreshadow-1'],
      },
      problems: [],
    });
    expect(doc.content).toContain('- 井边发现账册');

    const context = String(await (tools.get_story_context as never as { execute: (a: never, b: never) => unknown }).execute({ chapterNo: 2 } as never, {} as never));
    expect(context).toContain('【本章契约（第 2 章，来自 outlines/002-井边.md）】');
    expect(context).toContain('核心事件：林青在井边发现账册被涂改');
    expect(context).not.toContain('爽点/回报');

    await call(tools.save_chapter_outline as never, {
      chapterNo: 2,
      title: '夜井',
      coreEvent: '林青夜里回到井边',
    });
    expect(await repo.getDocument(work.id, 'outlines/002-井边.md')).toBeNull();
    const docs = await repo.listDocuments(work.id);
    expect(docs.filter((item) => item.path.startsWith('outlines/002-'))).toHaveLength(1);
    expect(docs.some((item) => item.path === 'outlines/002-夜井.md')).toBe(true);
  });

  it('rejects invalid input and plan-mode writes without creating documents', async () => {
    const { repo, work, tools } = await setup();
    const invalid = await call(tools.save_chapter_outline as never, {
      chapterNo: 0,
      title: '井边',
      coreEvent: '事件',
    });
    expect(invalid).toContain('无法保存章纲');
    expect(invalid).toContain('1–9999');
    expect(await repo.listDocuments(work.id)).toHaveLength(0);
    const blank = await call(tools.save_chapter_outline as never, {
      chapterNo: 1,
      title: '井边',
      coreEvent: ' ',
    });
    expect(blank).toContain('核心事件不能为空');
    expect(await repo.listDocuments(work.id)).toHaveLength(0);

    const planned = await setup(true);
    const refused = await call(planned.tools.save_chapter_outline as never, {
      chapterNo: 1,
      title: '井边',
      coreEvent: '事件',
    });
    expect(refused).toContain('计划模式');
    expect(await planned.repo.listDocuments(planned.work.id)).toHaveLength(0);
  });
});
