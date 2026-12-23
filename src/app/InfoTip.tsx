import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconHelp } from './icons.js';

interface InfoTipProps {
  /** 无障碍标签，如「自动压缩说明」 */
  label: string;
  children: ReactNode;
  className?: string;
}

interface PopoverPosition {
  top: number;
  left: number;
  width: number;
}

const POPOVER_MAX_WIDTH = 300;
const POPOVER_ESTIMATED_HEIGHT = 220;
const VIEWPORT_MARGIN = 12;

/**
 * 解释性文案收进「?」SVG 小图标：默认只显示图标，点击后才浮层展示说明；
 * 点击外部 / Esc / 再次点击关闭；fixed + portal 避免被面板或设置弹层裁切。
 */
export function InfoTip({ label, children, className = '' }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<PopoverPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const id = useId();

  function close(): void {
    setOpen(false);
    setPosition(null);
  }

  function toggle(): void {
    if (open) {
      close();
      return;
    }
    const trigger = triggerRef.current;
    if (trigger === null) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.max(180, Math.min(POPOVER_MAX_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2));
    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, rect.left + rect.width / 2 - width / 2),
      Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN),
    );
    const fitsBelow = rect.bottom + 8 + POPOVER_ESTIMATED_HEIGHT <= window.innerHeight - VIEWPORT_MARGIN;
    const top = fitsBelow
      ? rect.bottom + 8
      : Math.max(VIEWPORT_MARGIN, rect.top - 8 - POPOVER_ESTIMATED_HEIGHT);
    setPosition({ top, left, width });
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (target === null) return;
      if (triggerRef.current?.contains(target) === true) return;
      if (popoverRef.current?.contains(target) === true) return;
      close();
    };
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') close();
    };
    const onResize = (): void => close();
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`info-tip__trigger${open ? ' info-tip__trigger--open' : ''}${className === '' ? '' : ` ${className}`}`}
        aria-label={`查看说明：${label}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-describedby={open ? id : undefined}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          toggle();
        }}
        onMouseDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <IconHelp size={15} />
      </button>
      {open &&
        position !== null &&
        createPortal(
          <div
            ref={popoverRef}
            id={id}
            role="tooltip"
            className="info-tip__popover"
            style={{ top: position.top, left: position.left, width: position.width }}
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
