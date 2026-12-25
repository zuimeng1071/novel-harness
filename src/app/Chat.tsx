import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type TouchEvent,
  type WheelEvent,
} from 'react';
import type { ChatMessage, GoalState, PlanReview, SessionMode, Skill, TodoItem } from '../core/types.js';
import type { HarnessRepository } from '../core/repository.js';
import type { SessionUsageSummary } from '../core/usage.js';
import { filterSlashItems, type SlashItem } from '../core/slash-commands.js';
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_FILES,
  validateAttachmentInput,
  type AttachmentInput,
} from '../core/attachments.js';
import { MessageView } from './MessageView.js';
import { UsageBar } from './UsageBar.js';
import { TaskStatusBar, type GoalAction } from './TaskStatusBar.js';
import { PlanReviewPanel } from './PlanReviewPanel.js';
import { CHAT_LOAD_OLDER_TOP_PX, resolveScrollFollow } from './chat-scroll.js';
import { browserDraftStorage, loadSessionDraft, saveSessionDraft, type SessionDraft } from './draft-storage.js';
import { isCompactTouchComposer, shouldSubmitOnEnter } from './composer-keys.js';
import { authorFriendlyError, isUnboundWorkError } from './message-errors.js';
import { createComposerSubmitter, type ComposerSubmitter } from './composer-submission.js';
import {
  IconAlert,
  IconArrowUp,
  IconBook,
  IconClose,
  IconFileText,
  IconList,
  IconPaperclip,
  IconPlug,
  IconRefresh,
  IconStop,
} from './icons.js';

interface ChatProps {
  sessionId?: string;
  messages: ChatMessage[];
  liveMessage: ChatMessage | null;
  running: boolean;
  error: string | null;
  onSend: (
    text: string,
    attachments?: readonly AttachmentInput[],
    onAccepted?: () => void,
  ) => Promise<boolean>;
  onStop: () => void;
  interrupted?: boolean;
  onContinue?: () => void;
  focusSignal: number;
  emptyContent?: ReactNode;
  runStatus?: string | null;
  onOpenWorkspace?: () => void;
  canRetry?: boolean;
  onRetry?: () => void;
  usageSummary?: SessionUsageSummary | null;
  needsModelConfig?: boolean;
  onOpenSettings?: () => void;
  goal?: GoalState | null;
  goalArmed?: boolean;
  planMode?: boolean;
  planReview?: PlanReview | null;
  todos?: readonly TodoItem[];
  onGoalAction?: (action: GoalAction) => void;
  onExitPlan?: () => void;
  onApprovePlan?: () => Promise<boolean>;
  repo?: HarnessRepository | null;
  mode?: SessionMode | null;
  hasOlderMessages?: boolean;
  loadingOlder?: boolean;
  olderLoadError?: string | null;
  onLoadOlder?: () => Promise<void>;
}

const COMPOSER_PLACEHOLDER = '/调用指令或直接对话';
const LIVE_PLACEHOLDER: ChatMessage = {
  id: 'live-assistant',
  role: 'assistant',
  parts: [],
};

export function Chat({
  sessionId = '',
  messages,
  liveMessage,
  running,
  error,
  onSend,
  onStop,
  interrupted = false,
  onContinue,
  focusSignal,
  emptyContent,
  runStatus = null,
  onOpenWorkspace,
  canRetry = false,
  onRetry,
  usageSummary = null,
  needsModelConfig = false,
  onOpenSettings,
  goal = null,
  goalArmed = false,
  planMode = false,
  planReview = null,
  todos = [],
  onGoalAction,
  onExitPlan,
  onApprovePlan,
  repo = null,
  mode = null,
  hasOlderMessages = false,
  loadingOlder = false,
  olderLoadError = null,
  onLoadOlder,
}: ChatProps) {
  const initialDraftRef = useRef<SessionDraft | null>(null);
  if (initialDraftRef.current === null) {
    initialDraftRef.current = loadSessionDraft(browserDraftStorage(), sessionId);
  }
  const [draft, setDraft] = useState(initialDraftRef.current.draft);
  const [pending, setPending] = useState<AttachmentInput[]>(initialDraftRef.current.pending);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const mountedRef = useRef(true);
  const submitterRef = useRef<ComposerSubmitter | null>(null);
  if (submitterRef.current === null) {
    submitterRef.current = createComposerSubmitter({
      isCurrent: () => mountedRef.current,
      onSendingChange: setSending,
      onAccepted: () => {
        setDraft('');
        setPending([]);
        setAttachError(null);
        setSlashDismissedFor(null);
        setSlashIndex(0);
        requestAnimationFrame(resizeTextarea);
      },
      onError: setAttachError,
    });
  }
  const [touchComposerLayout, setTouchComposerLayout] = useState(() => {
    if (typeof window === 'undefined') return false;
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    return isCompactTouchComposer(window.innerWidth, coarse);
  });
  const [dismissedPlanAt, setDismissedPlanAt] = useState<number | null>(null);
  const [slashSkills, setSlashSkills] = useState<Skill[]>([]);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissedFor, setSlashDismissedFor] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const followingRef = useRef(true);
  const lastTopRef = useRef(0);
  const programmaticTopRef = useRef<number | null>(null);
  const userUpIntentRef = useRef(false);
  const touchYRef = useRef<number | null>(null);
  const prependAnchorRef = useRef<{ height: number; top: number } | null>(null);
  const olderRequestRef = useRef(false);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [hasNewWhileAway, setHasNewWhileAway] = useState(false);
  const [localOlderError, setLocalOlderError] = useState<string | null>(null);
  const olderError = olderLoadError ?? localOlderError;

  const scrollToBottom = useCallback((): void => {
    const element = scrollRef.current;
    if (element === null) return;
    element.scrollTop = element.scrollHeight;
    programmaticTopRef.current = element.scrollTop;
  }, []);

  const resumeFollowing = useCallback(
    (scroll = false): void => {
      followingRef.current = true;
      userUpIntentRef.current = false;
      setAwayFromBottom(false);
      setHasNewWhileAway(false);
      if (scroll) scrollToBottom();
    },
    [scrollToBottom],
  );

  const pauseFollowing = useCallback((): void => {
    if (!followingRef.current) return;
    followingRef.current = false;
    setAwayFromBottom(true);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const restored = loadSessionDraft(browserDraftStorage(), sessionId);
    setDraft(restored.draft);
    setPending(restored.pending);
    setAttachError(null);
    setDismissedPlanAt(null);
    setSlashDismissedFor(null);
    setSlashIndex(0);
    followingRef.current = true;
    lastTopRef.current = 0;
    programmaticTopRef.current = null;
    userUpIntentRef.current = false;
    touchYRef.current = null;
    setAwayFromBottom(false);
    setHasNewWhileAway(false);
    setLocalOlderError(null);
    scrollToBottom();
    requestAnimationFrame(resizeTextarea);
  }, [sessionId, scrollToBottom]);

  useEffect(() => {
    saveSessionDraft(browserDraftStorage(), sessionId, draft, pending);
  }, [sessionId, draft, pending]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const media = typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    const update = (): void => {
      setTouchComposerLayout(isCompactTouchComposer(window.innerWidth, media?.matches === true));
    };
    update();
    window.addEventListener('resize', update);
    media?.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('resize', update);
      media?.removeEventListener?.('change', update);
    };
  }, []);

  const slashActive = !running && !sending && draft.startsWith('/') && !/\s/.test(draft) && draft !== slashDismissedFor;

  useEffect(() => {
    if (!slashActive || repo === null) return undefined;
    let cancelled = false;
    repo
      .listSkills()
      .then((skills) => {
        if (!cancelled) setSlashSkills(skills.filter((skill) => skill.enabled));
      })
      .catch(() => {
        if (!cancelled) setSlashSkills([]);
      });
    return () => {
      cancelled = true;
    };
  }, [slashActive, repo]);

  useEffect(() => {
    setSlashIndex(0);
  }, [draft, slashActive]);

  useEffect(() => {
    if (focusSignal > 0) {
      textareaRef.current?.focus();
    }
  }, [focusSignal]);

  useLayoutEffect(() => {
    if (followingRef.current) scrollToBottom();
  }, [messages, liveMessage, running, error, scrollToBottom]);

  useEffect(() => {
    const element = scrollRef.current;
    const thread = threadRef.current;
    if (element === null || thread === null || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      if (followingRef.current) scrollToBottom();
    });
    observer.observe(thread);
    observer.observe(element);
    return () => observer.disconnect();
  }, [scrollToBottom]);

  useEffect(() => {
    if (followingRef.current || (!running && liveMessage === null)) return;
    setHasNewWhileAway(true);
  }, [messages, liveMessage, running]);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    const anchor = prependAnchorRef.current;
    if (element === null || anchor === null) return;
    const delta = element.scrollHeight - anchor.height;
    if (delta === 0) return;
    prependAnchorRef.current = null;
    element.scrollTop = anchor.top + delta;
    lastTopRef.current = element.scrollTop;
  }, [messages]);

  async function requestOlderMessages(force = false): Promise<void> {
    if (onLoadOlder === undefined || !hasOlderMessages || loadingOlder || olderRequestRef.current) return;
    if (!force && olderError !== null) return;
    setLocalOlderError(null);
    const element = scrollRef.current;
    const anchor = element === null ? null : { height: element.scrollHeight, top: element.scrollTop };
    prependAnchorRef.current = anchor;
    olderRequestRef.current = true;
    try {
      await onLoadOlder();
    } catch (caught) {
      setLocalOlderError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      olderRequestRef.current = false;
      requestAnimationFrame(() => {
        if (prependAnchorRef.current === anchor) prependAnchorRef.current = null;
      });
    }
  }

  function handleScroll(): void {
    const element = scrollRef.current;
    if (element === null) return;
    const top = element.scrollTop;
    const programmatic = programmaticTopRef.current !== null && Math.abs(top - programmaticTopRef.current) <= 1;
    const decision = resolveScrollFollow({
      metrics: {
        scrollHeight: element.scrollHeight,
        scrollTop: top,
        clientHeight: element.clientHeight,
      },
      previousTop: lastTopRef.current,
      programmatic,
      following: followingRef.current,
      userUpIntent: userUpIntentRef.current,
    });
    lastTopRef.current = top;
    if (programmatic) programmaticTopRef.current = null;
    userUpIntentRef.current = false;
    followingRef.current = decision.following;
    setAwayFromBottom(decision.away);
    if (decision.following) setHasNewWhileAway(false);
    if (top <= CHAT_LOAD_OLDER_TOP_PX && hasOlderMessages && !loadingOlder && olderError === null) {
      void requestOlderMessages();
    }
  }

  function handleWheel(event: WheelEvent<HTMLDivElement>): void {
    if (event.deltaY < 0) {
      userUpIntentRef.current = true;
      pauseFollowing();
    }
  }

  function handleTouchStart(event: TouchEvent<HTMLDivElement>): void {
    touchYRef.current = event.touches[0]?.clientY ?? null;
  }

  function handleTouchMove(event: TouchEvent<HTMLDivElement>): void {
    const currentY = event.touches[0]?.clientY ?? null;
    const previousY = touchYRef.current;
    touchYRef.current = currentY;
    if (currentY === null || previousY === null) return;
    // 手指向下滑 = 内容向上看，立即释放自动跟随。
    if (currentY > previousY + 1) {
      userUpIntentRef.current = true;
      pauseFollowing();
    }
  }

  function resizeTextarea(): void {
    const element = textareaRef.current;
    if (element === null) return;
    element.style.height = 'auto';
    if (element.value.trim() === '') {
      element.style.height = '';
      return;
    }
    element.style.height = `${Math.min(element.scrollHeight, 220)}px`;
  }

  function submit(): void {
    if (running || sending) return;
    const text = draft.trim();
    if (text === '' && pending.length === 0) return;
    resumeFollowing(true);
    void submitterRef.current?.submit(
      { text, attachments: [...pending] },
      (submission, onAccepted) => onSend(submission.text, submission.attachments, onAccepted),
    );
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.nativeEvent.isComposing) return;
    if (slashActive && slashItems.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSlashIndex((activeSlashIndex + 1) % slashItems.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSlashIndex((activeSlashIndex - 1 + slashItems.length) % slashItems.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        applySlash(slashItems[activeSlashIndex]!);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setSlashDismissedFor(draft);
        return;
      }
    }
    if (
      shouldSubmitOnEnter(
        {
          key: event.key,
          shiftKey: event.shiftKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          altKey: event.altKey,
          isComposing: event.nativeEvent.isComposing,
        },
        { isTouchLayout: touchComposerLayout },
      )
    ) {
      event.preventDefault();
      submit();
    }
  }

  function applySlash(item: SlashItem): void {
    setDraft(item.insertText);
    setSlashDismissedFor(null);
    setSlashIndex(0);
    setAttachError(null);
    requestAnimationFrame(() => {
      const element = textareaRef.current;
      if (element === null) return;
      element.focus();
      const end = item.insertText.length;
      element.setSelectionRange(end, end);
      resizeTextarea();
    });
  }

  async function handleFiles(fileList: FileList | null): Promise<void> {
    if (fileList === null || fileList.length === 0) return;
    const files = Array.from(fileList);
    if (fileInputRef.current !== null) fileInputRef.current.value = '';
    const next = [...pending];
    let errorMessage: string | null = null;
    for (const file of files) {
      if (next.length >= MAX_ATTACHMENT_FILES) {
        errorMessage = `每条消息最多附带 ${MAX_ATTACHMENT_FILES} 个文件`;
        break;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        errorMessage = `文件「${file.name}」超过 ${Math.round(MAX_ATTACHMENT_BYTES / 1_000_000)} MB 上限`;
        continue;
      }
      let text: string;
      try {
        text = await file.text();
      } catch {
        errorMessage = `无法读取文件「${file.name}」`;
        continue;
      }
      const checked = validateAttachmentInput({ name: file.name, mime: file.type, bytes: file.size, text });
      if (!checked.ok) {
        errorMessage = checked.message;
        continue;
      }
      if (next.some((item) => item.name === checked.value.name && item.bytes === checked.value.bytes && item.text === checked.value.text)) {
        continue;
      }
      next.push(checked.value);
    }
    setPending(next);
    setAttachError(errorMessage);
  }

  const pendingPlanReview = planMode && planReview !== null && planReview.submittedAt !== dismissedPlanAt;
  const canSend = (draft.trim() !== '' || pending.length > 0) && !sending;
  const slashItems = slashActive ? filterSlashItems(draft, slashSkills, mode) : [];
  const activeSlashIndex = slashItems.length === 0 ? 0 : Math.min(slashIndex, slashItems.length - 1);
  const friendlyError = error === null ? null : authorFriendlyError(error);
  const showBindingCta = isUnboundWorkError(error);

  return (
    <div className="chat">
      <div
        className="chat__scroll"
        ref={scrollRef}
        onScroll={handleScroll}
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={() => {
          touchYRef.current = null;
        }}
        onTouchCancel={() => {
          touchYRef.current = null;
        }}
      >
        <div className="chat__thread" ref={threadRef}>
          {(hasOlderMessages || loadingOlder || olderError !== null) && (
            <div className="chat__older" role="status">
              {loadingOlder ? (
                <>
                  <span className="spinner spinner--small" aria-hidden="true" />
                  <span>正在加载更早消息…</span>
                </>
              ) : olderError !== null ? (
                <button
                  type="button"
                  className="chat__older-button chat__older-button--error"
                  onClick={() => void requestOlderMessages(true)}
                >
                  加载更早消息失败：{olderError} · 点击重试
                </button>
              ) : (
                <button
                  type="button"
                  className="chat__older-button"
                  onClick={() => void requestOlderMessages(true)}
                >
                  加载更早的消息
                </button>
              )}
            </div>
          )}
          {interrupted && !running && (
            <div className="chat__interrupted" role="status">
              <IconAlert size={16} />
              <span>上次运行中断</span>
              {onContinue !== undefined && (
                <button type="button" className="chat__retry" onClick={onContinue} disabled={sending}>
                  <IconRefresh size={14} />
                  继续
                </button>
              )}
            </div>
          )}
          {messages.length === 0 && !running && liveMessage === null && emptyContent}
          {messages.map((message) => (
            <MessageView
              message={message}
              key={message.id}
              onOpenWorkspace={onOpenWorkspace}
            />
          ))}
          {running && (
            <MessageView
              message={liveMessage ?? LIVE_PLACEHOLDER}
              streaming
              runStatus={runStatus}
              onOpenWorkspace={onOpenWorkspace}
            />
          )}
          {friendlyError !== null && (
            <div className="chat__error" role="alert">
              <div className="chat__error-main">
                <IconAlert size={17} />
                <div className="chat__error-copy">
                  <strong>这次没有写成</strong>
                  <span>{friendlyError}</span>
                </div>
              </div>
              {showBindingCta && onOpenWorkspace !== undefined && (
                <button type="button" className="chat__retry chat__bind-cta" onClick={onOpenWorkspace}>
                  <IconBook size={14} />
                  去绑定作品
                </button>
              )}
              {canRetry && onRetry !== undefined && (
                <button type="button" className="chat__retry" onClick={onRetry} disabled={running}>
                  <IconRefresh size={14} />
                  重试这一步
                </button>
              )}
            </div>
          )}
        </div>
        {awayFromBottom && (
          <div className="chat__jump">
            <button
              type="button"
              className="chat__jump-button"
              onClick={() => resumeFollowing(true)}
            >
              {running || hasNewWhileAway ? '有新输出 · 回到底部' : '回到底部'}
            </button>
          </div>
        )}
      </div>

      <div className="composer-wrap">
        {pendingPlanReview && planReview !== null && (
          <PlanReviewPanel
            review={planReview}
            running={running || sending}
            onApprove={onApprovePlan ?? (async () => false)}
            onFeedback={(text) => onSend(text)}
            onDismiss={() => setDismissedPlanAt(planReview.submittedAt)}
          />
        )}
        {planReview !== null && !pendingPlanReview && (
          <button
            type="button"
            className="plan-review-reopen"
            onClick={() => setDismissedPlanAt(null)}
          >
            <IconList size={14} />
            待审阅计划 · 重新打开
          </button>
        )}
        <TaskStatusBar
          goal={goal}
          goalArmed={goalArmed}
          planMode={planMode}
          planReviewPending={planReview !== null}
          todos={todos}
          running={running || sending}
          onGoalAction={(action) => onGoalAction?.(action)}
          onExitPlan={() => onExitPlan?.()}
        />
        {needsModelConfig && !running && (
          <button
            type="button"
            className="config-reminder"
            onClick={onOpenSettings}
            aria-label="还没有配置模型，去配置"
          >
            <IconPlug size={14} />
            <span className="config-reminder__text">还没有配置模型</span>
            <span className="config-reminder__action">去配置</span>
          </button>
        )}
        {attachError !== null && (
          <div className="attachment-error" role="alert">
            <IconAlert size={13} />
            <span>{attachError}</span>
          </div>
        )}
        {pending.length > 0 && (
          <div className="pending-attachments" aria-label="待发送附件">
            {pending.map((file, index) => (
              <span
                className="attachment-chip"
                key={`${index}-${file.name}`}
                title={`${file.name} · ${Array.from(file.text).length.toLocaleString()} 字`}
              >
                <IconFileText size={12} />
                <span className="attachment-chip__name">{file.name}</span>
                <button
                  type="button"
                  className="attachment-chip__remove"
                  aria-label={`移除附件 ${file.name}`}
                  onClick={() => setPending((previous) => previous.filter((_, itemIndex) => itemIndex !== index))}
                  disabled={running || sending}
                >
                  <IconClose size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
        {slashActive && (
          <div className="slash-menu" id="composer-slash-menu" role="listbox" aria-label="命令与 Skills">
            <div className="slash-menu__head">
              <span>命令与 Skills</span>
              <small>↑↓ 选择 · Enter / Tab 填入 · Esc 关闭</small>
            </div>
            {slashItems.length === 0 ? (
              <div className="slash-menu__empty">没有匹配「{draft}」的命令，或当前模式没有适用的启用 Skill。</div>
            ) : (
              <div className="slash-menu__list">
                {slashItems.map((item, index) => {
                  const active = index === activeSlashIndex;
                  return (
                    <button
                      key={item.id}
                      id={`composer-slash-item-${index}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`slash-item${active ? ' slash-item--active' : ''}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setSlashIndex(index)}
                      onClick={() => applySlash(item)}
                    >
                      <span className={`slash-item__badge${item.kind === 'skill' ? ' slash-item__badge--skill' : ''}`}>
                        {item.kind === 'skill' ? 'Skill' : '命令'}
                      </span>
                      <span className="slash-item__body">
                        <span className="slash-item__title">
                          {item.kind === 'skill' || item.label !== item.token ? (
                            <>
                              <strong>{item.label}</strong>
                              <code>{item.token}</code>
                            </>
                          ) : (
                            <code>{item.token}</code>
                          )}
                        </span>
                        <span className="slash-item__hint">{item.hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <div className={`composer${running ? ' composer--running' : ''}`}>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="composer__file-input"
            tabIndex={-1}
            aria-hidden="true"
            accept=".txt,.md,.markdown,.json,.csv,.html,.htm,.log,text/plain,text/markdown,text/csv,application/json,text/html"
            onChange={(event) => void handleFiles(event.target.files)}
          />
          <button
            type="button"
            className="composer__attach"
            aria-label="添加文本文件"
            title="添加文本文件（txt / md / json / csv 等）"
            disabled={running || sending || pending.length >= MAX_ATTACHMENT_FILES}
            onClick={() => fileInputRef.current?.click()}
          >
            <IconPaperclip size={17} />
          </button>
          <textarea
            ref={textareaRef}
            data-guide-anchor="composer"
            value={draft}
            rows={1}
            placeholder={COMPOSER_PLACEHOLDER}
            enterKeyHint={touchComposerLayout ? 'enter' : 'send'}
            aria-label="输入消息"
            aria-autocomplete="list"
            aria-haspopup="listbox"
            aria-controls={slashActive ? 'composer-slash-menu' : undefined}
            aria-expanded={slashActive}
            aria-activedescendant={slashActive && slashItems.length > 0 ? `composer-slash-item-${activeSlashIndex}` : undefined}
            readOnly={sending}
            onChange={(event) => {
              const value = event.target.value;
              setDraft(value);
              if (slashDismissedFor !== null && value !== slashDismissedFor) setSlashDismissedFor(null);
              resizeTextarea();
            }}
            onKeyDown={handleKeyDown}
          />
          {running ? (
            <button type="button" className="composer__stop" onClick={onStop}>
              <IconStop size={12} />
              停止
            </button>
          ) : (
            <button
              type="button"
              className="composer__send"
              onClick={submit}
              disabled={!canSend}
              aria-label="发送"
            >
              <IconArrowUp size={18} />
            </button>
          )}
        </div>
        {usageSummary !== null && <UsageBar summary={usageSummary} running={running} />}
      </div>
    </div>
  );
}
