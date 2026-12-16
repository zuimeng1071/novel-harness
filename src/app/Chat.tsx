import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ChatMessage, SessionMode } from '../core/types.js';
import { SKILLS } from '../core/modes.js';
import { MessageView } from './MessageView.js';
import { IconAlert, IconArrowUp, IconRefresh, IconStop } from './icons.js';

interface ChatProps {
  messages: ChatMessage[];
  liveMessage: ChatMessage | null;
  running: boolean;
  mode: SessionMode | null;
  error: string | null;
  onSend: (text: string) => void;
  onStop: () => void;
  focusSignal: number;
  emptyContent?: ReactNode;
  runStatus?: string | null;
  onOpenWorkspace?: () => void;
  canRetry?: boolean;
  onRetry?: () => void;
}

const FALLBACK_PLACEHOLDER = '说说你想写的东西，或者问我任何写作上的事……';
const LIVE_PLACEHOLDER: ChatMessage = {
  id: 'live-assistant',
  role: 'assistant',
  parts: [],
};

export function Chat({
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
}: ChatProps) {
  const [draft, setDraft] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);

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
    element.style.height = `${Math.min(element.scrollHeight, 220)}px`;
  }

  function submit(): void {
    const text = draft.trim();
    if (text === '' || running) return;
    onSend(text);
    setDraft('');
    requestAnimationFrame(resizeTextarea);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  const placeholder = mode === null ? FALLBACK_PLACEHOLDER : SKILLS[mode].placeholder;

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
        <div className={`composer${running ? ' composer--running' : ''}`}>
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
              onClick={submit}
              disabled={draft.trim() === ''}
              aria-label="发送"
            >
              <IconArrowUp size={18} />
            </button>
          )}
        </div>
        <div className="composer__hint">Enter 发送 · Shift+Enter 换行 · /compact 压缩上下文 · 内容保存在本机</div>
      </div>
    </div>
  );
}
