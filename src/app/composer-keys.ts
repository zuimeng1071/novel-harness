export const COMPACT_COMPOSER_MAX_WIDTH_PX = 720;

export interface ComposerKeyEventLike {
  key: string;
  shiftKey: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
}

/** 手机/窄屏（≤720px）或粗指针（触摸）布局按「Enter 换行、按钮发送」处理。 */
export function isCompactTouchComposer(
  viewportWidth: number | undefined,
  coarsePointer: boolean | undefined,
): boolean {
  if (coarsePointer === true) return true;
  return viewportWidth !== undefined && Number.isFinite(viewportWidth) && viewportWidth <= COMPACT_COMPOSER_MAX_WIDTH_PX;
}

/**
 * 是否把 Enter 当作发送：桌面 Enter 发送、Shift+Enter 换行；
 * 触屏/窄屏布局普通 Enter 换行，只有 Ctrl/Meta+Enter 发送；Alt 组合键一律不发送。
 */
export function shouldSubmitOnEnter(
  event: ComposerKeyEventLike,
  options: { isTouchLayout: boolean },
): boolean {
  if (event.isComposing === true || event.key !== 'Enter' || event.altKey === true) return false;
  if (options.isTouchLayout) {
    return (event.ctrlKey === true || event.metaKey === true) && event.shiftKey !== true;
  }
  return event.shiftKey !== true;
}
