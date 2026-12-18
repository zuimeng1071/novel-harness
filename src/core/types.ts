import type { UIMessage } from 'ai';
import type { ReasoningEffort } from './reasoning.js';
import type { SessionMode } from './session-mode.js';

/** 四种创作模式枚举（唯一真相源在 session-mode.ts）。会话初始为 null（通用）。 */
export { SessionMode } from './session-mode.js';
export { SESSION_MODES, SESSION_MODE_LABELS, SESSION_MODE_VALUES } from './session-mode.js';

export interface Session {
  id: string;
  title: string;
  mode: SessionMode | null;
  /** 绑定的作品 id；未绑定为 null（仍可普通聊天，工具写作品前需绑定/新建）。 */
  workspaceId: string | null;
  /** 当前长期目标（DSH 式：一个会话最多一个，持久化跨轮次）。 */
  goal?: GoalState | null;
  /** 计划模式是否激活：只探索并提交计划，批准前写工具会被拒绝。 */
  planMode?: boolean;
  /** 最近一次通过 exit_plan_mode 提交、等待作者审阅的计划。 */
  planReview?: PlanReview | null;
  /** 当前任务清单（todo_write 整表替换）。 */
  todos?: TodoItem[];
  /** 上下文压缩后的旧对话摘要；作为稳定系统前缀的一部分。 */
  contextSummary?: string;
  /** 被摘要覆盖到的最后一条消息 id；其后的消息才按原文发给模型。 */
  contextCutoffMessageId?: string;
  contextCompactedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export type GoalPhase = 'active' | 'paused' | 'blocked' | 'complete';

export interface GoalState {
  id: string;
  /** 每次变更递增；模型更新必须带精确 id + revision，防止覆盖新状态。 */
  revision: number;
  objective: string;
  phase: GoalPhase;
  roundsStarted: number;
  maxGoalRounds: number;
  createdAt: number;
  updatedAt: number;
  blockedReason?: string;
}

export type TodoStatus = 'pending' | 'in_progress' | 'completed';

export interface TodoItem {
  content: string;
  status: TodoStatus;
}

export interface PlanReview {
  plan: string;
  submittedAt: number;
}

/** 消息/上下文中引用的附件元数据（不含正文）。 */
export interface AttachmentRef {
  id: string;
  name: string;
  mime: string;
  bytes: number;
  chars: number;
  createdAt: number;
}

/** 本机会话附件：原样保存上传的文本资料，供 read_attachment 按需读取。 */
export interface StoredAttachment extends AttachmentRef {
  sessionId: string;
  text: string;
}

/** 一部作品/书：对话可随时绑定或解绑，文档归属于它，而不是归属于某场对话。 */
export interface Work {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export type EntityKind = 'character' | 'location' | 'faction' | 'item' | 'power' | 'other';

/** 作品级结构化设定卡（简化自旧项目 story_entity + 事实卡）。 */
export interface WorkEntity {
  id: string;
  workId: string;
  kind: EntityKind;
  name: string;
  aliases: string[];
  summary: string;
  /** 自由 Markdown 详情：硬约束、当前状态、关系、关键经历等。 */
  details: string;
  createdAt: number;
  updatedAt: number;
}

export type ForeshadowStatus = 'open' | 'resolved';

/** 作品级伏笔条目（简化自旧项目伏笔看板）。 */
export interface Foreshadow {
  id: string;
  workId: string;
  content: string;
  /** 埋设章节号；作者或模型不确定时可留 null。 */
  plantedChapter: number | null;
  status: ForeshadowStatus;
  resolvedChapter: number | null;
  /** 回收时的结果/兑现说明（已回收时有意义）。 */
  resolution: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * 全局 Skill（不止文风，参考 DSH skill 机制）：
 * name 既是唯一命令（输入框 /name 显式调用），也是模型 load_skill(name) 的精确标识；
 * modes 多选适用创作模式（SessionMode 枚举；通用会话 null 可使用全部启用 Skill）。
 * 每轮只自动注入当前模式适用的启用目录（name + title + description），正文在显式调用或 load_skill 后才进入上下文。
 */
export interface SkillResource {
  /** 相对 Skill 根目录的规范 POSIX 路径，例如 references/world.md；不含 .. 或绝对路径。 */
  path: string;
  /** 文本资源全文（脚本只作为文本保存，本应用不执行）。 */
  content: string;
  /** UTF-8 字节数。 */
  bytes: number;
  /** Unicode 码点长度。 */
  chars: number;
}

export interface Skill {
  id: string;
  /** DSH 风格 kebab-case 命令/名称，例如 gulong、de-ai；输入 /name 或 load_skill(name) 使用。 */
  name: string;
  /** 展示名，例如「古龙风」「去 AI 味」。 */
  title: string;
  /** 目录里的适用说明（只写什么时候用，不泄露完整指引）。 */
  description: string;
  /** 完整 Markdown 指引，模型显式加载后才进入上下文。 */
  content: string;
  /** 随 Skill 目录一起导入的只读文本资源（references/、scripts/ 等）；没有则为空数组。 */
  resources: SkillResource[];
  enabled: boolean;
  builtin: boolean;
  /** 多选适用模式；非空，顺序按 SESSION_MODES。 */
  modes: SessionMode[];
  createdAt: number;
  updatedAt: number;
}

/** 兼容别名：旧版仅文风的 calling code 可继续使用。 */
export type StyleSkill = Skill;

export interface HarnessMessageMetadata {
  status?: 'done' | 'interrupted' | 'error';
  error?: string;
  /** 这次回复在开始输出前自动重试了几次（没有重试则省略）。 */
  retries?: number;
  /** 会话上下文压缩后插入的提示消息：只在界面显示，不进模型历史。 */
  compactionNotice?: boolean;
  /** /goal、/plan 等命令的直接反馈：只在界面显示，不进模型历史。 */
  commandNotice?: boolean;
  /** 自动长期目标续行轮次（user 消息）；供界面显示紧凑的续行请求头。 */
  goalRound?: number;
  goalRoundMax?: number;
  /** 该条用户消息携带的附件引用（正文在附件表，模型用 read_attachment 读取）。 */
  attachments?: AttachmentRef[];
  /** 作者批准计划后发出的执行指令。 */
  planApproval?: boolean;
  /** 用户斜杠显式加载 Skill 时，气泡/复制/标题显示的简洁文本（如 `/gulong 写一段…`）。 */
  displayText?: string;
  /** 用户斜杠显式加载的 Skill name（仅作 UI/日志标记，正文已内联进该 user 消息）。 */
  invokedSkill?: string;
  /** 本轮实际模型调用的用量/步数/耗时（由 AI SDK 报告；失败未落库则没有）。 */
  usage?: TurnUsageTelemetry;
}

/** 一次用户请求触发的完整 agent 运行（可能含多个模型步骤）的用量遥测。 */
export interface TurnUsageTelemetry {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cachedInputTokens: number;
  reasoningTokens: number;
  steps: number;
  /** 各步骤等待/接收模型响应的时间之和（毫秒）。 */
  responseTimeMs: number;
  /** 输出 tokens / 模型响应耗时（秒）；没有输出或耗时不可用为 null。 */
  tps: number | null;
  /** 最后一次模型请求的 input + output tokens，近似当前上下文占用。 */
  contextTokens: number;
}

export type ChatMessage = UIMessage<HarnessMessageMetadata>;

export interface StoredMessage extends ChatMessage {
  sessionId: string;
  createdAt: number;
}

export interface StoredDocument {
  workspaceId: string;
  path: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface ModelSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 可选 JSON 对象，例如 {"X-Foo":"bar"}；不写进日志。 */
  headersJson: string;
  /** 仅运行时解析后带上的通用思考强度；不落旧版扁平 settings。 */
  reasoningEffort?: ReasoningEffort;
}

export const DEFAULT_MODEL_SETTINGS: ModelSettings = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  headersJson: '',
};
