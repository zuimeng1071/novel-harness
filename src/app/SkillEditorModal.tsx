import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { HarnessRepository } from '../core/repository.js';
import { newId } from '../core/ids.js';
import { applyMarkdownEdit, type MarkdownEditAction } from '../core/markdown-edit.js';
import {
  SKILL_CONTENT_MAX_CHARS,
  SKILL_DESCRIPTION_MAX_CHARS,
  SKILL_NAME_MAX_CHARS,
  SKILL_TITLE_MAX_CHARS,
  validateSkillInput,
  type SkillField,
} from '../core/skills.js';
import { SESSION_MODES, SESSION_MODE_LABELS, type SessionMode } from '../core/session-mode.js';
import type { Skill, SkillResource } from '../core/types.js';
import { BACK_PRIORITY_MENU, useBackLayer } from './back-navigation.js';
import { discardDraftRequest, isSkillEditorDirty } from './dirty-state.js';
import { appDialogs } from './dialog-service.js';
import { useModalFocus } from './modal-focus.js';
import { IconClose, IconFileText } from './icons.js';
import { InfoTip } from './InfoTip.js';
import { renderMarkdown } from './markdown.js';

const STARTER_CONTENT = [
  '# 新 Skill',
  '',
  '## 使用方式',
  '- 写清模型在什么情况下使用这个 Skill，以及要遵循的步骤、方法与约束。',
  '- 作者本轮明确要求、已确认设定与作品写作要求始终优先。',
  '',
].join('\n');

const MD_ACTIONS: readonly { action: MarkdownEditAction; label: string; title: string }[] = [
  { action: 'bold', label: '粗体', title: '加粗选区' },
  { action: 'heading', label: '标题', title: '当前段落设为二级标题' },
  { action: 'list', label: '列表', title: '设为无序列表' },
  { action: 'quote', label: '引用', title: '设为引用' },
  { action: 'code', label: '代码', title: '行内代码或代码块' },
  { action: 'link', label: '链接', title: '插入 Markdown 链接' },
  { action: 'divider', label: '分隔线', title: '插入分隔线' },
];

interface EditorState {
  id: string | null;
  name: string;
  title: string;
  description: string;
  content: string;
  enabled: boolean;
  modes: SessionMode[];
  resources: SkillResource[];
  builtin: boolean;
}

interface EditorProblem {
  field: SkillField;
  message: string;
}

function editorOf(skill: Skill): EditorState {
  return {
    id: skill.id,
    name: skill.name,
    title: skill.title,
    description: skill.description,
    content: skill.content,
    enabled: skill.enabled,
    modes: [...skill.modes],
    resources: skill.resources.map((resource) => ({ ...resource })),
    builtin: skill.builtin,
  };
}

function newEditor(): EditorState {
  return {
    id: null,
    name: '',
    title: '',
    description: '',
    content: STARTER_CONTENT,
    enabled: true,
    modes: [...SESSION_MODES],
    resources: [],
    builtin: false,
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(bytes >= 10240 ? 0 : 1)} KB`;
}

function ResourceList({ resources }: { resources: readonly SkillResource[] }) {
  return (
    <div className="skill-editor__resources">
      <div className="skill-editor__resources-head">
        <span className="field__label">附属资源（只读）</span>
        <InfoTip label="附属资源说明">
          随标准 Skill 文件夹或 ZIP 导入的 references/、scripts/ 等文本资源保存在本机，模型可在加载 Skill 后按需只读读取；脚本只作为文本参考，本应用不会执行。编辑弹窗内只读预览，不支持增删改资源。
        </InfoTip>
      </div>
      {resources.length === 0 ? (
        <p className="skill-editor__resources-empty">没有附属文本资源。需要随附指引时，把 <code>references/</code> 等文件放进 Skill 文件夹或 ZIP 再导入。</p>
      ) : (
        <div className="skill-resource-list">
          {resources.map((resource) => (
            <details className="skill-resource" key={resource.path}>
              <summary>
                <IconFileText size={13} />
                <code>{resource.path}</code>
                <span className="skill-resource__meta">
                  {formatBytes(resource.bytes)} · {resource.chars.toLocaleString()} 字
                </span>
              </summary>
              <pre className="skill-resource__content">{resource.content}</pre>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

export interface SkillEditorModalProps {
  repo: HarnessRepository;
  existingSkills: readonly Skill[];
  /** null 表示新建；传入 Skill 表示编辑。 */
  skill: Skill | null;
  onClose: () => void;
  onSaved: (skill: Skill, created: boolean) => void;
}

/** 新建/编辑 Skill 的弹窗：字段校验、Markdown 工具条与预览、只读附属资源预览。 */
export function SkillEditorModal({ repo, existingSkills, skill, onClose, onSaved }: SkillEditorModalProps) {
  const baselineRef = useRef<EditorState | null>(null);
  if (baselineRef.current === null) {
    baselineRef.current = skill === null ? newEditor() : editorOf(skill);
  }
  const [editor, setEditor] = useState<EditorState>(() => (skill === null ? newEditor() : editorOf(skill)));
  const [problem, setProblem] = useState<EditorProblem | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const editingExisting = editor.id !== null;
  const dirty = isSkillEditorDirty(editor, baselineRef.current);
  const closingRef = useRef(false);
  const requestClose = (): void => {
    if (saving || closingRef.current) return;
    if (!dirty) {
      onClose();
      return;
    }
    closingRef.current = true;
    void appDialogs
      .confirm(discardDraftRequest('Skill 编辑'))
      .then((confirmed) => {
        if (confirmed) onClose();
      })
      .finally(() => {
        closingRef.current = false;
      });
  };
  useBackLayer(true, requestClose, BACK_PRIORITY_MENU);
  useModalFocus({ open: true, dialogRef, onClose: requestClose });

  function patch(patchValue: Partial<EditorState>): void {
    setEditor((previous) => ({ ...previous, ...patchValue }));
    setProblem(null);
    setSaveError(null);
  }

  function toggleMode(mode: SessionMode): void {
    const nextModes = editor.modes.includes(mode)
      ? editor.modes.filter((item) => item !== mode)
      : SESSION_MODES.filter((item) => item === mode || editor.modes.includes(item));
    patch({ modes: nextModes });
  }

  function applyFormat(action: MarkdownEditAction): void {
    const element = textareaRef.current;
    const start = element?.selectionStart ?? editor.content.length;
    const end = element?.selectionEnd ?? start;
    const result = applyMarkdownEdit(editor.content, start, end, action);
    patch({ content: result.value });
    requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (target === null) return;
      target.focus();
      target.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  }

  async function save(): Promise<void> {
    if (saving) return;
    const submitted = editor;
    const created = editor.id === null;
    const checked = validateSkillInput(
      {
        name: editor.name,
        title: editor.title,
        description: editor.description,
        content: editor.content,
        enabled: editor.enabled,
        modes: editor.modes,
        resources: editor.resources,
      },
      { existing: existingSkills, ...(editor.id === null ? {} : { editingId: editor.id }) },
    );
    if (!checked.ok) {
      setProblem({ field: checked.field, message: checked.message });
      return;
    }
    const now = Date.now();
    const next: Skill = {
      id: editor.id ?? newId('skill'),
      ...checked.value,
      builtin: editor.builtin,
      createdAt: skill?.createdAt ?? now,
      updatedAt: now,
    };
    setSaving(true);
    setSaveError(null);
    try {
      await repo.putSkill(next);
      const savedEditor = editorOf(next);
      baselineRef.current = savedEditor;
      // 保存期间若又编辑了字段，保留新草稿并继续标脏；没有新编辑则回填空格等规范化结果。
      setEditor((previous) =>
        isSkillEditorDirty(previous, submitted)
          ? { ...previous, id: next.id, builtin: next.builtin }
          : savedEditor,
      );
      setProblem(null);
      onSaved(next, created);
      appDialogs.toast(created ? `已创建 Skill /${next.name}，即时生效` : `已保存 Skill /${next.name}`);
    } catch (caught) {
      setSaveError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  }

  const fieldError = (field: SkillField) =>
    problem?.field === field ? (
      <span className="skill-editor__error" role="alert">
        {problem.message}
      </span>
    ) : null;
  const contentChars = Array.from(editor.content).length;

  return createPortal(
    <div
      className="modal-backdrop skill-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="modal skill-modal skill-modal--editor"
        role="dialog"
        aria-modal="true"
        aria-labelledby="skill-editor-title"
      >
        <div className="modal__header skill-modal__header">
          <div>
            <div className="modal__eyebrow">{editingExisting ? 'EDIT SKILL' : 'NEW SKILL'}</div>
            <h2 id="skill-editor-title">{editingExisting ? `编辑 /${editor.name || '…'}` : '新建 Skill'}</h2>
          </div>
          <button
            type="button"
            className="icon-button icon-button--light"
            aria-label="关闭弹窗"
            onClick={requestClose}
            disabled={saving}
          >
            <IconClose size={17} />
          </button>
        </div>

        <div className="modal__body skill-modal__body">
          <p className="skill-modal__hint">
            标准 Skill 目录为 <code>skill-name/SKILL.md</code>：frontmatter 写 <code>name</code> 与 <code>description</code>，正文为 Markdown 指引。
            此处修改元数据与正文，附属资源保持只读。
          </p>

          <div className="skill-editor__fields">
            <label className="skill-editor__field">
              <span className="field__label">命令</span>
              <span className={`skill-editor__command${problem?.field === 'name' ? ' skill-editor__command--error' : ''}`}>
                <span aria-hidden="true">/</span>
                <input
                  name="skillCommand"
                  value={editor.name}
                  maxLength={SKILL_NAME_MAX_CHARS}
                  placeholder="gulong"
                  spellCheck={false}
                  autoComplete="off"
                  autoCapitalize="none"
                  aria-label="Skill 命令"
                  onChange={(event) => patch({ name: event.target.value })}
                />
              </span>
              {fieldError('name')}
            </label>
            <label className="skill-editor__field">
              <span className="field__label">标题</span>
              <input
                name="skillTitle"
                value={editor.title}
                maxLength={SKILL_TITLE_MAX_CHARS}
                placeholder="例如：古龙风 / 去 AI 味"
                onChange={(event) => patch({ title: event.target.value })}
              />
              {fieldError('title')}
            </label>
            <label className="skill-editor__field skill-editor__field--wide">
              <span className="field__label">适用说明</span>
              <textarea
                name="skillDescription"
                value={editor.description}
                rows={2}
                maxLength={SKILL_DESCRIPTION_MAX_CHARS}
                placeholder="目录里的一句话：什么时候使用这个 Skill"
                onChange={(event) => patch({ description: event.target.value })}
              />
              {fieldError('description')}
            </label>
            <div className="skill-editor__field">
              <span className="field__label field__label-row">
                适用模式
                <InfoTip label="适用模式说明">
                  可多选。只有勾选的创作模式会将该 Skill 放入每轮目录与 / 菜单；通用会话（未选模式）可使用全部启用的 Skill。
                </InfoTip>
              </span>
              <div className="skill-mode-picker" role="group" aria-label="适用模式">
                {SESSION_MODES.map((mode) => {
                  const active = editor.modes.includes(mode);
                  return (
                    <button
                      key={mode}
                      type="button"
                      className={`filter-chip${active ? ' filter-chip--active' : ''}`}
                      aria-pressed={active}
                      onClick={() => toggleMode(mode)}
                    >
                      {SESSION_MODE_LABELS[mode]}
                    </button>
                  );
                })}
              </div>
              {fieldError('modes')}
            </div>
            <div className="skill-editor__field skill-editor__field--enabled">
              <span className="field__label">状态</span>
              <label className="skill-editor__switch-label">
                <input
                  type="checkbox"
                  className="switch"
                  checked={editor.enabled}
                  aria-label="启用 Skill"
                  onChange={(event) => patch({ enabled: event.target.checked })}
                />
                <span>{editor.enabled ? '启用' : '停用'}</span>
              </label>
            </div>
          </div>

          <div className="skill-editor__markdown">
            <div className="skill-editor__markdown-head">
              <span className="field__label">正文（Markdown）</span>
              <div className="md-toolbar" role="toolbar" aria-label="Markdown 格式工具">
                {MD_ACTIONS.map((item) => (
                  <button
                    key={item.action}
                    type="button"
                    className="md-toolbar__button"
                    title={item.title}
                    aria-label={item.title}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyFormat(item.action)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="skill-editor__markdown-grid">
              <textarea
                ref={textareaRef}
                className="skill-editor__textarea"
                aria-label="Skill 正文 Markdown"
                value={editor.content}
                spellCheck={false}
                onChange={(event) => patch({ content: event.target.value })}
              />
              <div className="skill-editor__preview markdown-body" aria-label="Markdown 实时预览">
                {editor.content.trim() === '' ? (
                  <p className="skill-editor__preview-empty">Markdown 实时预览</p>
                ) : (
                  <div dangerouslySetInnerHTML={{ __html: renderMarkdown(editor.content) }} />
                )}
              </div>
            </div>
            <div className="skill-editor__markdown-foot">
              <span>{contentChars.toLocaleString()} / {SKILL_CONTENT_MAX_CHARS.toLocaleString()} 字</span>
              {fieldError('content')}
            </div>
          </div>

          <ResourceList resources={editor.resources} />
          {saveError !== null && (
            <p className="skill-modal__error" role="alert">
              保存失败：{saveError}
            </p>
          )}
        </div>

        <div className="modal__footer skill-modal__footer">
          <button type="button" className="button button--ghost button--small" onClick={requestClose} disabled={saving}>
            取消
          </button>
          <button
            type="button"
            className="button button--primary button--small"
            onClick={() => void save()}
            disabled={saving}
          >
            {saving ? '保存中…' : editingExisting ? '保存 Skill' : '创建 Skill'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
