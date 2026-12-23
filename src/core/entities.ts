import type { EntityKind, EntityStateEvent, EntityStateEventMode, WorkEntity } from './types.js';

/** 作品级设定卡的简化分类（对应旧项目七类设定卡，合并力量体系/金手指到 power）。 */
export const ENTITY_KINDS: readonly EntityKind[] = ['character', 'location', 'faction', 'item', 'power', 'other'];

export const ENTITY_KIND_LABELS: Readonly<Record<EntityKind, string>> = {
  character: '人物',
  location: '地点',
  faction: '势力',
  item: '物品',
  power: '力量体系',
  other: '其他',
};

export const ENTITY_NAME_MAX_CHARS = 60;
export const ENTITY_ALIAS_MAX_COUNT = 8;
export const ENTITY_ALIAS_MAX_CHARS = 24;
export const ENTITY_SUMMARY_MAX_CHARS = 160;
export const ENTITY_DETAILS_MAX_CHARS = 12_000;
export const ENTITY_MAX_PER_WORK = 120;

export const ENTITY_INDEX_MAX_ITEMS = 24;
export const ENTITY_INDEX_MAX_CHARS = 1_600;
export const ENTITY_DIGEST_MAX_CHARS = 4_800;

/** 状态事件（Progressions 简化）：锚定章节的追加/替换，不覆盖旧事件。 */
export const ENTITY_STATE_EVENT_CONTENT_MAX_CHARS = 600;
export const ENTITY_STATE_EVENT_SCENE_MAX_CHARS = 60;
export const ENTITY_STATE_EVENTS_MAX_COUNT = 100;
export const ENTITY_STATE_CHAPTER_MIN = 1;
export const ENTITY_STATE_CHAPTER_MAX = 9_999;
export const ENTITY_STATE_EVENT_MODES: readonly EntityStateEventMode[] = ['addition', 'replacement'];
export const ENTITY_STATE_MODE_LABELS: Readonly<Record<EntityStateEventMode, string>> = {
  addition: '追加',
  replacement: '替换',
};

export interface EntityFields {
  kind: EntityKind;
  name: string;
  aliases: string[];
  summary: string;
  details: string;
}

export type EntityValidation =
  | { ok: true; value: EntityFields }
  | { ok: false; message: string };

export function isEntityKind(value: string): value is EntityKind {
  return (ENTITY_KINDS as readonly string[]).includes(value);
}

function stringChars(text: string): number {
  return Array.from(text).length;
}

function cleanInline(text: string | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * 别名可来自数组或 “、，,/|” 分隔的字符串；去掉与正式名重复的部分，
 * 大小写不敏感去重，并保留首次出现的顺序。
 */
export function normalizeAliases(
  raw: readonly string[] | string | undefined,
  name = '',
): { ok: true; aliases: string[] } | { ok: false; message: string } {
  const parts =
    raw === undefined
      ? []
      : (typeof raw === 'string' ? [raw] : raw).flatMap((item) => item.split(/[,，、;；/|\n]+/));
  const nameKey = cleanInline(name).toLowerCase();
  const seen = new Set<string>();
  const aliases: string[] = [];
  for (const part of parts) {
    const alias = part.replace(/\s+/g, ' ').trim();
    if (alias === '') continue;
    if (stringChars(alias) > ENTITY_ALIAS_MAX_CHARS) {
      return { ok: false, message: `别名「${Array.from(alias).slice(0, 12).join('')}…」过长，最多 ${ENTITY_ALIAS_MAX_CHARS} 字` };
    }
    const key = alias.toLowerCase();
    if (key === nameKey || seen.has(key)) continue;
    seen.add(key);
    aliases.push(alias);
  }
  if (aliases.length > ENTITY_ALIAS_MAX_COUNT) {
    return { ok: false, message: `别名最多 ${ENTITY_ALIAS_MAX_COUNT} 个` };
  }
  return { ok: true, aliases };
}

export function validateEntityFields(input: {
  kind: string;
  name?: string;
  aliases?: readonly string[] | string;
  summary?: string;
  details?: string;
}): EntityValidation {
  if (!isEntityKind(input.kind)) {
    return { ok: false, message: `设定类型必须是 ${ENTITY_KINDS.join(' / ')} 之一` };
  }
  const name = cleanInline(input.name);
  if (name === '') return { ok: false, message: '设定名称不能为空' };
  if (stringChars(name) > ENTITY_NAME_MAX_CHARS) {
    return { ok: false, message: `设定名称最多 ${ENTITY_NAME_MAX_CHARS} 字` };
  }
  const summary = cleanInline(input.summary);
  if (stringChars(summary) > ENTITY_SUMMARY_MAX_CHARS) {
    return { ok: false, message: `一句话摘要最多 ${ENTITY_SUMMARY_MAX_CHARS} 字` };
  }
  const details = (input.details ?? '').replace(/\r\n/g, '\n').trim();
  if (stringChars(details) > ENTITY_DETAILS_MAX_CHARS) {
    return { ok: false, message: `设定详情最多 ${ENTITY_DETAILS_MAX_CHARS} 字，较长背景可写进作品文档` };
  }
  const aliasResult = normalizeAliases(input.aliases, name);
  if (!aliasResult.ok) return aliasResult;
  return { ok: true, value: { kind: input.kind, name, aliases: aliasResult.aliases, summary, details } };
}

/** 同名或别名冲突：新名称不能撞上已有实体的名称/别名，新别名也不能撞上已有名称。 */
export function findEntityConflict(
  entities: readonly WorkEntity[],
  fields: Pick<EntityFields, 'name' | 'aliases'>,
  exceptId?: string,
): WorkEntity | null {
  const incoming = new Set([fields.name.toLowerCase(), ...fields.aliases.map((alias) => alias.toLowerCase())]);
  for (const entity of entities) {
    if (entity.id === exceptId) continue;
    const existing = [entity.name, ...entity.aliases].map((item) => item.toLowerCase());
    if (existing.some((item) => incoming.has(item))) return entity;
  }
  return null;
}

export interface EntityStateEventFields {
  chapter: number;
  scene?: string;
  mode: EntityStateEventMode;
  content: string;
}

export type EntityStateEventValidation =
  | { ok: true; value: EntityStateEventFields }
  | { ok: false; message: string };

/** 校验一条状态事件（锚定章、addition/replacement、内容长度与可选场景标签）。 */
export function validateEntityStateEvent(input: {
  chapter: unknown;
  mode: unknown;
  content: unknown;
  scene?: unknown;
}): EntityStateEventValidation {
  if (
    typeof input.chapter !== 'number' ||
    !Number.isInteger(input.chapter) ||
    input.chapter < ENTITY_STATE_CHAPTER_MIN ||
    input.chapter > ENTITY_STATE_CHAPTER_MAX
  ) {
    return { ok: false, message: `状态事件章节需为 ${ENTITY_STATE_CHAPTER_MIN}–${ENTITY_STATE_CHAPTER_MAX} 的整数` };
  }
  if (typeof input.mode !== 'string' || !(ENTITY_STATE_EVENT_MODES as readonly string[]).includes(input.mode)) {
    return { ok: false, message: '状态事件模式必须是 addition（追加）或 replacement（替换）' };
  }
  if (typeof input.content !== 'string') return { ok: false, message: '状态事件需要文字内容' };
  const content = input.content.replace(/\r\n/g, '\n').trim();
  if (content === '') return { ok: false, message: '状态事件内容不能为空' };
  if (stringChars(content) > ENTITY_STATE_EVENT_CONTENT_MAX_CHARS) {
    return { ok: false, message: `状态事件内容最多 ${ENTITY_STATE_EVENT_CONTENT_MAX_CHARS} 字` };
  }
  let scene: string | undefined;
  if (input.scene !== undefined && input.scene !== null) {
    if (typeof input.scene !== 'string') return { ok: false, message: '状态事件的场景标签必须是文字' };
    const cleaned = cleanInline(input.scene);
    if (stringChars(cleaned) > ENTITY_STATE_EVENT_SCENE_MAX_CHARS) {
      return { ok: false, message: `状态事件的场景标签最多 ${ENTITY_STATE_EVENT_SCENE_MAX_CHARS} 字` };
    }
    if (cleaned !== '') scene = cleaned;
  }
  return {
    ok: true,
    value: {
      chapter: input.chapter,
      mode: input.mode as EntityStateEventMode,
      content,
      ...(scene === undefined ? {} : { scene }),
    },
  };
}

/** 按章节升序、同章按记录时间/原顺序稳定排序（乱序补记不影响推导）。 */
export function orderedEntityStateEvents(events: readonly EntityStateEvent[]): EntityStateEvent[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort(
      (left, right) =>
        left.event.chapter - right.event.chapter ||
        left.event.createdAt - right.event.createdAt ||
        left.index - right.index,
    )
    .map((item) => item.event);
}

export interface EntityStateView {
  /** 截至 asOfChapter（含；不传为全部）已应用的事件，按章节顺序。 */
  timeline: EntityStateEvent[];
  /** 推导出的生效状态事实：addition 追加，replacement 清空旧状态后放入本条。 */
  activeFacts: string[];
}

/** 推导设定卡截至某章（缺省最新）的生效状态；只读、不修改事件。 */
export function entityStateAsOf(
  entity: Pick<WorkEntity, 'stateEvents'>,
  asOfChapter?: number,
): EntityStateView {
  const events = entity.stateEvents ?? [];
  const filtered =
    asOfChapter === undefined ? [...events] : events.filter((event) => event.chapter <= asOfChapter);
  const timeline = orderedEntityStateEvents(filtered);
  const activeFacts: string[] = [];
  for (const event of timeline) {
    if (event.mode === 'replacement') activeFacts.length = 0;
    if (!activeFacts.includes(event.content)) activeFacts.push(event.content);
  }
  return { timeline, activeFacts };
}

/** 设定卡状态时间线与推导状态的可读文本行；没有事件且未指定 asOfChapter 时返回空数组。 */
export function renderEntityStateLines(
  entity: Pick<WorkEntity, 'stateEvents'>,
  asOfChapter?: number,
): string[] {
  const events = entity.stateEvents ?? [];
  if (events.length === 0 && asOfChapter === undefined) return [];
  if (events.length === 0) {
    return [`状态事件：尚未记录（截至第 ${asOfChapter} 章没有事件；以上详情为初始设定/自由补充）。`];
  }
  const view = entityStateAsOf(entity, asOfChapter);
  const scope = asOfChapter === undefined ? '全部已记录事件' : `截至第 ${asOfChapter} 章`;
  const lines = [`状态时间线（${scope}，按章节排序；追加=保留旧状态，替换=覆盖此前状态）：`];
  if (view.timeline.length === 0) lines.push(`- （${scope}尚无生效事件）`);
  for (const event of view.timeline) {
    lines.push(
      `- 第 ${event.chapter} 章${event.scene === undefined ? '' : `（${event.scene}）`} [${ENTITY_STATE_MODE_LABELS[event.mode]}] ${event.content}`,
    );
  }
  const stateLabel = asOfChapter === undefined ? '最新' : `截至第 ${asOfChapter} 章`;
  lines.push(
    `由事件推导的状态（${stateLabel}）：${view.activeFacts.length > 0 ? view.activeFacts.join('；') : '（无生效事实）'}`,
  );
  return lines;
}

/** 复制状态事件数组（防止仓储返回的数组被调用方原地修改）。 */
export function cloneEntityStateEvents(
  events: readonly EntityStateEvent[] | undefined,
): EntityStateEvent[] | undefined {
  return events === undefined ? undefined : events.map((event) => ({ ...event }));
}

export function formatEntityIndexLine(entity: WorkEntity): string {
  const kind = ENTITY_KIND_LABELS[entity.kind];
  const summary = entity.summary.trim() === '' ? '（暂无摘要）' : entity.summary;
  const aliases = entity.aliases.length > 0 ? `；别名：${entity.aliases.join('、')}` : '';
  return `- [${kind}] ${entity.name}（id: ${entity.id}${aliases}）：${summary}${entity.locked === true ? '（已锁定）' : ''}`;
}

export function formatEntityDetail(entity: WorkEntity, asOfChapter?: number): string {
  const lines = [
    `【${ENTITY_KIND_LABELS[entity.kind]}】${entity.name}（id: ${entity.id}）${entity.locked === true ? '【已锁定】' : ''}`,
    `别名：${entity.aliases.length > 0 ? entity.aliases.join('、') : '（无）'}`,
    `摘要：${entity.summary === '' ? '（暂无）' : entity.summary}`,
    '详情：',
    entity.details === '' ? '（暂无详情）' : entity.details,
  ];
  const stateLines = renderEntityStateLines(entity, asOfChapter);
  if (stateLines.length > 0) lines.push('', ...stateLines);
  return lines.join('\n');
}

/** 供每轮 turn context 的轻量索引：不含详情正文，避免把整本设定集塞进上下文。 */
export function renderEntityIndex(
  entities: readonly WorkEntity[],
  options: { maxItems?: number; maxChars?: number } = {},
): string {
  if (entities.length === 0) return '';
  const maxItems = options.maxItems ?? ENTITY_INDEX_MAX_ITEMS;
  const maxChars = options.maxChars ?? ENTITY_INDEX_MAX_CHARS;
  const kindRank = new Map(ENTITY_KINDS.map((kind, index) => [kind, index]));
  const sorted = [...entities].sort(
    (left, right) =>
      (kindRank.get(left.kind) ?? 99) - (kindRank.get(right.kind) ?? 99) ||
      left.name.localeCompare(right.name, 'zh-Hans-CN'),
  );
  const lines = ['<story_entities>', '当前作品的结构化设定卡索引（只作速查，不含完整详情）：'];
  let used = 0;
  let taken = 0;
  for (const entity of sorted) {
    if (taken >= maxItems) break;
    const line = formatEntityIndexLine(entity);
    const cost = stringChars(line) + 1;
    if (taken > 0 && used + cost > maxChars) break;
    lines.push(line);
    used += cost;
    taken += 1;
  }
  const remaining = sorted.length - taken;
  if (remaining > 0) {
    lines.push(`- ……还有 ${remaining} 个设定未列出，可用 list_entities 查看`);
  }
  lines.push(
    '需要具体事实、语言习惯或硬约束时先 get_entity 读详情；不要改动未冲突的旧设定，写新章时检查是否与这些设定矛盾。',
    '设定状态变化用 get_entity（可传 asOfChapter 查截至某章）确认，并用 record_entity_state 追加/替换事件；不要覆盖旧事件或静默改写详情。',
    '</story_entities>',
  );
  return lines.join('\n');
}

/** 给 get_story_context 的较完整设定摘要（含详情，总量截断）。 */
export function renderEntityDigest(
  entities: readonly WorkEntity[],
  maxChars = ENTITY_DIGEST_MAX_CHARS,
  asOfChapter?: number,
): string {
  if (entities.length === 0) return '';
  const kindRank = new Map(ENTITY_KINDS.map((kind, index) => [kind, index]));
  const sorted = [...entities].sort(
    (left, right) =>
      (kindRank.get(left.kind) ?? 99) - (kindRank.get(right.kind) ?? 99) ||
      left.name.localeCompare(right.name, 'zh-Hans-CN'),
  );
  const lines: string[] = [`## 结构化设定卡（${sorted.length} 张）`];
  let used = 0;
  let omitted = 0;
  for (const entity of sorted) {
    const blockLines = [
      `### [${ENTITY_KIND_LABELS[entity.kind]}] ${entity.name}（id: ${entity.id}）`,
      `别名：${entity.aliases.length > 0 ? entity.aliases.join('、') : '（无）'}`,
      `摘要：${entity.summary === '' ? '（暂无）' : entity.summary}`,
      entity.details === '' ? '详情：（暂无）' : `详情：\n${entity.details}`,
    ];
    if ((entity.stateEvents ?? []).length > 0) {
      const state = entityStateAsOf(entity, asOfChapter);
      const stateLabel = asOfChapter === undefined ? '最新' : `截至第 ${asOfChapter} 章`;
      blockLines.push(
        `事件推导状态（${stateLabel}）：${state.activeFacts.length > 0 ? state.activeFacts.join('；') : '（尚无生效事实）'}`,
      );
    }
    const block = blockLines.join('\n');
    const cost = stringChars(block) + 2;
    if (used + cost > maxChars) {
      omitted += 1;
      continue;
    }
    lines.push(block);
    used += cost;
  }
  if (omitted > 0) {
    lines.push(`（还有 ${omitted} 张设定因篇幅未展开，可用 list_entities / get_entity 按需查看）`);
  }
  return lines.join('\n');
}
