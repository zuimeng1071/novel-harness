import {
  normalizeGenerationPreferences,
  type GenerationPreferences,
} from '../core/preferences.js';
import type { ModelCatalog } from '../core/model-catalog.js';
import {
  normalizeWebSearchBaseUrl,
  normalizeWebSearchSettings,
  validateWebSearchBaseUrl,
  type WebSearchSettings,
} from '../core/web-search-settings.js';

/** 联网搜索草稿的可比较快照：合法地址按规范化结果比较，非法地址保留原文以便检测到修改。 */
function webSearchComparable(
  settings: WebSearchSettings | undefined,
): { apiKey: string; baseUrl: string } {
  const normalized = normalizeWebSearchSettings(settings);
  if (settings === undefined || typeof settings.baseUrl !== 'string') return normalized;
  const rawBase = settings.baseUrl.trim();
  if (rawBase === '') return normalized;
  try {
    return { apiKey: normalized.apiKey, baseUrl: normalizeWebSearchBaseUrl(rawBase) };
  } catch {
    return { apiKey: normalized.apiKey, baseUrl: `invalid:${rawBase}` };
  }
}

/**
 * 设置草稿是否相对基线有实质修改（忽略连接/模型的时间戳与表面空白）。
 * 联网搜索草稿/基线为可选参数：旧的四参数调用照常工作，未传时按空 Key + 默认地址比较。
 */
export function isSettingsDirty(
  draftCatalog: ModelCatalog,
  draftPreferences: GenerationPreferences,
  baselineCatalog: ModelCatalog,
  baselinePreferences: GenerationPreferences,
  draftWebSearch?: WebSearchSettings,
  baselineWebSearch?: WebSearchSettings,
): boolean {
  const fingerprint = (
    catalog: ModelCatalog,
    preferences: GenerationPreferences,
    webSearch: WebSearchSettings | undefined,
  ): string =>
    JSON.stringify({
      activeConnectionId: catalog.activeConnectionId,
      activeModelId: catalog.activeModelId,
      connections: catalog.connections.map((connection) => ({
        id: connection.id,
        name: connection.name.trim(),
        presetId: connection.presetId,
        baseUrl: connection.baseUrl.trim(),
        apiKey: connection.apiKey,
        headersJson: connection.headersJson.trim(),
        cacheControl: connection.cacheControl === true,
        models: connection.models.map((model) => ({
          id: model.id,
          modelId: model.modelId.trim(),
          label: (model.label ?? '').trim(),
          reasoningEffort: model.reasoningEffort ?? 'default',
          contextWindowTokens: model.contextWindowTokens ?? null,
        })),
      })),
      preferences: normalizeGenerationPreferences(preferences),
      webSearch: webSearchComparable(webSearch),
    });
  return (
    fingerprint(draftCatalog, draftPreferences, draftWebSearch) !==
    fingerprint(baselineCatalog, baselinePreferences, baselineWebSearch)
  );
}

export type WebSearchSavePreparation =
  | { settings: WebSearchSettings; error: null }
  | { settings: null; error: string };

/**
 * 保存前校验并规范化联网搜索草稿：Base URL 非法时返回可读错误；
 * 空 Key 与空 Base URL 都是合法的（空地址回落官方默认值）。
 */
export function prepareWebSearchSettingsForSave(draft: WebSearchSettings): WebSearchSavePreparation {
  const error = validateWebSearchBaseUrl(draft.baseUrl);
  if (error !== null) return { settings: null, error };
  return { settings: normalizeWebSearchSettings(draft), error: null };
}

export interface SkillDraftComparable {
  name: string;
  title: string;
  description: string;
  content: string;
  enabled: boolean;
  modes: readonly string[];
  resources?: readonly unknown[];
}

/** Skill 编辑器字段是否相对打开时基线有修改（名字/标题/描述去首尾空白，正文逐字比较）。 */
export function isSkillEditorDirty(editor: SkillDraftComparable, baseline: SkillDraftComparable): boolean {
  return (
    JSON.stringify({
      name: editor.name.trim(),
      title: editor.title.trim(),
      description: editor.description.trim(),
      content: editor.content,
      enabled: editor.enabled,
      modes: [...editor.modes].sort(),
      resources: editor.resources ?? [],
    }) !==
    JSON.stringify({
      name: baseline.name.trim(),
      title: baseline.title.trim(),
      description: baseline.description.trim(),
      content: baseline.content,
      enabled: baseline.enabled,
      modes: [...baseline.modes].sort(),
      resources: baseline.resources ?? [],
    })
  );
}

/**
 * 有未保存修改时确认是否放弃：dirty=false 直接允许；有 dirty 时调用 confirm（默认 window.confirm，无浏览器时允许）。
 */
export function confirmDiscardDraft(
  label: string,
  dirty: boolean,
  confirmImpl?: (message: string) => boolean,
): boolean {
  if (!dirty) return true;
  const ask =
    confirmImpl ??
    (typeof window !== 'undefined' && typeof window.confirm === 'function'
      ? (message: string) => window.confirm(message)
      : () => true);
  return ask(`「${label}」有未保存的修改，继续操作将丢失这些修改。确定放弃修改吗？`);
}
