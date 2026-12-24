import type { Work } from '../core/types.js';
import { IconBook, IconCheck, IconClose, IconPlus, IconSearch, IconTrash } from './icons.js';
import { InfoTip } from './InfoTip.js';
import { WORK_MENU_SEARCH_PLACEHOLDER, workMenuPage } from './work-menu.js';

export interface WorkMenuPanelProps {
  works: readonly Work[];
  currentWorkId: string | null;
  query: string;
  page: number;
  /** 生成中锁定切换、新建与解绑；搜索、翻页、打开作品文档仍然可用。 */
  bindingLocked: boolean;
  /** 生成中同样禁用删除，避免正在写入的作品文档被删。 */
  busy: boolean;
  documentCount: number;
  onQueryChange: (query: string) => void;
  onClearQuery: () => void;
  onPageChange: (page: number) => void;
  onChoose: (workId: string | null) => void;
  onCreateClick: () => void;
  onRequestDelete: (work: Work) => void;
  onOpen: () => void;
}

/**
 * 作品下拉面板的纯展示部分：搜索栏、过滤后的分页列表、空状态、新建入口与底部操作。
 * 状态与副作用由 WorkspaceSwitcher 持有，便于静态渲染测试。
 */
export function WorkMenuPanel({
  works,
  currentWorkId,
  query,
  page,
  bindingLocked,
  busy,
  documentCount,
  onQueryChange,
  onClearQuery,
  onPageChange,
  onChoose,
  onCreateClick,
  onRequestDelete,
  onOpen,
}: WorkMenuPanelProps) {
  const current = works.find((work) => work.id === currentWorkId) ?? null;
  const view = workMenuPage(works, { query, page });
  const lockedHint = bindingLocked ? (
    <p className="work-menu__hint work-menu__hint--locked" role="status">
      正在生成：可查看或编辑作品文档；切换、新建、删除或解绑作品需等本轮结束。
    </p>
  ) : null;

  return (
    <div className="work-menu" role="dialog" aria-label="作品绑定">
      <div className="work-menu__head">
        <span className="work-menu__eyebrow">WORKSPACE</span>
        <strong>
          这场对话作用于哪部作品？
          <InfoTip label="作品绑定说明">不绑定也能正常聊天；绑定后才能通过工具把章节和设定存进作品。</InfoTip>
        </strong>
      </div>

      <div className="work-menu__search" role="search">
        <IconSearch size={14} className="work-menu__search-icon" />
        <input
          type="search"
          name="workSearch"
          value={query}
          placeholder={WORK_MENU_SEARCH_PLACEHOLDER}
          aria-label="搜索作品"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => onQueryChange(event.target.value)}
        />
        {query !== '' && (
          <button
            type="button"
            className="work-menu__search-clear"
            aria-label="清空搜索"
            title="清空搜索"
            onClick={onClearQuery}
          >
            <IconClose size={13} />
          </button>
        )}
      </div>

      {lockedHint}

      <div className="work-menu__list" role="listbox" aria-label="已有作品">
        {works.length === 0 ? (
          <div className="work-menu__empty" role="status">
            还没有作品。点击下方「新建作品」按钮新建一部，或直接聊你的想法。
          </div>
        ) : view.total === 0 ? (
          <div className="work-menu__empty work-menu__empty--no-match" role="status">
            <span>没有匹配的作品，可以清空搜索查看全部作品。</span>
            <button type="button" className="text-button work-menu__empty-clear" onClick={onClearQuery}>
              清空搜索
            </button>
          </div>
        ) : (
          view.items.map((work) => {
            const active = work.id === currentWorkId;
            const tags = Array.isArray(work.tags) ? work.tags : [];
            const description = typeof work.description === 'string' ? work.description : '';
            return (
              <div
                key={work.id}
                className={`work-option${active ? ' work-option--active' : ''}`}
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  className="work-option__select"
                  disabled={busy || bindingLocked}
                  title={work.title}
                  onClick={() => onChoose(work.id)}
                >
                  <span className="work-option__body">
                    <span className="work-option__name">{work.title}</span>
                    {tags.length > 0 && (
                      <span className="work-option__meta">
                        {tags.slice(0, 3).map((tag) => (
                          <span className="work-option__tag" key={tag}>
                            {tag}
                          </span>
                        ))}
                        {tags.length > 3 && <span className="work-option__more">+{tags.length - 3}</span>}
                      </span>
                    )}
                    {description !== '' && <span className="work-option__desc">{description}</span>}
                  </span>
                  {active && <IconCheck size={14} />}
                </button>
                {!active && (
                  <button
                    type="button"
                    className="work-option__delete"
                    aria-label={`删除作品《${work.title}》`}
                    title="删除作品"
                    disabled={busy || bindingLocked}
                    onClick={() => onRequestDelete(work)}
                  >
                    <IconTrash size={15} />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {view.pageCount > 1 && (
        <nav className="work-menu__pager" aria-label="作品分页">
          <span className="work-menu__pager-summary">
            {`第 ${view.page} / ${view.pageCount} 页（共 ${view.total} 部）`}
          </span>
          <span className="work-menu__pager-actions">
            <button
              type="button"
              className="work-menu__pager-button"
              disabled={view.page <= 1}
              onClick={() => onPageChange(view.page - 1)}
            >
              上一页
            </button>
            <button
              type="button"
              className="work-menu__pager-button"
              disabled={view.page >= view.pageCount}
              onClick={() => onPageChange(view.page + 1)}
            >
              下一页
            </button>
          </span>
        </nav>
      )}

      <button
        type="button"
        className="button button--ghost button--small work-menu__new"
        disabled={bindingLocked || busy}
        onClick={onCreateClick}
      >
        <IconPlus size={13} />
        新建作品
      </button>

      {current !== null && (
        <div className="work-menu__footer">
          <button
            type="button"
            className="button button--primary work-menu__open"
            onClick={onOpen}
          >
            <IconBook size={15} />
            打开作品文档
            <span>{documentCount}</span>
          </button>
          <button
            type="button"
            className="text-button"
            disabled={busy || bindingLocked}
            onClick={() => onChoose(null)}
          >
            解除绑定
          </button>
        </div>
      )}
    </div>
  );
}
