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
  /** 作者手动固定的参考章节/设定卡/伏笔（每轮随上下文带入，按预算降级）。 */
  contextPins?: ContextPins;
  /** 最近一轮的 context manifest（带了什么、多少字、为何带入、丢弃了什么）。 */
  contextManifest?: ContextManifest | null;
  createdAt: number;
  updatedAt: number;
}

/** 作者 pin：只保存引用标识，不复制原文；每个会话独立。 */
export interface ContextPins {
  chapters: number[];
  entityIds: string[];
  foreshadowIds: string[];
}

export interface ContextManifestSection {
  key: string;
  label: string;
  chars: number;
  reason: string;
  items?: string[];
  truncated?: boolean;
}

export interface ContextManifestDrop {
  kind: string;
  label: string;
  reason: string;
}

/** 每轮发给模型前装配的上下文清单（只记录元数据，不保存正文副本）。 */
export interface ContextManifest {
  version: 1;
  createdAt: number;
  mode: SessionMode | null;
  contextWindowTokens: number;
  autoCompactThresholdPercent: number;
  /** 本轮可发送历史的字符预算（窗口感知）。 */
  historyBudgetChars: number;
  historyChars: number;
  historyMessages: number;
  historyDroppedMessages: number;
  turnContextChars: number;
  pins: ContextPins;
  sections: ContextManifestSection[];
  dropped: ContextManifestDrop[];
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
  /** 作品简介（可选，≤500 字）；旧记录读取时补空串。 */
  description: string;
  /** 分类/自由标签（≤10 个，每个 ≤20 字，忽略大小写去重）；旧记录读取时补空数组。 */
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export type EntityKind = 'character' | 'location' | 'faction' | 'item' | 'power' | 'other';

export type EntityStateEventMode = 'addition' | 'replacement';

/**
 * 设定卡的状态事件：锚定到某一章（可带场景标签）的追加或替换。
 * 旧事件不覆盖；读取时按章节先后推导「截至第 N 章」与最新状态。
 */
export interface EntityStateEvent {
  id: string;
  /** 生效起始章节（1–9999）；从该章起生效，乱序补记时仍按章排序。 */
  chapter: number;
  /** 可选场景/桥段标签（≤60 字）；只作定位说明，不参与排序。 */
  scene?: string;
  /** addition 追加一条事实；replacement 替换此前全部生效状态。 */
  mode: EntityStateEventMode;
  /** 状态事实（非空，≤600 字）。 */
  content: string;
  createdAt: number;
}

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
  /** 按章节锚定的状态事件流；缺省视为空（旧记录不迁移）。 */
  stateEvents?: EntityStateEvent[];
  /** 作者锁定后 save_entity 不得改写设定卡核心字段（状态事件时间线仍可追加）。 */
  locked?: boolean;
  lockedAt?: number;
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

/** 分区长期记忆的五个分区（对应 research §13 的分区记忆模板）。 */
export type MemorySection = 'character' | 'item' | 'timeline' | 'foreshadow' | 'conflict';

/** 作品级长期记忆块：一条带来源章的事实/状态/未决冲突，不静默修改正文与其它块。 */
export interface MemoryBlock {
  id: string;
  workId: string;
  section: MemorySection;
  /** 记忆对象（人物/物品/时间线主题/伏笔/冲突主题）。 */
  subject: string;
  /** 可选属性名，如「当前状态」「数量」「境界」。 */
  key?: string;
  /** 记忆内容（单行）。 */
  content: string;
  /** 这条记忆来自第几章（1–9999）；读取时可按章过滤。 */
  sourceChapter: number;
  createdAt: number;
  updatedAt: number;
}

/** 正文快照：覆写/回滚前保留的章节原文，可按 id 回滚。 */
export interface ChapterSnapshot {
  id: string;
  workId: string;
  path: string;
  chapterNo: number;
  title: string;
  content: string;
  reason: string;
  createdAt: number;
}

export type WorkEventType =
  | 'chapter_saved'
  | 'chapter_snapshot'
  | 'chapter_rollback'
  | 'chapter_outline_saved'
  | 'entity_saved'
  | 'entity_state_recorded'
  | 'entity_lock_changed'
  | 'entity_deleted'
  | 'foreshadow_saved'
  | 'foreshadow_resolved'
  | 'foreshadow_deleted'
  | 'memory_recorded'
  | 'memory_updated'
  | 'memory_deleted'
  | 'document_edited'
  | 'document_deleted'
  | 'context_compacted'
  | 'plan_submitted'
  | 'plan_approved'
  | 'review_annotation_created'
  | 'review_annotation_accepted'
  | 'review_annotation_ignored'
  | 'deai_rewrite_applied'
  | 'deai_rewrite_rejected'
  | 'goal_completed';

/** 作品级关键事件（append-only；只追加、不修改或删除单条）。 */
export interface WorkEvent {
  id: string;
  workId: string;
  type: WorkEventType;
  summary: string;
  data?: Record<string, string | number | boolean | null>;
  createdAt: number;
}

export type ReviewAnnotationType =
  | 'continuity'
  | 'character'
  | 'logic'
  | 'pacing'
  | 'style'
  | 'typo'
  | 'foreshadow'
  | 'other';
export type ReviewSeverity = 'high' | 'medium' | 'low';
export type ReviewAnnotationStatus = 'open' | 'accepted' | 'ignored';

/**
 * 结构化审稿批注：定位到章节正文的字符区间（start 含 / end 不含，JS 字符串偏移），
 * quote 必须与原文区间逐字一致；replacement 是建议改法，接受时才写回正文并先留快照。
 */
export interface ReviewAnnotation {
  id: string;
  workId: string;
  path: string;
  chapterNo: number;
  type: ReviewAnnotationType;
  severity: ReviewSeverity;
  start: number;
  end: number;
  quote: string;
  replacement: string;
  note: string;
  status: ReviewAnnotationStatus;
  createdAt: number;
  updatedAt: number;
  appliedSnapshotId?: string;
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
  /**
   * 本轮各模型步骤中 input + output 的最大值。步级守卫可能在末步裁剪历史，
   * 轮末 contextTokens 会低于下一轮首步将发送的完整上下文；跨轮判断需参考此峰值。
   */
  peakContextTokens?: number;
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

export type VectorRecordKind = 'chunk' | 'summary' | 'entity';

/** 作品级向量索引记录：按需重建，不参与作品导出。 */
export interface VectorRecord {
  id: string;
  workId: string;
  kind: VectorRecordKind;
  /** 来源标识：doc:<path> / chapter:<no> / entity:<id>，同一来源可有多块 chunk。 */
  sourceKey: string;
  path?: string;
  chapterNo?: number;
  entityId?: string;
  title: string;
  text: string;
  embedding: number[];
  dims: number;
  configKey: string;
  contentHash: string;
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
  /** 连接级手动开关：为 true 时在请求体写 Anthropic 风格 cache_control 断点。 */
  cacheControl?: boolean;
}

export const DEFAULT_MODEL_SETTINGS: ModelSettings = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  headersJson: '',
};
