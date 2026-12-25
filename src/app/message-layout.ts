/**
 * 把一条助手消息的有序 UI parts 投影为 DSH 式「过程组 + 回复」。
 *
 * 纯展示逻辑，不依赖 React / DOM / 存储，也不改变模型历史。
 * 规则来自 DSH 的轮次与过程组：相邻的思考与工具执行归为一组，Step 边界不拆组；
 * 一条非空助手回复结束当前组并直接显示，之后出现的思考与工具再开下一组。
 */

export type ProcessCategory =
  | 'read'
  | 'write'
  | 'edit'
  | 'search'
  | 'webSearch'
  | 'webFetch'
  | 'subagents'
  | 'plan'
  | 'tools';

export interface ToolPartInfo {
  name: string;
  state: string;
  input: unknown;
  output: unknown;
  errorText: string;
}

export type ProcessMember =
  | { kind: 'reasoning'; key: string; text: string }
  | { kind: 'tool'; key: string; info: ToolPartInfo };

export interface ProcessCategoryCount {
  category: ProcessCategory;
  count: number;
}

export interface ProcessActivity {
  /** 组头标题：运行中是实时活动，关闭后是动作汇总。 */
  title: string;
}

export interface ProcessGroupBlock {
  kind: 'process';
  key: string;
  members: readonly ProcessMember[];
  closed: boolean;
  activity: ProcessActivity;
}

export interface ReplyBlock {
  kind: 'reply';
  key: string;
  text: string;
}

export type TurnBlock = ProcessGroupBlock | ReplyBlock;

export interface AssistantTurnLayout {
  blocks: readonly TurnBlock[];
  replies: readonly string[];
  groups: readonly ProcessGroupBlock[];
  /** 本轮模型步数（优先 step-start 数量，旧消息无标记时按工具调用估算）。 */
  steps: number;
}

// 具名映射优先，未知或外部（MCP 等）工具统一归「工具」，不复用前缀猜测。
const TOOL_CATEGORY_BY_NAME: Readonly<Record<string, ProcessCategory>> = {
  check_chapter_plan: 'read',
  list_works: 'read',
  list_documents: 'read',
  read_document: 'read',
  get_story_context: 'read',
  list_attachments: 'read',
  read_attachment: 'read',
  list_entities: 'read',
  get_entity: 'read',
  list_foreshadows: 'read',
  list_story_memory: 'read',
  list_chapter_snapshots: 'read',
  diff_chapter_snapshot: 'read',
  list_work_events: 'read',
  list_review_annotations: 'read',
  load_skill: 'read',
  read_skill_file: 'read',

  create_work: 'write',
  write_document: 'write',
  write_chapter: 'write',
  save_chapter_outline: 'write',
  save_entity: 'write',
  record_entity_state: 'write',
  save_foreshadow: 'write',
  record_story_memory: 'write',
  add_review_annotations: 'write',

  edit_document: 'edit',
  delete_document: 'edit',
  apply_deai_rewrite: 'edit',
  accept_review_annotation: 'edit',
  ignore_review_annotation: 'edit',
  rollback_chapter: 'edit',
  set_entity_lock: 'edit',
  delete_entity: 'edit',
  resolve_foreshadow: 'edit',
  delete_foreshadow: 'edit',
  update_story_memory: 'edit',
  delete_story_memory: 'edit',

  search_work: 'search',
  semantic_search: 'search',

  web_search: 'webSearch',
  web_fetch: 'webFetch',
  subagent: 'subagents',

  get_goal: 'plan',
  create_goal: 'plan',
  update_goal: 'plan',
  exit_plan_mode: 'plan',
  todo_write: 'plan',
};

const CATEGORY_RUNNING_LABEL: Readonly<Record<ProcessCategory, string>> = {
  read: '正在读取资料',
  write: '正在写入作品',
  edit: '正在修改作品',
  search: '正在搜索作品',
  webSearch: '正在搜索网页',
  webFetch: '正在访问网页',
  subagents: '正在协调子智能体',
  plan: '正在处理目标与计划',
  tools: '正在调用工具',
};

const CATEGORY_DONE_LABEL: Readonly<Record<ProcessCategory, string>> = {
  read: '已读取资料',
  write: '已写入作品',
  edit: '已修改作品',
  search: '已搜索作品',
  webSearch: '已搜索网页',
  webFetch: '已访问网页',
  subagents: '已协调子智能体',
  plan: '已处理目标与计划',
  tools: '已调用工具',
};

const THINKING_LIVE_TITLE = '正在分析请求';
const ANALYSIS_DONE_TITLE = '已完成分析';
const NEXT_STEP_SUFFIX = '，正在思考下一步';
const SUMMARY_CATEGORY_MAX = 3;

/** 工具调用是否已结束（成功、失败或被拒绝）；其余状态都视为进行中。 */
export function isTerminalToolState(state: string): boolean {
  return state === 'output-available' || state === 'output-error' || state === 'output-denied';
}

/** 工具名 → 过程组活动类别；未知与外部工具归为通用「工具」。 */
export function toolCategoryOf(name: string): ProcessCategory {
  return TOOL_CATEGORY_BY_NAME[name] ?? 'tools';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readToolInfo(raw: Record<string, unknown>): ToolPartInfo | null {
  const type = raw.type;
  if (typeof type !== 'string') return null;
  let name: string | null = null;
  if (type === 'dynamic-tool' && typeof raw.toolName === 'string') name = raw.toolName;
  else if (type.startsWith('tool-')) name = type.slice('tool-'.length);
  if (name === null || name === '') return null;
  return {
    name,
    state: typeof raw.state === 'string' ? raw.state : 'input-available',
    input: raw.input,
    output: raw.output,
    errorText: typeof raw.errorText === 'string' ? raw.errorText : '',
  };
}

function dropDonePrefix(label: string): string {
  return label.startsWith('已') ? label.slice(1) : label;
}

function doneSummary(counts: readonly ProcessCategoryCount[]): string {
  if (counts.length === 0) return ANALYSIS_DONE_TITLE;
  const labels = counts.slice(0, SUMMARY_CATEGORY_MAX).map(({ category }) => CATEGORY_DONE_LABEL[category]);
  const first = labels[0];
  if (first === undefined) return ANALYSIS_DONE_TITLE;
  if (labels.length === 1) return first;
  const rest = labels.slice(1).map(dropDonePrefix);
  if (labels.length === 2) return `${first}并${rest[0]}`;
  const joined = [first, ...rest].join('，');
  return counts.length > SUMMARY_CATEGORY_MAX ? `${joined}等` : joined;
}

function buildActivity(members: readonly ProcessMember[], running: boolean): ProcessActivity {
  const countsByCategory = new Map<ProcessCategory, number>();
  let activeCategory: ProcessCategory | null = null;
  for (const member of members) {
    if (member.kind !== 'tool') continue;
    const category = toolCategoryOf(member.info.name);
    countsByCategory.set(category, (countsByCategory.get(category) ?? 0) + 1);
    if (isTerminalToolState(member.info.state)) continue;
    if (running) activeCategory = category;
  }
  const counts = [...countsByCategory.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((left, right) => right.count - left.count);
  let title = doneSummary(counts);
  if (running) {
    if (activeCategory !== null) title = CATEGORY_RUNNING_LABEL[activeCategory];
    else if (counts.length === 0) title = THINKING_LIVE_TITLE;
    else title = `${title}${NEXT_STEP_SUFFIX}`;
  }
  return { title };
}

interface MutableProcessGroup {
  kind: 'process';
  key: string;
  members: ProcessMember[];
  closed: boolean;
}

type MutableBlock = MutableProcessGroup | ReplyBlock;

function finalizeBlocks(
  mutableBlocks: readonly MutableBlock[],
  streaming: boolean,
): { blocks: TurnBlock[]; groups: ProcessGroupBlock[]; replies: string[] } {
  const blocks = mutableBlocks.map((block): TurnBlock => {
    if (block.kind === 'reply') return block;
    const closed = block.closed || !streaming;
    return {
      kind: 'process',
      key: block.key,
      members: block.members,
      closed,
      activity: buildActivity(block.members, streaming && !closed),
    };
  });
  const groups: ProcessGroupBlock[] = [];
  const replies: string[] = [];
  for (const block of blocks) {
    if (block.kind === 'process') groups.push(block);
    else replies.push(block.text);
  }
  return { blocks, groups, replies };
}

/**
 * 把一条助手消息的 UI parts 切成有序的过程组与回复。
 * 非空白推理与每个工具调用是过程组成员；非空白文本结束当前组并成为独立回复；
 * 空白与未知部件被忽略且不切组；缺少 step-start 的旧消息同样适用。
 * 传入 streaming 时，未被回复结束的尾组保持未关闭，并给出实时活动标题。
 */
export function layoutAssistantTurn(
  parts: readonly unknown[] | undefined,
  options: { streaming?: boolean } = {},
): AssistantTurnLayout {
  const streaming = options.streaming === true;
  const mutableBlocks: MutableBlock[] = [];
  let groupCount = 0;
  let reasoningCount = 0;
  let toolCount = 0;
  let replyCount = 0;
  let stepMarks = 0;
  const toolCallIds = new Set<string>();

  const appendMember = (member: ProcessMember): void => {
    const last = mutableBlocks[mutableBlocks.length - 1];
    let group: MutableProcessGroup;
    if (last !== undefined && last.kind === 'process' && !last.closed) {
      group = last;
    } else {
      groupCount += 1;
      group = { kind: 'process', key: `process-${groupCount}`, members: [], closed: false };
      mutableBlocks.push(group);
    }
    group.members.push(member);
  };

  for (const candidate of parts ?? []) {
    const part = asRecord(candidate);
    if (part === null) continue;
    const type = part.type;
    if (typeof type !== 'string') continue;
    if (type === 'step-start') {
      stepMarks += 1;
      continue;
    }
    if (type === 'reasoning') {
      const text = typeof part.text === 'string' ? part.text : '';
      if (text.trim() === '') continue;
      reasoningCount += 1;
      appendMember({ kind: 'reasoning', key: `reasoning-${reasoningCount}`, text });
      continue;
    }
    if (type === 'text') {
      const text = typeof part.text === 'string' ? part.text : '';
      if (text.trim() === '') continue;
      const last = mutableBlocks[mutableBlocks.length - 1];
      if (last !== undefined && last.kind === 'process') last.closed = true;
      replyCount += 1;
      mutableBlocks.push({ kind: 'reply', key: `reply-${replyCount}`, text });
      continue;
    }
    const info = readToolInfo(part);
    if (info === null) continue;
    toolCount += 1;
    if (typeof part.toolCallId === 'string') toolCallIds.add(part.toolCallId);
    appendMember({ kind: 'tool', key: `tool-${toolCount}`, info });
  }

  const { blocks, groups, replies } = finalizeBlocks(mutableBlocks, streaming);
  let steps = 0;
  if (stepMarks > 0) steps = stepMarks;
  else if (replies.length > 0 || groups.length > 0) {
    steps = 1 + (toolCount > 0 ? toolCallIds.size : 0);
  }
  return { blocks, replies, groups, steps };
}
