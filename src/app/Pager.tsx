interface PagerProps {
  page: number;
  pageCount: number;
  total: number;
  onChange: (page: number) => void;
  className?: string;
}

/** 长列表分页条：上一页 / 下一页 + 当前页码；只有一页时不占位置。 */
export function Pager({ page, pageCount, total, onChange, className }: PagerProps) {
  if (pageCount <= 1) return null;
  return (
    <nav className={`pager${className === undefined ? '' : ` ${className}`}`} aria-label="分页">
      <span className="pager__summary">
        共 {total} 条 · 第 {page} / {pageCount} 页
      </span>
      <span className="pager__actions">
        <button
          type="button"
          className="pager__button"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          上一页
        </button>
        <button
          type="button"
          className="pager__button"
          disabled={page >= pageCount}
          onClick={() => onChange(page + 1)}
        >
          下一页
        </button>
      </span>
    </nav>
  );
}
