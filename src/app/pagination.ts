/** 长列表每页条数：审阅、上下文、设定卡、伏笔与 Skills。 */
export const LIST_PAGE_SIZE = 10;
/** 作品文档按分类分页，每类每页 20 条。 */
export const DOCUMENT_PAGE_SIZE = 20;

export interface Page<T> {
  items: T[];
  page: number;
  pageCount: number;
  total: number;
}

/** 把任意列表切成当前页；页码越界时自动夹到 1..pageCount，列表为空也返回第 1/1 页。 */
export function paginate<T>(items: readonly T[], requestedPage: number, pageSize: number): Page<T> {
  const size = Math.max(1, Math.floor(pageSize));
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(Math.max(1, Math.floor(requestedPage)), pageCount);
  const start = (page - 1) * size;
  return {
    items: items.slice(start, start + size),
    page,
    pageCount,
    total: items.length,
  };
}
