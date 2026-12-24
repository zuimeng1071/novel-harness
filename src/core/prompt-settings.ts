import { SKILLS } from './modes.js';
import { PLAN_POLICY } from './plan.js';
import { BASE_PROMPT, SUMMARY_PROMPT_NOTE } from './prompts.js';
import { WEB_TOOLS_PROMPT_GUIDANCE } from './web-tools.js';

export const PROMPT_PART_KEYS = ['base', 'idea', 'framework', 'short', 'long', 'summary', 'plan', 'web'] as const;
export const BASE_PROMPT_MAX_CHARS = 20000;
export const PROMPT_PART_MAX_CHARS = 8000;

export type PromptPartKey = (typeof PROMPT_PART_KEYS)[number];
export type PromptOverrides = Partial<Record<PromptPartKey, string>>;

export interface PromptPartDefinition {
  key: PromptPartKey;
  label: string;
  group: '基础' | '模式' | '按需';
  description: string;
  maxChars: number;
  defaultValue: string;
}

export const PROMPT_PARTS: readonly PromptPartDefinition[] = [
  {
    key: 'base',
    label: '基础助手提示词',
    group: '基础',
    description: '每轮首先发送：身份、工具与保存规则、长期一致性、默认文风与去 AI 味写法。',
    maxChars: BASE_PROMPT_MAX_CHARS,
    defaultValue: BASE_PROMPT,
  },
  {
    key: 'idea',
    label: '脑洞',
    group: '模式',
    description: '选择「脑洞」模式时追加：给方向的方式与整理节奏。',
    maxChars: PROMPT_PART_MAX_CHARS,
    defaultValue: SKILLS.idea.prompt,
  },
  {
    key: 'framework',
    label: '框架',
    group: '模式',
    description: '选择「框架」模式时追加：搭建故事框架与保存要求。',
    maxChars: PROMPT_PART_MAX_CHARS,
    defaultValue: SKILLS.framework.prompt,
  },
  {
    key: 'short',
    label: '短篇',
    group: '模式',
    description: '选择「短篇」模式时追加：一次成篇、篇幅与保存要求。',
    maxChars: PROMPT_PART_MAX_CHARS,
    defaultValue: SKILLS.short.prompt,
  },
  {
    key: 'long',
    label: '长篇',
    group: '模式',
    description: '选择「长篇」模式时追加：逐章写作、保存与连续性同步要求。',
    maxChars: PROMPT_PART_MAX_CHARS,
    defaultValue: SKILLS.long.prompt,
  },
  {
    key: 'summary',
    label: '对话摘要说明',
    group: '按需',
    description: '会话被压缩后附在摘要末尾：说明摘要只覆盖旧消息，不是新指令。',
    maxChars: PROMPT_PART_MAX_CHARS,
    defaultValue: SUMMARY_PROMPT_NOTE,
  },
  {
    key: 'plan',
    label: '计划模式策略',
    group: '按需',
    description: '开启计划模式后追加：先只读探索，提交完整计划并等待作者批准。',
    maxChars: PROMPT_PART_MAX_CHARS,
    defaultValue: PLAN_POLICY,
  },
  {
    key: 'web',
    label: '联网搜索指引',
    group: '按需',
    description: '配置并启用联网搜索后追加：何时搜索、如何核对网页内容与标注来源。',
    maxChars: PROMPT_PART_MAX_CHARS,
    defaultValue: WEB_TOOLS_PROMPT_GUIDANCE,
  },
];

export interface PromptValidationIssue {
  key: PromptPartKey;
  message: string;
}

const PROMPT_PART_BY_KEY: ReadonlyMap<PromptPartKey, PromptPartDefinition> = new Map(
  PROMPT_PARTS.map((part) => [part.key, part]),
);

/** 按 key 取段落定义；key 来自固定联合类型，映射始终存在。 */
export function promptPartOf(key: PromptPartKey): PromptPartDefinition {
  return PROMPT_PART_BY_KEY.get(key) as PromptPartDefinition;
}

/** 统一换行并去掉首尾空白，保存和计数都用同一口径。 */
export function normalizePromptText(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim();
}

/** 按归一化后的字符数计数。 */
export function promptCharCount(text: string): number {
  return Array.from(normalizePromptText(text)).length;
}

/** 返回该段生效文案：有覆盖用覆盖，否则用内置默认。 */
export function effectivePromptText(key: PromptPartKey, overrides: PromptOverrides = {}): string {
  const override = overrides[key];
  return override === undefined ? promptPartOf(key).defaultValue : override;
}

/** 归一化后是否与内置默认文案不同。 */
export function isPromptPartModified(key: PromptPartKey, overrides: PromptOverrides = {}): boolean {
  return normalizePromptText(effectivePromptText(key, overrides)) !== normalizePromptText(promptPartOf(key).defaultValue);
}

/** 只保留合法、非空、与默认不同且未超长的覆盖项，供读取与保存时归一化。 */
export function normalizePromptOverrides(raw: unknown): PromptOverrides {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const source = raw as Record<string, unknown>;
  const normalized: PromptOverrides = {};
  for (const part of PROMPT_PARTS) {
    const value = source[part.key];
    if (typeof value !== 'string') continue;
    const text = normalizePromptText(value);
    if (text === '' || text === normalizePromptText(part.defaultValue)) continue;
    if (promptCharCount(text) > part.maxChars) continue;
    normalized[part.key] = text;
  }
  return normalized;
}

/** 校验单段文案；合法返回 null，否则返回可直接展示的错误说明。 */
export function validatePromptText(part: PromptPartDefinition, raw: string): string | null {
  const text = normalizePromptText(raw);
  if (text === '') return `「${part.label}」不能为空；可点「恢复本段默认」`;
  const chars = promptCharCount(text);
  if (chars <= part.maxChars) return null;
  return `「${part.label}」最多 ${part.maxChars} 字（当前 ${chars} 字，超出 ${chars - part.maxChars} 字）`;
}

/** 按界面顺序找出第一段不合法的覆盖项。 */
export function findPromptValidationIssue(overrides: PromptOverrides): PromptValidationIssue | null {
  for (const part of PROMPT_PARTS) {
    const raw = overrides[part.key];
    if (raw === undefined) continue;
    const message = validatePromptText(part, raw);
    if (message !== null) return { key: part.key, message };
  }
  return null;
}
