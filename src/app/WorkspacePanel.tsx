import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { HarnessRepository } from '../core/repository.js';
import type { AndroidFileBridge } from '../platform/android-env.js';
import type {
  ChapterSnapshot,
  ContextPins,
  EntityKind,
  Foreshadow,
  ReviewAnnotation,
  Session,
  StoredDocument,
  WorkEntity,
  WorkEvent,
} from '../core/types.js';
import { ENTITY_KINDS, ENTITY_KIND_LABELS } from '../core/entities.js';
import {
  classifyDocumentPath,
  groupDocumentsByCategory,
  type DocumentCategoryId,
} from '../core/document-categories.js';
import { normalizeContextPins } from '../core/context-pins.js';
import {
  buildExportFile,
  EXPORT_FORMATS,
  formatDocxExportHint,
  resolveExportTitle,
  type ExportFormat,
} from '../core/export.js';
import {
  FORESHADOW_STALE_AFTER_CHAPTERS,
  FORESHADOW_STATUS_LABELS,
  isForeshadowStale,
  latestChapterFromDocuments,
} from '../core/foreshadows.js';
import { countChars, listChapterDocs, normalizeDocumentPath, titleFromPath } from '../core/workspace.js';
import { acceptReviewAnnotation, ignoreReviewAnnotation } from '../core/review-actions.js';
import { rollbackChapterSnapshot } from '../core/snapshot-actions.js';
import { diffText, SNAPSHOT_DIFF_MAX_CHARS } from '../core/snapshots.js';
import { formatWorkEventLine } from '../core/events.js';
import { setEntityLock } from '../core/entity-actions.js';
import {
  REVIEW_SEVERITY_LABELS,
  REVIEW_STATUS_LABELS,
  REVIEW_TYPE_LABELS,
} from '../core/review.js';
import { IconCheck, IconChevronDown, IconClose, IconCopy, IconPlus, IconRefresh, IconTrash } from './icons.js';
import { copyText } from './clipboard.js';
import { BACK_PRIORITY_WORKSPACE, useBackLayer } from './back-navigation.js';
import { InfoTip } from './InfoTip.js';
import { Pager } from './Pager.js';
import { DOCUMENT_PAGE_SIZE, LIST_PAGE_SIZE, paginate } from './pagination.js';
import { renderMarkdown } from './markdown.js';
import { discardDraftRequest } from './dirty-state.js';
import { appDialogs } from './dialog-service.js';
import { newDocumentPromptRequest } from './input-dialog-requests.js';
import { useModalFocus } from './modal-focus.js';
import { nextTabIndexForKey } from './tabs.js';
import { toggledSetMember, withoutSetMember } from './collection-utils.js';
import { loadWorkspaceDetails, type WorkspaceRefreshResult } from './workspace-refresh.js';

interface WorkspacePanelProps {
  open: boolean;
  workspaceId: string | null;
  workTitle: string;
  documents: StoredDocument[];
  repo: HarnessRepository;
  session: Session | null;
  onSessionUpdated?: () => Promise<void> | void;
  onClose: () => void;
  onChanged: (documents: StoredDocument[]) => void;
  onRefresh: () => Promise<WorkspaceRefreshResult>;
  /** 生成中的作品数据版本信号；递增且面板打开、无未保存草稿时静默刷新详情。 */
  refreshTick?: number;
}

type WorkspaceTab = 'docs' | 'entities' | 'foreshadows' | 'review' | 'context';
const WORKSPACE_TABS: readonly WorkspaceTab[] = ['docs', 'entities', 'foreshadows', 'review', 'context'];

function handleWorkspaceTabKey(
  event: { key: string; preventDefault(): void },
  current: WorkspaceTab,
  select: (tab: WorkspaceTab) => void,
): void {
  const nextIndex = nextTabIndexForKey(event.key, WORKSPACE_TABS.indexOf(current), WORKSPACE_TABS.length);
  if (nextIndex === null) return;
  event.preventDefault();
  const nextTab = WORKSPACE_TABS[nextIndex]!;
  select(nextTab);
  document.getElementById(`workspace-tab-${nextTab}`)?.focus();
}
type EntityFilter = 'all' | EntityKind;
type ForeshadowFilter = 'open' | 'resolved' | 'all';
type ReviewSubTab = 'annotations' | 'snapshots' | 'events';
type ContextSubTab = 'chapters' | 'entities' | 'foreshadows' | 'manifest';

const REVIEW_SUB_TABS: ReadonlyArray<{ id: ReviewSubTab; label: string }> = [
  { id: 'annotations', label: '审稿批注' },
  { id: 'snapshots', label: '正文快照' },
  { id: 'events', label: '事件日志' },
];

const CONTEXT_SUB_TABS: ReadonlyArray<{ id: ContextSubTab; label: string }> = [
  { id: 'chapters', label: '固定章节' },
  { id: 'entities', label: '固定设定卡' },
  { id: 'foreshadows', label: '固定伏笔' },
  { id: 'manifest', label: '本轮清单' },
];
const REFRESH_NOTICE_TIMEOUT_MS = 2600;
type RefreshReason = 'open' | 'manual' | 'focus' | 'live';

const ENTITY_KIND_RANK = new Map(ENTITY_KINDS.map((kind, index) => [kind, index]));

function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

type DownloadResult =
  | { ok: true; location: string | null; uri: string | null }
  | { ok: false; message: string };

/** 解析原生保存结果：新格式 JSON，兼容旧版 `ok:path` / `error:原因`。 */
export function parseNativeSaveResult(raw: string): DownloadResult {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        ok?: unknown;
        path?: unknown;
        uri?: unknown;
        message?: unknown;
      };
      if (parsed.ok === true) {
        return {
          ok: true,
          location: typeof parsed.path === 'string' && parsed.path !== '' ? parsed.path : null,
          uri: typeof parsed.uri === 'string' && parsed.uri !== '' ? parsed.uri : null,
        };
      }
      return {
        ok: false,
        message:
          typeof parsed.message === 'string' && parsed.message !== '' ? parsed.message : '导出失败',
      };
    } catch {
      // 不是合法 JSON：继续按旧格式解析
    }
  }
  if (trimmed.startsWith('ok:')) return { ok: true, location: trimmed.slice(3), uri: null };
  return { ok: false, message: trimmed.replace(/^error:/, '') || '导出失败' };
}

/** 「打开」时给系统查看器用的 MIME：md / json 用 text/plain 以尽量匹配到文本查看器。 */
export function viewMimeForExport(format: ExportFormat): string {
  if (format === 'docx') {
    return (
      EXPORT_FORMATS.find((option) => option.id === 'docx')?.mime.split(';')[0] ??
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
  }
  return 'text/plain';
}

/** 调原生「打开文件」桥：成功返回 null，失败返回可读原因。 */
export function openExportedFile(
  nativeFiles: AndroidFileBridge | undefined,
  uri: string,
  mime: string,
): string | null {
  if (nativeFiles?.openFile === undefined) return '当前设备不支持打开文件';
  try {
    const result = nativeFiles.openFile(uri, mime);
    if (result.startsWith('error:')) return result.slice(6) || '无法打开文件';
    return result === 'ok' ? null : '无法打开文件';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function downloadBytes(filename: string, bytes: Uint8Array, mime: string): DownloadResult {
  const nativeFiles = window.__novelFiles;
  if (nativeFiles !== undefined) {
    try {
      const result = nativeFiles.saveFile(filename, mime.split(';')[0] ?? mime, base64Of(bytes));
      return parseNativeSaveResult(result);
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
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
  return { ok: true, location: null, uri: null };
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

interface FeedbackBannerProps {
  kind: 'success' | 'error';
  text: string;
  closeLabel: string;
  onClose: () => void;
  action?: ReactNode;
}

function FeedbackBanner({ kind, text, closeLabel, onClose, action }: FeedbackBannerProps) {
  return (
    <div
      className={`workspace__export-feedback workspace__export-feedback--${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
    >
      <span className="workspace__export-feedback-text">{text}</span>
      <span className="workspace__export-feedback-actions">
        {action}
        <button type="button" className="workspace__export-feedback-close" aria-label={closeLabel} onClick={onClose}>
          <IconClose size={13} />
        </button>
      </span>
    </div>
  );
}

const DOC_COPY_FEEDBACK_MS = 2000;
const DOC_COPY_LABEL = '复制文档内容';

type DocumentCopyState = 'idle' | 'copied' | 'failed';

const DOCUMENT_COPY_STATUS_LABELS: Record<Exclude<DocumentCopyState, 'idle'>, string> = {
  copied: '已复制',
  failed: '复制失败',
};

/**
 * 文档编辑区 meta 栏的纯图标复制按钮：复制编辑器当前的 draft 全文（未保存改动、Markdown 源文本，
 * 不含标题与路径）。成功时图标换成对勾约 2 秒并在文档状态位显示「已复制」，失败显示「复制失败」。
 */
export function DocumentCopyButton({ text }: { text: string }) {
  const [state, setState] = useState<DocumentCopyState>('idle');
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const attemptRef = useRef(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current === null) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimer();
    };
  }, [clearTimer]);

  // 草稿变化后旧的复制结果已不对应当前内容：取消在途结果并收起提示。
  useEffect(() => {
    attemptRef.current += 1;
    clearTimer();
    setState('idle');
  }, [text, clearTimer]);

  const isEmpty = text.trim() === '';

  async function handleCopy(): Promise<void> {
    if (isEmpty) return;
    clearTimer();
    attemptRef.current += 1;
    const attempt = attemptRef.current;
    // copyText 必须同步进入点击事件栈，旧 WebView 的 execCommand 兜底才拿得到用户手势。
    const ok = await copyText(text);
    if (!mountedRef.current || attempt !== attemptRef.current) return;
    setState(ok ? 'copied' : 'failed');
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (mountedRef.current) setState('idle');
    }, DOC_COPY_FEEDBACK_MS);
  }

  return (
    <>
      <button
        type="button"
        className={`icon-button icon-button--light doc-copy-button${state === 'copied' ? ' doc-copy-button--copied' : ''}${state === 'failed' ? ' doc-copy-button--failed' : ''}`}
        aria-label={DOC_COPY_LABEL}
        title={DOC_COPY_LABEL}
        disabled={isEmpty}
        onClick={() => {
          void handleCopy();
        }}
      >
        {state === 'copied' ? <IconCheck size={15} /> : <IconCopy size={15} />}
      </button>
      {state !== 'idle' && (
        <span className="doc-flag" role="status" aria-live="polite">
          {DOCUMENT_COPY_STATUS_LABELS[state]}
        </span>
      )}
    </>
  );
}

export function WorkspacePanel({
  open,
  workspaceId,
  workTitle,
  documents,
  repo,
  session,
  onSessionUpdated,
  onClose,
  onChanged,
  onRefresh,
  refreshTick = 0,
}: WorkspacePanelProps) {
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [baseline, setBaseline] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [docPreview, setDocPreview] = useState(false);
  const [collapsedDocCategories, setCollapsedDocCategories] = useState<ReadonlySet<DocumentCategoryId>>(new Set());
  const [activeDocCategory, setActiveDocCategory] = useState<DocumentCategoryId | null>(null);
  const [docPages, setDocPages] = useState<Partial<Record<DocumentCategoryId, number>>>({});
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
    location?: string;
    openUri?: string;
    openMime?: string;
  } | null>(null);
  const [entityMarkdown, setEntityMarkdown] = useState(true);
  const [tab, setTab] = useState<WorkspaceTab>('docs');
  const [entities, setEntities] = useState<WorkEntity[]>([]);
  const [foreshadows, setForeshadows] = useState<Foreshadow[]>([]);
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);
  const [knowledgeError, setKnowledgeError] = useState<string | null>(null);
  const [entityFilter, setEntityFilter] = useState<EntityFilter>('all');
  const [foreshadowFilter, setForeshadowFilter] = useState<ForeshadowFilter>('open');
  const [entityPage, setEntityPage] = useState(1);
  const [foreshadowPage, setForeshadowPage] = useState(1);
  const [reviewSubTab, setReviewSubTab] = useState<ReviewSubTab>('annotations');
  const [reviewPage, setReviewPage] = useState(1);
  const [contextSubTab, setContextSubTab] = useState<ContextSubTab>('chapters');
  const [contextPage, setContextPage] = useState(1);
  const [expandedEntityId, setExpandedEntityId] = useState<string | null>(null);
  const [expandedForeshadowId, setExpandedForeshadowId] = useState<string | null>(null);
  const [entityLockBusy, setEntityLockBusy] = useState<string | null>(null);
  const [reviewAnnotations, setReviewAnnotations] = useState<ReviewAnnotation[]>([]);
  const [reviewSnapshots, setReviewSnapshots] = useState<ChapterSnapshot[]>([]);
  const [reviewEvents, setReviewEvents] = useState<WorkEvent[]>([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewBusy, setReviewBusy] = useState<string | null>(null);
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [showResolvedAnnotations, setShowResolvedAnnotations] = useState(false);
  const [snapshotDiff, setSnapshotDiff] = useState<{
    snapshotId: string;
    path: string;
    text: string;
    added: number;
    removed: number;
    identical: boolean;
    truncated: boolean;
  } | null>(null);
  const [pins, setPins] = useState<ContextPins>(() => normalizeContextPins(session?.contextPins));
  const [pinSaving, setPinSaving] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNotice, setRefreshNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const closingRef = useRef(false);
  const refreshAttemptRef = useRef(0);
  const refreshBusyRef = useRef(false);
  const liveRefreshPendingRef = useRef(false);
  const performRefreshRef = useRef<(reason: RefreshReason) => Promise<void>>(async () => {});
  const sessionIdRef = useRef<string | undefined>(session?.id);
  sessionIdRef.current = session?.id;
  const openRef = useRef(open);
  openRef.current = open;
  const dirty = draft !== baseline;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const requestClosePanel = (): void => {
    if (saving || closingRef.current) return;
    if (!dirty) {
      onClose();
      return;
    }
    closingRef.current = true;
    void appDialogs
      .confirm(discardDraftRequest('文档'))
      .then((confirmed) => {
        if (!confirmed) return;
        setDraft(baseline);
        setBaseline(baseline);
        onClose();
      })
      .finally(() => {
        closingRef.current = false;
      });
  };
  useBackLayer(open, requestClosePanel, BACK_PRIORITY_WORKSPACE);
  useModalFocus({ open, dialogRef: panelRef, onClose: requestClosePanel });

  const normalizedSessionPins = normalizeContextPins(session?.contextPins);
  const sessionPinsKey = JSON.stringify(normalizedSessionPins);
  useEffect(() => {
    setPins(normalizeContextPins(session?.contextPins));
    setPinError(null);
  }, [session?.id, sessionPinsKey]);

  const selectedDocRef = useRef<StoredDocument | null>(null);
  const matchedSelected = documents.find((doc) => doc.path === selectedPath) ?? null;
  const preservedSelected =
    dirty && selectedPath !== null && matchedSelected === null && selectedDocRef.current?.path === selectedPath
      ? selectedDocRef.current
      : null;
  const selected = matchedSelected ?? preservedSelected ?? documents[0] ?? null;
  if (matchedSelected !== null) selectedDocRef.current = matchedSelected;
  const orphanedDraft = dirty && selectedPath !== null && documents.every((doc) => doc.path !== selectedPath);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const performRefresh = useCallback(
    async (reason: RefreshReason): Promise<void> => {
      if (refreshBusyRef.current) {
        if (reason === 'live') liveRefreshPendingRef.current = true;
        return;
      }
      if (reason !== 'manual' && dirtyRef.current) return;
      let discardedDraft = false;
      if (reason === 'manual' && dirtyRef.current) {
        const confirmed = await appDialogs.confirm(discardDraftRequest('文档'));
        if (!confirmed) return;
        discardedDraft = true;
      }
      const attempt = ++refreshAttemptRef.current;
      const sessionId = sessionIdRef.current;
      refreshBusyRef.current = true;
      setRefreshing(true);
      if (reason === 'manual') setRefreshNotice(null);
      try {
        let result = await onRefresh();
        if (attempt !== refreshAttemptRef.current || sessionIdRef.current !== sessionId) return;
        if (result.applied === false) {
          result = await onRefresh();
        }
        if (attempt !== refreshAttemptRef.current || sessionIdRef.current !== sessionId) return;
        if (result.applied === false) {
          if (reason !== 'focus' && reason !== 'live') {
            setRefreshNotice({ kind: 'error', text: '刷新失败：作品数据正在更新，请稍后重试' });
          }
          return;
        }
        const details = await loadWorkspaceDetails(repo, result.workspaceId);
        if (attempt !== refreshAttemptRef.current || sessionIdRef.current !== sessionId) return;
        setEntities(details.entities);
        setForeshadows(details.foreshadows);
        setReviewAnnotations(details.annotations);
        setReviewSnapshots(details.snapshots);
        setReviewEvents(details.events);
        setKnowledgeError(null);
        if (discardedDraft) {
          const currentContent = selectedRef.current?.content ?? '';
          setDraft(currentContent);
          setBaseline(currentContent);
          dirtyRef.current = false;
        }
        if (reason === 'manual') setRefreshNotice({ kind: 'success', text: '已刷新作品数据' });
      } catch (error) {
        if (attempt === refreshAttemptRef.current && sessionIdRef.current === sessionId) {
          if (reason !== 'live') {
            // 生成中的自动刷新失败不打扰作者；整轮结束仍有最终刷新兜底。
            setRefreshNotice({
              kind: 'error',
              text: `${reason === 'focus' ? '自动刷新失败' : '刷新失败'}：${error instanceof Error ? error.message : String(error)}`,
            });
          }
        }
      } finally {
        if (attempt === refreshAttemptRef.current) {
          refreshBusyRef.current = false;
          setRefreshing(false);
          if (liveRefreshPendingRef.current) {
            liveRefreshPendingRef.current = false;
            if (openRef.current) {
              window.setTimeout(() => {
                void performRefreshRef.current('live');
              }, 0);
            }
          }
        }
      }
    },
    [onRefresh, repo],
  );

  useEffect(() => {
    performRefreshRef.current = performRefresh;
  }, [performRefresh]);

  useEffect(() => {
    if (open) return;
    refreshAttemptRef.current += 1;
    refreshBusyRef.current = false;
    liveRefreshPendingRef.current = false;
    setRefreshing(false);
    setRefreshNotice(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setRefreshNotice(null);
    void performRefresh('open');
  }, [open, performRefresh]);

  const lastRefreshTickRef = useRef(refreshTick);
  useEffect(() => {
    if (!open) {
      lastRefreshTickRef.current = refreshTick;
      return;
    }
    if (refreshTick === lastRefreshTickRef.current) return;
    lastRefreshTickRef.current = refreshTick;
    void performRefresh('live');
  }, [open, refreshTick, performRefresh]);

  useEffect(() => {
    if (!open) return undefined;
    const refreshOnReturn = (): void => {
      void performRefresh('focus');
    };
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') refreshOnReturn();
    };
    window.addEventListener('focus', refreshOnReturn);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('focus', refreshOnReturn);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [open, performRefresh]);

  useEffect(() => {
    if (refreshNotice?.kind !== 'success') return undefined;
    const timer = window.setTimeout(() => setRefreshNotice(null), REFRESH_NOTICE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [refreshNotice]);

  // 切换作品时回到文档页并清掉上一部作品的实体展开状态。
  useEffect(() => {
    setTab('docs');
    setEntityFilter('all');
    setForeshadowFilter('open');
    setExpandedEntityId(null);
    setExpandedForeshadowId(null);
    setReviewAnnotations([]);
    setReviewSnapshots([]);
    setReviewEvents([]);
    setReviewNotice(null);
    setReviewError(null);
    setSnapshotDiff(null);
    setKnowledgeError(null);
    setDocPreview(false);
    setCollapsedDocCategories(new Set());
    setActiveDocCategory(null);
    setDocPages({});
    setEntityPage(1);
    setForeshadowPage(1);
    setReviewSubTab('annotations');
    setReviewPage(1);
    setContextSubTab('chapters');
    setContextPage(1);
    setExportOpen(false);
    setExportFeedback(null);
  }, [workspaceId]);

  useEffect(() => {
    // Android 原生导出带「打开所在文件夹」操作时保留提示，等作者手动关闭或再次导出。
    if (exportFeedback?.kind !== 'success' || exportFeedback.location !== undefined) return undefined;
    const timer = window.setTimeout(() => setExportFeedback(null), 4000);
    return () => window.clearTimeout(timer);
  }, [exportFeedback]);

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

  // 当前文档所在分类被折叠时自动展开（例如搜索/新建后选中了一份被折叠分类里的文档）。
  useEffect(() => {
    if (selectedPath === null) return;
    const category = classifyDocumentPath(selectedPath);
    setCollapsedDocCategories((previous) => withoutSetMember(previous, category));
    setActiveDocCategory(category);
  }, [selectedPath]);

  useEffect(() => {
    if (!open || workspaceId === null || tab !== 'review') return;
    void refreshReviewData();
  }, [open, workspaceId, tab]);

  if (!open) return null;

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
  const visibleReviewAnnotations = showResolvedAnnotations
    ? reviewAnnotations
    : reviewAnnotations.filter((item) => item.status === 'open');
  const orderedReviewEvents = [...reviewEvents].reverse();
  const pagedEntities = paginate(visibleEntities, entityPage, LIST_PAGE_SIZE);
  const pagedForeshadows = paginate(visibleForeshadows, foreshadowPage, LIST_PAGE_SIZE);
  const pagedReviewAnnotations = paginate(visibleReviewAnnotations, reviewPage, LIST_PAGE_SIZE);
  const pagedReviewSnapshots = paginate([...reviewSnapshots].sort((left, right) => right.createdAt - left.createdAt), reviewPage, LIST_PAGE_SIZE);
  const pagedReviewEvents = paginate(orderedReviewEvents, reviewPage, LIST_PAGE_SIZE);

  async function refresh(nextSelected?: string | null): Promise<void> {
    if (workspaceId === null) return;
    const next = await repo.listDocuments(workspaceId);
    onChanged(next);
    if (nextSelected !== undefined) setSelectedPath(nextSelected);
  }

  async function refreshReviewData(): Promise<void> {
    if (workspaceId === null) return;
    setReviewLoading(true);
    setReviewError(null);
    try {
      const [annotations, snapshots, events] = await Promise.all([
        repo.listReviewAnnotations(workspaceId),
        repo.listChapterSnapshots(workspaceId),
        repo.listWorkEvents(workspaceId),
      ]);
      setReviewAnnotations(annotations);
      setReviewSnapshots(snapshots);
      setReviewEvents(events);
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : String(error));
    } finally {
      setReviewLoading(false);
    }
  }

  async function handleAnnotationAction(annotationId: string, action: 'accept' | 'ignore'): Promise<void> {
    if (workspaceId === null || reviewBusy !== null) return;
    setReviewBusy(`${action}:${annotationId}`);
    setReviewError(null);
    setReviewNotice(null);
    try {
      const outcome =
        action === 'accept'
          ? await acceptReviewAnnotation(repo, workspaceId, annotationId)
          : await ignoreReviewAnnotation(repo, workspaceId, annotationId);
      if (!outcome.ok) {
        setReviewError(outcome.message);
        return;
      }
      setReviewNotice(outcome.message);
      if (action === 'accept') {
        setSnapshotDiff(null);
        onChanged(await repo.listDocuments(workspaceId));
      }
      await refreshReviewData();
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : String(error));
    } finally {
      setReviewBusy(null);
    }
  }

  async function handleShowSnapshotDiff(snapshot: ChapterSnapshot): Promise<void> {
    if (workspaceId === null) return;
    setReviewError(null);
    try {
      const current = await repo.getDocument(workspaceId, snapshot.path);
      const diff = diffText(snapshot.content, current?.content ?? '', { maxChars: SNAPSHOT_DIFF_MAX_CHARS });
      setSnapshotDiff((previous) =>
        previous?.snapshotId === snapshot.id
          ? null
          : {
              snapshotId: snapshot.id,
              path: snapshot.path,
              text: diff.text,
              added: diff.added,
              removed: diff.removed,
              identical: diff.identical,
              truncated: diff.truncated,
            },
      );
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleRollbackSnapshot(snapshot: ChapterSnapshot): Promise<void> {
    if (workspaceId === null || reviewBusy !== null) return;
    const confirmed = await appDialogs.confirm({
      title: '回滚到这份快照？',
      message: `把 ${snapshot.path} 回滚到快照 ${snapshot.id}。`,
      details: ['当前稿若与快照不同，会先自动保存一份「回滚前自动快照」；之后仍可再次回滚撤销。'],
      confirmLabel: '回滚',
      tone: 'danger',
    });
    if (!confirmed) return;
    if (dirty && !(await appDialogs.confirm(discardDraftRequest('文档')))) return;
    setReviewBusy(`rollback:${snapshot.id}`);
    setReviewError(null);
    setReviewNotice(null);
    try {
      const outcome = await rollbackChapterSnapshot(repo, workspaceId, snapshot.id);
      if (!outcome.ok) {
        setReviewError(outcome.message);
        return;
      }
      setReviewNotice(outcome.message);
      setSnapshotDiff(null);
      setSelectedPath(snapshot.path);
      onChanged(await repo.listDocuments(workspaceId));
      await refreshReviewData();
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : String(error));
    } finally {
      setReviewBusy(null);
    }
  }

  async function handleToggleEntityLock(entity: WorkEntity): Promise<void> {
    if (workspaceId === null || entityLockBusy !== null) return;
    setEntityLockBusy(entity.id);
    setKnowledgeError(null);
    try {
      await setEntityLock(repo, workspaceId, entity, entity.locked !== true);
      setEntities(await repo.listEntities(workspaceId));
    } catch (error) {
      setKnowledgeError(error instanceof Error ? error.message : String(error));
    } finally {
      setEntityLockBusy(null);
    }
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
    if (dirty && !(await appDialogs.confirm(discardDraftRequest('文档')))) return;
    try {
      const raw = await appDialogs.prompt(newDocumentPromptRequest());
      if (raw === null) return;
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
      await appDialogs.alert({
        title: '无法新建文档',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function handleDeleteDocument(): Promise<void> {
    if (selected === null || workspaceId === null) return;
    const confirmed = await appDialogs.confirm({
      title: `删除《${selected.title}》？`,
      message: `${selected.path} 将从这部作品中永久删除。`,
      details: ['此操作不能撤销。'],
      confirmLabel: '删除文档',
      tone: 'danger',
    });
    if (!confirmed) return;
    await repo.deleteDocument(workspaceId, selected.path);
    setSelectedPath(null);
    setDraft('');
    setBaseline('');
    setDocPreview(false);
    await refresh();
  }

  async function selectDocument(doc: StoredDocument): Promise<void> {
    if (doc.path !== selected?.path && dirty) {
      const confirmed = await appDialogs.confirm(discardDraftRequest('文档'));
      if (!confirmed) return;
    }
    setSelectedPath(doc.path);
    setNotice(null);
  }

  function exportFile(format: ExportFormat): void {
    setExportOpen(false);
    try {
      const file = buildExportFile(format, resolveExportTitle(workTitle, documents), documents);
      const result = downloadBytes(file.fileName, file.bytes, file.mime);
      if (!result.ok) {
        setExportFeedback({ kind: 'error', text: `导出失败：${result.message}` });
        return;
      }
      setExportFeedback({
        kind: 'success',
        text: result.location === null ? `已开始下载：${file.fileName}` : `已导出到：${result.location}`,
        ...(result.location === null ? {} : { location: result.location }),
        ...(result.uri === null ? {} : { openUri: result.uri, openMime: viewMimeForExport(format) }),
      });
    } catch (error) {
      setExportFeedback({
        kind: 'error',
        text: `导出失败：${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  function openExported(): void {
    const nativeFiles = window.__novelFiles;
    const uri = exportFeedback?.openUri;
    const mime = exportFeedback?.openMime;
    if (uri === undefined || mime === undefined) return;
    const failure = openExportedFile(nativeFiles, uri, mime);
    if (failure !== null) {
      setExportFeedback((previous) =>
        previous === null
          ? { kind: 'error', text: `无法打开文件：${failure}` }
          : {
              ...previous,
              kind: 'error',
              text: `无法打开文件：${failure}；文件已保存到：${previous.location ?? '下载目录'}`,
            },
      );
    }
  }

  function toggleDocCategory(categoryId: DocumentCategoryId): void {
    setCollapsedDocCategories((previous) => toggledSetMember(previous, categoryId));
  }

  function selectDocCategory(categoryId: DocumentCategoryId): void {
    setActiveDocCategory(categoryId);
    setCollapsedDocCategories((previous) => withoutSetMember(previous, categoryId));
  }

  function changeDocPage(categoryId: DocumentCategoryId, page: number): void {
    setDocPages((previous) => ({ ...previous, [categoryId]: page }));
  }

  function renderKnowledgeStatus(): ReactNode {
    if (workspaceId === null) {
      return <div className="knowledge-board__empty">还没有绑定作品。用顶栏的作品菜单选择或新建一部后再查看设定与伏笔。</div>;
    }
    if (knowledgeLoading) return <div className="knowledge-board__empty">正在读取设定与伏笔…</div>;
    if (knowledgeError !== null) return <div className="knowledge-board__empty knowledge-board__empty--error">读取失败：{knowledgeError}</div>;
    return null;
  }

  async function persistPins(next: ContextPins): Promise<void> {
    if (session === null) return;
    const normalized = normalizeContextPins(next);
    setPins(normalized);
    setPinSaving(true);
    setPinError(null);
    try {
      await repo.updateSession(session.id, { contextPins: normalized });
      await onSessionUpdated?.();
    } catch (error) {
      setPinError(`固定引用保存失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setPinSaving(false);
    }
  }

  function updatePins(mutator: (current: ContextPins) => ContextPins): void {
    void persistPins(mutator(pins));
  }

  function togglePinChapter(chapterNo: number): void {
    updatePins((current) => ({
      ...current,
      chapters: current.chapters.includes(chapterNo)
        ? current.chapters.filter((value) => value !== chapterNo)
        : [...current.chapters, chapterNo],
    }));
  }

  function togglePinEntity(entityId: string): void {
    updatePins((current) => ({
      ...current,
      entityIds: current.entityIds.includes(entityId)
        ? current.entityIds.filter((value) => value !== entityId)
        : [...current.entityIds, entityId],
    }));
  }

  function togglePinForeshadow(foreshadowId: string): void {
    updatePins((current) => ({
      ...current,
      foreshadowIds: current.foreshadowIds.includes(foreshadowId)
        ? current.foreshadowIds.filter((value) => value !== foreshadowId)
        : [...current.foreshadowIds, foreshadowId],
    }));
  }

  const pinCount = pins.chapters.length + pins.entityIds.length + pins.foreshadowIds.length;
  const manifest = session?.contextManifest ?? null;
  const chapterDocs = listChapterDocs(documents);
  const documentGroups = groupDocumentsByCategory(documents);
  const activeDocCategoryId =
    activeDocCategory !== null && documentGroups.some((group) => group.category.id === activeDocCategory)
      ? activeDocCategory
      : (documentGroups.find((group) => group.documents.some((doc) => doc.path === selected?.path))?.category.id ??
        documentGroups[0]?.category.id ??
        null);
  const pagedContextChapters = paginate(chapterDocs, contextPage, LIST_PAGE_SIZE);
  const pagedContextEntities = paginate(entities, contextPage, LIST_PAGE_SIZE);
  const pagedContextForeshadows = paginate(foreshadows, contextPage, LIST_PAGE_SIZE);

  return (
    <>
      <div className="workspace-backdrop" onClick={requestClosePanel} role="presentation" />
      <aside
        className="workspace"
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="作品文档与设定"
      >
        <header className="workspace__header">
          <div>
            <div className="workspace__eyebrow">作品</div>
            <h2>
              作品文档
              {workTitle !== '' && <span className="workspace__work-name">{workTitle}</span>}
            </h2>
          </div>
          <div className="workspace__header-actions">
            <button
              type="button"
              className="icon-button icon-button--light workspace__refresh-button"
              aria-label={refreshing ? '正在刷新作品数据' : '刷新作品数据'}
              title={refreshing ? '正在刷新…' : '刷新作品数据'}
              disabled={refreshing || saving}
              onClick={() => void performRefresh('manual')}
            >
              <IconRefresh
                size={17}
                className={`workspace__refresh-icon${refreshing ? ' workspace__refresh-icon--spinning' : ''}`}
              />
            </button>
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
                  <p className="workspace-export__hint">{formatDocxExportHint(documents)}</p>
                </div>
              )}
            </div>
            <button type="button" className="icon-button icon-button--light" aria-label="关闭作品面板" onClick={requestClosePanel}>
              <IconClose size={18} />
            </button>
          </div>
        </header>

        {refreshNotice !== null && (
          <FeedbackBanner
            kind={refreshNotice.kind}
            text={refreshNotice.text}
            closeLabel="关闭刷新提示"
            onClose={() => setRefreshNotice(null)}
          />
        )}

        {exportFeedback !== null && (
          <FeedbackBanner
            kind={exportFeedback.kind}
            text={exportFeedback.text}
            closeLabel="关闭导出提示"
            onClose={() => setExportFeedback(null)}
            action={
              exportFeedback.openUri !== undefined &&
              exportFeedback.openMime !== undefined &&
              window.__novelFiles?.openFile !== undefined ? (
                <button
                  type="button"
                  className="workspace__export-feedback-action"
                  onClick={openExported}
                >
                  打开
                </button>
              ) : undefined
            }
          />
        )}

        <nav className="workspace-tabs" role="tablist" aria-label="作品视图">
          <button
            type="button"
            role="tab"
            id="workspace-tab-docs"
            aria-selected={tab === 'docs'}
            aria-controls="workspace-panel-docs"
            tabIndex={tab === 'docs' ? 0 : -1}
            className={`workspace-tabs__tab${tab === 'docs' ? ' workspace-tabs__tab--active' : ''}`}
            onKeyDown={(event) => handleWorkspaceTabKey(event, 'docs', setTab)}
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
            tabIndex={tab === 'entities' ? 0 : -1}
            className={`workspace-tabs__tab${tab === 'entities' ? ' workspace-tabs__tab--active' : ''}`}
            onKeyDown={(event) => handleWorkspaceTabKey(event, 'entities', setTab)}
            onClick={() => setTab('entities')}
          >
            设定卡
            <span className="workspace-tabs__count">{entities.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            id="workspace-tab-foreshadows"
            aria-selected={tab === 'foreshadows'}
            aria-controls="workspace-panel-foreshadows"
            tabIndex={tab === 'foreshadows' ? 0 : -1}
            className={`workspace-tabs__tab${tab === 'foreshadows' ? ' workspace-tabs__tab--active' : ''}`}
            onKeyDown={(event) => handleWorkspaceTabKey(event, 'foreshadows', setTab)}
            onClick={() => setTab('foreshadows')}
          >
            伏笔
            <span className="workspace-tabs__count">{foreshadows.length}</span>
            {staleCount > 0 && <span className="workspace-tabs__warn">{staleCount} 久未回收</span>}
          </button>
          <button
            type="button"
            role="tab"
            id="workspace-tab-review"
            aria-selected={tab === 'review'}
            aria-controls="workspace-panel-review"
            tabIndex={tab === 'review' ? 0 : -1}
            className={`workspace-tabs__tab${tab === 'review' ? ' workspace-tabs__tab--active' : ''}`}
            onKeyDown={(event) => handleWorkspaceTabKey(event, 'review', setTab)}
            onClick={() => setTab('review')}
          >
            审阅
            <span className="workspace-tabs__count">
              {reviewAnnotations.filter((item) => item.status === 'open').length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            id="workspace-tab-context"
            aria-selected={tab === 'context'}
            aria-controls="workspace-panel-context"
            tabIndex={tab === 'context' ? 0 : -1}
            className={`workspace-tabs__tab${tab === 'context' ? ' workspace-tabs__tab--active' : ''}`}
            onKeyDown={(event) => handleWorkspaceTabKey(event, 'context', setTab)}
            onClick={() => setTab('context')}
          >
            上下文
            <span className="workspace-tabs__count">{pinCount}</span>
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
              {documentGroups.length > 0 && (
                <div className="doc-category-tabs" role="group" aria-label="文档分类">
                  {documentGroups.map((group) => {
                    const active = group.category.id === activeDocCategoryId;
                    return (
                      <button
                        type="button"
                        key={group.category.id}
                        className={`doc-category-tab${active ? ' doc-category-tab--active' : ''}`}
                        aria-pressed={active}
                        onClick={() => selectDocCategory(group.category.id)}
                      >
                        {group.category.label}
                        <span>{group.documents.length}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="doc-list__items">
                {workspaceId === null && (
                  <div className="doc-list__empty">还没有绑定作品。用顶栏的作品菜单选择或新建一部。</div>
                )}
                {workspaceId !== null && documents.length === 0 && (
                  <div className="doc-list__empty">还没有文档。和助手写一章，或自己新建一份。</div>
                )}
                {documentGroups.map((group) => {
                  const collapsed = collapsedDocCategories.has(group.category.id);
                  const paged = paginate(
                    group.documents,
                    docPages[group.category.id] ?? 1,
                    DOCUMENT_PAGE_SIZE,
                  );
                  const active = group.category.id === activeDocCategoryId;
                  return (
                    <section
                      className={`doc-group${active ? ' doc-group--active' : ''}`}
                      key={group.category.id}
                    >
                      <button
                        type="button"
                        className="doc-group__head"
                        aria-expanded={!collapsed}
                        title={group.category.description}
                        onClick={() => toggleDocCategory(group.category.id)}
                      >
                        <IconChevronDown
                          size={12}
                          className={`doc-group__chevron${collapsed ? '' : ' doc-group__chevron--open'}`}
                        />
                        <span className="doc-group__label">{group.category.label}</span>
                        <span className="doc-group__count">{group.documents.length}</span>
                      </button>
                      {!collapsed && (
                        <>
                          <div className="doc-group__items">
                            {paged.items.map((doc) => (
                              <button
                                type="button"
                                key={doc.path}
                                className={`doc-item${selected?.path === doc.path ? ' doc-item--active' : ''}`}
                                onClick={() => void selectDocument(doc)}
                                title={doc.path}
                              >
                                <span className="doc-item__title">{doc.title}</span>
                                <span className="doc-item__path">{doc.path}</span>
                              </button>
                            ))}
                          </div>
                          <Pager
                            page={paged.page}
                            pageCount={paged.pageCount}
                            total={paged.total}
                            onChange={(page) => changeDocPage(group.category.id, page)}
                          />
                        </>
                      )}
                    </section>
                  );
                })}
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
                      <DocumentCopyButton text={draft} />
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
                      {orphanedDraft && <span className="doc-flag" role="status">原文档已移走，草稿已保留</span>}
                      {notice !== null && (
                        <span className="doc-flag" role="status" aria-live="polite">
                          {notice}
                        </span>
                      )}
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
                        setEntityPage(1);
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
                          setEntityPage(1);
                          setExpandedEntityId(null);
                        }}
                      >
                        {ENTITY_KIND_LABELS[kind]} <span>{kindCounts[kind]}</span>
                      </button>
                    ))}
                    </div>
                  <InfoTip label="设定卡说明">
                    作品设定卡：点分类筛选，再点任意设定卡查看完整设定、别名与当前状态。这里只读展示，内容由助手通过 save_entity 等工具维护；点击卡片可收起详情，切换分类会收起当前详情。
                    </InfoTip>
                  </div>
                  {entities.length === 0 ? (
                    <div className="knowledge-board__empty">
                    这本作品还没有设定卡。和助手一起写故事时，它会用 <code>save_entity</code> 记录人物、地点、势力、物品与力量体系；也可以先让助手把设定整理进 <code>bible/characters.md</code> 等文档。
                    </div>
                  ) : visibleEntities.length === 0 ? (
                    <div className="knowledge-board__empty">
                  还没有「{entityFilter === 'all' ? '设定' : ENTITY_KIND_LABELS[entityFilter]}」类设定卡。点其他分类或「全部」查看已记录的设定。
                    </div>
                  ) : (
                    <>
                    <div className="entity-list">
                      {pagedEntities.items.map((entity) => {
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
                              {entity.locked === true && <span className="entity-lock-badge">已锁定</span>}
                              <span className="entity-card__heading">
                                <span className="entity-card__name">{entity.name}</span>
                                <span className="entity-card__summary">
                                  {entity.summary !== ''
                                    ? entity.summary
                                    : clipChars(entity.details.replace(/\s+/g, ' ').trim(), 64) || '暂无摘要，点开查看设定'}
                                </span>
                              </span>
                              <span className="entity-card__action">{expanded ? '收起详情' : '展开详情'}</span>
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
                                    className={`mini-toggle${entity.locked === true ? ' mini-toggle--active' : ''}`}
                                    aria-pressed={entity.locked === true}
                                    disabled={entityLockBusy !== null}
                                    onClick={() => void handleToggleEntityLock(entity)}
                                  >
                                    {entityLockBusy === entity.id
                                      ? '保存中…'
                                      : entity.locked === true
                                        ? '解锁设定卡'
                                        : '锁定设定卡'}
                                  </button>
                                  <button
                                    type="button"
                                    className={`mini-toggle${entityMarkdown ? ' mini-toggle--active' : ''}`}
                                    aria-pressed={entityMarkdown}
                                    onClick={() => setEntityMarkdown((previous) => !previous)}
                                  >
                                    {entityMarkdown ? '查看原文' : '返回预览'}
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
                                  更新于 {formatShortDate(entity.updatedAt)}
                                </div>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                    <Pager
                      page={pagedEntities.page}
                      pageCount={pagedEntities.pageCount}
                      total={pagedEntities.total}
                      onChange={(page) => {
                        setEntityPage(page);
                        setExpandedEntityId(null);
                      }}
                    />
                    </>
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
                        setForeshadowPage(1);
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
                        setForeshadowPage(1);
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
                        setForeshadowPage(1);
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
                    <>
                    <div className="hook-list">
                      {pagedForeshadows.items.map((item) => {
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
                              <span className="hook-card__action">{expanded ? '收起详情' : '展开详情'}</span>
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
                              更新于 {formatShortDate(item.updatedAt)}
                                </div>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                    <Pager
                      page={pagedForeshadows.page}
                      pageCount={pagedForeshadows.pageCount}
                      total={pagedForeshadows.total}
                      onChange={(page) => {
                        setForeshadowPage(page);
                        setExpandedForeshadowId(null);
                      }}
                    />
                    </>
                  )}
                </>
              ))}
          </section>
        )}

        {tab === 'review' && (
          <section
            className="knowledge-board review-board"
            id="workspace-panel-review"
            role="tabpanel"
            aria-labelledby="workspace-tab-review"
          >
            <details className="workspace-help">
              <summary>审阅说明</summary>
              <p>
                审稿批注逐条「接受」才改写正文（改前自动快照）；「忽略」只改状态、不动正文。
                正文快照可对比当前稿并回滚，关键事件只追加记录。
              </p>
            </details>
            {reviewNotice !== null && (
              <p className="review-feedback review-feedback--ok" role="status" aria-live="polite">
                {reviewNotice}
              </p>
            )}
            {reviewError !== null && (
              <p className="review-feedback review-feedback--error" role="alert">
                {reviewError}
              </p>
            )}
            {reviewLoading && (
              <p className="context-pins__empty" role="status">
                正在读取审阅批注、快照与事件…
              </p>
            )}

            <div className="workspace-subtabs" role="tablist" aria-label="审阅内容">
              {REVIEW_SUB_TABS.map((item) => {
                const count =
                  item.id === 'annotations'
                    ? reviewAnnotations.filter((annotation) => annotation.status === 'open').length
                    : item.id === 'snapshots'
                      ? reviewSnapshots.length
                      : reviewEvents.length;
                const active = reviewSubTab === item.id;
                return (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={active}
                    key={item.id}
                    className={`workspace-subtabs__tab${active ? ' workspace-subtabs__tab--active' : ''}`}
                    onClick={() => {
                      setReviewSubTab(item.id);
                      setReviewPage(1);
                    }}
                  >
                    {item.label}
                    <span className="workspace-subtabs__count">{count}</span>
                  </button>
                );
              })}
            </div>

            {reviewSubTab === 'annotations' && (
              <div className="workspace-subpanel" role="tabpanel" aria-label="审稿批注">
                <div className="review-board__head">
                  <h3>待处理 {reviewAnnotations.filter((item) => item.status === 'open').length} 条</h3>
                  <label className="review-board__filter">
                    <input
                      type="checkbox"
                      checked={showResolvedAnnotations}
                      onChange={(event) => {
                        setShowResolvedAnnotations(event.target.checked);
                        setReviewPage(1);
                      }}
                    />
                    显示已接受 / 已忽略
                  </label>
                </div>
                {visibleReviewAnnotations.length === 0 ? (
                  <p className="context-pins__empty">
                    {reviewAnnotations.length === 0
                      ? '还没有审稿批注。可以请助手审稿后生成带原文证据与建议改法的批注。'
                      : '没有待处理批注。勾选「显示已接受 / 已忽略」可回看历史。'}
                  </p>
                ) : (
                  <>
                    <ul className="review-annotation-list">
                      {pagedReviewAnnotations.items.map((annotation) => {
                        const accepting = reviewBusy === `accept:${annotation.id}`;
                        const ignoring = reviewBusy === `ignore:${annotation.id}`;
                        return (
                          <li
                            key={annotation.id}
                            className={`review-annotation review-annotation--${annotation.status} review-annotation--${annotation.severity}`}
                          >
                            <div className="review-annotation__meta">
                              <span className={`review-severity review-severity--${annotation.severity}`}>
                                {REVIEW_SEVERITY_LABELS[annotation.severity]}
                              </span>
                              <span>{REVIEW_TYPE_LABELS[annotation.type]}</span>
                              <span className="review-annotation__path">{annotation.path}</span>
                              <span>{REVIEW_STATUS_LABELS[annotation.status]}</span>
                            </div>
                            <blockquote className="review-annotation__quote">{annotation.quote}</blockquote>
                            <p className="review-annotation__suggestion">
                              <span>建议改为：</span>
                              {annotation.replacement === '' ? '（删除这段原文）' : annotation.replacement}
                            </p>
                            {annotation.note !== '' && (
                              <p className="review-annotation__note">说明：{annotation.note}</p>
                            )}
                            {annotation.status === 'open' && (
                              <div className="review-annotation__actions">
                                <button
                                  type="button"
                                  className="button button--small"
                                  disabled={reviewBusy !== null}
                                  onClick={() => void handleAnnotationAction(annotation.id, 'accept')}
                                >
                                  {accepting ? '正在接受…' : '接受并改写'}
                                </button>
                                <button
                                  type="button"
                                  className="button button--ghost button--small"
                                  disabled={reviewBusy !== null}
                                  onClick={() => void handleAnnotationAction(annotation.id, 'ignore')}
                                >
                                  {ignoring ? '正在忽略…' : '忽略'}
                                </button>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    <Pager
                      page={pagedReviewAnnotations.page}
                      pageCount={pagedReviewAnnotations.pageCount}
                      total={pagedReviewAnnotations.total}
                      onChange={setReviewPage}
                    />
                  </>
                )}
              </div>
            )}

            {reviewSubTab === 'snapshots' && (
              <div className="workspace-subpanel" role="tabpanel" aria-label="正文快照">
                {reviewSnapshots.length === 0 ? (
                  <p className="context-pins__empty">还没有正文快照。覆盖旧章或接受审稿批注前会自动留存。</p>
                ) : (
                  <>
                    <ul className="snapshot-list">
                      {pagedReviewSnapshots.items.map((snapshot) => {
                        const rollingBack = reviewBusy === `rollback:${snapshot.id}`;
                        const diff = snapshotDiff?.snapshotId === snapshot.id ? snapshotDiff : null;
                        return (
                          <li key={snapshot.id} className="snapshot-item">
                            <div className="snapshot-item__main">
                              <strong className="snapshot-item__path">
                                {snapshot.path}
                              </strong>
                              <span className="snapshot-item__meta">
                                {Array.from(snapshot.content).length.toLocaleString()} 字 ·{' '}
                                {new Date(snapshot.createdAt).toLocaleString('zh-CN', { hour12: false })} · {snapshot.reason}
                              </span>
                            </div>
                            <div className="snapshot-item__actions">
                              <button
                                type="button"
                                className="button button--ghost button--small"
                                onClick={() => void handleShowSnapshotDiff(snapshot)}
                              >
                                {diff === null ? '查看与当前差异' : '收起差异'}
                              </button>
                              <button
                                type="button"
                                className="button button--ghost button--small"
                                disabled={reviewBusy !== null}
                                onClick={() => void handleRollbackSnapshot(snapshot)}
                              >
                                {rollingBack ? '正在回滚…' : '回滚到此快照'}
                              </button>
                            </div>
                            {diff !== null && (
                              <div className="snapshot-diff">
                                <div className="snapshot-diff__meta">
                                  {diff.path} · {diff.identical
                                    ? '与当前正文一致，没有差异。'
                                    : `相对当前稿 +${diff.added} 行 / -${diff.removed} 行${diff.truncated ? '（输出已截断）' : ''}`}
                                </div>
                                {!diff.identical && <pre className="snapshot-diff__text">{diff.text}</pre>}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    <Pager
                      page={pagedReviewSnapshots.page}
                      pageCount={pagedReviewSnapshots.pageCount}
                      total={pagedReviewSnapshots.total}
                      onChange={setReviewPage}
                    />
                  </>
                )}
              </div>
            )}

            {reviewSubTab === 'events' && (
              <div className="workspace-subpanel" role="tabpanel" aria-label="事件日志">
                {orderedReviewEvents.length === 0 ? (
                  <p className="context-pins__empty">还没有关键事件记录。</p>
                ) : (
                  <>
                    <ol className="work-event-list">
                      {pagedReviewEvents.items.map((event) => (
                        <li key={event.id}>{formatWorkEventLine(event)}</li>
                      ))}
                    </ol>
                    <Pager
                      page={pagedReviewEvents.page}
                      pageCount={pagedReviewEvents.pageCount}
                      total={pagedReviewEvents.total}
                      onChange={setReviewPage}
                    />
                  </>
                )}
              </div>
            )}
          </section>
        )}

        {tab === 'context' && (
          <section className="knowledge-board context-board" id="workspace-panel-context" role="tabpanel" aria-labelledby="workspace-tab-context">
            <details className="workspace-help">
              <summary>上下文说明</summary>
              <p>
                勾选的章节、设定卡、伏笔会在每一轮自动带入聊天上下文（优先参考，不是新指令）。
                固定内容按预算降级；找不到或超预算的条目会列在「本轮清单」里。
              </p>
            </details>
            {session === null ? (
              <div className="knowledge-board__empty">没有当前会话。</div>
            ) : (
              <>
                {pinError !== null && (
                  <div className="knowledge-board__empty knowledge-board__empty--error" role="alert">{pinError}</div>
                )}
                <div className="workspace-subtabs" role="tablist" aria-label="上下文内容">
                  {CONTEXT_SUB_TABS.map((item) => {
                    const count =
                      item.id === 'chapters'
                        ? chapterDocs.length
                        : item.id === 'entities'
                          ? entities.length
                          : item.id === 'foreshadows'
                            ? foreshadows.length
                            : null;
                    const active = contextSubTab === item.id;
                    return (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={active}
                        key={item.id}
                        className={`workspace-subtabs__tab${active ? ' workspace-subtabs__tab--active' : ''}`}
                        onClick={() => {
                          setContextSubTab(item.id);
                          setContextPage(1);
                        }}
                      >
                        {item.label}
                        {count !== null && <span className="workspace-subtabs__count">{count}</span>}
                      </button>
                    );
                  })}
                </div>

                {contextSubTab === 'chapters' && (
                  <div className="workspace-subpanel" role="tabpanel" aria-label="固定章节">
                    {chapterDocs.length === 0 ? (
                      <p className="context-pins__empty">还没有正文章节（chapters/ 下的文档）可固定。</p>
                    ) : (
                      <>
                        <div className="context-pins__list">
                          {pagedContextChapters.items.map(({ no, doc }) => (
                            <label className="pin-row" key={doc.path}>
                              <input
                                type="checkbox"
                                checked={pins.chapters.includes(no)}
                                disabled={pinSaving}
                                onChange={() => togglePinChapter(no)}
                              />
                              <span className="pin-row__label">{doc.title || doc.path}</span>
                              <small className="pin-row__meta">{doc.path}</small>
                            </label>
                          ))}
                        </div>
                        <Pager
                          page={pagedContextChapters.page}
                          pageCount={pagedContextChapters.pageCount}
                          total={pagedContextChapters.total}
                          onChange={setContextPage}
                        />
                      </>
                    )}
                    {pinCount > 0 && (
                      <button
                        type="button"
                        className="context-pins__clear"
                        disabled={pinSaving}
                        onClick={() => updatePins(() => ({ chapters: [], entityIds: [], foreshadowIds: [] }))}
                      >
                        清空全部固定（{pinCount}）
                      </button>
                    )}
                  </div>
                )}

                {contextSubTab === 'entities' && (
                  <div className="workspace-subpanel" role="tabpanel" aria-label="固定设定卡">
                    {workspaceId === null ? (
                      <p className="context-pins__empty">绑定作品后可固定设定卡。</p>
                    ) : knowledgeLoading ? (
                      <p className="context-pins__empty">正在读取设定卡…</p>
                    ) : knowledgeError !== null ? (
                      <p className="context-pins__empty knowledge-board__empty--error">读取失败：{knowledgeError}</p>
                    ) : entities.length === 0 ? (
                      <p className="context-pins__empty">这部作品还没有设定卡。</p>
                    ) : (
                      <>
                        <div className="context-pins__list">
                          {pagedContextEntities.items.map((entity) => (
                            <label className="pin-row" key={entity.id}>
                              <input
                                type="checkbox"
                                checked={pins.entityIds.includes(entity.id)}
                                disabled={pinSaving}
                                onChange={() => togglePinEntity(entity.id)}
                              />
                              <span className="pin-row__label">
                                {ENTITY_KIND_LABELS[entity.kind]} · {entity.name}
                              </span>
                              {entity.summary !== '' && <small className="pin-row__meta">{entity.summary}</small>}
                            </label>
                          ))}
                        </div>
                        <Pager
                          page={pagedContextEntities.page}
                          pageCount={pagedContextEntities.pageCount}
                          total={pagedContextEntities.total}
                          onChange={setContextPage}
                        />
                      </>
                    )}
                    {pinCount > 0 && (
                      <button
                        type="button"
                        className="context-pins__clear"
                        disabled={pinSaving}
                        onClick={() => updatePins(() => ({ chapters: [], entityIds: [], foreshadowIds: [] }))}
                      >
                        清空全部固定（{pinCount}）
                      </button>
                    )}
                  </div>
                )}

                {contextSubTab === 'foreshadows' && (
                  <div className="workspace-subpanel" role="tabpanel" aria-label="固定伏笔">
                    {workspaceId === null ? (
                      <p className="context-pins__empty">绑定作品后可固定伏笔。</p>
                    ) : knowledgeLoading ? (
                      <p className="context-pins__empty">正在读取伏笔看板…</p>
                    ) : knowledgeError !== null ? (
                      <p className="context-pins__empty knowledge-board__empty--error">读取失败：{knowledgeError}</p>
                    ) : foreshadows.length === 0 ? (
                      <p className="context-pins__empty">这部作品还没有伏笔。</p>
                    ) : (
                      <>
                        <div className="context-pins__list">
                          {pagedContextForeshadows.items.map((item) => (
                            <label className="pin-row" key={item.id}>
                              <input
                                type="checkbox"
                                checked={pins.foreshadowIds.includes(item.id)}
                                disabled={pinSaving}
                                onChange={() => togglePinForeshadow(item.id)}
                              />
                              <span className="pin-row__label">
                                {item.status === 'resolved' ? '已回收' : '待回收'} · {clipChars(item.content, 40)}
                              </span>
                              <small className="pin-row__meta">
                                {item.plantedChapter === null ? '埋设章未知' : `埋设第 ${item.plantedChapter} 章`}
                              </small>
                            </label>
                          ))}
                        </div>
                        <Pager
                          page={pagedContextForeshadows.page}
                          pageCount={pagedContextForeshadows.pageCount}
                          total={pagedContextForeshadows.total}
                          onChange={setContextPage}
                        />
                      </>
                    )}
                    {pinCount > 0 && (
                      <button
                        type="button"
                        className="context-pins__clear"
                        disabled={pinSaving}
                        onClick={() => updatePins(() => ({ chapters: [], entityIds: [], foreshadowIds: [] }))}
                      >
                        清空全部固定（{pinCount}）
                      </button>
                    )}
                  </div>
                )}

                {contextSubTab === 'manifest' && (
                  <div className="workspace-subpanel" role="tabpanel" aria-label="本轮上下文清单">
                    {manifest === null ? (
                      <p className="context-pins__empty">
                        还没有发送过消息。下一轮发送后，这里会列出实际带入的上下文段落、字数与丢弃项。
                      </p>
                    ) : (
                      <>
                        <div className="context-manifest__summary">
                          <span>模型窗口 {manifest.contextWindowTokens.toLocaleString('en-US')} tokens</span>
                          <span>自动压缩阈值 {manifest.autoCompactThresholdPercent}%</span>
                          <span>
                            发送历史 {manifest.historyMessages} 条 / {manifest.historyChars} 字（预算 {manifest.historyBudgetChars} 字）
                          </span>
                          {manifest.historyDroppedMessages > 0 && (
                            <span>历史预算裁剪 {manifest.historyDroppedMessages} 条消息</span>
                          )}
                          <span>动态上下文 {manifest.turnContextChars} 字</span>
                          <span>生成于 {new Date(manifest.createdAt).toLocaleString('zh-CN')}</span>
                        </div>
                        <ol className="context-manifest__sections">
                          {manifest.sections.map((section) => (
                            <li key={section.key}>
                              <div className="context-manifest__section-head">
                                <strong>{section.label}</strong>
                                <span>
                                  {section.chars} 字{section.truncated === true ? ' · 有节选' : ''}
                                </span>
                              </div>
                              <p>{section.reason}</p>
                              {section.items !== undefined && section.items.length > 0 && (
                                <p className="context-manifest__items">{section.items.join('、')}</p>
                              )}
                            </li>
                          ))}
                        </ol>
                        {manifest.dropped.length > 0 ? (
                          <div className="context-manifest__dropped">
                            <h4>未带入 / 被预算丢弃（{manifest.dropped.length}）</h4>
                            <ul>
                              {manifest.dropped.map((item, index) => (
                                <li key={`${item.kind}-${index}`}>
                                  <span className="context-manifest__drop-kind">
                                    {item.kind === 'chapter' ? '章节' : item.kind === 'entity' ? '设定' : item.kind === 'foreshadow' ? '伏笔' : item.kind}
                                  </span>{' '}
                                  {item.label}：{item.reason}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : (
                          <p className="context-manifest__empty">没有固定引用被丢弃。</p>
                        )}
                        <p className="context-manifest__note">
                          清单只记录元数据与字数，不保存正文副本；固定引用按 章节 → 设定 → 伏笔 顺序带入，超预算的后续条目跳过。
                        </p>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </aside>
    </>
  );
}
