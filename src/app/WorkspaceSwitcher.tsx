import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Work } from '../core/types.js';
import { IconBook, IconCheck, IconChevronDown, IconPlus } from './icons.js';
import { InfoTip } from './InfoTip.js';
import { BACK_PRIORITY_MENU, useBackLayer } from './back-navigation.js';

interface WorkspaceSwitcherProps {
  works: Work[];
  currentWorkId: string | null;
  documentCount: number;
  /** 生成中锁定切换、新建与解绑；打开菜单和作品文档仍然可用。 */
  bindingLocked: boolean;
  onBind: (workId: string | null) => void | Promise<void>;
  onCreate: (title: string) => void | Promise<void>;
  onOpen: () => void;
}

/** 顶栏的作品入口：显示当前绑定、展开后切换/解绑/新建作品，或打开作品文档面板。 */
export function WorkspaceSwitcher({
  works,
  currentWorkId,
  documentCount,
  bindingLocked,
  onBind,
  onCreate,
  onOpen,
}: WorkspaceSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  useBackLayer(open, () => setOpen(false), BACK_PRIORITY_MENU);

  const current = works.find((work) => work.id === currentWorkId) ?? null;

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: MouseEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function choose(workId: string | null): Promise<void> {
    if (busy) return;
    setBusy(true);
    try {
      await onBind(workId);
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  async function create(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const clean = title.trim();
    if (clean === '' || busy) return;
    setBusy(true);
    try {
      await onCreate(clean);
      setTitle('');
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`work-switch ${open ? 'work-switch--open' : ''}`} ref={rootRef}>
      <button
        type="button"
        className="work-switch__trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={current === null ? '未绑定作品，打开作品菜单' : `当前作品《${current.title}》，打开作品菜单`}
        title={current === null ? '未绑定作品' : `当前作品：${current.title}`}
        onClick={() => setOpen((previous) => !previous)}
      >
        <IconBook size={15} />
        <span className="work-switch__name">{current === null ? '未绑定作品' : current.title}</span>
        {current !== null && <span className="work-switch__count">{documentCount}</span>}
        <IconChevronDown size={13} className="work-switch__chevron" />
      </button>

      {open && (
        <div className="work-menu" role="dialog" aria-label="作品绑定">
          <div className="work-menu__head">
            <span className="work-menu__eyebrow">WORKSPACE</span>
            <strong>
              这场对话作用于哪部作品？
              <InfoTip label="作品绑定说明">不绑定也能正常聊天；绑定后才能通过工具把章节和设定存进作品。</InfoTip>
            </strong>
          </div>

          {bindingLocked && (
            <p className="work-menu__hint work-menu__hint--locked" role="status">
              正在生成：可以先打开作品文档查看和编辑；切换、新建或解绑作品要等本轮结束后再用。
            </p>
          )}

          <div className="work-menu__list" role="listbox" aria-label="已有作品">
            {works.length === 0 && <div className="work-menu__empty">还没有作品。在下面新建一部，或直接聊你的想法。</div>}
            {works.map((work) => {
              const active = work.id === currentWorkId;
              return (
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  key={work.id}
                  className={`work-option${active ? ' work-option--active' : ''}`}
                  disabled={busy || bindingLocked}
                  onClick={() => void choose(work.id)}
                >
                  <span className="work-option__name">{work.title}</span>
                  {active && <IconCheck size={14} />}
                </button>
              );
            })}
          </div>

          <form className="work-menu__create" onSubmit={(event) => void create(event)}>
            <input
              name="newWorkTitle"
              value={title}
              maxLength={80}
              placeholder="新作品名，例如：杂役剑式"
              aria-label="新作品名"
              disabled={bindingLocked}
              onChange={(event) => setTitle(event.target.value)}
            />
            <button
              type="submit"
              className="button button--primary button--small"
              disabled={busy || bindingLocked || title.trim() === ''}
            >
              <IconPlus size={13} />
              新建并绑定
            </button>
          </form>

          {current !== null && (
            <div className="work-menu__footer">
              <button
                type="button"
                className="button button--primary work-menu__open"
                onClick={() => {
                  setOpen(false);
                  onOpen();
                }}
              >
                <IconBook size={15} />
                打开作品文档
                <span>{documentCount}</span>
              </button>
              <button
                type="button"
                className="text-button"
                disabled={busy || bindingLocked}
                onClick={() => void choose(null)}
              >
                解除绑定
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
