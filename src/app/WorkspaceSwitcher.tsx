import { useEffect, useRef, useState } from 'react';
import type { Work } from '../core/types.js';
import type { WorkCreateInput } from '../core/work-info.js';
import { IconBook, IconChevronDown } from './icons.js';
import { BACK_PRIORITY_MENU, useBackLayer } from './back-navigation.js';
import { appDialogs } from './dialog-service.js';
import { WorkMenuPanel } from './WorkMenuPanel.js';
import { WorkCreateModal } from './WorkCreateModal.js';
import { workDeleteConfirmRequest } from './work-delete.js';
import {
  INITIAL_WORK_MENU_STATE,
  changeWorkMenuQuery,
  clearWorkMenuQuery,
  resetWorkMenuPage,
  setWorkMenuPage,
} from './work-menu.js';

export interface WorkspaceSwitcherProps {
  works: Work[];
  currentWorkId: string | null;
  documentCount: number;
  /** 生成中锁定切换、新建与解绑；打开菜单、搜索、翻页和作品文档仍然可用。 */
  bindingLocked: boolean;
  onBind: (workId: string | null) => void | Promise<void>;
  onCreate: (input: WorkCreateInput) => void | Promise<void>;
  onDelete: (work: Work) => void | Promise<void>;
  onOpen: () => void;
}

/** 顶栏的作品入口：显示当前绑定、展开后搜索/分页切换/解绑/新建作品，或打开作品文档面板。 */
export function WorkspaceSwitcher({
  works,
  currentWorkId,
  documentCount,
  bindingLocked,
  onBind,
  onCreate,
  onDelete,
  onOpen,
}: WorkspaceSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [menuState, setMenuState] = useState(INITIAL_WORK_MENU_STATE);
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const closeAll = (): void => {
    setOpen(false);
    setCreateOpen(false);
  };
  useBackLayer(open, closeAll, BACK_PRIORITY_MENU);

  const current = works.find((work) => work.id === currentWorkId) ?? null;

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: MouseEvent): void => {
      // 新建作品弹窗通过 portal 渲染在 root 之外，打开时不能因此关掉背后的下拉菜单。
      if (createOpen) return;
      // 删除确认等应用级弹窗也渲染在 root 之外；点弹窗不应关掉背后的作品菜单。
      if (event.target instanceof Element && event.target.closest('.dialog-backdrop') !== null) return;
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      // Escape 只关闭最顶层；弹窗自己的焦点层负责关闭弹窗。
      if (event.key === 'Escape' && !createOpen) setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, createOpen]);

  async function choose(workId: string | null): Promise<void> {
    if (busy || bindingLocked) return;
    setBusy(true);
    try {
      await onBind(workId);
      closeAll();
    } finally {
      setBusy(false);
    }
  }

  async function create(input: WorkCreateInput): Promise<void> {
    if (bindingLocked) {
      throw new Error('正在生成，请等本轮结束后再新建作品。');
    }
    await onCreate(input);
    setMenuState((previous) => resetWorkMenuPage(previous));
    closeAll();
  }

  async function remove(work: Work): Promise<void> {
    if (busy || bindingLocked) return;
    const confirmed = await appDialogs.confirm(workDeleteConfirmRequest(work));
    if (!confirmed) return;
    setBusy(true);
    try {
      await onDelete(work);
    } catch (error) {
      await appDialogs.alert({
        title: '删除作品失败',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(false);
    }
  }

  function toggleMenu(): void {
    if (open) {
      closeAll();
      return;
    }
    setMenuState((previous) => resetWorkMenuPage(previous));
    setOpen(true);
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
        onClick={toggleMenu}
      >
        <IconBook size={15} />
        <span className="work-switch__name">{current === null ? '未绑定作品' : current.title}</span>
        {current !== null && <span className="work-switch__count">{documentCount}</span>}
        <IconChevronDown size={13} className="work-switch__chevron" />
      </button>

      {open && (
        <WorkMenuPanel
          works={works}
          currentWorkId={currentWorkId}
          query={menuState.query}
          page={menuState.page}
          bindingLocked={bindingLocked}
          busy={busy}
          documentCount={documentCount}
          onQueryChange={(query) => setMenuState((previous) => changeWorkMenuQuery(previous, query))}
          onClearQuery={() => setMenuState((previous) => clearWorkMenuQuery(previous))}
          onPageChange={(page) => setMenuState((previous) => setWorkMenuPage(previous, page))}
          onChoose={(workId) => void choose(workId)}
          onCreateClick={() => {
            if (!bindingLocked && !busy) setCreateOpen(true);
          }}
          onRequestDelete={(work) => void remove(work)}
          onOpen={() => {
            closeAll();
            onOpen();
          }}
        />
      )}

      {open && createOpen && (
        <WorkCreateModal
          locked={bindingLocked}
          onCancel={() => setCreateOpen(false)}
          onCreate={create}
        />
      )}
    </div>
  );
}
