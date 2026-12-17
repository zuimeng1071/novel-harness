import { useEffect, useState, type ReactNode } from 'react';
import type { HarnessRepository } from '../core/repository.js';
import type { EntityKind, Foreshadow, Session, StoredDocument, WorkEntity } from '../core/types.js';
import { ENTITY_KINDS, ENTITY_KIND_LABELS } from '../core/entities.js';
import { buildExportFile, EXPORT_FORMATS, type ExportFormat } from '../core/export.js';
import {
  FORESHADOW_STALE_AFTER_CHAPTERS,
  FORESHADOW_STATUS_LABELS,
  isForeshadowStale,
  latestChapterFromDocuments,
} from '../core/foreshadows.js';
import { countChars, normalizeDocumentPath, titleFromPath } from '../core/workspace.js';
import { IconChevronDown, IconClose, IconPlus, IconTrash } from './icons.js';
import { BACK_PRIORITY_WORKSPACE, useBackLayer } from './back-navigation.js';
import { InfoTip } from './InfoTip.js';
import { renderMarkdown } from './markdown.js';

interface WorkspacePanelProps {
  open: boolean;
  session: Session;
  workspaceId: string | null;
  workTitle: string;
  documents: StoredDocument[];
  repo: HarnessRepository;
  onClose: () => void;
  onChanged: (documents: StoredDocument[]) => void;
}

type WorkspaceTab = 'docs' | 'entities' | 'foreshadows';
type EntityFilter = 'all' | EntityKind;
type ForeshadowFilter = 'open' | 'resolved' | 'all';

const ENTITY_KIND_RANK = new Map(ENTITY_KINDS.map((kind, index) => [kind, index]));

function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function downloadBytes(filename: string, bytes: Uint8Array, mime: string): void {
  const nativeFiles = window.__novelFiles;
  if (nativeFiles !== undefined) {
    try {
      const result = nativeFiles.saveFile(filename, mime.split(';')[0] ?? mime, base64Of(bytes));
      if (result.startsWith('ok:')) {
        window.alert(`已导出到：${result.slice(3)}`);
      } else {
        window.alert(`导出失败：${result.replace(/^error:/, '')}`);
      }
      return;
    } catch (error) {
      window.alert(`导出失败：${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  const blob = new Blob([new Uint8Array(bytes).buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function clipChars(text: string, maxChars: number): string {
  const chars = Array.from(text);
  return chars.length <= maxChars ? text : `${chars.slice(0, maxChars).join('')}…`;
}

function formatShortDate(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
  } catch {
    return '';
  }
}

function entityKindCounts(entities: readonly WorkEntity[]): Record<EntityKind, number> {
  const counts = Object.fromEntries(ENTITY_KINDS.map((kind) => [kind, 0])) as Record<EntityKind, number>;
  for (const entity of entities) counts[entity.kind] += 1;
  return counts;
}

export function WorkspacePanel({
  open,
  session,
  workspaceId,
  workTitle,
  documents,
  repo,
  onClose,
  onChanged,
}: WorkspacePanelProps) {
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [baseline, setBaseline] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [docPreview, setDocPreview] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [entityMarkdown, setEntityMarkdown] = useState(true);
  const [tab, setTab] = useState<WorkspaceTab>('docs');
  const [entities, setEntities] = useState<WorkEntity[]>([]);
  const [foreshadows, setForeshadows] = useState<Foreshadow[]>([]);
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);
  const [knowledgeError, setKnowledgeError] = useState<string | null>(null);
  const [entityFilter, setEntityFilter] = useState<EntityFilter>('all');
  const [foreshadowFilter, setForeshadowFilter] = useState<ForeshadowFilter>('open');
  const [expandedEntityId, setExpandedEntityId] = useState<string | null>(null);
  const [expandedForeshadowId, setExpandedForeshadowId] = useState<string | null>(null);
  useBackLayer(open, onClose, BACK_PRIORITY_WORKSPACE);

  const selected = documents.find((doc) => doc.path === selectedPath) ?? documents[0] ?? null;

  // 切换作品时回到文档页并清掉上一部作品的实体展开状态。
  useEffect(() => {
    setTab('docs');
    setEntityFilter('all');
    setForeshadowFilter('open');
    setExpandedEntityId(null);
    setExpandedForeshadowId(null);
    setKnowledgeError(null);
    setDocPreview(false);
    setExportOpen(false);
  }, [workspaceId]);

  useEffect(() => {
    if (!open) {
      setExportOpen(false);
      return undefined;
    }
    if (!exportOpen) return undefined;
    const onPointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Element) || event.target.closest('.workspace-export') === null) {
        setExportOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') setExportOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [exportOpen, open]);

  // 打开面板（或换书）时读取设定卡与伏笔；模型写完后重新打开即可看到。
  useEffect(() => {
    let cancelled = false;
    if (!open || workspaceId === null) {
      setEntities([]);
      setForeshadows([]);
      setKnowledgeLoading(false);
      return undefined;
    }
    setKnowledgeLoading(true);
    setKnowledgeError(null);
    Promise.all([repo.listEntities(workspaceId), repo.listForeshadows(workspaceId)])
      .then(([nextEntities, nextForeshadows]) => {
        if (cancelled) return;
        setEntities(nextEntities);
        setForeshadows(nextForeshadows);
      })
      .catch((error: unknown) => {
        if (!cancelled) setKnowledgeError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!cancelled) setKnowledgeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, workspaceId, repo]);

  useEffect(() => {
    if (selected === null || workspaceId === null) {
      setSelectedPath(null);
      setDraft('');
      setBaseline('');
      return;
    }
    if (selected.path !== selectedPath) {
      setSelectedPath(selected.path);
      setDraft(selected.content);
      setBaseline(selected.content);
      setNotice(null);
      setDocPreview(false);
      return;
    }
    if (draft === baseline) {
      setDraft(selected.content);
      setBaseline(selected.content);
    }
  }, [documents, selected, selectedPath, draft, baseline, workspaceId]);

  if (!open) return null;

  const dirty = draft !== baseline;
  const externallyChanged = selected !== null && draft === baseline && selected.content !== baseline;
  const latestChapter = latestChapterFromDocuments(documents);
  const kindCounts = entityKindCounts(entities);
  const sortedEntities = [...entities].sort(
    (left, right) =>
      (ENTITY_KIND_RANK.get(left.kind) ?? 99) - (ENTITY_KIND_RANK.get(right.kind) ?? 99) ||
      left.name.localeCompare(right.name, 'zh-Hans-CN'),
  );
  const visibleEntities =
    entityFilter === 'all' ? sortedEntities : sortedEntities.filter((entity) => entity.kind === entityFilter);
  const openForeshadowCount = foreshadows.filter((item) => item.status === 'open').length;
  const resolvedForeshadowCount = foreshadows.filter((item) => item.status === 'resolved').length;
  const staleCount = foreshadows.filter((item) => isForeshadowStale(item, latestChapter)).length;
  const visibleForeshadows =
    foreshadowFilter === 'all' ? foreshadows : foreshadows.filter((item) => item.status === foreshadowFilter);

  async function refresh(nextSelected?: string | null): Promise<void> {
    if (workspaceId === null) return;
    const next = await repo.listDocuments(workspaceId);
    onChanged(next);
    if (nextSelected !== undefined) setSelectedPath(nextSelected);
  }

  async function handleSave(): Promise<void> {
    if (selected === null || saving || workspaceId === null) return;
    if (draft.trim() === '') {
      setNotice('文档内容不能为空');
      return;
    }
    setSaving(true);
    try {
      const saved: StoredDocument = { ...selected, content: draft, updatedAt: Date.now() };
      await repo.putDocument(saved);
      setBaseline(draft);
      setNotice('已保存');
      await refresh(selected.path);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateDocument(): Promise<void> {
    if (workspaceId === null) return;
    const raw = window.prompt('新文档路径（工作区内相对路径，例如 bible/requirements.md 写作要求、bible/style.md 文风样例、bible/factions.md）');
    if (raw === null) return;
    try {
      const path = normalizeDocumentPath(raw);
      const existing = await repo.getDocument(workspaceId, path);
      if (existing === null) {
        const now = Date.now();
        await repo.putDocument({
          workspaceId,
          path,
          title: titleFromPath(path),
          content: `# ${titleFromPath(path)}\n\n`,
          createdAt: now,
          updatedAt: now,
        });
      }
      setSelectedPath(path);
      setDraft('');
      setBaseline('');
      setDocPreview(false);
      await refresh(path);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleDeleteDocument(): Promise<void> {
    if (selected === null || workspaceId === null) return;
    if (!window.confirm(`删除《${selected.title}》（${selected.path}）？此操作不能撤销。`)) return;
    await repo.deleteDocument(workspaceId, selected.path);
    setSelectedPath(null);
    setDraft('');
    setBaseline('');
    setDocPreview(false);
    await refresh();
  }

  function exportFile(format: ExportFormat): void {
    setExportOpen(false);
    try {
      const file = buildExportFile(format, workTitle.trim() !== '' ? workTitle : session.title, documents);
      downloadBytes(file.fileName, file.bytes, file.mime);
    } catch (error) {
      window.alert(`导出失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function renderKnowledgeStatus(): ReactNode {
    if (workspaceId === null) {
      return <div className="knowledge-board__empty">还没有绑定作品。用顶栏的作品菜单选择或新建一部后再查看设定与伏笔。</div>;
    }
    if (knowledgeLoading) return <div className="knowledge-board__empty">正在读取设定与伏笔…</div>;
    if (knowledgeError !== null) return <div className="knowledge-board__empty knowledge-board__empty--error">读取失败：{knowledgeError}</div>;
    return null;
  }

  return (
    <>
      <div className="workspace-backdrop" onClick={onClose} role="presentation" />
      <aside className="workspace" aria-label="作品文档与设定">
        <header className="workspace__header">
          <div>
            <div className="workspace__eyebrow">BOOKS</div>
            <h2>
              书籍
              {workTitle !== '' && <span className="workspace__work-name">{workTitle}</span>}
            </h2>
          </div>
          <div className="workspace__header-actions">
            <div className="workspace-export">
              <button
                type="button"
                className={`workspace-export__trigger${exportOpen ? ' workspace-export__trigger--open' : ''}`}
                aria-haspopup="menu"
                aria-expanded={exportOpen}
                aria-controls={exportOpen ? 'workspace-export-menu' : undefined}
                onClick={() => setExportOpen((previous) => !previous)}
              >
                导出
                <IconChevronDown size={13} />
              </button>
              {exportOpen && (
                <div className="workspace-export__menu" id="workspace-export-menu" role="menu" aria-label="导出格式">
                  {EXPORT_FORMATS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="menuitem"
                      className="workspace-export__item"
                      onClick={() => exportFile(option.id)}
                    >
                      <span>{option.label}</span>
                      <small>.{option.extension}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button type="button" className="icon-button icon-button--light" aria-label="关闭作品面板" onClick={onClose}>
              <IconClose size={18} />
            </button>
          </div>
        </header>

        <nav className="workspace-tabs" role="tablist" aria-label="书籍视图">
          <button
            type="button"
            role="tab"
            id="workspace-tab-docs"
            aria-selected={tab === 'docs'}
            aria-controls="workspace-panel-docs"
            className={`workspace-tabs__tab${tab === 'docs' ? ' workspace-tabs__tab--active' : ''}`}
            onClick={() => setTab('docs')}
          >
            文档
            <span className="workspace-tabs__count">{documents.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            id="workspace-tab-entities"
            aria-selected={tab === 'entities'}
            aria-controls="workspace-panel-entities"
            className={`workspace-tabs__tab${tab === 'entities' ? ' workspace-tabs__tab--active' : ''}`}
            onClick={() => setTab('entities')}
          >
            设定实体
            <span className="workspace-tabs__count">{entities.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            id="workspace-tab-foreshadows"
            aria-selected={tab === 'foreshadows'}
            aria-controls="workspace-panel-foreshadows"
            className={`workspace-tabs__tab${tab === 'foreshadows' ? ' workspace-tabs__tab--active' : ''}`}
            onClick={() => setTab('foreshadows')}
          >
            伏笔
            <span className="workspace-tabs__count">{foreshadows.length}</span>
            {staleCount > 0 && <span className="workspace-tabs__warn">{staleCount} 久未回收</span>}
          </button>
        </nav>

        {tab === 'docs' && (
          <div className="workspace__body" id="workspace-panel-docs" role="tabpanel" aria-labelledby="workspace-tab-docs">
            <div className="doc-list">
              <div className="doc-list__top">
                <span>文档 {documents.length}</span>
                <button type="button" className="doc-list__add" onClick={() => void handleCreateDocument()}>
                  <IconPlus size={13} />
                  新建
                </button>
              </div>
              <div className="doc-list__items">
                {workspaceId === null && (
                  <div className="doc-list__empty">还没有绑定作品。用顶栏的作品菜单选择或新建一部。</div>
                )}
                {workspaceId !== null && documents.length === 0 && (
                  <div className="doc-list__empty">还没有文档。和助手写一章，或自己新建一份。</div>
                )}
                {documents.map((doc) => (
                  <button
                    type="button"
                    key={doc.path}
                    className={`doc-item${selected?.path === doc.path ? ' doc-item--active' : ''}`}
                    onClick={() => {
                      setSelectedPath(doc.path);
                      setNotice(null);
                    }}
                    title={doc.path}
                  >
                    <span className="doc-item__title">{doc.title}</span>
                    <span className="doc-item__path">{doc.path}</span>
                  </button>
                ))}
              </div>
            </div>

            <section className="doc-editor">
              {selected === null ? (
                <div className="doc-editor__empty">
                  <div className="doc-editor__empty-mark">稿</div>
                  <p>
                    {workspaceId === null
                      ? '这场对话还没有绑定作品。绑定或新建作品后，助手写出的框架、章节和设定会存在这里。'
                      : '这里会把助手写出的框架、章节和设定都存成 Markdown 文档，你可以直接改。'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="doc-editor__meta">
                    <div>
                      <div className="doc-editor__title">{selected.title}</div>
                      <div className="doc-editor__path">{selected.path}</div>
                    </div>
                    <div className="doc-editor__status">
                      <button
                        type="button"
                        className={`doc-flag doc-preview-toggle${docPreview ? ' doc-preview-toggle--active' : ''}`}
                        aria-pressed={docPreview}
                        onClick={() => setDocPreview((previous) => !previous)}
                      >
                        {docPreview ? '返回编辑' : '预览 Markdown'}
                      </button>
                      {dirty && <span className="doc-flag doc-flag--dirty">未保存</span>}
                      {externallyChanged && <span className="doc-flag">内容已更新</span>}
                      {notice !== null && <span className="doc-flag">{notice}</span>}
                    </div>
                  </div>
                  {docPreview ? (
                    <div
                      className="doc-editor__preview markdown-body"
                      aria-label="Markdown 预览"
                      dangerouslySetInnerHTML={{ __html: renderMarkdown(draft) }}
                    />
                  ) : (
                    <textarea
                      className="doc-editor__textarea"
                      value={draft}
                      spellCheck={false}
                      onChange={(event) => {
                        setDraft(event.target.value);
                        setNotice(null);
                      }}
                    />
                  )}
                  <div className="doc-editor__footer">
                    <button type="button" className="text-button text-button--danger" onClick={() => void handleDeleteDocument()}>
                      <IconTrash size={13} />
                      删除文档
                    </button>
                    <span className="doc-editor__count">{countChars(draft)} 字</span>
                    <button
                      type="button"
                      className="button button--primary button--small"
                      disabled={!dirty || saving}
                      onClick={() => void handleSave()}
                    >
                      {saving ? '保存中…' : '保存修改'}
                    </button>
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {tab === 'entities' && (
          <section className="knowledge-board" id="workspace-panel-entities" role="tabpanel" aria-labelledby="workspace-tab-entities">
            {renderKnowledgeStatus() ??
              (workspaceId === null ? null : (
                <>
                  <div className="knowledge-board__toolbar">
                    <div className="filter-chips" role="group" aria-label="按设定类型筛选">
                    <button
                      type="button"
                      className={`filter-chip${entityFilter === 'all' ? ' filter-chip--active' : ''}`}
                      aria-pressed={entityFilter === 'all'}
                      onClick={() => {
                        setEntityFilter('all');
                        setExpandedEntityId(null);
                      }}
                    >
                      全部 <span>{entities.length}</span>
                    </button>
                    {ENTITY_KINDS.map((kind) => (
                      <button
                        type="button"
                        key={kind}
                        className={`filter-chip filter-chip--${kind}${entityFilter === kind ? ' filter-chip--active' : ''}`}
                        aria-pressed={entityFilter === kind}
                        onClick={() => {
                          setEntityFilter(kind);
                          setExpandedEntityId(null);
                        }}
                      >
                        {ENTITY_KIND_LABELS[kind]} <span>{kindCounts[kind]}</span>
                      </button>
                    ))}
                    </div>
                    <InfoTip label="设定实体说明">
                      作品设定卡：点分类筛选，再点任意实体卡片查看完整设定、别名与当前状态。这里只读展示，内容由助手通过 save_entity 等工具维护；点击卡片可收起，切换分类会收起当前详情。
                    </InfoTip>
                  </div>
                  {entities.length === 0 ? (
                    <div className="knowledge-board__empty">
                      这本作品还没有设定实体。和助手一起写故事时，它会用 <code>save_entity</code> 记录人物、地点、势力、物品与力量体系；也可以先让助手把设定整理进 <code>bible/characters.md</code> 等文档。
                    </div>
                  ) : visibleEntities.length === 0 ? (
                    <div className="knowledge-board__empty">
                      还没有「{entityFilter === 'all' ? '设定' : ENTITY_KIND_LABELS[entityFilter]}」类实体。点其他分类或「全部」查看已记录的设定。
                    </div>
                  ) : (
                    <div className="entity-list">
                      {visibleEntities.map((entity) => {
                        const expanded = expandedEntityId === entity.id;
                        return (
                          <article className={`entity-card${expanded ? ' entity-card--open' : ''}`} key={entity.id}>
                            <button
                              type="button"
                              className="entity-card__toggle"
                              aria-expanded={expanded}
                              aria-controls={`entity-detail-${entity.id}`}
                              onClick={() => setExpandedEntityId(expanded ? null : entity.id)}
                            >
                              <span className={`entity-kind entity-kind--${entity.kind}`}>{ENTITY_KIND_LABELS[entity.kind]}</span>
                              <span className="entity-card__heading">
                                <span className="entity-card__name">{entity.name}</span>
                                <span className="entity-card__summary">
                                  {entity.summary !== ''
                                    ? entity.summary
                                    : clipChars(entity.details.replace(/\s+/g, ' ').trim(), 64) || '暂无摘要，点开查看设定'}
                                </span>
                              </span>
                              <span className="entity-card__action">{expanded ? '收起' : '详情'}</span>
                            </button>
                            {expanded && (
                              <div className="entity-card__detail" id={`entity-detail-${entity.id}`}>
                                {entity.aliases.length > 0 && (
                                  <div className="entity-card__aliases">
                                    <span className="entity-field-label">别名</span>
                                    {entity.aliases.map((alias) => (
                                      <span className="alias-chip" key={alias}>{alias}</span>
                                    ))}
                                  </div>
                                )}
                                <div className="entity-detail-toolbar">
                                  <span className="entity-field-label">详情</span>
                                  <button
                                    type="button"
                                    className={`mini-toggle${entityMarkdown ? ' mini-toggle--active' : ''}`}
                                    aria-pressed={entityMarkdown}
                                    onClick={() => setEntityMarkdown((previous) => !previous)}
                                  >
                                    {entityMarkdown ? '看原文' : 'MD 预览'}
                                  </button>
                                </div>
                                {entity.details.trim() === '' ? (
                                  <div className="entity-card__details">暂无详细设定。</div>
                                ) : entityMarkdown ? (
                                  <div
                                    className="entity-card__details entity-card__details--markdown markdown-body"
                                    dangerouslySetInnerHTML={{ __html: renderMarkdown(entity.details) }}
                                  />
                                ) : (
                                  <div className="entity-card__details entity-card__details--raw">{entity.details}</div>
                                )}
                                <div className="entity-card__foot">
                                  id: {entity.id} · 更新于 {formatShortDate(entity.updatedAt)}
                                </div>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </>
              ))}
          </section>
        )}

        {tab === 'foreshadows' && (
          <section className="knowledge-board" id="workspace-panel-foreshadows" role="tabpanel" aria-labelledby="workspace-tab-foreshadows">
            {renderKnowledgeStatus() ??
              (workspaceId === null ? null : (
                <>
                  <div className="knowledge-board__toolbar">
                    <div className="filter-chips" role="group" aria-label="按伏笔状态筛选">
                    <button
                      type="button"
                      className={`filter-chip${foreshadowFilter === 'open' ? ' filter-chip--active' : ''}`}
                      aria-pressed={foreshadowFilter === 'open'}
                      onClick={() => {
                        setForeshadowFilter('open');
                        setExpandedForeshadowId(null);
                      }}
                    >
                      待回收 <span>{openForeshadowCount}</span>
                    </button>
                    <button
                      type="button"
                      className={`filter-chip${foreshadowFilter === 'resolved' ? ' filter-chip--active' : ''}`}
                      aria-pressed={foreshadowFilter === 'resolved'}
                      onClick={() => {
                        setForeshadowFilter('resolved');
                        setExpandedForeshadowId(null);
                      }}
                    >
                      已回收 <span>{resolvedForeshadowCount}</span>
                    </button>
                    <button
                      type="button"
                      className={`filter-chip${foreshadowFilter === 'all' ? ' filter-chip--active' : ''}`}
                      aria-pressed={foreshadowFilter === 'all'}
                      onClick={() => {
                        setForeshadowFilter('all');
                        setExpandedForeshadowId(null);
                      }}
                    >
                      全部 <span>{foreshadows.length}</span>
                    </button>
                    </div>
                    <InfoTip label="伏笔看板说明">
                      伏笔看板：点任意条目展开埋设章、回收说明与结果。{latestChapter > 0 && `当前最新第 ${latestChapter} 章；`}埋设超过 {FORESHADOW_STALE_AFTER_CHAPTERS} 章仍未回收会标记「久未回收」。内容由助手通过 save_foreshadow / resolve_foreshadow 维护。
                    </InfoTip>
                  </div>
                  {foreshadows.length === 0 ? (
                    <div className="knowledge-board__empty">
                      还没有记录伏笔。和助手写章节时，它会用 <code>save_foreshadow</code> 记下埋进正文的物件、话语或约定，回收后用 <code>resolve_foreshadow</code> 写明结果，再回到这里查看。
                    </div>
                  ) : visibleForeshadows.length === 0 ? (
                    <div className="knowledge-board__empty">
                      {foreshadowFilter === 'open' ? '没有待回收伏笔。' : foreshadowFilter === 'resolved' ? '还没有已回收的伏笔。' : '这个筛选下没有伏笔。'}
                    </div>
                  ) : (
                    <div className="hook-list">
                      {visibleForeshadows.map((item) => {
                        const expanded = expandedForeshadowId === item.id;
                        const stale = isForeshadowStale(item, latestChapter);
                        const plantedText = item.plantedChapter === null ? '埋设章未记录' : `埋设于第 ${item.plantedChapter} 章`;
                        const resolvedText = item.resolvedChapter === null ? '回收章未记录' : `回收于第 ${item.resolvedChapter} 章`;
                        return (
                          <article
                            className={`hook-card${expanded ? ' hook-card--open' : ''}${stale ? ' hook-card--stale' : ''}`}
                            key={item.id}
                          >
                            <button
                              type="button"
                              className="hook-card__toggle"
                              aria-expanded={expanded}
                              aria-controls={`hook-detail-${item.id}`}
                              onClick={() => setExpandedForeshadowId(expanded ? null : item.id)}
                            >
                              <span className={`hook-status hook-status--${item.status}`}>{FORESHADOW_STATUS_LABELS[item.status]}</span>
                              <span className="hook-card__heading">
                                <span className="hook-card__content">{item.content}</span>
                                <span className="hook-card__meta">
                                  {plantedText}
                                  {stale ? ' · 久未回收' : ''}
                                  {item.status === 'resolved' ? ` · ${resolvedText}` : ''}
                                </span>
                              </span>
                              <span className="hook-card__action">{expanded ? '收起' : '详情'}</span>
                            </button>
                            {expanded && (
                              <div className="hook-card__detail" id={`hook-detail-${item.id}`}>
                                <div className="hook-card__row">
                                  <span className="entity-field-label">内容</span>
                                  <p>{item.content}</p>
                                </div>
                                <div className="hook-card__row">
                                  <span className="entity-field-label">埋设</span>
                                  <p>
                                    {plantedText}
                                    {stale ? `；截至第 ${latestChapter} 章已超过 ${FORESHADOW_STALE_AFTER_CHAPTERS} 章未回收` : ''}
                                  </p>
                                </div>
                                {item.status === 'resolved' && (
                                  <div className="hook-card__row">
                                    <span className="entity-field-label">回收</span>
                                    <p>
                                      {resolvedText}：{item.resolution === '' ? '（未写回收说明）' : item.resolution}
                                    </p>
                                  </div>
                                )}
                                <div className="entity-card__foot">
                                  id: {item.id} · 更新于 {formatShortDate(item.updatedAt)}
                                </div>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </>
              ))}
          </section>
        )}
      </aside>
    </>
  );
}
