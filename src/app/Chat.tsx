import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ChatMessage, GoalState, PlanReview, SessionMode, TodoItem } from '../core/types.js';
import type { SessionUsageSummary } from '../core/usage.js';
import { SKILLS } from '../core/modes.js';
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
import {
  IconAlert,
  IconArrowUp,
  IconClose,
  IconFileText,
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
  mode: SessionMode | null;
  error: string | null;
  onSend: (text: string, attachments?: readonly AttachmentInput[]) => Promise<boolean>;
  onStop: () => void;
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
}

const FALLBACK_PLACEHOLDER = '说说你想写的东西，或者问我任何写作上的事……';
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
  mode,
  error,
  onSend,
  onStop,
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
}: ChatProps) {
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<AttachmentInput[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [dismissedPlanAt, setDismissedPlanAt] = useState<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    setPending([]);
    setAttachError(null);
    setDismissedPlanAt(null);
  }, [sessionId]);

  useEffect(() => {
    if (focusSignal > 0) {
      textareaRef.current?.focus();
    }
  }, [focusSignal]);

  useEffect(() => {
    const element = scrollRef.current;
    if (element !== null && stickToBottomRef.current) {
      element.scrollTop = element.scrollHeight;
    }
  }, [messages, liveMessage, running, error]);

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

  async function submit(): Promise<void> {
    if (running || sending) return;
    const text = draft.trim();
    if (text === '' && pending.length === 0) return;
    setSending(true);
    try {
      const accepted = await onSend(text, pending.length > 0 ? pending : undefined);
      if (accepted !== false) {
        setDraft('');
        setPending([]);
        setAttachError(null);
        requestAnimationFrame(resizeTextarea);
      }
    } catch (caught) {
      setAttachError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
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

  const placeholder = mode === null ? FALLBACK_PLACEHOLDER : SKILLS[mode].placeholder;
  const pendingPlanReview = planMode && planReview !== null && planReview.submittedAt !== dismissedPlanAt;
  const canSend = (draft.trim() !== '' || pending.length > 0) && !sending;

  return (
    <div className="chat">
      <div
        className="chat__scroll"
        ref={scrollRef}
        onScroll={(event) => {
          const element = event.currentTarget;
          stickToBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100;
        }}
      >
        <div className="chat__thread">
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
          {error !== null && (
            <div className="chat__error" role="alert">
              <div className="chat__error-main">
                <IconAlert size={17} />
                <div className="chat__error-copy">
                  <strong>这次没有写成</strong>
                  <span>{error}</span>
                </div>
              </div>
              {canRetry && onRetry !== undefined && (
                <button type="button" className="chat__retry" onClick={onRetry} disabled={running}>
                  <IconRefresh size={14} />
                  重试这一步
                </button>
              )}
            </div>
          )}
        </div>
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
            value={draft}
            rows={1}
            placeholder={placeholder}
            aria-label="输入消息"
            onChange={(event) => {
              setDraft(event.target.value);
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
              onClick={() => void submit()}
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
