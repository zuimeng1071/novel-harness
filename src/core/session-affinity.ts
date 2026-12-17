import { newId } from './ids.js';

/**
 * 平台级会话亲和（prompt-cache sticky routing）：
 * - OpenCode Console / Go：必须/推荐 x-opencode-session；Go 要求每个请求都带。
 * - OpenRouter：x-session-id（等价于请求体 session_id；body 优先，本项目用头，不碰 body）。
 * - xAI：Chat Completions 用 x-grok-conv-id 头（prompt_cache_key 仅用于其 Responses API）。
 * - OpenAI 官方：Chat Completions 请求体 prompt_cache_key（最多 64 字符）。
 * 其他网关（DeepSeek / Gemini / 自建等）自动缓存或无需亲和字段，不发送任何额外内容。
 */
export type SessionAffinityKind = 'opencode' | 'openrouter' | 'xai' | 'openai';

export const SESSION_AFFINITY_MAX_CHARS = 64;

const HEADER_BY_KIND: Readonly<Record<Exclude<SessionAffinityKind, 'openai'>, string>> = {
  opencode: 'x-opencode-session',
  openrouter: 'x-session-id',
  xai: 'x-grok-conv-id',
};

function fnv1a(text: string, seed: number): string {
  let hash = seed;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** 稳定、对上游安全的会话键；内部 session id 通常已 ≤64 字符。超长时用确定性短哈希。 */
export function sessionAffinityKey(sessionId: string | null | undefined): string {
  const clean = (sessionId ?? '').trim();
  if (clean === '') return '';
  if (Array.from(clean).length <= SESSION_AFFINITY_MAX_CHARS) return clean;
  return `pck_${fnv1a(clean, 0x811c9dc5)}_${fnv1a(clean, 0x9e3779b9)}`;
}

/** 临时调用（测试连接/模型列表/无会话上下文）使用的一次性键；不跨请求共享。 */
export function createOneShotAffinityKey(): string {
  return sessionAffinityKey(newId('oneshot'));
}

export function sessionAffinityKindFor(baseUrl: string): SessionAffinityKind | null {
  let host = '';
  try {
    host = new URL(baseUrl.trim()).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (host === 'opencode.ai' || host.endsWith('.opencode.ai')) return 'opencode';
  if (host === 'openrouter.ai' || host.endsWith('.openrouter.ai')) return 'openrouter';
  if (host === 'api.x.ai') return 'xai';
  if (host === 'api.openai.com') return 'openai';
  return null;
}

/** 只返回该平台需要自动附加的请求头；OpenAI 用请求体字段，不在此返回。 */
export function sessionAffinityHeaders(baseUrl: string, affinityKey: string): Record<string, string> {
  const kind = sessionAffinityKindFor(baseUrl);
  const key = sessionAffinityKey(affinityKey);
  if (kind === null || kind === 'openai' || key === '') return {};
  return { [HEADER_BY_KIND[kind]]: key };
}

/** 自定义请求头大小写不敏感地优先；自动亲和头只在用户没有显式指定时添加。 */
export function mergeSessionAffinityHeaders(
  baseUrl: string,
  customHeaders: Record<string, string>,
  affinityKey: string,
): Record<string, string> {
  const auto = sessionAffinityHeaders(baseUrl, affinityKey);
  if (Object.keys(auto).length === 0) return { ...customHeaders };
  const result: Record<string, string> = { ...customHeaders };
  const customNames = new Set(Object.keys(customHeaders).map((name) => name.toLowerCase()));
  for (const [name, value] of Object.entries(auto)) {
    if (!customNames.has(name.toLowerCase())) result[name] = value;
  }
  return result;
}

/** OpenAI 官方 Chat Completions：在请求体写 prompt_cache_key；已有值时尊重原值。 */
export function applySessionAffinityToBody(
  body: Record<string, unknown>,
  baseUrl: string,
  affinityKey: string,
): Record<string, unknown> {
  const key = sessionAffinityKey(affinityKey);
  if (key === '' || sessionAffinityKindFor(baseUrl) !== 'openai') return body;
  const existing = body.prompt_cache_key;
  if (typeof existing === 'string' && existing.trim() !== '') return body;
  return { ...body, prompt_cache_key: key };
}
