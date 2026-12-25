import { useEffect, useState, type ReactNode } from 'react';
import type { HarnessRepository } from '../core/repository.js';
import type { ModelSettings, Session, Work } from '../core/types.js';
import { sessionModeTitle } from '../store/memory.js';
import {
  groupSessionsByWork,
  normalizeSessionQuery,
  searchSessions,
  sessionGroupKey,
} from './session-list.js';
import { toggledSetMember, withoutSetMember } from './collection-utils.js';
import { useSessionContentSearch } from './use-session-search.js';
import {
  IconChevronDown,
  IconClose,
  IconEdit,
  IconMoon,
  IconPlus,
  IconSearch,
  IconSettings,
  IconSun,
} from './icons.js';
import { BACK_PRIORITY_SIDEBAR, useBackLayer } from './back-navigation.js';
import type { ThemeMode } from './theme.js';
import type { SessionIndicator } from './session-run-coordinator.js';

interface SidebarProps {
  sessions: Session[];
  works: Work[];
  repo: HarnessRepository | null;
  currentId: string | null;
  settings: ModelSettings | null;
  configured?: boolean;
  connectionName?: string | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
  open: boolean;
  onClose: () => void;
  onNew: () => void;
  onSelect: (id: string) => void;
  onRename: (session: Session) => void;
  onDelete: (session: Session) => void;
  onOpenSettings: () => void;
  indicators?: Readonly<Record<string, SessionIndicator | null>>;
}

const INDICATOR_LABELS: Record<SessionIndicator, string> = {
  running: '运行中',
  'done-unread': '已完成，未读',
  'failed-unread': '运行失败，未读',
};

export function Sidebar({
  sessions,
  works,
  repo,
  currentId,
  settings,
  configured = true,
  connectionName = null,
  theme,
  onToggleTheme,
  open,
  onClose,
  onNew,
  onSelect,
  onRename,
  onDelete,
  onOpenSettings,
  indicators = {},
}: SidebarProps) {
  const [query, setQuery] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(new Set());
  useBackLayer(open, onClose, BACK_PRIORITY_SIDEBAR);
  const {
    contentBySession,
    searching: searchingContent,
    failed: contentSearchFailed,
  } = useSessionContentSearch(query, sessions, repo);

  const normalizedQuery = normalizeSessionQuery(query);
  const isSearching = normalizedQuery !== '';
  const groups = groupSessionsByWork(sessions, works);
  const results = searchSessions({ sessions, works, query, contentBySession });
  const currentSession = currentId === null ? undefined : sessions.find((session) => session.id === currentId);
  const currentGroupKey = currentSession === undefined ? null : sessionGroupKey(currentSession, works);

  // 当前会话所在分组若被折叠，打开该会话时自动展开，避免“选中了却看不到它在哪”。
  useEffect(() => {
    if (currentGroupKey === null) return;
    setCollapsedGroups((previous) => withoutSetMember(previous, currentGroupKey));
  }, [currentId, currentGroupKey]);

  function toggleGroup(key: string): void {
    setCollapsedGroups((previous) => toggledSetMember(previous, key));
  }

  function selectSession(session: Session): void {
    setQuery('');
    setCollapsedGroups((previous) => withoutSetMember(previous, sessionGroupKey(session, works)));
    onSelect(session.id);
    onClose();
  }

  function startNewSession(): void {
    setQuery('');
    onNew();
  }

  function renderSessionItem(
    session: Session,
    extra?: { snippet?: string | null; workLabel?: string | null },
  ): ReactNode {
    const active = session.id === currentId;
    const indicator = indicators[session.id] ?? null;
    return (
      <div
        key={session.id}
        className={`session-item${active ? ' session-item--active' : ''}`}
        onClick={() => selectSession(session)}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter') selectSession(session);
        }}
      >
        <span className="session-item__mode">{sessionModeTitle(session.mode)}</span>
        {indicator !== null && (
          <span
            className={`session-item__status session-item__status--${indicator}`}
            role="img"
            aria-label={INDICATOR_LABELS[indicator]}
            title={INDICATOR_LABELS[indicator]}
          />
        )}
        <span className="session-item__body">
          <span className="session-item__title" title={session.title}>
            {session.title}
          </span>
          {extra?.snippet !== null && extra?.snippet !== undefined && (
            <span className="session-item__snippet">{extra.snippet}</span>
          )}
          {extra?.workLabel !== null && extra?.workLabel !== undefined && (
            <span className="session-item__work">{extra.workLabel}</span>
          )}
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
  }

  return (
    <>
      {open && <div className="sidebar-backdrop" onClick={onClose} role="presentation" />}
      <aside
        className={`sidebar${open ? ' sidebar--open' : ''}`}
        onKeyDown={(event) => {
          // 焦点在侧栏任意位置时，Esc 先清空搜索；没在搜索时交给外层关闭侧栏。
          if (event.key === 'Escape' && query !== '') {
            event.preventDefault();
            event.stopPropagation();
            setQuery('');
          }
        }}
      >
        <div className="sidebar__brand">
          <div className="sidebar__mark">N</div>
          <div>
            <div className="sidebar__name">Novel Harness</div>
            <div className="sidebar__sub">小说写作 harness</div>
          </div>
          <button
            type="button"
            className="sidebar__theme-toggle"
            aria-label={theme === 'dark' ? '切换到亮色模式' : '切换到暗色模式'}
            title={theme === 'dark' ? '切换到亮色模式' : '切换到暗色模式'}
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? <IconSun size={17} /> : <IconMoon size={17} />}
          </button>
        </div>
        <button type="button" className="sidebar__new" onClick={startNewSession}>
          <span className="sidebar__plus"><IconPlus size={15} /></span>
          新建会话
        </button>
        <div className="session-search">
          <IconSearch size={14} className="session-search__icon" />
          <input
            type="search"
            className="session-search__input"
            value={query}
            placeholder="搜索会话、作品或消息"
            aria-label="搜索会话"
            onChange={(event) => setQuery(event.target.value)}
          />
          {query !== '' && (
            <button
              type="button"
              className="session-search__clear"
              aria-label="清空搜索"
              title="清空搜索（Esc）"
              onClick={() => setQuery('')}
            >
              <IconClose size={12} />
            </button>
          )}
        </div>
        <div className="sidebar__section-title">会话{isSearching ? ' · 搜索' : ''}</div>
        <nav className="session-list" aria-label="会话列表">
          {sessions.length === 0 && !isSearching && <div className="session-list__empty">还没有会话</div>}
          {isSearching && (
            <>
              <div className="session-list__summary" role="status">
                找到 {results.length} 个会话
                {searchingContent ? ' · 正在搜索消息内容…' : ''}
                {contentSearchFailed ? ' · 部分会话消息读取失败，结果可能不全' : ''}
              </div>
              {results.length === 0 && !searchingContent && (
                <div className="session-list__empty">
                  没有匹配的会话
                  <span className="session-list__empty-hint">试试会话标题、作品名或消息内容</span>
                </div>
              )}
              {results.map((result) =>
                renderSessionItem(result.session, {
                  snippet: result.snippet,
                  workLabel: `作品：${result.workTitle ?? '未绑定作品'}`,
                }),
              )}
            </>
          )}
          {!isSearching &&
            groups.map((group) => {
              const collapsed = collapsedGroups.has(group.key);
              return (
                <section className="session-group" key={group.key}>
                  <button
                    type="button"
                    className="session-group__head"
                    aria-expanded={!collapsed}
                    onClick={() => toggleGroup(group.key)}
                  >
                    <IconChevronDown
                      size={13}
                      className={`session-group__chevron${collapsed ? '' : ' session-group__chevron--open'}`}
                    />
                    <span className="session-group__title" title={group.title}>
                      {group.title}
                    </span>
                    <span className="session-group__count">{group.sessions.length}</span>
                  </button>
                  {!collapsed && (
                    <div className="session-group__items">
                      {group.sessions.map((session) => renderSessionItem(session))}
                    </div>
                  )}
                </section>
              );
            })}
        </nav>
        <div className="sidebar__footer">
          <button
            type="button"
            className="model-button"
            data-guide-anchor="model"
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
