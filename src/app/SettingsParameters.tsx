import type { ReactNode } from 'react';
import type { GenerationPreferences } from '../core/preferences.js';
import {
  AUTO_COMPACT_THRESHOLD_PERCENT_OPTIONS,
  autoCompactThresholdTokens,
  formatContextWindowLabel,
} from '../core/context-config.js';
import { formatCompactTokens } from '../core/usage.js';
import { EnumSelect } from './Select.js';
import { InfoTip } from './InfoTip.js';

interface SettingsParametersProps {
  value: GenerationPreferences;
  /** 当前使用模型的上下文窗口（tokens），用来在阈值说明里显示估算值。 */
  contextWindowTokens: number;
  onChange: (next: GenerationPreferences) => void;
  /** Android 专属的「后台运行」区块；桌面与浏览器不传，不渲染。 */
  androidBackground?: ReactNode;
}

const RETRY_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '0', label: '不重试' },
  { value: '1', label: '1 次' },
  { value: '2', label: '2 次' },
  { value: '3', label: '3 次' },
  { value: '4', label: '4 次' },
];

const THRESHOLD_OPTIONS: ReadonlyArray<{ value: string; label: string }> = AUTO_COMPACT_THRESHOLD_PERCENT_OPTIONS.map(
  (percent) => ({ value: String(percent), label: `${percent}%` }),
);

/** 参数 Tab：自动压缩（按上下文窗口百分比）、重试次数；步骤不设上限。 */
export function SettingsParameters({
  value,
  contextWindowTokens,
  onChange,
  androidBackground,
}: SettingsParametersProps) {
  const thresholdTokens = autoCompactThresholdTokens(contextWindowTokens, value.autoCompactThresholdPercent);
  return (
    <div className="settings-params">
      <section className="param-section">
        <div className="param-section__head">
          <h3>
            上下文
            <InfoTip label="上下文参数说明">
              自动压缩与底部上下文占用都按当前模型的上下文窗口计算。窗口在「模型与连接」里按模型单独设置；这些参数保存在本机，并作用于之后发起的请求，当前正在生成的一轮不受影响。
            </InfoTip>
          </h3>
        </div>
        <div className="param-card">
          <label className="switch-row">
            <span className="switch-row__copy">
              <span className="field__label-row">
                <strong>自动压缩</strong>
                <InfoTip label="自动压缩说明">
                  每轮开始前，可见历史的估算 token 数超过所选窗口占用比例时，用当前模型把较老内容压成摘要。
                </InfoTip>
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
            <label className="param-field">
              <span className="field__label field__label-row">
                自动压缩阈值
                <InfoTip label="自动压缩阈值说明">
                  按当前模型上下文窗口的占用百分比触发，只提供预设档位，不再填写字符数。
                </InfoTip>
              </span>
              <EnumSelect
                label="自动压缩阈值"
                className="param-select"
                value={String(value.autoCompactThresholdPercent)}
                options={THRESHOLD_OPTIONS}
                onChange={(next) => onChange({ ...value, autoCompactThresholdPercent: Number(next) })}
              />
              <span className="field__hint">
                当前模型窗口 {formatContextWindowLabel(contextWindowTokens)} tokens（{contextWindowTokens.toLocaleString('en-US')}）；
                占用达到 {value.autoCompactThresholdPercent}%（约 {formatCompactTokens(thresholdTokens)} tokens）时触发。
              </span>
            </label>
          </div>
        </div>
      </section>

      <section className="param-section">
        <div className="param-section__head">
          <h3>
            重试
            <InfoTip label="重试参数说明">
              仅首包输出前遇到可重试错误时按次数自动重试；已有输出后不重放。单轮不设步骤上限，一轮会持续运行到模型自然结束或你手动点停止。
            </InfoTip>
          </h3>
        </div>
        <div className="param-card">
          <div className="param-grid">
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
      {androidBackground}
    </div>
  );
}
