import type { GenerationPreferences } from '../core/preferences.js';
import { GENERATION_PREFERENCE_LIMITS } from '../core/preferences.js';
import { EnumSelect } from './Select.js';
import { InfoTip } from './InfoTip.js';

interface SettingsParametersProps {
  value: GenerationPreferences;
  onChange: (next: GenerationPreferences) => void;
}

const RETRY_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '0', label: '不重试' },
  { value: '1', label: '1 次' },
  { value: '2', label: '2 次' },
  { value: '3', label: '3 次' },
  { value: '4', label: '4 次' },
];

interface NumberFieldProps {
  label: string;
  name: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  hint: string;
  onChange: (value: number) => void;
}

function NumberField({ label, name, unit, value, min, max, step, hint, onChange }: NumberFieldProps) {
  return (
    <label className="param-field">
      <span className="field__label field__label-row">
        {label}
        <InfoTip label={`${label}说明`}>{hint}</InfoTip>
      </span>
      <span className="param-field__control">
        <input
          type="number"
          name={name}
          inputMode="numeric"
          value={Number.isFinite(value) ? String(value) : ''}
          min={min}
          max={max}
          step={step}
          aria-label={label}
          onChange={(event) => {
            onChange(event.target.value === '' ? Number.NaN : Number(event.target.value));
          }}
        />
        <span className="param-field__unit">{unit}</span>
      </span>
    </label>
  );
}

/** 参数 Tab：只列真实生效的对话/上下文参数。 */
export function SettingsParameters({ value, onChange }: SettingsParametersProps) {
  const contextLimits = GENERATION_PREFERENCE_LIMITS;
  return (
    <div className="settings-params">
      <section className="param-section">
        <div className="param-section__head">
          <h3>
            上下文
            <InfoTip label="上下文参数说明">
              长对话的自动压缩与底部上下文占用估算。这些参数保存在本机，并作用于之后发起的请求；当前正在生成的一轮不受影响。
            </InfoTip>
          </h3>
        </div>
        <div className="param-card">
          <label className="switch-row">
            <span className="switch-row__copy">
              <span className="field__label-row">
                <strong>自动压缩</strong>
                <InfoTip label="自动压缩说明">每轮开始前，可见历史超过阈值时用当前模型把较老内容压成摘要。</InfoTip>
              </span>
            </span>
            <input
              type="checkbox"
              className="switch"
              checked={value.autoCompact}
              aria-label="自动压缩"
              onChange={(event) => onChange({ ...value, autoCompact: event.target.checked })}
            />
          </label>
          <div className="param-grid">
            <NumberField
              label="自动压缩阈值"
              name="autoCompactThresholdChars"
              unit="字符"
              value={value.autoCompactThresholdChars}
              min={contextLimits.autoCompactThresholdChars.min}
              max={contextLimits.autoCompactThresholdChars.max}
              step={4_000}
              hint="模型可见历史超过该字符数时触发自动压缩。"
              onChange={(next) => onChange({ ...value, autoCompactThresholdChars: next })}
            />
            <NumberField
              label="上下文窗口"
              name="contextWindowTokens"
              unit="tokens"
              value={value.contextWindowTokens}
              min={contextLimits.contextWindowTokens.min}
              max={contextLimits.contextWindowTokens.max}
              step={8_000}
              hint="按当前模型的实际窗口填写，用于底部上下文百分比。"
              onChange={(next) => onChange({ ...value, contextWindowTokens: next })}
            />
          </div>
        </div>
      </section>

      <section className="param-section">
        <div className="param-section__head">
          <h3>
            单轮与重试
            <InfoTip label="单轮与重试参数说明">控制一轮回复的步骤上限与首包前的失败重试；保存后作用于之后发起的请求。</InfoTip>
          </h3>
        </div>
        <div className="param-card">
          <div className="param-grid">
            <NumberField
              label="单轮最大步骤"
              name="maxSteps"
              unit="步"
              value={value.maxSteps}
              min={contextLimits.maxSteps.min}
              max={contextLimits.maxSteps.max}
              step={1}
              hint="一轮回复中最多经过的模型步骤，达到后停止继续调用工具。"
              onChange={(next) => onChange({ ...value, maxSteps: next })}
            />
            <label className="param-field">
              <span className="field__label field__label-row">
                自动重试次数
                <InfoTip label="自动重试次数说明">仅首包输出前遇到可重试错误时生效；已有输出后不重放。</InfoTip>
              </span>
              <EnumSelect
                label="自动重试次数"
                className="param-select"
                value={String(value.maxRetries)}
                options={RETRY_OPTIONS}
                onChange={(next) => onChange({ ...value, maxRetries: Number(next) })}
              />
            </label>
          </div>
        </div>
      </section>

    </div>
  );
}
