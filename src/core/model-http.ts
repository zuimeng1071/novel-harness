import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ModelSettings } from './types.js';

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

/** 从设置创建 OpenAI 兼容模型；只注入传入的 fetch（测试/平台适配器）与请求头。 */
export function createHarnessModel(settings: ModelSettings, fetchImpl?: typeof fetch) {
  if (settings.baseUrl.trim() === '') throw new Error('请先在设置里填写模型 Base URL');
  if (settings.model.trim() === '') throw new Error('请先在设置里填写模型名');
  const provider = createOpenAICompatible({
    name: 'novel-harness',
    baseURL: settings.baseUrl.trim(),
    apiKey: settings.apiKey,
    headers: parseCustomHeaders(settings.headersJson),
    ...(fetchImpl === undefined ? {} : { fetch: fetchImpl }),
  });
  return provider.chatModel(settings.model.trim());
}
