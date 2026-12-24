import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Work } from '../src/core/types.js';
import {
  INITIAL_WORK_MENU_STATE,
  WORK_MENU_PAGE_SIZE,
  changeWorkMenuQuery,
  clearWorkMenuQuery,
  filterWorks,
  paginateWorks,
  resetWorkMenuPage,
  setWorkMenuPage,
  workMenuPage,
} from '../src/app/work-menu.js';
import { WorkMenuPanel } from '../src/app/WorkMenuPanel.js';
import { WorkspaceSwitcher } from '../src/app/WorkspaceSwitcher.js';

function work(id: string, title: string, description = '', tags: string[] = []): Work {
  return { id, title, description, tags, createdAt: 1, updatedAt: 1 };
}

const WORKS: Work[] = [
  work('w1', '长夜行', '一个守夜人的故事', ['仙侠', '悬疑']),
  work('w2', '雨夜行', '', ['都市']),
  work('w3', '杂役剑式', '外门杂役的剑', ['仙侠', 'XianXia']),
  work('w4', 'Framework Notes', 'Story beats', ['Outline']),
  work('w5', '归墟录', '', []),
  work('w6', '第七部', '收官之作', ['短篇']),
  work('w7', '第八部', '', []),
];

const noop = (): void => undefined;

function renderMenu(overrides: Partial<Parameters<typeof WorkMenuPanel>[0]> = {}): string {
  return renderToStaticMarkup(
    createElement(WorkMenuPanel, {
      works: WORKS,
      currentWorkId: null,
      query: '',
      page: 1,
      bindingLocked: false,
      busy: false,
      documentCount: 0,
      onQueryChange: noop,
      onClearQuery: noop,
      onPageChange: noop,
      onChoose: noop,
      onCreateClick: noop,
      onRequestDelete: noop,
      onOpen: noop,
      ...overrides,
    }),
  );
}

describe('work menu filtering', () => {
  it('shows every work in order for an empty or whitespace-only query', () => {
    expect(filterWorks(WORKS, '').map((item) => item.id)).toEqual(WORKS.map((item) => item.id));
    expect(filterWorks(WORKS, '   ').map((item) => item.id)).toEqual(WORKS.map((item) => item.id));
  });

  it('matches title, description and tags with a case-insensitive substring', () => {
    expect(filterWorks(WORKS, '长夜').map((item) => item.id)).toEqual(['w1']);
    expect(filterWorks(WORKS, '守夜人').map((item) => item.id)).toEqual(['w1']);
    expect(filterWorks(WORKS, 'xianxia').map((item) => item.id)).toEqual(['w3']);
    expect(filterWorks(WORKS, 'outline').map((item) => item.id)).toEqual(['w4']);
    expect(filterWorks(WORKS, 'FRAMEWORK').map((item) => item.id)).toEqual(['w4']);
    expect(filterWorks(WORKS, '不存在的关键词')).toEqual([]);
  });

  it('tolerates legacy works missing description or tags', () => {
    const legacy = [
      { id: 'old', title: '旧作品', createdAt: 1, updatedAt: 1 } as unknown as Work,
      work('new', '新作品', '有简介', ['标签']),
    ];
    expect(filterWorks(legacy, '旧').map((item) => item.id)).toEqual(['old']);
    expect(filterWorks(legacy, '标签').map((item) => item.id)).toEqual(['new']);
  });
});

describe('work menu pagination and page state', () => {
  it('shows five works per page and counts only matched works', () => {
    const first = paginateWorks(WORKS, 1);
    expect(WORK_MENU_PAGE_SIZE).toBe(5);
    expect(first.items.map((item) => item.id)).toEqual(['w1', 'w2', 'w3', 'w4', 'w5']);
    expect(first).toMatchObject({ page: 1, pageCount: 2, total: 7 });

    const second = paginateWorks(WORKS, 2);
    expect(second.items.map((item) => item.id)).toEqual(['w6', 'w7']);
    expect(second).toMatchObject({ page: 2, pageCount: 2, total: 7 });
  });

  it('clamps out-of-range pages and keeps an empty list on page 1 of 1', () => {
    expect(paginateWorks(WORKS, 99).page).toBe(2);
    expect(paginateWorks(WORKS, 0).page).toBe(1);
    expect(paginateWorks(WORKS, -3).page).toBe(1);
    expect(paginateWorks([], 4)).toMatchObject({ items: [], page: 1, pageCount: 1, total: 0 });
  });

  it('filters before paginating and clamps when matched works shrink', () => {
    const matched = workMenuPage(WORKS, { query: '仙侠', page: 9 });
    expect(matched.items.map((item) => item.id)).toEqual(['w1', 'w3']);
    expect(matched).toMatchObject({ page: 1, pageCount: 1, total: 2 });

    const twoPages = workMenuPage(WORKS, { query: '', page: 2 });
    expect(twoPages.items.map((item) => item.id)).toEqual(['w6', 'w7']);
    const shrunk = workMenuPage(WORKS.slice(0, 5), { query: '', page: 2 });
    expect(shrunk.page).toBe(1);
    expect(shrunk.items).toHaveLength(5);
  });

  it('returns to page 1 whenever the query changes, clears or the menu reopens', () => {
    const paged = setWorkMenuPage(INITIAL_WORK_MENU_STATE, 3);
    expect(paged.page).toBe(3);
    expect(changeWorkMenuQuery(paged, '长夜')).toEqual({ query: '长夜', page: 1 });
    expect(changeWorkMenuQuery(paged, '')).toEqual({ query: '', page: 1 });
    expect(clearWorkMenuQuery(paged)).toEqual({ query: '', page: 1 });
    expect(resetWorkMenuPage(paged)).toEqual({ query: '', page: 1 });
  });
});

describe('work menu static render', () => {
  it('renders the topbar trigger for the current work without opening the menu', () => {
    const html = renderToStaticMarkup(
      createElement(WorkspaceSwitcher, {
        works: WORKS,
        currentWorkId: 'w1',
        documentCount: 2,
        bindingLocked: false,
        onBind: noop,
        onCreate: noop,
        onDelete: noop,
        onOpen: noop,
      }),
    );
    expect(html).toContain('当前作品《长夜行》，打开作品菜单');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('搜索作品标题、简介或标签');
  });

  it('renders the search bar above the list with a placeholder and no clear button when empty', () => {
    const html = renderMenu();
    expect(html).toContain('placeholder="搜索作品标题、简介或标签"');
    expect(html).toContain('aria-label="搜索作品"');
    expect(html).not.toContain('aria-label="清空搜索"');
    expect(html).not.toContain('新作品名');
    expect(html).toContain('WORKSPACE');
    expect(html).toContain('这场对话作用于哪部作品？');
    expect(html).toContain('新建作品');
  });

  it('shows pagination with page summary and disables the boundary button only', () => {
    const firstPage = renderMenu();
    expect(firstPage).toContain('上一页');
    expect(firstPage).toContain('下一页');
    expect(firstPage).toContain('第 1 / 2 页（共 7 部）');
    expect(firstPage).toContain('长夜行');
    expect(firstPage).not.toContain('第七部');
    expect(firstPage).toMatch(/<button[^>]*disabled=""[^>]*>上一页<\/button>/);

    const secondPage = renderMenu({ page: 2 });
    expect(secondPage).toContain('第 2 / 2 页（共 7 部）');
    expect(secondPage).toContain('第七部');
    expect(secondPage).not.toContain('长夜行');
    expect(secondPage).toMatch(/<button[^>]*disabled=""[^>]*>下一页<\/button>/);
  });

  it('hides pagination when matches fit on one page and shows compact work hints', () => {
    const html = renderMenu({ query: '仙侠' });
    expect(html).toContain('aria-label="清空搜索"');
    expect(html).toContain('长夜行');
    expect(html).toContain('杂役剑式');
    expect(html).toContain('一个守夜人的故事');
    expect(html).toContain('XianXia');
    expect(html).not.toContain('上一页');
    expect(html).not.toContain('第 1 /');
  });

  it('distinguishes a workless account from a search with no matches', () => {
    const empty = renderMenu({ works: [] });
    expect(empty).toContain('还没有作品');
    expect(empty).toContain('新建作品');
    expect(empty).not.toContain('没有匹配的作品');

    const noMatches = renderMenu({ query: '找不到', page: 3 });
    expect(noMatches).toContain('没有匹配的作品');
    expect(noMatches).toContain('清空搜索');
    expect(noMatches).not.toContain('w1');
    expect(noMatches).not.toContain('role="option"');
  });

  it('marks the active work and keeps search usable while binding is locked', () => {
    const html = renderMenu({ currentWorkId: 'w1', bindingLocked: true });
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('正在生成');
    expect(html).toMatch(/<input[^>]*aria-label="搜索作品"[^>]*>/);
    const searchInput = html.match(/<input[^>]*aria-label="搜索作品"[^>]*>/)?.[0] ?? '';
    expect(searchInput).not.toContain('disabled');
    const newWorkButton = html.match(/<button[^>]*class="[^"]*work-menu__new[^"]*"[^>]*>/)?.[0] ?? '';
    expect(newWorkButton).toContain('disabled');
    const nextButton = html.match(/<button[^>]*>下一页<\/button>/)?.[0] ?? '';
    expect(nextButton).not.toBe('');
    expect(nextButton).not.toContain('disabled');
    const activeOption = html.match(/<button[^>]*aria-selected="true"[^>]*>/)?.[0] ?? '';
    expect(activeOption).toContain('disabled');
  });

  it('keeps the open-documents and unbind actions for the current work', () => {
    const html = renderMenu({ currentWorkId: 'w1', documentCount: 3 });
    expect(html).toContain('打开作品文档');
    expect(html).toContain('解除绑定');
  });
});
