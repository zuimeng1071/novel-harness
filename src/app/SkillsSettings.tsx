import { useCallback, useEffect, useRef, useState } from 'react';
import { BUILTIN_SKILLS, type SkillImportResult } from '../core/skills.js';
import type { HarnessRepository } from '../core/repository.js';
import { SESSION_MODES, SESSION_MODE_LABELS, type SessionMode } from '../core/session-mode.js';
import type { Skill } from '../core/types.js';
import { applySkillImport, reviewSkillImport, type SkillImportReviewItem } from './skill-import-plan.js';
import {
  parseFolderSkillFiles,
  parseSingleSkillFiles,
  parseZipSkillArchive,
} from './skill-import-files.js';
import {
  SkillImportChooserDialog,
  SkillImportReviewDialog,
  type ReviewState,
} from './SkillImportDialogs.js';
import { BACK_PRIORITY_MENU, useBackLayer } from './back-navigation.js';
import { IconEdit, IconFileText, IconPlus, IconTrash } from './icons.js';
import { InfoTip } from './InfoTip.js';
import { appDialogs } from './dialog-service.js';
import { renderMarkdown } from './markdown.js';
import { SkillEditorModal } from './SkillEditorModal.js';
import { Pager } from './Pager.js';
import { LIST_PAGE_SIZE, paginate } from './pagination.js';

interface SkillsSettingsProps {
  repo: HarnessRepository | null;
  /** 嵌套弹窗打开/关闭时通知设置弹窗，避免 Escape 误关整个设置面板。 */
  onModalChange?: (open: boolean) => void;
}

const BUILTIN_ORDER = new Map(BUILTIN_SKILLS.map((skill, index) => [skill.name, index]));

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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

function uniqueWarnings(warnings: readonly string[]): string[] {
  return [...new Set(warnings.filter((warning) => warning.trim() !== ''))];
}

function initialModesFor(drafts: readonly { modes: readonly SessionMode[] }[]): SessionMode[] {
  if (drafts.length === 0) return [...SESSION_MODES];
  const first = drafts[0]!.modes.join(',');
  return drafts.every((draft) => draft.modes.join(',') === first) ? [...drafts[0]!.modes] : [...SESSION_MODES];
}

/**
 * 设置 →「Skills」：标准 DSH / Agent Skills 目录库。
 * 列表只展示卡片与启停/编辑/删除；新建、编辑走弹窗；导入走“选择来源 → 解析预览确认”弹窗流程。
 */
export function SkillsSettings({ repo, onModalChange }: SkillsSettingsProps) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rawSkillIds, setRawSkillIds] = useState<ReadonlySet<string>>(new Set());
  const [editor, setEditor] = useState<{ skill: Skill | null } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [applying, setApplying] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    if (repo === null) {
      setSkills([]);
      return;
    }
    try {
      setSkills(sortSkills(await repo.listSkills()));
    } catch (caught) {
      setError(messageOf(caught));
    }
  }, [repo]);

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
        if (!cancelled) setError(messageOf(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [repo]);

  const overlayOpen = editor !== null || importOpen || review !== null;
  useEffect(() => {
    onModalChange?.(overlayOpen);
    return () => onModalChange?.(false);
  }, [overlayOpen, onModalChange]);

  const closeImportChooser = useCallback((): void => {
    if (parsing) return;
    setImportOpen(false);
    setParseError(null);
  }, [parsing]);

  const closeReview = useCallback((): void => {
    if (!applying) setReview(null);
  }, [applying]);

  useEffect(() => {
    if (!importOpen && review === null) return undefined;
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape' || parsing || applying) return;
      event.stopPropagation();
      if (review !== null) setReview(null);
      else {
        setImportOpen(false);
        setParseError(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [applying, importOpen, parsing, review]);

  useBackLayer(importOpen, closeImportChooser, BACK_PRIORITY_MENU);
  useBackLayer(review !== null, closeReview, BACK_PRIORITY_MENU);

  const setFolderInput = useCallback((node: HTMLInputElement | null): void => {
    folderInputRef.current = node;
    if (node !== null) {
      node.setAttribute('webkitdirectory', '');
      node.setAttribute('directory', '');
    }
  }, []);

  function presentResult(result: SkillImportResult, extraWarnings: readonly string[] = []): void {
    if (!result.ok) {
      setParseError(result.message);
      return;
    }
    setReview({
      items: reviewSkillImport(result.skills, skills),
      warnings: uniqueWarnings([...extraWarnings, ...result.warnings]),
      legacyInput: result.legacyInput,
      modes: initialModesFor(result.skills),
    });
    setReviewError(null);
    setImportOpen(false);
    setParseError(null);
  }

  async function handleSingleFiles(files: readonly File[]): Promise<void> {
    if (files.length === 0) return;
    setParsing(true);
    setParseError(null);
    try {
      const outcome = await parseSingleSkillFiles(files);
      if (outcome.drafts.length === 0) {
        setParseError(outcome.warnings.length > 0 ? outcome.warnings.join('；') : '没有解析到可导入的 Skill');
        return;
      }
      presentResult(
        {
          ok: true,
          skills: outcome.drafts,
          skipped: 0,
          warnings: [],
          legacyInput: outcome.legacyInput,
        },
        outcome.warnings,
      );
    } finally {
      setParsing(false);
    }
  }

  async function handleZipFile(file: File | undefined): Promise<void> {
    if (file === undefined) return;
    setParsing(true);
    setParseError(null);
    try {
      presentResult(await parseZipSkillArchive(file));
    } finally {
      setParsing(false);
    }
  }

  async function handleFolderFiles(files: readonly File[]): Promise<void> {
    if (files.length === 0) return;
    setParsing(true);
    setParseError(null);
    try {
      const outcome = await parseFolderSkillFiles(files);
      presentResult(outcome.result, outcome.warnings);
    } catch (caught) {
      setParseError(messageOf(caught));
    } finally {
      setParsing(false);
    }
  }

  async function toggleSkill(skill: Skill): Promise<void> {
    if (repo === null) return;
    try {
      await repo.putSkill({ ...skill, enabled: !skill.enabled, updatedAt: Date.now() });
      await refresh();
    } catch (caught) {
      setError(messageOf(caught));
    }
  }

  async function deleteSkill(skill: Skill): Promise<void> {
    if (repo === null || skill.builtin) return;
    const confirmed = await appDialogs.confirm({
      title: `删除自定义 Skill「${skill.title}」？`,
      message: `将删除 /${skill.name} 及其附属文本资源。`,
      details: ['此操作不能撤销。'],
      confirmLabel: '删除 Skill',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      await repo.deleteSkill(skill.id);
      setNotice(`已删除 Skill /${skill.name}。`);
      await refresh();
    } catch (caught) {
      setError(messageOf(caught));
    }
  }

  async function handleSaved(saved: Skill, created: boolean): Promise<void> {
    setEditor(null);
    setNotice(created ? `已创建 Skill /${saved.name}，即时生效。` : `已保存 Skill /${saved.name}。`);
    await refresh();
  }

  function patchReviewItem(key: string, patch: Partial<SkillImportReviewItem>): void {
    setReview((previous) =>
      previous === null
        ? previous
        : { ...previous, items: previous.items.map((item) => (item.key === key ? { ...item, ...patch } : item)) },
    );
    setReviewError(null);
  }

  function toggleReviewMode(mode: SessionMode): void {
    setReview((previous) => {
      if (previous === null) return previous;
      const nextModes = previous.modes.includes(mode)
        ? previous.modes.filter((item) => item !== mode)
        : SESSION_MODES.filter((item) => item === mode || previous.modes.includes(item));
      return { ...previous, modes: nextModes };
    });
    setReviewError(null);
  }

  async function confirmImport(): Promise<void> {
    if (repo === null || review === null || applying) return;
    if (review.modes.length === 0) {
      setReviewError('至少选择一个适用模式');
      return;
    }
    setApplying(true);
    setReviewError(null);
    try {
      const summary = await applySkillImport(repo, review.items, review.modes);
      const legacyNote = review.legacyInput ? '（含旧格式已兼容导入）' : '';
      setNotice(
        `已导入 ${summary.created + summary.overwritten + summary.copied} 个 Skill：新建 ${summary.created}、覆盖更新 ${summary.overwritten}、副本 ${summary.copied}、跳过 ${summary.skipped}${legacyNote}。`,
      );
      setReview(null);
      await refresh();
    } catch (caught) {
      setReviewError(messageOf(caught));
    } finally {
      setApplying(false);
    }
  }

  const enabledCount = skills.filter((skill) => skill.enabled).length;

  const pagedSkills = paginate(skills, page, LIST_PAGE_SIZE);

  return (
    <>
      <div className="style-library">
        <div className="style-library__head">
          <div>
            <div className="style-library__eyebrow">SKILLS</div>
            <div className="style-library__title-row">
              <h3>
                Skills <span className="style-library__count">{skills.length} 个 · {enabledCount} 启用</span>
              </h3>
              <InfoTip label="Skills 说明">
                标准 DSH / Agent Skills 目录式指令包：每个 Skill 是一个目录，根目录 <code>SKILL.md</code>
                {' '}（YAML frontmatter 至少写 <code>name</code> 与 <code>description</code>，正文为 Markdown 指引），可随附
                {' '}<code>references/</code>、<code>scripts/</code> 等文本资源。每轮只附带当前模式适用的启用目录；模型按需调用
                {' '}<code>load_skill</code> 加载正文，再用 <code>read_skill_file</code> 读取资源（脚本只读，不执行）。
                {' '}作者也可用 <code>/命令</code> 显式加载；导入支持文件夹、ZIP、单个 SKILL.md（兼容旧 JSON 与样段文本）。
              </InfoTip>
            </div>
          </div>
          <div className="style-library__actions">
            <button
              type="button"
              className="button button--ghost button--small"
              disabled={repo === null}
              onClick={() => {
                setNotice(null);
                setEditor({ skill: null });
              }}
            >
              <IconPlus size={13} />
              新建 Skill
            </button>
            <button
              type="button"
              className="button button--primary button--small"
              disabled={repo === null || parsing}
              onClick={() => {
                setParseError(null);
                setImportOpen(true);
              }}
            >
              <IconPlus size={13} />
              {parsing ? '解析中…' : '导入 Skill'}
            </button>
          </div>
        </div>

        <input
          ref={setFolderInput}
          className="style-library__file-input"
          type="file"
          multiple
          aria-label="选择 Skill 文件夹"
          tabIndex={-1}
          onChange={(event) => {
            const files = event.currentTarget.files;
            const copy = files === null ? [] : Array.from(files);
            event.currentTarget.value = '';
            void handleFolderFiles(copy);
          }}
        />
        <input
          ref={zipInputRef}
          className="style-library__file-input"
          type="file"
          accept=".zip,application/zip,application/x-zip-compressed"
          aria-label="选择 ZIP 压缩包"
          tabIndex={-1}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            void handleZipFile(file);
          }}
        />
        <input
          ref={fileInputRef}
          className="style-library__file-input"
          type="file"
          accept=".md,.markdown,.txt,.json,text/markdown,text/plain,application/json"
          aria-label="选择 SKILL.md 或其他 Skill 文件"
          tabIndex={-1}
          onChange={(event) => {
            const files = event.currentTarget.files;
            const copy = files === null ? [] : Array.from(files);
            event.currentTarget.value = '';
            void handleSingleFiles(copy);
          }}
        />

        {notice !== null && <p className="style-library__notice" role="status">{notice}</p>}
        {error !== null && <p className="style-library__error" role="alert">{error}</p>}
        {repo === null && <p className="style-library__empty">本地仓储尚未就绪，暂时不能管理 Skills。</p>}
        {repo !== null && loading && <p className="style-library__empty">正在读取 Skills…</p>}
        {repo !== null && !loading && skills.length === 0 && (
          <div className="style-library__empty">
            <IconFileText size={20} />
            <p>还没有 Skill。可以新建、导入标准 Skill 目录，或重新打开应用初始化预设。</p>
          </div>
        )}

        {repo !== null && !loading && skills.length > 0 && (
          <>
          <ul className="style-sample-list" aria-label="Skills 列表">
            {pagedSkills.items.map((skill) => {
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
                        {skill.resources.length > 0 && (
                          <span className="style-skill__badge style-skill__badge--resources">
                            资源 {skill.resources.length}
                          </span>
                        )}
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
            {showRaw ? '返回预览' : '查看原文'}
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
                        {skill.resources.length > 0 && (
                          <div className="style-skill__resources-list" aria-label="附属资源列表">
                            {skill.resources.map((resource) => (
                              <details className="skill-resource" key={resource.path}>
                                <summary>
                                  <IconFileText size={12} />
                                  <code>{resource.path}</code>
                                  <span className="skill-resource__meta">{resource.chars.toLocaleString()} 字</span>
                                </summary>
                                <pre className="skill-resource__content">{resource.content}</pre>
                              </details>
                            ))}
                          </div>
                        )}
                      </details>
                    </div>
                    <div className="style-skill__side-actions">
                      <button
                        type="button"
                        className="icon-button icon-button--light style-skill__edit"
                        aria-label={`编辑 Skill ${skill.title}`}
                        title="编辑 Skill"
                        onClick={() => {
                          setNotice(null);
                          setEditor({ skill });
                        }}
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
          <Pager
            page={pagedSkills.page}
            pageCount={pagedSkills.pageCount}
            total={pagedSkills.total}
            onChange={setPage}
          />
          </>
        )}
      </div>

      {editor !== null && repo !== null && (
        <SkillEditorModal
          repo={repo}
          existingSkills={skills}
          skill={editor.skill}
          onClose={() => setEditor(null)}
          onSaved={(saved, created) => {
            void handleSaved(saved, created);
          }}
        />
      )}
      {importOpen && (
        <SkillImportChooserDialog
          parsing={parsing}
          error={parseError}
          onClose={closeImportChooser}
          onPickFolder={() => folderInputRef.current?.click()}
          onPickZip={() => zipInputRef.current?.click()}
          onPickFile={() => fileInputRef.current?.click()}
        />
      )}
      {review !== null && (
        <SkillImportReviewDialog
          review={review}
          applying={applying}
          error={reviewError}
          onClose={closeReview}
          onPatchItem={patchReviewItem}
          onToggleMode={toggleReviewMode}
          onConfirm={() => void confirmImport()}
        />
      )}
    </>
  );
}
