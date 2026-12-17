import type { ModelSettings, Session } from '../core/types.js';
import { sessionModeTitle } from '../store/memory.js';
import { IconClose, IconEdit, IconPlus, IconSettings } from './icons.js';
import { BACK_PRIORITY_SIDEBAR, useBackLayer } from './back-navigation.js';

interface SidebarProps {
  sessions: Session[];
  currentId: string | null;
  settings: ModelSettings | null;
  configured?: boolean;
  connectionName?: string | null;
  open: boolean;
  onClose: () => void;
  onNew: () => void;
  onSelect: (id: string) => void;
  onRename: (session: Session) => void;
  onDelete: (session: Session) => void;
  onOpenSettings: () => void;
}

export function Sidebar({
  sessions,
  currentId,
  settings,
  configured = true,
  connectionName = null,
  open,
  onClose,
  onNew,
  onSelect,
  onRename,
  onDelete,
  onOpenSettings,
}: SidebarProps) {
  useBackLayer(open, onClose, BACK_PRIORITY_SIDEBAR);
  return (
    <>
      {open && <div className="sidebar-backdrop" onClick={onClose} role="presentation" />}
      <aside className={`sidebar${open ? ' sidebar--open' : ''}`}>
        <div className="sidebar__brand">
          <div className="sidebar__mark">N</div>
          <div>
            <div className="sidebar__name">Novel Harness</div>
            <div className="sidebar__sub">小说写作 harness</div>
          </div>
        </div>
        <button type="button" className="sidebar__new" onClick={onNew}>
          <span className="sidebar__plus"><IconPlus size={15} /></span>
          新建会话
        </button>
        <div className="sidebar__section-title">会话</div>
        <nav className="session-list" aria-label="会话列表">
          {sessions.length === 0 && <div className="session-list__empty">还没有会话</div>}
          {sessions.map((session) => {
            const active = session.id === currentId;
            return (
              <div
                key={session.id}
                className={`session-item${active ? ' session-item--active' : ''}`}
                onClick={() => {
                  onSelect(session.id);
                  onClose();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    onSelect(session.id);
                    onClose();
                  }
                }}
              >
                <span className="session-item__mode">{sessionModeTitle(session.mode)}</span>
                <span className="session-item__title" title={session.title}>
                  {session.title}
                </span>
                <span className="session-item__actions">
                  <button
                    type="button"
                    className="icon-button"
                    title="重命名"
                    aria-label={`重命名 ${session.title}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onRename(session);
                    }}
                  >
                    <IconEdit size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    title="删除会话"
                    aria-label={`删除 ${session.title}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onDelete(session);
                    }}
                  >
                    <IconClose size={14} />
                  </button>
                </span>
              </div>
            );
          })}
        </nav>
        <div className="sidebar__footer">
          <button
            type="button"
            className="model-button"
            onClick={onOpenSettings}
            aria-label={`配置模型与参数${connectionName ? `，当前连接 ${connectionName}` : ''}`}
          >
            <span className={`model-button__dot${settings === null || !configured ? ' model-button__dot--unset' : ''}`} aria-hidden="true" />
            <span className="model-button__text">
              <span className="model-button__label">{connectionName ?? '模型设置'}</span>
              <span className="model-button__value">{settings?.model || '未配置模型'}</span>
            </span>
            <span className="model-button__gear" aria-hidden="true"><IconSettings size={17} /></span>
          </button>
        </div>
      </aside>
    </>
  );
}
