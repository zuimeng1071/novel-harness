import { pruneMessages, type ModelMessage } from 'ai';
import { estimateTokensFromChars, estimatedCharsForTokens } from './context-config.js';

/** 步级守卫需要的上一步结果形状（与 AI SDK StepResult 兼容）。 */
export interface StepUsageSnapshot {
  usage?: { inputTokens?: number };
  response?: { messages?: readonly ModelMessage[] };
}

export interface GuardStepContextInput {
  messages: readonly ModelMessage[];
  steps: readonly StepUsageSnapshot[];
  thresholdTokens: number;
}

/** 旧工具调用/结果只保留最近多少条消息内的（与 pruneMessages 的 before-last-N-messages 对应）。 */
const STEP_TOOL_KEEP_LAST_MESSAGES = 2;
/** 单条工具结果最多占阈值 token 的多少比例（其余消息还需要空间）。 */
const STEP_RESULT_BUDGET_RATIO = 0.25;
const STEP_RESULT_MIN_CHARS = 800;
const STEP_RESULT_MAX_CHARS = 12_000;
const STEP_RESULT_CLIPPED_NOTE = '\n……（工具结果过长，已截断以适应上下文；请缩小 offset/limit 或分段读取）';
const STEP_OMITTED_NOTE =
  '（较早的对话与工具结果已为控制上下文长度而省略；请基于仍然保留的信息继续，必要时重新读取所需资料。）';

/** 把 ModelMessage 数组按与历史相同的 0.6 token/字符口径粗估。 */
export function estimateModelMessagesTokens(messages: readonly unknown[]): number {
  return estimateTokensFromChars(JSON.stringify(messages ?? []).length);
}

function clipText(text: string, maxChars: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  return `${chars.slice(0, Math.max(0, maxChars)).join('')}${STEP_RESULT_CLIPPED_NOTE}`;
}

/**
 * 只裁剪工具结果的输出正文；保留 tool-result 的 toolCallId/toolName 与调用配对。
 * 未超出时返回原对象（保持引用，便于判断是否有改动）。
 */
function clipToolResultOutput(output: unknown, maxChars: number): unknown {
  if (output === null || typeof output !== 'object') return output;
  const record = output as { type?: unknown; value?: unknown };
  if ((record.type === 'text' || record.type === 'error-text') && typeof record.value === 'string') {
    const clipped = clipText(record.value, maxChars);
    return clipped === record.value ? output : { ...record, value: clipped };
  }
  if (record.type === 'json' || record.type === 'error-json' || record.type === 'content') {
    let serialized: string;
    try {
      serialized = JSON.stringify(record.value ?? null);
    } catch {
      return output;
    }
    if (serialized === undefined || Array.from(serialized).length <= maxChars) return output;
    return { type: record.type === 'error-json' ? 'error-text' : 'text', value: clipText(serialized, maxChars) };
  }
  return output;
}

/** 清理旧工具调用/结果与推理，并把仍然保留的超长工具结果输出截到窗口相关上限。 */
function pruneAndClipStepMessages(messages: readonly ModelMessage[], thresholdTokens: number): ModelMessage[] {
  const pruned = pruneMessages({
    messages: [...messages],
    reasoning: 'before-last-message',
    toolCalls: `before-last-${STEP_TOOL_KEEP_LAST_MESSAGES}-messages`,
    emptyMessages: 'remove',
  });
  const maxResultChars = Math.max(
    STEP_RESULT_MIN_CHARS,
    Math.min(
      STEP_RESULT_MAX_CHARS,
      Math.floor(estimatedCharsForTokens(thresholdTokens * STEP_RESULT_BUDGET_RATIO)),
    ),
  );
  return pruned.map((message) => {
    if (message.role !== 'tool' && message.role !== 'assistant') return message;
    if (typeof message.content === 'string') return message;
    let changed = false;
    const content = message.content.map((part) => {
      const typed = part as { type?: string; output?: unknown };
      if (typed.type !== 'tool-result' || typed.output === undefined) return part;
      const clippedOutput = clipToolResultOutput(typed.output, maxResultChars);
      if (clippedOutput === typed.output) return part;
      changed = true;
      return { ...typed, output: clippedOutput };
    });
    if (!changed) return message;
    return { ...message, content } as ModelMessage;
  });
}

/** 预算下一步模型调用的 prompt 大小：可信上报 inputTokens + 上一步响应/工具结果估算；无锚点回退整段估算。 */
export function projectedStepTokens(messages: readonly ModelMessage[], steps: readonly StepUsageSnapshot[]): number {
  const last = steps[steps.length - 1];
  const reportedInput = last?.usage?.inputTokens;
  if (typeof reportedInput === 'number' && Number.isFinite(reportedInput) && reportedInput > 0) {
    return reportedInput + estimateModelMessagesTokens(last?.response?.messages ?? []);
  }
  return estimateModelMessagesTokens(messages);
}

/**
 * 工具循环的步级上下文守卫：
 * - 未超阈值返回 null（不修改 messages，保持前缀缓存）；
 * - 超阈值时先清旧推理/旧工具调用与结果、截断超长工具结果；
 * - 仍超则从最旧消息起按安全边界省略并插入一条说明性 user 消息（保证不会留下孤立的 tool 结果）。
 */
export function guardStepContext(input: GuardStepContextInput): ModelMessage[] | null {
  if (input.thresholdTokens <= 0 || input.messages.length === 0) return null;
  if (projectedStepTokens(input.messages, input.steps) <= input.thresholdTokens) return null;
  const compacted = pruneAndClipStepMessages(input.messages, input.thresholdTokens);
  if (estimateModelMessagesTokens(compacted) <= input.thresholdTokens) return compacted;
  const note: ModelMessage = { role: 'user', content: STEP_OMITTED_NOTE };
  for (let index = 1; index < compacted.length; index += 1) {
    if (compacted[index]!.role === 'tool') continue;
    const tail = [note, ...compacted.slice(index)];
    if (estimateModelMessagesTokens(tail) <= input.thresholdTokens) return tail;
  }
  return compacted;
}
