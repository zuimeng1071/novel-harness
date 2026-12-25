import type { HarnessRepository } from './repository.js';
import {
  normalizeSkillModes,
  SessionMode,
  SESSION_MODES,
  skillAppliesToSessionMode,
} from './session-mode.js';
import type { Skill, SkillResource } from './types.js';
import { DE_AI_FLAVOR_SKILL_CONTENT } from './skill-content/de-ai-flavor.js';
import { LONG_FORM_SKILL_CONTENT } from './skill-content/long-form.js';
import { OUTLINE_SKILL_CONTENT } from './skill-content/outline.js';
import { REVIEW_SKILL_CONTENT } from './skill-content/review.js';
import { REVISE_SKILL_CONTENT } from './skill-content/revise.js';
import { SHORT_FORM_SKILL_CONTENT } from './skill-content/short-form.js';

export const SKILL_NAME_MAX_CHARS = 40;
export const SKILL_TITLE_MAX_CHARS = 40;
export const SKILL_DESCRIPTION_MAX_CHARS = 180;
export const SKILL_CONTENT_MAX_CHARS = 16_000;
export const SKILL_SAMPLE_CONTENT_MAX_CHARS = 12_000;
export const SKILL_IMPORT_MAX = 50;
export const SKILL_CONTEXT_DESCRIPTION_MAX_CHARS = 160;
/** 单 Skill 随附文本资源限制。 */
export const SKILL_RESOURCE_MAX_FILES = 50;
export const SKILL_RESOURCE_MAX_BYTES = 256 * 1024;
export const SKILL_RESOURCE_TOTAL_BYTES = 1024 * 1024;
export const SKILL_RESOURCE_PATH_MAX_CHARS = 240;
/** 单个文件夹/压缩包一次最多检查的文件条目与解压总量。 */
export const SKILL_BUNDLE_MAX_FILES = 500;
export const SKILL_ZIP_MAX_BYTES = 20 * 1024 * 1024;

export const BUILTIN_SKILL_CREATED_BASE = 1_700_000_000_000;

/** 系统斜杠命令占用，Skill 命令不得同名（输入 /goal、/plan、/compact 走系统命令）。 */
export const RESERVED_SKILL_COMMANDS: readonly string[] = ['goal', 'plan', 'compact', 'skill'];
export const SKILL_COMMAND_PATTERN = /^[a-z][a-z0-9-]*$/;

/** 预设文风 Skill 的默认适用模式（保留早期“脑洞/框架不自动注入文风”的行为，编辑器可改）。 */
export const DEFAULT_STYLE_SKILL_MODES: readonly SessionMode[] = [SessionMode.Short, SessionMode.Long];

export function isReservedSkillCommand(name: string): boolean {
  return RESERVED_SKILL_COMMANDS.includes(name.trim().toLowerCase());
}

interface BuiltinSeed {
  name: string;
  title: string;
  description: string;
  content: string;
  /** 该预设默认适用的模式；不写时沿用文风预设的短篇＋长篇。 */
  modes?: readonly SessionMode[];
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
  {
    name: 'long-form',
    title: '长篇规范',
    description: '适用于长篇连载章节写作：章节目标与钩子、视角与信息边界、字数节奏、连续性同步与伏笔推进。',
    modes: [SessionMode.Long],
    content: LONG_FORM_SKILL_CONTENT,
  },
  {
    name: 'short-form',
    title: '短篇规范',
    description: '适用于短篇一次写完：开篇钩子、结构比例、冲突升级、伏笔回收与结尾收束，不分卷。',
    modes: [SessionMode.Short],
    content: SHORT_FORM_SKILL_CONTENT,
  },
  {
    name: 'review',
    title: '审查',
    description: '适用于短篇与长篇审稿：只报有原文证据的客观问题，用结构化批注提交，不改正文。',
    modes: [SessionMode.Short, SessionMode.Long],
    content: REVIEW_SKILL_CONTENT,
  },
  {
    name: 'de-ai-flavor',
    title: '去 AI 味',
    description: '适用于短篇与长篇成稿检查：清理词句层 AI 味与短句碎片化，以减法改写为主，不新增情节。',
    modes: [SessionMode.Short, SessionMode.Long],
    content: DE_AI_FLAVOR_SKILL_CONTENT,
  },
  {
    name: 'outline',
    title: '大纲规范',
    description: '适用于框架与长篇的大纲搭建：全书大纲、卷纲、章纲与设定文档的结构、硬约束与落库位置。',
    modes: [SessionMode.Framework, SessionMode.Long],
    content: OUTLINE_SKILL_CONTENT,
  },
  {
    name: 'revise',
    title: '修稿',
    description: '适用于短篇与长篇改稿：先读原文与作者意见，只改指定范围，保留事实与钩子并自检连续性。',
    modes: [SessionMode.Short, SessionMode.Long],
    content: REVISE_SKILL_CONTENT,
  },
];

/**
 * 内置预设 Skills（6 个文风预设 + 6 个规范 Skill）：默认启用，各自按 seed.modes 适用
 *（文风预设为短篇/长篇）；
 * 可在设置的轻量 Markdown 编辑器里改正文/模式/说明，删除只允许自定义 Skill。
 */
export const BUILTIN_SKILLS: readonly Skill[] = BUILTIN_SEEDS.map((seed, index) => ({
  id: `builtin-${seed.name}`,
  name: seed.name,
  title: seed.title,
  description: seed.description,
  content: seed.content,
  enabled: true,
  builtin: true,
  resources: [],
  modes: [...(seed.modes ?? DEFAULT_STYLE_SKILL_MODES)],
  createdAt: BUILTIN_SKILL_CREATED_BASE + index,
  updatedAt: BUILTIN_SKILL_CREATED_BASE + index,
}));

export const BUILTIN_STYLE_SKILLS = BUILTIN_SKILLS;

export interface SkillDraft {
  name: string;
  title: string;
  description: string;
  content: string;
  enabled: boolean;
  modes: SessionMode[];
  resources: SkillResource[];
}

export type SkillImportResult =
  | { ok: true; skills: SkillDraft[]; skipped: number; warnings: string[]; legacyInput: boolean }
  | { ok: false; message: string };

export type SkillField = 'name' | 'title' | 'description' | 'content' | 'modes';

export type SkillValidationResult =
  | { ok: true; value: SkillDraft }
  | { ok: false; field: SkillField; message: string };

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

const SKILL_RESOURCE_EXTENSIONS = new Set([
  'md', 'markdown', 'mdx', 'txt', 'text', 'rst', 'json', 'jsonc', 'json5', 'yaml', 'yml', 'toml',
  'ini', 'cfg', 'conf', 'env', 'properties', 'csv', 'tsv', 'xml', 'html', 'htm', 'css', 'scss', 'less',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd', 'sql',
  'graphql', 'gql', 'rs', 'go', 'java', 'kt', 'kts', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'rb', 'php',
  'lua', 'pl', 'swift', 'r', 'tex', 'log', 'gitignore', 'editorconfig',
]);

export function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  return unescape(encodeURIComponent(text)).length;
}

/** 判断相对路径是否是允许入库的文本资源（仅按路径/可选 MIME 判定，不读内容）。 */
export function isSkillTextResourcePath(rawPath: string, mime = ''): boolean {
  const path = rawPath.replace(/\\/g, '/').toLowerCase();
  const parts = path.split('/');
  if (parts.includes('__macosx') || (parts[parts.length - 1] ?? '') === '.ds_store') return false;
  const lowerMime = mime.toLowerCase();
  if (
    lowerMime.startsWith('text/') ||
    lowerMime === 'application/json' ||
    lowerMime === 'application/xml' ||
    lowerMime === 'application/javascript' ||
    lowerMime === 'application/yaml' ||
    lowerMime === 'application/x-yaml' ||
    lowerMime === 'application/toml' ||
    lowerMime === 'application/x-sh'
  ) {
    return true;
  }
  const base = parts[parts.length - 1] ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return false;
  return SKILL_RESOURCE_EXTENSIONS.has(base.slice(dot + 1));
}

/**
 * 把资源相对路径规范为 POSIX 形式；拒绝绝对路径、`..`、控制字符与超长路径。
 * 返回 null 表示路径不可作为 Skill 资源使用。
 */
export function normalizeSkillResourcePath(raw: string): string | null {
  let path = raw.trim().replace(/\\/g, '/');
  while (path.startsWith('./')) path = path.slice(2);
  if (path.startsWith('/')) return null;
  const parts = path.split('/').filter((part) => part !== '' && part !== '.');
  if (parts.length === 0) return null;
  if (parts.some((part) => part === '..' || /[\u0000-\u001f\u007f]/.test(part))) return null;
  const normalized = parts.join('/');
  if (normalized.length > SKILL_RESOURCE_PATH_MAX_CHARS) return null;
  return normalized;
}

/** 由规范路径与文本构造资源记录，统一换行为 LF 并计算 UTF-8 字节数与码点数。 */
export function createSkillResource(path: string, content: string): SkillResource {
  const normalizedContent = content.replace(/\r\n?/g, '\n');
  return {
    path,
    content: normalizedContent,
    bytes: utf8ByteLength(normalizedContent),
    chars: Array.from(normalizedContent).length,
  };
}

/** 归一化已存/编辑器传来的资源列表：补默认空数组、去非法路径与重名，重算大小并排序。 */
export function normalizeSkillResources(value: unknown): SkillResource[] {
  if (!Array.isArray(value)) return [];
  const resources: SkillResource[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (item === null || typeof item !== 'object') continue;
    const raw = item as { path?: unknown; content?: unknown };
    if (typeof raw.path !== 'string' || typeof raw.content !== 'string') continue;
    const path = normalizeSkillResourcePath(raw.path);
    if (path === null || path.toLowerCase() === 'skill.md' || seen.has(path)) continue;
    seen.add(path);
    resources.push(createSkillResource(path, raw.content));
  }
  return resources.sort((left, right) => left.path.localeCompare(right.path));
}

/** 把任意名称/标题规范为 DSH 风格 kebab-case；纯中文标题会退化为空串。 */
export function slugifySkillName(raw: string): string {
  let slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug === '') return '';
  if (!/^[a-z]/.test(slug)) slug = `skill-${slug}`;
  slug = slug.slice(0, SKILL_NAME_MAX_CHARS).replace(/-+$/g, '');
  return slug;
}

export const slugifyStyleSkillName = slugifySkillName;

/**
 * 从 base 规范出唯一命令名；重名/保留命令自动加 -2、-3… 后缀，并把结果加入 taken。
 * 纯中文/空 base 时用 fallbackSeed 的短哈希生成 skill-xxxxxx。
 */
export function uniqueSkillName(base: string, fallbackSeed: string, taken: Set<string>): string {
  let root = slugifySkillName(base);
  if (root === '') root = `skill-${shortHash(fallbackSeed)}`;
  let candidate = root;
  let suffix = 2;
  while (taken.has(candidate) || isReservedSkillCommand(candidate)) {
    const tail = `-${suffix}`;
    candidate = `${root.slice(0, SKILL_NAME_MAX_CHARS - tail.length).replace(/-+$/g, '')}${tail}`;
    suffix += 1;
  }
  taken.add(candidate);
  return candidate;
}

/** 把仓库里的旧 Skill 记录规范为当前结构：补齐 modes、清理非法模式；保留作者编辑内容。 */
export function normalizeStoredSkill(raw: Skill): Skill {
  const builtinPreset = raw.builtin
    ? BUILTIN_SKILLS.find((preset) => preset.id === raw.id || preset.name === raw.name)
    : undefined;
  const fallbackModes = builtinPreset?.modes ?? (raw.builtin ? DEFAULT_STYLE_SKILL_MODES : SESSION_MODES);
  return {
    ...raw,
    resources: normalizeSkillResources(raw.resources),
    modes: normalizeSkillModes(raw.modes, fallbackModes),
  };
}

/** 将内置预设写入仓库：只补建缺失项，不覆盖作者在设置里改过的正文/标题/模式/启停。 */
export async function seedBuiltinSkills(repo: HarnessRepository): Promise<void> {
  const existing = await repo.listSkills();
  const existingIds = new Set(existing.map((skill) => skill.id));
  for (const preset of BUILTIN_SKILLS) {
    if (!existingIds.has(preset.id)) await repo.putSkill({ ...preset, modes: [...preset.modes] });
  }
}

export const seedBuiltinStyleSkills = seedBuiltinSkills;

/**
 * 校验设置页轻量 Markdown 编辑器提交的 Skill。
 * 自定义 Skill 命令必须是唯一的小写 kebab-case，且不能占用系统斜杠命令。
 */
export function validateSkillInput(
  input: {
    name: string;
    title: string;
    description: string;
    content: string;
    enabled: boolean;
    modes: readonly string[];
    resources?: readonly SkillResource[];
  },
  context: { existing: readonly Skill[]; editingId?: string },
): SkillValidationResult {
  const name = input.name.trim().toLowerCase();
  if (name === '') return { ok: false, field: 'name', message: '请填写命令（例如 gulong，输入时用 /gulong 调用）' };
  if (name.length > SKILL_NAME_MAX_CHARS || !SKILL_COMMAND_PATTERN.test(name)) {
    return {
      ok: false,
      field: 'name',
      message: '命令只能使用小写字母、数字与连字符，以字母开头，最多 40 个字符',
    };
  }
  if (isReservedSkillCommand(name)) {
    return { ok: false, field: 'name', message: `/${name} 是系统命令，请换一个 Skill 命令` };
  }
  const builtinPreset = BUILTIN_SKILLS.find((skill) => skill.name === name);
  if (builtinPreset !== undefined && builtinPreset.id !== context.editingId) {
    return { ok: false, field: 'name', message: `/${name} 是内置 Skill 的保留命令，请换一个 Skill 命令` };
  }
  if (context.existing.some((skill) => skill.id !== context.editingId && skill.name === name)) {
    return { ok: false, field: 'name', message: `命令 /${name} 已被其他 Skill 使用` };
  }
  const title = clipChars(cleanInline(input.title), SKILL_TITLE_MAX_CHARS);
  if (title === '') return { ok: false, field: 'title', message: '请填写 Skill 标题' };
  const rawDescription = cleanInline(input.description);
  if (chars(rawDescription).length > SKILL_DESCRIPTION_MAX_CHARS) {
    return { ok: false, field: 'description', message: `适用说明最多 ${SKILL_DESCRIPTION_MAX_CHARS} 字` };
  }
  const content = input.content.replace(/\r\n/g, '\n').trim();
  if (content === '') return { ok: false, field: 'content', message: '请填写 Skill 正文（Markdown）' };
  if (chars(content).length > SKILL_CONTENT_MAX_CHARS) {
    return { ok: false, field: 'content', message: `Skill 正文最多 ${SKILL_CONTENT_MAX_CHARS} 字` };
  }
  const modes = normalizeSkillModes(input.modes, []);
  if (modes.length === 0) return { ok: false, field: 'modes', message: '至少选择一个适用模式' };
  const description =
    rawDescription === '' ? clipChars(`作者自定义 Skill：${title}。`, SKILL_DESCRIPTION_MAX_CHARS) : rawDescription;
  return {
    ok: true,
    value: {
      name,
      title,
      description,
      content,
      enabled: input.enabled,
      modes,
      resources: normalizeSkillResources(input.resources),
    },
  };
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
  raw: {
    name?: unknown;
    title?: unknown;
    description?: unknown;
    content?: unknown;
    enabled?: unknown;
    modes?: unknown;
  },
  taken: Set<string>,
  defaultModes: readonly SessionMode[],
): SkillDraft | null {
  const content = typeof raw.content === 'string' ? raw.content.replace(/\r\n/g, '\n').trim() : '';
  if (content === '' || chars(content).length > SKILL_CONTENT_MAX_CHARS) return null;
  const title = clipChars(cleanInline(typeof raw.title === 'string' ? raw.title : ''), SKILL_TITLE_MAX_CHARS);
  const explicitName = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (title === '' && explicitName === '') return null;
  const finalTitle = title === '' ? explicitName.slice(0, SKILL_TITLE_MAX_CHARS) : title;
  const description = clipChars(
    cleanInline(typeof raw.description === 'string' ? raw.description : '') || '作者导入的自定义 Skill。',
    SKILL_DESCRIPTION_MAX_CHARS,
  );
  const name = uniqueSkillName(explicitName === '' ? finalTitle : explicitName, `${finalTitle}-${content}`, taken);
  const modes = normalizeSkillModes(raw.modes, defaultModes);
  return {
    name,
    title: finalTitle,
    description,
    content,
    enabled: raw.enabled !== false,
    modes,
    resources: [],
  };
}

function legacySampleToSkill(
  raw: { name?: unknown; tag?: unknown; content?: unknown; enabled?: unknown },
  taken: Set<string>,
  fallbackTitle: string,
): SkillDraft | null {
  const sample = typeof raw.content === 'string' ? raw.content.replace(/\r\n/g, '\n').trim() : '';
  if (sample === '' || chars(sample).length > SKILL_SAMPLE_CONTENT_MAX_CHARS) return null;
  const rawTitle = cleanInline(typeof raw.name === 'string' ? raw.name : '') || fallbackTitle;
  const title = clipChars(rawTitle, SKILL_TITLE_MAX_CHARS);
  const tag = clipChars(cleanInline(typeof raw.tag === 'string' ? raw.tag : ''), 24);
  const description = clipChars(
    tag === '' ? '作者导入的文风样段 Skill（按需加载后作为语感参照）。' : `${tag} · 作者导入的文风样段 Skill。`,
    SKILL_DESCRIPTION_MAX_CHARS,
  );
  const name = uniqueSkillName(rawTitle, `${rawTitle}-${sample}`, taken);
  return {
    name,
    title,
    description,
    content: buildSampleSkillContent(title, tag, sample),
    enabled: raw.enabled !== false,
    modes: [...DEFAULT_STYLE_SKILL_MODES],
    resources: [],
  };
}

function parseJsonSkills(text: string, reserved: Set<string>): SkillImportResult {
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
      return { ok: false, message: '导入失败：缺少 skills 或 samples 数组（这不是 Skill 文件）' };
    }
  } else {
    return { ok: false, message: '导入失败：JSON 需要是 Skill 数组或带 skills 字段的对象' };
  }
  const skills: SkillDraft[] = [];
  let skipped = 0;
  for (const [index, item] of rawItems.entries()) {
    if (typeof item !== 'object' || item === null) {
      skipped += 1;
      continue;
    }
    const row = item as Record<string, unknown>;
    const rowName = typeof row.name === 'string' ? row.name : typeof row.command === 'string' ? row.command : undefined;
    const looksLikeSkill =
      fullSkillFormat || 'title' in row || 'description' in row || 'modes' in row || 'command' in row;
    const draft = looksLikeSkill
      ? normalizeSkillDefinition(
          {
            name: rowName,
            title: row.title,
            description: row.description,
            content: row.content,
            enabled: row.enabled,
            modes: row.modes,
          },
          reserved,
          SESSION_MODES,
        )
      : legacySampleToSkill(
          { name: rowName, tag: row.tag, content: row.content, enabled: row.enabled },
          reserved,
          `自定义文风 ${index + 1}`,
        );
    if (draft === null) skipped += 1;
    else skills.push(draft);
  }
  if (skills.length > SKILL_IMPORT_MAX) {
    return { ok: false, message: `单次最多导入 ${SKILL_IMPORT_MAX} 个 Skill，请拆分文件` };
  }
  if (skills.length === 0) {
    return { ok: false, message: '没有可导入的 Skill（需要非空正文且不超过长度上限）' };
  }
  return { ok: true, skills, skipped, warnings: [], legacyInput: true };
}

function stemOf(filename: string | undefined): string {
  if (filename === undefined) return '';
  const base = filename.replace(/\\/g, '/').split('/').pop() ?? '';
  return base.replace(/\.[^.]+$/, '').trim();
}

interface FrontmatterBlock {
  attrs: Record<string, string>;
  body: string;
}

function parseYamlInline(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) return trimmed;
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .slice(1, -1)
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function parseYamlBlockScalar(
  lines: readonly string[],
  start: number,
  end: number,
  marker: string,
): { value: string; next: number } {
  const folded = marker.startsWith('>');
  const collected: string[] = [];
  let index = start;
  while (index < end) {
    const line = lines[index]!;
    if (line.trim() === '') {
      collected.push('');
      index += 1;
      continue;
    }
    if (!/^[ \t]/.test(line)) break;
    collected.push(line);
    index += 1;
  }
  while (collected.length > 0 && collected[collected.length - 1]!.trim() === '') collected.pop();
  const indents = collected
    .filter((line) => line.trim() !== '')
    .map((line) => line.length - line.trimStart().length);
  const indent = indents.length === 0 ? 0 : Math.min(...indents);
  const dedented = collected.map((line) => (line.trim() === '' ? '' : line.slice(Math.min(indent, line.length))));
  if (!folded) return { value: dedented.join('\n').trim(), next: index };
  const parts: string[] = [];
  for (let position = 0; position < dedented.length; position += 1) {
    const line = dedented[position]!;
    if (line === '') {
      parts.push('\n');
      continue;
    }
    const previous = position > 0 ? dedented[position - 1]! : '';
    if (previous !== '' && !/^\s/.test(line) && !/^\s/.test(previous)) parts.push(` ${line}`);
    else parts.push(line);
  }
  return { value: parts.join('').trim(), next: index };
}

function extractFrontmatter(text: string): FrontmatterBlock | null {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  if ((lines[0] ?? '').trim() !== '---') return null;
  let closing = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if ((lines[index] ?? '').trim() === '---') {
      closing = index;
      break;
    }
  }
  if (closing === -1) return null;
  const attrs: Record<string, string> = {};
  let index = 1;
  while (index < closing) {
    const trimmed = lines[index]!.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      index += 1;
      continue;
    }
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(trimmed);
    if (match === null) {
      index += 1;
      continue;
    }
    const key = match[1]!.toLowerCase();
    const rawValue = match[2]!.trim();
    if (/^[|>][+-]?$/.test(rawValue)) {
      const block = parseYamlBlockScalar(lines, index + 1, closing, rawValue);
      attrs[key] = block.value;
      index = block.next;
    } else {
      attrs[key] = parseYamlInline(rawValue);
      index += 1;
    }
  }
  return { attrs, body: lines.slice(closing + 1).join('\n').trim() };
}

function firstParagraph(body: string): string {
  for (const line of body.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('```')) continue;
    return trimmed.replace(/^[-*+>]\s+/, '');
  }
  return '';
}

/** 构造导入时判定保留名的集合：系统命令 +（可选）内置预设 + 额外已用名。 */
export function createReservedSkillNames(extra: readonly string[] = [], reserveBuiltins = true): Set<string> {
  return new Set<string>([
    ...(reserveBuiltins ? BUILTIN_SKILLS.map((skill) => skill.name) : []),
    ...RESERVED_SKILL_COMMANDS,
    ...extra.map((name) => name.trim().toLowerCase()).filter((name) => name !== ''),
  ]);
}

/**
 * 解析标准 DSH / Agent Skills 的 `SKILL.md`（或同等带 YAML frontmatter 的 Markdown）。
 * `reserved` 会被原地加入本次解析生成的 name，保证批量/目录导入内同名也唯一。
 */
export function parseSkillFrontmatterContent(
  text: string,
  reserved: Set<string>,
  options: { filename?: string; fallbackName?: string } = {},
): SkillImportResult {
  const frontmatter = extractFrontmatter(text);
  if (frontmatter === null) {
    return { ok: false, message: '导入失败：SKILL.md 缺少 YAML frontmatter（用 --- 包围 name 与 description）' };
  }
  const { attrs, body } = frontmatter;
  if (body === '') return { ok: false, message: '导入失败：frontmatter 之后没有 Skill 正文' };
  if (chars(body).length > SKILL_CONTENT_MAX_CHARS) {
    return { ok: false, message: `Skill 正文超过 ${SKILL_CONTENT_MAX_CHARS} 字上限` };
  }
  const rawStem = stemOf(options.filename);
  const stem = rawStem.toLowerCase() === 'skill' ? '' : rawStem;
  const fallbackName = cleanInline(options.fallbackName ?? '');
  const heading = /^#\s+(.+?)\s*#*\s*$/m.exec(body)?.[1]?.trim() ?? '';
  const attrName = (attrs.name ?? attrs.command ?? '').trim();
  const warnings: string[] = [];
  if (attrName === '') warnings.push('frontmatter 未填写 name，已按目录/标题自动命名');
  if (cleanInline(attrs.description ?? '') === '') warnings.push('frontmatter 未填写 description，已按正文首段生成适用说明');
  const nameSource = attrName !== '' ? attrName : fallbackName || stem || heading || 'skill';
  const title = clipChars(
    cleanInline(attrs.title ?? '') || cleanInline(heading) || attrName || fallbackName || stem || '自定义 Skill',
    SKILL_TITLE_MAX_CHARS,
  );
  const name = uniqueSkillName(nameSource, `${title}-${body}`, reserved);
  if (attrName !== '' && name !== attrName) {
    warnings.push(`name「${attrName}」已规范为唯一命令 /${name}`);
  }
  const description = clipChars(
    cleanInline(attrs.description ?? '') || cleanInline(firstParagraph(body)) || '作者导入的自定义 Skill。',
    SKILL_DESCRIPTION_MAX_CHARS,
  );
  const enabledAttr = (attrs.enabled ?? '').trim().toLowerCase();
  const enabled = !['false', '0', 'no', 'off', 'disabled'].includes(enabledAttr);
  const modes = normalizeSkillModes(attrs.modes ?? attrs.mode, SESSION_MODES);
  return {
    ok: true,
    skills: [{ name, title, description, content: body, enabled, modes, resources: [] }],
    skipped: 0,
    warnings,
    legacyInput: false,
  };
}

function parseTextSkills(text: string, filename: string | undefined, reserved: Set<string>): SkillImportResult {
  const stem = stemOf(filename);
  const blocks = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .split(/(?:^|\n)[ \t]*---[ \t]*(?=\n|$)/)
    .map((block) => block.trim())
    .filter((block) => block !== '');
  if (blocks.length === 0) return { ok: false, message: '导入失败：文件没有可导入的文本内容' };
  const skills: SkillDraft[] = [];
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
  if (skills.length > SKILL_IMPORT_MAX) {
    return { ok: false, message: `单次最多导入 ${SKILL_IMPORT_MAX} 个 Skill，请拆分文件` };
  }
  if (skills.length === 0) {
    return { ok: false, message: '没有可导入的 Skill 内容（空片段或超过 12,000 字的片段已跳过）' };
  }
  return { ok: true, skills, skipped, warnings: [], legacyInput: true };
}

/**
 * 解析设置页导入的 Skill：
 * - JSON：`{ skills: [{ name|command?, title, description?, content, enabled?, modes? }] }` 或数组（通用 Skill，未写 modes 默认四模式）；
 * - JSON：旧文风库 `{ samples: [{ name, tag, content }] }` 或样本数组（每条转为自定义文风 Skill，适用短篇/长篇）；
 * - Markdown/TXT：带 YAML frontmatter（name/title/description/modes/enabled）→ 单个通用 Skill；
 * - Markdown/TXT（无 frontmatter）：`---` 分隔片段，每个 `# 标题` 转为文风样段 Skill（兼容旧导入）。
 * 名称自动规范为唯一 kebab-case；内置预设与系统命令名保留，重名/冲突会加后缀。
 */
export function parseSkillImport(
  text: string,
  options: { filename?: string; reservedNames?: readonly string[]; reserveBuiltins?: boolean } = {},
): SkillImportResult {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (clean === '') return { ok: false, message: '导入失败：文件是空的' };
  const reserved = createReservedSkillNames(options.reservedNames ?? [], options.reserveBuiltins !== false);
  const filename = options.filename ?? '';
  const looksJson = clean.startsWith('{') || clean.startsWith('[') || filename.toLowerCase().endsWith('.json');
  if (looksJson) return parseJsonSkills(clean, reserved);
  const frontmatter = extractFrontmatter(clean);
  if (frontmatter !== null) return parseSkillFrontmatterContent(clean, reserved, { filename });
  if (stemOf(filename).toLowerCase() === 'skill') {
    return { ok: false, message: '导入失败：SKILL.md 缺少 YAML frontmatter（用 --- 包围 name 与 description）' };
  }
  return parseTextSkills(clean, filename, reserved);
}

export const parseStyleSkillImport = parseSkillImport;

/** 每轮附带的 DSH 式目录：当前模式适用的启用 Skill 名称/标题/适用说明，不含正文。 */
export function renderSkillCatalog(
  skills: readonly Skill[],
  options: { mode?: SessionMode | null; maxChars?: number } = {},
): string {
  const mode = options.mode ?? null;
  const applicable = skills.filter((skill) => skill.enabled && skillAppliesToSessionMode(skill.modes, mode));
  if (applicable.length === 0) return '';
  const maxChars = options.maxChars ?? 1_600;
  const lines = [
    '<available_skills>',
    '当前适用的 Skills 目录（只列命令/名称、标题与适用说明，不是完整指引）。作者已经用 /命令 显式加载的 Skill 正文已在本轮提供，无需重复 load_skill；其余情况当作者请求或任务气质与某个 Skill 契合时，在开始前调用 load_skill 按精确 name 加载完整指引；不要只凭下面的描述猜测内容。',
  ];
  let used = 0;
  let listed = 0;
  for (const skill of applicable) {
    const description = clipChars(skill.description, SKILL_CONTEXT_DESCRIPTION_MAX_CHARS);
    const line = `- ${skill.name} — ${skill.title}：${description}`;
    const cost = chars(line).length + 1;
    if (listed > 0 && used + cost > maxChars) break;
    lines.push(line);
    used += cost;
    listed += 1;
  }
  if (applicable.length > listed) lines.push(`- ……还有 ${applicable.length - listed} 个启用的 Skill 未列出`);
  lines.push(
    '通常只加载与当前任务最匹配的 1 个（最多 2 个），其他情况不必加载；作者本轮明确要求、已确认设定与作品写作要求始终优先于 Skill。',
    '若加载的 Skill 列出随附资源，需要时用 read_skill_file(name, path) 按路径读取；不要猜测未读取的资源内容。',
    '</available_skills>',
  );
  return lines.join('\n');
}

export const renderStyleSkillCatalog = renderSkillCatalog;

/** load_skill 与显式 /name 调用共用的 <skill_content> 块；有附属资源时列出路径供按需读取。 */
export function renderSkillContent(
  skill: Pick<Skill, 'name' | 'title' | 'content'> & { resources?: readonly SkillResource[] },
): string {
  const lines = [
    `<skill_content name="${skill.name}" title="${skill.title}">`,
    skill.content.trim(),
  ];
  const resources = skill.resources ?? [];
  if (resources.length > 0) {
    lines.push(
      '',
      '## 随附资源（只读）',
      '以下文本资源随本 Skill 一起提供，需要时用 read_skill_file(name, path) 按需读取；未读取的资源不要当作已知，脚本只作为文本参考、不会被执行：',
      ...resources.map((resource) => `- ${resource.path}（${resource.chars} 字）`),
    );
  }
  lines.push(
    '---',
    '以上是 Skill 指引：按其中的方法、流程与约束完成当前任务。若包含示例，不要照抄其中的原句或情节；作者本轮明确要求、已确认设定与作品写作要求始终优先。',
    '</skill_content>',
  );
  return lines.join('\n');
}

export const renderStyleSkillContent = renderSkillContent;
