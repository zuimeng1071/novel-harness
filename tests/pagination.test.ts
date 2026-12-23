import { describe, expect, it } from 'vitest';
import { LIST_PAGE_SIZE, paginate } from '../src/app/pagination.js';

describe('long-list pagination', () => {
  it('slices the requested page and reports page metadata', () => {
    const items = Array.from({ length: 25 }, (_, index) => index + 1);
    const first = paginate(items, 1, LIST_PAGE_SIZE);
    expect(first).toEqual({ items: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], page: 1, pageCount: 3, total: 25 });
    const last = paginate(items, 3, LIST_PAGE_SIZE);
    expect(last.items).toEqual([21, 22, 23, 24, 25]);
    expect(last.page).toBe(3);
  });

  it('clamps out-of-range pages and keeps empty lists on page 1/1', () => {
    const items = Array.from({ length: 25 }, (_, index) => index + 1);
    expect(paginate(items, 0, LIST_PAGE_SIZE).page).toBe(1);
    expect(paginate(items, 99, LIST_PAGE_SIZE).page).toBe(3);
    expect(paginate(items, 99, LIST_PAGE_SIZE).items).toHaveLength(5);
    expect(paginate([], 4, LIST_PAGE_SIZE)).toEqual({ items: [], page: 1, pageCount: 1, total: 0 });
    expect(paginate(items, 1, 0).items).toHaveLength(1);
  });
});
