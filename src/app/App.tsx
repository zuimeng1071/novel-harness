import { MODE_OPTIONS } from '../core/modes.js';
import { Chat } from './Chat.js';
import { EnumSelect } from './Select.js';
import { SettingsDialog } from './SettingsDialog.js';
import { Sidebar } from './Sidebar.js';
import { Welcome } from './Welcome.js';
import { WorkspacePanel } from './WorkspacePanel.js';
import { WorkspaceSwitcher } from './WorkspaceSwitcher.js';
import { useHarness } from './useHarness.js';
import { IconMenu } from './icons.js';

export function App() {
  const h = useHarness();
  const session = h.currentSession;

  return (
    <div className="app-shell">
      <Sidebar
        sessions={h.sessions}
        works={h.works}
        repo={h.repo}
        currentId={session?.id ?? null}
        settings={h.settings}
        configured={!h.needsModelConfig}
        connectionName={h.activeConnectionName}
        open={h.sidebarOpen}
        onClose={() => h.setSidebarOpen(false)}
        onNew={() => void h.newSession()}
        onSelect={(id) => void h.selectSession(id)}
        onRename={(item) => void h.renameSession(item)}
        onDelete={(item) => void h.deleteSession(item)}
        onOpenSettings={() => h.setSettingsOpen(true)}
      />

      <div className="app-main">
        {!h.ready || session === null ? (
          <div className="boot">
            <div className="boot__mark">N</div>
            <p>{h.error ?? '正在打开你的书桌…'}</p>
          </div>
        ) : (
          <>
            <header className="topbar">
              <button
                type="button"
                className="topbar__menu"
                aria-label="打开会话列表"
                onClick={() => h.setSidebarOpen(true)}
              >
                <IconMenu size={20} />
              </button>
              <div className="topbar__title-wrap">
                <h1 className="topbar__title" title={session.title}>
                  {session.title}
                </h1>
                <span className="topbar__meta">{h.messageCount} 条消息</span>
              </div>
              <div className="topbar__actions">
                <EnumSelect
                  label="创作模式"
                  className="topbar-mode"
                  value={session.mode}
                  options={MODE_OPTIONS}
                  onChange={(value) => void h.updateMode(value)}
                />
                <WorkspaceSwitcher
                  works={h.works}
                  currentWorkId={session.workspaceId}
                  documentCount={h.documents.length}
                  bindingLocked={h.running}
                  onBind={h.bindWork}
                  onCreate={h.createWork}
                  onOpen={() => h.setWorkspaceOpen(true)}
                />
              </div>
            </header>

            <Chat
              key={session.id}
              sessionId={session.id}
              messages={h.messages}
              liveMessage={h.liveMessage}
              running={h.running}
              error={h.error}
              onSend={(text, attachments, onAccepted) => h.sendMessage(text, attachments, onAccepted)}
              onStop={h.stop}
              focusSignal={h.focusSignal}
              runStatus={h.runStatus}
              canRetry={h.canRetry}
              onRetry={() => void h.retryLast()}
              onOpenWorkspace={() => h.setWorkspaceOpen(true)}
              usageSummary={h.usageSummary}
              needsModelConfig={h.needsModelConfig}
              onOpenSettings={() => h.setSettingsOpen(true)}
              goal={session.goal ?? null}
              goalArmed={h.goalArmed}
              planMode={session.planMode === true}
              planReview={session.planReview ?? null}
              todos={session.todos ?? []}
              onGoalAction={(action) => void h.sendMessage(`/goal ${action}`)}
              onExitPlan={h.exitPlanMode}
              onApprovePlan={h.approvePlan}
              repo={h.repo}
              mode={session.mode}
              hasOlderMessages={h.hasOlderMessages}
              loadingOlder={h.loadingOlder}
              olderLoadError={h.olderLoadError}
              onLoadOlder={h.loadOlderMessages}
              emptyContent={<Welcome onPickMode={(mode) => void h.chooseMode(mode)} />}
            />

            {h.repo !== null && (
              <WorkspacePanel
                open={h.workspaceOpen}
                workspaceId={session.workspaceId}
                workTitle={h.works.find((work) => work.id === session.workspaceId)?.title ?? ''}
                documents={h.documents}
                repo={h.repo}
                session={session}
                onSessionUpdated={h.refreshCurrentSession}
                onClose={() => h.setWorkspaceOpen(false)}
                onChanged={h.handleDocumentsChanged}
              />
            )}
          </>
        )}
      </div>

      <SettingsDialog
        open={h.settingsOpen}
        catalog={h.catalog}
        preferences={h.preferences}
        repo={h.repo}
        onClose={() => h.setSettingsOpen(false)}
        onSave={h.saveSettings}
      />
    </div>
  );
}
