import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

let nextModalToken = 1;
const modalStack: number[] = [];

/** Tab / Shift+Tab 在 count 个可聚焦元素间的下一个索引；count≤0 返回 -1。 */
export function nextFocusIndex(currentIndex: number, count: number, shift: boolean): number {
  if (count <= 0) return -1;
  if (currentIndex < 0) return shift ? count - 1 : 0;
  return (currentIndex + (shift ? -1 : 1) + count) % count;
}

/** 返回 root 内当前可聚焦且可见的控件（按 DOM 顺序）；无 DOM 环境返回空数组。 */
export function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) => {
    if (element.hasAttribute('disabled') || element.getAttribute('aria-hidden') === 'true') return false;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  });
}

export interface ModalFocusOptions {
  open: boolean;
  dialogRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  /** 关闭时把焦点归还给打开前的元素（默认 true）。 */
  restoreFocus?: boolean;
}

/**
 * 统一弹层焦点：打开时聚焦 [data-modal-autofocus] 或首个可聚焦控件（否则弹层本身），
 * Tab/Shift+Tab 在弹层内循环，Esc 只关闭最顶层弹层，关闭/卸载时归还焦点。
 * 嵌套弹层（如设置里的 Skill 编辑/导入）按打开顺序入栈，只有最顶层响应键盘。
 */
export function useModalFocus({ open, dialogRef, onClose, restoreFocus = true }: ModalFocusOptions): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const tokenRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    if (tokenRef.current === null) tokenRef.current = nextModalToken++;
    const token = tokenRef.current;
    modalStack.push(token);
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = dialogRef.current;
    if (root !== null) {
      const target =
        root.querySelector<HTMLElement>('[data-modal-autofocus]') ??
        getFocusableElements(root)[0] ??
        root;
      if (typeof target.focus === 'function') target.focus({ preventScroll: true });
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (modalStack[modalStack.length - 1] !== token) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const container = dialogRef.current;
      if (container === null) return;
      const focusable = getFocusableElements(container);
      if (focusable.length === 0) {
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const currentIndex = active === null ? -1 : focusable.indexOf(active);
      const nextIndex = nextFocusIndex(currentIndex, focusable.length, event.shiftKey);
      const shouldWrap =
        currentIndex < 0 ||
        (!event.shiftKey && currentIndex === focusable.length - 1) ||
        (event.shiftKey && currentIndex === 0);
      if (shouldWrap) {
        event.preventDefault();
        focusable[nextIndex]?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      const index = modalStack.indexOf(token);
      if (index >= 0) modalStack.splice(index, 1);
      if (
        restoreFocus &&
        previousFocus !== null &&
        document.contains(previousFocus) &&
        typeof previousFocus.focus === 'function'
      ) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [open, dialogRef, restoreFocus]);
}
