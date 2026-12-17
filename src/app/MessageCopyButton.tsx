import { useEffect, useRef, useState } from 'react';
import { copyText } from './clipboard.js';
import { IconAlert, IconCheck, IconCopy } from './icons.js';

const FEEDBACK_MS = 1600;

type CopyState = 'idle' | 'copied' | 'failed';

const LABELS: Record<CopyState, string> = {
  idle: '复制',
  copied: '已复制',
  failed: '复制失败',
};

/** 复制一条消息的可见文本；点击后短暂显示「已复制 / 复制失败」。 */
export function MessageCopyButton({ text }: { text: string }) {
  const [state, setState] = useState<CopyState>('idle');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setState('idle');
  }, [text]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  async function handleCopy(): Promise<void> {
    const ok = await copyText(text);
    setState(ok ? 'copied' : 'failed');
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setState('idle');
    }, FEEDBACK_MS);
  }

  const label = LABELS[state];
  return (
    <button
      type="button"
      className={`message-action${state === 'copied' ? ' message-action--copied' : ''}${state === 'failed' ? ' message-action--failed' : ''}`}
      onClick={() => {
        void handleCopy();
      }}
      aria-label={state === 'idle' ? '复制这条消息' : label}
    >
      {state === 'copied' ? (
        <IconCheck size={14} />
      ) : state === 'failed' ? (
        <IconAlert size={14} />
      ) : (
        <IconCopy size={14} />
      )}
      <span className="message-action__label" aria-live="polite">
        {label}
      </span>
    </button>
  );
}
