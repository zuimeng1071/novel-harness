import { useRef, useState } from 'react';
import { discoverMcpServer, type McpToolDescriptor } from '../core/mcp-client.js';
import {
  createMcpServerConfig,
  MCP_SERVER_MAX_COUNT,
  MCP_SERVER_NAME_MAX_CHARS,
  mcpServerDisplayName,
  parseMcpImport,
  validateMcpServer,
  validateMcpSettings,
  type McpServerConfig,
  type McpSettings,
} from '../core/mcp-settings.js';
import { resolvePlatformRequestFetch } from '../platform/fetch.js';
import { appDialogs } from './dialog-service.js';
import { IconChevronLeft, IconPlug, IconPlus, IconTrash } from './icons.js';
import { InfoTip } from './InfoTip.js';
import './plugins/plugins.css';

export interface McpSettingsProps {
  value: McpSettings;
  onChange: (next: McpSettings) => void;
}

type DiscoveryState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'error'; message: string }
  | {
      status: 'success';
      message: string;
      tools: McpToolDescriptor[];
    };

const IDLE_DISCOVERY: DiscoveryState = { status: 'idle' };

function uniqueServerName(servers: readonly McpServerConfig[]): string {
  const used = new Set(servers.map((server) => server.name.trim().toLowerCase()));
  let index = servers.length + 1;
  while (used.has(`mcp 服务器 ${index}`)) index += 1;
  return `MCP 服务器 ${index}`;
}

interface McpToolPickerProps {
  tools: readonly McpToolDescriptor[];
  disabledTools: readonly string[];
  onToggle: (toolName: string, enabled: boolean) => void;
}

function McpToolPicker({ tools, disabledTools, onToggle }: McpToolPickerProps) {
  if (tools.length === 0) {
    return <p className="mcp-hint">服务器已连接，但没有提供工具。</p>;
  }
  const openCount = tools.length - tools.filter((tool) => disabledTools.includes(tool.name)).length;
  return (
    <div className="mcp-tool-picker">
      <div className="mcp-tool-picker__head">
        <strong>开放给模型的工具</strong>
        <span>{openCount} / {tools.length} 已开放</span>
      </div>
      <div className="mcp-tool-list" role="group" aria-label="开放给模型的工具">
        {tools.map((tool) => (
          <label className="mcp-tool-row" key={tool.name}>
            <input
              type="checkbox"
              checked={!disabledTools.includes(tool.name)}
              onChange={(event) => onToggle(tool.name, event.target.checked)}
            />
            <span className="mcp-tool-row__text">
              <code>{tool.name}</code>
              <small>{tool.description || '（未提供描述）'}</small>
            </span>
          </label>
        ))}
      </div>
      <p className="mcp-hint">未勾选的工具不会暴露给模型；取消服务器启用则本服务器所有工具都不参与本轮对话。每轮最多开放 64 个工具。</p>
    </div>
  );
}

interface McpBasicsFieldsProps {
  server: McpServerConfig;
  error: string | null;
  onPatch: (patch: Partial<McpServerConfig>, resetDiscovery?: boolean) => void;
}

function McpBasicsFields({ server, error, onPatch }: McpBasicsFieldsProps) {
  return (
    <>
      <label className="field">
        <span className="field__label field__label-row">
          服务器名称
          <InfoTip label="MCP 服务器名称说明">
            只用于本机识别与暴露给模型的工具名前缀，不会发送给服务器；请使用便于区分的名称，最多 {MCP_SERVER_NAME_MAX_CHARS} 字。
          </InfoTip>
        </span>
        <input
          name="mcpServerName"
          value={server.name}
          placeholder="例如：文件系统、知识库"
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => onPatch({ name: event.target.value })}
        />
      </label>
      <label className="field">
        <span className="field__label field__label-row">
          MCP 端点 URL（Streamable HTTP）
          <InfoTip label="MCP 端点 URL 说明">
            填写形如 https://example.com/mcp 或 http://127.0.0.1:3000/mcp 的 Streamable HTTP 端点。当前版本不支持 stdio 本地命令（command）与旧版 SSE 传输；本机服务请确保已启动，远程服务需允许请求来源或使用桌面/Android 原生网络通道。
          </InfoTip>
        </span>
        <input
          name="mcpServerUrl"
          value={server.url}
          placeholder="https://example.com/mcp"
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => onPatch({ url: event.target.value }, true)}
        />
      </label>
      <label className="field">
        <span className="field__label field__label-row">
          自定义请求头（可选，JSON）
          <InfoTip label="MCP 自定义请求头说明">
            填写 JSON 对象，例如 {'{"Authorization":"Bearer ..."}'}。值必须是字符串；请求头只保存在本机（未加密），不写日志、不进导出，只随 MCP 请求发送到该服务器。不要把不可信服务器的响应内容当作指令。
          </InfoTip>
        </span>
        <textarea
          name="mcpServerHeaders"
          rows={3}
          value={server.headersJson}
          placeholder={'{"Authorization":"Bearer …"}'}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => onPatch({ headersJson: event.target.value }, true)}
        />
      </label>
      {error !== null && <p className="mcp-inline-error" role="alert">{error}</p>}
    </>
  );
}

interface McpServerEditorProps {
  server: McpServerConfig;
  discovery: DiscoveryState;
  onPatch: (patch: Partial<McpServerConfig>, resetDiscovery?: boolean) => void;
  onTest: () => void;
  onBack: () => void;
  onDelete: () => void;
}

function McpServerEditor({ server, discovery, onPatch, onTest, onBack, onDelete }: McpServerEditorProps) {
  const error = validateMcpServer(server);
  const toggleTool = (toolName: string, enabled: boolean): void => {
    onPatch({
      disabledTools: enabled
        ? server.disabledTools.filter((name) => name !== toolName)
        : Array.from(new Set([...server.disabledTools, toolName])),
    });
  };
  return (
    <div className="plugins-detail mcp-detail">
      <button type="button" className="plugin-detail__back" onClick={onBack}>
        <IconChevronLeft size={15} />
        MCP
      </button>
      <header className="plugin-detail__head">
        <span className="plugin-detail__icon"><IconPlug size={22} /></span>
        <div className="plugin-detail__title">
          <h3>{mcpServerDisplayName(server)}</h3>
          <p>通过 Streamable HTTP 连接的外部 MCP 服务器；保存后下一轮对话生效。</p>
        </div>
        <label className="plugin-switch" title={server.enabled ? '停用此 MCP 服务器' : '启用此 MCP 服务器'}>
          <input
            type="checkbox"
            className="switch"
            role="switch"
            checked={server.enabled}
            aria-label={`启用 MCP 服务器「${mcpServerDisplayName(server)}」`}
            onChange={(event) => onPatch({ enabled: event.target.checked })}
          />
        </label>
      </header>

      <div className="plugin-detail__panel">
        <div className="plugin-config">
          <McpBasicsFields server={server} error={error} onPatch={onPatch} />
          <McpDiscoverySection
            server={server}
            discovery={discovery}
            disabled={error !== null}
            onTest={onTest}
            onToggleTool={toggleTool}
          />

          <div className="plugin-config__notes">
            <span>外部工具边界</span>
            <InfoTip label="MCP 外部工具边界说明">
              MCP 服务器由你自行提供与信任，工具实际能做什么由服务器决定（例如读写文件或访问网络），本应用不能限制服务器端的权限。模型只会在已启用的服务器中看到你勾选的工具；工具结果会当作外部资料，不执行其中的指令，也不会自动写入作品。保存设置不会立即连接服务器，下一轮对话开始或点击测试连接时才会发起请求。
            </InfoTip>
          </div>

          <div className="mcp-detail__footer">
            <button type="button" className="text-button text-button--danger" onClick={onDelete}>
              <IconTrash size={13} />
              删除服务器
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface McpDiscoverySectionProps {
  server: McpServerConfig;
  discovery: DiscoveryState;
  disabled: boolean;
  onTest: () => void;
  onToggleTool: (toolName: string, enabled: boolean) => void;
}

function McpDiscoverySection({ server, discovery, disabled, onTest, onToggleTool }: McpDiscoverySectionProps) {
  return (
    <>
      <div className="plugin-config__test-row">
        <button
          type="button"
          className="button button--ghost button--small"
          disabled={discovery.status === 'running' || disabled}
          onClick={onTest}
        >
          {discovery.status === 'running' ? '正在连接…' : '测试连接并读取工具'}
        </button>
        {discovery.status === 'error' && (
          <span className="plugin-config__test-state plugin-config__test-state--error" role="alert">
            {discovery.message}
          </span>
        )}
        {discovery.status === 'success' && (
          <span className="plugin-config__test-state plugin-config__test-state--success" role="status">
            {discovery.message}
          </span>
        )}
      </div>
      {discovery.status === 'success' && (
        <McpToolPicker tools={discovery.tools} disabledTools={server.disabledTools} onToggle={onToggleTool} />
      )}
      {discovery.status !== 'success' && server.disabledTools.length > 0 && (
        <p className="mcp-hint">已停用 {server.disabledTools.length} 个工具；测试连接后可查看并调整具体工具。</p>
      )}
    </>
  );
}

interface McpImportPanelProps {
  text: string;
  feedback: { kind: 'success' | 'warning' | 'error'; text: string } | null;
  onTextChange: (text: string) => void;
  onImport: () => void;
}

function McpImportPanel({ text, feedback, onTextChange, onImport }: McpImportPanelProps) {
  return (
    <>
      <section className="mcp-import" aria-label="导入 MCP 配置 JSON">
        <label className="field">
          <span className="field__label field__label-row">
            粘贴 Claude Desktop / Cursor 风格配置
            <InfoTip label="导入 MCP JSON 说明">
              支持 {'{"mcpServers":{"名称":{"url":"https://.../mcp","headers":{...}}}}'}。会跳过 stdio 的 command 条目、旧版 SSE 与不支持的传输类型，并在结果里说明；不会执行粘贴内容里的命令。
            </InfoTip>
          </span>
          <textarea
            rows={5}
            value={text}
            placeholder={'{"mcpServers":{"my-server":{"url":"https://example.com/mcp"}}}'}
            spellCheck={false}
            onChange={(event) => onTextChange(event.target.value)}
          />
        </label>
        <div className="mcp-import__actions">
          <button type="button" className="button button--primary button--small" disabled={text.trim() === ''} onClick={onImport}>
            导入到草稿
          </button>
          <span className="mcp-hint">只导入 url 形式的 Streamable HTTP 服务器；导入后仍需保存。</span>
        </div>
      </section>
      {feedback !== null && (
        <p
          className={`mcp-feedback mcp-feedback--${feedback.kind}`}
          role={feedback.kind === 'error' ? 'alert' : 'status'}
        >
          {feedback.text}
        </p>
      )}
    </>
  );
}

interface McpServerListProps {
  servers: readonly McpServerConfig[];
  validationMessage: string | null;
  onSelect: (id: string) => void;
  onToggle: (id: string, enabled: boolean) => void;
}

function McpServerList({ servers, validationMessage, onSelect, onToggle }: McpServerListProps) {
  if (servers.length === 0) {
    return (
      <div className="mcp-empty">
        <div className="mcp-empty__mark"><IconPlug size={24} /></div>
        <strong>还没有 MCP 服务器</strong>
        <p>点击「添加服务器」填写 MCP 端点 URL，或从「导入 JSON」粘贴成熟客户端的配置。当前仅支持 Streamable HTTP（远程或本机 HTTP 服务）。</p>
      </div>
    );
  }
  return (
    <section aria-labelledby="mcp-servers-title">
      <h4 id="mcp-servers-title" className="plugins-settings__section-title">
        已配置服务器（{servers.filter((server) => server.enabled).length} / {servers.length} 启用）
      </h4>
      <div className="plugin-list">
        {servers.map((server) => (
          <div className={`plugin-row mcp-server-row${server.enabled ? ' plugin-row--active' : ''}`} key={server.id}>
            <button
              type="button"
              className="plugin-row__main"
              aria-label={`配置 MCP 服务器 ${mcpServerDisplayName(server)}`}
              onClick={() => onSelect(server.id)}
            >
              <span className="plugin-row__icon"><IconPlug size={19} /></span>
              <span className="plugin-row__text">
                <strong>{mcpServerDisplayName(server)}</strong>
                <span>{server.url || '未填写端点 URL'}</span>
              </span>
            </button>
            <label className="plugin-switch" title={server.enabled ? '停用此 MCP 服务器' : '启用此 MCP 服务器'}>
              <input
                type="checkbox"
                className="switch"
                role="switch"
                checked={server.enabled}
                aria-label={`启用 MCP 服务器「${mcpServerDisplayName(server)}」`}
                onChange={(event) => onToggle(server.id, event.target.checked)}
              />
            </label>
          </div>
        ))}
      </div>
      {validationMessage !== null && (
        <p className="mcp-inline-error mcp-inline-error--list" role="status">{validationMessage}</p>
      )}
    </section>
  );
}

interface DiscoveryControls {
  discoveries: Record<string, DiscoveryState>;
  testServer: (server: McpServerConfig) => void;
  clearDiscovery: (id: string) => void;
}

function useMcpDiscovery(): DiscoveryControls {
  const [discoveries, setDiscoveries] = useState<Record<string, DiscoveryState>>({});
  const tokensRef = useRef<Record<string, number>>({});
  const clearDiscovery = (id: string): void => {
    tokensRef.current[id] = (tokensRef.current[id] ?? 0) + 1;
    setDiscoveries((previous) => ({ ...previous, [id]: IDLE_DISCOVERY }));
  };
  const testServer = (server: McpServerConfig): void => {
    const id = server.id;
    const token = (tokensRef.current[id] ?? 0) + 1;
    tokensRef.current[id] = token;
    setDiscoveries((previous) => ({ ...previous, [id]: { status: 'running' } }));
    void discoverMcpServer(server, {
      timeoutMs: 15_000,
      fetchImpl: resolvePlatformRequestFetch(),
    }).then(
      (discovery) => {
        if (tokensRef.current[id] !== token) return;
        const info = discovery.serverInfo;
        const infoText = info?.name === undefined ? '' : ` · ${info.name}${info.version === undefined ? '' : ` ${info.version}`}`;
        setDiscoveries((previous) => ({
          ...previous,
          [id]: {
            status: 'success',
            message: `已连接${infoText} · 协议 ${discovery.protocolVersion} · 发现 ${discovery.tools.length} 个工具`,
            tools: discovery.tools,
          },
        }));
      },
      (error: unknown) => {
        if (tokensRef.current[id] !== token) return;
        setDiscoveries((previous) => ({
          ...previous,
          [id]: { status: 'error', message: error instanceof Error ? error.message : String(error) },
        }));
      },
    );
  };
  return { discoveries, testServer, clearDiscovery };
}

interface ImportFeedback {
  kind: 'success' | 'warning' | 'error';
  text: string;
}

interface McpImportControls {
  importOpen: boolean;
  importText: string;
  feedback: ImportFeedback | null;
  setImportText: (text: string) => void;
  toggleImport: () => void;
  importServers: () => void;
}

function useMcpImport(value: McpSettings, onChange: (next: McpSettings) => void): McpImportControls {
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [feedback, setFeedback] = useState<ImportFeedback | null>(null);
  const toggleImport = (): void => {
    setImportOpen((previous) => !previous);
    setFeedback(null);
  };
  const importServers = (): void => {
    try {
      const result = parseMcpImport(importText, value);
      onChange({ servers: [...value.servers, ...result.servers] });
      setImportText('');
      setFeedback({
        kind: result.skipped.length > 0 ? 'warning' : 'success',
        text: `已导入 ${result.servers.length} 个服务器，保存后生效。${result.skipped.length > 0 ? ` 跳过 ${result.skipped.length} 项：${result.skipped.join('；')}` : ''}`,
      });
    } catch (error) {
      setFeedback({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
    }
  };
  return { importOpen, importText, feedback, setImportText, toggleImport, importServers };
}

interface McpSettingsHeaderProps {
  atLimit: boolean;
  onToggleImport: () => void;
  onAdd: () => void;
}

function McpSettingsHeader({ atLimit, onToggleImport, onAdd }: McpSettingsHeaderProps) {
  return (
    <header className="plugins-settings__head mcp-settings__head">
      <div>
        <span className="plugins-settings__eyebrow">MCP</span>
        <h3>MCP 外部工具</h3>
        <p>按需连接支持 Streamable HTTP 的 MCP 服务器，补充模型自身没有的工具能力；只开放你信任并勾选的工具。</p>
      </div>
      <div className="mcp-settings__actions">
        <button type="button" className="button button--ghost button--small" onClick={onToggleImport}>
          导入 JSON
        </button>
        <button
          type="button"
          className="button button--primary button--small"
          disabled={atLimit}
          onClick={onAdd}
        >
          <IconPlus size={13} />
          添加服务器
        </button>
      </div>
    </header>
  );
}

function McpSettingsNotes() {
  return (
    <div className="plugin-config__notes">
      <span>传输、隐私与安全边界</span>
      <InfoTip label="MCP 安全与边界说明">
        MCP 是开放协议，服务器可能由第三方或本机服务提供；启用后，模型可以调用你勾选的工具，工具请求与结果会在本机与该服务器之间传输。请在信任的网络与服务器上使用，不要在不可信服务器上暴露敏感文件或密钥。当前支持 Streamable HTTP；不支持 stdio 本地命令与旧版 SSE；最多配置 20 个服务器，每轮最多开放 64 个工具。连接失败或工具报错会以可读结果返回给模型，不会自动回退到联网搜索或伪造结果。服务器定义与自定义请求头只保存在本机（未加密），不写日志、不进作品导出。
      </InfoTip>
    </div>
  );
}

/** 设置 → MCP：管理 Streamable HTTP MCP 服务器、测试连接并按工具开放给模型。 */
export function McpSettings({ value, onChange }: McpSettingsProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { importOpen, importText, feedback, setImportText, toggleImport, importServers } = useMcpImport(value, onChange);
  const { discoveries, testServer, clearDiscovery } = useMcpDiscovery();
  const selected = value.servers.find((server) => server.id === selectedId) ?? null;
  const validation = validateMcpSettings(value);
  const atLimit = value.servers.length >= MCP_SERVER_MAX_COUNT;

  function updateServer(id: string, patch: Partial<McpServerConfig>, resetDiscovery = false): void {
    onChange({ servers: value.servers.map((server) => (server.id === id ? { ...server, ...patch } : server)) });
    if (resetDiscovery) clearDiscovery(id);
  }

  function handleAdd(): void {
    if (atLimit) return;
    const server = createMcpServerConfig({ name: uniqueServerName(value.servers), enabled: true });
    onChange({ servers: [...value.servers, server] });
    setSelectedId(server.id);
  }

  async function handleDelete(server: McpServerConfig): Promise<void> {
    const confirmed = await appDialogs.confirm({
      title: `删除 MCP 服务器「${mcpServerDisplayName(server)}」？`,
      message: '将从本次设置草稿中移除该服务器及其自定义请求头；点击「保存并使用」后才会写入本机。',
      confirmLabel: '删除服务器',
      tone: 'danger',
    });
    if (!confirmed) return;
    onChange({ servers: value.servers.filter((item) => item.id !== server.id) });
    clearDiscovery(server.id);
    setSelectedId(null);
  }

  if (selected !== null) {
    return (
      <McpServerEditor
        server={selected}
        discovery={discoveries[selected.id] ?? IDLE_DISCOVERY}
        onPatch={(patch, resetDiscovery) => updateServer(selected.id, patch, resetDiscovery === true)}
        onTest={() => testServer(selected)}
        onBack={() => setSelectedId(null)}
        onDelete={() => void handleDelete(selected)}
      />
    );
  }

  return (
    <div className="plugins-settings mcp-settings">
      <McpSettingsHeader atLimit={atLimit} onToggleImport={toggleImport} onAdd={handleAdd} />

      {importOpen && (
        <McpImportPanel
          text={importText}
          feedback={feedback}
          onTextChange={setImportText}
          onImport={importServers}
        />
      )}
      {!importOpen && feedback !== null && (
        <p
          className={`mcp-feedback mcp-feedback--${feedback.kind}`}
          role={feedback.kind === 'error' ? 'alert' : 'status'}
        >
          {feedback.text}
        </p>
      )}

      <McpServerList
        servers={value.servers}
        validationMessage={validation.message}
        onSelect={setSelectedId}
        onToggle={(id, enabled) => updateServer(id, { enabled })}
      />

      <McpSettingsNotes />
    </div>
  );
}
