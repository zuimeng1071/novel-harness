import { memo, useId, useState } from 'react';
import { WRITING_TOOL_LABELS } from '../core/tools.js';
import { renderMarkdown } from './markdown.js';
import { authorFriendlyError, isUnboundWorkError } from './message-errors.js';
import type { ChatMessage } from '../core/types.js';
import { copyableTextOf, messageTextOf } from './message-copy.js';
import { MessageCopyButton } from './MessageCopyButton.js';
import {
  isTerminalToolState,
  layoutAssistantTurn,
  type AssistantTurnLayout,
  type ProcessGroupBlock,
  type ProcessMember,
  type ReplyBlock,
  type ToolPartInfo,
} from './message-layout.js';
import {
  IconAlert,
  IconArrowRight,
  IconBook,
  IconCheck,
  IconChevronDown,
  IconFileText,
  IconList,
  IconSpark,
  IconTarget,
} from './icons.js';

function formatValue(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function shorten(text: string, max = 1800): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max).join('')}\n……`;
}

function oneLine(text: string, max = 54): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(cleaned);
  return chars.length <= max ? cleaned : `${chars.slice(0, max).join('')}…`;
}

function isToolRefusal(info: ToolPartInfo): boolean {
  return (
    info.state === 'output-available' &&
    typeof info.output === 'string' &&
    info.output.startsWith('无法执行：')
  );
}

function toolOutcomeText(info: ToolPartInfo): string {
  let text = '';
  if (info.state === 'output-error') text = info.errorText || '执行失败';
  else if (info.state === 'output-denied') text = '已拒绝执行';
  else if (info.state === 'output-available') {
    text = typeof info.output === 'string' ? oneLine(info.output) : oneLine(formatValue(info.output));
  }
  return isUnboundWorkError(text) ? authorFriendlyError(text) : text;
}

function ToolStatusIcon({ info }: { info: ToolPartInfo }) {
  if (isToolRefusal(info)) {
    return <IconAlert size={14} className="tool-step__icon tool-step__icon--error" />;
  }
  if (info.state === 'output-available') {
    return <IconCheck size={14} className="tool-step__icon tool-step__icon--ok" />;
  }
  if (info.state === 'output-error' || info.state === 'output-denied') {
    return <IconAlert size={14} className="tool-step__icon tool-step__icon--error" />;
  }
  return <span className="spinner spinner--small" aria-hidden="true" />;
}

function ToolStep({ info, onOpenWorkspace }: { info: ToolPartInfo; onOpenWorkspace?: () => void }) {
  const label = WRITING_TOOL_LABELS[info.name] ?? info.name;
  const refused = isToolRefusal(info);
  const rawDetail =
    info.state === 'output-error' || info.state === 'output-denied'
      ? info.errorText || '工具执行失败'
      : typeof info.output === 'string'
        ? info.output
        : info.output === undefined
          ? ''
          : formatValue(info.output);
  const unbound = isUnboundWorkError(rawDetail) || isUnboundWorkError(info.errorText);
  const isError = info.state === 'output-error' || info.state === 'output-denied' || refused || unbound;
  const outcome = toolOutcomeText(info);
  const statusWord = unbound
    ? '需要绑定作品'
    : refused
      ? '未执行'
      : info.state === 'output-available'
        ? '完成'
        : isError
          ? '失败'
          : '进行中';
  return (
    <details className={`tool-step${isError ? ' tool-step--error' : ''}`}>
      <summary>
        <ToolStatusIcon info={info} />
        <span className="tool-step__label">{label}</span>
        <span className="tool-step__status">{statusWord}</span>
        {outcome !== '' && <span className="tool-step__outcome">{outcome}</span>}
        <IconChevronDown size={14} className="tool-step__chevron" />
      </summary>
      <div className="tool-step__body">
        <div className="tool-step__name">工具：<code>{info.name}</code></div>
        {info.input !== undefined && (
          <div>
            <span className="tool-step__caption">参数</span>
            <pre>{shorten(formatValue(info.input), 900)}</pre>
          </div>
        )}
        {isError ? (
          <div>
            <span className="tool-step__caption">错误</span>
            <pre>{unbound ? authorFriendlyError(rawDetail) : rawDetail || info.errorText || '工具执行失败'}</pre>
          </div>
        ) : (
          info.output !== undefined && (
            <div>
              <span className="tool-step__caption">结果</span>
              <pre>{shorten(formatValue(info.output))}</pre>
            </div>
          )
        )}
        {unbound && onOpenWorkspace !== undefined && (
          <button type="button" className="tool-step__cta" onClick={onOpenWorkspace}>
            去绑定作品
          </button>
        )}
      </div>
    </details>
  );
}

function ProcessRow({ member, onOpenWorkspace }: { member: ProcessMember; onOpenWorkspace?: () => void }) {
  if (member.kind === 'tool') {
    return <ToolStep info={member.info} onOpenWorkspace={onOpenWorkspace} />;
  }
  const chars = Array.from(member.text).length;
  return (
    <details className="process-row process-row--reasoning">
      <summary>
        <IconSpark size={14} className="process-row__icon" />
        <span className="process-row__title">思考</span>
        <span className="process-row__meta">{chars.toLocaleString()} 字</span>
        <span className="process-row__preview">{oneLine(member.text, 48)}</span>
        <IconChevronDown size={14} className="process-row__chevron" />
      </summary>
      <div className="process-row__body process-row__body--thought">{member.text}</div>
    </details>
  );
}

function ProcessGroup({ group, onOpenWorkspace }: { group: ProcessGroupBlock; onOpenWorkspace?: () => void }) {
  return (
    <details className="process-group" data-running={group.closed ? undefined : 'true'}>
      <summary>
        {group.closed ? (
          <IconList size={14} className="process-group__icon" />
        ) : (
          <span className="process-group__live" aria-hidden="true">
            <span className="spinner spinner--small" />
          </span>
        )}
        <span className="process-group__title">{group.activity.title}</span>
        <IconChevronDown size={14} className="process-group__chevron" />
      </summary>
      <div className="process-group__body">
        {group.members.map((member) => (
          <ProcessRow member={member} key={member.key} onOpenWorkspace={onOpenWorkspace} />
        ))}
      </div>
    </details>
  );
}

function ReplyBlockView({ block }: { block: ReplyBlock }) {
  return (
    <div className="turn-reply">
      <div className="markdown-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(block.text) }} />
    </div>
  );
}

function describeActiveStage(layout: AssistantTurnLayout, runStatus: string | null): string {
  if (runStatus !== null && runStatus !== '') return runStatus;
  let activeTool: ToolPartInfo | null = null;
  for (const block of layout.blocks) {
    if (block.kind !== 'process') continue;
    for (const member of block.members) {
      if (member.kind === 'tool' && !isTerminalToolState(member.info.state)) activeTool = member.info;
    }
  }
  if (activeTool !== null) return `正在执行「${WRITING_TOOL_LABELS[activeTool.name] ?? activeTool.name}」…`;
  const last = layout.blocks[layout.blocks.length - 1];
  if (last?.kind === 'reply') return '正在写回复…';
  const lastGroup = layout.groups[layout.groups.length - 1];
  if (lastGroup !== undefined && !lastGroup.closed) {
    const lastMember = lastGroup.members[lastGroup.members.length - 1];
    if (lastMember?.kind === 'reasoning') return '正在思考…';
    return '步骤完成，继续生成…';
  }
  if (layout.groups.length > 0) return '步骤完成，继续生成…';
  return '正在连接模型…';
}

function latestSavedWrite(layout: AssistantTurnLayout): ToolPartInfo | null {
  let latest: ToolPartInfo | null = null;
  for (const group of layout.groups) {
    for (const member of group.members) {
      if (member.kind !== 'tool') continue;
      if (member.info.state !== 'output-available') continue;
      if (member.info.name === 'write_chapter' || member.info.name === 'write_document') {
        latest = member.info;
      }
    }
  }
  return latest;
}

function ArtifactStrip({ info, onOpenWorkspace }: { info: ToolPartInfo; onOpenWorkspace: () => void }) {
  return (
    <button type="button" className="artifact-strip" onClick={onOpenWorkspace}>
      <span className="artifact-strip__main">
        <IconBook size={16} />
        已保存到作品
      </span>
      <span className="artifact-strip__detail">{toolOutcomeText(info)}</span>
      <IconArrowRight size={15} className="artifact-strip__arrow" />
    </button>
  );
}

function TurnNotices({
  status,
  error,
  retries,
  hasContent,
}: {
  status: 'done' | 'interrupted' | 'error' | undefined;
  error: string | undefined;
  retries: number;
  hasContent: boolean;
}) {
  return (
    <>
      {!hasContent && <div className="message__note">这次回复没有内容。</div>}
      {status === 'interrupted' && <div className="message__note">已停止，保留了已经生成的部分。</div>}
      {status === 'error' && (
        <div className="message__note message__note--error">
          这次回复没有完整结束{error ? `：${error}` : '。'}
        </div>
      )}
      {retries > 0 && (
        <div className="message__note">
          {status === 'error'
            ? `请求在输出前自动重试 ${retries} 次后仍未成功。`
            : `请求在输出前自动重试 ${retries} 次后成功。`}
        </div>
      )}
    </>
  );
}

interface AssistantCardProps {
  message: ChatMessage;
  streaming: boolean;
  runStatus: string | null;
  onOpenWorkspace?: () => void;
}

function AssistantCard({ message, streaming, runStatus, onOpenWorkspace }: AssistantCardProps) {
  const layout = layoutAssistantTurn(message.parts, { streaming });
  const metadata = message.metadata;
  const status = metadata?.status;
  const retries = metadata?.retries ?? 0;
  const foldable = !streaming && layout.groups.length > 0 && (status === undefined || status === 'done');
  const turnKey = `${message.id}:${streaming ? 'streaming' : status ?? 'done'}`;
  const [openState, setOpenState] = useState<{ key: string; open: boolean } | null>(null);
  const processesOpen = openState !== null && openState.key === turnKey ? openState.open : !foldable;
  const toggleProcesses = (): void => {
    setOpenState({ key: turnKey, open: !processesOpen });
  };
  const blocks =
    foldable && !processesOpen
      ? layout.blocks.filter((block): block is ReplyBlock => block.kind === 'reply')
      : layout.blocks;
  const activeStage = streaming ? describeActiveStage(layout, runStatus) : '';
  const latestWrite = latestSavedWrite(layout);
  const copyText = layout.replies.join('\n\n').trim();
  const stepLabel = layout.steps > 1 ? `已完成 · ${layout.steps} 步` : '已完成';
  const blocksId = useId();

  return (
    <div className="message message--assistant">
      <div className={`assistant-card${streaming ? ' assistant-card--streaming' : ''}`}>
        {foldable && (
          <button
            type="button"
            className="turn-process"
            aria-expanded={processesOpen}
            aria-controls={blocksId}
            onClick={toggleProcesses}
          >
            <span className="turn-process__label">{stepLabel}</span>
            <IconChevronDown size={14} className="turn-process__chevron" />
          </button>
        )}

        <div id={blocksId} className="turn-blocks">
          {blocks.map((block) =>
            block.kind === 'process' ? (
              <ProcessGroup group={block} key={block.key} onOpenWorkspace={onOpenWorkspace} />
            ) : (
              <ReplyBlockView block={block} key={block.key} />
            ),
          )}
        </div>

        {streaming && (
          <div className="run-status" role="status">
            <span className="spinner spinner--small" aria-hidden="true" />
            <span>{activeStage}</span>
          </div>
        )}

        {latestWrite !== null && onOpenWorkspace !== undefined && (
          <ArtifactStrip info={latestWrite} onOpenWorkspace={onOpenWorkspace} />
        )}

        {copyText !== '' && !streaming && (
          <div className="message__actions">
            <MessageCopyButton text={copyText} />
          </div>
        )}

        {!streaming && (
          <TurnNotices
            status={status}
            error={metadata?.error}
            retries={retries}
            hasContent={layout.blocks.length > 0}
          />
        )}
      </div>
    </div>
  );
}

function GoalRoundTrigger({ message }: { message: ChatMessage }) {
  const round = message.metadata?.goalRound ?? 0;
  const maxRounds = message.metadata?.goalRoundMax;
  const rawPrompt = messageTextOf(message);
  return (
    <div className="message message--turn-trigger">
      <details className="turn-trigger">
        <summary>
          <IconTarget size={14} className="turn-trigger__icon" />
          <span className="turn-trigger__title">继续执行目标</span>
          <span className="turn-trigger__meta">
            第 {round}
            {maxRounds === undefined ? '' : `/${maxRounds}`} 轮
          </span>
          <IconChevronDown size={14} className="turn-trigger__chevron" />
        </summary>
        <div className="turn-trigger__body">
          <p className="turn-trigger__explanation">这条通知触发了本轮回复。</p>
          {rawPrompt !== '' && <pre className="turn-trigger__prompt">{rawPrompt}</pre>}
        </div>
      </details>
    </div>
  );
}

function textOfUserMessage(message: ChatMessage): string {
  if (typeof message.metadata?.displayText === 'string' && message.metadata.displayText.trim() !== '') {
    return message.metadata.displayText.trim();
  }
  return messageTextOf(message);
}

export interface MessageViewProps {
  message: ChatMessage;
  streaming?: boolean;
  runStatus?: string | null;
  onOpenWorkspace?: () => void;
}

function MessageViewImpl({ message, streaming = false, runStatus = null, onOpenWorkspace }: MessageViewProps) {
  if (message.role === 'user') {
    if (message.metadata?.goalRound !== undefined) {
      return <GoalRoundTrigger message={message} />;
    }
    const copyText = copyableTextOf(message);
    const attachments = message.metadata?.attachments ?? [];
    const body = textOfUserMessage(message);
    return (
      <div className="message message--user">
        {body !== '' && <div className="message__bubble">{body}</div>}
        {attachments.length > 0 && (
          <div className="message__attachments" aria-label="消息附件">
            {attachments.map((attachment) => (
              <span
                className="attachment-chip"
                key={attachment.id}
                title={`${attachment.name} · ${attachment.chars.toLocaleString()} 字`}
              >
                <IconFileText size={12} />
                <span className="attachment-chip__name">{attachment.name}</span>
                <span className="attachment-chip__meta">{attachment.chars.toLocaleString()} 字</span>
              </span>
            ))}
          </div>
        )}
        {copyText !== '' && (
          <div className="message__actions">
            <MessageCopyButton text={copyText} />
          </div>
        )}
      </div>
    );
  }

  if (message.metadata?.compactionNotice === true || message.metadata?.commandNotice === true) {
    return (
      <div
        className={`compaction-notice${message.metadata?.commandNotice === true ? ' command-notice' : ''}`}
        role="status"
      >
        <IconList size={14} />
        <span>{textOfUserMessage(message)}</span>
      </div>
    );
  }

  return (
    <AssistantCard
      message={message}
      streaming={streaming}
      runStatus={runStatus}
      onOpenWorkspace={onOpenWorkspace}
    />
  );
}

export const MessageView = memo(
  MessageViewImpl,
  (previous, next) =>
    previous.message === next.message &&
    previous.streaming === next.streaming &&
    previous.runStatus === next.runStatus,
);
