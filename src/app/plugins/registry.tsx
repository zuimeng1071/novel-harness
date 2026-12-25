import { createElement, type ComponentType } from 'react';
import type { HarnessRepository } from '../../core/repository.js';
import {
  DEFAULT_WEB_SEARCH_BASE_URL,
  isWebSearchEnabled,
  normalizeWebSearchBaseUrl,
  normalizeWebSearchSettings,
  validateWebSearchBaseUrl,
  WEB_SEARCH_PLUGIN_ID,
  type WebSearchSettings,
} from '../../core/web-search-settings.js';
import { IconSearch, IconSpark } from '../icons.js';
import { WebSearchPluginPanel } from './WebSearchPluginPanel.js';
import { VectorSearchPluginPanel } from './VectorSearchPluginPanel.js';
import {
  isVectorEnabled,
  normalizeVectorBaseUrl,
  normalizeVectorSettings,
  validateVectorSettings,
  VECTOR_PLUGIN_ID,
  type VectorSearchSettings,
} from '../../core/vector-settings.js';

/** 插件 id → 草稿 / 已保存配置；具体形状由各插件自己的 normalize 保证。 */
export type PluginSettingsMap = Record<string, unknown>;

export interface PluginPanelProps<TConfig> {
  value: TConfig;
  onChange: (next: TConfig) => void;
}

/** 单个插件的定义契约（泛型版，供 definePlugin 擦除类型）。 */
export interface PluginDefinition<TConfig> {
  id: string;
  name: string;
  summary: string;
  Icon: ComponentType<{ size?: number; className?: string }>;
  normalize(raw: unknown): TConfig;
  /** 校验草稿；返回错误文案或 null。应先于 normalize 调用，避免非法输入被容错吞掉。 */
  validate(config: TConfig): string | null;
  isEnabled(config: TConfig): boolean;
  setEnabled(config: TConfig, enabled: boolean): TConfig;
  /** 供设置脏检查使用的可比较快照（忽略空白差异，保留非法输入原文）。 */
  comparable(config: TConfig): unknown;
  ConfigPanel: ComponentType<PluginPanelProps<TConfig>>;
}

/** 注册表消费方看到的类型擦除版本，不需要知道具体配置类型。 */
export interface RegisteredPlugin {
  id: string;
  name: string;
  summary: string;
  Icon: ComponentType<{ size?: number; className?: string }>;
  normalize(raw: unknown): unknown;
  validate(config: unknown): string | null;
  isEnabled(config: unknown): boolean;
  setEnabled(config: unknown, enabled: boolean): unknown;
  comparable(config: unknown): unknown;
  ConfigPanel: ComponentType<{ value: unknown; onChange: (next: unknown) => void }>;
}

/** 把强类型插件定义擦除成注册表项；类型断言只出现在这一个边界函数里。 */
export function definePlugin<TConfig>(definition: PluginDefinition<TConfig>): RegisteredPlugin {
  const ConfigPanel: RegisteredPlugin['ConfigPanel'] = ({ value, onChange }) =>
    createElement(definition.ConfigPanel, {
      value: value as TConfig,
      onChange: (next: TConfig) => onChange(next),
    });
  return {
    id: definition.id,
    name: definition.name,
    summary: definition.summary,
    Icon: definition.Icon,
    normalize: (raw) => definition.normalize(raw),
    validate: (config) => definition.validate(config as TConfig),
    isEnabled: (config) => definition.isEnabled(config as TConfig),
    setEnabled: (config, enabled) => definition.setEnabled(config as TConfig, enabled),
    comparable: (config) => definition.comparable(config as TConfig),
    ConfigPanel,
  };
}

function webSearchComparable(config: WebSearchSettings): unknown {
  const apiKey = typeof config.apiKey === 'string' ? config.apiKey.trim() : '';
  const rawBaseUrl = typeof config.baseUrl === 'string' ? config.baseUrl.trim() : '';
  const baseUrl =
    rawBaseUrl === ''
      ? DEFAULT_WEB_SEARCH_BASE_URL
      : validateWebSearchBaseUrl(rawBaseUrl) !== null
        ? `invalid:${rawBaseUrl}`
        : normalizeWebSearchBaseUrl(rawBaseUrl);
  return {
    apiKey,
    baseUrl,
    enabled: isWebSearchEnabled({ apiKey, enabled: config.enabled === true }),
  };
}

function vectorComparable(config: VectorSearchSettings): unknown {
  const rawBaseUrl = typeof config.baseUrl === 'string' ? config.baseUrl.trim() : '';
  let baseUrl = `invalid:${rawBaseUrl}`;
  try {
    baseUrl = normalizeVectorBaseUrl(rawBaseUrl);
  } catch {
    // 非法地址保留原文参与脏检查与保存校验
  }
  return {
    provider: config.provider,
    apiKey: typeof config.apiKey === 'string' ? config.apiKey.trim() : '',
    baseUrl,
    model: typeof config.model === 'string' ? config.model.trim() : '',
    chapterThreshold: config.chapterThreshold,
    entityThreshold: config.entityThreshold,
    enabled: isVectorEnabled({ ...config, enabled: config.enabled === true }),
  };
}

export const WEB_SEARCH_PLUGIN: RegisteredPlugin = definePlugin<WebSearchSettings>({
  id: WEB_SEARCH_PLUGIN_ID,
  name: '联网搜索',
  summary: '让模型按需搜索公开互联网并抓取网页资料。',
  Icon: IconSearch,
  normalize: normalizeWebSearchSettings,
  validate: (config) => validateWebSearchBaseUrl(typeof config.baseUrl === 'string' ? config.baseUrl : ''),
  isEnabled: (config) => isWebSearchEnabled(config),
  setEnabled: (config, enabled) => ({ ...config, enabled }),
  comparable: webSearchComparable,
  ConfigPanel: WebSearchPluginPanel,
});

export const VECTOR_SEARCH_PLUGIN: RegisteredPlugin = definePlugin<VectorSearchSettings>({
  id: VECTOR_PLUGIN_ID,
  name: '向量检索',
  summary: '按语义检索设定与前文；新章节摘要与设定卡自动查重预警，供模型判断是否修改。',
  Icon: IconSpark,
  normalize: normalizeVectorSettings,
  validate: (config) => validateVectorSettings(config),
  isEnabled: (config) => isVectorEnabled(config),
  setEnabled: (config, enabled) => ({ ...config, enabled }),
  comparable: vectorComparable,
  ConfigPanel: VectorSearchPluginPanel,
});

/** 内置插件注册表：后续新增插件只需在这里追加一项并实现自己的配置页组件。 */
export const PLUGIN_DEFINITIONS: readonly RegisteredPlugin[] = [WEB_SEARCH_PLUGIN, VECTOR_SEARCH_PLUGIN];

/** 把任意草稿 / 已保存映射归一化成完整映射（缺项回落各插件默认配置）。 */
export function normalizePluginSettings(raw: PluginSettingsMap | undefined): PluginSettingsMap {
  const next: PluginSettingsMap = {};
  for (const plugin of PLUGIN_DEFINITIONS) {
    next[plugin.id] = plugin.normalize(raw?.[plugin.id]);
  }
  return next;
}

/** 从仓库读取全部已注册插件配置并归一化。 */
export async function loadPluginSettings(repo: HarnessRepository): Promise<PluginSettingsMap> {
  const entries = await Promise.all(
    PLUGIN_DEFINITIONS.map(async (plugin) => [plugin.id, await repo.getPluginSettings(plugin.id)] as const),
  );
  return normalizePluginSettings(Object.fromEntries(entries));
}

export interface PluginSavePreparation {
  settings: PluginSettingsMap | null;
  error: string | null;
  pluginId: string | null;
}

/**
 * 保存前逐个校验并归一化插件草稿；校验先于归一化，非法 Base URL 不会被容错默认值掩盖。
 * 错误文案自带插件名，便于设置弹窗直接展示。
 */
export function preparePluginSettingsForSave(draft: PluginSettingsMap): PluginSavePreparation {
  const settings: PluginSettingsMap = {};
  for (const plugin of PLUGIN_DEFINITIONS) {
    const raw = draft[plugin.id] ?? plugin.normalize(undefined);
    const message = plugin.validate(raw);
    if (message !== null) {
      return { settings: null, error: `${plugin.name}：${message}`, pluginId: plugin.id };
    }
    settings[plugin.id] = plugin.normalize(raw);
  }
  return { settings, error: null, pluginId: null };
}

/** 脏检查用指纹：所有已注册插件按 id 归一化为可比较快照。 */
export function comparablePluginSettings(raw: PluginSettingsMap | undefined): PluginSettingsMap {
  const comparable: PluginSettingsMap = {};
  for (const plugin of PLUGIN_DEFINITIONS) {
    comparable[plugin.id] = plugin.comparable(raw?.[plugin.id] ?? plugin.normalize(undefined));
  }
  return comparable;
}
