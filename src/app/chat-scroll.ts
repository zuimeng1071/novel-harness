/** 距底部多少像素内视为“在底部”，恢复自动跟随。 */
export const CHAT_BOTTOM_REARM_PX = 24;
/** 向上位移超过这个像素才算用户上滑（过滤亚像素抖动）。 */
export const CHAT_USER_SCROLL_EPSILON_PX = 1;
/** 两次 scrollTop 变化超过这个像素才算真实位置移动。 */
export const CHAT_POSITION_MOVED_PX = 0.5;
/** 滚动容器距顶部多少像素内触发展开更早历史。 */
export const CHAT_LOAD_OLDER_TOP_PX = 80;

export interface ChatScrollMetrics {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}

export interface ChatFollowState {
  following: boolean;
  away: boolean;
}

/** 从滚动几何量计算距底部的非负像素距离。 */
export function distanceFromBottom(metrics: ChatScrollMetrics): number {
  return Math.max(0, metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight);
}

/** 当前是否处于底部重新跟随阈值内。 */
export function isNearBottom(metrics: ChatScrollMetrics): boolean {
  return distanceFromBottom(metrics) <= CHAT_BOTTOM_REARM_PX;
}

/** 当前 scrollTop 相对上一次是否发生了超过阈值的上移。 */
export function didScrollUp(previousTop: number, currentTop: number): boolean {
  return currentTop < previousTop - CHAT_USER_SCROLL_EPSILON_PX;
}

/**
 * 纯判定：一次滚动事件后是继续跟随、保持暂停还是恢复跟随。
 * - 自己贴底后触发的程序滚动（programmatic）：只保留调用方设定的跟随状态，不会恢复已被用户暂停的跟随。
 * - 用户明确上滑意图：立即暂停并显示回底提示（即使还在底部阈值内）。
 * - 跟随中出现任何上移（即使仍在底部阈值内）都暂停；暂停后只有向下移动回到底部阈值内才恢复。
 * - 暂停后只有位置真实移动回底部阈值内才恢复；原地不动不会误恢复。
 */
export function resolveScrollFollow(input: {
  metrics: ChatScrollMetrics;
  previousTop: number;
  programmatic: boolean;
  following: boolean;
  userUpIntent: boolean;
}): ChatFollowState {
  if (input.programmatic) {
    return input.following ? { following: true, away: false } : { following: false, away: true };
  }
  if (input.userUpIntent) return { following: false, away: true };
  const nearBottom = isNearBottom(input.metrics);
  const movedUp = didScrollUp(input.previousTop, input.metrics.scrollTop);
  const movedDown = input.metrics.scrollTop > input.previousTop + CHAT_POSITION_MOVED_PX;
  if (input.following && movedUp) {
    return { following: false, away: true };
  }
  if (nearBottom && (input.following || movedDown)) return { following: true, away: false };
  return { following: input.following, away: !input.following };
}
