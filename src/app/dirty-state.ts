import {
  normalizeGenerationPreferences,
  type GenerationPreferences,
} from '../core/preferences.js';
import type { ModelCatalog } from '../core/model-catalog.js';
import {
  effectivePromptText,
  normalizePromptText,
  PROMPT_PARTS,
  type PromptOverrides,
} from '../core/prompt-settings.js';
import { normalizeMcpSettings, type McpSettings } from '../core/mcp-settings.js';
import type { ConfirmDialogOptions } from './dialog-service.js';
import { comparablePluginSettings, type PluginSettingsMap } from './plugins/registry.js';

/**
 * 设置草稿是否相对基线有实质修改（忽略连接/模型的时间戳与表面空白）。
 * 插件草稿 / 基线为可选参数：旧的四参数调用照常工作，未传时按各插件默认配置比较。
 */
export function isSettingsDirty(
  draftCatalog: ModelCatalog,
  draftPreferences: GenerationPreferences,
  baselineCatalog: ModelCatalog,
  baselinePreferences: GenerationPreferences,
  draftPlugins?: PluginSettingsMap,
  baselinePlugins?: PluginSettingsMap,
): boolean {
  const fingerprint = (
    catalog: ModelCatalog,
    preferences: GenerationPreferences,
    plugins: PluginSettingsMap | undefined,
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
      plugins: comparablePluginSettings(plugins),
    });
  return (
    fingerprint(draftCatalog, draftPreferences, draftPlugins) !==
    fingerprint(baselineCatalog, baselinePreferences, baselinePlugins)
  );
}

/** 按八段生效文案比较草稿与已保存值，忽略空白差异。 */
export function isPromptOverridesDirty(draft: PromptOverrides, baseline: PromptOverrides): boolean {
  const fingerprint = (overrides: PromptOverrides): string =>
    JSON.stringify(PROMPT_PARTS.map((part) => normalizePromptText(effectivePromptText(part.key, overrides))));
  return fingerprint(draft) !== fingerprint(baseline);
}

/** MCP 服务器草稿是否与已保存值有差异（按归一化后的服务器列表比较）。 */
export function isMcpSettingsDirty(draft: McpSettings, baseline: McpSettings): boolean {
  return JSON.stringify(normalizeMcpSettings(draft)) !== JSON.stringify(normalizeMcpSettings(baseline));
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

/** 放弃未保存修改的统一危险确认请求；dirty=false 时由调用方直接放行，不弹窗。 */
export function discardDraftRequest(label: string): ConfirmDialogOptions {
  return {
    title: '放弃未保存的修改？',
    message: `「${label}」有未保存的修改，继续操作将丢失这些修改。`,
    confirmLabel: '放弃修改',
    cancelLabel: '继续编辑',
    tone: 'danger',
  };
}
