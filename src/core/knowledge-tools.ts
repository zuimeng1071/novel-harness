import { tool } from 'ai';
import { z } from 'zod';
import {
  ENTITY_ALIAS_MAX_COUNT,
  ENTITY_DETAILS_MAX_CHARS,
  ENTITY_INDEX_MAX_ITEMS,
  ENTITY_KINDS,
  ENTITY_KIND_LABELS,
  ENTITY_MAX_PER_WORK,
  ENTITY_NAME_MAX_CHARS,
  ENTITY_STATE_EVENT_CONTENT_MAX_CHARS,
  ENTITY_STATE_EVENTS_MAX_COUNT,
  ENTITY_STATE_EVENT_SCENE_MAX_CHARS,
  ENTITY_STATE_MODE_LABELS,
  ENTITY_SUMMARY_MAX_CHARS,
  entityStateAsOf,
  validateEntityStateEvent,
  findEntityConflict,
  formatEntityDetail,
  formatEntityIndexLine,
  validateEntityFields,
} from './entities.js';
import {
  formatForeshadowLine,
  FORESHADOW_CONTENT_MAX_CHARS,
  FORESHADOW_RESOLUTION_MAX_CHARS,
  validateForeshadowContent,
  validateForeshadowResolution,
} from './foreshadows.js';
import { findChapterContract, renderChapterContractForPrompt } from './chapter-contract.js';
import { CHAPTER_PLAN_CONFLICT_LABELS, checkChapterPlan } from './chapter-plan-check.js';
import { nextChapterNo } from './workspace.js';
import { newId } from './ids.js';
import { appendWorkEvent } from './events.js';
import { setEntityLock } from './entity-actions.js';
import {
  deleteEntityRecord,
  deleteForeshadowRecord,
  deleteStoryMemoryRecord,
  updateStoryMemoryRecord,
} from './knowledge-corrections.js';
import {
  formatMemoryBlockLine,
  MEMORY_BLOCKS_MAX_PER_WORK,
  MEMORY_CHAPTER_MAX,
  MEMORY_CHAPTER_MIN,
  MEMORY_CONTENT_MAX_CHARS,
  MEMORY_KEY_MAX_CHARS,
  MEMORY_SECTION_LABELS,
  MEMORY_SUBJECT_MAX_CHARS,
  validateMemoryBlockRecord,
} from './memory-blocks.js';
import type { HarnessRepository } from './repository.js';
import {
  normalizeSkillResourcePath,
  renderSkillContent,
  SKILL_NAME_MAX_CHARS,
  SKILL_RESOURCE_PATH_MAX_CHARS,
} from './skills.js';
import { sessionModeLabel, skillAppliesToSessionMode } from './session-mode.js';
import type { WorkspaceBinding } from './tools.js';
import {
  checkEntityDuplicateBeforeSave,
  syncVectorToolIndex,
  type VectorToolOptions,
} from './vector-tool-bridge.js';
import type {
  EntityKind,
  EntityStateEvent,
  Foreshadow,
  MemoryBlock,
  SessionMode,
  Skill,
  WorkEntity,
} from './types.js';

export type KnowledgePermission = 'none' | 'read' | 'write';

/** 设定卡/伏笔/长期记忆 id 的输入长度上限（与生成的前缀 id 保持余量）。 */
export const KNOWLEDGE_RECORD_ID_MAX_CHARS = 80;

export interface KnowledgeAccess {
  entities: KnowledgePermission;
  foreshadows: KnowledgePermission;
  /** 是否允许 resolve_foreshadow（框架模式可登记伏笔，但不要求它回收）。 */
  resolveForeshadows: boolean;
}

/** 不同创作模式按需开放故事知识工具；通用（null）拥有全部能力以支持自由对话。 */
export function knowledgeAccessForMode(mode: SessionMode | null): KnowledgeAccess {
  switch (mode) {
    case 'idea':
      return { entities: 'none', foreshadows: 'none', resolveForeshadows: false };
    case 'framework':
      return { entities: 'write', foreshadows: 'write', resolveForeshadows: false };
    case 'short':
      return { entities: 'read', foreshadows: 'write', resolveForeshadows: true };
    case 'long':
      return { entities: 'write', foreshadows: 'write', resolveForeshadows: true };
    default:
      return { entities: 'write', foreshadows: 'write', resolveForeshadows: true };
  }
}

export interface KnowledgeToolOptions {
  repo: HarnessRepository;
  sessionId: string;
  binding: WorkspaceBinding;
  mode: SessionMode | null;
  /** 子智能体等只读角色：把读写降为只读，不生成任何写工具。 */
  readOnly?: boolean;
  vector?: VectorToolOptions;
}

function rejection(message: string): string {
  return `无法执行：${message}`;
}

function workRefusal(): string {
  return rejection('当前对话还没有绑定作品。先用 create_work 新建一部并绑定，或 list_works 看看已有作品再用 switch_work 切换。');
}

function planRefusal(binding: WorkspaceBinding): string | null {
  return binding.planModeActive === true
    ? rejection('当前处于计划模式，不能修改设定实体或伏笔；请先通过 exit_plan_mode 提交计划并等待作者批准（或 /plan off 退出计划模式）')
    : null;
}

function entityCharCount(text: string): number {
  return Array.from(text).length;
}

/**
 * 故事知识工具：作品级设定实体、伏笔看板与全局 Skills。
 * 设定/伏笔按创作模式裁剪；Skills 的可用内容按 mode + 每个 Skill 的多选适用模式过滤，
 * load_skill 工具始终存在（目录为空时通常不会被调用；自定义 Skill 可在任意模式生效）。
 */
export function createKnowledgeTools(options: KnowledgeToolOptions) {
  const { repo, binding } = options;
  const modeAccess = knowledgeAccessForMode(options.mode);
  const readOnly = options.readOnly === true;
  const access: KnowledgeAccess = {
    entities: readOnly && modeAccess.entities !== 'none' ? 'read' : modeAccess.entities,
    foreshadows: readOnly && modeAccess.foreshadows !== 'none' ? 'read' : modeAccess.foreshadows,
    resolveForeshadows: readOnly ? false : modeAccess.resolveForeshadows,
  };

  async function currentWorkId(): Promise<string | null> {
    return binding.workspaceId;
  }

  const listEntitiesTool = tool({
    description: `列出当前绑定作品的设定卡索引（人物/地点/势力/物品/力量体系/其他），可带 kind 只看一类。每轮上下文只附摘要索引；写前按需检索设定，需要具体细节时用 get_entity。已有卡写错、过期或重复时优先用 save_entity 带 entityId 更新原卡，不要不断建重复卡；确属误记、重复或不再需要时用 delete_entity（已锁定卡不能删）。`,
    inputSchema: z.object({
      kind: z.enum(ENTITY_KINDS as unknown as [EntityKind, ...EntityKind[]]).optional().describe('可选：只列某一类设定'),
    }),
    execute: async ({ kind }) => {
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      let entities = await repo.listEntities(workId);
      if (kind !== undefined) entities = entities.filter((entity) => entity.kind === kind);
      if (entities.length === 0) {
        return kind === undefined
          ? '当前作品还没有设定卡。写新故事/新章时可用 save_entity 建立人物、地点等结构化设定。'
          : `当前作品还没有「${ENTITY_KIND_LABELS[kind]}」类设定卡。`;
      }
      const kindRank = new Map(ENTITY_KINDS.map((item, index) => [item, index]));
      entities = [...entities].sort(
        (left, right) =>
          (kindRank.get(left.kind) ?? 99) - (kindRank.get(right.kind) ?? 99) ||
          left.name.localeCompare(right.name, 'zh-Hans-CN'),
      );
      const visible = entities.slice(0, ENTITY_INDEX_MAX_ITEMS);
      const lines = visible.map(formatEntityIndexLine);
      if (entities.length > visible.length) lines.push(`- ……还有 ${entities.length - visible.length} 个设定未列出`);
      return `当前作品的设定卡（${entities.length} 张${kind === undefined ? '' : `，${ENTITY_KIND_LABELS[kind]}`}）：\n${lines.join('\n')}`;
    },
  });

  const getEntityTool = tool({
    description: '读取一张设定卡的完整详情（摘要、别名、硬约束/当前状态/关系/关键经历与状态时间线）。可用 entityId，或按名称/别名精确查找；写某角色或地点出场前按需先读它，避免设定漂移。传 asOfChapter 时只推导截至该章生效的状态事件（包含该章）。发现旧设定写错或过期时优先用 save_entity 带 entityId 修改原卡（锁定卡除外），不要另建重复卡。',
    inputSchema: z.object({
      entityId: z.string().optional().describe('设定 id（索引里的 entity_…）；不确定时可改用 name'),
      name: z.string().optional().describe('设定名称或别名（精确匹配，大小写不敏感）'),
      asOfChapter: z.number().int().min(1).max(9999).optional().describe('可选：只看截至第 N 章（含）已生效的状态事件'),
    }),
    execute: async ({ entityId, name, asOfChapter }) => {
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      let targetId = (entityId ?? '').trim();
      if (targetId !== '') {
        const entity = await repo.getEntity(workId, targetId);
        if (entity === null) return rejection(`找不到设定 ${targetId}；请先用 list_entities 查看可用 id`);
        return formatEntityDetail(entity, asOfChapter);
      }
      const wanted = (name ?? '').trim().toLowerCase();
      if (wanted === '') return rejection('get_entity 需要提供 entityId 或 name');
      const entities = await repo.listEntities(workId);
      const matches = entities.filter(
        (entity) =>
          entity.name.toLowerCase() === wanted || entity.aliases.some((alias) => alias.toLowerCase() === wanted),
      );
      if (matches.length === 0) {
        return rejection(`找不到名称或别名为「${(name ?? '').trim()}」的设定；请先用 list_entities 查看`);
      }
      if (matches.length > 1) {
        return rejection(`「${(name ?? '').trim()}」匹配到多张设定卡，请改用 entityId：${matches.map((item) => item.id).join('、')}`);
      }
      return formatEntityDetail(matches[0]!, asOfChapter);
    },
  });

  const saveEntityTool = tool({
    description: `新建或更新当前作品的一张结构化设定卡。新建时不传 entityId，需要 kind 与 name；更新时传 entityId，只传要改的字段（未传字段保留原值）。已有设定写错、过期或重复时优先带 entityId 更新原卡，不要继续新建重复项；确属误记/重复不再需要的卡用 delete_entity 删除（先由作者解锁锁定卡）。kind：${ENTITY_KINDS.map((kind) => `${kind}=${ENTITY_KIND_LABELS[kind]}`).join(' / ')}。name 最多 ${ENTITY_NAME_MAX_CHARS} 字；aliases 为别名数组或“、”分隔字符串（最多 ${ENTITY_ALIAS_MAX_COUNT} 个）；summary 是一句话定位（最多 ${ENTITY_SUMMARY_MAX_CHARS} 字）；details 写清硬约束、说话/行动习惯、当前状态与变化（Markdown，最多 ${ENTITY_DETAILS_MAX_CHARS} 字）。同名/别名冲突会被拒绝，不会覆盖旧卡；启用向量插件时，新建高相似设定会先拒绝并列出候选，核对后更新原卡；确属不同对象才传 confirmDistinct: true。`,
    inputSchema: z.object({
      entityId: z.string().optional().describe('已有设定 id；新建时不传'),
      kind: z.enum(ENTITY_KINDS as unknown as [EntityKind, ...EntityKind[]]).optional().describe('设定类型；新建时必填'),
      name: z.string().max(400).optional().describe('正式名称；新建时必填'),
      aliases: z.union([z.string().max(500), z.array(z.string().max(200)).max(30)]).optional().describe('别名，可传数组或用顿号/逗号分隔的字符串'),
      summary: z.string().max(1_000).optional().describe('一句话摘要/定位'),
      details: z.string().max(30_000).optional().describe('完整设定详情（Markdown）'),
      confirmDistinct: z.boolean().optional().describe('仅新建高相似设定并已用 get_entity 核对确属不同对象时传 true'),
    }),
    execute: async ({ entityId, kind, name, aliases, summary, details, confirmDistinct }) => {
      const refusal = planRefusal(binding);
      if (refusal !== null) return refusal;
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      const now = Date.now();
      const cleanId = (entityId ?? '').trim();
      let existing: WorkEntity | null = null;
      if (cleanId !== '') {
        existing = await repo.getEntity(workId, cleanId);
        if (existing === null) return rejection(`找不到要更新的设定 ${cleanId}；请先用 list_entities 查看`);
        if (existing.locked === true) {
          return rejection(
            `设定卡「${existing.name}」（id: ${existing.id}）已被作者锁定，不能用 save_entity 修改名称/别名/摘要/详情。如确需改动，请作者明确要求后用 set_entity_lock 解锁；人物状态变化请用 record_entity_state 追加时间线事件。`,
          );
        }
        if (kind === undefined && name === undefined && aliases === undefined && summary === undefined && details === undefined) {
          return rejection('更新设定需要至少提供 kind / name / aliases / summary / details 中的一项');
        }
      } else if (kind === undefined || name === undefined) {
        return rejection('新建设定卡需要同时提供 kind 与 name');
      }
      const kindRaw = kind ?? existing?.kind;
      const nameRaw = name ?? existing?.name;
      if (kindRaw === undefined) return rejection(`新建设定需要 kind（${ENTITY_KINDS.join(' / ')}）`);
      if (nameRaw === undefined) return rejection('新建设定需要 name');
      const checked = validateEntityFields({
        kind: kindRaw,
        name: nameRaw,
        aliases: aliases !== undefined ? aliases : existing?.aliases,
        summary: summary !== undefined ? summary : existing?.summary ?? '',
        details: details !== undefined ? details : existing?.details ?? '',
      });
      if (!checked.ok) return rejection(checked.message);
      const all = await repo.listEntities(workId);
      if (existing === null && all.length >= ENTITY_MAX_PER_WORK) {
        return rejection(`当前作品设定卡已达上限 ${ENTITY_MAX_PER_WORK} 张；可把次要内容整理进文档，或合并已有卡片`);
      }
      const conflict = findEntityConflict(all, checked.value, existing?.id);
      if (conflict !== null) {
        return rejection(
          `已有设定 [${ENTITY_KIND_LABELS[conflict.kind]}] ${conflict.name}（id: ${conflict.id}）使用相同名称或别名；请用 entityId 更新它，或换一个不冲突的名称`,
        );
      }
      let duplicateNote = '';
      if (existing === null && confirmDistinct !== true) {
        const duplicate = await checkEntityDuplicateBeforeSave(
          repo,
          workId,
          {
            kind: checked.value.kind,
            name: checked.value.name,
            aliases: checked.value.aliases,
            summary: checked.value.summary,
            details: checked.value.details,
          },
          options.vector,
        );
        if (duplicate.blockedMessage !== null) return duplicate.blockedMessage;
        duplicateNote = duplicate.note;
      }
      const entity: WorkEntity = {
        id: existing?.id ?? newId('entity'),
        workId,
        ...checked.value,
        ...(existing?.stateEvents === undefined ? {} : { stateEvents: existing.stateEvents }),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await repo.putEntity(entity);
      await appendWorkEvent(repo, {
        workId,
        type: 'entity_saved',
        summary: `${existing === null ? '新建' : '更新'}设定卡 [${ENTITY_KIND_LABELS[entity.kind]}] ${entity.name}`,
        data: { entityId: entity.id, kind: entity.kind, name: entity.name },
      });
      const verb = existing === null ? '已新建设定卡' : '已更新设定卡';
      const vectorNote = await syncVectorToolIndex(repo, workId, options.vector);
      return `${verb} [${ENTITY_KIND_LABELS[entity.kind]}] ${entity.name}（id: ${entity.id}）。摘要：${entity.summary === '' ? '（暂无）' : entity.summary}；详情 ${entityCharCount(entity.details)} 字${entity.aliases.length > 0 ? `；别名：${entity.aliases.join('、')}` : ''}。${duplicateNote}${vectorNote}`;
    },
  });

  const recordEntityStateTool = tool({
    description: `给一张已有设定卡追加一条状态事件（不覆盖旧事件、不改正文）。状态从 chapter 章起生效：mode=addition 追加一条事实（此前状态继续有效）；mode=replacement 替换此前全部生效状态（纠正被覆盖/写错的状态）。content 写清具体变化（最多 ${ENTITY_STATE_EVENT_CONTENT_MAX_CHARS} 字）；scene 可选场景/桥段标签（最多 ${ENTITY_STATE_EVENT_SCENE_MAX_CHARS} 字）。只在正文已写到或作者明确要求记录时调用；还没有这张卡先用 save_entity 创建。`,
    inputSchema: z.object({
      entityId: z.string().optional().describe('已有设定 id；不确定时可用 name'),
      name: z.string().optional().describe('设定名称或别名（精确匹配）'),
      chapter: z.number().int().min(1).max(9999).describe('状态从第几章起生效（含该章）'),
      mode: z.enum(['addition', 'replacement']).describe('addition 追加事实；replacement 替换此前全部状态'),
      content: z.string().max(2_000).describe(`状态事实（最多 ${ENTITY_STATE_EVENT_CONTENT_MAX_CHARS} 字）`),
      scene: z.string().max(200).optional().describe(`可选场景/桥段标签（最多 ${ENTITY_STATE_EVENT_SCENE_MAX_CHARS} 字）`),
    }),
    execute: async ({ entityId, name, chapter, mode, content, scene }) => {
      const refusal = planRefusal(binding);
      if (refusal !== null) return refusal;
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      let target: WorkEntity | null = null;
      const cleanId = (entityId ?? '').trim();
      if (cleanId !== '') {
        target = await repo.getEntity(workId, cleanId);
        if (target === null) return rejection(`找不到设定 ${cleanId}；请先用 list_entities 查看可用 id`);
      } else {
        const wanted = (name ?? '').trim().toLowerCase();
        if (wanted === '') return rejection('record_entity_state 需要提供 entityId 或 name');
        const all = await repo.listEntities(workId);
        const matches = all.filter(
          (entity) =>
            entity.name.toLowerCase() === wanted || entity.aliases.some((alias) => alias.toLowerCase() === wanted),
        );
        if (matches.length === 0) {
          return rejection(`找不到名称或别名为「${(name ?? '').trim()}」的设定；请先用 list_entities 或 save_entity`);
        }
        if (matches.length > 1) {
          return rejection(
            `「${(name ?? '').trim()}」匹配到多张设定卡，请改用 entityId：${matches.map((item) => item.id).join('、')}`,
          );
        }
        target = matches[0]!;
      }
      const checked = validateEntityStateEvent({ chapter, mode, content, scene });
      if (!checked.ok) return rejection(checked.message);
      const existingEvents = target.stateEvents ?? [];
      if (existingEvents.length >= ENTITY_STATE_EVENTS_MAX_COUNT) {
        return rejection(
          `设定卡 ${target.name} 的状态事件已达上限 ${ENTITY_STATE_EVENTS_MAX_COUNT} 条；可另建一张新卡或把早期状态整理进详情`,
        );
      }
      const now = Date.now();
      const event: EntityStateEvent = {
        id: newId('state'),
        ...checked.value,
        createdAt: now,
      };
      const updated: WorkEntity = {
        ...target,
        stateEvents: [...existingEvents, event],
        updatedAt: now,
      };
      await repo.putEntity(updated);
      await appendWorkEvent(repo, {
        workId,
        type: 'entity_state_recorded',
        summary: `记录状态事件 ${target.name} · 第 ${event.chapter} 章 [${ENTITY_STATE_MODE_LABELS[event.mode]}] ${event.content}`,
        data: {
          entityId: target.id,
          stateEventId: event.id,
          chapter: event.chapter,
          mode: event.mode,
        },
      });
      const view = entityStateAsOf(updated);
      return `已记录状态事件（${target.name} · 第 ${event.chapter} 章 · ${ENTITY_STATE_MODE_LABELS[event.mode]}）：${event.content}。最新推导状态：${view.activeFacts.join('；') || '（无生效事实）'}。${await syncVectorToolIndex(repo, workId, options.vector)}`;
    },
  });

  const setEntityLockTool = tool({
    description: `锁定或解锁一张设定卡（只有作者明确要求锁定/解锁时才调用，不要自行决定）。locked=true 后 save_entity 不能修改该卡的名称/别名/摘要/详情（硬拒绝）；record_entity_state 的状态事件仍可追加，时间线独立于静态设定。locked=false 解锁。用 entityId 或 name（精确名称/别名，必须唯一匹配）指定。`,
    inputSchema: z.object({
      entityId: z.string().optional().describe('设定 id；不确定时可用 name'),
      name: z.string().optional().describe('设定名称或别名（精确匹配）'),
      locked: z.boolean().describe('true 锁定；false 解锁'),
    }),
    execute: async ({ entityId, name, locked }) => {
      const refusal = planRefusal(binding);
      if (refusal !== null) return refusal;
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      let target: WorkEntity | null = null;
      const cleanId = (entityId ?? '').trim();
      if (cleanId !== '') {
        target = await repo.getEntity(workId, cleanId);
        if (target === null) return rejection(`找不到设定 ${cleanId}；请先用 list_entities 查看可用 id`);
      } else {
        const wanted = (name ?? '').trim().toLowerCase();
        if (wanted === '') return rejection('set_entity_lock 需要提供 entityId 或 name');
        const all = await repo.listEntities(workId);
        const matches = all.filter(
          (entity) =>
            entity.name.toLowerCase() === wanted || entity.aliases.some((alias) => alias.toLowerCase() === wanted),
        );
        if (matches.length === 0) {
          return rejection(`找不到名称或别名为「${(name ?? '').trim()}」的设定；请先用 list_entities 查看`);
        }
        if (matches.length > 1) {
          return rejection(
            `「${(name ?? '').trim()}」匹配到多张设定卡，请改用 entityId：${matches.map((item) => item.id).join('、')}`,
          );
        }
        target = matches[0]!;
      }
      const currentlyLocked = target.locked === true;
      if (currentlyLocked === locked) {
        return `设定卡「${target.name}」（id: ${target.id}）已经是${locked ? '锁定' : '未锁定'}状态，无需变更。`;
      }
      await setEntityLock(repo, workId, target, locked);
      return `已${locked ? '锁定' : '解锁'}设定卡 [${ENTITY_KIND_LABELS[target.kind]}] ${target.name}（id: ${target.id}）。${locked ? '之后 save_entity 对该卡的修改会被拒绝；人物/地点状态变化请用 record_entity_state 记录时间线事件。' : '现在可用 save_entity 修改。'}`;
    },
  });

  const deleteEntityTool = tool({
    description:
      '按 entityId 删除当前绑定作品的一张设定卡。只用于明确误记、重复或不再需要的记录；无法确认是否该删时先向作者说明。已锁定的设定卡会被拒绝删除（需作者先用 set_entity_lock 解锁，不能绕过）；删除前写作品事件记录被删对象的 id、类型、名称与摘要。找不到时先用 list_entities 查看可用 id。',
    inputSchema: z.object({
      entityId: z.string().max(KNOWLEDGE_RECORD_ID_MAX_CHARS).describe('要删除的设定卡 id（来自 list_entities 或上下文索引）'),
    }),
    execute: async ({ entityId }) => {
      const refusal = planRefusal(binding);
      if (refusal !== null) return refusal;
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      const result = await deleteEntityRecord(repo, workId, entityId);
      if (!result.ok) return result.message;
      return `${result.message}${await syncVectorToolIndex(repo, workId, options.vector)}`;
    },
  });

  const listStoryMemoryTool = tool({
    description: `列出当前绑定作品的长期记忆块（分区：人物/物品/时间线/伏笔/未决冲突，每条带 id 与来源章）。可按 section、subject（对象名/属性名包含匹配）、asOfChapter（只看来源章 ≤ 该章）过滤。写章前需要回忆前文事实、物品数量、人物状态、时间线或未决冲突时按需调用；发现旧记忆写错、过期或重复时用 update_story_memory 按 memoryId 修改原记录，确属误记/重复时才用 delete_story_memory 删除；每轮上下文的 <story_memory> 只是最近摘要。`,
    inputSchema: z.object({
      section: z
        .enum(['character', 'item', 'timeline', 'foreshadow', 'conflict'])
        .optional()
        .describe('可选：只看某个记忆分区'),
      subject: z.string().max(120).optional().describe('可选：对象名或属性名包含的文字'),
      asOfChapter: z.number().int().min(1).max(9999).optional().describe('可选：只看来源章 ≤ 该章（含）的记忆'),
    }),
    execute: async ({ section, subject, asOfChapter }) => {
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      const all = await repo.listMemoryBlocks(workId);
      const wanted = (subject ?? '').trim().toLowerCase();
      const filtered = all.filter((block) => {
        if (section !== undefined && block.section !== section) return false;
        if (asOfChapter !== undefined && block.sourceChapter > asOfChapter) return false;
        if (wanted === '') return true;
        return (
          block.subject.toLowerCase().includes(wanted) ||
          (block.key ?? '').toLowerCase().includes(wanted) ||
          block.content.toLowerCase().includes(wanted)
        );
      });
      if (filtered.length === 0) {
        return all.length === 0
          ? '当前作品还没有长期记忆块。写完一章或确认事实变化后，用 record_story_memory 或在 write_chapter 的 memoryUpdates 中记录（带来源章）。'
          : `没有符合条件的长期记忆块（当前共 ${all.length} 条）；可放宽分区/对象/章节过滤。`;
      }
      const lines = filtered.map(formatMemoryBlockLine);
      const visible = lines.slice(0, 80);
      if (lines.length > visible.length) {
        visible.push(`（还有 ${lines.length - visible.length} 条未列出，可用分区/对象/asOfChapter 缩小范围）`);
      }
      return `当前作品的长期记忆块（${filtered.length} 条）：\n${visible.join('\n')}`;
    },
  });

  const recordStoryMemoryTool = tool({
    description: `记录一条带来源章的长期记忆块（不改正文、不覆盖旧块）。section：character=人物状态/关系/能力，item=物品/数量/归属，timeline=时间/地点/季节进度，foreshadow=伏笔线索状态，conflict=未决冲突；subject 是对象名（如「林青」「筑基丹」）；key 可选属性名（如「当前状态」「数量」）；content 写清事实（最多 ${MEMORY_CONTENT_MAX_CHARS} 字）；sourceChapter 是事实来源章（1–9999）。只在正文已写到或作者明确要求记录时调用；写章时优先随 write_chapter 的 memoryUpdates 一起提交。旧记忆写错、过期或重复时优先用 update_story_memory 按 memoryId 修改原记录，确属误记/重复才用 delete_story_memory 删除（先用 list_story_memory 查看 id），不要继续追加重复项。每部作品最多 ${MEMORY_BLOCKS_MAX_PER_WORK} 条。`,
    inputSchema: z.object({
      section: z.enum(['character', 'item', 'timeline', 'foreshadow', 'conflict']).describe('记忆分区'),
      subject: z.string().max(120).describe(`对象名（最多 ${MEMORY_SUBJECT_MAX_CHARS} 字）`),
      key: z.string().max(80).optional().describe(`可选属性名（最多 ${MEMORY_KEY_MAX_CHARS} 字）`),
      content: z.string().max(1_000).describe(`记忆内容（最多 ${MEMORY_CONTENT_MAX_CHARS} 字）`),
      sourceChapter: z.number().int().min(1).max(9999).describe('来源章（该事实在哪一章出现/生效）'),
    }),
    execute: async ({ section, subject, key, content, sourceChapter }) => {
      const refusal = planRefusal(binding);
      if (refusal !== null) return refusal;
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      const checked = validateMemoryBlockRecord({ section, subject, key, content, sourceChapter });
      if (!checked.ok) return rejection(checked.message);
      const all = await repo.listMemoryBlocks(workId);
      const duplicate = all.find(
        (block) =>
          block.section === checked.value.section &&
          block.subject === checked.value.subject &&
          (block.key ?? '') === (checked.value.key ?? '') &&
          block.sourceChapter === checked.value.sourceChapter &&
          block.content === checked.value.content,
      );
      if (duplicate !== undefined) {
        return `这条长期记忆已存在（id: ${duplicate.id}）：${formatMemoryBlockLine(duplicate).slice(2)}`;
      }
      if (all.length >= MEMORY_BLOCKS_MAX_PER_WORK) {
        return rejection(
          `长期记忆块已达上限 ${MEMORY_BLOCKS_MAX_PER_WORK} 条；请先用 list_story_memory 查看，用 update_story_memory 修正或合并重复条目、用 delete_story_memory 删除确属误记/重复的条目，或改用作品文档/设定卡`,
        );
      }
      const now = Date.now();
      const block: MemoryBlock = {
        id: newId('memory'),
        workId,
        ...checked.value,
        createdAt: now,
        updatedAt: now,
      };
      await repo.putMemoryBlock(block);
      await appendWorkEvent(repo, {
        workId,
        type: 'memory_recorded',
        summary: `记录长期记忆 [${MEMORY_SECTION_LABELS[block.section]}] ${block.subject}${block.key === undefined ? '' : ` · ${block.key}`}：${block.content}（来源第 ${block.sourceChapter} 章）`,
        data: {
          memoryId: block.id,
          section: block.section,
          subject: block.subject,
          sourceChapter: block.sourceChapter,
        },
      });
      return `已记录长期记忆（[${MEMORY_SECTION_LABELS[block.section]}] ${block.subject}${block.key === undefined ? '' : ` · ${block.key}`}，来源第 ${block.sourceChapter} 章）：${block.content}（id: ${block.id}）。`;
    },
  });

  const updateStoryMemoryTool = tool({
    description:
      '按 memoryId 修改当前绑定作品的一条已有长期记忆。可改 section / subject / key / content / sourceChapter 中的任意字段，但至少提供一项；沿用长期记忆字段长度与来源章校验；不新建记录，id 与创建时间不变，仅更新时间并写作品事件。用于纠正写错、过期或重复的旧记录，不要用 record_story_memory 追加重复项；找不到时先用 list_story_memory 查看可用 id。',
    inputSchema: z.object({
      memoryId: z.string().max(KNOWLEDGE_RECORD_ID_MAX_CHARS).describe('要修改的长期记忆 id（来自 list_story_memory）'),
      section: z.enum(['character', 'item', 'timeline', 'foreshadow', 'conflict']).optional().describe('可选：新的记忆分区'),
      subject: z.string().max(MEMORY_SUBJECT_MAX_CHARS).optional().describe(`可选：新的对象名（最多 ${MEMORY_SUBJECT_MAX_CHARS} 字）`),
      key: z
        .string()
        .max(MEMORY_KEY_MAX_CHARS)
        .optional()
        .describe(`可选：新的属性名（最多 ${MEMORY_KEY_MAX_CHARS} 字；传空字符串清除属性名）`),
      content: z.string().max(MEMORY_CONTENT_MAX_CHARS).optional().describe(`可选：新的记忆内容（最多 ${MEMORY_CONTENT_MAX_CHARS} 字）`),
      sourceChapter: z
        .number()
        .int()
        .min(MEMORY_CHAPTER_MIN)
        .max(MEMORY_CHAPTER_MAX)
        .optional()
        .describe(`可选：新的来源章（${MEMORY_CHAPTER_MIN}–${MEMORY_CHAPTER_MAX}）`),
    }),
    execute: async ({ memoryId, section, subject, key, content, sourceChapter }) => {
      const refusal = planRefusal(binding);
      if (refusal !== null) return refusal;
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      return (
        await updateStoryMemoryRecord(repo, workId, {
          memoryId,
          ...(section === undefined ? {} : { section }),
          ...(subject === undefined ? {} : { subject }),
          ...(key === undefined ? {} : { key }),
          ...(content === undefined ? {} : { content }),
          ...(sourceChapter === undefined ? {} : { sourceChapter }),
        })
      ).message;
    },
  });

  const deleteStoryMemoryTool = tool({
    description:
      '按 memoryId 删除一条误记、重复或不再需要的长期记忆块。删除前写作品事件（分区、对象、内容摘要），之后列表与上下文不再出现该条；能通过 update_story_memory 改原记录纠正的不要删除。只用于确属误记/重复；找不到时先用 list_story_memory 查看可用 id。',
    inputSchema: z.object({
      memoryId: z.string().max(KNOWLEDGE_RECORD_ID_MAX_CHARS).describe('要删除的长期记忆 id（来自 list_story_memory）'),
    }),
    execute: async ({ memoryId }) => {
      const refusal = planRefusal(binding);
      if (refusal !== null) return refusal;
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      return (await deleteStoryMemoryRecord(repo, workId, memoryId)).message;
    },
  });

  const checkChapterPlanTool = tool({
    description: `写前校验章纲（只读，不改章纲/正文/长期记忆）。按长期记忆块与伏笔看板机械检查：(1) 物品数量类记忆（key 含「数量/库存/剩余」等，content 含数字）与章纲里“数字+量词+物品”或“物品：数字”是否冲突；(2) 关联伏笔是否找不到、还没登记埋设章、埋设章晚于当前章、已回收仍被当未回收、或久未回收。outline 可传尚未保存的章纲草稿（最多 4000 字）；不传则读取已保存的本章契约 outlines/NNN-*.md。只覆盖可机械判定的规则，不检查语义连贯、人物动机、时间线与文风。`,
    inputSchema: z.object({
      chapterNo: z.number().int().min(1).max(9999).optional().describe('准备写的章号；不传取下一章'),
      outline: z.string().max(4_000).optional().describe('可选：未保存的章纲/契约草稿文字；不传读取已保存契约'),
    }),
    execute: async ({ chapterNo, outline }) => {
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      const docs = await repo.listDocuments(workId);
      const no = chapterNo ?? nextChapterNo(docs);
      if (!Number.isInteger(no) || no < 1 || no > 9999) return rejection('章号需为 1–9999 的整数');
      const draft = (outline ?? '').replace(/\r\n/g, '\n').trim();
      if (Array.from(draft).length > 4_000) return rejection('outline 章纲草稿最多 4000 字');
      const hit = findChapterContract(docs, no);
      let planText: string;
      let refs: string[];
      let source: string;
      if (draft !== '') {
        planText = draft;
        refs = [];
        source = '传入的章纲草稿';
      } else if (hit !== null) {
        planText = renderChapterContractForPrompt(hit.contract);
        refs = hit.contract.foreshadows ?? [];
        source = hit.doc.path;
      } else {
        return `第 ${no} 章还没有可校验的章纲契约（outlines/${String(no).padStart(3, '0')}-*.md），也没有传入 outline 草稿。先用 save_chapter_outline 保存章纲或传入未保存的 outline，再运行写前校验。`;
      }
      const [memoryBlocks, foreshadows] = await Promise.all([
        repo.listMemoryBlocks(workId),
        repo.listForeshadows(workId),
      ]);
      const result = checkChapterPlan({
        chapterNo: no,
        planText,
        memoryBlocks,
        foreshadows,
        foreshadowRefs: refs,
      });
      const lines = [
        `写前校验 · 第 ${no} 章（依据：${source}；只读，不改章纲/正文/记忆）`,
        `已检查：长期记忆 ${result.checkedMemoryBlocks} 条（截至第 ${no - 1} 章；忽略未来记忆 ${result.ignoredFutureMemoryBlocks} 条），关联伏笔 ${result.checkedForeshadows} 项。`,
      ];
      if (result.conflicts.length > 0) {
        lines.push(`发现 ${result.conflicts.length} 条需在写前确认的冲突/风险：`);
        for (const conflict of result.conflicts) {
          lines.push(`- [${CHAPTER_PLAN_CONFLICT_LABELS[conflict.code]}] ${conflict.message}`);
        }
      } else {
        lines.push('未发现可机械判定的冲突或风险。');
      }
      lines.push(
        '边界：只检查物品数量（记忆 key 含数量/库存等且章纲写出数字+量词或“物品：数字”）与关联伏笔状态；不判断语义连贯、人物动机、时间线与文风。冲突清单仅供改章纲/记忆前确认，不自动修改任何内容。',
      );
      return lines.join('\n');
    },
  });

  const listForeshadowsTool = tool({
    description: '列出当前作品的伏笔看板（默认只看待回收；可指定 open / resolved / all）。每条给 id、埋设章、是否久未回收、回收说明。写章或审稿前查看未回收伏笔，避免遗忘或提前揭晓；写前按需核对相关伏笔；误记/重复的条目用 delete_foreshadow 删除，不要继续追加重复伏笔。',
    inputSchema: z.object({
      status: z.enum(['open', 'resolved', 'all']).optional().describe('筛选状态，默认 open（待回收）'),
    }),
    execute: async ({ status }) => {
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      const wanted = status ?? 'open';
      const all = await repo.listForeshadows(workId);
      const filtered = wanted === 'all' ? all : all.filter((item) => item.status === wanted);
      if (filtered.length === 0) {
        if (wanted === 'resolved') return '当前作品还没有已回收的伏笔。';
        if (wanted === 'open') return '当前作品没有待回收伏笔。写章时若埋下新伏笔，用 save_foreshadow 记录。';
        return '当前作品还没有记录任何伏笔。';
      }
      const docs = await repo.listDocuments(workId);
      const latest = docs.reduce((max, doc) => {
        const match = /^chapters\/(\d+)-[^/]+\.md$/i.exec(doc.path);
        return match === null ? max : Math.max(max, Number(match[1]));
      }, 0);
      const ordered = [...filtered].sort(
        (left, right) =>
          (left.plantedChapter ?? Number.MAX_SAFE_INTEGER) - (right.plantedChapter ?? Number.MAX_SAFE_INTEGER) ||
          left.createdAt - right.createdAt ||
          left.id.localeCompare(right.id),
      );
      const visible = ordered.slice(0, 60);
      const lines = visible.map((item) => formatForeshadowLine(item, latest));
      if (ordered.length > visible.length) lines.push(`- ……还有 ${ordered.length - visible.length} 条未列出`);
      return `伏笔看板（待回收 ${all.filter((item) => item.status === 'open').length} 条，已回收 ${all.filter((item) => item.status === 'resolved').length} 条${latest > 0 ? `，当前最新第 ${latest} 章` : ''}）：\n${lines.join('\n')}`;
    },
  });

  const saveForeshadowTool = tool({
    description: `新建或更新一条待回收伏笔。新记录不传 foreshadowId；更新已有待回收伏笔传 foreshadowId，content / plantedChapter 只传要改的。已有伏笔写错或重复时优先带 foreshadowId 更新原条目，确属误记/重复才用 delete_foreshadow 删除；content 写清埋下了什么（物件、话语、约定、异常等），最多 ${FORESHADOW_CONTENT_MAX_CHARS} 字；plantedChapter 是它实际出现在正文里的章号（1 起，可选）。只在正文真的埋下后再记录，不要编造；已回收伏笔不能再改，回收请用 resolve_foreshadow。`,
    inputSchema: z.object({
      foreshadowId: z.string().optional().describe('已有伏笔 id；新建时不传'),
      content: z.string().max(2_000).optional().describe('伏笔内容'),
      plantedChapter: z.number().int().min(1).max(9999).optional().describe('埋设在第几章'),
    }),
    execute: async ({ foreshadowId, content, plantedChapter }) => {
      const refusal = planRefusal(binding);
      if (refusal !== null) return refusal;
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      const now = Date.now();
      const cleanId = (foreshadowId ?? '').trim();
      let existing: Foreshadow | null = null;
      if (cleanId !== '') {
        existing = await repo.getForeshadow(workId, cleanId);
        if (existing === null) return rejection(`找不到伏笔 ${cleanId}；请先用 list_foreshadows 查看`);
        if (existing.status === 'resolved') {
          return rejection('该伏笔已回收，不能再修改；若需记录新的伏笔，请新建一条');
        }
        if (content === undefined && plantedChapter === undefined) {
          return rejection('更新伏笔需要至少提供 content 或 plantedChapter');
        }
      } else if (content === undefined) {
        return rejection('新记录伏笔需要提供 content（埋下了什么）');
      }
      let cleanContent = existing?.content ?? '';
      if (content !== undefined) {
        const checkedContent = validateForeshadowContent(content);
        if (!checkedContent.ok) return rejection(checkedContent.message);
        cleanContent = checkedContent.value;
      }
      if (plantedChapter !== undefined && (!Number.isInteger(plantedChapter) || plantedChapter < 1 || plantedChapter > 9999)) {
        return rejection('plantedChapter 必须是 1–9999 的整数');
      }
      const item: Foreshadow = {
        id: existing?.id ?? newId('foreshadow'),
        workId,
        content: cleanContent,
        plantedChapter: plantedChapter ?? existing?.plantedChapter ?? null,
        status: 'open',
        resolvedChapter: null,
        resolution: '',
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await repo.putForeshadow(item);
      await appendWorkEvent(repo, {
        workId,
        type: 'foreshadow_saved',
        summary: `${existing === null ? '记录' : '更新'}伏笔 ${item.id}${item.plantedChapter === null ? '' : `（埋设第 ${item.plantedChapter} 章）`}：${item.content}`,
        data: { foreshadowId: item.id, plantedChapter: item.plantedChapter },
      });
      const verb = existing === null ? '已记录伏笔' : '已更新伏笔';
      const chapterText = item.plantedChapter === null ? '' : `，埋设第 ${item.plantedChapter} 章`;
      return `${verb}（id: ${item.id}${chapterText}）：${item.content}`;
    },
  });

  const resolveForeshadowTool = tool({
    description: `把一个待回收伏笔标记为已回收。foreshadowId 来自伏笔看板/上下文的 foreshadow_… id；resolution 必须写清它在哪个情节如何兑现、留下什么结果（最多 ${FORESHADOW_RESOLUTION_MAX_CHARS} 字）；resolvedChapter 为实际回收章号（可选，不传则取当前最新章）。只有正文真的写到回收后才调用，别只在对话里口头说回收。正文并未兑现、只是记错或重复的伏笔，不要伪装回收，应先用 delete_foreshadow 删除。`,
    inputSchema: z.object({
      foreshadowId: z.string().min(1).describe('要回收的伏笔 id'),
      resolution: z.string().max(2_000).describe('回收说明：如何兑现、结果是什么'),
      resolvedChapter: z.number().int().min(1).max(9999).optional().describe('实际回收的章号'),
    }),
    execute: async ({ foreshadowId, resolution, resolvedChapter }) => {
      const refusal = planRefusal(binding);
      if (refusal !== null) return refusal;
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      const existing = await repo.getForeshadow(workId, foreshadowId.trim());
      if (existing === null) return rejection(`找不到伏笔 ${foreshadowId}；请先用 list_foreshadows 查看`);
      if (existing.status === 'resolved') return rejection('该伏笔已经回收，无需重复操作');
      const checked = validateForeshadowResolution(resolution);
      if (!checked.ok) return rejection(checked.message);
      if (resolvedChapter !== undefined && (!Number.isInteger(resolvedChapter) || resolvedChapter < 1 || resolvedChapter > 9999)) {
        return rejection('resolvedChapter 必须是 1–9999 的整数');
      }
      const docs = await repo.listDocuments(workId);
      const latest = docs.reduce((max, doc) => {
        const match = /^chapters\/(\d+)-[^/]+\.md$/i.exec(doc.path);
        return match === null ? max : Math.max(max, Number(match[1]));
      }, 0);
      const item: Foreshadow = {
        ...existing,
        status: 'resolved',
        resolution: checked.value,
        resolvedChapter: resolvedChapter ?? (latest > 0 ? latest : null),
        updatedAt: Date.now(),
      };
      await repo.putForeshadow(item);
      await appendWorkEvent(repo, {
        workId,
        type: 'foreshadow_resolved',
        summary: `回收伏笔 ${item.id}${item.resolvedChapter === null ? '' : `（第 ${item.resolvedChapter} 章）`}：${item.content}`,
        data: { foreshadowId: item.id, resolvedChapter: item.resolvedChapter },
      });
      const chapterText = item.resolvedChapter === null ? '' : `（回收第 ${item.resolvedChapter} 章）`;
      return `已回收伏笔 ${item.id}${chapterText}：${item.content} → ${item.resolution}`;
    },
  });

  const deleteForeshadowTool = tool({
    description:
      '按 foreshadowId 删除一条误记、重复或不再需要的伏笔条目。只用于明确写错、重复或不再需要的记录；正文真的兑现时用 resolve_foreshadow，不要用删除代替回收。删除前写作品事件记录被删条目；找不到时先用 list_foreshadows 查看可用 id。',
    inputSchema: z.object({
      foreshadowId: z.string().max(KNOWLEDGE_RECORD_ID_MAX_CHARS).describe('要删除的伏笔 id（来自 list_foreshadows 或上下文）'),
    }),
    execute: async ({ foreshadowId }) => {
      const refusal = planRefusal(binding);
      if (refusal !== null) return refusal;
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      return (await deleteForeshadowRecord(repo, workId, foreshadowId)).message;
    },
  });

  async function resolveSkillForTool(
    rawName: string,
  ): Promise<{ ok: true; skill: Skill } | { ok: false; message: string }> {
    const wanted = rawName.trim();
    const skills = await repo.listSkills();
    const enabled = skills.filter((skill) => skill.enabled);
    const applicable = enabled.filter((skill) => skillAppliesToSessionMode(skill.modes, options.mode));
    const available = applicable.map((skill) => skill.name).join('、') || '（当前模式没有可用 Skill）';
    const found =
      enabled.find((skill) => skill.name === wanted || skill.name === wanted.toLowerCase()) ??
      enabled.find((skill) => skill.title === wanted);
    if (found !== undefined) {
      if (!skillAppliesToSessionMode(found.modes, options.mode)) {
        const modesText = found.modes.map((mode) => sessionModeLabel(mode)).join('、');
        return {
          ok: false,
          message: rejection(
            `Skill「${found.name}」（${found.title}）不适用于当前模式（${sessionModeLabel(options.mode)}）；它仅适用于：${modesText}。当前模式可用：${available}`,
          ),
        };
      }
      return { ok: true, skill: found };
    }
    const disabled = skills.find(
      (skill) => !skill.enabled && (skill.name === wanted || skill.name === wanted.toLowerCase() || skill.title === wanted),
    );
    if (disabled !== undefined) {
      return { ok: false, message: rejection(`Skill「${wanted}」已在设置中停用。当前模式可用：${available}`) };
    }
    return { ok: false, message: rejection(`找不到 Skill「${wanted}」。请使用目录中的精确 name；当前模式可用：${available}`) };
  }

  const loadSkillTool = tool({
    description: `按精确 name 加载一个当前模式适用且已启用的 Skill 完整指引（DSH 式按需加载，不止文风）。每轮上下文自动附带的 <available_skills> 只是当前模式适用的目录；作者或任务需要某个 Skill 时（通常 1 个，最多 2 个），先根据目录挑选，再用精确 name 调用本工具获取完整 Markdown 指引。返回 <skill_content> 块，后续按其中流程/方法/约束执行；若含示例不要照抄，作者本轮要求与已确认设定始终优先。若返回块末尾列出随附资源（references/、scripts/ 等），只有在确实需要时才用 read_skill_file 按路径读取。作者已用 /命令 显式加载的 Skill 无需重复调用。`,
    inputSchema: z.object({
      name: z.string().min(1).max(SKILL_NAME_MAX_CHARS).describe('Skill 的精确 name / 命令（目录中的 kebab-case，如 gulong、apocalypse）'),
    }),
    execute: async ({ name }) => {
      const resolved = await resolveSkillForTool(name);
      return resolved.ok ? renderSkillContent(resolved.skill) : resolved.message;
    },
  });

  const readSkillFileTool = tool({
    description: `读取一个当前模式适用且已启用的 Skill 随附的文本资源全文（如 references/xxx.md、scripts/xxx.py）。先用 load_skill(name) 加载 Skill 完整指引——返回块末尾会列出资源路径与字数；需要核对细节或脚本写法时，再用本工具传精确 name 与相对 path 按需读取单个资源。脚本只作为文本参考，本应用不会执行它们；不要一次读取无关资源，也不要凭文件名猜测内容。`,
    inputSchema: z.object({
      name: z.string().min(1).max(SKILL_NAME_MAX_CHARS).describe('Skill 的精确 name'),
      path: z.string().min(1).max(SKILL_RESOURCE_PATH_MAX_CHARS).describe('Skill 目录内的资源相对路径，例如 references/world.md'),
    }),
    execute: async ({ name, path }) => {
      const resolved = await resolveSkillForTool(name);
      if (!resolved.ok) return resolved.message;
      const skill = resolved.skill;
      const normalizedPath = normalizeSkillResourcePath(path);
      if (normalizedPath === null) {
        return rejection('资源路径无效：需要 Skill 目录内的相对路径（如 references/world.md），不能包含 .. 或绝对路径');
      }
      const resources = skill.resources ?? [];
      if (resources.length === 0) return rejection(`Skill「${skill.name}」没有随附文本资源。`);
      const resource = resources.find((item) => item.path === normalizedPath);
      if (resource === undefined) {
        const listed = resources.slice(0, 30).map((item) => item.path).join('、');
        return rejection(
          `Skill「${skill.name}」没有资源「${normalizedPath}」。可用资源：${listed === '' ? '（无）' : listed}${resources.length > 30 ? ` 等 ${resources.length} 个` : ''}`,
        );
      }
      return [
        `<skill_file name="${skill.name}" path="${resource.path}">`,
        resource.content,
        '</skill_file>',
        '以上是 Skill 随附资源文本；按其中内容辅助当前任务，脚本不会被执行，作者本轮要求与已确认设定始终优先。',
      ].join('\n');
    },
  });

  return {
    ...(access.entities !== 'none'
      ? {
          list_entities: listEntitiesTool,
          get_entity: getEntityTool,
          list_story_memory: listStoryMemoryTool,
          check_chapter_plan: checkChapterPlanTool,
        }
      : {}),
    ...(access.entities === 'write'
      ? {
          save_entity: saveEntityTool,
          record_entity_state: recordEntityStateTool,
          set_entity_lock: setEntityLockTool,
          delete_entity: deleteEntityTool,
          record_story_memory: recordStoryMemoryTool,
          update_story_memory: updateStoryMemoryTool,
          delete_story_memory: deleteStoryMemoryTool,
        }
      : {}),
    ...(access.foreshadows !== 'none' ? { list_foreshadows: listForeshadowsTool } : {}),
    ...(access.foreshadows === 'write'
      ? { save_foreshadow: saveForeshadowTool, delete_foreshadow: deleteForeshadowTool }
      : {}),
    ...(access.resolveForeshadows ? { resolve_foreshadow: resolveForeshadowTool } : {}),
    load_skill: loadSkillTool,
    read_skill_file: readSkillFileTool,
  };
}

export type KnowledgeTools = ReturnType<typeof createKnowledgeTools>;
