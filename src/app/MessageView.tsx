import { WRITING_TOOL_LABELS } from '../core/tools.js';
import { renderMarkdown } from './markdown.js';
import type { ChatMessage } from '../core/types.js';
import { copyableTextOf, messageTextOf } from './message-copy.js';
import { MessageCopyButton } from './MessageCopyButton.js';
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

interface ToolPartInfo {
  name: string;
  state: string;
  input: unknown;
  output: unknown;
  errorText: string;
}

function readToolPart(part: unknown): ToolPartInfo | null {
  if (part === null || typeof part !== 'object') return null;
  const raw = part as {
    type?: unknown;
    toolName?: unknown;
    state?: unknown;
    input?: unknown;
    output?: unknown;
    errorText?: unknown;
  };
  if (typeof raw.type !== 'string') return null;
  let name: string | null = null;
  if (raw.type === 'dynamic-tool' && typeof raw.toolName === 'string') name = raw.toolName;
  else if (raw.type.startsWith('tool-')) name = raw.type.slice('tool-'.length);
  if (name === null) return null;
  return {
    name,
    state: typeof raw.state === 'string' ? raw.state : 'input-available',
    input: raw.input,
    output: raw.output,
    errorText: typeof raw.errorText === 'string' ? raw.errorText : '',
  };
}

function isTerminalTool(state: string): boolean {
  return state === 'output-available' || state === 'output-error' || state === 'output-denied';
}

function isToolRefusal(info: ToolPartInfo): boolean {
  return (
    info.state === 'output-available' &&
    typeof info.output === 'string' &&
    info.output.startsWith('无法执行：')
  );
}

function toolOutcomeText(info: ToolPartInfo): string {
  if (info.state === 'output-error') return info.errorText || '执行失败';
  if (info.state === 'output-denied') return '已拒绝执行';
  if (info.state === 'output-available') {
    return typeof info.output === 'string' ? oneLine(info.output) : oneLine(formatValue(info.output));
  }
  return '';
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

function ToolStep({ info }: { info: ToolPartInfo }) {
  const label = WRITING_TOOL_LABELS[info.name] ?? info.name;
  const refused = isToolRefusal(info);
  const isError = info.state === 'output-error' || info.state === 'output-denied' || refused;
  const outcome = toolOutcomeText(info);
  const statusWord = refused ? '未执行' : info.state === 'output-available' ? '完成' : isError ? '失败' : '进行中';
  return (
    <details
      className={`tool-step${isError ? ' tool-step--error' : ''}`}
      open={!isTerminalTool(info.state)}
    >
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
            <pre>{info.errorText || '工具执行失败'}</pre>
          </div>
        ) : (
          info.output !== undefined && (
            <div>
              <span className="tool-step__caption">结果</span>
              <pre>{shorten(formatValue(info.output))}</pre>
            </div>
          )
        )}
      </div>
    </details>
  );
}

interface ProcessEntry {
  kind: 'reasoning' | 'tool';
  text?: string;
  info?: ToolPartInfo;
}

function collectParts(message: ChatMessage): { entries: ProcessEntry[]; text: string } {
  const entries: ProcessEntry[] = [];
  const texts: string[] = [];
  for (const part of message.parts ?? []) {
    const raw = part as { type?: string; text?: string };
    if (raw.type === 'text' && typeof raw.text === 'string') {
      texts.push(raw.text);
      continue;
    }
    if (raw.type === 'reasoning' && typeof raw.text === 'string') {
      entries.push({ kind: 'reasoning', text: raw.text });
      continue;
    }
    const info = readToolPart(part);
    if (info !== null) entries.push({ kind: 'tool', info });
  }
  return { entries, text: texts.join('\n\n').trim() };
}

function describeStage(entries: readonly ProcessEntry[], hasText: boolean, statusOverride: string | null): string {
  if (statusOverride !== null && statusOverride !== '') return statusOverride;
  const active = entries.find((entry) => entry.kind === 'tool' && entry.info !== undefined && !isTerminalTool(entry.info.state));
  if (active?.info !== undefined) {
    return `正在执行「${WRITING_TOOL_LABELS[active.info.name] ?? active.info.name}」…`;
  }
  if (hasText) return '正在写回复…';
  const last = entries[entries.length - 1];
  if (last?.kind === 'tool' && last.info?.state === 'output-available') return '步骤完成，继续生成…';
  if (entries.some((entry) => entry.kind === 'reasoning')) return '正在思考…';
  return '正在连接模型…';
}

function ProcessBlock({
  entries,
  hasText,
  streaming,
  retries,
}: {
  entries: readonly ProcessEntry[];
  hasText: boolean;
  streaming: boolean;
  retries: number;
}) {
  return (
    <details className="process-block" open={streaming}>
      <summary>
        <IconList size={15} className="process-block__icon" />
        <span className="process-block__title">执行过程</span>
        <span className="process-block__meta">
          {entries.length} 步{retries > 0 ? ` · 自动重试 ${retries} 次` : ''}
        </span>
        <IconChevronDown size={14} className="process-block__chevron" />
      </summary>
      <div className="process-block__body">
        {entries.map((entry, index) => {
          if (entry.kind === 'reasoning') {
            return (
              <details
                className="process-thought"
                key={`thought-${index}`}
                open={streaming && !hasText}
              >
                <summary>
                  <IconSpark size={13} />
                  <span>思考</span>
                  <IconChevronDown size={12} className="process-thought__chevron" />
                </summary>
                <div className="process-thought__text">{entry.text}</div>
              </details>
            );
          }
          return entry.info === undefined ? null : <ToolStep info={entry.info} key={`tool-${index}`} />;
        })}
      </div>
    </details>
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

export function MessageView({ message, streaming = false, runStatus = null, onOpenWorkspace }: MessageViewProps) {
  if (message.role === 'user') {
    if (message.metadata?.goalRound !== undefined) {
      const maxRounds = message.metadata.goalRoundMax;
      return (
        <div className="message message--goal-round">
          <div className="goal-round-notice" role="status">
            <IconTarget size={14} />
            <span>
              长期目标续行 · 第 {message.metadata.goalRound}
              {maxRounds === undefined ? '' : `/${maxRounds}`} 轮
            </span>
            <span className="goal-round-notice__note">自动推进中</span>
          </div>
        </div>
      );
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

  const { entries, text } = collectParts(message);
  const metadata = message.metadata;
  const retries = metadata?.retries ?? 0;
  const activeStage = streaming ? describeStage(entries, text !== '', runStatus) : '';
  const writeEntries = entries.filter(
    (entry) => entry.kind === 'tool' && entry.info !== undefined && entry.info.state === 'output-available' &&
      (entry.info.name === 'write_chapter' || entry.info.name === 'write_document'),
  );
  const latestWrite = writeEntries[writeEntries.length - 1]?.info;

  return (
    <div className="message message--assistant">
      <div className={`assistant-card${streaming ? ' assistant-card--streaming' : ''}`}>
        {streaming && (
          <div className="run-status" role="status">
            <span className="spinner spinner--small" aria-hidden="true" />
            <span>{activeStage}</span>
          </div>
        )}

        {entries.length > 0 && (
          <ProcessBlock entries={entries} hasText={text !== ''} streaming={streaming} retries={retries} />
        )}

        {latestWrite !== undefined && onOpenWorkspace !== undefined && (
          <button type="button" className="artifact-strip" onClick={onOpenWorkspace}>
            <span className="artifact-strip__main">
              <IconBook size={16} />
              已保存到作品
            </span>
            <span className="artifact-strip__detail">{toolOutcomeText(latestWrite)}</span>
            <IconArrowRight size={15} className="artifact-strip__arrow" />
          </button>
        )}

        {text !== '' && (
          <div className="markdown-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }} />
        )}

        {text !== '' && !streaming && (
          <div className="message__actions">
            <MessageCopyButton text={text} />
          </div>
        )}

        {!streaming && entries.length === 0 && text === '' && (
          <div className="message__note">这次回复没有内容。</div>
        )}
        {metadata?.status === 'interrupted' && <div className="message__note">已停止，保留了已经生成的部分。</div>}
        {metadata?.status === 'error' && (
          <div className="message__note message__note--error">
            这次回复没有完整结束{metadata.error ? `：${metadata.error}` : '。'}
          </div>
        )}
        {!streaming && retries > 0 && entries.length === 0 && (
          <div className="message__note">请求在输出前自动重试 {retries} 次后成功。</div>
        )}
      </div>
    </div>
  );
}
