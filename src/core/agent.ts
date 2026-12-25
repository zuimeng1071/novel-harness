import {
  InvalidToolInputError,
  convertToModelMessages,
  isLoopFinished,
  readUIMessageStream,
  streamText,
  toUIMessageStream,
  type ModelMessage,
  type UIMessageChunk,
} from 'ai';
import type { HarnessRepository } from './repository.js';
import type {
  ChatMessage,
  ContextManifest,
  HarnessMessageMetadata,
  ModelSettings,
  Session,
  StoredMessage,
  TurnUsageTelemetry,
  Work,
} from './types.js';
import { newId } from './ids.js';
import { buildSystemPrompt, buildTurnContextWithManifest } from './prompts.js';
import { normalizeContextPins } from './context-pins.js';
import { createWritingTools, type WorkspaceBinding } from './tools.js';
import { createControlTools } from './control-tools.js';
import { createKnowledgeTools, knowledgeAccessForMode } from './knowledge-tools.js';
import { createWebTools } from './web-tools.js';
import {
  isVectorEnabled,
  resolveVectorSettings,
  type VectorSearchSettingsSource,
} from './vector-settings.js';
import { createVectorTools } from './vector-tools.js';
import { createMcpTools } from './mcp-tools.js';
import { normalizeMcpSettings, type McpSettings } from './mcp-settings.js';
import {
  isWebSearchEnabled,
  normalizeWebSearchSettings,
  type WebSearchSettings,
  type WebSearchSettingsSource,
} from './web-search-settings.js';
import { latestChapterFromDocuments } from './foreshadows.js';
import {
  COMPACTION_THRESHOLD_MARGIN_CHARS,
  estimateVisibleContextTokens,
  latestMessageTimestamp,
  loadRecentRawMessagesForRetry,
  loadRecentVisibleMessages,
  reportedContextUsage,
  sessionHasRealMessage,
  trimMessagesForModel,
} from './history.js';
import {
  autoCompactThresholdTokens,
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  estimateTokensFromChars,
  estimatedCharsForTokens,
  normalizeContextWindowTokens,
  sendHistoryCharBudget,
} from './context-config.js';
import { createRetryingFetch } from './retrying-fetch.js';
import { createHarnessModel, parseCustomHeaders } from './model-http.js';
import { repairNamespacedToolCall } from './tool-name-repair.js';
import { wrapToolExecutionErrors } from './tool-errors.js';
import { normalizeGenerationPreferences, type GenerationPreferences } from './preferences.js';
import type { PromptOverrides } from './prompt-settings.js';
import { buildTurnTelemetry, type UsageStepLike } from './usage.js';
import { projectDialogueHistory } from './history-replay.js';
import {
  buildRetryContinuationNote,
  collectCompletedChapterWrites,
  findRetryUserIndex,
} from './retry.js';
import { compactSessionContext, type CompactionInput } from './compaction.js';
import { guardStepContext, type StepUsageSnapshot } from './step-context.js';

export { parseCustomHeaders } from './model-http.js';

export interface RunAgentTurnInput {
  repo: HarnessRepository;
  session: Session;
  userText: string;
  settings: ModelSettings;
  /** 当前模型的上下文窗口（tokens），用于自动压缩阈值判断；缺省 128K。 */
  contextWindowTokens?: number;
  /** 浏览器 fetch / Electron / Android 的原生流桥；测试可注入假 fetch。 */
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  /** 每次 UI 消息快照更新时调用（流式过程中会多次）。 */
  onUpdate?: (message: ChatMessage | null) => void;
  /** 连接、重试、自动压缩等临时状态；传 null 表示恢复按步骤显示。 */
  onStatus?: (text: string | null) => void;
  /** 每个模型步骤结束时回调截至当前步的累计用量（仅实时显示；最终仍以落库的 usage 为准）。 */
  onUsage?: (usage: TurnUsageTelemetry | null) => void;
  now?: () => number;
  /** 重试上一条失败的用户消息：不重复落库、不重复插入对话气泡。 */
  retryLastUser?: boolean;
  /** 对话与上下文参数；缺省字段取默认值。 */
  preferences?: Partial<GenerationPreferences>;
  /** 作者自定义的系统提示词段落；缺省全部使用默认文案。 */
  promptOverrides?: PromptOverrides;
  /** 测试可替换上下文压缩器；默认调用当前模型。 */
  summarize?: (input: CompactionInput) => Promise<string>;
  /** 线上注入的 user 消息元数据（附件引用、长期目标续行轮次等）。 */
  userMetadata?: HarnessMessageMetadata;
  /** 独立的联网搜索配置；仅 API Key 非空时注册 web_search / web_fetch。 */
  webSearch?: WebSearchSettingsSource;
  /** 向量检索插件配置；启用时注册 semantic_search 并给写入工具提供重复预警。 */
  vectorSearch?: VectorSearchSettingsSource;
  /** 设置 → MCP 里的服务器配置；本轮连接成功的外部工具会一起提供给模型。 */
  mcpSettings?: McpSettings | (() => McpSettings);
  /** 保留真实 HTTP 状态/响应头的平台请求实现（MCP、嵌入）；缺省复用 fetchImpl。 */
  requestFetchImpl?: typeof fetch;
}

export interface RunAgentTurnResult {
  assistantMessage: ChatMessage | null;
  error: string | null;
  aborted: boolean;
  title: string | null;
  /** 在开始输出前自动重试的次数。 */
  retries: number;
}

type HarnessTools = ReturnType<typeof createWritingTools> &
  ReturnType<typeof createControlTools> &
  ReturnType<typeof createKnowledgeTools>;

function resolveWebSearchSource(source: WebSearchSettingsSource | undefined): WebSearchSettings {
  return normalizeWebSearchSettings(typeof source === 'function' ? source() : source);
}

function describeHttpFailure(status: number, rawDetail: string): string {
  let detail = rawDetail.trim();
  if (detail !== '') {
    try {
      const parsed = JSON.parse(detail) as { error?: { message?: unknown }; message?: unknown };
      if (typeof parsed.error?.message === 'string' && parsed.error.message.trim() !== '') {
        detail = parsed.error.message.trim();
      } else if (typeof parsed.message === 'string' && parsed.message.trim() !== '') {
        detail = parsed.message.trim();
      }
    } catch {
      // 非 JSON 错误正文直接按文本展示
    }
  }
  if (status === 401) return '模型接口返回 401：API Key 无效或缺失';
  if (status === 404) return '模型接口返回 404：请检查 Base URL 与模型名';
  if (status === 429) return '模型接口返回 429：请求过于频繁或额度不足，请稍后再试';
  const clipped = Array.from(detail.replace(/\s+/g, ' ')).slice(0, 180).join('');
  return `模型接口返回 ${status}${clipped === '' ? '' : `：${clipped}`}`;
}

function describeError(error: unknown): string {
  if (error === null || error === undefined) return '模型请求失败';
  if (error instanceof Error) {
    const status = (error as Error & { statusCode?: number }).statusCode;
    const httpMatch = /^HTTP\s+(\d{3})\s*[：:]?\s*([\s\S]*)$/.exec(error.message);
    if (httpMatch !== null) return describeHttpFailure(Number(httpMatch[1]), httpMatch[2] ?? '');
    if (status === 401 || status === 404 || status === 429) return describeHttpFailure(status, error.message);
    return error.message || error.name || '模型请求失败';
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = String((error as { message?: unknown }).message ?? '');
    if (message !== '') return message;
  }
  return String(error);
}

function isAbort(error: unknown): boolean {
  return (
    (error instanceof Error && (error.name === 'AbortError' || error.name === 'APIUserAbortError')) ||
    (typeof DOMException !== 'undefined' && error instanceof DOMException && error.name === 'AbortError')
  );
}

function toChatMessage(stored: StoredMessage): ChatMessage {
  return {
    id: stored.id,
    role: stored.role,
    parts: stored.parts,
    ...(stored.metadata === undefined ? {} : { metadata: stored.metadata }),
  };
}

function userTextOf(message: ChatMessage): string {
  return (message.parts ?? [])
    .map((part) => {
      const raw = part as { type?: string; text?: string };
      return raw.type === 'text' && typeof raw.text === 'string' ? raw.text : '';
    })
    .join('');
}

/**
 * 最近一条作者原始输入：跳过 goal 自动续行、计划批准等系统合成的 user 消息；
 * 斜杠 Skill 调用优先取 metadata.displayText（作者实际输入），不把展开的 Skill 正文发给联网搜索。
 * 没有可用的作者原文时返回空串，调用方不发送 ori_question。
 */
export function latestAuthorQuestionText(messages: readonly ChatMessage[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.role !== 'user') continue;
    const metadata = message.metadata;
    if (
      metadata?.goalRound !== undefined ||
      metadata?.planApproval === true ||
      metadata?.commandNotice === true
    ) {
      continue;
    }
    if (typeof metadata?.displayText === 'string' && metadata.displayText.trim() !== '') {
      return metadata.displayText.trim();
    }
    const text = userTextOf(message).trim();
    if (text !== '') return text;
  }
  return '';
}

function toApiUiMessage(message: ChatMessage) {
  return {
    id: message.id,
    role: message.role,
    parts: message.parts,
    ...(message.metadata === undefined ? {} : { metadata: message.metadata }),
  };
}

function hasUsableContent(message: ChatMessage): boolean {
  return (message.parts ?? []).some((part) => {
    const type = (part as { type?: string }).type ?? '';
    return type === 'text' || type === 'reasoning' || type === 'dynamic-tool' || type.startsWith('tool-');
  });
}

async function makeModelMessages(
  previousUi: readonly ChatMessage[],
  tools: HarnessTools,
  currentUserText: string,
  turnContext: string,
): Promise<ModelMessage[]> {
  const converted = await convertToModelMessages(
    previousUi.map(toApiUiMessage),
    { tools, ignoreIncompleteToolCalls: true },
  );
  // 每轮变化的作品索引、写作要求与任务卡放在本轮作者原文之前，作者原文仍是最后一条，
  // 让最近指令获得足够的注意力；下一轮重建历史时不会把上轮的动态上下文带上，
  // 因此 system + 历史仍是稳定前缀，只有末尾动态块与新增消息在变化。
  return [
    ...converted,
    { role: 'user', content: turnContext },
    { role: 'user', content: currentUserText },
  ];
}

function stickyAssistantUpdates(
  stream: ReadableStream<UIMessageChunk>,
  onUpdate: ((message: ChatMessage | null) => void) | undefined,
): AsyncGenerator<ChatMessage> {
  return (async function* generate() {
    for await (const message of readUIMessageStream<ChatMessage>({ stream })) {
      const normalized: ChatMessage = {
        id: message.id,
        role: 'assistant',
        parts: message.parts,
        metadata: { ...(message.metadata ?? {}), status: 'done' },
      };
      onUpdate?.(normalized);
      yield normalized;
    }
  })();
}

/**
 * 跑完作者的一句话：
 * 1) 必要时先把旧对话压缩成摘要（不在 system 里塞每轮变化的工作区信息）；
 * 2) 保存用户原文；构建「稳定摘要系统提示 + 历史原文 + 末尾动态工作区上下文」；
 * 3) AI SDK streamText 自动跑工具循环；取消/网络错误时保留已生成部分。
 */
export async function runAgentTurn(input: RunAgentTurnInput): Promise<RunAgentTurnResult> {
  const { repo, settings } = input;
  const now = input.now ?? Date.now;
  const isRetry = input.retryLastUser === true;
  let turnText = input.userText.trim();
  if (!isRetry && turnText === '') {
    throw new Error('消息不能为空');
  }
  if (settings.baseUrl.trim() === '') throw new Error('请先在设置里填写模型 Base URL');
  if (settings.model.trim() === '') throw new Error('请先在设置里填写模型名');
  parseCustomHeaders(settings.headersJson);
  const preferences = normalizeGenerationPreferences(input.preferences ?? {});
  const modelWindowTokens = normalizeContextWindowTokens(input.contextWindowTokens ?? DEFAULT_CONTEXT_WINDOW_TOKENS);
  const thresholdTokens = autoCompactThresholdTokens(modelWindowTokens, preferences.autoCompactThresholdPercent);
  const historyBudgetChars = sendHistoryCharBudget(modelWindowTokens, preferences.autoCompactThresholdPercent);

  let session: Session = input.session;
  const refreshedSession = await repo.getSession(session.id);
  if (refreshedSession !== null) session = refreshedSession;
  let existingVisible: ChatMessage[] = [];
  let currentUserUi: ChatMessage;
  let title: string | null = null;
  let latestMessageAt = 0;
  if (isRetry) {
    latestMessageAt = await latestMessageTimestamp(repo, session.id);
    // 按轮次重试：从原始可见窗口（含失败/中断的 assistant）里定位最近一条用户原文，
    // 跳过其后失败或中断的 assistant，并带上已成功写章提示，避免重跑重复写同一章。
    const rawWindow = await loadRecentRawMessagesForRetry(repo, session, { budgetChars: historyBudgetChars });
    const lastUserIndex = findRetryUserIndex(rawWindow);
    if (lastUserIndex < 0) {
      throw new Error('没有可重试的上一条用户消息');
    }
    const lastUser = toChatMessage(rawWindow[lastUserIndex]!);
    turnText = userTextOf(lastUser).trim();
    currentUserUi = lastUser;
    existingVisible = rawWindow
      .slice(0, lastUserIndex)
      .filter((item) => item.metadata?.status !== 'error')
      .map(toChatMessage);
    const completedChapters = collectCompletedChapterWrites(rawWindow.slice(lastUserIndex + 1));
    turnText += buildRetryContinuationNote(completedChapters);
  } else {
    // 检查是否达到阈值时必须能读到该 token 上限对应的历史；有可信 usage 锚点时加载更少也能判断。
    const compactCheckBudget = Math.max(
      historyBudgetChars,
      estimatedCharsForTokens(thresholdTokens) + COMPACTION_THRESHOLD_MARGIN_CHARS,
    );
    const beforeVisible = await loadRecentVisibleMessages(repo, session, { budgetChars: compactCheckBudget });
    const beforeEstimate = estimateVisibleContextTokens(beforeVisible, {
      ...(session.contextSummary === undefined ? {} : { contextSummary: session.contextSummary }),
      ...(session.contextCompactedAt === undefined ? {} : { trustedAfter: session.contextCompactedAt }),
      pendingChars: Array.from(turnText).length,
    });
    // 轮末 usage 可能被步级守卫裁剪过，低于下一轮首步会重新发送的完整历史；
    // 同一轮的峰值（任一步 input+output 上限）超过阈值时也必须触发自动压缩。
    const reportedBefore = reportedContextUsage(beforeVisible, {
      ...(session.contextCompactedAt === undefined ? {} : { trustedAfter: session.contextCompactedAt }),
    });
    const pendingTokenEstimate = estimateTokensFromChars(Array.from(turnText).length);
    const peakTokensBefore = (reportedBefore?.peakTokens ?? 0) + pendingTokenEstimate;
    if (
      preferences.autoCompact &&
      beforeVisible.length > 2 &&
      (beforeEstimate.tokens > thresholdTokens || peakTokensBefore > thresholdTokens)
    ) {
      input.onStatus?.('上下文较长，正在自动压缩…');
      try {
        await compactSessionContext({
          repo,
          session,
          settings,
          mode: 'auto',
          ...(input.fetchImpl === undefined ? {} : { fetchImpl: input.fetchImpl }),
          ...(input.signal === undefined ? {} : { signal: input.signal }),
          ...(input.summarize === undefined ? {} : { summarize: input.summarize }),
          contextWindowTokens: modelWindowTokens,
          thresholdPercent: preferences.autoCompactThresholdPercent,
          pendingChars: Array.from(turnText).length,
          peakContextTokens: peakTokensBefore,
          retryAttempts: preferences.maxRetries + 1,
          now,
        });
      } catch (error) {
        input.onStatus?.(null);
        if (isAbort(error) || input.signal?.aborted === true) throw error;
        // 自动压缩失败不阻断对话：继续用历史裁剪兜底
      }
      const refreshed = await repo.getSession(session.id);
      if (refreshed !== null) session = refreshed;
      input.onStatus?.(null);
    }

    const [existingVisibleStored, latestAt, hadRealMessages] = await Promise.all([
      loadRecentVisibleMessages(repo, session, { budgetChars: historyBudgetChars }),
      latestMessageTimestamp(repo, session.id),
      sessionHasRealMessage(repo, session.id),
    ]);
    latestMessageAt = latestAt;
    existingVisible = existingVisibleStored.map(toChatMessage);
    const createdAt = Math.max(now(), latestMessageAt + 1);
    const userMessage: StoredMessage = {
      id: newId('msg'),
      sessionId: session.id,
      role: 'user',
      parts: [{ type: 'text', text: turnText }],
      ...(input.userMetadata === undefined ? {} : { metadata: { ...input.userMetadata } }),
      createdAt,
    };
    await repo.putMessage(userMessage);
    await repo.touchSession(session.id, createdAt);
    latestMessageAt = createdAt;
    if (!hadRealMessages) {
      if (input.userMetadata?.goalRound !== undefined) {
        // 自动续行提示不是作者输入，不要拿 <goal_round> 当会话标题。
        if (session.goal?.objective !== undefined) {
          title = Array.from(`目标：${session.goal.objective.replace(/\s+/g, ' ')}`).slice(0, 24).join('');
          await repo.updateSession(session.id, { title });
        }
      } else {
        title = Array.from((input.userMetadata?.displayText ?? turnText).replace(/\s+/g, ' ')).slice(0, 24).join('');
        await repo.updateSession(session.id, { title });
      }
    }
    currentUserUi = toChatMessage(userMessage);
  }

  const binding: WorkspaceBinding = {
    workspaceId: session.workspaceId,
    planModeActive: session.planMode === true,
    // 每轮运行一张内存文档观察表：本轮 read_document 登记版本，轮末随本次运行丢弃，
    // 下一轮 / 下一个 goal 轮必须重新读取。
    documentObservations: new Map<string, number>(),
  };
  const recentUserText = latestAuthorQuestionText([...existingVisible, currentUserUi]);
  const webSearchSource = (): WebSearchSettings => resolveWebSearchSource(input.webSearch);
  const webSearchSettings = webSearchSource();
  const webToolsEnabled = isWebSearchEnabled(webSearchSettings);
  const webTools = createWebTools({
    settings: webSearchSource,
    ...(input.fetchImpl === undefined ? {} : { fetchImpl: input.fetchImpl }),
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    recentUserText,
  });
  const vectorSearchSource = (): ReturnType<typeof resolveVectorSettings> => resolveVectorSettings(input.vectorSearch);
  const vectorToolsEnabled = isVectorEnabled(vectorSearchSource());
  const toolRequestFetch = input.requestFetchImpl ?? input.fetchImpl;
  const vectorOptions = {
    settings: vectorSearchSource,
    ...(toolRequestFetch === undefined ? {} : { fetchImpl: toolRequestFetch }),
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  };
  const writingTools = createWritingTools(repo, session.id, binding, vectorOptions);
  const controlTools = createControlTools({
    repo,
    sessionId: session.id,
    binding,
    settings,
    ...(input.fetchImpl === undefined ? {} : { fetchImpl: input.fetchImpl }),
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    retryAttempts: preferences.maxRetries + 1,
    goalRound: input.userMetadata?.goalRound !== undefined,
    webSearch: webSearchSource,
    recentUserText,
  });
  const knowledgeTools = createKnowledgeTools({
    repo,
    sessionId: session.id,
    binding,
    mode: session.mode,
    vector: vectorOptions,
  });
  const vectorTools = createVectorTools({
    repo,
    binding,
    settings: vectorSearchSource,
    ...(toolRequestFetch === undefined ? {} : { fetchImpl: toolRequestFetch }),
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });
  const mcpSnapshot = normalizeMcpSettings(
    typeof input.mcpSettings === 'function' ? input.mcpSettings() : input.mcpSettings,
  );
  const connectingMcp = mcpSnapshot.servers.some((server) => server.enabled);
  if (connectingMcp) input.onStatus?.('正在连接 MCP 外部工具…');
  const mcpResult = await createMcpTools({
    settings: mcpSnapshot,
    ...(toolRequestFetch === undefined ? {} : { fetchImpl: toolRequestFetch }),
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });
  if (connectingMcp) input.onStatus?.(null);
  try {
  const tools = wrapToolExecutionErrors<HarnessTools>({
    ...writingTools,
    ...controlTools,
    ...knowledgeTools,
    ...webTools,
    ...vectorTools,
    ...mcpResult.tools,
  } as HarnessTools);
  const knowledgeAccess = knowledgeAccessForMode(session.mode);
  const pins = normalizeContextPins(session.contextPins);
  const [works, docs, attachments, entities, foreshadows, skills] = await Promise.all([
    repo.listWorks(),
    session.workspaceId === null ? Promise.resolve([]) : repo.listDocuments(session.workspaceId),
    repo.listAttachments(session.id),
    session.workspaceId !== null && (knowledgeAccess.entities !== 'none' || pins.entityIds.length > 0)
      ? repo.listEntities(session.workspaceId)
      : Promise.resolve([]),
    session.workspaceId !== null && (knowledgeAccess.foreshadows !== 'none' || pins.foreshadowIds.length > 0)
      ? repo.listForeshadows(session.workspaceId)
      : Promise.resolve([]),
    repo.listSkills(),
  ]);
  const work: Work | null = works.find((item) => item.id === session.workspaceId) ?? null;
  const system = buildSystemPrompt(session.mode, session.contextSummary, {
    planMode: session.planMode === true,
    webToolsEnabled,
    vectorToolsEnabled,
    ...(input.promptOverrides === undefined ? {} : { promptOverrides: input.promptOverrides }),
  });
  // 旧轮次的工具调用/结果是体积最大且已落库的部分：发送前投影为纯对话文本（user 原文 + assistant 正文），
  // 再按窗口预算裁剪；否则一条数千字的工具步骤消息就会把整轮历史挤出预算。
  const dialogueHistory = projectDialogueHistory(existingVisible);
  const historyUi = trimMessagesForModel([...dialogueHistory, currentUserUi], historyBudgetChars);
  const previousUi = historyUi.slice(0, -1);

  let message: ChatMessage | null = null;
  let error: string | null = null;
  let aborted = false;
  let retries = 0;
  let usage: TurnUsageTelemetry | null = null;
  const liveSteps: UsageStepLike[] = [];
  let retryStatusVisible = false;
  const messageId = newId('msg');
  const assistantCreatedAt = Math.max(now(), latestMessageAt + 1);

  try {
    const baseFetch = input.fetchImpl ?? globalThis.fetch.bind(globalThis);
    const fetchWithRetry = createRetryingFetch(baseFetch, {
      maxAttempts: preferences.maxRetries + 1,
      baseDelayMs: 700,
      onRetry: (event) => {
        retries = event.attempt;
        retryStatusVisible = true;
        const retryTotal = event.maxAttempts - 1;
        const wait = event.delayMs >= 1000 ? `${(event.delayMs / 1000).toFixed(1)} 秒` : `${event.delayMs} 毫秒`;
        input.onStatus?.(`请求未成功，${wait}后自动重试（第 ${event.attempt}/${retryTotal} 次）…`);
      },
    });
    const model = createHarnessModel(settings, fetchWithRetry, { sessionId: session.id });
    const builtContext = buildTurnContextWithManifest({
      works,
      work,
      documents: docs,
      mode: session.mode,
      planMode: session.planMode === true,
      goal: session.goal ?? null,
      todos: session.todos ?? [],
      attachments,
      entities: knowledgeAccess.entities === 'none' ? [] : entities,
      foreshadows: knowledgeAccess.foreshadows === 'none' ? [] : foreshadows,
      pins,
      pinnedEntities: entities,
      pinnedForeshadows: foreshadows,
      latestChapter: latestChapterFromDocuments(docs),
      skills,
      webToolsEnabled,
      vectorToolsEnabled,
      ...(mcpResult.notice === '' ? {} : { mcpNotice: mcpResult.notice }),
      ...(input.promptOverrides === undefined ? {} : { promptOverrides: input.promptOverrides }),
    });
    const turnContext = builtContext.text;
    const historyChars = historyUi.reduce(
      (total, item) => total + JSON.stringify(item.parts ?? []).length,
      0,
    );
    const manifest: ContextManifest = {
      version: 1,
      createdAt: now(),
      mode: session.mode,
      contextWindowTokens: modelWindowTokens,
      autoCompactThresholdPercent: preferences.autoCompactThresholdPercent,
      historyBudgetChars,
      historyChars,
      historyMessages: historyUi.length,
      historyDroppedMessages: Math.max(0, dialogueHistory.length + 1 - historyUi.length),
      turnContextChars: Array.from(turnContext).length,
      pins,
      sections: builtContext.sections,
      dropped: builtContext.dropped,
    };
    await repo.updateSession(session.id, { contextManifest: manifest });
    const modelMessages = await makeModelMessages(previousUi, tools, turnText, turnContext);
    const result = streamText({
      model,
      system,
      messages: modelMessages,
      tools,
      // 部分模型/中转会给工具名加命名空间（如 api:save_entity）；仅当去掉前缀后命中本轮已提供的工具才修复，未知工具照常报错。
      repairToolCall: async ({ toolCall, tools, error }) =>
        repairNamespacedToolCall(toolCall, Object.keys(tools), error),
      // 不按步骤数停止：显式使用“永不满足”的停止条件，让工具循环自然运行到模型不再调用工具或用户停止。
      stopWhen: isLoopFinished(),
      ...(preferences.autoCompact
        ? {
            prepareStep: ({ messages, steps }) => {
              const guarded = guardStepContext({
                messages,
                steps: steps as unknown as readonly StepUsageSnapshot[],
                thresholdTokens,
              });
              return guarded === null ? undefined : { messages: guarded };
            },
          }
        : {}),
      maxRetries: 0,
      onStepEnd: (stepResult) => {
        liveSteps.push(stepResult as unknown as UsageStepLike);
        input.onUsage?.(buildTurnTelemetry(liveSteps));
      },
      ...(input.signal === undefined ? {} : { abortSignal: input.signal }),
      onError: ({ error: streamError }) => {
        if (error === null && !isAbort(streamError)) error = describeError(streamError);
      },
    });
    const uiStream = toUIMessageStream({
      stream: result.stream,
      tools,
      originalMessages: historyUi.map(toApiUiMessage),
      sendReasoning: true,
      messageMetadata: ({ part }) => {
        if (part.type === 'finish') return { status: 'done' as const };
        return undefined;
      },
      onError: (streamError) => {
        // AI SDK 也会用这个回调格式化「工具参数校验失败」的展示文本；这类错误已经作为工具结果
        // 回传给模型，模型可以自行修正并完成整轮，不能因此把已完成的回复标成失败并诱导重试。
        if (InvalidToolInputError.isInstance(streamError)) return describeError(streamError);
        if (!isAbort(streamError) && error === null) error = describeError(streamError);
        return error ?? '模型请求失败';
      },
    });

    for await (const snapshot of stickyAssistantUpdates(uiStream, input.onUpdate)) {
      message = { ...snapshot, id: snapshot.id === '' ? messageId : snapshot.id };
      if (retryStatusVisible) {
        retryStatusVisible = false;
        input.onStatus?.(null);
      }
    }
    if (error === null) {
      await Promise.resolve(result.text).catch((streamError: unknown) => {
        if (isAbort(streamError)) aborted = true;
        else error = describeError(streamError);
      });
    }
    try {
      usage = buildTurnTelemetry((await result.steps) as unknown as UsageStepLike[]);
    } catch {
      // 中断或流错误时用量可能不完整；不阻断已有内容保存
    }
  } catch (caught) {
    if (isAbort(caught) || input.signal?.aborted === true) {
      aborted = true;
    } else {
      error = describeError(caught);
    }
  }

  if (message !== null) {
    if (hasUsableContent(message)) {
      const status = aborted ? 'interrupted' : error !== null ? 'error' : 'done';
      const stored: StoredMessage = {
        ...message,
        id: message.id || messageId,
        sessionId: session.id,
        createdAt: assistantCreatedAt,
        metadata: {
          ...(message.metadata ?? {}),
          status,
          ...(error !== null && !aborted ? { error } : {}),
          ...(retries > 0 ? { retries } : {}),
          ...(usage !== null && usage.steps > 0 ? { usage } : {}),
        },
      };
      await repo.putMessage(stored);
      await repo.touchSession(session.id, now());
      const finalMessage: ChatMessage = {
        id: stored.id,
        role: 'assistant',
        parts: stored.parts,
        metadata: stored.metadata,
      };
      input.onUpdate?.(finalMessage);
      message = finalMessage;
    } else {
      message = null;
    }
  }

  input.onStatus?.(null);
  if (aborted) {
    return { assistantMessage: message, error: null, aborted: true, title, retries };
  }
  return { assistantMessage: message, error, aborted: false, title, retries };
  } finally {
    await mcpResult.close();
  }
}
