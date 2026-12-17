import type { StyleSkill } from './types.js';

export type SlashItemKind = 'command' | 'skill';

export interface SlashItem {
  id: string;
  kind: SlashItemKind;
  /** 输入框里应显示的 token：命令如 /goal，Skill 如 /skill gulong。 */
  token: string;
  /** 主标签：命令即 token；Skill 为中文标题。 */
  label: string;
  /** 副说明（命令做什么 / Skill 的 name 与适用说明）。 */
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
 * 命令按 token 前缀/包含匹配；文风 Skill 在 `/`、`/skill` 或 name/title 关键词时出现。
 */
export function filterSlashItems(query: string, skills: readonly StyleSkill[]): SlashItem[] {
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
  const showSkills =
    normalized === '/' ||
    search === 'skill' ||
    '/skill'.startsWith(search) ||
    (search !== '' && search !== 'skill' && !search.startsWith('skill '));
  if (showSkills) {
    for (const skill of skills) {
      if (!skill.enabled) continue;
      const name = skill.name.toLowerCase();
      const title = skill.title.toLowerCase();
      const matches =
        normalized === '/' ||
        search === 'skill' ||
        '/skill'.startsWith(search) ||
        name.startsWith(search) ||
        title.includes(search) ||
        name.includes(search);
      if (!matches) continue;
      items.push({
        id: `skill:${skill.name}`,
        kind: 'skill',
        token: `/skill ${skill.name}`,
        label: skill.title,
        hint: `${skill.name} · ${clip(skill.description, 72)}`,
        insertText: `/skill ${skill.name} `,
      });
    }
  }
  return items;
}

export interface SkillRequest {
  /** 用户写下的名称或标题。 */
  name: string;
  /** 其余请求文本（可为空）。 */
  rest: string;
}

/** 解析客户端斜杠命令 `/skill <名称> [请求]`；不是该命令返回 null。 */
export function parseSkillRequest(text: string): SkillRequest | null {
  const match = /^\/skill\s+(\S+)(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (match === null) return null;
  return { name: match[1]!.trim(), rest: (match[2] ?? '').trim() };
}

export function isSkillCommandLike(text: string): boolean {
  return /^\/skill(?:\s|$)/i.test(text.trim());
}

export function findEnabledStyleSkill(
  skills: readonly StyleSkill[],
  nameOrTitle: string,
): { skill: StyleSkill | null; disabled: boolean; available: string } {
  const wanted = nameOrTitle.trim();
  const lower = wanted.toLowerCase();
  const enabled = skills.filter((skill) => skill.enabled);
  const found =
    enabled.find((skill) => skill.name === lower || skill.name === wanted) ??
    enabled.find((skill) => skill.title === wanted);
  if (found !== undefined) return { skill: found, disabled: false, available: enabled.map((skill) => skill.name).join('、') };
  const disabled = skills.some(
    (skill) => !skill.enabled && (skill.name === lower || skill.name === wanted || skill.title === wanted),
  );
  return { skill: null, disabled, available: enabled.map((skill) => skill.name).join('、') };
}

/**
 * 把作者点选的文风 Skill 转成明确请求：先让模型用既有 load_style_skill 工具加载精确 name，
 * 再完成作者原请求；不直接把 Skill 正文塞进用户消息，仍遵守 DSH 式按需加载。
 */
export function buildSkillRequestPrompt(skill: Pick<StyleSkill, 'name' | 'title'>, rest: string): string {
  const task = rest.trim() === '' ? '请确认已加载这个文风 Skill，并说明接下来写作时会如何运用它的语感与节奏。' : rest.trim();
  return [
    `【作者指定文风 Skill：${skill.title}（${skill.name}）】`,
    `请先调用 load_style_skill，传入精确 name="${skill.name}" 加载完整指引，再按该 Skill 完成以下请求：`,
    '',
    task,
  ].join('\n');
}
