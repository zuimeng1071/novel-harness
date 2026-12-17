import { useEffect, useRef, useState } from 'react';
import type { HarnessRepository } from '../core/repository.js';
import { newId } from '../core/ids.js';
import { applyMarkdownEdit, type MarkdownEditAction } from '../core/markdown-edit.js';
import {
  BUILTIN_SKILLS,
  parseSkillImport,
  validateSkillInput,
  type SkillField,
} from '../core/skills.js';
import { SESSION_MODES, SESSION_MODE_LABELS, type SessionMode } from '../core/session-mode.js';
import type { Skill } from '../core/types.js';
import { IconClose, IconEdit, IconFileText, IconPlus, IconTrash } from './icons.js';
import { InfoTip } from './InfoTip.js';
import { renderMarkdown } from './markdown.js';

interface SkillsSettingsProps {
  repo: HarnessRepository | null;
}

const SKILL_IMPORT_MAX_BYTES = 2_000_000;
const BUILTIN_ORDER = new Map(BUILTIN_SKILLS.map((skill, index) => [skill.name, index]));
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
}

interface EditorProblem {
  field: SkillField;
  message: string;
}

function sortSkills(skills: readonly Skill[]): Skill[] {
  return [...skills].sort((left, right) => {
    if (left.builtin !== right.builtin) return left.builtin ? -1 : 1;
    if (left.builtin && right.builtin) {
      return (BUILTIN_ORDER.get(left.name) ?? 99) - (BUILTIN_ORDER.get(right.name) ?? 99);
    }
    return left.createdAt - right.createdAt || left.id.localeCompare(right.id);
  });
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
  };
}

/**
 * 设置 →「Skills」：通用指令包（不止文风，可导入），每个 Skill 是一份 Markdown；
 * 轻量 Markdown 编辑器（格式工具条 + 实时预览）、可多选适用模式、/命令 展示、启停与导入。
 */
export function SkillsSettings({ repo }: SkillsSettingsProps) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rawSkillIds, setRawSkillIds] = useState<ReadonlySet<string>>(new Set());
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [editorProblem, setEditorProblem] = useState<EditorProblem | null>(null);
  const [savingEditor, setSavingEditor] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mdTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  async function refresh(): Promise<void> {
    if (repo === null) {
      setSkills([]);
      return;
    }
    try {
      const list = await repo.listSkills();
      setSkills(sortSkills(list));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    if (repo === null) {
      setSkills([]);
      setLoading(false);
      return undefined;
    }
    repo
      .listSkills()
      .then((list) => {
        if (!cancelled) setSkills(sortSkills(list));
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [repo]);

  async function handleFiles(fileList: FileList | null): Promise<void> {
    if (repo === null || fileList === null || fileList.length === 0) return;
    const files = Array.from(fileList);
    if (fileInputRef.current !== null) fileInputRef.current.value = '';
    setImporting(true);
    setError(null);
    setNotice(null);
    const reservedNames = skills.map((skill) => skill.name);
    const errors: string[] = [];
    let imported = 0;
    let skipped = 0;
    for (const file of files) {
      if (file.size > SKILL_IMPORT_MAX_BYTES) {
        errors.push(`「${file.name}」超过 2 MB 上限`);
        continue;
      }
      let text: string;
      try {
        text = await file.text();
      } catch {
        errors.push(`无法读取文件「${file.name}」`);
        continue;
      }
      const parsed = parseSkillImport(text, { filename: file.name, reservedNames });
      if (!parsed.ok) {
        errors.push(`${file.name}：${parsed.message}`);
        continue;
      }
      const now = Date.now();
      for (const draft of parsed.skills) {
        const skill: Skill = {
          id: newId('skill'),
          name: draft.name,
          title: draft.title,
          description: draft.description,
          content: draft.content,
          enabled: draft.enabled,
          builtin: false,
          modes: [...draft.modes],
          createdAt: now,
          updatedAt: now,
        };
        await repo.putSkill(skill);
        reservedNames.push(skill.name);
        imported += 1;
      }
      skipped += parsed.skipped;
    }
    if (imported > 0) {
      setNotice(`已导入 ${imported} 个 Skill${skipped > 0 ? `，跳过 ${skipped} 条无效/超限内容` : ''}，即时生效。`);
    }
    if (errors.length > 0) setError(errors.join('；'));
    await refresh();
    setImporting(false);
  }

  async function toggleSkill(skill: Skill): Promise<void> {
    if (repo === null) return;
    await repo.putSkill({ ...skill, enabled: !skill.enabled, updatedAt: Date.now() });
    if (editor?.id === skill.id) setEditor({ ...editor, enabled: !skill.enabled });
    await refresh();
  }

  async function deleteSkill(skill: Skill): Promise<void> {
    if (repo === null || skill.builtin) return;
    if (!window.confirm(`删除自定义 Skill「${skill.title}」（/${skill.name}）？此操作不能撤销。`)) return;
    await repo.deleteSkill(skill.id);
    if (editor?.id === skill.id) {
      setEditor(null);
      setEditorProblem(null);
    }
    setNotice(`已删除 Skill /${skill.name}。`);
    await refresh();
  }

  function openNewSkill(): void {
    setEditorProblem(null);
    setEditor({
      id: null,
      name: '',
      title: '',
      description: '',
      content: STARTER_CONTENT,
      enabled: true,
      modes: [...SESSION_MODES],
    });
  }

  function openEditSkill(skill: Skill): void {
    setEditorProblem(null);
    setEditor(editorOf(skill));
  }

  function closeEditor(): void {
    setEditor(null);
    setEditorProblem(null);
  }

  function patchEditor(patch: Partial<EditorState>): void {
    setEditor((previous) => (previous === null ? previous : { ...previous, ...patch }));
    setEditorProblem(null);
  }

  function toggleMode(mode: SessionMode): void {
    if (editor === null) return;
    const nextModes = editor.modes.includes(mode)
      ? editor.modes.filter((item) => item !== mode)
      : SESSION_MODES.filter((item) => item === mode || editor.modes.includes(item));
    setEditor({ ...editor, modes: nextModes });
    setEditorProblem(null);
  }

  function applyFormat(action: MarkdownEditAction): void {
    if (editor === null) return;
    const element = mdTextareaRef.current;
    const start = element?.selectionStart ?? editor.content.length;
    const end = element?.selectionEnd ?? start;
    const result = applyMarkdownEdit(editor.content, start, end, action);
    setEditor({ ...editor, content: result.value });
    setEditorProblem(null);
    requestAnimationFrame(() => {
      const target = mdTextareaRef.current;
      if (target === null) return;
      target.focus();
      target.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  }

  async function saveEditor(): Promise<void> {
    if (repo === null || editor === null || savingEditor) return;
    const checked = validateSkillInput(
      {
        name: editor.name,
        title: editor.title,
        description: editor.description,
        content: editor.content,
        enabled: editor.enabled,
        modes: editor.modes,
      },
      { existing: skills, ...(editor.id === null ? {} : { editingId: editor.id }) },
    );
    if (!checked.ok) {
      setEditorProblem({ field: checked.field, message: checked.message });
      return;
    }
    setSavingEditor(true);
    try {
      const previous = editor.id === null ? null : skills.find((skill) => skill.id === editor.id) ?? null;
      const now = Date.now();
      const skill: Skill = {
        id: previous?.id ?? newId('skill'),
        ...checked.value,
        builtin: previous?.builtin ?? false,
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
      };
      await repo.putSkill(skill);
      setEditor(null);
      setEditorProblem(null);
      setNotice(previous === null ? `已创建 Skill /${skill.name}，即时生效。` : `已保存 Skill /${skill.name}。`);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSavingEditor(false);
    }
  }

  const enabledCount = skills.filter((skill) => skill.enabled).length;

  function renderEditor() {
    if (editor === null) return null;
    const editingExisting = editor.id !== null;
    const contentChars = Array.from(editor.content).length;
    const fieldError = (field: SkillField) =>
      editorProblem?.field === field ? (
        <span className="skill-editor__error" role="alert">
          {editorProblem.message}
        </span>
      ) : null;
    return (
      <section className="skill-editor" aria-label={editingExisting ? '编辑 Skill' : '新建 Skill'}>
        <div className="skill-editor__head">
          <div>
            <div className="skill-editor__eyebrow">{editingExisting ? 'EDIT SKILL' : 'NEW SKILL'}</div>
            <h4>{editingExisting ? `编辑 /${editor.name || '…'}` : '新建 Skill'}</h4>
          </div>
          <button type="button" className="icon-button icon-button--light" aria-label="关闭编辑器" onClick={closeEditor}>
            <IconClose size={16} />
          </button>
        </div>

        <div className="skill-editor__fields">
          <label className="skill-editor__field">
            <span className="field__label">命令</span>
            <span className={`skill-editor__command${editorProblem?.field === 'name' ? ' skill-editor__command--error' : ''}`}>
              <span aria-hidden="true">/</span>
              <input
                name="skillCommand"
                value={editor.name}
                maxLength={40}
                placeholder="gulong"
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="none"
                aria-label="Skill 命令"
                onChange={(event) => patchEditor({ name: event.target.value })}
              />
            </span>
            {fieldError('name')}
          </label>
          <label className="skill-editor__field">
            <span className="field__label">标题</span>
            <input
              name="skillTitle"
              value={editor.title}
              maxLength={40}
              placeholder="例如：古龙风 / 去 AI 味"
              onChange={(event) => patchEditor({ title: event.target.value })}
            />
            {fieldError('title')}
          </label>
          <label className="skill-editor__field skill-editor__field--wide">
            <span className="field__label">适用说明</span>
            <textarea
              name="skillDescription"
              value={editor.description}
              rows={2}
              maxLength={180}
              placeholder="目录里的一句话：什么时候使用这个 Skill"
              onChange={(event) => patchEditor({ description: event.target.value })}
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
                onChange={(event) => patchEditor({ enabled: event.target.checked })}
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
              ref={mdTextareaRef}
              className="skill-editor__textarea"
              aria-label="Skill 正文 Markdown"
              value={editor.content}
              spellCheck={false}
              onChange={(event) => patchEditor({ content: event.target.value })}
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
            <span>{contentChars.toLocaleString()} / 16,000 字</span>
            {fieldError('content')}
          </div>
        </div>

        <div className="skill-editor__footer">
          <button type="button" className="button button--ghost button--small" onClick={closeEditor} disabled={savingEditor}>
            取消
          </button>
          <button
            type="button"
            className="button button--primary button--small"
            onClick={() => void saveEditor()}
            disabled={savingEditor || repo === null}
          >
            {savingEditor ? '保存中…' : editingExisting ? '保存 Skill' : '创建 Skill'}
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="style-library">
      <div className="style-library__head">
        <div>
          <div className="style-library__eyebrow">SKILLS</div>
          <div className="style-library__title-row">
            <h3>
              Skills <span className="style-library__count">{skills.length} 个 · {enabledCount} 启用</span>
            </h3>
            <InfoTip label="Skills 说明">
              Skills 是可导入的指令包，不止文风：也可写拆书、修订、审校、设定整理等流程。每轮只附带当前模式适用的启用目录；模型按需调用 <code>load_skill</code> 加载正文，作者也可以用 <code>/命令</code> 直接加载。适用模式可多选；通用会话可使用全部启用的 Skill。预设可编辑与启停，自定义可删除；导入支持 Skill JSON、旧样段 JSON 与带 frontmatter 的 Markdown。
            </InfoTip>
          </div>
        </div>
        <div className="style-library__actions">
          <button
            type="button"
            className="button button--ghost button--small"
            disabled={repo === null || editor !== null}
            onClick={openNewSkill}
          >
            <IconPlus size={13} />
            新建 Skill
          </button>
          <button
            type="button"
            className="button button--primary button--small"
            disabled={repo === null || importing}
            onClick={() => fileInputRef.current?.click()}
          >
            <IconPlus size={13} />
            {importing ? '导入中…' : '导入 Skill'}
          </button>
        </div>
        <input
          ref={fileInputRef}
          className="style-library__file-input"
          type="file"
          multiple
          accept=".json,.md,.markdown,.txt,.text,application/json,text/plain,text/markdown"
          aria-label="导入 Skill 文件"
          onChange={(event) => {
            void handleFiles(event.target.files);
          }}
        />
      </div>

      {notice !== null && <p className="style-library__notice" role="status">{notice}</p>}
      {error !== null && <p className="style-library__error" role="alert">{error}</p>}
      {repo === null && <p className="style-library__empty">本地仓储尚未就绪，暂时不能管理 Skills。</p>}
      {repo !== null && loading && <p className="style-library__empty">正在读取 Skills…</p>}
      {repo !== null && !loading && skills.length === 0 && editor === null && (
        <div className="style-library__empty">
          <IconFileText size={20} />
          <p>还没有 Skill。可以新建、导入，或重新打开应用初始化预设。</p>
        </div>
      )}

      {renderEditor()}

      {repo !== null && !loading && skills.length > 0 && (
        <ul className="style-sample-list" aria-label="Skills 列表">
          {skills.map((skill) => {
            const switchLabel = `Skill ${skill.title}（/${skill.name}）`;
            const showRaw = rawSkillIds.has(skill.id);
            return (
              <li key={skill.id} className={`style-skill${skill.enabled ? '' : ' style-skill--off'}`}>
                <div className="style-skill__row">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={skill.enabled}
                    aria-label={`${skill.enabled ? '停用' : '启用'}${switchLabel}`}
                    className={`style-toggle${skill.enabled ? ' style-toggle--on' : ''}`}
                    onClick={() => void toggleSkill(skill)}
                  >
                    <span className="style-toggle__knob" />
                  </button>
                  <div className="style-skill__main">
                    <div className="style-skill__head">
                      <strong>{skill.title}</strong>
                      <code className="style-skill__name">/{skill.name}</code>
                      <span className={`style-skill__badge${skill.builtin ? ' style-skill__badge--builtin' : ''}`}>
                        {skill.builtin ? '预设' : '自定义'}
                      </span>
                      <span className="style-skill__status">{skill.enabled ? '启用中' : '已停用'}</span>
                    </div>
                    <p className="style-skill__desc">{skill.description}</p>
                    <div className="skill-mode-list" aria-label={`适用模式：${skill.modes.map((mode) => SESSION_MODE_LABELS[mode]).join('、')}`}>
                      {skill.modes.map((mode) => (
                        <span className="skill-mode-badge" key={mode}>{SESSION_MODE_LABELS[mode]}</span>
                      ))}
                    </div>
                    <details className="style-skill__details">
                      <summary>查看 Skill 指引</summary>
                      <div className="style-skill__details-toolbar">
                        <span className="entity-field-label">指引正文</span>
                        <button
                          type="button"
                          className={`mini-toggle${showRaw ? ' mini-toggle--active' : ''}`}
                          aria-pressed={showRaw}
                          onClick={() =>
                            setRawSkillIds((previous) => {
                              const next = new Set(previous);
                              if (next.has(skill.id)) next.delete(skill.id);
                              else next.add(skill.id);
                              return next;
                            })
                          }
                        >
                          {showRaw ? 'MD 预览' : '看原文'}
                        </button>
                      </div>
                      {showRaw ? (
                        <pre className="style-skill__content">{skill.content}</pre>
                      ) : (
                        <div
                          className="style-skill__content style-skill__content--markdown markdown-body"
                          dangerouslySetInnerHTML={{ __html: renderMarkdown(skill.content) }}
                        />
                      )}
                    </details>
                  </div>
                  <div className="style-skill__side-actions">
                    <button
                      type="button"
                      className="icon-button icon-button--light style-skill__edit"
                      aria-label={`编辑 Skill ${skill.title}`}
                      title="编辑 Skill"
                      onClick={() => openEditSkill(skill)}
                    >
                      <IconEdit size={15} />
                    </button>
                    {!skill.builtin && (
                      <button
                        type="button"
                        className="icon-button icon-button--light style-sample__delete"
                        aria-label={`删除 Skill ${skill.title}`}
                        title="删除自定义 Skill"
                        onClick={() => void deleteSkill(skill)}
                      >
                        <IconTrash size={15} />
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
