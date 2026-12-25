import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { McpSettings } from '../src/app/McpSettings.js';
import { SettingsDialog } from '../src/app/SettingsDialog.js';
import { isMcpSettingsDirty } from '../src/app/dirty-state.js';
import { runAgentTurn } from '../src/core/agent.js';
import {
  callMcpServerTool,
  discoverMcpServer,
  formatMcpToolResult,
} from '../src/core/mcp-client.js';
import {
  createMcpServerConfig,
  defaultMcpSettings,
  normalizeMcpSettings,
  parseMcpImport,
  validateMcpServer,
  validateMcpSettings,
  type McpServerConfig,
  type McpSettings as McpSettingsConfig,
} from '../src/core/mcp-settings.js';
import { createMcpTools, MCP_EXPOSED_TOOLS_MAX } from '../src/core/mcp-tools.js';
import { buildTurnContext } from '../src/core/prompts.js';
import { createDefaultModelCatalog } from '../src/core/model-catalog.js';
import { DEFAULT_GENERATION_PREFERENCES } from '../src/core/preferences.js';
import type { ModelSettings } from '../src/core/types.js';
import { createMemoryRepository } from '../src/store/memory.js';

const SERVER_URL = 'https://mcp.example/mcp';

function serverOf(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    ...createMcpServerConfig({ name: 'Demo Server', url: SERVER_URL }),
    ...overrides,
  };
}

interface FakeMcp {
  fetchImpl: typeof fetch;
  methods: string[];
  sees: Array<Record<string, string>>;
  deletes: Array<Record<string, string>>;
}

function fakeMcp(): FakeMcp {
  const methods: string[] = [];
  const sees: Array<Record<string, string>> = [];
  const deletes: Array<Record<string, string>> = [];
  const encoder = new TextEncoder();
  const sse = (events: string[]): Response => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const event of events) controller.enqueue(encoder.encode(event));
        controller.close();
      },
    });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url !== SERVER_URL) throw new Error(`unexpected MCP url: ${url}`);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    if (init?.method === 'DELETE') {
      deletes.push(headers);
      return new Response(null, { status: 200 });
    }
    const body = JSON.parse(String(init?.body)) as {
      id?: number;
      method: string;
      params?: Record<string, unknown>;
    };
    methods.push(body.method);
    sees.push(headers);
    if (body.method === 'initialize') {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            protocolVersion: '2025-06-18',
            capabilities: { tools: {} },
            serverInfo: { name: 'Fake Server', version: '1.0.0' },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json', 'mcp-session-id': 'session-1' } },
      );
    }
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
    if (body.method === 'tools/list') {
      const pageTwo = body.params?.cursor === 'page-2';
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: pageTwo
            ? { tools: [{ name: 'explode', description: '总是报错的工具', inputSchema: { type: 'object', properties: {} } }] }
            : {
                tools: [
                  {
                    name: 'echo',
                    description: '回显文本',
                    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
                  },
                  {
                    name: 'secret_tool',
                    description: '未开放的工具',
                    inputSchema: { type: 'object', properties: {} },
                  },
                ],
                nextCursor: 'page-2',
              },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (body.method === 'tools/call') {
      const name = body.params?.name;
      const args = (body.params?.arguments ?? {}) as Record<string, unknown>;
      if (name === 'http_denied') {
        return new Response('denied', { status: 403 });
      }
      if (name === 'explode') {
        return sse([
          `data: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: '工具内部报错' }], isError: true } })}\n\n`,
        ]);
      }
      return sse([
        `data: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: { progress: 1 } })}\n\n`,
        `data: ${JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            content: [
              { type: 'text', text: `echo:${String(args.text ?? '')}` },
              { type: 'image', mimeType: 'image/png', data: 'AAAA' },
              { type: 'resource', resource: { uri: 'file:///notes.md', text: '资源正文' } },
            ],
          },
        })}\n\n`,
      ]);
    }
    throw new Error(`unexpected MCP method ${body.method}`);
  }) as typeof fetch;
  return { fetchImpl, methods, sees, deletes };
}

describe('MCP settings, validation and import', () => {
  it('normalizes stored servers and validates names, URLs and headers', () => {
    const settings = normalizeMcpSettings({
      servers: [
        { id: 'a', name: ' 演示 ', url: ' https://mcp.example/mcp ', enabled: true, headersJson: ' {"X-Key":"v"} ', disabledTools: ['x', 'x', ' y '] },
        { id: 'a', name: '第二个', url: 'http://127.0.0.1:3000/mcp', enabled: false, transport: 'stdio' },
        'bad',
      ],
    });
    expect(settings.servers).toHaveLength(2);
    expect(settings.servers[0]).toMatchObject({
      id: 'a',
      name: '演示',
      url: 'https://mcp.example/mcp',
      transport: 'http',
      headersJson: '{"X-Key":"v"}',
      disabledTools: ['x', 'y'],
    });
    expect(settings.servers[1]?.id).toBe('a-2');
    expect(settings.servers[1]?.name).toBe('第二个');
    expect(settings.servers[1]?.enabled).toBe(false);
    expect(normalizeMcpSettings(null)).toEqual(defaultMcpSettings());
    expect(validateMcpServer(serverOf({ name: ' ' }))).toContain('名称不能为空');
    expect(validateMcpServer(serverOf({ url: 'ftp://mcp.example' }))).toContain('http:// 或 https://');
    expect(validateMcpServer(serverOf({ url: 'https://user:pass@mcp.example/mcp' }))).toContain('账号或密码');
    expect(validateMcpServer(serverOf({ headersJson: '[]' }))).toContain('必须是 JSON 对象');
    expect(validateMcpServer(serverOf({ headersJson: '{"X":1}' }))).toContain('值必须是字符串');
    expect(validateMcpServer(serverOf({ headersJson: '{"Bad Header":"v"}' }))).toContain('不合法');
    expect(validateMcpServer(serverOf({ headersJson: '{"X-Test":"a\\r\\nb"}' }))).toContain('换行');
    expect(validateMcpServer(serverOf())).toBeNull();
    expect(validateMcpSettings({ servers: [serverOf(), serverOf({ id: 'b', name: 'demo server' })] }).message).toContain('重复');
    expect(
      validateMcpSettings({ servers: [serverOf({ enabled: false, url: '' })] }).message,
    ).toBeNull();
  });

  it('imports Claude/Cursor style mcpServers JSON and skips unsupported transports', () => {
    const existing: McpSettingsConfig = {
      servers: [serverOf({ name: 'demo' })],
    };
    const result = parseMcpImport(
      JSON.stringify({
        mcpServers: {
          demo: { url: 'https://mcp.example/second', headers: { Authorization: 'Bearer token' } },
          local: { command: 'npx', args: ['-y', 'some-mcp-server'] },
          legacy: { type: 'sse', url: 'https://mcp.example/sse' },
          disabledOne: { type: 'http', url: 'http://127.0.0.1:3000/mcp', disabled: true },
          broken: { url: 'ftp://bad.example' },
        },
      }),
      existing,
    );
    expect(result.servers).toHaveLength(2);
    expect(result.servers[0]).toMatchObject({
      name: 'demo (2)',
      url: 'https://mcp.example/second',
      enabled: true,
      headersJson: '{"Authorization":"Bearer token"}',
    });
    expect(result.servers[1]).toMatchObject({ name: 'disabledOne', enabled: false });
    expect(result.skipped).toHaveLength(3);
    expect(result.skipped.join('\n')).toContain('stdio');
    expect(result.skipped.join('\n')).toContain('SSE');
    expect(result.skipped.join('\n')).toContain('http:// 或 https://');
    expect(() => parseMcpImport('{bad')).toThrow('合法 JSON');
    expect(() => parseMcpImport('{"mcpServers":"not-an-object"}')).toThrow('mcpServers');
    expect(() => parseMcpImport('{"mcpServers":{}}')).toThrow('没有可导入');
  });

  it('caps imported servers at the limit without a spurious warning when it lands exactly on the cap', () => {
    const existing = {
      servers: Array.from({ length: 19 }, (_, index) => serverOf({ id: `s${index}`, name: `已有 ${index}` })),
    };
    const one = parseMcpImport('{"mcpServers":{"新服务器":{"url":"https://mcp.example/one"}}}', existing);
    expect(one.servers).toHaveLength(1);
    expect(one.skipped).toEqual([]);
    const two = parseMcpImport(
      '{"mcpServers":{"第一个":{"url":"https://mcp.example/one"},"第二个":{"url":"https://mcp.example/two"}}}',
      existing,
    );
    expect(two.servers).toHaveLength(1);
    expect(two.skipped.join('\n')).toContain('20 个服务器上限');
  });

  it('deduplicates imported long names after truncation within the name limit', () => {
    const longName = '非常长的服务器名称'.repeat(10);
    const result = parseMcpImport(
      JSON.stringify({
        mcpServers: {
          [longName]: { url: 'https://mcp.example/one' },
          [`${longName}后缀`]: { url: 'https://mcp.example/two' },
        },
      }),
    );
    expect(result.servers).toHaveLength(2);
    expect(result.servers[0]?.name).not.toBe(result.servers[1]?.name);
    expect(Array.from(result.servers[0]?.name ?? '').length).toBeLessThanOrEqual(40);
    expect(Array.from(result.servers[1]?.name ?? '').length).toBeLessThanOrEqual(40);
  });

  it('tracks draft changes for settings dirty checks', () => {
    const base: McpSettingsConfig = { servers: [serverOf({ id: 'a' })] };
    expect(isMcpSettingsDirty({ servers: [{ ...serverOf({ id: 'a' }), name: ' Demo Server ' }] }, base)).toBe(false);
    expect(isMcpSettingsDirty({ servers: [serverOf({ id: 'a', url: 'https://other.example/mcp' })] }, base)).toBe(true);
    expect(isMcpSettingsDirty({ servers: [serverOf({ id: 'a', enabled: false })] }, base)).toBe(true);
  });
});

describe('MCP Streamable HTTP client', () => {
  it('initializes, negotiates a session, paginates tools/list and deletes the session', async () => {
    const fake = fakeMcp();
    const discovery = await discoverMcpServer(serverOf({ headersJson: '{"X-Test":"yes","accept":"bad/type"}' }), {
      fetchImpl: fake.fetchImpl,
    });
    expect(discovery.protocolVersion).toBe('2025-06-18');
    expect(discovery.serverInfo).toEqual({ name: 'Fake Server', version: '1.0.0' });
    expect(discovery.tools.map((tool) => tool.name)).toEqual(['echo', 'secret_tool', 'explode']);
    expect(fake.methods).toEqual([
      'initialize',
      'notifications/initialized',
      'tools/list',
      'tools/list',
    ]);
    expect(fake.methods.length).toBeGreaterThan(1);
    expect(fake.sees[0]?.accept).toBe('application/json, text/event-stream');
    expect(fake.sees[0]?.['x-test']).toBe('yes');
    expect(fake.sees[0]?.['mcp-session-id']).toBeUndefined();
    expect(fake.sees[1]?.['mcp-session-id']).toBe('session-1');
    expect(fake.sees[2]?.['mcp-protocol-version']).toBe('2025-06-18');
    expect(fake.deletes[0]?.['mcp-session-id']).toBe('session-1');
  });

  it('calls a tool over SSE while ignoring progress notifications', async () => {
    const fake = fakeMcp();
    const raw = await callMcpServerTool(serverOf(), 'echo', { text: '你好' }, { fetchImpl: fake.fetchImpl });
    expect(formatMcpToolResult(raw).text).toContain('echo:你好');
    expect(formatMcpToolResult(raw).text).toContain('图片：image/png');
    expect(formatMcpToolResult(raw).text).toContain('[资源 file:///notes.md]');
    expect(fake.methods).toContain('tools/call');
  });

  it('parses SSE responses when CRLF boundaries are split across chunks', async () => {
    const encoder = new TextEncoder();
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { id?: number; method: string };
      if (body.method === 'initialize') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'CRLF' } },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
      const payload = `data: ${JSON.stringify({
        jsonrpc: '2.0',
        id: body.id,
        result: { content: [{ type: 'text', text: '跨块成功' }] },
      })}\r\n\r\n`;
      const chunks = [payload.slice(0, 9), payload.slice(9, payload.length - 2), payload.slice(payload.length - 2)];
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
    }) as typeof fetch;
    const raw = await callMcpServerTool(serverOf(), 'echo', { text: 'x' }, { fetchImpl });
    expect(formatMcpToolResult(raw).text).toBe('跨块成功');
  });

  it('turns HTTP and tool-level failures into readable errors/results', async () => {
    const fake = fakeMcp();
    await expect(
      callMcpServerTool(serverOf(), 'http_denied', {}, { fetchImpl: fake.fetchImpl }),
    ).rejects.toThrow('MCP 服务器返回 403');
    const errorResult = await callMcpServerTool(serverOf(), 'explode', {}, { fetchImpl: fake.fetchImpl });
    expect(formatMcpToolResult(errorResult)).toEqual({ text: '工具内部报错', isError: true });
    const badServer = serverOf({ url: 'not-a-url' });
    await expect(discoverMcpServer(badServer, { fetchImpl: fake.fetchImpl })).rejects.toThrow('http:// 或 https://');
  });

  it('formats structured, non-text and oversized results safely', () => {
    expect(formatMcpToolResult({ content: [], structuredContent: { ok: true } }).text).toContain('"ok": true');
    expect(formatMcpToolResult({ content: [{ type: 'audio', mimeType: 'audio/wav', data: 'abc' }] }).text).toContain(
      '音频：audio/wav',
    );
    const long = formatMcpToolResult({ content: [{ type: 'text', text: '字'.repeat(13_000) }] });
    expect(long.text).toContain('已截断');
    expect(Array.from(long.text).length).toBeLessThan(12_200);
  });
});

describe('MCP tool exposure', () => {
  it('exposes enabled servers, hides disabled tools, and reports tool call errors', async () => {
    const fake = fakeMcp();
    const settings: McpSettingsConfig = {
      servers: [
        serverOf({ id: 'demo', name: 'Demo Server', disabledTools: ['secret_tool'] }),
        serverOf({ id: 'off', name: 'Off Server', enabled: false }),
      ],
    };
    const result = await createMcpTools({ settings, fetchImpl: fake.fetchImpl });
    expect(result.errors).toEqual([]);
    expect(result.exposed.map((item) => item.originalName)).toEqual(['echo', 'explode']);
    expect(result.tools).toHaveProperty('mcp__Demo_Server__echo');
    expect(result.tools).not.toHaveProperty('mcp__Demo_Server__secret_tool');
    expect(result.notice).toContain('mcp__Demo_Server__echo');
    const echo = result.tools.mcp__Demo_Server__echo as unknown as {
      execute: (args: unknown, options: unknown) => Promise<unknown>;
    };
    const output = await echo.execute({ text: 'hi' }, { toolCallId: 'call-mcp', messages: [] });
    expect(String(output)).toContain('echo:hi');
    const explode = result.tools.mcp__Demo_Server__explode as unknown as {
      execute: (args: unknown, options: unknown) => Promise<unknown>;
    };
    const explodeOutput = String(await explode.execute({}, { toolCallId: 'call-mcp-2', messages: [] }));
    expect(explodeOutput).toContain('返回错误');
    expect(explodeOutput).toContain('外部 MCP 服务器数据');
    expect(fake.methods.filter((method) => method === 'initialize')).toHaveLength(1);
    expect(fake.sees.filter((headers) => headers['mcp-session-id'] === 'session-1').length).toBeGreaterThanOrEqual(4);
    await result.close();
    expect(fake.deletes).toHaveLength(1);
    expect(await createMcpTools({ settings: { servers: [{ ...serverOf(), enabled: false }] }, fetchImpl: fake.fetchImpl }))
      .toMatchObject({ tools: {}, errors: [], notice: '' });
  });

  it('caps exposed tools and tells the model how many were skipped', async () => {
    const manyTools = Array.from({ length: 65 }, (_, index) => ({
      name: `tool_${index}`,
      description: `工具 ${index}`,
      inputSchema: { type: 'object', properties: {} },
    }));
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'DELETE') return new Response(null, { status: 200 });
      const body = JSON.parse(String(init?.body)) as { id?: number; method: string };
      if (body.method === 'initialize') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'Many' } },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { tools: manyTools } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    const built = await createMcpTools({ settings: { servers: [serverOf()] }, fetchImpl });
    expect(built.exposed).toHaveLength(MCP_EXPOSED_TOOLS_MAX);
    expect(Object.keys(built.tools)).toHaveLength(MCP_EXPOSED_TOOLS_MAX);
    expect(built.notice).toContain('64 个上限');
    await built.close();
  });

  it('stops tool discovery with a readable error after the pagination limit', async () => {
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'DELETE') return new Response(null, { status: 200 });
      const body = JSON.parse(String(init?.body)) as { id?: number; method: string };
      if (body.method === 'initialize') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: { protocolVersion: '2025-06-18', capabilities: {} },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
      return new Response(JSON.stringify({
        jsonrpc: '2.0',
        id: body.id,
        result: { tools: [], nextCursor: 'more' },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    await expect(discoverMcpServer(serverOf(), { fetchImpl })).rejects.toThrow('20 页上限');
  });

  it('keeps turn context rendering and reports connection errors without blocking the turn', async () => {
    const failing = (async () => new Response('down', { status: 503 })) as typeof fetch;
    const result = await createMcpTools({ settings: { servers: [serverOf()] }, fetchImpl: failing });
    expect(result.tools).toEqual({});
    expect(result.errors[0]).toContain('MCP 服务器「Demo Server」');
    expect(result.notice).toContain('MCP 连接提示');
    expect(result.notice).toContain('503');
    const context = buildTurnContext({
      works: [],
      work: null,
      documents: [],
      mode: 'long',
      mcpNotice: result.notice,
    });
    expect(context).toContain('【MCP 连接提示】');
  });

  it('redacts configured authorization values from upstream error bodies', async () => {
    const secretValue = 'Bearer super-secret-token';
    const failing = (async () =>
      new Response(`gateway echoed ${secretValue}`, { status: 500 })) as typeof fetch;
    const server = serverOf({ headersJson: JSON.stringify({ Authorization: secretValue }) });
    let message = '';
    try {
      await discoverMcpServer(server, { fetchImpl: failing });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('MCP 服务器返回 500');
    expect(message).toContain('***');
    expect(message).not.toContain('super-secret-token');
  });

  it('registers discovered MCP tools with the real agent request and injects the notice', async () => {
    const fake = fakeMcp();
    const repo = createMemoryRepository();
    const work = await repo.createWork({ title: '雨夜行' });
    const session = await repo.createSession({ mode: 'long', workspaceId: work.id });
    const modelBodies: Array<Record<string, unknown>> = [];
    const encoder = new TextEncoder();
    const modelFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).startsWith('https://example.test/')) throw new Error(`model fetch received ${String(input)}`);
      modelBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                id: 'chatcmpl-mcp',
                object: 'chat.completion.chunk',
                created: 1,
                model: 'mock-model',
                choices: [{ index: 0, delta: { role: 'assistant', content: '收到。' }, finish_reason: 'stop' }],
              })}\n\ndata: [DONE]\n\n`,
            ),
          );
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }) as typeof fetch;
    const settings: ModelSettings = {
      baseUrl: 'https://example.test/v1',
      apiKey: 'test',
      model: 'mock-model',
      headersJson: '',
    };
    const result = await runAgentTurn({
      repo,
      session,
      userText: '帮我看一下外部工具',
      settings,
      fetchImpl: modelFetch,
      requestFetchImpl: fake.fetchImpl,
      mcpSettings: { servers: [serverOf({ id: 'demo', name: 'Demo Server' })] },
    });
    expect(result.error).toBeNull();
    const toolNames = ((modelBodies[0]?.tools as Array<{ function?: { name?: string } }>) ?? []).map(
      (item) => item.function?.name,
    );
    expect(toolNames).toContain('mcp__Demo_Server__echo');
    const messages = modelBodies[0]?.messages as Array<{ role: string; content: unknown }>;
    const turnContext = messages.find((message) => message.role === 'user');
    expect(JSON.stringify(messages)).toContain('【MCP 外部工具】');
    expect(JSON.stringify(messages)).toContain('mcp__Demo_Server__echo');
    expect(turnContext).toBeDefined();
  });
});

describe('MCP settings UI', () => {
  it('renders the MCP tab in settings and the empty server list with import affordance', () => {
    const dialog = renderToStaticMarkup(
      createElement(SettingsDialog, {
        open: true,
        catalog: createDefaultModelCatalog(100),
        preferences: DEFAULT_GENERATION_PREFERENCES,
        repo: null,
        onClose: () => undefined,
        onSave: () => undefined,
      }),
    );
    expect(dialog).toContain('id="settings-tab-mcp"');
    expect(dialog).toContain('aria-controls="settings-panel-mcp"');
    expect(dialog).toContain('>MCP</button>');
    const html = renderToStaticMarkup(
      createElement(McpSettings, { value: defaultMcpSettings(), onChange: () => undefined }),
    );
    expect(html).toContain('MCP 外部工具');
    expect(html).toContain('添加服务器');
    expect(html).toContain('导入 JSON');
    expect(html).toContain('还没有 MCP 服务器');
    expect(html).toContain('aria-label="查看说明：MCP 安全与边界说明"');
    expect(html).toContain('Streamable HTTP');
  });

  it('lists configured servers with per-server switches', () => {
    const html = renderToStaticMarkup(
      createElement(McpSettings, {
        value: {
          servers: [
            serverOf({ id: 'a', name: '知识库', enabled: true }),
            serverOf({ id: 'b', name: '本地工具', enabled: false, url: 'http://127.0.0.1:3000/mcp' }),
          ],
        },
        onChange: () => undefined,
      }),
    );
    expect(html).toContain('知识库');
    expect(html).toContain('http://127.0.0.1:3000/mcp');
    expect(html).toContain('aria-label="启用 MCP 服务器「知识库」"');
    expect(html).toContain('aria-label="配置 MCP 服务器 本地工具"');
    expect(html).toContain('已配置服务器（1 / 2 启用）');
  });
});
