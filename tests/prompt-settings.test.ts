import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { runAgentTurn } from '../src/core/agent.js';
import { isPromptOverridesDirty } from '../src/app/dirty-state.js';
import { SettingsDialog } from '../src/app/SettingsDialog.js';
import { SystemPromptsSettings } from '../src/app/SystemPromptsSettings.js';
import { createDefaultModelCatalog } from '../src/core/model-catalog.js';
import { DEFAULT_GENERATION_PREFERENCES } from '../src/core/preferences.js';
import {
  effectivePromptText,
  findPromptValidationIssue,
  isPromptPartModified,
  normalizePromptOverrides,
  PROMPT_PART_KEYS,
  PROMPT_PARTS,
  promptPartOf,
  type PromptOverrides,
} from '../src/core/prompt-settings.js';
import { BASE_PROMPT, buildSystemPrompt, buildTurnContext, SUMMARY_PROMPT_NOTE } from '../src/core/prompts.js';
import type { ModelSettings } from '../src/core/types.js';
import { createIdbRepository, deleteHarnessDatabase, openHarnessDatabase } from '../src/store/db.js';
import { createMemoryRepository } from '../src/store/memory.js';

const SETTINGS: ModelSettings = {
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key-not-real',
  model: 'mock-model',
  headersJson: '',
};

function textStream(text: string): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({
            id: 'chatcmpl-test',
            object: 'chat.completion.chunk',
            created: 1,
            model: 'mock-model',
            choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: 'stop' }],
          })}\n\ndata: [DONE]\n\n`,
        ),
      );
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

describe('system prompt catalog and defaults', () => {
  it('exposes 8 editable parts in stable order with defaults', () => {
    expect(PROMPT_PARTS.map((part) => part.key)).toEqual([...PROMPT_PART_KEYS]);
    expect(PROMPT_PARTS.map((part) => part.label)).toEqual([
      '基础助手提示词', '脑洞', '框架', '短篇', '长篇', '对话摘要说明', '计划模式策略', '联网搜索指引',
    ]);
    for (const part of PROMPT_PARTS) {
      expect(Array.from(part.defaultValue).length).toBeGreaterThan(20);
      expect(part.maxChars).toBeGreaterThan(Array.from(part.defaultValue).length);
    }
  });

  it('distills de-AI guidance into defaults without enumerating a rigid ban list', () => {
    const base = promptPartOf('base').defaultValue;
    expect(BASE_PROMPT).toBe(base);
    for (const signal of ['不是 A，而是 B', '不只是 A，更是 B', '指节/指尖泛白', '缓缓', '仿佛', '空气仿佛凝固']) {
      expect(base).toContain(signal);
    }
    expect(base).toContain('换法不是换近义词');
    expect(base).toContain('不逐句一刀切');
    expect(base).toContain('不覆盖作者指定的文风或角色口吻');
    expect(base).toContain('长期一致性');
    expect(promptPartOf('short').defaultValue).toContain('去 AI 味');
    expect(promptPartOf('long').defaultValue).toContain('去 AI 味');
    expect(promptPartOf('summary').defaultValue).toBe(SUMMARY_PROMPT_NOTE);
  });
});

describe('system prompt overrides normalization and validation', () => {
  it('trims, normalizes line endings, drops invalid/unknown/identical entries', () => {
    const source = {
      base: '  第一行\r\n第二行  ',
      short: `  ${promptPartOf('short').defaultValue}  `,
      idea: '',
      framework: '字'.repeat(promptPartOf('framework').maxChars + 1),
      plan: 42,
      extra: 'ignore me',
    };
    expect(normalizePromptOverrides(source)).toEqual({ base: '第一行\n第二行' });
    expect(normalizePromptOverrides(null)).toEqual({});
    expect(normalizePromptOverrides(['base'])).toEqual({});
  });

  it('reports empty and over-limit parts at save time', () => {
    expect(findPromptValidationIssue({ base: '   ' })).toEqual({
      key: 'base',
      message: '「基础助手提示词」不能为空；可点「恢复本段默认」',
    });
    const long = '字'.repeat(promptPartOf('web').maxChars + 1);
    expect(findPromptValidationIssue({ web: long })).toEqual({
      key: 'web',
      message: `「联网搜索指引」最多 8000 字（当前 8001 字，超出 1 字）`,
    });
    expect(findPromptValidationIssue({ base: '自定义基础', short: '自定义短篇' })).toBeNull();
    expect(effectivePromptText('idea', {})).toBe(promptPartOf('idea').defaultValue);
    expect(isPromptPartModified('base', { base: ` ${BASE_PROMPT} ` })).toBe(false);
    expect(isPromptPartModified('base', { base: '自定义基础' })).toBe(true);
  });

  it('tracks effective draft changes for unsaved-close confirmation', () => {
    expect(isPromptOverridesDirty({ base: '自定义' }, { base: '自定义 ' })).toBe(false);
    expect(isPromptOverridesDirty({ base: '自定义' }, {})).toBe(true);
    expect(isPromptOverridesDirty({ base: '' }, {})).toBe(true);
    expect(isPromptOverridesDirty({ base: BASE_PROMPT }, {})).toBe(false);
  });
});

describe('buildSystemPrompt and turn context apply overrides', () => {
  const overrides: PromptOverrides = {
    base: 'BASE-自定义',
    idea: 'IDEA-自定义',
    framework: 'FRAMEWORK-自定义',
    short: 'SHORT-自定义',
    long: 'LONG-自定义',
    summary: 'SUMMARY-自定义',
    plan: 'PLAN-自定义',
    web: 'WEB-自定义',
  };

  it('replaces the selected mode section and falls back to defaults when absent', () => {
    expect(buildSystemPrompt(null)).toContain(BASE_PROMPT);
    expect(buildSystemPrompt('short')).toContain(promptPartOf('short').defaultValue);
    expect(buildSystemPrompt(null, undefined, { promptOverrides: overrides })).toContain('BASE-自定义');
    expect(buildSystemPrompt('short', undefined, { promptOverrides: overrides })).toContain('SHORT-自定义');
    expect(buildSystemPrompt('long', undefined, { promptOverrides: overrides })).toContain('LONG-自定义');
    expect(buildSystemPrompt('idea', undefined, { promptOverrides: overrides })).toContain('IDEA-自定义');
    expect(buildSystemPrompt('short', undefined, { promptOverrides: overrides })).not.toContain(BASE_PROMPT);
  });

  it('uses overrides for summary note, plan policy and enabled web guidance only', () => {
    const withSummary = buildSystemPrompt('framework', '旧消息概要', { promptOverrides: overrides });
    expect(withSummary).toContain('## 此前对话摘要\n旧消息概要\nSUMMARY-自定义');
    expect(withSummary).toContain('FRAMEWORK-自定义');
    const planned = buildSystemPrompt(null, undefined, {
      planMode: true,
      promptOverrides: overrides,
    });
    expect(planned).toContain('PLAN-自定义');
    expect(planned).not.toContain('WEB-自定义');
    const online = buildSystemPrompt(null, undefined, {
      webToolsEnabled: true,
      promptOverrides: overrides,
    });
    expect(online).toContain('WEB-自定义');
    expect(buildSystemPrompt(null, undefined, { webToolsEnabled: false, promptOverrides: overrides })).not.toContain(
      'WEB-自定义',
    );
  });

  it('applies the web override to the per-turn task card as well', () => {
    const context = buildTurnContext({
      works: [],
      work: null,
      documents: [],
      mode: 'short',
      webToolsEnabled: true,
      promptOverrides: { web: 'WEB-TURN-自定义' },
    });
    expect(context).toContain('WEB-TURN-自定义');
    expect(context).not.toContain('【联网工具】');
  });

  it('drops stale default mode and plan reminders from the task card when overridden', () => {
    const overrideContext = buildTurnContext({
      works: [],
      work: null,
      documents: [],
      mode: 'long',
      planMode: true,
      promptOverrides: { long: 'LONG-自定义', plan: 'PLAN-自定义' },
    });
    expect(overrideContext).toContain('当前技能：长篇。本节已由作者在系统提示词中自定义');
    expect(overrideContext).not.toContain('写新章前先 get_story_context');
    expect(overrideContext).not.toContain('计划模式生效：只读探索');
    const defaultContext = buildTurnContext({
      works: [],
      work: null,
      documents: [],
      mode: 'long',
      planMode: true,
    });
    expect(defaultContext).toContain('写新章前先 get_story_context');
    expect(defaultContext).toContain('计划模式生效：只读探索');
  });

  it('passes overrides through runAgentTurn to the system message sent upstream', async () => {
    const repo = createMemoryRepository();
    const session = await repo.createSession({ mode: 'long' });
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return textStream('收到。');
    }) as typeof fetch;
    const result = await runAgentTurn({
      repo,
      session,
      userText: '继续写',
      settings: SETTINGS,
      fetchImpl,
      promptOverrides: { base: 'BASE-上行', long: 'LONG-上行' },
    });
    expect(result.error).toBeNull();
    const messages = bodies[0]?.messages as Array<{ role: string; content: unknown }>;
    const system = messages.find((message) => message.role === 'system');
    expect(JSON.stringify(system)).toContain('BASE-上行');
    expect(JSON.stringify(system)).toContain('LONG-上行');
    expect(JSON.stringify(system)).not.toContain('你是 Novel Harness');
  });
});

async function expectPersistence(repo: {
  getPromptOverrides: () => Promise<PromptOverrides>;
  savePromptOverrides: (overrides: PromptOverrides) => Promise<void>;
}): Promise<void> {
  expect(await repo.getPromptOverrides()).toEqual({});
  await repo.savePromptOverrides({ base: '  自定义基础  ', short: promptPartOf('short').defaultValue });
  expect(await repo.getPromptOverrides()).toEqual({ base: '自定义基础' });
  await repo.savePromptOverrides({ base: '' });
  expect(await repo.getPromptOverrides()).toEqual({});
}

describe('system prompt overrides persistence', () => {
  it('persists normalized overrides in memory and IndexedDB repositories', async () => {
    await expectPersistence(createMemoryRepository());
    const name = `novel-harness-prompts-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const db = await openHarnessDatabase(name);
    try {
      await expectPersistence(createIdbRepository(db));
    } finally {
      db.close();
      await deleteHarnessDatabase(name);
    }
  });
});

describe('system prompts settings UI', () => {
  it('renders the list, selected default text, counter and reset control server-side', () => {
    const html = renderToStaticMarkup(
      createElement(SystemPromptsSettings, {
        value: {},
        selectedKey: 'base',
        onSelectKey: () => undefined,
        onChange: () => undefined,
      }),
    );
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('提示词段落');
    expect(html).toContain('全部默认');
    expect(html).toContain('基础助手提示词');
    expect(html).toContain('联网搜索指引');
    expect(html).toContain('默认文案');
    expect(html).toContain('恢复本段默认');
    expect(html).toContain('保存后下一轮生效');
    expect(html).toContain('动态内容由程序注入');
  });

  it('shows custom state and validation feedback for the selected part', () => {
    const custom = renderToStaticMarkup(
      createElement(SystemPromptsSettings, {
        value: { short: '自定义短篇提示词' },
        selectedKey: 'short',
        onSelectKey: () => undefined,
        onChange: () => undefined,
      }),
    );
    expect(custom).toContain('自定义短篇提示词');
    expect(custom).toContain('已自定义');
    expect(custom).toContain('1 段已自定义');
    const invalid = renderToStaticMarkup(
      createElement(SystemPromptsSettings, {
        value: { base: '   ' },
        selectedKey: 'base',
        onSelectKey: () => undefined,
        onChange: () => undefined,
      }),
    );
    expect(invalid).toContain('role="status"');
    expect(invalid).toContain('aria-invalid="true"');
    expect(invalid).toContain('prompt-editor__textarea--invalid');
    expect(invalid).toContain('「基础助手提示词」不能为空');
  });

  it('exposes the system prompt tab in settings without changing existing save contract', () => {
    const html = renderToStaticMarkup(
      createElement(SettingsDialog, {
        open: true,
        catalog: createDefaultModelCatalog(100),
        preferences: DEFAULT_GENERATION_PREFERENCES,
        promptOverrides: { short: '自定义' },
        repo: null,
        onClose: () => undefined,
        onSave: () => undefined,
      }),
    );
    expect(html).toContain('id="settings-tab-prompts"');
    expect(html).toContain('系统提示词');
    expect(html).toContain('aria-controls="settings-panel-prompts"');
  });
});
