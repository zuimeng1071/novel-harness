import { useEffect, useState } from 'react';
import {
  DEFAULT_VECTOR_BASE_URL,
  DEFAULT_VECTOR_MODEL,
  isVectorEnabled,
  normalizeVectorSettings,
  vectorConnectionConfigIssue,
  VECTOR_THRESHOLD_MAX,
  VECTOR_THRESHOLD_MIN,
  type VectorProvider,
  type VectorSearchSettings,
} from '../../core/vector-settings.js';
import { embedText } from '../../core/vector-embed.js';
import { resolvePlatformRequestFetch } from '../../platform/fetch.js';
import { IconEye, IconEyeOff } from '../icons.js';
import { InfoTip } from '../InfoTip.js';

export interface VectorSearchPluginPanelProps {
  value: VectorSearchSettings;
  onChange: (next: VectorSearchSettings) => void;
}

type TestState =
  | { status: 'idle'; message: string }
  | { status: 'running'; message: string }
  | { status: 'success'; message: string }
  | { status: 'error'; message: string };

const IDLE_TEST: TestState = { status: 'idle', message: '' };
const MIN_PERCENT = VECTOR_THRESHOLD_MIN * 100;
const MAX_PERCENT = VECTOR_THRESHOLD_MAX * 100;

function percentOf(value: number): number {
  return Math.round(value * 100);
}

function thresholdNumber(raw: string): number | null {
  if (raw.trim() === '') return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

interface ThresholdFieldProps {
  name: string;
  label: string;
  tipLabel: string;
  tip: string;
  value: number;
  onChange: (next: number) => void;
}

function ThresholdField({ name, label, tipLabel, tip, value, onChange }: ThresholdFieldProps) {
  const [draft, setDraft] = useState<string>(() => String(percentOf(value)));
  useEffect(() => {
    setDraft((previous) => {
      const parsed = thresholdNumber(previous);
      return parsed !== null && Math.round(parsed) === percentOf(value)
        ? previous
        : String(percentOf(value));
    });
  }, [value]);

  function handleChange(raw: string): void {
    setDraft(raw);
    const parsed = thresholdNumber(raw);
    if (parsed !== null && parsed >= MIN_PERCENT && parsed <= MAX_PERCENT) {
      onChange(Math.round(parsed) / 100);
    }
  }

  function handleBlur(): void {
    const parsed = thresholdNumber(draft);
    if (parsed === null) {
      setDraft(String(percentOf(value)));
      return;
    }
    const clamped = Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, Math.round(parsed)));
    setDraft(String(clamped));
    if (clamped !== percentOf(value)) onChange(clamped / 100);
  }

  return (
    <label className="field">
      <span className="field__label field__label-row">
        {label}
        <InfoTip label={tipLabel}>{tip}</InfoTip>
      </span>
      <input
        name={name}
        type="number"
        min={MIN_PERCENT}
        max={MAX_PERCENT}
        step={1}
        value={draft}
        onChange={(event) => handleChange(event.target.value)}
        onBlur={handleBlur}
      />
    </label>
  );
}

interface VectorApiFieldsProps {
  value: VectorSearchSettings;
  showKey: boolean;
  onChange: (next: VectorSearchSettings) => void;
  onToggleShowKey: () => void;
}

function VectorApiFields({ value, showKey, onChange, onToggleShowKey }: VectorApiFieldsProps) {
  return (
    <>
      <label className="field">
        <span className="field__label field__label-row">
          嵌入 API Key
          <InfoTip label="嵌入 API Key 说明">
            独立于对话模型连接的密钥，只保存在本机（未加密），不写日志、不进导出；只用于向下方配置的嵌入地址请求向量。
          </InfoTip>
        </span>
        <div className="field-with-action">
          <input
            name="vectorApiKey"
            type={showKey ? 'text' : 'password'}
            value={value.apiKey}
            placeholder="sk-…"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => onChange({ ...value, apiKey: event.target.value })}
          />
          <button
            type="button"
            className="field__icon-button"
            aria-label={showKey ? '隐藏嵌入 API Key' : '显示嵌入 API Key'}
            title={showKey ? '隐藏 API Key' : '显示 API Key'}
            onClick={onToggleShowKey}
          >
            {showKey ? <IconEyeOff size={16} /> : <IconEye size={16} />}
          </button>
        </div>
      </label>
      <label className="field">
        <span className="field__label field__label-row">
          Base URL（可选）
          <InfoTip label="嵌入 Base URL 说明">
            完整 OpenAI 兼容地址，默认 {DEFAULT_VECTOR_BASE_URL}。只接受 http:// 或 https://，不能包含账号密码、查询参数或锚点；粘贴带 /embeddings 的地址会自动去掉后缀。
          </InfoTip>
        </span>
        <input
          name="vectorBaseUrl"
          value={value.baseUrl}
          placeholder={DEFAULT_VECTOR_BASE_URL}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => onChange({ ...value, baseUrl: event.target.value })}
        />
      </label>
      <label className="field">
        <span className="field__label field__label-row">
          嵌入模型
          <InfoTip label="嵌入模型说明">
            例如 text-embedding-3-small、bge-m3、text-embedding-v3（以你的服务商支持为准）。更换模型或地址后，首次检索/查重会按新向量空间重建当前作品索引并重新计费。
          </InfoTip>
        </span>
        <input
          name="vectorModel"
          value={value.model}
          placeholder={DEFAULT_VECTOR_MODEL}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => onChange({ ...value, model: event.target.value })}
        />
      </label>
    </>
  );
}

function VectorTestRow({ state, onTest }: { state: TestState; onTest: () => void }) {
  return (
    <div className="plugin-config__test-row">
      <button
        type="button"
        className="button button--ghost button--small"
        disabled={state.status === 'running'}
        onClick={onTest}
      >
        {state.status === 'running' ? '测试中…' : '测试嵌入连接'}
      </button>
      {state.message !== '' && (
        <span
          className={`plugin-config__test-state plugin-config__test-state--${state.status}`}
          role={state.status === 'error' ? 'alert' : 'status'}
        >
          {state.message}
        </span>
      )}
    </div>
  );
}

function VectorSearchNotes() {
  return (
    <div className="plugin-config__notes">
      <span>检索、查重与隐私</span>
      <InfoTip label="向量检索说明">
        插件启用后会在本机 IndexedDB 保存每个作品的向量索引（不参与导出，删除作品时一起清理）。写章/写文档/设定变更后增量更新，缺失或更换嵌入方式时首次同步会重算当前作品。预警只是给模型的参考，不会自动改写正文或删除设定；是否修改由模型结合作者要求判断。API 模式下文档片段、章节摘要、设定卡文本会发送到你配置的嵌入服务，费用与隐私以该服务为准。
      </InfoTip>
    </div>
  );
}

function VectorProviderField({ provider, onChange }: { provider: VectorProvider; onChange: (next: VectorProvider) => void }) {
  return (
    <label className="field">
      <span className="field__label field__label-row">
        嵌入方式
        <InfoTip label="嵌入方式说明">
          本地模式直接用当前浏览器/设备计算字符 n-gram 哈希向量：无需联网或 API Key，适合先试用检索与重复预警，但只能识别用词/表述高度相近的内容。OpenAI 兼容 API 模式调用独立嵌入模型，能识别换句话说的语义重复与相关设定，按嵌入服务账单计费；只把需要索引的正文片段、摘要与设定文本发送到所配置的嵌入地址。
        </InfoTip>
      </span>
      <select
        name="vectorProvider"
        value={provider}
        onChange={(event) => onChange(event.target.value as VectorProvider)}
      >
        <option value="local">本地字符哈希（免配置，立即使用）</option>
        <option value="api">OpenAI 兼容嵌入 API（语义质量更好）</option>
      </select>
    </label>
  );
}

/** 向量检索插件配置子页：编辑草稿、测试嵌入连接；保存 / 取消由外层统一处理。 */
export function VectorSearchPluginPanel({ value, onChange }: VectorSearchPluginPanelProps) {
  const [showKey, setShowKey] = useState(false);
  const [testState, setTestState] = useState<TestState>(IDLE_TEST);
  const active = isVectorEnabled(value);
  const apiMissingKey = value.provider === 'api' && value.apiKey.trim() === '';

  function updateValue(patch: Partial<VectorSearchSettings>): void {
    onChange({ ...value, ...patch });
    setTestState(IDLE_TEST);
  }

  async function handleTest(): Promise<void> {
    const issue = vectorConnectionConfigIssue(value);
    if (issue !== null) {
      setTestState({ status: 'error', message: issue });
      return;
    }
    setTestState({ status: 'running', message: '正在测试嵌入连接…' });
    try {
      const settings = normalizeVectorSettings(value);
      const vector = await embedText(settings, 'Novel Harness embedding connection test', {
        fetchImpl: resolvePlatformRequestFetch(),
      });
      setTestState({ status: 'success', message: `连接成功：返回 ${vector.length} 维向量。` });
    } catch (error) {
      setTestState({ status: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }

  return (
    <div className="plugin-config">
      <VectorProviderField provider={value.provider} onChange={(provider) => updateValue({ provider })} />

      {value.provider === 'api' && (
        <VectorApiFields
          value={value}
          showKey={showKey}
          onChange={(next) => updateValue(next)}
          onToggleShowKey={() => setShowKey((previous) => !previous)}
        />
      )}

      <div className="plugin-config__grid">
        <ThresholdField
          name="vectorChapterThreshold"
          label="章节查重阈值（%）"
          tipLabel="章节查重阈值说明"
          tip="新章节摘要与已有章节摘要的余弦相似度达到该百分比时，write_chapter / write_document 的结果会附【向量查重预警】，由模型自行判断是重复桥段还是有意呼应；不会强制拦截保存。建议 API 嵌入 80–88，本地模式可按体验微调。"
          value={value.chapterThreshold}
          onChange={(chapterThreshold) => onChange({ ...value, chapterThreshold })}
        />
        <ThresholdField
          name="vectorEntityThreshold"
          label="设定查重阈值（%）"
          tipLabel="设定查重阈值说明"
          tip="新建设定卡与已有设定卡的相似度达到该百分比时，save_entity 会先返回候选卡而不保存（避免重复设定卡）；核对后确属不同对象可传 confirmDistinct: true 重新保存。更新已有 entityId 不触发此拦截。"
          value={value.entityThreshold}
          onChange={(entityThreshold) => onChange({ ...value, entityThreshold })}
        />
      </div>

      <p className={`plugin-config__status${active ? ' plugin-config__status--on' : ''}`} role="status">
        {active
          ? value.provider === 'local'
            ? '已启用：本地向量索引可用，保存后模型可调用 semantic_search 并收到查重预警。'
            : '已启用：保存后模型可调用 semantic_search 并收到查重预警；首次索引可能需要多次嵌入请求。'
          : apiMissingKey
            ? '还差 API Key：填写并保存后启用。'
            : '未启用：打开插件开关并保存后生效。'}
      </p>

      <VectorTestRow state={testState} onTest={() => void handleTest()} />
      <VectorSearchNotes />
    </div>
  );
}
