import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ModelCatalog, ModelConnection, ModelProfile } from '../core/model-catalog.js';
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
import { resolvePlatformFetch } from '../platform/fetch.js';
import {
  IconAlert,
  IconCheck,
  IconChevronDown,
  IconClose,
  IconEye,
  IconEyeOff,
  IconPlus,
  IconPlug,
  IconRefresh,
  IconTrash,
} from './icons.js';

interface SettingsDialogProps {
  open: boolean;
  catalog: ModelCatalog;
  onClose: () => void;
  onSave: (catalog: ModelCatalog) => Promise<void> | void;
}

type TestState = { status: 'idle' | 'running' | 'success' | 'error'; message: string };
type ModelField = 'name' | 'baseUrl' | 'apiKey' | 'headersJson';

const IDLE_TEST: TestState = { status: 'idle', message: '' };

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
        <h3>新建连接</h3>
        <p>选一个快捷厂商模板，或从自定义网关开始。模板只预填地址和示例模型名，不含密钥。</p>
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
      <p className="settings-note">没有密钥也能先建连接；填好 Key 后可点「测试连接」验证。所有配置只保存在本机。</p>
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
        <span className="settings-sidebar__title">连接</span>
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
      <p className="settings-sidebar__hint">
        连接代表网关与密钥；模型挂在连接下。聊天使用当前选中的连接和模型。
      </p>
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
  onTest: () => void;
  onDelete: () => void;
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
  onTest,
  onDelete,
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
          <span className="field__label">Base URL</span>
          <input
            name="connectionBaseUrl"
            value={connection.baseUrl}
            placeholder="https://api.example.com/v1"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => onChange('baseUrl', event.target.value)}
          />
          <span className="field__hint">OpenAI 兼容根地址；填完整 /chat/completions 地址也会自动去掉该后缀。</span>
        </label>
      </div>

      <label className="field">
        <span className="field__label">API Key</span>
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
        <span className="field__hint">
          {preset.apiKeyOptional ? '这个模板的 API Key 可以留空。' : '只保存在本机，不写日志、不进导出；本机存储未加密。'}
        </span>
      </label>

      <details className="settings-advanced" open={headersOpen}>
        <summary>
          <span>自定义请求头（可选）</span>
          <IconChevronDown size={14} className="settings-advanced__chevron" />
        </summary>
        <label className="field">
          <span className="field__label">请求头 JSON</span>
          <textarea
            name="connectionHeaders"
            value={connection.headersJson}
            rows={3}
            spellCheck={false}
            placeholder={'{\n  "X-Route": "novel"\n}'}
            onChange={(event) => onChange('headersJson', event.target.value)}
          />
          <span className="field__hint">JSON 对象；自定义 Authorization 头会优先于上面的 API Key。留空即可。</span>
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
      <div className="settings-editor__danger">
        <button type="button" className="text-button text-button--danger" onClick={onDelete}>
          <IconTrash size={14} />
          删除这条连接
        </button>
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
  onRemoveModel: (profileId: string) => void;
  onFetch: () => void;
  fetching: boolean;
  listError: string | null;
  fetched: { models: string[]; query: string } | null;
  onQueryChange: (value: string) => void;
  onAddFetched: (modelId: string) => void;
  onCloseFetched: () => void;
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
  return (
    <section className="model-section" aria-labelledby="models-heading">
      <div className="model-section__head">
        <div>
          <h4 id="models-heading">这条连接下的模型</h4>
          <p>点一个模型即可设为当前使用；不同连接的模型互不混淆。</p>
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

/** 模型连接设置：多条连接、连接下的模型、测试连接、获取模型列表、厂商快捷模板。 */
export function SettingsDialog({ open, catalog, onClose, onSave }: SettingsDialogProps) {
  const [draft, setDraft] = useState<ModelCatalog>(catalog);
  const [selectedId, setSelectedId] = useState<string | null>(null);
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

  useEffect(() => {
    if (!open) {
      configVersionRef.current += 1;
      return;
    }
    const fresh = cloneModelCatalog(catalog);
    setDraft(fresh);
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
    configVersionRef.current += 1;
  }, [open, catalog]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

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

  function removeSelectedConnection(): void {
    const connection = selectedConnection;
    if (connection === null) return;
    if (!window.confirm(`删除连接「${connection.name}」及其 ${connection.models.length} 个模型？保存后生效。`)) return;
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
    for (const connection of draft.connections) {
      const error = fullConnectionError(connection);
      if (error !== null) {
        setSelectedId(connection.id);
        setSaveError(`连接「${connection.name.trim() || '未命名连接'}」：${error}`);
        return;
      }
    }
    const normalized = normalizeModelCatalog(draft);
    if (resolveActiveModel(normalized) === null) {
      setSaveError('至少需要一个模型作为当前使用模型。请在连接里添加模型（可点「获取模型列表」或手动添加）。');
      return;
    }
    setSaving(true);
    try {
      await onSave(normalized);
      onClose();
    } catch (error) {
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
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="modal__header settings-dialog__header">
          <div>
            <div className="modal__eyebrow">MODEL CONNECTIONS</div>
            <h2 id="settings-title">模型与连接</h2>
            <p className="settings-dialog__sub">连接是网关与密钥，模型挂在连接下；对话使用当前选中的一对。</p>
          </div>
          <button type="button" className="icon-button icon-button--light" aria-label="关闭设置" onClick={onClose}>
            <IconClose size={18} />
          </button>
        </div>

        <div className="settings-layout">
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
                  onTest={() => void handleTest()}
                  onDelete={removeSelectedConnection}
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

        {saveError !== null && (
          <div className="settings-save-error" role="alert">
            <IconAlert size={15} />
            <span>{saveError}</span>
          </div>
        )}
        <div className="modal__footer settings-dialog__footer">
          <span className="settings-dialog__footer-note">不发送 temperature 等采样参数，使用模型默认值。</span>
          <button type="button" className="button button--ghost" onClick={onClose}>取消</button>
          <button type="button" className="button button--primary" disabled={saving} onClick={() => void handleSave()}>
            {saving ? '保存中…' : '保存并使用'}
          </button>
        </div>
      </div>
    </div>
  );
}
