import {
  DEFAULT_WEB_SEARCH_BASE_URL,
  isWebSearchEnabled,
  type WebSearchSettings,
} from '../core/web-search-settings.js';
import { IconEye, IconEyeOff } from './icons.js';
import { InfoTip } from './InfoTip.js';
import './web-search-settings.css';

export interface WebSearchSettingsPanelProps {
  value: WebSearchSettings;
  showKey: boolean;
  onToggleShowKey: () => void;
  onChange: (next: WebSearchSettings) => void;
}

/**
 * 设置里的「联网搜索」面板：DeepSeek API Key 与可选 Base URL 草稿。
 * 仅编辑草稿，不直接读写存储；保存/取消由 SettingsDialog 统一处理。
 */
export function WebSearchSettingsPanel({
  value,
  showKey,
  onToggleShowKey,
  onChange,
}: WebSearchSettingsPanelProps) {
  const enabled = isWebSearchEnabled(value);
  return (
    <div className="web-search-settings">
      <header className="web-search-settings__head">
        <span className="web-search-settings__eyebrow">DEEPSEEK SEARCH &amp; FETCH</span>
        <h3>联网搜索</h3>
        <p>
          使用 DeepSeek 专用的 Search / Fetch 检索接口，为模型补充外部实时资料。它与「模型与连接」中的对话模型无关：
          无论当前使用哪个模型聊天，只要这里配置了有效的 DeepSeek API Key，模型都可以调用联网工具。
        </p>
      </header>

      <section className="web-search-settings__card" aria-label="联网搜索配置">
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
              placeholder="sk-…（留空表示不启用联网搜索）"
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => onChange({ ...value, apiKey: event.target.value })}
            />
            <button
              type="button"
              className="field__icon-button"
              aria-label={showKey ? '隐藏联网搜索 API Key' : '显示联网搜索 API Key'}
              title={showKey ? '隐藏联网搜索 API Key' : '显示联网搜索 API Key'}
              onClick={onToggleShowKey}
            >
              {showKey ? <IconEyeOff size={16} /> : <IconEye size={16} />}
            </button>
          </div>
          <span className="field__hint">
            这里只配置 DeepSeek 联网检索服务，不会改动上面的对话模型连接。留空 Key 并保存即关闭联网搜索。
          </span>
        </label>

        <label className="field">
          <span className="field__label field__label-row">
            Base URL（可选，高级）
            <InfoTip label="联网搜索 Base URL 说明">
              默认使用 DeepSeek 官方地址。只接受 http:// 或 https://，不能包含账号密码；粘贴带 /v1/tools、/v1/tools/search 或
              /v1/tools/fetch 的地址会自动去掉后缀，只保留基础地址。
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
          <span className="field__hint">
            默认官方地址 {DEFAULT_WEB_SEARCH_BASE_URL}；只有使用自建或中转网关时才需要修改，搜索与抓取请求只会发往这个地址。
          </span>
        </label>

        <div
          className={`web-search-status${enabled ? ' web-search-status--enabled' : ' web-search-status--disabled'}`}
          role="status"
        >
          {enabled ? (
            <>
              <strong>保存后启用</strong>
              <span>保存设置后，模型可在需要时调用 web_search 与 web_fetch；清空 Key 并保存即可停用。</span>
            </>
          ) : (
            <>
              <strong>联网搜索未启用</strong>
              <span>
                未填写 DeepSeek API Key：不会注册 web_search 与 web_fetch 工具，提示词里也不会出现联网说明。填写并保存 Key 后才会启用。
              </span>
            </>
          )}
        </div>
      </section>

      <section className="web-search-settings__notes" aria-label="联网搜索说明与隐私">
        <h4>计费、数据与隐私</h4>
        <ul>
          <li>
            <strong>独立服务：</strong>联网搜索与对话模型连接无关；工具只是借用 DeepSeek 专用接口，不改变当前对话模型，也不消耗额外对话轮次。
          </li>
          <li>
            <strong>按成功请求计费：</strong>搜索与抓取按 DeepSeek 官方规则以成功请求计费（失败、无结果或超时通常不计费）；具体价格、免费额度与限速以 DeepSeek 官方文档和账单为准。
          </li>
          <li>
            <strong>发送的数据：</strong>启用后，搜索词、最近一条用户问题（帮助理解搜索意图）以及待抓取的网页链接会发送到你上面配置的 DeepSeek 网关；使用自定义 Base URL 时，这些内容会发送到该网关。
          </li>
          <li>
            <strong>只保存在本机：</strong>DeepSeek API Key 与模型配置一样仅保存在本机且未加密，不写日志、不进导出；网页内容只作为模型参考资料，不会自动写入作品文档。
          </li>
        </ul>
      </section>
    </div>
  );
}
