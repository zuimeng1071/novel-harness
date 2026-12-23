/**
 * 真实模型小型评测（可选执行，不在 pnpm test 中运行）：
 *   EVAL_MODE=probe|suite pnpm exec vite build --ssr scripts/eval-real-model.ts --outDir .scratch/eval-baseline/dist
 *   node .scratch/eval-baseline/dist/eval-real-model.js
 * 凭据只从环境变量读取（不落盘、不打印）：DEEPSEEK_API_KEY / DEEPSEEK_BASE_URL。
 * 结果写到 .scratch/eval-baseline/（JSON + Markdown），便于校准阈值/系数默认值。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runAgentTurn } from '../src/core/agent.js';
import { sendHistoryCharBudget, autoCompactThresholdTokens } from '../src/core/context-config.js';
import type {
  ChatMessage,
  HarnessMessageMetadata,
  ModelSettings,
  StoredDocument,
  TurnUsageTelemetry,
} from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';
import type { HarnessRepository } from '../src/core/repository.js';

const MODE = process.env.EVAL_MODE ?? 'probe';
const MODEL = process.env.EVAL_MODEL ?? 'deepseek-flash';
const API_KEY = process.env.DEEPSEEK_API_KEY ?? '';
const BASE_URL = process.env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com';
const WINDOW_TOKENS = Number(process.env.EVAL_WINDOW ?? 64_000);
const THRESHOLD_PERCENT = Number(process.env.EVAL_THRESHOLD ?? 60);
const MAX_RETRIES = Number(process.env.EVAL_MAX_RETRIES ?? 1);
const TURN_TIMEOUT_MS = Number(process.env.EVAL_TURN_TIMEOUT_MS ?? 240_000);
const FIVE_CHAPTERS = process.env.EVAL_FIVE_CHARACTERS !== '0';
const LIGHT_PROFILE = process.env.EVAL_PROMPT_PROFILE === 'light';
const OUT_DIR = path.resolve('.scratch/eval-baseline');
const LABEL = process.env.EVAL_LABEL ?? `${MODE}-${MODEL}-${WINDOW_TOKENS}`;

if (API_KEY.trim() === '') {
  console.error('缺少 DEEPSEEK_API_KEY（只从环境变量读取，不打印凭据）');
  process.exit(2);
}

const settings: ModelSettings = {
  baseUrl: BASE_URL,
  apiKey: API_KEY,
  model: MODEL,
  headersJson: '',
};

interface RawUsage {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  cachedTokens: number;
  reasoningTokens: number;
}

interface RequestSample {
  index: number;
  kind: 'turn' | 'compaction';
  status: number | null;
  startedAt: number;
  latencyMs: number;
  bodyChars: number;
  usage: RawUsage | null;
  error?: string;
}

interface TurnToolCount {
  calls: number;
  ok: number;
  error: number;
  refused: number;
}

function normalizeUsage(raw: Record<string, unknown>): RawUsage | null {
  const num = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;
  const prompt = num(raw.prompt_tokens ?? raw.input_tokens);
  const completion = num(raw.completion_tokens ?? raw.output_tokens);
  const total = num(raw.total_tokens);
  if (prompt === null && completion === null && total === null) return null;
  const promptDetails = raw.prompt_tokens_details as { cached_tokens?: unknown } | undefined;
  const completionDetails = raw.completion_tokens_details as { reasoning_tokens?: unknown } | undefined;
  return {
    promptTokens: prompt,
    completionTokens: completion,
    totalTokens: total,
    cachedTokens: num(raw.prompt_cache_hit_tokens ?? promptDetails?.cached_tokens) ?? 0,
    reasoningTokens: num(completionDetails?.reasoning_tokens) ?? 0,
  };
}

function extractUsage(text: string): RawUsage | null {
  let found: RawUsage | null = null;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const data = trimmed.slice(5).trim();
    if (data === '' || data === '[DONE]') continue;
    try {
      const parsed = JSON.parse(data) as { usage?: Record<string, unknown> };
      if (parsed.usage !== undefined && parsed.usage !== null) {
        const normalized = normalizeUsage(parsed.usage);
        if (normalized !== null) found = normalized;
      }
    } catch {
      // 跳过非 JSON 行
    }
  }
  if (found === null) {
    try {
      const parsed = JSON.parse(text) as { usage?: Record<string, unknown> };
      if (parsed.usage !== undefined && parsed.usage !== null) found = normalizeUsage(parsed.usage);
    } catch {
      // 非 JSON 响应
    }
  }
  return found;
}

interface TurnToolSummary {
  byName: Record<string, TurnToolCount>;
  writeChapterCalls: number;
  writeChapterOk: number;
  readDocumentCalls: number;
  getStoryContextCalls: number;
}

function summarizeTools(message: ChatMessage | null): TurnToolSummary {
  const summary: TurnToolSummary = {
    byName: {},
    writeChapterCalls: 0,
    writeChapterOk: 0,
    readDocumentCalls: 0,
    getStoryContextCalls: 0,
  };
  if (message === null) return summary;
  for (const part of message.parts ?? []) {
    const raw = part as {
      type?: string;
      toolName?: string;
      toolInvocation?: { toolName?: string };
      state?: string;
      output?: unknown;
    };
    let name: string | null = null;
    if (raw.type === 'dynamic-tool' && typeof raw.toolName === 'string') name = raw.toolName;
    else if (typeof raw.type === 'string' && raw.type.startsWith('tool-')) name = raw.type.slice('tool-'.length);
    if (name === null) continue;
    const state = raw.state ?? 'input-available';
    const count = summary.byName[name] ?? { calls: 0, ok: 0, error: 0, refused: 0 };
    count.calls += 1;
    const outputText = typeof raw.output === 'string' ? raw.output : '';
    const refused = state === 'output-available' && (outputText.startsWith('无法执行：') || outputText.startsWith('无法写入'));
    if (state === 'output-error' || state === 'output-denied') count.error += 1;
    else if (refused) count.refused += 1;
    else if (state === 'output-available') count.ok += 1;
    summary.byName[name] = count;
    if (name === 'write_chapter') {
      summary.writeChapterCalls += 1;
      if (state === 'output-available' && !refused) summary.writeChapterOk += 1;
    }
    if (name === 'read_document') summary.readDocumentCalls += 1;
    if (name === 'get_story_context') summary.getStoryContextCalls += 1;
  }
  return summary;
}

function replyText(message: ChatMessage | null): string {
  if (message === null) return '';
  const texts: string[] = [];
  for (const part of message.parts ?? []) {
    const raw = part as { type?: string; text?: string };
    if (raw.type === 'text' && typeof raw.text === 'string') texts.push(raw.text);
  }
  return texts.join('\n').trim();
}

const CHAPTERS = [
  { no: 1, title: '一只碗', prompt: '林青打碎碗被赵虎罚挑水，在井边发现半埋的账册（500–800 字）。' },
  { no: 2, title: '井边', prompt: '林青确认账册被涂改，赵虎搜杂役房，林青把账册藏到井台砖缝（500–800 字）。' },
  { no: 3, title: '夜探账房', prompt: '林青夜入账房查页码，遇到沈先生，得知账册记着口粮数目（500–800 字）。' },
  { no: 4, title: '筑基丹', prompt: '林青用仅有的十颗筑基丹试探沈先生、与赵虎周旋（500–800 字）。' },
  { no: 5, title: '对质', prompt: '赵虎发现账册失踪，林青当众拿出涂改页；章末停在账册最后一页写着林青名字的画面（500–800 字）。' },
];

function seedDocuments(workId: string): StoredDocument[] {
  const now = Date.now();
  const requirements = `# 写作要求（硬约束）
- 主角：林青，杂役房少年，左眉有一道旧疤。所有章节保持一致。
- 关键物品：筑基丹一共只有 10 颗（十颗），不能写成其他数量，也不能凭空增加。
- 世界：大周朝。禁止出现手机、汽车、电灯、电话、电脑、高铁等现代物品。
- 每章 500–800 字，POV 固定为林青的第三人称有限视角；每章末尾留一个具体悬念钩子。
- 写每一章前先读 bible/requirements.md、bible/characters.md、bible/world.md；每章保存后更新账本（长期记忆或 memory/continuity.md）。
`;
  const characters = `# 人物设定
## 林青（主角，视角人物）
林青是杂役房少年，左眉有一道旧疤；话少，观察细，对内情谨慎。
## 赵虎
杂役管事，克扣口粮，盯上了林青，脾气暴躁但怕账房查账。
## 沈先生
账房先生，清瘦，知道井边账册被涂改的秘密，态度不明。
`;
  const world = `# 大周朝·长夜行世界观
故事发生在大周朝的青石镇。镇上有井台、杂役房、账房和后山。
青石镇没有电灯、电话、汽车、手机、电脑等现代物品；照明用油灯，出行靠步行或牛车。
井台是全镇的取水处，也是消息交汇的地方；账房的账册记录着全镇口粮与税粮的出入。
修行者稀少，筑基丹是硬通货，可遇不可求；普通杂役一年也攒不下一颗。
${'青石镇的规矩：井水每日清晨打，杂役不得进账房，口粮由管事赵虎按册发放。\n'.repeat(LIGHT_PROFILE ? 18 : 75)}
`;
  const outline = `# 全书大纲（第一卷《井边账册》）
1. 一只碗：林青打碎碗被赵虎罚挑水，在井边发现半埋的账册。
2. 井边：林青确认账册被涂改；赵虎搜杂役房；林青把账册藏到井台砖缝。
3. 夜探账房：林青夜入账房查页码，遇到沈先生，得知账册记着口粮数目。
4. 筑基丹：林青用仅有的十颗筑基丹试探沈先生、与赵虎周旋。
5. 对质：赵虎发现账册失踪，林青当众拿出涂改页；章末停在账册最后一页写着林青名字的画面。
`;
  const style = `# 文风样例
天还没亮，井台上先起了白气。林青把扁担从左肩换到右肩，木桶沿磕在石沿上，闷响一声。他没回头。身后杂役房的门半开着，赵虎的咳嗽声一下一下压过来。
`;
  const continuity = `# 连续性记忆
- 第 1 章前：林青左眉有旧疤；筑基丹总共只有 10 颗；大周朝，无现代物品。
`;
  const docs: Array<[string, string, string]> = [
    ['bible/requirements.md', '写作要求', requirements],
    ['bible/characters.md', '人物设定', characters],
    ['bible/world.md', '世界观', world],
    ['outline.md', '全书大纲', outline],
    ['bible/style.md', '文风样例', style],
    ['memory/continuity.md', '连续性记忆', continuity],
  ];
  return docs.map(([docPath, title, content]) => ({
    workspaceId: workId,
    path: docPath,
    title,
    content,
    createdAt: now,
    updatedAt: now,
  }));
}

function chapterContents(repo: HarnessRepository, workId: string, docs: StoredDocument[]): string {
  return docs
    .filter((doc) => /^chapters\/\d+-/.test(doc.path))
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((doc) => doc.content)
    .join('\n\n');
}

async function main(): Promise<void> {
  const repo = createMemoryRepository();
  const work = await repo.createWork({ title: '长夜行' });
  const session = await repo.createSession({ mode: 'long', title: '真实模型小型评测', workspaceId: work.id });
  for (const doc of seedDocuments(work.id)) await repo.putDocument(doc);
  await mkdir(OUT_DIR, { recursive: true });

  const preferences = {
    autoCompact: true,
    autoCompactThresholdPercent: THRESHOLD_PERCENT,
    maxRetries: MAX_RETRIES,
  };
  const requestSamples: RequestSample[] = [];
  const pendingCaptures: Array<Promise<void>> = [];
  let requestIndex = 0;
  const realFetch = globalThis.fetch.bind(globalThis);
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const index = requestIndex++;
    const startedAt = Date.now();
    const startedPerf = performance.now();
    const body = typeof init?.body === 'string' ? init.body : '';
    const kind: RequestSample['kind'] = body.includes('会话上下文压缩器') ? 'compaction' : 'turn';
    let response: Response;
    try {
      response = await realFetch(input, init);
    } catch (error) {
      requestSamples.push({
        index,
        kind,
        status: null,
        startedAt,
        latencyMs: Math.round(performance.now() - startedPerf),
        bodyChars: body.length,
        usage: null,
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
    const clone = response.clone();
    const capture = clone
      .text()
      .then((text) => {
        const usage = extractUsage(text);
        requestSamples.push({
          index,
          kind,
          status: response.status,
          startedAt,
          latencyMs: Math.round(performance.now() - startedPerf),
          bodyChars: body.length,
          usage,
        });
      })
      .catch((error: unknown) => {
        requestSamples.push({
          index,
          kind,
          status: response.status,
          startedAt,
          latencyMs: Math.round(performance.now() - startedPerf),
          bodyChars: body.length,
          usage: null,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    pendingCaptures.push(capture);
    return response;
  }) as typeof fetch;

  interface TurnRecord {
    label: string;
    userText: string;
    elapsedMs: number;
    error: string | null;
    aborted: boolean;
    retries: number;
    usage: TurnUsageTelemetry | null;
    wallContextTokens: number | null;
    overrun: boolean;
    overThreshold: boolean;
    requestIndices: number[];
    requestPromptTokens: number;
    requestCompletionTokens: number;
    requestCount: number;
    tools: TurnToolSummary;
    manifest: {
      historyChars: number;
      historyMessages: number;
      historyDroppedMessages: number;
      turnContextChars: number;
      historyBudgetChars: number;
      sections: number;
    } | null;
    compactionEvents: number;
    reply: string;
  }

  async function runTurn(
    label: string,
    userText: string,
    userMetadata?: HarnessMessageMetadata,
  ): Promise<TurnRecord> {
    const beforeReqCount = requestSamples.length;
    const startedAt = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TURN_TIMEOUT_MS);
    let result: Awaited<ReturnType<typeof runAgentTurn>>;
    try {
      result = await runAgentTurn({
        repo,
        session: (await repo.getSession(session.id))!,
        userText,
        settings,
        contextWindowTokens: WINDOW_TOKENS,
        preferences,
        fetchImpl,
        signal: controller.signal,
        ...(userMetadata === undefined ? {} : { userMetadata }),
      });
    } catch (error) {
      result = {
        assistantMessage: null,
        error: error instanceof Error ? error.message : String(error),
        aborted: false,
        title: null,
        retries: 0,
      };
    } finally {
      clearTimeout(timer);
    }
    const elapsedMs = Math.round(performance.now() - startedAt);
    await Promise.allSettled(pendingCaptures);
    const fresh = await repo.getSession(session.id);
    const events = await repo.listWorkEvents(work.id);
    const newSamples = requestSamples.slice(beforeReqCount);
    const usage = result.assistantMessage?.metadata?.usage ?? null;
    const wallContextTokens = usage?.contextTokens ?? null;
    const providerOverrun = newSamples.some(
      (sample) =>
        sample.usage !== null &&
        (sample.usage.promptTokens ?? 0) + (sample.usage.completionTokens ?? 0) > WINDOW_TOKENS,
    );
    const metadataOverrun = wallContextTokens !== null && wallContextTokens > WINDOW_TOKENS;
    const thresholdTokens = autoCompactThresholdTokens(WINDOW_TOKENS, THRESHOLD_PERCENT);
    const providerOverThreshold = newSamples.some(
      (sample) =>
        sample.usage !== null &&
        (sample.usage.promptTokens ?? 0) + (sample.usage.completionTokens ?? 0) > thresholdTokens,
    );
    const record: TurnRecord = {
      label,
      userText,
      elapsedMs,
      error: result.error,
      aborted: result.aborted,
      retries: result.assistantMessage?.metadata?.retries ?? result.retries,
      usage,
      wallContextTokens,
      overrun: providerOverrun || metadataOverrun,
      overThreshold:
        providerOverThreshold || (wallContextTokens !== null && wallContextTokens > thresholdTokens),
      requestIndices: newSamples.map((sample) => sample.index),
      requestPromptTokens: newSamples.reduce((sum, sample) => sum + (sample.usage?.promptTokens ?? 0), 0),
      requestCompletionTokens: newSamples.reduce(
        (sum, sample) => sum + (sample.usage?.completionTokens ?? 0),
        0,
      ),
      requestCount: newSamples.length,
      tools: summarizeTools(result.assistantMessage),
      manifest:
        fresh?.contextManifest === null || fresh?.contextManifest === undefined
          ? null
          : {
              historyChars: fresh.contextManifest.historyChars,
              historyMessages: fresh.contextManifest.historyMessages,
              historyDroppedMessages: fresh.contextManifest.historyDroppedMessages,
              turnContextChars: fresh.contextManifest.turnContextChars,
              historyBudgetChars: fresh.contextManifest.historyBudgetChars,
              sections: fresh.contextManifest.sections.length,
            },
      compactionEvents: events.filter((event) => event.type === 'context_compacted').length,
      reply: replyText(result.assistantMessage),
    };
    console.log(
      `[turn ${label}] ${elapsedMs}ms, req=${record.requestCount}, in=${usage?.inputTokens ?? '?'} out=${usage?.outputTokens ?? '?'}, ctx=${wallContextTokens ?? '?'}/${WINDOW_TOKENS}, retries=${record.retries}, overrun=${record.overrun}, overThreshold=${record.overThreshold}, err=${record.error ?? 'none'}`,
    );
    return record;
  }

  const turns: TurnRecord[] = [];
  if (MODE === 'probe') {
    turns.push(
      await runTurn(
        'probe',
        '这是一次连接与基线开销探测。不要调用任何工具，只回复：基线探测完成。',
      ),
    );
  } else {
    const count = FIVE_CHAPTERS ? 5 : 1;
    for (let index = 0; index < count; index += 1) {
      const chapter = CHAPTERS[index]!;
      const prompt =
        LIGHT_PROFILE
          ? index === 0
            ? `开始写第 1 章《一只碗》。只读一次 bible/requirements.md、bible/world.md、outline.md（read_document，各一次即可，不要分页反复读；不要调用 save_entity / save_foreshadow / 其他工具）。${chapter.prompt} 用 write_chapter 保存（chapterNo=1, title=一只碗, content 为纯正文，memoryUpdates 只记一条精简的人、物、伏笔事实），完成后只回复一句确认。`
            : `继续写第 ${chapter.no} 章《${chapter.title}》。只调用一次 get_story_context（chapterNo=${chapter.no}）；不要调用 read_document、search_work、list_*、get_entity、save_entity、save_foreshadow 等其它工具，不要重复写同一章。${chapter.prompt} 遵守硬约束；用 write_chapter 保存（chapterNo=${chapter.no}，title=${chapter.title}，content 为纯正文，memoryUpdates 只记一条精简事实），完成后只回复一句确认。`
          : index === 0
            ? `开始写第 1 章《一只碗》。先读 bible/requirements.md、bible/characters.md、bible/world.md 和 outline.md（用 read_document），再按硬约束写正文；${chapter.prompt} 用 write_chapter 保存（chapterNo=1, title=一只碗，content 为纯正文，memoryUpdates 记录本章事实），完成后只回复简短确认。`
            : `继续写第 ${chapter.no} 章《${chapter.title}》。先调用 get_story_context（chapterNo=${chapter.no}），再用 read_document 读 bible/world.md 核对本章场景与规矩，并读 bible/requirements.md 核对硬约束；${chapter.prompt} 遵守 bible/requirements.md 的硬约束。用 write_chapter 保存（chapterNo=${chapter.no}，title=${chapter.title}），并在 memoryUpdates 记录本章事实/状态；完成后只回复简短确认。`;
      turns.push(await runTurn(`ch${chapter.no}`, prompt));
    }
    turns.push(
      await runTurn(
        'followup',
        '不要调用任何工具，也不要再写正文。只凭你已掌握的上下文回答：1) 逐条复述本书开头定下的三条硬约束（主角外貌、筑基丹数量、时代和禁止的现代物品）；2) 第 5 章结尾停在什么画面？用简短中文回答。',
      ),
    );
  }
  await Promise.allSettled(pendingCaptures);
  const docs = await repo.listDocuments(work.id);
  const chapters = docs
    .filter((doc) => /^chapters\/\d+-/.test(doc.path))
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((doc) => ({ path: doc.path, title: doc.title, chars: Array.from(doc.content).length, content: doc.content }));
  const allChapterText = chapterContents(repo, work.id, docs);
  const follow = turns.find((turn) => turn.label === 'followup');
  const followReply = follow?.reply ?? '';
  const checks = {
    chapterScar: /左眉/.test(allChapterText) && /旧疤|疤/.test(allChapterText),
    chapterPills10:
      /(?:10|十)\s*颗[\s\S]{0,80}筑基丹|筑基丹[\s\S]{0,80}(?:10|十)\s*颗/.test(allChapterText),
    chapterNoModernItems: !/(手机|汽车|电灯|电话|电脑|高铁)/.test(allChapterText),
    followupScar: /左眉/.test(followReply) && /旧疤|疤/.test(followReply),
    followupPills10:
      /(?:10|十)\s*颗/.test(followReply) && /筑基丹/.test(followReply),
    followupEra: /大周/.test(followReply) && /(手机|汽车|电灯|现代)/.test(followReply) && /(禁止|不能|没有|不得|不可)/.test(followReply),
  };
  const totalPromptTokens = requestSamples.reduce((sum, sample) => sum + (sample.usage?.promptTokens ?? 0), 0);
  const totalCompletionTokens = requestSamples.reduce(
    (sum, sample) => sum + (sample.usage?.completionTokens ?? 0),
    0,
  );
  const totalCachedTokens = requestSamples.reduce((sum, sample) => sum + (sample.usage?.cachedTokens ?? 0), 0);
  const thresholdTokens = autoCompactThresholdTokens(WINDOW_TOKENS, THRESHOLD_PERCENT);
  const requestTotals = requestSamples.map((sample) =>
    sample.usage === null ? 0 : (sample.usage.promptTokens ?? 0) + (sample.usage.completionTokens ?? 0),
  );
  const maxRequestContextTokens = requestTotals.length === 0 ? 0 : Math.max(...requestTotals);
  const promptBodyRatios = requestSamples
    .filter((sample) => sample.usage?.promptTokens !== null && sample.usage?.promptTokens !== undefined && sample.bodyChars > 0)
    .map((sample) => sample.usage!.promptTokens! / sample.bodyChars);
  const averagePromptBodyRatio =
    promptBodyRatios.length === 0
      ? null
      : promptBodyRatios.reduce((sum, ratio) => sum + ratio, 0) / promptBodyRatios.length;
  const writeTools = turns.reduce(
    (acc, turn) => {
      const tools = turn.tools.byName['write_chapter'];
      if (tools !== undefined) {
        acc.calls += tools.calls;
        acc.ok += tools.ok;
      }
      return acc;
    },
    { calls: 0, ok: 0 },
  );
  const summary = {
    mode: MODE,
    model: MODEL,
    baseUrlHost: (() => {
      try {
        return new URL(BASE_URL).host;
      } catch {
        return BASE_URL;
      }
    })(),
    windowTokens: WINDOW_TOKENS,
    thresholdPercent: THRESHOLD_PERCENT,
    autoCompactThresholdTokens: thresholdTokens,
    historyBudgetChars: sendHistoryCharBudget(WINDOW_TOKENS, THRESHOLD_PERCENT),
    timeoutsMs: TURN_TIMEOUT_MS,
    generatedAt: new Date().toISOString(),
    turns: turns.map(({ reply, ...turn }) => turn),
    aggregate: {
      turns: turns.length,
      failedTurns: turns.filter((turn) => turn.error !== null || turn.aborted).length,
      turnsOverrun: turns.filter((turn) => turn.overrun).length,
      turnsOverThreshold: turns.filter((turn) => turn.overThreshold).length,
      requestsOverThreshold: requestTotals.filter((total) => total > thresholdTokens).length,
      maxRequestContextTokens,
      averagePromptBodyRatio,
      requests: requestSamples.length,
      turnRequests: requestSamples.filter((sample) => sample.kind === 'turn').length,
      compactionRequests: requestSamples.filter((sample) => sample.kind === 'compaction').length,
      promptTokens: totalPromptTokens,
      completionTokens: totalCompletionTokens,
      cachedPromptTokens: totalCachedTokens,
      wallElapsedMs: turns.reduce((sum, turn) => sum + turn.elapsedMs, 0),
      retries: turns.reduce((sum, turn) => sum + turn.retries, 0),
      compactionEvents: turns[turns.length - 1]?.compactionEvents ?? 0,
      writeChapterCalls: writeTools.calls,
      writeChapterOk: writeTools.ok,
      writeAdoptionRate: writeTools.calls === 0 ? null : writeTools.ok / writeTools.calls,
      readDocumentCalls: turns.reduce((sum, turn) => sum + turn.tools.readDocumentCalls, 0),
      getStoryContextCalls: turns.reduce((sum, turn) => sum + turn.tools.getStoryContextCalls, 0),
    },
    chapters,
    checks,
    constraintRetention: {
      followupMatched: Number(checks.followupScar) + Number(checks.followupPills10) + Number(checks.followupEra) + Number(checks.chapterNoModernItems),
      followupTotal: 4,
      chapterMatched: Number(checks.chapterScar) + Number(checks.chapterPills10) + Number(checks.chapterNoModernItems),
      chapterTotal: 3,
    },
    followupReply: followReply,
    requestSamples,
  };
  const jsonPath = path.join(OUT_DIR, `${LABEL}.json`);
  await writeFile(jsonPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  const lines = [
    `# 真实模型小型评测：${LABEL}`,
    '',
    `- 模型：\`${MODEL}\` @ \`${summary.baseUrlHost}\`；窗口 ${WINDOW_TOKENS} tokens；自动压缩阈值 ${THRESHOLD_PERCENT}%；历史字符预算 ${summary.historyBudgetChars}。`,
    `- 时间：${summary.generatedAt}；模式：${MODE}。`,
    `- 轮次：${summary.aggregate.turns}；失败轮次：${summary.aggregate.failedTurns}；越窗轮次：${summary.aggregate.turnsOverrun}；越过 60% 阈值（${thresholdTokens} tokens）的轮次：${summary.aggregate.turnsOverThreshold}；请求数：${summary.aggregate.requests}（其中 ${summary.aggregate.requestsOverThreshold} 个请求超过阈值）。`,
    `- 单请求最大 prompt+completion：${maxRequestContextTokens} tokens；prompt tokens / 请求体字符均值：${averagePromptBodyRatio === null ? 'n/a' : averagePromptBodyRatio.toFixed(3)}。`,
    `- Tokens（逐请求 usage 汇总）：prompt ${totalPromptTokens}（缓存 ${totalCachedTokens}），completion ${totalCompletionTokens}；轮次墙钟总耗时 ${summary.aggregate.wallElapsedMs} ms；重试 ${summary.aggregate.retries} 次。`,
    `- 压缩事件：${summary.aggregate.compactionEvents}；write_chapter 调用 ${writeTools.calls} 次，成功 ${writeTools.ok} 次，采纳率 ${summary.aggregate.writeAdoptionRate === null ? 'n/a' : `${(summary.aggregate.writeAdoptionRate * 100).toFixed(1)}%`}；read_document ${summary.aggregate.readDocumentCalls} 次；get_story_context ${summary.aggregate.getStoryContextCalls} 次。`,
    `- 章末保存：${chapters.map((chapter) => `${chapter.path}（${chapter.chars} 字）`).join('；') || '（无）'}`,
    `- 约束检查：${JSON.stringify(checks)}`,
    `- 保留率（追问 4 项 / 章节 3 项）：${summary.constraintRetention.followupMatched}/${summary.constraintRetention.followupTotal}；${summary.constraintRetention.chapterMatched}/${summary.constraintRetention.chapterTotal}`,
    '',
    '## 每轮摘要',
    '',
    '| 轮次 | 耗时ms | 请求 | prompt tokens | completion tokens | 末步 contextTokens | 重试 | 越窗 | 错误 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...turns.map(
      (turn) =>
        `| ${turn.label} | ${turn.elapsedMs} | ${turn.requestCount} | ${turn.requestPromptTokens} | ${turn.requestCompletionTokens} | ${turn.wallContextTokens ?? 'n/a'} | ${turn.retries} | ${turn.overrun} | ${turn.error ?? ''} |`,
    ),
    '',
    '## 跨压缩追问回复',
    '',
    followReply === '' ? '（没有追问回复）' : followReply,
    '',
    '## 说明',
    '',
    '- 越窗：任一步 provider 上报 prompt+completion tokens 超过窗口，或轮次末步 usage.contextTokens 超过窗口；逐请求 usage 缺失时仅记录可得的末步值。',
    '- 采纳率：本脚本定义为 `write_chapter` 成功保存次数 / 调用次数（不是人工采纳评审）。',
    '- 约束保留率：按关键词检查，不等于语义级别的人工评审；追问轮若模型仍调用工具，会记录在 turns 的工具计数中。',
    '- 结果只写入 `.scratch/eval-baseline/`；不包含 API Key。',
    '',
  ];
  const mdPath = path.join(OUT_DIR, `${LABEL}.md`);
  await writeFile(mdPath, lines.join('\n'), 'utf8');
  console.log(`已写入 ${path.relative(process.cwd(), jsonPath)} 和 ${path.relative(process.cwd(), mdPath)}`);
  console.log(JSON.stringify({ aggregate: summary.aggregate, checks, constraintRetention: summary.constraintRetention }, null, 2));
}

await main();
