import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ModelCatalog, ModelConnection, ModelProfile } from '../core/model-catalog.js';
import {
  CONTEXT_WINDOW_MAX_TOKENS,
  CONTEXT_WINDOW_MIN_TOKENS,
  CONTEXT_WINDOW_PRESET_OPTIONS,
  formatContextWindowLabel,
  kiloTokensToTokens,
  normalizeContextWindowTokens,
  tokensToKiloTokens,
} from '../core/context-config.js';
import type { HarnessRepository } from '../core/repository.js';
import {
  cloneModelCatalog,
  createConnectionFromPreset,
  createModelProfile,
  ensureActiveModelSelection,
  normalizeModelCatalog,
  resolveActiveModel,
} from '../core/model-catalog.js';
import { normalizeBaseUrl, parseCustomHeaders } from '../core/model-http.js';
import {
  fetchModelList,
  testModelConnection,
  type ConnectionTestResult,
} from '../core/model-service.js';
import {
  getProviderPreset,
  PROVIDER_PRESETS,
  type ProviderPreset,
} from '../core/provider-presets.js';
import {
  normalizeGenerationPreferences,
  validateGenerationPreferences,
  type GenerationPreferences,
} from '../core/preferences.js';
import {
  normalizeReasoningEffort,
  REASONING_EFFORT_LABELS,
  REASONING_EFFORT_OPTIONS,
  type ReasoningEffort,
} from '../core/reasoning.js';
import { resolvePlatformFetch } from '../platform/fetch.js';
import { EnumSelect } from './Select.js';
import { SettingsParameters } from './SettingsParameters.js';
import { SkillsSettings } from './SkillsSettings.js';
import { SystemPromptsSettings } from './SystemPromptsSettings.js';
import { McpSettings } from './McpSettings.js';
import { AboutSettings } from './AboutSettings.js';
import {
  discardDraftRequest,
  isPromptOverridesDirty,
  isMcpSettingsDirty,
  isSettingsDirty,
} from './dirty-state.js';
import {
  findPromptValidationIssue,
  normalizePromptOverrides,
  type PromptOverrides,
  type PromptPartKey,
} from '../core/prompt-settings.js';
import { appDialogs } from './dialog-service.js';
import { useModalFocus } from './modal-focus.js';
import { nextTabIndexForKey } from './tabs.js';
import { InfoTip } from './InfoTip.js';
import { BACK_PRIORITY_SETTINGS, useBackLayer } from './back-navigation.js';
import { PluginsSettings } from './plugins/PluginsSettings.js';
import {
  normalizePluginSettings,
  preparePluginSettingsForSave,
  type PluginSettingsMap,
} from './plugins/registry.js';
import {
  normalizeMcpSettings,
  validateMcpSettings,
  type McpSettings as McpSettingsConfig,
} from '../core/mcp-settings.js';
import {
  IconAlert,
  IconCheck,
  IconChevronDown,
  IconClose,
  IconEye,
  IconEyeOff,
  IconFileText,
  IconInfo,
  IconMcp,
  IconPlus,
  IconPlug,
  IconRefresh,
  IconSliders,
  IconSpark,
  IconTrash,
  IconPuzzle,
} from './icons.js';

interface SettingsDialogProps {
  open: boolean;
  catalog: ModelCatalog;
  preferences: GenerationPreferences;
  /** 已保存的全局系统提示词覆盖项。 */
  promptOverrides?: PromptOverrides;
  /** 已保存的 MCP 服务器配置。 */
  mcpSettings?: McpSettingsConfig;
  repo: HarnessRepository | null;
  onClose: () => void;
  onSave: (
    catalog: ModelCatalog,
    preferences: GenerationPreferences,
    pluginSettings?: PluginSettingsMap,
    promptOverrides?: PromptOverrides,
    mcpSettings?: McpSettingsConfig,
  ) => Promise<void> | void;
  /** 当前已保存的插件配置映射；缺省时按各插件默认配置处理。 */
  pluginSettings?: PluginSettingsMap;
  /** 「关于软件」里的使用引导入口；由 App 注入。 */
  onStartGuide?: () => void;
  /** Android 专属的「后台运行」区块（放在“参数”Tab）；桌面与浏览器不传。 */
  androidBackground?: ReactNode;
}

type TestState = { status: 'idle' | 'running' | 'success' | 'error'; message: string };
type ModelField = 'name' | 'baseUrl' | 'apiKey' | 'headersJson';
type SettingsTab = 'models' | 'parameters' | 'prompts' | 'plugins' | 'mcp' | 'skills' | 'about';

const IDLE_TEST: TestState = { status: 'idle', message: '' };
const NO_PROMPT_OVERRIDES: PromptOverrides = {};
const NO_MCP_SETTINGS: McpSettingsConfig = { servers: [] };
const SETTINGS_TABS: ReadonlyArray<{ id: SettingsTab; label: string }> = [
  { id: 'models', label: '模型与连接' },
  { id: 'parameters', label: '参数' },
  { id: 'prompts', label: '系统提示词' },
  { id: 'plugins', label: '插件' },
  { id: 'mcp', label: 'MCP' },
  { id: 'skills', label: 'Skills' },
  { id: 'about', label: '关于软件' },
];

function settingsTabIcon(id: SettingsTab) {
  if (id === 'models') return <IconPlug size={15} />;
  if (id === 'parameters') return <IconSliders size={15} />;
  if (id === 'prompts') return <IconSpark size={15} />;
  if (id === 'plugins') return <IconPuzzle size={15} />;
  if (id === 'mcp') return <IconMcp size={15} />;
  if (id === 'skills') return <IconFileText size={15} />;
  return <IconInfo size={15} />;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function endpointError(baseUrl: string, headersJson: string): string | null {
  const clean = normalizeBaseUrl(baseUrl);
  if (clean === '') return '请填写 Base URL';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'Base URL 只支持 http:// 或 https://';
    }
  } catch {
    return 'Base URL 必须是 http:// 或 https:// 开头的完整地址';
  }
  try {
    parseCustomHeaders(headersJson);
  } catch (error) {
    return messageOf(error);
  }
  return null;
}

function fullConnectionError(connection: ModelConnection): string | null {
  if (connection.name.trim() === '') return '连接名称不能为空';
  return endpointError(connection.baseUrl, connection.headersJson);
}

function ProviderBadge({ preset }: { preset: ProviderPreset }) {
  return <span className={`provider-badge provider-badge--${preset.vibe}`}>{preset.badge}</span>;
}

function PresetPicker({ onChoose }: { onChoose: (presetId: string) => void }) {
  return (
    <div className="preset-picker">
      <div className="preset-picker__head">
        <h3>
          <span className="field__label-row">
            新建连接
            <InfoTip label="新建连接说明">
              选一个快捷厂商模板，或从自定义网关开始。模板只预填地址和示例模型名，不含密钥；没有密钥也能先建连接，填好 Key 后可点「测试连接」验证。所有配置只保存在本机。
            </InfoTip>
          </span>
        </h3>
        <p>选一个快捷模板，或从自定义网关开始。</p>
      </div>
      <div className="preset-grid">
        {PROVIDER_PRESETS.map((preset) => (
          <button
            type="button"
            className={`preset-card preset-card--${preset.vibe}`}
            key={preset.id}
            onClick={() => onChoose(preset.id)}
          >
            <ProviderBadge preset={preset} />
            <span className="preset-card__copy">
              <strong>{preset.name}</strong>
              <small>{preset.baseUrl || '填写自己的 Base URL'}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

interface ConnectionListProps {
  connections: ModelConnection[];
  selectedId: string | null;
  activeConnectionId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
}

function ConnectionList({
  connections,
  selectedId,
  activeConnectionId,
  onSelect,
  onNew,
}: ConnectionListProps) {
  return (
    <aside className="settings-sidebar" aria-label="模型连接列表">
      <div className="settings-sidebar__head">
        <span className="settings-sidebar__title">
          连接
          <InfoTip label="连接说明">连接代表网关与密钥；模型挂在连接下。聊天使用当前选中的连接和模型。所有配置只保存在本机。</InfoTip>
        </span>
        <button type="button" className="button button--ghost button--small" onClick={onNew}>
          <IconPlus size={12} />
          新建连接
        </button>
      </div>
      <div className="connection-list">
        {connections.length === 0 && (
          <div className="connection-list__empty">还没有连接。从右侧的快捷厂商开始，或在手机上点上方新建。</div>
        )}
        {connections.map((connection) => {
          const preset = getProviderPreset(connection.presetId) ?? getProviderPreset('custom')!;
          const active = connection.id === activeConnectionId;
          return (
            <button
              type="button"
              key={connection.id}
              className={`connection-item${connection.id === selectedId ? ' connection-item--selected' : ''}`}
              aria-current={connection.id === selectedId ? 'true' : undefined}
              onClick={() => onSelect(connection.id)}
            >
              <ProviderBadge preset={preset} />
              <span className="connection-item__text">
                <strong>{connection.name}</strong>
                <span>{connection.models.length} 个模型 · {preset.name}</span>
              </span>
              {active && <span className="connection-item__current">使用中</span>}
            </button>
          );
        })}
      </div>
    </aside>
  );
}

interface BasicsProps {
  connection: ModelConnection;
  preset: ProviderPreset;
  isActive: boolean;
  showKey: boolean;
  onToggleShowKey: () => void;
  onChange: (field: ModelField, value: string) => void;
  onCacheControlChange: (enabled: boolean) => void;
  onTest: () => void;
  testing: boolean;
  testState: TestState;
}

function ConnectionBasics({
  connection,
  preset,
  isActive,
  showKey,
  onToggleShowKey,
  onChange,
  onCacheControlChange,
  onTest,
  testing,
  testState,
}: BasicsProps) {
  const headersOpen = connection.headersJson.trim() !== '';
  return (
    <>
      <div className="settings-editor__head">
        <ProviderBadge preset={preset} />
        <div className="settings-editor__heading">
          <div className="settings-editor__title-row">
            <h3>{connection.name.trim() || '未命名连接'}</h3>
            {isActive && <span className="current-pill">当前使用</span>}
          </div>
          <p>{preset.name} · {preset.hint}</p>
        </div>
      </div>

      <div className="field-grid">
        <label className="field">
          <span className="field__label">连接名称</span>
          <input
            name="connectionName"
            value={connection.name}
            maxLength={40}
            placeholder="例如：DeepSeek 写作用"
            spellCheck={false}
            onChange={(event) => onChange('name', event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field__label field__label-row">
            Base URL
            <InfoTip label="Base URL 说明">OpenAI 兼容根地址；填完整 /chat/completions 地址也会自动去掉该后缀。</InfoTip>
          </span>
          <input
            name="connectionBaseUrl"
            value={connection.baseUrl}
            placeholder="https://api.example.com/v1"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => onChange('baseUrl', event.target.value)}
          />
        </label>
      </div>

      <label className="field">
        <span className="field__label field__label-row">
          API Key
          <InfoTip label="API Key 说明">
            {preset.apiKeyOptional ? '这个模板的 API Key 可以留空。' : '只保存在本机，不写日志、不进导出；本机存储未加密。'}
          </InfoTip>
        </span>
        <div className="field-with-action">
          <input
            name="connectionApiKey"
            type={showKey ? 'text' : 'password'}
            value={connection.apiKey}
            placeholder={preset.keyPlaceholder}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => onChange('apiKey', event.target.value)}
          />
          <button
            type="button"
            className="field__icon-button"
            aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
            title={showKey ? '隐藏 API Key' : '显示 API Key'}
            onClick={onToggleShowKey}
          >
            {showKey ? <IconEyeOff size={16} /> : <IconEye size={16} />}
          </button>
        </div>
      </label>

      <label className="switch-row">
        <span className="switch-row__copy">
          <span className="field__label-row">
            <strong>主动写缓存（cache_control）</strong>
            <InfoTip label="主动写缓存说明">
              开启后，在这条连接的每次模型请求里，给 system、最后一个工具定义和最后一条带文本的消息加上 Anthropic 风格的 cache_control 断点；只应在确认网关和模型支持该字段时开启，否则可能直接报错。默认关闭。
            </InfoTip>
          </span>
          <small>仅在网关支持 cache_control 时开启。</small>
        </span>
        <input
          type="checkbox"
          className="switch"
          checked={connection.cacheControl === true}
          aria-label="主动写缓存（cache_control）"
          onChange={(event) => onCacheControlChange(event.target.checked)}
        />
      </label>

      <details className="settings-advanced" open={headersOpen}>
        <summary>
          <span>自定义请求头（可选）</span>
          <IconChevronDown size={14} className="settings-advanced__chevron" />
        </summary>
        <label className="field">
          <span className="field__label field__label-row">
            请求头 JSON
            <InfoTip label="自定义请求头说明">JSON 对象；自定义 Authorization 头会优先于上面的 API Key。留空即可。</InfoTip>
          </span>
          <textarea
            name="connectionHeaders"
            value={connection.headersJson}
            rows={3}
            spellCheck={false}
            placeholder={'{\n  "X-Route": "novel"\n}'}
            onChange={(event) => onChange('headersJson', event.target.value)}
          />
        </label>
      </details>

      <div className="connection-actions">
        <button
          type="button"
          className="button button--ghost"
          disabled={testing}
          onClick={onTest}
        >
          {testing ? <span className="spinner spinner--small" aria-hidden="true" /> : <IconPlug size={15} />}
          {testing ? '正在测试…' : '测试连接'}
        </button>
        {testState.status !== 'idle' && (
          <div className={`test-result test-result--${testState.status}`} role="status">
            {testState.status === 'success' && <IconCheck size={15} />}
            {testState.status === 'error' && <IconAlert size={15} />}
            <span>{testState.message}</span>
          </div>
        )}
      </div>
    </>
  );
}

interface ModelsProps {
  connection: ModelConnection;
  isActive: boolean;
  activeModelId: string | null;
  showActiveTag: boolean;
  manualModel: string;
  onManualModelChange: (value: string) => void;
  onAddManual: (event: FormEvent<HTMLFormElement>) => void;
  modelError: string | null;
  onSelectModel: (modelId: string) => void;
  onSetEffort: (profileId: string, effort: ReasoningEffort) => void;
  onSetContextWindow: (profileId: string, tokens: number) => void;
  onRemoveModel: (profileId: string) => void;
  onFetch: () => void;
  fetching: boolean;
  listError: string | null;
  fetched: { models: string[]; query: string } | null;
  onQueryChange: (value: string) => void;
  onAddFetched: (modelId: string) => void;
  onCloseFetched: () => void;
}

function ContextWindowTuning({
  profile,
  onChange,
}: {
  profile: ModelProfile;
  onChange: (tokens: number) => void;
}) {
  const tokens = normalizeContextWindowTokens(profile.contextWindowTokens);
  const matchedPreset = CONTEXT_WINDOW_PRESET_OPTIONS.find((option) => option.tokens === tokens);
  const [customOpen, setCustomOpen] = useState(matchedPreset === undefined);
  const [customValue, setCustomValue] = useState(() => String(tokensToKiloTokens(tokens)));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const next = normalizeContextWindowTokens(profile.contextWindowTokens);
    setCustomOpen(!CONTEXT_WINDOW_PRESET_OPTIONS.some((option) => option.tokens === next));
    setCustomValue(String(tokensToKiloTokens(next)));
    setError(null);
  }, [profile.id]);
  const options = [
    ...CONTEXT_WINDOW_PRESET_OPTIONS.map((option) => ({ value: String(option.kilo), label: option.label })),
    { value: 'custom', label: '自定义…' },
  ];
  const selectedValue = customOpen ? 'custom' : matchedPreset === undefined ? 'custom' : String(matchedPreset.kilo);

  function choose(next: string): void {
    if (next === 'custom') {
      setCustomOpen(true);
      setCustomValue(String(tokensToKiloTokens(tokens)));
      setError(null);
      return;
    }
    const preset = CONTEXT_WINDOW_PRESET_OPTIONS.find((option) => String(option.kilo) === next);
    if (preset === undefined) return;
    setCustomOpen(false);
    setCustomValue(String(preset.kilo));
    setError(null);
    onChange(preset.tokens);
  }

  function changeCustom(raw: string): void {
    setCustomValue(raw);
    const parsed = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      setError('请输入 K tokens 数值');
      return;
    }
    const nextTokens = kiloTokensToTokens(parsed);
    if (nextTokens < CONTEXT_WINDOW_MIN_TOKENS || nextTokens > CONTEXT_WINDOW_MAX_TOKENS) {
      setError(`范围 ${CONTEXT_WINDOW_MIN_TOKENS / 1000}K–${CONTEXT_WINDOW_MAX_TOKENS / 1000}K tokens`);
      return;
    }
    setError(null);
    onChange(nextTokens);
  }

  return (
    <div className="model-window-tuning">
      <EnumSelect
        label={`${profile.modelId} 的上下文窗口`}
        className="model-tuning__select"
        value={selectedValue}
        options={options}
        onChange={choose}
      />
      {customOpen && (
        <span className="model-window-tuning__custom">
          <input
            type="number"
            inputMode="decimal"
            step="0.1"
            min={CONTEXT_WINDOW_MIN_TOKENS / 1000}
            max={CONTEXT_WINDOW_MAX_TOKENS / 1000}
            value={customValue}
            aria-label="自定义上下文窗口（K tokens）"
            onChange={(event) => changeCustom(event.target.value)}
          />
          <span className="model-tuning__hint">K tokens</span>
        </span>
      )}
      {error !== null && (
        <span className="model-tuning__error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

function ModelsSection({
  connection,
  isActive,
  activeModelId,
  showActiveTag,
  manualModel,
  onManualModelChange,
  onAddManual,
  modelError,
  onSelectModel,
  onSetEffort,
  onSetContextWindow,
  onRemoveModel,
  onFetch,
  fetching,
  listError,
  fetched,
  onQueryChange,
  onAddFetched,
  onCloseFetched,
}: ModelsProps) {
  const query = fetched?.query.trim().toLowerCase() ?? '';
  const filteredModels =
    fetched === null || query === ''
      ? fetched?.models ?? []
      : fetched.models.filter((model) => model.toLowerCase().includes(query));
  const existingIds = new Set(connection.models.map((model) => model.modelId));
  const activeProfile =
    showActiveTag && isActive
      ? connection.models.find((model) => model.id === activeModelId)
      : undefined;
  return (
    <section className="model-section" aria-labelledby="models-heading">
      <div className="model-section__head">
        <div>
          <h4 id="models-heading">这条连接下的模型</h4>
          <p>点一个模型设为当前使用。</p>
        </div>
        <button
          type="button"
          className="button button--ghost button--small"
          disabled={fetching}
          onClick={onFetch}
        >
          {fetching ? <span className="spinner spinner--small" aria-hidden="true" /> : <IconRefresh size={14} />}
          {fetching ? '获取中…' : '获取模型列表'}
        </button>
      </div>

      {connection.models.length === 0 ? (
        <div className="model-empty">还没有模型。点「获取模型列表」从网关拉取，或在下面手动添加。</div>
      ) : (
        <div className="model-list" role="listbox" aria-label="已添加的模型">
          {connection.models.map((model) => {
            const current = showActiveTag && isActive && model.id === activeModelId;
            return (
              <div className={`model-row${current ? ' model-row--active' : ''}`} key={model.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={current}
                  className="model-row__select"
                  onClick={() => onSelectModel(model.id)}
                >
                  <span className="model-radio" aria-hidden="true">{current && <IconCheck size={12} />}</span>
                  <span className="model-row__id">{model.modelId}</span>
                  {normalizeReasoningEffort(model.reasoningEffort) !== 'default' && (
                    <span className="model-row__effort">
                      {REASONING_EFFORT_LABELS[normalizeReasoningEffort(model.reasoningEffort)]}
                    </span>
                  )}
                  <span className="model-row__effort model-row__window">
                    {formatContextWindowLabel(normalizeContextWindowTokens(model.contextWindowTokens))}
                  </span>
                  {current && <span className="model-row__tag">当前</span>}
                </button>
                <button
                  type="button"
                  className="icon-button model-row__remove"
                  aria-label={`移除模型 ${model.modelId}`}
                  title="从这条连接移除"
                  onClick={() => onRemoveModel(model.id)}
                >
                  <IconTrash size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {connection.models.length > 0 && (
        <div className={`model-tuning${activeProfile === undefined ? ' model-tuning--empty' : ''}`}>
          {activeProfile === undefined ? (
            <span className="model-tuning__title">
              模型参数
              <InfoTip label="模型参数说明">点一个模型设为当前，再设置它的思考强度与上下文窗口。</InfoTip>
            </span>
          ) : (
            <>
              <div className="model-tuning__copy">
                <span className="model-tuning__title">
                  思考强度
                  <InfoTip label="思考强度说明">
                    {activeProfile.modelId} · 统一档位按当前网关映射；跟随模型默认时不发送任何强度字段。
                  </InfoTip>
                </span>
              </div>
              <EnumSelect
                label="思考强度"
                className="model-tuning__select"
                value={normalizeReasoningEffort(activeProfile.reasoningEffort)}
                options={REASONING_EFFORT_OPTIONS}
                onChange={(next) => onSetEffort(activeProfile.id, next)}
              />
            </>
          )}
        </div>
      )}

      {activeProfile !== undefined && (
        <div className="model-tuning">
          <div className="model-tuning__copy">
            <span className="model-tuning__title">
              上下文窗口
              <InfoTip label="上下文窗口说明">
                {activeProfile.modelId} 当前为 {formatContextWindowLabel(normalizeContextWindowTokens(activeProfile.contextWindowTokens))} tokens。
                用于底部上下文占用百分比与自动压缩触发，不会随请求发送给模型。
              </InfoTip>
            </span>
            <span className="model-tuning__hint">单位 K tokens；可选预设或自定义。</span>
          </div>
          <ContextWindowTuning
            key={activeProfile.id}
            profile={activeProfile}
            onChange={(tokens) => onSetContextWindow(activeProfile.id, tokens)}
          />
        </div>
      )}

      <form className="model-add" onSubmit={onAddManual}>
        <input
          name="manualModelId"
          value={manualModel}
          placeholder="手动添加模型 ID，例如 deepseek-flash"
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => onManualModelChange(event.target.value)}
        />
        <button type="submit" className="button button--ghost button--small" disabled={manualModel.trim() === ''}>
          <IconPlus size={13} />
          添加模型
        </button>
      </form>
      {modelError !== null && <div className="inline-feedback inline-feedback--error" role="alert">{modelError}</div>}
      {listError !== null && <div className="inline-feedback inline-feedback--error" role="alert">{listError}</div>}

      {fetched !== null && (
        <div className="fetched-models">
          <div className="fetched-models__head">
            <span>网关返回 {fetched.models.length} 个模型</span>
            <input
              name="modelFilter"
              value={fetched.query}
              placeholder="搜索模型…"
              aria-label="搜索获取到的模型"
              spellCheck={false}
              onChange={(event) => onQueryChange(event.target.value)}
            />
            <button type="button" className="text-button" onClick={onCloseFetched}>收起</button>
          </div>
          <div className="fetched-models__list" role="listbox" aria-label="网关返回的模型">
            {filteredModels.length === 0 && <div className="fetched-models__empty">没有匹配的模型</div>}
            {filteredModels.map((modelId) => {
              const added = existingIds.has(modelId);
              return (
                <button
                  type="button"
                  className="fetched-model"
                  key={modelId}
                  role="option"
                  aria-selected={added && isActive && connection.models.find((item) => item.modelId === modelId)?.id === activeModelId}
                  onClick={() => onAddFetched(modelId)}
                >
                  <span className="fetched-model__id">{modelId}</span>
                  <span className={`fetched-model__action${added ? ' fetched-model__action--added' : ''}`}>
                    {added ? <><IconCheck size={12} />使用</> : <><IconPlus size={12} />添加</>}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

/** 设置弹层：模型与连接、参数、系统提示词、插件、MCP、Skills 与关于软件。 */
export function SettingsDialog({
  open,
  catalog,
  preferences,
  promptOverrides = NO_PROMPT_OVERRIDES,
  mcpSettings = NO_MCP_SETTINGS,
  repo,
  onClose,
  onSave,
  pluginSettings,
  onStartGuide,
  androidBackground,
}: SettingsDialogProps) {
  const [draft, setDraft] = useState<ModelCatalog>(catalog);
  const [draftPreferences, setDraftPreferences] = useState<GenerationPreferences>(preferences);
  const baselinePromptOverrides = normalizePromptOverrides(promptOverrides);
  const [draftPromptOverrides, setDraftPromptOverrides] = useState<PromptOverrides>(() => ({ ...baselinePromptOverrides }));
  const [selectedPromptKey, setSelectedPromptKey] = useState<PromptPartKey>('base');
  const [draftPlugins, setDraftPlugins] = useState<PluginSettingsMap>(() =>
    normalizePluginSettings(pluginSettings),
  );
  const baselineMcpSettings = normalizeMcpSettings(mcpSettings);
  const [draftMcpSettings, setDraftMcpSettings] = useState<McpSettingsConfig>(() =>
    normalizeMcpSettings(mcpSettings),
  );
  const baselinePlugins = normalizePluginSettings(pluginSettings);
  const [activeTab, setActiveTab] = useState<SettingsTab>('models');
  const [selectedId, setSelectedId] = useState<string | null>(
    catalog.activeConnectionId ?? catalog.connections[0]?.id ?? null,
  );
  const [showKey, setShowKey] = useState(false);
  const [manualModel, setManualModel] = useState('');
  const [modelError, setModelError] = useState<string | null>(null);
  const [testState, setTestState] = useState<TestState>(IDLE_TEST);
  const [fetching, setFetching] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [fetched, setFetched] = useState<{ models: string[]; query: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const configVersionRef = useRef(0);
  const testTokenRef = useRef(0);
  const fetchTokenRef = useRef(0);
  const skillModalOpenRef = useRef(false);
  const closingRef = useRef(false);
  const skipPropsHydrationRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const handleSkillModalChange = useCallback((open: boolean): void => {
    skillModalOpenRef.current = open;
  }, []);
  const dirty = isSettingsDirty(
    draft,
    draftPreferences,
    catalog,
    preferences,
    draftPlugins,
    baselinePlugins,
  ) || isPromptOverridesDirty(draftPromptOverrides, baselinePromptOverrides)
    || isMcpSettingsDirty(draftMcpSettings, baselineMcpSettings);
  const requestClose = (): void => {
    if (saving || closingRef.current) return;
    if (!dirty) {
      onClose();
      return;
    }
    closingRef.current = true;
    void appDialogs
      .confirm(discardDraftRequest('设置'))
      .then((confirmed) => {
        if (confirmed) onClose();
      })
      .finally(() => {
        closingRef.current = false;
      });
  };
  useBackLayer(open, requestClose, BACK_PRIORITY_SETTINGS);
  useModalFocus({ open, dialogRef, onClose: requestClose });

  // 打开以及初始配置到位时刷新草稿；保存成功后父级会回传 props，只跳过那一次重置，保留页签与选择。
  useEffect(() => {
    if (!open) {
      skipPropsHydrationRef.current = false;
      configVersionRef.current += 1;
      return;
    }
    if (skipPropsHydrationRef.current) {
      skipPropsHydrationRef.current = false;
      return;
    }
    const fresh = cloneModelCatalog(catalog);
    setDraft(fresh);
    setDraftPreferences({ ...normalizeGenerationPreferences(preferences) });
    setDraftPromptOverrides({ ...normalizePromptOverrides(promptOverrides) });
    setSelectedPromptKey('base');
    setDraftPlugins(normalizePluginSettings(pluginSettings));
    setDraftMcpSettings(normalizeMcpSettings(mcpSettings));
    setActiveTab('models');
    setSelectedId(catalog.activeConnectionId ?? fresh.connections[0]?.id ?? null);
    setShowKey(false);
    setManualModel('');
    setModelError(null);
    setTestState(IDLE_TEST);
    setFetching(false);
    setListError(null);
    setFetched(null);
    setSaving(false);
    setSaveError(null);
    skillModalOpenRef.current = false;
    closingRef.current = false;
    configVersionRef.current += 1;
  }, [open, catalog, preferences, promptOverrides, pluginSettings, mcpSettings]);

  useEffect(() => {
    if (!open) return;
    const tab = document.getElementById(`settings-tab-${activeTab}`);
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [open, activeTab]);

  if (!open) return null;

  const selectedConnection = draft.connections.find((connection) => connection.id === selectedId) ?? null;
  const preset = selectedConnection === null
    ? null
    : getProviderPreset(selectedConnection.presetId) ?? getProviderPreset('custom')!;

  function invalidateNetworkResults(): void {
    configVersionRef.current += 1;
    testTokenRef.current += 1;
    fetchTokenRef.current += 1;
    setFetching(false);
    setTestState(IDLE_TEST);
    setListError(null);
    setFetched(null);
    setModelError(null);
  }

  function focusConnection(id: string | null): void {
    invalidateNetworkResults();
    setSelectedId(id);
    setShowKey(false);
    setManualModel('');
  }

  function updateConnection(id: string, update: (connection: ModelConnection) => ModelConnection): void {
    setDraft((previous) => ({
      ...previous,
      connections: previous.connections.map((connection) => (connection.id === id ? update(connection) : connection)),
    }));
  }

  function editField(field: ModelField, value: string): void {
    if (selectedId === null) return;
    if (field !== 'name') invalidateNetworkResults();
    updateConnection(selectedId, (connection) => ({ ...connection, [field]: value, updatedAt: Date.now() }));
    if (field !== 'name') setTestState(IDLE_TEST);
  }

  function setConnectionCacheControl(enabled: boolean): void {
    if (selectedId === null) return;
    updateConnection(selectedId, (connection) => ({
      ...connection,
      cacheControl: enabled,
      updatedAt: Date.now(),
    }));
    invalidateNetworkResults();
  }

  function choosePreset(presetId: string): void {
    const connection = createConnectionFromPreset(presetId, { now: Date.now() });
    const firstModel = connection.models[0] ?? null;
    setDraft((previous) => ({
      ...previous,
      connections: [...previous.connections, connection],
      activeConnectionId: firstModel === null ? previous.activeConnectionId : connection.id,
      activeModelId: firstModel === null ? previous.activeModelId : firstModel.id,
    }));
    focusConnection(connection.id);
  }

  function handleNewConnection(): void {
    focusConnection(null);
  }

  function activateModel(connectionId: string, profileId: string): void {
    setDraft((previous) => ({ ...previous, activeConnectionId: connectionId, activeModelId: profileId }));
    setTestState(IDLE_TEST);
    configVersionRef.current += 1;
  }

  function selectModel(profileId: string): void {
    if (selectedId === null) return;
    activateModel(selectedId, profileId);
  }

  function addModel(modelId: string): void {
    const id = modelId.trim();
    const connection = selectedConnection;
    if (id === '' || connection === null) return;
    const existing = connection.models.find((model) => model.modelId === id);
    if (existing !== undefined) {
      activateModel(connection.id, existing.id);
      setModelError(`模型 ${id} 已在列表里，已设为当前。`);
      return;
    }
    const profile: ModelProfile = createModelProfile(id);
    setDraft((previous) => {
      const next = {
        ...previous,
        connections: previous.connections.map((item) =>
          item.id === connection.id
            ? { ...item, models: [...item.models, profile], updatedAt: profile.updatedAt }
            : item,
        ),
        activeConnectionId: connection.id,
        activeModelId: profile.id,
      };
      return ensureActiveModelSelection(next);
    });
    setModelError(null);
    setTestState(IDLE_TEST);
    configVersionRef.current += 1;
  }

  function handleManualAdd(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const id = manualModel.trim();
    if (id === '') return;
    addModel(id);
    setManualModel('');
  }

  function handleAddFetched(modelId: string): void {
    addModel(modelId);
  }

  function setModelEffort(profileId: string, effort: ReasoningEffort): void {
    if (selectedId === null) return;
    updateConnection(selectedId, (connection) => ({
      ...connection,
      models: connection.models.map((model) =>
        model.id === profileId
          ? { ...model, reasoningEffort: normalizeReasoningEffort(effort), updatedAt: Date.now() }
          : model,
      ),
      updatedAt: Date.now(),
    }));
    setModelError(null);
  }

  function setModelContextWindow(profileId: string, tokens: number): void {
    if (selectedId === null) return;
    updateConnection(selectedId, (connection) => ({
      ...connection,
      models: connection.models.map((model) =>
        model.id === profileId
          ? { ...model, contextWindowTokens: normalizeContextWindowTokens(tokens), updatedAt: Date.now() }
          : model,
      ),
      updatedAt: Date.now(),
    }));
    setModelError(null);
  }

  function removeModel(profileId: string): void {
    if (selectedId === null) return;
    setDraft((previous) =>
      ensureActiveModelSelection({
        ...previous,
        connections: previous.connections.map((connection) =>
          connection.id === selectedId
            ? { ...connection, models: connection.models.filter((model) => model.id !== profileId), updatedAt: Date.now() }
            : connection,
        ),
      }),
    );
    setModelError(null);
    setTestState(IDLE_TEST);
    configVersionRef.current += 1;
  }

  async function removeSelectedConnection(): Promise<void> {
    const connection = selectedConnection;
    if (connection === null) return;
    const confirmed = await appDialogs.confirm({
      title: `删除连接「${connection.name}」？`,
      message: `将删除这条连接及其 ${connection.models.length} 个模型。`,
      details: ['点击「保存并使用」后生效；点「取消」会放弃本次删除。'],
      confirmLabel: '删除连接',
      tone: 'danger',
    });
    if (!confirmed) return;
    const remaining = draft.connections.filter((item) => item.id !== connection.id);
    const nextDraft = ensureActiveModelSelection({ ...draft, connections: remaining });
    setDraft(nextDraft);
    const nextSelected =
      nextDraft.connections.find((item) => item.id === draft.activeConnectionId)?.id ??
      nextDraft.connections[0]?.id ??
      null;
    focusConnection(nextSelected);
  }

  async function handleTest(): Promise<void> {
    const connection = selectedConnection;
    if (connection === null) return;
    const nameError = fullConnectionError(connection);
    if (nameError !== null) {
      setTestState({ status: 'error', message: nameError });
      return;
    }
    const version = ++configVersionRef.current;
    const token = ++testTokenRef.current;
    const selectedModel =
      connection.models.find((model) => model.id === draft.activeModelId)?.modelId ??
      connection.models[0]?.modelId ??
      null;
    setTestState({ status: 'running', message: '正在测试连接…' });
    try {
      const result: ConnectionTestResult = await testModelConnection(
        { baseUrl: connection.baseUrl, apiKey: connection.apiKey, headersJson: connection.headersJson },
        { modelId: selectedModel, fetchImpl: resolvePlatformFetch() },
      );
      if (version !== configVersionRef.current || token !== testTokenRef.current) return;
      setTestState({ status: result.ok ? 'success' : 'error', message: result.message });
      if (result.ok && result.models !== undefined) {
        setFetched({ models: result.models, query: '' });
        setListError(null);
      }
    } catch (error) {
      if (version === configVersionRef.current && token === testTokenRef.current) {
        setTestState({ status: 'error', message: messageOf(error) });
      }
    }
  }

  async function handleFetchModels(): Promise<void> {
    const connection = selectedConnection;
    if (connection === null) return;
    const configError = endpointError(connection.baseUrl, connection.headersJson);
    if (configError !== null) {
      setListError(configError);
      setFetched(null);
      return;
    }
    const version = ++configVersionRef.current;
    const token = ++fetchTokenRef.current;
    setFetching(true);
    setListError(null);
    setFetched(null);
    try {
      const result = await fetchModelList(
        { baseUrl: connection.baseUrl, apiKey: connection.apiKey, headersJson: connection.headersJson },
        { fetchImpl: resolvePlatformFetch() },
      );
      if (version !== configVersionRef.current || token !== fetchTokenRef.current) return;
      setFetched({ models: result.models, query: '' });
      if (result.models.length === 0) setListError('接口返回了 0 个模型，可手动添加模型名。');
    } catch (error) {
      if (version === configVersionRef.current && token === fetchTokenRef.current) {
        setListError(messageOf(error));
        setFetched(null);
      }
    } finally {
      if (version === configVersionRef.current && token === fetchTokenRef.current) setFetching(false);
    }
  }

  async function handleSave(): Promise<void> {
    setSaveError(null);
    if (repo === null) {
      setSaveError('本地存储尚未就绪，请稍后再保存。');
      return;
    }
    const preferenceError = validateGenerationPreferences(draftPreferences);
    if (preferenceError !== null) {
      setActiveTab('parameters');
      setSaveError(preferenceError);
      return;
    }
    for (const connection of draft.connections) {
      const error = fullConnectionError(connection);
      if (error !== null) {
        setActiveTab('models');
        setSelectedId(connection.id);
        setSaveError(`连接「${connection.name.trim() || '未命名连接'}」：${error}`);
        return;
      }
    }
    const normalized = normalizeModelCatalog(draft);
    if (resolveActiveModel(normalized) === null) {
      setActiveTab('models');
      setSaveError('至少需要一个模型作为当前使用模型。请在连接里添加模型（可点「获取模型列表」或手动添加）。');
      return;
    }
    const pluginPreparation = preparePluginSettingsForSave(draftPlugins);
    if (pluginPreparation.error !== null) {
      setActiveTab('plugins');
      setSaveError(pluginPreparation.error);
      return;
    }
    const promptIssue = findPromptValidationIssue(draftPromptOverrides);
    if (promptIssue !== null) {
      setActiveTab('prompts');
      setSelectedPromptKey(promptIssue.key);
      setSaveError(promptIssue.message);
      return;
    }
    const mcpIssue = validateMcpSettings(draftMcpSettings);
    if (mcpIssue.message !== null) {
      setActiveTab('mcp');
      setSaveError(mcpIssue.message);
      return;
    }
    const normalizedPreferences = normalizeGenerationPreferences(draftPreferences);
    const normalizedPromptOverrides = normalizePromptOverrides(draftPromptOverrides);
    const normalizedMcpSettings = normalizeMcpSettings(draftMcpSettings);
    const normalizedPlugins = pluginPreparation.settings ?? normalizePluginSettings(draftPlugins);
    const submitted = {
      catalog: draft,
      preferences: draftPreferences,
      plugins: draftPlugins,
      promptOverrides: draftPromptOverrides,
      mcpSettings: draftMcpSettings,
    };
    setSaving(true);
    skipPropsHydrationRef.current = true;
    try {
      await onSave(
        normalized,
        normalizedPreferences,
        normalizedPlugins,
        normalizedPromptOverrides,
        normalizedMcpSettings,
      );
      // 保存期间可能继续编辑；仍指向提交时引用的草稿才回填规范化结果，其余保留并继续标脏。
      setDraft((previous) => (previous === submitted.catalog ? cloneModelCatalog(normalized) : previous));
      setDraftPreferences((previous) => (previous === submitted.preferences ? { ...normalizedPreferences } : previous));
      setDraftPromptOverrides((previous) =>
        (previous === submitted.promptOverrides ? { ...normalizedPromptOverrides } : previous),
      );
      setDraftPlugins((previous) => (previous === submitted.plugins ? normalizedPlugins : previous));
      setDraftMcpSettings((previous) =>
        (previous === submitted.mcpSettings ? normalizedMcpSettings : previous),
      );
      appDialogs.toast('设置已保存');
    } catch (error) {
      skipPropsHydrationRef.current = false;
      setSaveError(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div ref={dialogRef} tabIndex={-1} className="modal settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="modal__header settings-dialog__header">
          <div>
            <div className="modal__eyebrow">HARNESS SETTINGS</div>
            <h2 id="settings-title" className="settings-dialog__title-row">
              设置
              <InfoTip label="设置说明">模型连接、思考强度、对话参数与全局 Skills（不止文风；按模式适用、可用 /命令 显式调用或由模型按需加载）。所有配置保存在本机 IndexedDB；左下角模型入口也可打开本面板。</InfoTip>
            </h2>
          </div>
          <button type="button" className="icon-button icon-button--light" aria-label="关闭设置" onClick={requestClose} disabled={saving}>
            <IconClose size={18} />
          </button>
        </div>

        <div className="settings-tabs" role="tablist" aria-label="设置分类">
          {SETTINGS_TABS.map((tab) => (
            <button
              type="button"
              role="tab"
              id={`settings-tab-${tab.id}`}
              key={tab.id}
              aria-selected={activeTab === tab.id}
              aria-controls={`settings-panel-${tab.id}`}
              tabIndex={activeTab === tab.id ? 0 : -1}
              className={`settings-tabs__tab${activeTab === tab.id ? ' settings-tabs__tab--active' : ''}`}
              onKeyDown={(event) => {
                const currentIndex = SETTINGS_TABS.findIndex((item) => item.id === tab.id);
                const nextIndex = nextTabIndexForKey(event.key, currentIndex, SETTINGS_TABS.length);
                if (nextIndex === null) return;
                event.preventDefault();
                const nextId = SETTINGS_TABS[nextIndex]!.id;
                setActiveTab(nextId);
                setSaveError(null);
                document.getElementById(`settings-tab-${nextId}`)?.focus();
              }}
              onClick={() => {
                setActiveTab(tab.id);
                setSaveError(null);
              }}
            >
              {settingsTabIcon(tab.id)}
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'models' ? (
        <div
          className="settings-layout"
          id="settings-panel-models"
          role="tabpanel"
          aria-labelledby="settings-tab-models"
        >
          <ConnectionList
            connections={draft.connections}
            selectedId={selectedId}
            activeConnectionId={draft.activeConnectionId}
            onSelect={focusConnection}
            onNew={handleNewConnection}
          />
          <section className="settings-editor" aria-label="连接编辑">
            {selectedConnection === null || preset === null ? (
              <PresetPicker onChoose={choosePreset} />
            ) : (
              <>
                <ConnectionBasics
                  connection={selectedConnection}
                  preset={preset}
                  isActive={selectedConnection.id === draft.activeConnectionId}
                  showKey={showKey}
                  onToggleShowKey={() => setShowKey((previous) => !previous)}
                  onChange={editField}
                  onCacheControlChange={setConnectionCacheControl}
                  onTest={() => void handleTest()}
                  testing={testState.status === 'running'}
                  testState={testState}
                />
                <ModelsSection
                  connection={selectedConnection}
                  isActive={selectedConnection.id === draft.activeConnectionId}
                  activeModelId={draft.activeModelId}
                  showActiveTag={draft.activeConnectionId !== null}
                  manualModel={manualModel}
                  onManualModelChange={setManualModel}
                  onAddManual={handleManualAdd}
                  modelError={modelError}
                  onSelectModel={selectModel}
                  onSetEffort={setModelEffort}
                  onSetContextWindow={setModelContextWindow}
                  onRemoveModel={removeModel}
                  onFetch={() => void handleFetchModels()}
                  fetching={fetching}
                  listError={listError}
                  fetched={fetched}
                  onQueryChange={(value) => setFetched((previous) => (previous === null ? null : { ...previous, query: value }))}
                  onAddFetched={handleAddFetched}
                  onCloseFetched={() => setFetched(null)}
                />
              </>
            )}
          </section>
        </div>
        ) : activeTab === 'parameters' ? (
          <div
            className="settings-params-scroll"
            id="settings-panel-parameters"
            role="tabpanel"
            aria-labelledby="settings-tab-parameters"
          >
              <SettingsParameters
                value={draftPreferences}
                contextWindowTokens={normalizeContextWindowTokens(
                  resolveActiveModel(draft)?.model.contextWindowTokens,
                )}
                onChange={setDraftPreferences}
                androidBackground={androidBackground}
              />
          </div>
        ) : activeTab === 'prompts' ? (
          <SystemPromptsSettings
            value={draftPromptOverrides}
            selectedKey={selectedPromptKey}
            onSelectKey={setSelectedPromptKey}
            onChange={setDraftPromptOverrides}
          />
        ) : activeTab === 'plugins' ? (
          <div
            className="settings-plugins-scroll"
            id="settings-panel-plugins"
            role="tabpanel"
            aria-labelledby="settings-tab-plugins"
          >
            <PluginsSettings values={draftPlugins} onChange={setDraftPlugins} />
          </div>
        ) : activeTab === 'mcp' ? (
          <div
            className="settings-plugins-scroll"
            id="settings-panel-mcp"
            role="tabpanel"
            aria-labelledby="settings-tab-mcp"
          >
            <McpSettings value={draftMcpSettings} onChange={setDraftMcpSettings} />
          </div>
        ) : activeTab === 'skills' ? (
          <div
            className="settings-style-scroll"
            id="settings-panel-skills"
            role="tabpanel"
            aria-labelledby="settings-tab-skills"
          >
              <SkillsSettings repo={repo} onModalChange={handleSkillModalChange} />
          </div>
        ) : (
          <div
            className="settings-about-scroll"
            id="settings-panel-about"
            role="tabpanel"
            aria-labelledby="settings-tab-about"
          >
            <AboutSettings
              onStartGuide={() => {
                if (saving) return;
                // 使用引导会关闭设置并可能切换会话；有未保存草稿时沿用与其他关闭入口一致的放弃确认。
                if (!dirty) {
                  onStartGuide?.();
                  return;
                }
                void appDialogs.confirm(discardDraftRequest('设置')).then((confirmed) => {
                  if (confirmed) onStartGuide?.();
                });
              }}
            />
          </div>
        )}

        {saveError !== null && (
          <div className="settings-save-error" role="alert">
            <IconAlert size={15} />
            <span>{saveError}</span>
          </div>
        )}
        <div className="modal__footer settings-dialog__footer">
          {activeTab === 'about' ? (
            <button type="button" className="button button--primary" onClick={requestClose}>
              关闭
            </button>
          ) : (
            <>
            {activeTab === 'models' && selectedConnection !== null && (
              <button
                type="button"
                className="button button--ghost settings-dialog__delete-connection"
                disabled={saving}
                onClick={() => void removeSelectedConnection()}
              >
                <IconTrash size={14} />
                删除连接
              </button>
            )}
            <button type="button" className="button button--ghost" onClick={requestClose}>取消</button>
              <button type="button" className="button button--primary" disabled={saving} onClick={() => void handleSave()}>
                {saving ? '保存中…' : '保存并使用'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
