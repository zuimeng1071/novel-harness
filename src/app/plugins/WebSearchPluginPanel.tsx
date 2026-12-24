import { useState } from 'react';
import {
  DEFAULT_WEB_SEARCH_BASE_URL,
  isWebSearchEnabled,
  type WebSearchSettings,
} from '../../core/web-search-settings.js';
import { IconEye, IconEyeOff } from '../icons.js';
import { InfoTip } from '../InfoTip.js';

export interface WebSearchPluginPanelProps {
  value: WebSearchSettings;
  onChange: (next: WebSearchSettings) => void;
}

/**
 * 联网搜索插件的配置子页内容：只编辑草稿，保存 / 取消由外层设置弹窗统一处理。
 * 计费、数据流向与隐私说明收在「?」里，页面上只留字段与一行状态。
 */
export function WebSearchPluginPanel({ value, onChange }: WebSearchPluginPanelProps) {
  const [showKey, setShowKey] = useState(false);
  const active = isWebSearchEnabled(value);
  const missingKey = value.enabled && !active;

  return (
    <div className="plugin-config">
      <label className="field">
        <span className="field__label field__label-row">
          DeepSeek API Key
          <InfoTip label="联网搜索 API Key 说明">
            独立于对话模型连接的密钥，只保存在本机（未加密），不写日志、不进导出；只用于向下方配置的 DeepSeek 网关发起搜索与抓取请求。
          </InfoTip>
        </span>
        <div className="field-with-action">
          <input
            name="webSearchApiKey"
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
            aria-label={showKey ? '隐藏联网搜索 API Key' : '显示联网搜索 API Key'}
            title={showKey ? '隐藏 API Key' : '显示 API Key'}
            onClick={() => setShowKey((previous) => !previous)}
          >
            {showKey ? <IconEyeOff size={16} /> : <IconEye size={16} />}
          </button>
        </div>
      </label>

      <label className="field">
        <span className="field__label field__label-row">
          Base URL（可选）
          <InfoTip label="联网搜索 Base URL 说明">
            默认使用 DeepSeek 官方地址，只有自建或中转网关才需要修改。只接受 http:// 或 https://，不能包含账号密码；粘贴带 /v1/tools、/v1/tools/search 或 /v1/tools/fetch 的地址会自动去掉后缀，只保留基础地址。
          </InfoTip>
        </span>
        <input
          name="webSearchBaseUrl"
          value={value.baseUrl}
          placeholder={DEFAULT_WEB_SEARCH_BASE_URL}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => onChange({ ...value, baseUrl: event.target.value })}
        />
      </label>

      <p
        className={`plugin-config__status${active ? ' plugin-config__status--on' : ''}`}
        role="status"
      >
        {active
          ? '已启用：保存后模型可在需要时调用联网搜索。'
          : missingKey
            ? '还差 API Key：填写并保存后启用。'
            : '未启用：打开插件开关并保存后生效。'}
      </p>

      <div className="plugin-config__notes">
        <span>计费、数据与隐私</span>
        <InfoTip label="联网搜索计费、数据与隐私">
          使用 DeepSeek 专用的 Search / Fetch 接口，与当前对话模型无关，不消耗额外对话轮次。搜索与抓取按成功请求计费，失败、无结果或超时通常不计费，具体价格与额度以 DeepSeek 官方文档和账单为准。启用后，搜索词、最近一条用户问题与待抓取网页链接会发送到所配置的 DeepSeek 网关；API Key 仅保存在本机且未加密，不写日志、不进导出；网页内容只作参考资料，不会自动写入作品文档。
        </InfoTip>
      </div>
    </div>
  );
}
