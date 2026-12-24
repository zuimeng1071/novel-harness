import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ModelSettings } from './types.js';
import { applyReasoningToBody, normalizeReasoningEffort } from './reasoning.js';
import { applyPromptCacheToBody } from './prompt-cache.js';
import {
  applySessionAffinityToBody,
  createOneShotAffinityKey,
  mergeSessionAffinityHeaders,
  sessionAffinityKey,
} from './session-affinity.js';

/** 规范化用户填写的接口根地址：去掉首尾空白/末尾斜线；误贴完整 /chat/completions 时退回根地址。 */
export function normalizeBaseUrl(raw: string): string {
  let url = raw.trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(url)) {
    url = url.replace(/\/chat\/completions$/i, '');
  }
  return url.replace(/\/+$/, '');
}

/** 把相对路径接到 Base URL 后（Base URL 可能带 /v1、/api/v3 等路径）。 */
export function endpointUrl(baseUrl: string, path: string): string {
  return `${normalizeBaseUrl(baseUrl)}/${path.replace(/^\/+/, '')}`;
}

export function parseCustomHeaders(raw: string): Record<string, string> {
  const text = raw.trim();
  if (text === '') return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('自定义请求头必须是合法的 JSON 对象，例如 {"X-Route":"novel"}');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('自定义请求头必须是 JSON 对象');
  }
  const headers: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (key.trim() === '' || (typeof item !== 'string' && typeof item !== 'number')) {
      throw new Error('自定义请求头的每个值都必须是字符串');
    }
    headers[key] = String(item);
  }
  return headers;
}

export interface CreateHarnessModelOptions {
  /** 当前聊天会话 id；用于 OpenCode/OpenRouter/xAI/OpenAI 的会话亲和与缓存复用。 */
  sessionId?: string;
}

/**
 * 从设置创建 OpenAI 兼容模型；只注入传入的 fetch（测试/平台适配器）与请求头。
 * 已识别的网关会自动附加会话亲和头/字段；用户自定义请求头优先。
 */
export function createHarnessModel(
  settings: ModelSettings,
  fetchImpl?: typeof fetch,
  options: CreateHarnessModelOptions = {},
) {
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  if (baseUrl === '') throw new Error('请先在设置里填写模型 Base URL');
  if (settings.model.trim() === '') throw new Error('请先在设置里填写模型名');
  const affinityKey = sessionAffinityKey(options.sessionId) || createOneShotAffinityKey();
  const customHeaders = parseCustomHeaders(settings.headersJson);
  const provider = createOpenAICompatible({
    name: 'novel-harness',
    baseURL: baseUrl,
    apiKey: settings.apiKey,
    // 流式回复也要在末尾回传 usage，底部会话用量才有真实数据；不支持该选项的网关会返回明确错误。
    includeUsage: true,
    headers: mergeSessionAffinityHeaders(baseUrl, customHeaders, affinityKey),
    transformRequestBody: (body) => {
      const transformed = applySessionAffinityToBody(
        applyReasoningToBody(
          body as Record<string, unknown>,
          baseUrl,
          normalizeReasoningEffort(settings.reasoningEffort),
        ),
        baseUrl,
        affinityKey,
      );
      return settings.cacheControl === true ? applyPromptCacheToBody(transformed) : transformed;
    },
    ...(fetchImpl === undefined ? {} : { fetch: fetchImpl }),
  });
  return provider.chatModel(settings.model.trim());
}
