import type { Work } from '../core/types.js';
import { paginate, type Page } from './pagination.js';

/** 作品下拉菜单每页显示的作品数。 */
export const WORK_MENU_PAGE_SIZE = 5;

/** 作品搜索框占位文案。 */
export const WORK_MENU_SEARCH_PLACEHOLDER = '搜索作品标题、简介或标签';

/** 作品菜单的客户端查询与页码状态。 */
export interface WorkMenuState {
  query: string;
  page: number;
}

export const INITIAL_WORK_MENU_STATE: WorkMenuState = { query: '', page: 1 };

/** 按标题、简介或标签做不区分大小写的包含匹配；空搜索按原顺序返回全部作品。 */
export function filterWorks(works: readonly Work[], query: string): Work[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...works];
  return works.filter((work) => {
    const title = typeof work.title === 'string' ? work.title : '';
    const description = typeof work.description === 'string' ? work.description : '';
    const tags = Array.isArray(work.tags) ? work.tags : [];
    return (
      title.toLowerCase().includes(needle) ||
      description.toLowerCase().includes(needle) ||
      tags.some((tag) => typeof tag === 'string' && tag.toLowerCase().includes(needle))
    );
  });
}

/** 对作品列表做客户端分页，页码越界时夹到 1..pageCount。 */
export function paginateWorks(
  works: readonly Work[],
  requestedPage: number,
  pageSize: number = WORK_MENU_PAGE_SIZE,
): Page<Work> {
  return paginate(works, requestedPage, pageSize);
}

/** 先按查询过滤、再分页；返回的 page 是夹取后的实际页码。 */
export function workMenuPage(
  works: readonly Work[],
  state: WorkMenuState,
  pageSize: number = WORK_MENU_PAGE_SIZE,
): Page<Work> {
  return paginateWorks(filterWorks(works, state.query), state.page, pageSize);
}

/** 搜索词变化（或清空）后回到第 1 页。 */
export function changeWorkMenuQuery(state: WorkMenuState, query: string): WorkMenuState {
  return { ...state, query, page: 1 };
}

/** 清空搜索并回到第 1 页。 */
export function clearWorkMenuQuery(state: WorkMenuState): WorkMenuState {
  return { ...state, query: '', page: 1 };
}

/** 重新打开菜单或创建成功时回到第 1 页，保留当前搜索词。 */
export function resetWorkMenuPage(state: WorkMenuState): WorkMenuState {
  return { ...state, page: 1 };
}

/** 翻页；越界值会在渲染分页时被夹取。 */
export function setWorkMenuPage(state: WorkMenuState, page: number): WorkMenuState {
  return { ...state, page };
}
