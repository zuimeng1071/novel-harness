import type { HarnessRepository } from './repository.js';
import type { StyleSkill } from './types.js';

export const STYLE_SKILL_NAME_MAX_CHARS = 40;
export const STYLE_SKILL_TITLE_MAX_CHARS = 40;
export const STYLE_SKILL_DESCRIPTION_MAX_CHARS = 180;
export const STYLE_SKILL_CONTENT_MAX_CHARS = 16_000;
export const STYLE_SAMPLE_CONTENT_MAX_CHARS = 12_000;
export const STYLE_SKILL_IMPORT_MAX = 50;
export const STYLE_SKILL_CONTEXT_DESCRIPTION_MAX_CHARS = 160;

export const BUILTIN_STYLE_CREATED_BASE = 1_700_000_000_000;

interface BuiltinSeed {
  name: string;
  title: string;
  description: string;
  content: string;
}

const BUILTIN_SEEDS: readonly BuiltinSeed[] = [
  {
    name: 'apocalypse',
    title: '末日废土',
    description: '适用于末世、废土、灾变后的生存叙事：冷硬克制，以稀缺资源与环境压迫推动紧张感与微小希望。',
    content: `# 文风 Skill：末日废土
## 语感与节奏
- 冷、硬、克制：不急着解释世界，让读者通过缺什么、怕什么、怎么活下来理解规则。
- 紧张来自具体约束（水、药、燃料、夜里不能开灯、声音会引来东西），不是连续喊危险。
- 段落短促但不碎片化；日常求生细节与突发暴力交替，平静时也要埋着压迫感。
## 描写与用词
- 优先可触摸的实物：锈、沙、盐渍、消毒水、胶带、罐头、仪表读数；少用空泛的“恐怖/绝望/末世感”。
- 环境是压力表：风沙方向、光线、气味、可用水源与退路要参与人物决策。
- 对话省去寒暄，信息带代价；角色不发表长篇世界观演讲，规则藏在行动与失误里。
## 叙事与人物
- 每个场景明确：谁想要什么、缺什么、最晚什么时候拿到、失败会失去什么。
- 人物做选择而非只被动逃跑；展示取舍（救人还是保水、绕路还是冒险）。
- 希望保持微小但真实：一顿热食、修好的灯、可信的同伴，不让全文只剩阴郁。
## 避免
- 避免廉价血浆、无意义虐杀、角色集体降智、强行“人性本恶”说教。
- 避免现代物资突然无限供给；每次获得资源都应有来源或代价。
## 原创示例
风从北边来，卷着碎玻璃渣敲在铁皮上。
她把水壶倒过来，等了三秒，滴下两滴。孩子咽口水的声音比风还响。
“绕后街。”她说，“前面那条近路，昨晚有灯。”`,
  },
  {
    name: 'farming',
    title: '种田经营',
    description: '适用于种田、经营、建设领地与慢节奏日常：用工序细节、烟火气与可见积累带来踏实满足。',
    content: `# 文风 Skill：种田经营
## 核心快感
- 从无到有的可见积累：一块荒地、第一口井、第一顿饱饭、第一笔盈余；用具体数字、清单与前后对比让进展可感。
- 解决具体问题：种子、肥力、农具、水源、销路、邻里分工；每一步都有生活常识支撑。
- 烟火气与人情：灶台、饭桌、节令、手艺、邻里往来；冲突多来自利益摩擦与观念差异，不靠全员恶人。
## 节奏
- 慢中有钩：日常劳作铺陈后，在播种、修缮、收成、开张等节点给清楚的小回收。
- 一个场景只解决一件小事，但让下一件事自然冒头；避免流水账，也不要突然开挂灭世。
- 金手指或系统要服务于种植、加工、经营或手艺，每次升级对应新的可做之事。
## 描写与用词
- 写手感、气味、声音：锄头入土的阻力、蒸汽、新米香、木料刨花、算盘与铜钱声。
- 工序写清“关键两步 + 结果”，不必写成说明书；让读者看懂主角为什么做对了。
- 对话口语、家长里短，带地方称谓与生活经验；避免每句都抖机灵。
## 避免
- 避免只列收益不写过程、无成本丰收、突然工业化碾压；避免把日常写成没有冲突的流水账。
## 原创示例
三亩薄田，先清石头。
林青把小于拳头大的埋回垄里，大的挑到田埂上，码成半人高的矮墙。晌午时，墙垒好了，地也平了，掌心磨出两个亮泡。
第一瓢水浇下去，泥土的颜色慢慢变深。他蹲在田边，听见地底下很轻的一声响。`,
  },
  {
    name: 'cultivation',
    title: '修仙问道',
    description: '适用于修仙、仙侠、宗门与境界成长：古典意象、资源因果、师门礼仪与斗法层次并重。',
    content: `# 文风 Skill：修仙问道
## 世界观与用词
- 境界、功法、灵田、丹房、符箓、灵脉等术语要有稳定规则与代价，新名词第一次出现时用行动或场景带出其用途。
- 用古典、简炼、带仪式感的叙述，少用现代网络梗与出戏的科技词；对话可古雅，但不堆砌生僻字。
## 叙事与节奏
- 修行是“资源—功法—时间—风险”的交换：每次突破或得宝都应体现消耗、因果或新麻烦。
- 宗门不是背景板：杂役、外门、内门有秩序与利益；人物按身份说话做事，不人人平等直呼其名。
- 斗法写清楚层次与胜负手：法宝、符箓、身法、灵力损耗与境界差距；避免只报招式名或凭气势互秒。
## 人物与情感
- 求道之心要有具体落点：摆脱贫困、护住家人、求证某理、争一口气；写选择而非空喊大道。
- 师徒、同门情谊与猜忌并存；对长辈与强者保留礼数，冲突通过规矩、赌约、比拼或暗流展开。
## 避免
- 避免境界通胀、无代价越级、长辈集体降智、长段设定说明书；避免把修仙写成纯数值面板。
## 原创示例
天未亮，云岚宗外门的灵田还浸在冷雾里。
林青提着木桶走过石阶，桶里是昨夜攒下的半瓢灵泉。按门规，杂役不得私取，可田里的三株青灵草若再不浇，便要枯死。
他在田埂前停了停，把桶放下，先朝山门方向行了一礼。
“弟子借灵泉一瓢，来日从月例里扣。”`,
  },
  {
    name: 'gulong',
    title: '古龙风',
    description: '适用于江湖、侠客、刀剑与冷冽对话：短句留白、电影感分镜、机锋对白与宿命寂寞。',
    content: `# 文风 Skill：古龙风
## 语感
- 短句、断行、留白：一句话能说完就不拖两句；关键判断与画面可以单独成段。
- 冷冽、克制、带一点诗性和宿命感；写风、灯、酒、雪、刀光等意象要有节制，意象服务于情绪与节奏。
- 留白不等于含糊：人物为何出刀、谁占上风，要让读者从动作与结果看清。
## 句法与分镜
- 多用名词与动作推进，少用连续长定语；可用排比、顶针、对仗，但不过度堆砌。
- 打斗写“决定性瞬间”与心理压力，少写逐招拆解；一刀之后写环境与人的反应。
- 对话短而机锋，善用反问、冷幽默与停顿；人物说话方式要能区分。
## 人物与情绪
- 江湖人把情义与寂寞藏在酒和笑话后面；重承诺、重对手，少直接抒情。
- 反派也要有姿态与逻辑，不写成工具人；胜负常有代价。
## 避免
- 避免每句都故作深沉、满篇格言、无序碎片句；不要照搬任何武侠作家的原句、人物或专有名词。
## 原创示例
夜。长街。
雨还没落。
灯先灭了。
他站在屋檐下，手里有刀，腰间的酒壶已经空了三日。
“你来晚了。”
“路上有雨。”
“雨里有鬼？”
“鬼没有。人有。”
刀出鞘的时候，街尾的灯忽然亮了。
不是风吹的。`,
  },
  {
    name: 'suspense',
    title: '悬疑冷峻',
    description: '适用于悬疑、推理、惊悚、规则怪谈：控制信息差，用可验证的日常细节积累不安，伏笔回收有据。',
    content: `# 文风 Skill：悬疑冷峻
## 气氛与视角
- 由外向内制造不安：先交代正常环境与可验证细节，再让其中一处不对；异常要具体（时间、数量、位置、称呼），不靠“恐怖”二字。
- 采用受限视角：人物知道什么、误以为什么、读者比人物多知道或晚知道一点，信息差就是张力。
- 冷峻克制：越靠近恐惧越简短，避免角色长篇尖叫与情绪说明。
## 结构与公平线索
- 每个异常至少留下一条可回看的线索（物件、时间点、证词矛盾、习惯），真相揭晓时能回指前文。
- 红鲱鱼要有合理性；误导来自人物认知或刻意隐瞒，不是作者硬藏信息。
- 悬念按小问题→小解答→更大问题推进；每章结束时留下一个具体的未解问题。
## 对话与细节
- 对话有问答错位、回避与重复；沉默和环境动作可以替代说话。
- 用感官细节控制节奏：声音突然停了、温度不对、镜面反光、时间显示；不要一味堆尸块与血浆。
## 避免
- 避免靠精神病、梦或双胞胎等万能反转；不要在开头就解释一切；不要把线索藏在与视角人物无关的旁白里。
## 原创示例
凌晨两点四十四分，周砚被滴水声弄醒。
厨房的龙头是关着的。他赤脚走过去，摸到池底一层新水，还是温的。
他抬头看窗。插销完好，玻璃上却有一个指印，从外面按上去的。
那指印很小，像小孩的。
他住十三楼。`,
  },
  {
    name: 'slice-of-life',
    title: '都市烟火',
    description: '适用于都市日常、职场、家庭、市井生活与治愈向故事：生活质感、自然对话、细微情绪与普通人的体面。',
    content: `# 文风 Skill：都市烟火
## 语感与细节
- 平实、温和、有生活纹理：写具体时辰、街角声音、饭香、衣角、通勤路线、手机消息，让人物住在真实城市里。
- 情绪克制，不强行煽情；让人物通过选择、动作与小物件表达关系，而不是旁白宣布“很温暖”或“很心酸”。
- 节奏舒缓但有微钩：一章里可以只解决一个现实小问题，却让关系或自我认知向前半步。
## 人物与对话
- 对话像真人说话：有停顿、错题、客套、玩笑与没说完的话；写到职业、地域或年龄习惯时用具体用语。
- 尊重普通人：不给职业分高低，不靠狗血冲突推动成长；冲突多来自现实压力、误解与旧习惯。
- 主角的成长靠可执行的小行动：一顿饭、一次道歉、一份新工作、一句说出口的话。
## 避免
- 避免悬浮豪门、网络热梗堆砌、强行刀子与说教金句；避免所有矛盾靠一句“我懂了”解决。
## 原创示例
晚高峰的地铁到站时，雨刚好停了。
许宁在便利店门口站了一会儿，把凉掉的关东煮汤喝完，才给母亲回消息：今晚不回去吃，别等。
母亲很快回了一个“好”，紧接着又是一条：“锅里给你留了汤。”
她看了两秒，把手机塞回口袋，转身走进亮着灯的那条街。`,
  },
];

/** 预设文风 Skills：默认启用；设置页可启停，删除只允许自定义 skill。 */
export const BUILTIN_STYLE_SKILLS: readonly StyleSkill[] = BUILTIN_SEEDS.map((seed, index) => ({
  id: `builtin-${seed.name}`,
  name: seed.name,
  title: seed.title,
  description: seed.description,
  content: seed.content,
  enabled: true,
  builtin: true,
  createdAt: BUILTIN_STYLE_CREATED_BASE + index,
  updatedAt: BUILTIN_STYLE_CREATED_BASE + index,
}));

export interface StyleSkillDraft {
  name: string;
  title: string;
  description: string;
  content: string;
  enabled: boolean;
}

export type StyleSkillImportResult =
  | { ok: true; skills: StyleSkillDraft[]; skipped: number }
  | { ok: false; message: string };

function chars(text: string): string[] {
  return Array.from(text);
}

function cleanInline(text: string | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

function clipChars(text: string, maxChars: number): string {
  const list = chars(text);
  return list.length <= maxChars ? text : list.slice(0, maxChars).join('');
}

function shortHash(text: string): string {
  let hash = 2166136261;
  for (const char of text) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).slice(0, 6);
}

/** 把任意名称/标题规范为 DSH 风格 kebab-case；纯中文标题会退化为空串。 */
export function slugifyStyleSkillName(raw: string): string {
  let slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug === '') return '';
  if (!/^[a-z]/.test(slug)) slug = `style-${slug}`;
  slug = slug.slice(0, STYLE_SKILL_NAME_MAX_CHARS).replace(/-+$/g, '');
  return slug;
}

function uniqueSkillName(base: string, fallbackSeed: string, taken: Set<string>): string {
  let root = slugifyStyleSkillName(base);
  if (root === '') root = `style-${shortHash(fallbackSeed)}`;
  let candidate = root;
  let suffix = 2;
  while (taken.has(candidate)) {
    const tail = `-${suffix}`;
    candidate = `${root.slice(0, STYLE_SKILL_NAME_MAX_CHARS - tail.length).replace(/-+$/g, '')}${tail}`;
    suffix += 1;
  }
  taken.add(candidate);
  return candidate;
}

/** 将预设 skills 写入仓库：缺少则补建，已存在则同步定义（保留用户启停状态）。 */
export async function seedBuiltinStyleSkills(repo: HarnessRepository): Promise<void> {
  const existing = await repo.listStyleSkills();
  const byId = new Map(existing.map((skill) => [skill.id, skill]));
  for (const preset of BUILTIN_STYLE_SKILLS) {
    const old = byId.get(preset.id);
    const next: StyleSkill = {
      ...preset,
      enabled: old?.enabled ?? true,
      createdAt: old?.createdAt ?? preset.createdAt,
      updatedAt: old?.updatedAt ?? preset.updatedAt,
    };
    if (
      old === undefined ||
      old.name !== next.name ||
      old.title !== next.title ||
      old.description !== next.description ||
      old.content !== next.content ||
      old.builtin !== true
    ) {
      await repo.putStyleSkill(next);
    }
  }
}

function buildSampleSkillContent(title: string, tag: string, sample: string): string {
  return `# 文风 Skill：${title}
## 使用方式
- 以下样段来自作者在设置中导入的文风样本，是作者认可的语感参照。
- 只参考语感、节奏、句法与意象密度；不要照抄其中的情节、人物、原句或意象组合。
- 作者本轮明确要求、作品写作要求（bible/requirements.md）与已确认设定优先于本样段。
- 若样段之间有差异，取共同特征；不要模仿其中的具体角色、地名或专有名词。
## ${tag === '' ? '样段' : `样段（${tag}）`}
${sample}`;
}

function normalizeSkillDefinition(
  raw: { name?: unknown; title?: unknown; description?: unknown; content?: unknown; enabled?: unknown },
  taken: Set<string>,
): StyleSkillDraft | null {
  const content = typeof raw.content === 'string' ? raw.content.replace(/\r\n/g, '\n').trim() : '';
  if (content === '' || chars(content).length > STYLE_SKILL_CONTENT_MAX_CHARS) return null;
  const title = clipChars(cleanInline(typeof raw.title === 'string' ? raw.title : ''), STYLE_SKILL_TITLE_MAX_CHARS);
  const explicitName = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (title === '' && explicitName === '') return null;
  const finalTitle = title === '' ? explicitName.slice(0, STYLE_SKILL_TITLE_MAX_CHARS) : title;
  const description = clipChars(
    cleanInline(typeof raw.description === 'string' ? raw.description : '') || '作者导入的自定义文风 Skill。',
    STYLE_SKILL_DESCRIPTION_MAX_CHARS,
  );
  const name = uniqueSkillName(explicitName === '' ? finalTitle : explicitName, `${finalTitle}-${content}`, taken);
  return { name, title: finalTitle, description, content, enabled: raw.enabled !== false };
}

function legacySampleToSkill(
  raw: { name?: unknown; tag?: unknown; content?: unknown; enabled?: unknown },
  taken: Set<string>,
  fallbackTitle: string,
): StyleSkillDraft | null {
  const sample = typeof raw.content === 'string' ? raw.content.replace(/\r\n/g, '\n').trim() : '';
  if (sample === '' || chars(sample).length > STYLE_SAMPLE_CONTENT_MAX_CHARS) return null;
  const rawTitle = cleanInline(typeof raw.name === 'string' ? raw.name : '') || fallbackTitle;
  const title = clipChars(rawTitle, STYLE_SKILL_TITLE_MAX_CHARS);
  const tag = clipChars(cleanInline(typeof raw.tag === 'string' ? raw.tag : ''), 24);
  const description = clipChars(
    tag === '' ? '作者导入的文风样段 Skill（按需加载后作为语感参照）。' : `${tag} · 作者导入的文风样段 Skill。`,
    STYLE_SKILL_DESCRIPTION_MAX_CHARS,
  );
  const name = uniqueSkillName(rawTitle, `${rawTitle}-${sample}`, taken);
  return { name, title, description, content: buildSampleSkillContent(title, tag, sample), enabled: raw.enabled !== false };
}

function parseJsonStyleSkills(text: string, reserved: Set<string>): StyleSkillImportResult {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return { ok: false, message: '导入失败：内容不是合法 JSON' };
  }
  let rawItems: unknown[];
  let fullSkillFormat = false;
  if (Array.isArray(payload)) {
    rawItems = payload;
  } else if (typeof payload === 'object' && payload !== null) {
    const record = payload as { skills?: unknown; samples?: unknown };
    if (Array.isArray(record.skills)) {
      rawItems = record.skills;
      fullSkillFormat = true;
    } else if (Array.isArray(record.samples)) {
      rawItems = record.samples;
    } else {
      return { ok: false, message: '导入失败：缺少 skills 或 samples 数组（这不是文风 Skill 文件）' };
    }
  } else {
    return { ok: false, message: '导入失败：JSON 需要是文风 Skill 数组或带 skills 字段的对象' };
  }
  const skills: StyleSkillDraft[] = [];
  let skipped = 0;
  for (const [index, item] of rawItems.entries()) {
    if (typeof item !== 'object' || item === null) {
      skipped += 1;
      continue;
    }
    const row = item as Record<string, unknown>;
    const looksLikeSkill = fullSkillFormat || 'title' in row || 'description' in row;
    const draft = looksLikeSkill
      ? normalizeSkillDefinition(
          {
            name: row.name,
            title: row.title,
            description: row.description,
            content: row.content,
            enabled: row.enabled,
          },
          reserved,
        )
      : legacySampleToSkill(
          { name: row.name, tag: row.tag, content: row.content, enabled: row.enabled },
          reserved,
          `自定义文风 ${index + 1}`,
        );
    if (draft === null) skipped += 1;
    else skills.push(draft);
  }
  if (skills.length > STYLE_SKILL_IMPORT_MAX) {
    return { ok: false, message: `单次最多导入 ${STYLE_SKILL_IMPORT_MAX} 个文风 Skill，请拆分文件` };
  }
  if (skills.length === 0) {
    return { ok: false, message: '没有可导入的文风 Skill（需要非空正文/样段且不超过长度上限）' };
  }
  return { ok: true, skills, skipped };
}

function stemOf(filename: string | undefined): string {
  if (filename === undefined) return '';
  const base = filename.replace(/\\/g, '/').split('/').pop() ?? '';
  return base.replace(/\.[^.]+$/, '').trim();
}

function parseTextStyleSkills(text: string, filename: string | undefined, reserved: Set<string>): StyleSkillImportResult {
  const stem = stemOf(filename);
  const blocks = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .split(/(?:^|\n)[ \t]*---[ \t]*(?=\n|$)/)
    .map((block) => block.trim())
    .filter((block) => block !== '');
  if (blocks.length === 0) return { ok: false, message: '导入失败：文件没有可导入的文本内容' };
  const skills: StyleSkillDraft[] = [];
  let skipped = 0;
  blocks.forEach((block, index) => {
    const lines = block.split('\n');
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(lines[0] ?? '')?.[1]?.trim();
    const sample = (heading === undefined ? lines : lines.slice(1)).join('\n').trim();
    const title =
      heading ??
      (blocks.length === 1 ? stem || `自定义文风 ${index + 1}` : `${stem === '' ? '自定义文风' : stem} ${index + 1}`);
    const draft = legacySampleToSkill(
      { name: title, tag: stem === '' ? '' : `导入自 ${filename ?? stem}`, content: sample, enabled: true },
      reserved,
      title,
    );
    if (draft === null) skipped += 1;
    else skills.push(draft);
  });
  if (skills.length > STYLE_SKILL_IMPORT_MAX) {
    return { ok: false, message: `单次最多导入 ${STYLE_SKILL_IMPORT_MAX} 个文风 Skill，请拆分文件` };
  }
  if (skills.length === 0) {
    return { ok: false, message: '没有可导入的文风样段（空片段或超过 12,000 字的片段已跳过）' };
  }
  return { ok: true, skills, skipped };
}

/**
 * 解析设置页导入的文风 Skill：
 * - JSON：新格式 `{ skills: [{ name?, title, description?, content }] }`（完整文风指引，原样作为 skill 正文）；
 * - JSON：旧文风库 `{ samples: [{ name, tag, content }] }` 或样本数组（每条转为自定义 skill，正文按“样段参照”包装）；
 * - Markdown/TXT：`---` 分隔片段，首行 `# 标题` 作为文风名，样段按“样段参照”包装。
 * 名称自动规范为唯一 kebab-case；预设 skill 名称始终保留，重名会加后缀。
 */
export function parseStyleSkillImport(
  text: string,
  options: { filename?: string; reservedNames?: readonly string[] } = {},
): StyleSkillImportResult {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (clean === '') return { ok: false, message: '导入失败：文件是空的' };
  const reserved = new Set<string>([
    ...BUILTIN_STYLE_SKILLS.map((skill) => skill.name),
    ...(options.reservedNames ?? []).map((name) => name.trim().toLowerCase()).filter((name) => name !== ''),
  ]);
  const filename = options.filename ?? '';
  const looksJson = clean.startsWith('{') || clean.startsWith('[') || filename.toLowerCase().endsWith('.json');
  return looksJson
    ? parseJsonStyleSkills(clean.replace(/^\uFEFF/, ''), reserved)
    : parseTextStyleSkills(clean, filename, reserved);
}

/** 每轮附带的 DSH 式持久目录：只有名称/标题/适用说明，不含完整指引。 */
export function renderStyleSkillCatalog(
  skills: readonly StyleSkill[],
  options: { maxChars?: number } = {},
): string {
  const enabled = skills.filter((skill) => skill.enabled);
  if (enabled.length === 0) return '';
  const maxChars = options.maxChars ?? 1_600;
  const lines = [
    '<available_style_skills>',
    '可选的文风 Skills 目录（只列名称与适用说明，不是完整指引）。需要某种文风时，在动笔前用 load_style_skill 按精确 name 加载完整指引；不要只凭下面的描述猜测内容。',
  ];
  let used = 0;
  let listed = 0;
  for (const skill of enabled) {
    const description = clipChars(skill.description, STYLE_SKILL_CONTEXT_DESCRIPTION_MAX_CHARS);
    const line = `- ${skill.name} — ${skill.title}：${description}`;
    const cost = chars(line).length + 1;
    if (listed > 0 && used + cost > maxChars) break;
    lines.push(line);
    used += cost;
    listed += 1;
  }
  if (enabled.length > listed) lines.push(`- ……还有 ${enabled.length - listed} 个启用的文风 Skill 未列出`);
  lines.push(
    '通常只加载与当前任务最匹配的 1 个（最多 2 个），其他情况不必加载；作者本轮明确要求、已确认设定与作品写作要求始终优先于 Skill。',
    '</available_style_skills>',
  );
  return lines.join('\n');
}

/** load_style_skill 的返回：DSH 风格 <skill_content> 块，作为普通工具历史保留。 */
export function renderStyleSkillContent(skill: StyleSkill): string {
  return [
    `<skill_content name="${skill.name}" title="${skill.title}">`,
    skill.content.trim(),
    '---',
    '以上是文风 Skill 指引：只作本次写作的语感、节奏、句法与类型惯例参考。不要照抄其中的示例原句或情节；作者本轮要求、已确认设定与作品写作要求优先。',
    '</skill_content>',
  ].join('\n');
}
