/**
 * Explicit prompt-cache breakpoints for OpenAI-compatible chat requests.
 *
 * Some gateways only write prompt cache when the request carries Anthropic
 * style `cache_control` markers. The markers are opt-in per connection; this
 * transform never guesses from the model or provider.
 */

const EPHEMERAL_CACHE_CONTROL = { type: 'ephemeral' } as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasCacheControl(record: Record<string, unknown>): boolean {
  return record.cache_control !== undefined && record.cache_control !== null;
}

interface DecoratedMessage {
  readonly message: Record<string, unknown>;
  readonly changed: boolean;
}

/**
 * Mark the last non-empty text content of one message with an ephemeral
 * cache breakpoint, converting string content to a text-part array.
 * Returns null when the message carries no markable text; returns
 * `changed: false` when its last text content already has a marker.
 */
function decorateMessageText(message: Record<string, unknown>): DecoratedMessage | null {
  const content = message.content;
  if (typeof content === 'string') {
    if (content.length === 0) return null;
    return {
      changed: true,
      message: {
        ...message,
        content: [{ type: 'text', text: content, cache_control: { ...EPHEMERAL_CACHE_CONTROL } }],
      },
    };
  }
  if (!Array.isArray(content)) return null;
  let targetIndex = -1;
  for (let index = content.length - 1; index >= 0; index -= 1) {
    const part = content[index];
    if (isRecord(part) && part.type === 'text' && typeof part.text === 'string' && part.text.length > 0) {
      targetIndex = index;
      break;
    }
  }
  if (targetIndex < 0) return null;
  const target = content[targetIndex] as Record<string, unknown>;
  if (hasCacheControl(target)) return { changed: false, message };
  const parts = [...content];
  parts[targetIndex] = { ...target, cache_control: { ...EPHEMERAL_CACHE_CONTROL } };
  return { changed: true, message: { ...message, content: parts } };
}

function markSystemMessage(messages: unknown[]): boolean {
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (!isRecord(message)) continue;
    if (message.role !== 'system' && message.role !== 'developer') continue;
    const decorated = decorateMessageText(message);
    if (decorated === null) continue;
    if (decorated.changed) messages[index] = decorated.message;
    return decorated.changed;
  }
  return false;
}

function markLastTextualMessage(messages: unknown[]): boolean {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!isRecord(message)) continue;
    if (message.role !== 'user' && message.role !== 'assistant' && message.role !== 'tool') continue;
    const decorated = decorateMessageText(message);
    if (decorated === null) continue;
    if (decorated.changed) messages[index] = decorated.message;
    return decorated.changed;
  }
  return false;
}

function markLastTool(tools: unknown[]): boolean {
  if (tools.length === 0) return false;
  const lastIndex = tools.length - 1;
  const last = tools[lastIndex];
  if (!isRecord(last) || hasCacheControl(last)) return false;
  tools[lastIndex] = { ...last, cache_control: { ...EPHEMERAL_CACHE_CONTROL } };
  return true;
}

/**
 * Add explicit cache breakpoints to a chat-completions request body: the first
 * system/developer message with text, the last tool definition, and the last
 * user/assistant/tool message carrying non-empty text. Existing markers are
 * preserved and the input body is never mutated.
 * @param body - the outgoing chat-completions JSON body.
 * @returns a body with the breakpoints that could be placed.
 */
export function applyPromptCacheToBody(body: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...body };
  if (Array.isArray(body.messages)) {
    const messages = [...body.messages];
    const systemMarked = markSystemMessage(messages);
    const lastMarked = markLastTextualMessage(messages);
    if (systemMarked || lastMarked) next.messages = messages;
  }
  if (Array.isArray(body.tools)) {
    const tools = [...body.tools];
    if (markLastTool(tools)) next.tools = tools;
  }
  return next;
}
