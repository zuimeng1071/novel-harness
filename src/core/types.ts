import type { UIMessage } from 'ai';
import type { ReasoningEffort } from './reasoning.js';

/** 四种创作技能。会话初始为 null（通用），选了模式后只影响系统提示，不锁工具。 */
export type SessionMode = 'idea' | 'framework' | 'short' | 'long';

export interface Session {
  id: string;
  title: string;
  mode: SessionMode | null;
  /** 绑定的作品 id；未绑定为 null（仍可普通聊天，工具写作品前需绑定/新建）。 */
  workspaceId: string | null;
  /** 上下文压缩后的旧对话摘要；作为稳定系统前缀的一部分。 */
  contextSummary?: string;
  /** 被摘要覆盖到的最后一条消息 id；其后的消息才按原文发给模型。 */
  contextCutoffMessageId?: string;
  contextCompactedAt?: number;
  createdAt: number;
  updatedAt: number;
}

/** 一部作品/书：对话可随时绑定或解绑，文档归属于它，而不是归属于某场对话。 */
export interface Work {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface HarnessMessageMetadata {
  status?: 'done' | 'interrupted' | 'error';
  error?: string;
  /** 这次回复在开始输出前自动重试了几次（没有重试则省略）。 */
  retries?: number;
  /** 会话上下文压缩后插入的提示消息：只在界面显示，不进模型历史。 */
  compactionNotice?: boolean;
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

/** 空会话时展示的模式列表。 */
export const SESSION_MODE_VALUES: readonly SessionMode[] = ['idea', 'framework', 'short', 'long'];
