import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WorkMenuPanel, type WorkMenuPanelProps } from '../src/app/WorkMenuPanel.js';
import { workDeleteConfirmRequest } from '../src/app/work-delete.js';
import type { Work } from '../src/core/types.js';

function makeWork(id: string, title: string): Work {
  return {
    id,
    title,
    description: '',
    tags: [],
    createdAt: 100,
    updatedAt: 100,
  };
}

const WORKS = [
  makeWork('work-a', '长夜行'),
  makeWork('work-b', '回声'),
  makeWork('work-c', '试药人'),
];

function renderMenu(overrides: Partial<WorkMenuPanelProps> = {}): string {
  const props: WorkMenuPanelProps = {
    works: WORKS,
    currentWorkId: 'work-a',
    query: '',
    page: 1,
    bindingLocked: false,
    busy: false,
    documentCount: 2,
    onQueryChange: () => undefined,
    onClearQuery: () => undefined,
    onPageChange: () => undefined,
    onChoose: () => undefined,
    onCreateClick: () => undefined,
    onRequestDelete: () => undefined,
    onOpen: () => undefined,
    ...overrides,
  };
  return renderToStaticMarkup(createElement(WorkMenuPanel, props));
}

describe('work menu delete affordance', () => {
  it('shows a trash button only for works that are not currently bound', () => {
    const html = renderMenu();
    expect(html).toContain('aria-label="删除作品《回声》"');
    expect(html).toContain('aria-label="删除作品《试药人》"');
    expect(html).not.toContain('aria-label="删除作品《长夜行》"');
    expect(html.match(/class="work-option__delete"/g)).toHaveLength(2);
    expect(html.match(/role="option"/g)).toHaveLength(3);
    // 当前作品与勾选标记互斥：只有当前行选中，删除按钮只出现在另外两行。
    expect(html).toMatch(/role="option" aria-selected="true"[^>]*>[\s\S]*?<svg/);
  });

  it('renders an SVG trash icon inside each delete button', () => {
    const html = renderMenu();
    const match = html.match(/<button[^>]*aria-label="删除作品《回声》"[^>]*>[\s\S]*?<\/button>/);
    expect(match).not.toBeNull();
    expect(match?.[0]).toContain('<svg');
    expect(match?.[0]).toContain('title="删除作品"');
  });

  it('disables delete and selection while generating or busy', () => {
    for (const state of [{ bindingLocked: true }, { busy: true }]) {
      const html = renderMenu(state);
      const htmlAll = html.match(/<button[^>]*class="work-option__delete"[^>]*>/g) ?? [];
      expect(htmlAll).toHaveLength(2);
      expect(htmlAll.every((button) => button.includes('disabled'))).toBe(true);
      const options = html.match(/<button[^>]*role="option"[^>]*>/g) ?? [];
      expect(options).toHaveLength(3);
      expect(options.every((option) => option.includes('disabled'))).toBe(true);
    }
  });

  it('keeps search and empty-state behaviour while offering delete on visible matches', () => {
    const filtered = renderMenu({ query: '回声' });
    expect(filtered).toContain('aria-label="删除作品《回声》"');
    expect(filtered).not.toContain('aria-label="删除作品《试药人》"');
    const noMatch = renderMenu({ query: '不存在' });
    expect(noMatch).toContain('没有匹配的作品');
    expect(noMatch).not.toContain('class="work-option__delete"');
  });
});

describe('work delete confirmation request', () => {
  it('lists permanent deletion scope, chat retention and danger styling', () => {
    const request = workDeleteConfirmRequest({ title: '长夜行' });
    expect(request.title).toBe('删除作品《长夜行》？');
    expect(request.tone).toBe('danger');
    expect(request.confirmLabel).toBe('删除作品');
    expect(request.message).toContain('文档');
    expect(request.message).toContain('设定卡');
    expect(request.message).toContain('伏笔');
    expect(request.message).toContain('长期记忆');
    expect(request.message).toContain('正文快照');
    expect(request.message).toContain('审稿批注');
    const details = (request.details ?? []).join(' ');
    expect(details).toContain('解除绑定');
    expect(details).toContain('聊天记录保留');
    expect(details).toContain('不能撤销');
  });
});
