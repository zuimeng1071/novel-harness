/** 返回切换了某个成员的新集合；不修改传入的集合。 */
export function toggledSetMember<T>(current: ReadonlySet<T>, member: T): ReadonlySet<T> {
  const next = new Set(current);
  if (next.has(member)) next.delete(member);
  else next.add(member);
  return next;
}

/** 返回移除了某个成员的新集合；本来就没有该成员时原样返回。 */
export function withoutSetMember<T>(current: ReadonlySet<T>, member: T): ReadonlySet<T> {
  if (!current.has(member)) return current;
  const next = new Set(current);
  next.delete(member);
  return next;
}
