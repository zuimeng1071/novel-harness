import { describe, expect, it } from 'vitest';
import {
  checkChapterFidelity,
  extractEndHook,
  extractNumericFacts,
  FIDELITY_MAX_FACTS,
} from '../src/core/fidelity.js';
import { createWritingTools } from '../src/core/tools.js';
import type { StoredDocument, WorkEntity } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

const hook = '门外忽然传来三声急促的敲门声。';
const original = [
  '天刚亮，林青挑着水桶走到井边。井台边尽是昨夜落下的雨水，石缝里冒着潮气。',
  '他从怀里摸出10颗筑基丹，数了两遍，又放回去。丹药的苦香在舌尖停了一瞬，远处传来打更声。',
  hook,
].join('\n\n');

function sameLengthRevision(text: string): string {
  return text
    .replace('天刚亮', '天色亮')
    .replace('走到井边', '赶到井边')
    .replace('摸出', '掏出')
    .replace('数了两遍', '点了两遍')
    .replace('远处传来打更声', '远处响起打更声');
}

async function call(
  toolLike: { execute?: (input: never, options: never) => unknown },
  input: Record<string, unknown>,
): Promise<string> {
  const execute = toolLike.execute;
  expect(execute).toBeTypeOf('function');
  return String(await execute!(input as never, { toolCallId: 'call-fidelity', messages: [] } as never));
}

describe('fidelity pure checks', () => {
  it('extracts numeric facts canonically and end hooks from the final paragraph', () => {
    expect(extractNumericFacts('1,000 与 10.0 和 10；还有 10 次')).toEqual({ '1000': 1, '10': 3 });
    expect(extractEndHook(`第一段\n\n${hook}\n\n`)).toBe(hook);
    expect(extractEndHook(`甲\r\n\r\n乙 丙\r\n`)).toBe('乙 丙');
    expect(extractEndHook('')).toBe('');
    const longTail = `${'甲'.repeat(200)}尾部钩子`;
    expect(Array.from(extractEndHook(longTail)).length).toBe(160);
    expect(extractEndHook(longTail).endsWith('尾部钩子')).toBe(true);
  });

  it('passes a same-length rewrite preserving numbers, names and the end hook', () => {
    const revised = sameLengthRevision(original);
    expect(revised).not.toBe(original);
    const result = checkChapterFidelity({
      original,
      revised,
      protectedTerms: ['林青', '阿青', '未出场的人'],
      facts: ['林青', '10颗筑基丹'],
    });
    expect(result.ok).toBe(true);
    expect(result.ratio).toBe(1);
    expect(result.endHook.preserved).toBe(true);
    expect(result.endHook.original).toBe(hook);
    expect(result.facts.originalNumbers).toEqual({ '10': 1 });
    expect(result.facts.missingNumbers).toEqual([]);
    expect(result.facts.addedNumbers).toEqual([]);
    expect(result.facts.missingProtectedTerms).toEqual([]);
    expect(result.facts.missingRequiredFacts).toEqual([]);
    expect(result.violations).toEqual([]);
  });

  it('rejects out-of-range word ratios and reports both directions', () => {
    const base = `${'甲'.repeat(300)}\n\n门外传来脚步声。`;
    const short = `${'甲'.repeat(285)}\n\n门外传来脚步声。`;
    const long = `${'甲'.repeat(320)}\n\n门外传来脚步声。`;
    const near = `${'甲'.repeat(291)}\n\n门外传来脚步声。`;
    const tooShort = checkChapterFidelity({ original: base, revised: short });
    expect(tooShort.ok).toBe(false);
    expect(tooShort.violations.map((item) => item.code)).toEqual(['word_count']);
    expect(tooShort.violations[0]!.message).toContain('95.16%');
    const tooLong = checkChapterFidelity({ original: base, revised: long });
    expect(tooLong.violations.map((item) => item.code)).toEqual(['word_count']);
    const accepted = checkChapterFidelity({ original: base, revised: near });
    expect(accepted.ok).toBe(true);
    expect(accepted.ratio).toBeCloseTo(301 / 310, 5);
  });

  it('freezes numeric facts, protected terms and explicitly required facts', () => {
    const changedNumber = checkChapterFidelity({
      original,
      revised: original.replace('10颗', '12颗'),
    });
    expect(changedNumber.ok).toBe(false);
    expect(changedNumber.violations.map((item) => item.code)).toEqual(['numeric_facts']);
    expect(changedNumber.facts.missingNumbers).toEqual(['10']);
    expect(changedNumber.facts.addedNumbers).toEqual(['12']);
    expect(changedNumber.violations[0]!.message).toContain('原稿数字 10 出现 1 次，改稿只有 0 次');
    expect(changedNumber.violations[0]!.message).toContain('改稿新增原稿没有的数字 12');

    const renamed = checkChapterFidelity({
      original,
      revised: original.replace('林青', '少年'),
      protectedTerms: ['林青', '阿青'],
    });
    expect(renamed.violations.map((item) => item.code)).toEqual(['protected_terms']);
    expect(renamed.facts.missingProtectedTerms).toEqual(['林青']);
    expect(renamed.violations[0]!.message).toContain('「林青」');

    const missingFact = checkChapterFidelity({
      original,
      revised: original.replace('石缝里冒着潮气', '石缝里透着潮气'),
      facts: ['石缝里冒着潮气', '左眉有旧疤'],
    });
    expect(missingFact.violations.map((item) => item.code)).toEqual(['required_facts']);
    expect(missingFact.facts.missingRequiredFacts).toEqual(['石缝里冒着潮气', '左眉有旧疤']);
    const withFact = checkChapterFidelity({
      original: `${'甲'.repeat(50)}。\n\n门外传来脚步声。`,
      revised: `${'甲'.repeat(44)}左眉有旧疤。\n\n门外传来脚步声。`,
      facts: ['左眉有旧疤'],
    });
    expect(withFact.ok).toBe(true);
  });

  it('requires exact end-hook preservation, reports all violations in order and handles empty input', () => {
    const changedHook = checkChapterFidelity({
      original,
      revised: original.replace(hook, '门外忽然传来两声急促的敲门声。'),
    });
    expect(changedHook.violations.map((item) => item.code)).toEqual(['end_hook']);
    expect(changedHook.endHook.preserved).toBe(false);
    expect(changedHook.violations[0]!.message).toContain('章末钩子未逐字保持');
    expect(checkChapterFidelity({ original: original.replace(/\n/g, '\r\n'), revised: original }).ok).toBe(true);

    const all = checkChapterFidelity({
      original,
      revised: '少年取出12颗筑基丹。\n\n门外传来两声敲门声。',
      protectedTerms: ['林青'],
      facts: ['左眉有旧疤'],
    });
    expect(all.violations.map((item) => item.code)).toEqual([
      'word_count',
      'numeric_facts',
      'protected_terms',
      'required_facts',
      'end_hook',
    ]);
    expect(checkChapterFidelity({ original: '', revised: '有字' }).violations.map((item) => item.code)).toContain(
      'original_empty',
    );
    expect(checkChapterFidelity({ original: '有字', revised: '   ' }).violations.map((item) => item.code)).toContain(
      'empty_revised',
    );
    expect(checkChapterFidelity({ original: '', revised: '' }).violations.map((item) => item.code)).toEqual([
      'original_empty',
      'empty_revised',
    ]);
  });
});

describe('apply_deai_rewrite gate', () => {
  async function setup(planModeActive = false) {
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '长夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const doc: StoredDocument = {
      workspaceId: work.id,
      path: 'chapters/001-井边.md',
      title: '第 1 章 井边',
      content: original,
      createdAt: 100,
      updatedAt: 100,
    };
    await repo.putDocument(doc);
    const lin: WorkEntity = {
      id: 'entity-lin',
      workId: work.id,
      kind: 'character',
      name: '林青',
      aliases: ['阿青'],
      summary: '杂役房少年',
      details: '左眉有旧疤',
      createdAt: 1,
      updatedAt: 1,
    };
    await repo.putEntity(lin);
    const tools = createWritingTools(repo, session.id, {
      workspaceId: work.id,
      ...(planModeActive ? { planModeActive: true } : {}),
    });
    return { repo, work, session, tools };
  }

  it('applies a valid rewrite only after checks pass, snapshots the original and logs the event', async () => {
    const { repo, work, tools } = await setup();
    await call(tools.read_document as never, { path: 'chapters/001-井边.md' });
    const revised = sameLengthRevision(original);
    const result = await call(tools.apply_deai_rewrite as never, {
      chapterNo: 1,
      content: revised,
      facts: ['林青', '10颗筑基丹'],
    });
    expect(result).toContain('已应用去 AI 味改写第 1 章《井边》');
    expect(result).toContain('数字事实 1 处一致');
    expect(result).toContain('指定事实 2 项逐字保留');
    expect(result).toContain('章末钩子保持不变');
    const snapshotId = /快照 (snapshot-[a-z0-9-]+)/.exec(result)?.[1];
    expect(snapshotId).toBeDefined();
    expect((await repo.getDocument(work.id, 'chapters/001-井边.md'))!.content).toBe(revised);
    const snapshots = await repo.listChapterSnapshots(work.id);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({
      id: snapshotId,
      content: original,
      reason: '去 AI 味改写前自动快照',
      path: 'chapters/001-井边.md',
    });
    const events = await repo.listWorkEvents(work.id);
    expect(events.map((item) => item.type)).toEqual(['chapter_snapshot', 'deai_rewrite_applied']);
    expect(events[1]!.data).toMatchObject({ snapshotId, path: 'chapters/001-井边.md', chapterNo: 1 });
    expect(await call(tools.list_work_events as never, { limit: 10 })).toContain('[应用去AI味改写]');
    const diff = await call(tools.diff_chapter_snapshot as never, { snapshotId: snapshotId! });
    expect(diff).toContain('-天刚亮，林青挑着水桶走到井边。');
    expect(diff).toContain('+天色亮，林青挑着水桶赶到井边。');
    const same = await call(tools.apply_deai_rewrite as never, { chapterNo: 1, content: revised });
    expect(same).toContain('与原稿完全一致，未修改正文');
    expect(await repo.listChapterSnapshots(work.id)).toHaveLength(1);

    const rolledBack = await call(tools.rollback_chapter as never, { snapshotId: snapshotId! });
    expect(rolledBack).toContain('已回滚 chapters/001-井边.md');
    expect((await repo.getDocument(work.id, 'chapters/001-井边.md'))!.content).toBe(original);
  });

  it('keeps the original untouched and logs a rejection when any fidelity check fails', async () => {
    const { repo, work, tools } = await setup();
    await call(tools.read_document as never, { path: 'chapters/001-井边.md' });
    const bad = original
      .replace('10颗', '12颗')
      .replace('林青', '少年')
      .replace(hook, '门外忽然传来两声急促的敲门声。');
    const result = await call(tools.apply_deai_rewrite as never, {
      chapterNo: 1,
      content: bad,
      facts: ['左眉有旧疤'],
    });
    expect(result).toContain('改写未应用：保真校验未通过');
    expect(result).toContain('保持不变，未写正文、未留快照');
    expect(result).toContain('数字事实不一致');
    expect(result).toContain('受保护称谓在改稿中丢失： 「林青」'.replace('： ', '：'));
    expect(result).toContain('指定必须保留的事实缺失');
    expect(result).toContain('章末钩子未逐字保持');
    expect((await repo.getDocument(work.id, 'chapters/001-井边.md'))!.content).toBe(original);
    expect(await repo.listChapterSnapshots(work.id)).toEqual([]);
    const events = await repo.listWorkEvents(work.id);
    expect(events.map((item) => item.type)).toEqual(['deai_rewrite_rejected']);
    expect(await call(tools.list_work_events as never, { limit: 10 })).toContain('[拒绝去AI味改写]');

    const shortFail = await call(tools.apply_deai_rewrite as never, {
      chapterNo: 1,
      content: '太短。',
    });
    expect(shortFail).toContain('字数比例');
    expect((await repo.getDocument(work.id, 'chapters/001-井边.md'))!.content).toBe(original);
    expect(await repo.listChapterSnapshots(work.id)).toEqual([]);
  });

  it('validates arguments, plan mode and missing chapters without writing', async () => {
    const { repo, work, tools } = await setup();
    expect(await call(tools.apply_deai_rewrite as never, { chapterNo: 99, content: '正文' })).toContain(
      '找不到第 99 章的正文文档',
    );
    expect(await call(tools.apply_deai_rewrite as never, { chapterNo: 1, content: '   ' })).toContain(
      '修订正文不能为空',
    );
    expect(
      await call(tools.apply_deai_rewrite as never, {
        chapterNo: 1,
        content: original,
        facts: Array.from({ length: FIDELITY_MAX_FACTS + 1 }, () => '事实'),
      }),
    ).toContain(`facts 最多 ${FIDELITY_MAX_FACTS} 项`);
    expect(
      await call(tools.apply_deai_rewrite as never, { chapterNo: 1, content: original, facts: 'bad' }),
    ).toContain('facts 需为字符串数组');
    expect((await repo.getDocument(work.id, 'chapters/001-井边.md'))!.content).toBe(original);
    expect(await repo.listChapterSnapshots(work.id)).toEqual([]);
    expect(await repo.listWorkEvents(work.id)).toEqual([]);

    const planned = createWritingTools(repo, (await repo.listSessions())[0]!.id, {
      workspaceId: work.id,
      planModeActive: true,
    });
    expect(
      await call(planned.apply_deai_rewrite as never, { chapterNo: 1, content: original }),
    ).toContain('计划模式');
    expect((await repo.getDocument(work.id, 'chapters/001-井边.md'))!.content).toBe(original);
    expect(await repo.listWorkEvents(work.id)).toEqual([]);
  });
});
