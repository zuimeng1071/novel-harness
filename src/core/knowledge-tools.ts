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
  ENTITY_SUMMARY_MAX_CHARS,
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
import { newId } from './ids.js';
import type { HarnessRepository } from './repository.js';
import {
  normalizeSkillResourcePath,
  renderSkillContent,
  SKILL_NAME_MAX_CHARS,
  SKILL_RESOURCE_PATH_MAX_CHARS,
} from './skills.js';
import { sessionModeLabel, skillAppliesToSessionMode } from './session-mode.js';
import type { WorkspaceBinding } from './tools.js';
import type { EntityKind, Foreshadow, SessionMode, Skill, WorkEntity } from './types.js';

export type KnowledgePermission = 'none' | 'read' | 'write';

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
    description: `列出当前绑定作品的设定卡索引（人物/地点/势力/物品/力量体系/其他），可带 kind 只看一类。每轮上下文只附摘要索引；需要具体设定细节时用 get_entity。`,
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
    description: '读取一张设定卡的完整详情（摘要、别名、硬约束/当前状态/关系/关键经历）。可用 entityId，或按名称/别名精确查找；写某角色或地点出场前先读它，避免设定漂移。',
    inputSchema: z.object({
      entityId: z.string().optional().describe('设定 id（索引里的 entity_…）；不确定时可改用 name'),
      name: z.string().optional().describe('设定名称或别名（精确匹配，大小写不敏感）'),
    }),
    execute: async ({ entityId, name }) => {
      const workId = await currentWorkId();
      if (workId === null) return workRefusal();
      let targetId = (entityId ?? '').trim();
      if (targetId !== '') {
        const entity = await repo.getEntity(workId, targetId);
        if (entity === null) return rejection(`找不到设定 ${targetId}；请先用 list_entities 查看可用 id`);
        return formatEntityDetail(entity);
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
      return formatEntityDetail(matches[0]!);
    },
  });

  const saveEntityTool = tool({
    description: `新建或更新当前作品的一张结构化设定卡。新建时不传 entityId，需要 kind 与 name；更新时传 entityId，只传要改的字段（未传字段保留原值）。kind：${ENTITY_KINDS.map((kind) => `${kind}=${ENTITY_KIND_LABELS[kind]}`).join(' / ')}。name 最多 ${ENTITY_NAME_MAX_CHARS} 字；aliases 为别名数组或“、”分隔字符串（最多 ${ENTITY_ALIAS_MAX_COUNT} 个）；summary 是一句话定位（最多 ${ENTITY_SUMMARY_MAX_CHARS} 字）；details 写清硬约束、说话/行动习惯、当前状态与变化（Markdown，最多 ${ENTITY_DETAILS_MAX_CHARS} 字）。同名/别名冲突会被拒绝，不会覆盖旧卡。`,
    inputSchema: z.object({
      entityId: z.string().optional().describe('已有设定 id；新建时不传'),
      kind: z.enum(ENTITY_KINDS as unknown as [EntityKind, ...EntityKind[]]).optional().describe('设定类型；新建时必填'),
      name: z.string().max(400).optional().describe('正式名称；新建时必填'),
      aliases: z.union([z.string().max(500), z.array(z.string().max(200)).max(30)]).optional().describe('别名，可传数组或用顿号/逗号分隔的字符串'),
      summary: z.string().max(1_000).optional().describe('一句话摘要/定位'),
      details: z.string().max(30_000).optional().describe('完整设定详情（Markdown）'),
    }),
    execute: async ({ entityId, kind, name, aliases, summary, details }) => {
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
      const entity: WorkEntity = {
        id: existing?.id ?? newId('entity'),
        workId,
        ...checked.value,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await repo.putEntity(entity);
      const verb = existing === null ? '已新建设定卡' : '已更新设定卡';
      return `${verb} [${ENTITY_KIND_LABELS[entity.kind]}] ${entity.name}（id: ${entity.id}）。摘要：${entity.summary === '' ? '（暂无）' : entity.summary}；详情 ${entityCharCount(entity.details)} 字${entity.aliases.length > 0 ? `；别名：${entity.aliases.join('、')}` : ''}。`;
    },
  });

  const listForeshadowsTool = tool({
    description: '列出当前作品的伏笔看板（默认只看待回收；可指定 open / resolved / all）。每条给 id、埋设章、是否久未回收、回收说明。写章或审稿前查看未回收伏笔，避免遗忘或提前揭晓。',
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
    description: `新建或更新一条待回收伏笔。新记录不传 foreshadowId；更新已有待回收伏笔传 foreshadowId，content / plantedChapter 只传要改的。content 写清埋下了什么（物件、话语、约定、异常等），最多 ${FORESHADOW_CONTENT_MAX_CHARS} 字；plantedChapter 是它实际出现在正文里的章号（1 起，可选）。只在正文真的埋下后再记录，不要编造；已回收伏笔不能再改，回收请用 resolve_foreshadow。`,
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
      const verb = existing === null ? '已记录伏笔' : '已更新伏笔';
      const chapterText = item.plantedChapter === null ? '' : `，埋设第 ${item.plantedChapter} 章`;
      return `${verb}（id: ${item.id}${chapterText}）：${item.content}`;
    },
  });

  const resolveForeshadowTool = tool({
    description: `把一个待回收伏笔标记为已回收。foreshadowId 来自伏笔看板/上下文的 foreshadow_… id；resolution 必须写清它在哪个情节如何兑现、留下什么结果（最多 ${FORESHADOW_RESOLUTION_MAX_CHARS} 字）；resolvedChapter 为实际回收章号（可选，不传则取当前最新章）。只有正文真的写到回收后才调用，别只在对话里口头说回收。`,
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
      const chapterText = item.resolvedChapter === null ? '' : `（回收第 ${item.resolvedChapter} 章）`;
      return `已回收伏笔 ${item.id}${chapterText}：${item.content} → ${item.resolution}`;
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
      ? { list_entities: listEntitiesTool, get_entity: getEntityTool }
      : {}),
    ...(access.entities === 'write' ? { save_entity: saveEntityTool } : {}),
    ...(access.foreshadows !== 'none' ? { list_foreshadows: listForeshadowsTool } : {}),
    ...(access.foreshadows === 'write' ? { save_foreshadow: saveForeshadowTool } : {}),
    ...(access.resolveForeshadows ? { resolve_foreshadow: resolveForeshadowTool } : {}),
    load_skill: loadSkillTool,
    read_skill_file: readSkillFileTool,
  };
}

export type KnowledgeTools = ReturnType<typeof createKnowledgeTools>;
