import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MODE_OPTIONS } from '../core/modes.js';
import { Chat } from './Chat.js';
import { EnumSelect } from './Select.js';
import { FirstRunGuide } from './FirstRunGuide.js';
import { DialogHost } from './dialogs.js';
import { SettingsDialog } from './SettingsDialog.js';
import { Sidebar } from './Sidebar.js';
import { Welcome } from './Welcome.js';
import { WorkspacePanel } from './WorkspacePanel.js';
import { WorkspaceSwitcher } from './WorkspaceSwitcher.js';
import { createGuideController, isBlankHomeSession, replayGuide } from './guide-state.js';
import { useHarness } from './useHarness.js';
import { themeController } from './theme.js';
import { IconMenu } from './icons.js';
import { AndroidBackgroundSettings } from './AndroidBackgroundSettings.js';
import './guide.css';

export function App() {
  const h = useHarness();
  const session = h.currentSession;
  const [guide] = useState(() => createGuideController());
  const guideState = useSyncExternalStore(guide.subscribe, guide.getSnapshot, guide.getSnapshot);
  const theme = useSyncExternalStore(themeController.subscribe, themeController.getSnapshot, themeController.getSnapshot);
  const guideStartPendingRef = useRef(false);
  const sessionUsable = h.ready && h.repo !== null && session !== null;

  useEffect(() => {
    if (!sessionUsable) return;
    guide.maybeAutoStart(true, true);
  }, [guide, sessionUsable]);

  function handleStartGuide(): void {
    if (guideStartPendingRef.current) return;
    guideStartPendingRef.current = true;
    h.setSettingsOpen(false);
    h.setSidebarOpen(false);
    void replayGuide(guide, {
      isBlankHome: () =>
        isBlankHomeSession({
          ready: h.ready,
          currentSession: h.currentSession,
          messages: h.messages,
          messageCount: h.messageCount,
          liveMessage: h.liveMessage,
          running: h.running,
        }),
      openBlankHome: () => h.newSession(),
    })
      .catch(() => {
        // 新建空白会话失败时仍在当前会话展示引导，入口不应毫无反馈。
        guide.replay();
      })
      .finally(() => {
        guideStartPendingRef.current = false;
      });
  }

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
        theme={theme}
        onToggleTheme={themeController.toggle}
        open={h.sidebarOpen}
        onClose={() => h.setSidebarOpen(false)}
        onNew={() => void h.newSession()}
        onSelect={(id) => void h.selectSession(id)}
        onRename={(item) => void h.renameSession(item)}
        onDelete={(item) => void h.deleteSession(item)}
        onOpenSettings={() => h.setSettingsOpen(true)}
        indicators={h.sessionIndicators}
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
                data-guide-anchor="sessions"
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
                <div className="guide-anchor guide-anchor--mode" data-guide-anchor="mode">
                  <EnumSelect
                    label="创作模式"
                    className="topbar-mode"
                    value={session.mode}
                    options={MODE_OPTIONS}
                    onChange={(value) => void h.updateMode(value)}
                  />
                </div>
                <div className="guide-anchor guide-anchor--work" data-guide-anchor="work">
                  <WorkspaceSwitcher
                    works={h.works}
                    currentWorkId={session.workspaceId}
                    documentCount={h.documents.length}
                    bindingLocked={h.running}
                    onBind={h.bindWork}
                    onCreate={h.createWork}
                    onDelete={h.deleteWork}
                    onOpen={() => h.setWorkspaceOpen(true)}
                  />
                </div>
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
              interrupted={h.interrupted}
              onContinue={() => void h.continueInterrupted()}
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
                onRefresh={h.refreshWorkspaceData}
                refreshTick={h.workspaceRefreshTick}
              />
            )}
          </>
        )}
      </div>

      <SettingsDialog
        open={h.settingsOpen}
        catalog={h.catalog}
        preferences={h.preferences}
        promptOverrides={h.promptOverrides}
        mcpSettings={h.mcpSettings}
        repo={h.repo}
        onClose={() => h.setSettingsOpen(false)}
        onSave={h.saveSettings}
        onStartGuide={handleStartGuide}
        pluginSettings={h.pluginSettings}
        androidBackground={
          h.background.supported ? (
            <AndroidBackgroundSettings
              status={h.background.status}
              onRefresh={h.background.refresh}
              onRequestNotifications={h.background.requestNotifications}
              onRequestBatteryExemption={h.background.requestBatteryExemption}
              onOpenBatterySettings={h.background.openBatterySettings}
            />
          ) : undefined
        }
      />
      {guideState.phase === 'active' && (
        <FirstRunGuide
          key={guideState.activation}
          step={guideState.step}
          onNext={guide.next}
          onSkip={guide.skip}
          onStepChange={guide.goToStep}
        />
      )}
      <DialogHost />
    </div>
  );
}
