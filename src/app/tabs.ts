/** 水平 Tab 列表的方向键/Home/End 下一个索引；不支持的键返回 null。 */
export function nextTabIndexForKey(key: string, currentIndex: number, count: number): number | null {
  if (count <= 0) return null;
  const safeCurrent = currentIndex < 0 || currentIndex >= count ? 0 : currentIndex;
  if (key === 'ArrowRight') return (safeCurrent + 1) % count;
  if (key === 'ArrowLeft') return (safeCurrent - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}
