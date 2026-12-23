import type { Skill } from './types.js';
import { isReservedSkillCommand, renderSkillContent } from './skills.js';
import {
  sessionModeLabel,
  SESSION_MODE_LABELS,
  skillAppliesToSessionMode,
  type SessionMode,
} from './session-mode.js';

export type SlashItemKind = 'command' | 'skill';

export interface SlashItem {
  id: string;
  kind: SlashItemKind;
  /** 输入框里显示的 token：系统命令如 /goal；Skill 为 /<name>（如 /gulong）。 */
  token: string;
  /** 主标签：命令即 token；Skill 为标题。 */
  label: string;
  /** 副说明（命令做什么 / Skill 适用说明）。 */
  hint: string;
  /** 选中后插入输入框的完整文本（带尾随空格便于继续输入请求）。 */
  insertText: string;
}

const SLASH_COMMANDS: readonly SlashItem[] = [
  {
    id: 'goal',
    kind: 'command',
    token: '/goal',
    label: '/goal',
    hint: '查看当前长期目标',
    insertText: '/goal ',
  },
  {
    id: 'goal-resume',
    kind: 'command',
    token: '/goal resume',
    label: '/goal resume',
    hint: '继续/重新授权自动续行长期目标',
    insertText: '/goal resume ',
  },
  {
    id: 'goal-pause',
    kind: 'command',
    token: '/goal pause',
    label: '/goal pause',
    hint: '暂停长期目标自动续行',
    insertText: '/goal pause ',
  },
  {
    id: 'goal-edit',
    kind: 'command',
    token: '/goal edit',
    label: '/goal edit',
    hint: '修改长期目标描述',
    insertText: '/goal edit ',
  },
  {
    id: 'goal-clear',
    kind: 'command',
    token: '/goal clear',
    label: '/goal clear',
    hint: '清除当前长期目标',
    insertText: '/goal clear ',
  },
  {
    id: 'goal-start',
    kind: 'command',
    token: '/goal',
    label: '开始长期目标…',
    hint: '输入要持续自动推进的目标（例如：写完《长夜行》第一卷十章）',
    insertText: '/goal ',
  },
  {
    id: 'plan',
    kind: 'command',
    token: '/plan',
    label: '/plan',
    hint: '进入计划模式，先探索并提交计划等待批准',
    insertText: '/plan ',
  },
  {
    id: 'plan-off',
    kind: 'command',
    token: '/plan off',
    label: '/plan off',
    hint: '退出计划模式',
    insertText: '/plan off ',
  },
  {
    id: 'compact',
    kind: 'command',
    token: '/compact',
    label: '/compact',
    hint: '压缩当前会话上下文',
    insertText: '/compact ',
  },
];

function clip(text: string, maxChars: number): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  return chars.length <= maxChars ? chars.join('') : `${chars.slice(0, maxChars).join('')}…`;
}

/**
 * 输入框“/”补全：query 为当前无空白草稿（必须以 / 开头）。
 * - 系统命令按 token 前缀/包含匹配；
 * - Skill 使用其自己的命令 `/name`（DSH 交互，不是 /skill name），只列启用且适用当前模式的；
 *   支持按 name 前缀或中文标题匹配。
 */
export function filterSlashItems(
  query: string,
  skills: readonly Skill[],
  mode: SessionMode | null = null,
): SlashItem[] {
  if (!query.startsWith('/')) return [];
  const normalized = query.toLowerCase();
  const search = normalized.slice(1);
  const items: SlashItem[] = [];
  for (const command of SLASH_COMMANDS) {
    const token = command.token.toLowerCase();
    if (
      normalized === '/' ||
      token.startsWith(normalized) ||
      command.insertText.toLowerCase().startsWith(normalized) ||
      normalized.startsWith(`${token} `)
    ) {
      items.push(command);
    }
  }
  for (const skill of skills) {
    if (!skill.enabled || !skillAppliesToSessionMode(skill.modes, mode)) continue;
    const name = skill.name.toLowerCase();
    const title = skill.title.toLowerCase();
    if (normalized === '/' || name.startsWith(search) || title.includes(search) || name.includes(search)) {
      items.push({
        id: `skill:${skill.name}`,
        kind: 'skill',
        token: `/${skill.name}`,
        label: skill.title,
        hint: clip(skill.description, 86),
        insertText: `/${skill.name} `,
      });
    }
  }
  return items;
}

export interface SkillInvocation {
  /** 斜杠后的 Skill 命令（不含 /，小写）；名称即 Skill.name。 */
  command: string;
  /** 命令后的其余请求文本（可为空）。 */
  rest: string;
}

/** 解析 `/xxx [请求]`：xxx 为 Skill 命令；系统命令与旧 `/skill xxx` 不在此处理。 */
export function parseSkillInvocation(text: string): SkillInvocation | null {
  const match = /^\/([a-z][a-z0-9-]{0,39})(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (match === null) return null;
  const command = match[1]!.toLowerCase();
  if (isReservedSkillCommand(command)) return null;
  return { command, rest: (match[2] ?? '').trim() };
}

/** 旧版 `/skill <name>` 写法：给出迁移提示，不再作为加载命令。 */
export function isLegacySkillSyntax(text: string): boolean {
  return /^\/skill(?:\s|$)/i.test(text.trim());
}

export interface SkillInvocationResolution {
  skill: Skill | null;
  /** 命令命中某个 Skill（但可能停用或当前模式不适用）。 */
  matched: boolean;
  disabled: boolean;
  wrongMode: boolean;
  /** 命中的 Skill 的适用模式（若存在）。 */
  modes: SessionMode[];
  /** 当前会话模式可用的启用 Skill 命令列表。 */
  available: string;
}

/** 根据 /命令、启停、适用模式解析用户显式调用。命令匹配严格按 Skill.name（不区分大小写）。 */
export function resolveSkillInvocation(
  skills: readonly Skill[],
  command: string,
  mode: SessionMode | null,
): SkillInvocationResolution {
  const wanted = command.trim().toLowerCase();
  const available = skills
    .filter((skill) => skill.enabled && skillAppliesToSessionMode(skill.modes, mode))
    .map((skill) => skill.name)
    .join('、');
  const found = skills.find((skill) => skill.name.toLowerCase() === wanted) ?? null;
  if (found === null) {
    return { skill: null, matched: false, disabled: false, wrongMode: false, modes: [], available };
  }
  if (!found.enabled) {
    return { skill: null, matched: true, disabled: true, wrongMode: false, modes: found.modes, available };
  }
  if (!skillAppliesToSessionMode(found.modes, mode)) {
    return { skill: null, matched: true, disabled: false, wrongMode: true, modes: found.modes, available };
  }
  return { skill: found, matched: true, disabled: false, wrongMode: false, modes: found.modes, available };
}

export function describeSkillInvocationRejection(
  command: string,
  resolution: SkillInvocationResolution,
  mode: SessionMode | null,
): string {
  if (resolution.disabled) {
    return `Skill /${command} 已停用；请先在设置 →「Skills」启用。当前模式可用：${resolution.available === '' ? '无' : resolution.available}`;
  }
  if (resolution.wrongMode) {
    const modesText = resolution.modes.map((item) => SESSION_MODE_LABELS[item]).join('、');
    return `Skill /${command} 不适用于当前模式（${sessionModeLabel(mode)}）；它仅适用于：${modesText}。当前模式可用：${resolution.available === '' ? '无' : resolution.available}`;
  }
  return `找不到 Skill /${command}。当前模式可用：${resolution.available === '' ? '无' : resolution.available}`;
}

/**
 * 用户显式 `/xxx` 调用时直接加载正文：把 Skill 的 <skill_content> 内联到 user 消息（模型直接按指引执行，
 * 不再多一步“提示模型去调 load_skill”）；界面气泡/复制/标题通过 metadata.displayText 显示简洁的 `/xxx 请求`。
 */
export function buildSkillInvocationPrompt(skill: Skill, rest: string): string {
  const task =
    rest.trim() === ''
      ? '请确认已加载这个 Skill，并说明接下来会如何按它执行。'
      : rest.trim();
  return [
    `【作者通过 /${skill.name} 显式加载了 Skill：${skill.title}】`,
    renderSkillContent(skill),
    '',
    '请按上面 Skill 的指引完成以下请求：',
    task,
  ].join('\n');
}
