import { newId } from './ids.js';
import { normalizeBaseUrl } from './model-http.js';
import { normalizeReasoningEffort, type ReasoningEffort } from './reasoning.js';
import {
  DEFAULT_PROVIDER_PRESET_ID,
  getProviderPreset,
  inferProviderPresetId,
} from './provider-presets.js';
import { DEFAULT_MODEL_SETTINGS, type ModelSettings } from './types.js';
import {
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  normalizeContextWindowTokens,
} from './context-config.js';

/** 某条连接下的一个可选模型（模型区分的最小单位）。 */
export interface ModelProfile {
  id: string;
  /** 发给网关的模型 ID，例如 deepseek-flash。 */
  modelId: string;
  /** 可选显示名；不填就显示 modelId。 */
  label?: string;
  /** 通用思考强度枚举；default 表示请求里不发送，跟随模型默认。 */
  reasoningEffort?: ReasoningEffort;
  /** 该模型的上下文窗口（tokens）；用于上下文占用估算与自动压缩触发，旧数据缺省按 128K 归一化。 */
  contextWindowTokens?: number;
  createdAt: number;
  updatedAt: number;
}

/** 一条模型连接：一个网关地址 + 一组请求配置 + 它下面的一组模型。 */
export interface ModelConnection {
  id: string;
  name: string;
  presetId: string;
  baseUrl: string;
  apiKey: string;
  headersJson: string;
  /** 主动写提示词缓存（cache_control）的仅连接级开关，默认关闭。 */
  cacheControl: boolean;
  models: ModelProfile[];
  createdAt: number;
  updatedAt: number;
}

export interface ModelCatalog {
  connections: ModelConnection[];
  activeConnectionId: string | null;
  activeModelId: string | null;
}

export interface ResolvedModel {
  connection: ModelConnection;
  model: ModelProfile;
  /** 规范化后的当前模型上下文窗口（tokens）。 */
  contextWindowTokens: number;
  /** 供 agent / compaction 使用的最小运行时配置。 */
  settings: ModelSettings;
}

export const EMPTY_MODEL_CATALOG: ModelCatalog = {
  connections: [],
  activeConnectionId: null,
  activeModelId: null,
};

export function createModelProfile(
  modelId: string,
  now = Date.now(),
  reasoningEffort: ReasoningEffort = 'default',
  contextWindowTokens: number = DEFAULT_CONTEXT_WINDOW_TOKENS,
): ModelProfile {
  const clean = modelId.trim();
  return {
    id: newId('model'),
    modelId: clean,
    reasoningEffort,
    contextWindowTokens: normalizeContextWindowTokens(contextWindowTokens),
    createdAt: now,
    updatedAt: now,
  };
}

/** 从厂商预设新建一条连接（不落库）；只带模板信息，不含任何密钥。 */
export function createConnectionFromPreset(
  presetId: string,
  options: { name?: string; apiKey?: string; now?: number } = {},
): ModelConnection {
  const preset = getProviderPreset(presetId) ?? getProviderPreset('custom')!;
  const now = options.now ?? Date.now();
  const models = preset.suggestedModels.map((modelId) => createModelProfile(modelId, now));
  return {
    id: newId('conn'),
    name: options.name?.trim() || preset.name,
    presetId: preset.id,
    baseUrl: preset.baseUrl,
    apiKey: options.apiKey ?? '',
    headersJson: '',
    cacheControl: false,
    models,
    createdAt: now,
    updatedAt: now,
  };
}

export function createDefaultModelCatalog(now = Date.now()): ModelCatalog {
  const connection = createConnectionFromPreset(DEFAULT_PROVIDER_PRESET_ID, { now });
  const first = connection.models[0] ?? null;
  return {
    connections: [connection],
    activeConnectionId: first === null ? null : connection.id,
    activeModelId: first?.id ?? null,
  };
}

export function isDefaultLegacySettings(settings: ModelSettings): boolean {
  return (
    normalizeBaseUrl(settings.baseUrl) === normalizeBaseUrl(DEFAULT_MODEL_SETTINGS.baseUrl) &&
    settings.apiKey.trim() === DEFAULT_MODEL_SETTINGS.apiKey &&
    settings.model.trim() === DEFAULT_MODEL_SETTINGS.model &&
    settings.headersJson.trim() === DEFAULT_MODEL_SETTINGS.headersJson
  );
}

/** 旧版扁平设置（baseUrl/key/model/headers）→ 一条连接 + 一个模型。 */
export function catalogFromLegacySettings(settings: ModelSettings, now = Date.now()): ModelCatalog {
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  const presetId = inferProviderPresetId(baseUrl);
  const preset = getProviderPreset(presetId);
  const modelId = settings.model.trim();
  const connection: ModelConnection = {
    id: newId('conn'),
    name: preset?.name ?? '默认连接',
    presetId,
    baseUrl,
    apiKey: settings.apiKey.trim(),
    headersJson: settings.headersJson,
    cacheControl: false,
    models: [],
    createdAt: now,
    updatedAt: now,
  };
  if (baseUrl !== '' && modelId !== '') {
    connection.models.push(createModelProfile(modelId, now));
  }
  const active = connection.models[0] ?? null;
  return {
    connections: [connection],
    activeConnectionId: active === null ? null : connection.id,
    activeModelId: active?.id ?? null,
  };
}

/** 深拷贝，避免设置弹层里的草稿修改直接污染 hook 的当前状态。 */
export function cloneModelCatalog(catalog: ModelCatalog): ModelCatalog {
  return {
    connections: catalog.connections.map((connection) => ({
      ...connection,
      models: connection.models.map((model) => ({ ...model })),
    })),
    activeConnectionId: catalog.activeConnectionId,
    activeModelId: catalog.activeModelId,
  };
}

/**
 * 清洗/补全持久化或弹层草稿：保证 id 唯一、同一连接内模型不重名、
 * activeConnectionId / activeModelId 指向有效且匹配的一对。没有模型的连接无法被设为当前。
 */
export function normalizeModelCatalog(
  raw: unknown,
  now = Date.now(),
  options: { fallbackContextWindowTokens?: number } = {},
): ModelCatalog {
  const source = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const fallbackContextWindowTokens = normalizeContextWindowTokens(
    options.fallbackContextWindowTokens,
    DEFAULT_CONTEXT_WINDOW_TOKENS,
  );
  const rawConnections = Array.isArray(source.connections) ? source.connections : [];
  const usedConnectionIds = new Set<string>();
  const usedProfileIds = new Set<string>();
  const connections: ModelConnection[] = [];

  for (const rawConnection of rawConnections) {
    if (rawConnection === null || typeof rawConnection !== 'object') continue;
    const item = rawConnection as Record<string, unknown>;
    let connectionId = typeof item.id === 'string' && item.id.trim() !== '' ? item.id.trim() : newId('conn');
    while (usedConnectionIds.has(connectionId)) connectionId = newId('conn');
    usedConnectionIds.add(connectionId);

    const baseUrl = typeof item.baseUrl === 'string' ? normalizeBaseUrl(item.baseUrl) : '';
    const presetId = (() => {
      if (typeof item.presetId === 'string' && getProviderPreset(item.presetId) !== null) return item.presetId;
      return inferProviderPresetId(baseUrl);
    })();
    const preset = getProviderPreset(presetId);
    const models: ModelProfile[] = [];
    const seenModelIds = new Set<string>();
    const rawModels = Array.isArray(item.models) ? item.models : [];
    for (const rawModel of rawModels) {
      const modelObject =
        typeof rawModel === 'string'
          ? { modelId: rawModel }
          : rawModel !== null && typeof rawModel === 'object'
            ? (rawModel as Record<string, unknown>)
            : null;
      if (modelObject === null) continue;
      const modelId = typeof modelObject.modelId === 'string' ? modelObject.modelId.trim() : '';
      if (modelId === '' || seenModelIds.has(modelId)) continue;
      seenModelIds.add(modelId);
      let profileId =
        typeof modelObject.id === 'string' && modelObject.id.trim() !== '' ? modelObject.id.trim() : newId('model');
      while (usedProfileIds.has(profileId)) profileId = newId('model');
      usedProfileIds.add(profileId);
      const createdAt =
        typeof modelObject.createdAt === 'number' && Number.isFinite(modelObject.createdAt)
          ? modelObject.createdAt
          : now;
      const updatedAt =
        typeof modelObject.updatedAt === 'number' && Number.isFinite(modelObject.updatedAt)
          ? modelObject.updatedAt
          : createdAt;
      const label = typeof modelObject.label === 'string' && modelObject.label.trim() !== ''
        ? modelObject.label.trim()
        : undefined;
      const reasoningEffort = normalizeReasoningEffort(modelObject.reasoningEffort);
      models.push({
        id: profileId,
        modelId,
        ...(label === undefined ? {} : { label }),
        reasoningEffort,
        contextWindowTokens: normalizeContextWindowTokens(modelObject.contextWindowTokens, fallbackContextWindowTokens),
        createdAt,
        updatedAt,
      });
    }

    const createdAt =
      typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? item.createdAt : now;
    const updatedAt =
      typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : createdAt;
    const name =
      (typeof item.name === 'string' && item.name.trim() !== '' ? item.name.trim() : '') ||
      preset?.name ||
      '未命名连接';
    connections.push({
      id: connectionId,
      name,
      presetId,
      baseUrl,
      apiKey: typeof item.apiKey === 'string' ? item.apiKey.trim() : '',
      headersJson: typeof item.headersJson === 'string' ? item.headersJson : '',
      cacheControl: item.cacheControl === true,
      models,
      createdAt,
      updatedAt,
    });
  }

  let activeConnection: ModelConnection | undefined;
  let activeModel: ModelProfile | undefined;
  const requestedConnectionId = typeof source.activeConnectionId === 'string' ? source.activeConnectionId : null;
  const requestedModelId = typeof source.activeModelId === 'string' ? source.activeModelId : null;
  if (requestedConnectionId !== null && requestedModelId !== null) {
    activeConnection = connections.find((connection) => connection.id === requestedConnectionId);
    activeModel = activeConnection?.models.find((model) => model.id === requestedModelId);
  }
  if (activeConnection === undefined || activeModel === undefined) {
    activeConnection = connections.find((connection) => connection.models.length > 0);
    activeModel = activeConnection?.models[0];
  }
  return {
    connections,
    activeConnectionId: activeConnection !== undefined && activeModel !== undefined ? activeConnection.id : null,
    activeModelId: activeConnection !== undefined && activeModel !== undefined ? activeModel.id : null,
  };
}

/** 解析当前生效连接与模型；没有有效的一对时返回 null。 */
export function resolveActiveModel(catalog: ModelCatalog): ResolvedModel | null {
  if (catalog.activeConnectionId === null || catalog.activeModelId === null) return null;
  const connection = catalog.connections.find((item) => item.id === catalog.activeConnectionId);
  if (connection === undefined) return null;
  const model = connection.models.find((item) => item.id === catalog.activeModelId);
  if (model === undefined) return null;
  const baseUrl = normalizeBaseUrl(connection.baseUrl);
  if (baseUrl === '') return null;
  return {
    connection,
    model,
    contextWindowTokens: normalizeContextWindowTokens(model.contextWindowTokens),
    settings: {
      baseUrl,
      apiKey: connection.apiKey,
      model: model.modelId,
      headersJson: connection.headersJson,
      reasoningEffort: normalizeReasoningEffort(model.reasoningEffort),
      cacheControl: connection.cacheControl === true,
    },
  };
}

/**
 * 当前模型是否已具备发起请求的最小配置：有可用的 baseUrl/模型，并且
 * 需要密钥的厂商模板已填写 API Key（Ollama/LM Studio/自定义允许留空）。
 */
export function isActiveModelConfigured(catalog: ModelCatalog): boolean {
  const active = resolveActiveModel(catalog);
  if (active === null) return false;
  const preset = getProviderPreset(active.connection.presetId) ?? getProviderPreset('custom')!;
  return preset.apiKeyOptional || active.settings.apiKey.trim() !== '';
}

/** 弹层删掉当前连接/模型后：把 active 回退到第一条有模型的连接。 */
export function ensureActiveModelSelection(catalog: ModelCatalog): ModelCatalog {
  const activeConnection = catalog.connections.find((item) => item.id === catalog.activeConnectionId);
  const activeModel = activeConnection?.models.find((item) => item.id === catalog.activeModelId);
  if (activeConnection !== undefined && activeModel !== undefined) return catalog;
  const fallbackConnection = catalog.connections.find((item) => item.models.length > 0);
  const fallbackModel = fallbackConnection?.models[0];
  return {
    ...catalog,
    activeConnectionId: fallbackConnection?.id ?? null,
    activeModelId: fallbackModel?.id ?? null,
  };
}
