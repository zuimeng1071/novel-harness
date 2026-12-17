/**
 * 创作模式枚举（唯一真相源，解耦设计）：
 * - 会话 mode 为枚举值或 null（通用）；
 * - Skill / 规则 / 工具矩阵统一引用这里，不在业务文件里散落字符串字面量；
 * - 运行时既可作为值（SessionMode.Idea）也可作为类型（SessionMode）。
 */
export const SessionMode = {
  Idea: 'idea',
  Framework: 'framework',
  Short: 'short',
  Long: 'long',
} as const;

export type SessionMode = (typeof SessionMode)[keyof typeof SessionMode];

/** 稳定的展示顺序（脑洞 → 框架 → 短篇 → 长篇）。 */
export const SESSION_MODES: readonly SessionMode[] = [
  SessionMode.Idea,
  SessionMode.Framework,
  SessionMode.Short,
  SessionMode.Long,
];

export const SESSION_MODE_LABELS: Readonly<Record<SessionMode, string>> = {
  [SessionMode.Idea]: '脑洞',
  [SessionMode.Framework]: '框架',
  [SessionMode.Short]: '短篇',
  [SessionMode.Long]: '长篇',
};

/** 通用会话 `mode === null` 的展示标签。 */
export const GENERAL_SESSION_MODE_LABEL = '通用';

/** 兼容旧代码/测试的别名。 */
export const SESSION_MODE_VALUES = SESSION_MODES;

export function isSessionMode(value: unknown): value is SessionMode {
  return typeof value === 'string' && (SESSION_MODES as readonly string[]).includes(value);
}

/** 把任意输入规范为 SessionMode 或 null（无效值 → null=通用）。 */
export function normalizeSessionMode(value: unknown): SessionMode | null {
  return isSessionMode(value) ? value : null;
}

export function sessionModeLabel(mode: SessionMode | null): string {
  return mode === null ? GENERAL_SESSION_MODE_LABEL : SESSION_MODE_LABELS[mode];
}

/**
 * 规范化 Skill 适用模式：只保留合法枚举值并按固定顺序去重；结果为空时使用 fallback。
 * 接受数组（['short', 'long']）或分隔字符串（'short,long'、'短篇、长篇'）。
 */
export function normalizeSkillModes(
  value: unknown,
  fallback: readonly SessionMode[] = SESSION_MODES,
): SessionMode[] {
  const rawValues: unknown[] = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value
          .replace(/[\[\]"']/g, '')
          .split(/[,，、\s]+/)
          .filter((part) => part.trim() !== '')
      : [];
  const picked = new Set<SessionMode>();
  for (const raw of rawValues) {
    if (isSessionMode(raw)) {
      picked.add(raw);
      continue;
    }
    if (typeof raw !== 'string') continue;
    const token = raw.trim().toLowerCase();
    const matched = SESSION_MODES.find(
      (mode) => mode === token || SESSION_MODE_LABELS[mode] === raw.trim(),
    );
    if (matched !== undefined) picked.add(matched);
  }
  if (picked.size === 0) return [...new Set(fallback)];
  return SESSION_MODES.filter((mode) => picked.has(mode));
}

/**
 * 某个 Skill 是否适用于当前会话模式：
 * - 通用会话（null）可使用全部启用 Skill；
 * - 具名模式只列出在 modes 中勾选的 Skill。
 */
export function skillAppliesToSessionMode(
  modes: readonly SessionMode[] | undefined,
  sessionMode: SessionMode | null,
): boolean {
  if (sessionMode === null) return true;
  return modes !== undefined && modes.includes(sessionMode);
}
