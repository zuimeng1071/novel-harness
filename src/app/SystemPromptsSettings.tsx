import { useId } from 'react';
import {
  effectivePromptText,
  isPromptPartModified,
  promptCharCount,
  PROMPT_PARTS,
  promptPartOf,
  validatePromptText,
  type PromptOverrides,
  type PromptPartDefinition,
  type PromptPartKey,
} from '../core/prompt-settings.js';
import { IconRefresh } from './icons.js';

interface SystemPromptsSettingsProps {
  value: PromptOverrides;
  selectedKey: PromptPartKey;
  onSelectKey: (key: PromptPartKey) => void;
  onChange: (next: PromptOverrides) => void;
}

interface PromptPartNavProps {
  value: PromptOverrides;
  selectedKey: PromptPartKey;
  onSelectKey: (key: PromptPartKey) => void;
}

function PromptPartNav({ value, selectedKey, onSelectKey }: PromptPartNavProps) {
  const modifiedCount = PROMPT_PARTS.filter((item) => isPromptPartModified(item.key, value)).length;
  return (
    <nav className="prompt-nav" aria-label="系统提示词段落">
      <div className="prompt-nav__head">
        <span className="prompt-nav__title">提示词段落</span>
        <span className="prompt-nav__count">{modifiedCount === 0 ? '全部默认' : `${modifiedCount} 段已自定义`}</span>
      </div>
      <div className="prompt-nav__list">
        {PROMPT_PARTS.map((item) => {
          const selected = item.key === selectedKey;
          return (
            <button
              key={item.key}
              type="button"
              className={`prompt-nav__item${selected ? ' prompt-nav__item--selected' : ''}`}
              aria-current={selected ? 'true' : undefined}
              onClick={() => onSelectKey(item.key)}
            >
              <span className="prompt-nav__name-row">
                <span className="prompt-nav__name">{item.label}</span>
                {isPromptPartModified(item.key, value) && <span className="prompt-nav__tag">已改</span>}
              </span>
              <span className="prompt-nav__meta">
                {item.group} · {promptCharCount(effectivePromptText(item.key, value))} 字
              </span>
            </button>
          );
        })}
      </div>
      <p className="prompt-nav__hint">
        修改全局生效，点底部「保存并使用」后，从下一轮对话开始生效；历史消息不会重放。
      </p>
    </nav>
  );
}

interface PromptEditorProps {
  part: PromptPartDefinition;
  text: string;
  modified: boolean;
  onTextChange: (text: string) => void;
  onReset: () => void;
}

function PromptEditor({ part, text, modified, onTextChange, onReset }: PromptEditorProps) {
  const textareaId = useId();
  const charCount = promptCharCount(text);
  const error = validatePromptText(part, text);
  const errorId = `${textareaId}-error`;
  return (
    <section className="prompt-editor" aria-label={`${part.label}编辑`}>
      <header className="prompt-editor__head">
        <div className="prompt-editor__copy">
          <div className="prompt-editor__eyebrow">SYSTEM PROMPT · {part.group}</div>
          <div className="prompt-editor__title-row">
            <h3>{part.label}</h3>
            <span className={`prompt-editor__badge${modified ? ' prompt-editor__badge--custom' : ''}`}>
              {modified ? '已自定义' : '默认文案'}
            </span>
          </div>
          <p className="prompt-editor__desc">{part.description}</p>
        </div>
        <button
          type="button"
          className="button button--ghost button--small prompt-editor__reset"
          disabled={!modified}
          title={modified ? '清空本段自定义内容，恢复内置默认文案' : '当前已是内置默认文案'}
          onClick={onReset}
        >
          <IconRefresh size={13} />
          恢复本段默认
        </button>
      </header>
      <label className="prompt-editor__label" htmlFor={textareaId}>提示词正文</label>
      <textarea
        id={textareaId}
        className={`prompt-editor__textarea${error !== null ? ' prompt-editor__textarea--invalid' : ''}`}
        value={text}
        spellCheck={false}
        aria-invalid={error !== null}
        aria-describedby={error !== null ? errorId : `${textareaId}-hint`}
        onChange={(event) => onTextChange(event.currentTarget.value)}
      />
      {error !== null ? (
        <p className="prompt-editor__error" id={errorId} role="status">{error}</p>
      ) : (
        <p className="prompt-editor__hint" id={`${textareaId}-hint`}>
          会话摘要正文、作品索引、Skills 目录、目标状态与任务卡等动态内容由程序注入，不在此处编辑。
        </p>
      )}
      <footer className="prompt-editor__foot">
        <span className={`prompt-editor__counter${charCount > part.maxChars ? ' prompt-editor__counter--over' : ''}`}>
          {charCount} / {part.maxChars} 字
        </span>
        <span className="prompt-editor__foot-note">保存后下一轮生效 · 历史消息不重放</span>
      </footer>
    </section>
  );
}

/** 设置 →「系统提示词」：左侧选段，右侧查看、编辑或恢复默认。 */
export function SystemPromptsSettings({
  value,
  selectedKey,
  onSelectKey,
  onChange,
}: SystemPromptsSettingsProps) {
  const handleReset = (): void => {
    const next = { ...value };
    delete next[selectedKey];
    onChange(next);
  };
  return (
    <div
      className="settings-layout prompt-settings"
      id="settings-panel-prompts"
      role="tabpanel"
      aria-labelledby="settings-tab-prompts"
    >
      <PromptPartNav value={value} selectedKey={selectedKey} onSelectKey={onSelectKey} />
      <PromptEditor
        part={promptPartOf(selectedKey)}
        text={effectivePromptText(selectedKey, value)}
        modified={isPromptPartModified(selectedKey, value)}
        onTextChange={(text) => onChange({ ...value, [selectedKey]: text })}
        onReset={handleReset}
      />
    </div>
  );
}
