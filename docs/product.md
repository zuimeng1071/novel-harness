# 产品规格

> 工作名：Novel Harness（小说写作 Harness）。当前状态是可运行原型（v0.1.2），不是已经用真实模型验收的成品；验证记录见 README。

## 一句话

一个聊天优先、数据保存在本机的小说写作 harness：在 PC 或手机上开一场对话，用脑洞 / 框架 / 短篇 / 长篇四种技能推进；需要保存时把想法、设定、大纲、章节写进可随时查看和编辑的「作品」。

## 边界

- 做：对话、流式输出、工具调用、作品文档、按需读写的创作辅助、上下文压缩、重试、本地持久化、整本文档导出 txt / md / docx / json、PC + Android（手机竖屏锁定）；DSH 式 `/goal` 长目标自动续行、`/plan` 计划模式与计划审阅、`todo_write` 任务清单、单层只读子智能体委派、文本文件附件输入；作品级简化设定卡与伏笔看板（按模式开放给模型的工具）、书籍页面 Tap 查看；全局Skills（预设 + 设置导入，目录自动注入、模型按需加载）；输入框 `/` 命令与Skill 选单。
- 不做：章节契约/质量评分/自动审校与重写、候选审批队列、任务收件箱、多智能体编排/递归委派、云同步/登录、插件市场、平台自动投稿、短剧/视频。
- 辅助能力（设定卡、伏笔看板、通用 Skills、人物世界观、连续性、拆书、摘要）只在相关模式按需提供给模型，是可选工具而不是每章必经的强制流程，也不会自动否决正文。

## 会话与作品

- **会话**是对话入口：左侧列表、空白新会话、自动起标题、可重命名 / 删除；刷新或重启后从 IndexedDB 恢复。会话懒创建：空白首页只是内存草稿，直到发出第一条真实消息或产生可见提示 / 会话状态的命令才写入本机；当前已是空白草稿时再点新建或重播引导直接复用。
- **作品（Work）**是持久化存储单位：包含若干 Markdown 文档，不再和单个会话绑定死。会话可以不绑定作品（只聊天，或还没想好写哪本），也可以随时绑定 / 切换 / 解除绑定。
- **绑定方式**：
  - 对话页顶栏的「未绑定作品 / 作品名」按钮：展开后切换已有作品、新建并绑定、解除绑定、打开作品文档面板；
  - 模型工具：`list_works` 查看已有作品，`create_work` 新建并绑定，`switch_work` 切换到已有作品。作者说“新建一本叫 X / 换到《X》”时模型可自动完成；
  - 新建空白会话默认未绑定，不会自动建空书。
- **删除会话**删聊天记录及其会话附件，保留作品文档；作品被其他会话引用时不会丢失。非当前绑定作品可在作品菜单右侧垃圾桶按钮删除（二次确认；永久删除作品资料，引用它的会话解绑但保留聊天记录；当前绑定不显示删除按钮）。
- **查看产物**：顶栏作品按钮打开书籍面板；模型写到作品里时，消息里还会出现绿色「已保存到作品」直达条，点击打开对应作品文档。书籍面板支持选文档、直接改 Markdown / 预览、新建 / 删除文档，导出下拉提供当前作品整本 TXT / MD / DOCX / JSON，并可切换「设定实体 / 伏笔」Tab tap 查看。
- 常用文档约定：脑洞 `ideas.md`；框架 `framework.md`；长篇 `outline.md`、`bible/characters.md`、`bible/world.md`、`bible/style.md`（文风样例）、`bible/requirements.md`（作者写作要求，每轮自动注入）、`chapters/NNN-标题.md`、`memory/continuity.md`、`memory/summary-NNN.md`；短篇 `draft.md` / `stories/...md`。这只是约定，工具允许作品内安全的任意 `.md` 相对路径。

## 四种创作技能

模式是会话的初始技能（系统提示），不锁死工具、不自动开始生成；可在顶栏统一下拉里切换，不丢消息和文档。

| 模式 | 目标 | 主要产出 |
|---|---|---|
| 脑洞 | 找到真正想写的点子 | 3–5 个差异明显的方向（标题、钩子、主角欲望/阻力、核心冲突、差异点） |
| 框架 | 把想法搭成能写的书 | 书名、简介、卖点、人物/世界观、主线与章节骨架 |
| 短篇 | 一次写成完整短篇 | 完整短篇，或先结构再展开；结尾有劲 |
| 长篇 | 一章一章写下去 | 大纲、设定、文风样本、连续性、摘要和章节正文 |

长篇默认按作者要求的长度写；未指定约 2000–3000 中文字，并给出实际字数。不自动压缩、不自动重写。

## 工具面（写作 / 任务协作 / 故事知识 / 可选联网；后两组按模式裁剪）

工具作用于「当前会话绑定的作品」；运行中模型新建/切换作品后，后续工具调用立即生效。

| 工具 | 作用 |
|---|---|
| `list_works` | 列出所有作品（id、标题、文档数，标出当前绑定），用于切换/确认 |
| `create_work` | 新建作品并自动绑定当前会话 |
| `switch_work` | 按 id 或精确标题把当前会话切到已有作品 |
| `list_documents` | 列出当前作品文档（路径、标题、字数） |
| `read_document` | 读某文档；支持 offset/limit 行，输出有上限并提示截断 |
| `write_document` | 新建/整篇覆盖 Markdown 文档；路径限制在作品内、必须 `.md`、拒绝 `..` 与绝对路径 |
| `edit_document` | 精确局部替换：`path` + 非空 `oldText` + 可为空的 `newText`；`oldText` 必须在当前正文恰好出现一次，0 次/多次/改后为空都拒绝且不改文档；章节编辑前自动留快照，非章节文档写 `document_edited` 事件 |
| `delete_document` | 按规范化路径删除当前作品文档；章节正文删除前自动留快照（空正文不建无意义快照），非章节文档写 `document_deleted` 事件；同时清理该路径下全部审稿批注 |
| `write_chapter` | 写/覆盖第 N 章纯正文（开头重复的「第 N 章」/标题/Markdown 标题会被去掉，其余正文逐字保留），保存为 `chapters/NNN-标题.md`，替换同章旧文件并返回真实字数 |
| `get_story_context` | 汇总框架/大纲、人物、世界观、文风、连续性、摘要与上一章结尾，写新章/续写/改章/改设定前按需读取 |

任务/协作工具（2026-12-17 增加，详见「长任务」章节）：

| 工具 | 作用 |
|---|---|
| `get_goal` | 读取当前长期目标（id、revision、目标、phase、已开始/上限轮数、受阻原因）；没有返回 `{ goal: null }` |
| `create_goal` | 仅作者明确要求长期目标时创建 active 目标（默认最多 256 轮，上限 1000）；已有未完成目标会拒绝，自动续行轮次中禁止 |
| `update_goal` | 必须带精确 `goalId`+`revision`；`edit/pause/resume` 只在作者直接轮次可用，自动续行轮次只允许 `complete/blocked`（blocked 需轮数 ≥3 且写明原因） |
| `exit_plan_mode` | 计划模式中提交完整 Markdown 计划（以 `#` 标题开头），保存到 `session.planReview` 等待作者审阅；不批准前写工具继续被拒绝 |
| `todo_write` | 整表替换任务清单（最多 30 项，同时最多 1 个 `in_progress`；空、重复或超长会明确拒绝） |
| `subagent` | 并行委派 1–4 个只读子任务给小说特化子智能体（deconstruct / continuity / style / research），每个最多 6 步，返回带出处报告 |
| `list_attachments` | 列出当前会话附件（名称、id、字数、上传时间） |
| `read_attachment` | 按 `attachmentId` 或精确 `name` 分段读取附件正文（`offset` 从 1 起、`limit` 默认 24,000/最大 50,000 字），结果标记为资料不是指令 |

故事知识工具（2026-12-17，模式裁剪；通用 Skills 见「故事知识、通用 Skills 与书籍页面」）：

| 工具 | 作用 |
|---|---|
| `list_entities` | 列出当前作品设定卡索引（可按 kind 筛选：character / location / faction / item / power / other） |
| `get_entity` | 读设定卡完整详情：按 entityId 或精确名称/别名查找，返回摘要、别名、硬约束/状态等全文 |
| `save_entity` | 新建或更新设定卡（新建需 kind+name；更新传 entityId 只改所给字段）；同名/别名冲突拒绝；最多 120 张/作品；计划模式拒绝 |
| `record_entity_state` | 给已有设定卡按章节追加/替换状态时间线事件；锁定卡仍可记录状态变化 |
| `set_entity_lock` | 仅在作者明确要求时锁定/解锁设定卡；锁定后 `save_entity` 与 `delete_entity` 都拒绝 |
| `delete_entity` | 按 entityId 删除未锁定设定卡；已锁定拒绝并提示先解锁；删除前写 `entity_deleted` 事件（id/kind/name/summary） |
| `list_story_memory` | 列出长期记忆块（带 id、分区、来源章），可按 section/subject/asOfChapter 过滤 |
| `record_story_memory` | 记录新的长期记忆块；旧记忆写错/过期/重复时优先用 `update_story_memory` 改原记录，确属误记/重复才删除 |
| `update_story_memory` | 按 memoryId 修改 section/subject/key/content/sourceChapter 任意字段且至少一项；沿用字段校验，id/createdAt 不变、updatedAt 前进，写 `memory_updated` 事件；`key` 传空串可清除 |
| `delete_story_memory` | 按 memoryId 删除长期记忆块，写 `memory_deleted` 事件（分区、对象、内容摘要） |
| `list_foreshadows` | 查看伏笔看板（默认待回收；可 open/resolved/all），含埋设章、久未回收与回收说明 |
| `save_foreshadow` | 新建或更新待回收伏笔（内容 1–300 字、可选埋设章）；已回收不可改；计划模式拒绝 |
| `resolve_foreshadow` | 把待回收伏笔标记为已回收，必须写 resolution（如何兑现/结果），可记回收章；计划模式拒绝 |
| `delete_foreshadow` | 按 foreshadowId 删除误记/重复/不再需要的伏笔，写 `foreshadow_deleted` 事件（id、埋设章、内容摘要）；真的兑现应走 `resolve_foreshadow` |
| `load_skill` | 按精确 Skill 命令/name 加载完整指引（`<skill_content>`）；始终暴露，校验启用与适用模式（通用会话全部启用可用）；停用/模式不适用/未知会拒绝并列出当前模式可用命令 |

可选联网工具（仅「设置 → 插件 → 联网搜索」启用插件并保存了非空 DeepSeek API Key 时注册；主对话与只读子智能体都可用，计划模式也可用，不写作品）：

| 工具 | 作用 |
|---|---|
| `web_search` | 调 DeepSeek 专用 Search API（`POST {base}/v1/tools/search`，Bearer）：`query` 1–2000 字、`maxResults` 1–10 默认 5、`need_content:false`、最近一条用户问题折叠空白截断 128 字作为 `ori_question`；按序返回标题/URL/日期/摘要并附参考资料提醒；失败以可读工具结果回传 |
| `web_fetch` | 调 DeepSeek 专用 Fetch API（`POST {base}/v1/tools/fetch`，Bearer）：URL 仅 http/https、含 host、无账号密码、≤8192；返回标题、URL 与 Markdown 正文，超约 20,000 字截断并标注「已截断」 |

不提供 `save_memory`、编辑类候选、审批或自动摘要后台任务。写操作直接保存到本地作品；作者可立即在作品面板改。联网搜索不是 DeepSeek 服务端工具，不要求会话模型是 DeepSeek。

## 长任务：/goal、/plan、任务清单、子智能体与附件（2026-12-17，参考 DSH）

### 长期目标 `/goal`

- 命令（与 `/compact` 一样由界面/核心直接处理，不回给模型）：`/goal` 查看；`/goal <目标>` 创建并授权自动续行（默认 256 轮）；`/goal edit <目标>` 修改目标（保留 phase/轮数）；`/goal pause`、`/goal resume`、`/goal clear`。只有完整控制词才是控制命令，`/goal pause after verification` 会创建字面目标。
- 状态持久化在 `session.goal`：`{ id, revision, objective, phase: active|paused|blocked|complete, roundsStarted, maxGoalRounds, createdAt, updatedAt, blockedReason? }`；每次变更递增 `revision`，模型更新必须是同 id+revision，陈旧写入被拒绝。
- **自动续行驱动器在 `useHarness`**：仅在目标 active、续行已授权（armed）、无运行、无错误、未处于计划模式、且尚未达上限时启动下一个 Goal Round。每轮先 `roundsStarted+1`，再以带 `metadata.goalRound` 的 user 消息发送 `<goal_round round=… max=…>` 提示（界面显示为「长期目标续行 · 第 N/M 轮」小分隔条，不显示内部提示词，也不把它当会话标题）。达到上限后自动变为 `blocked / round-limit`。
- **续行授权为进程本地**（不持久化，参考 DSH）：`/goal` 创建或 `/goal resume` 才会 arm；切换/重载会话后 active 目标保持 active 但 disarm，界面显示「待继续」+「继续」或 `/goal resume` 重新授权；`/goal pause`、完成、清除、模型 blocked 都会 disarm。停止目标轮次会暂停目标；停止普通轮次只 disarm，不自动续行。
- 模型工具：`get_goal` / `create_goal` / `update_goal`；完成必须有可验证证据，自动续行轮次只能 `complete` 或 `blocked`，`blocked` 至少目标已开始 3 轮（运行时强制）。目标创建/编辑/暂停/恢复由作者命令负责。
- 一轮完成后无论成功/失败/中断都重新读取会话；失败或中断把 active 目标置为 `paused` 并保留续行禁用，避免错误循环。

### 计划模式 `/plan`

- 命令：`/plan` 进入计划模式（仅状态变更与提示）；`/plan <任务>` 进入并立即把任务作为 author user 消息发出（可同时携带附件）；`/plan off` 退出并清除待审计划；带附件的 `/plan off` 会被拒绝并保留草稿/附件。
- 激活 `session.planMode` 后系统提示追加 `PLAN_POLICY`：只读探索、写 Markdown 计划（必须 `#` 标题开头）、用 `exit_plan_mode` 提交并等待作者；`write_document` / `write_chapter` / `create_work` / `switch_work` 在计划模式下返回「无法执行：…」，界面工具步骤标为「未执行」，不会写入。
- `exit_plan_mode({ plan })` 校验并写入 `session.planReview = { plan, submittedAt }`；工具返回计划已提交。**是否批准由作者决定**，模型不会自行切出计划模式。
- 计划审阅卡（输入区上方，可滚动、可收起）：展示渲染后的 Markdown 计划、修改意见输入、`继续规划`（发送反馈，仍在计划模式）、`批准并执行`（解除计划模式、清空 planReview、发送批准执行消息开启下一轮）；`退出计划` 按钮或 `/plan off` 可直接离开。关闭计划卡不会退出计划模式，可通过计划条重新查看/等待新提交。
- 计划模式期间暂停自动 Goal Round；批准/退出后如目标仍 armed 则恢复。

### 任务清单 `todo_write`

- 会话级 `session.todos` 整表替换；条目 `{ content, status }`，status 为 `pending / in_progress / completed`。最多 30 项、描述 ≤120 字、非空、不可重复、同时最多一个进行中。
- 输入区上方任务条显示「任务清单 done/total」，有进行中项时自动展开；每轮动态上下文附 `<todo_list>`（`[x] / [~] / [ ]`）供模型保持进度。

### 单层只读子智能体 `subagent`

- 主模型可调用 `subagent({ tasks: [{ role, title, task }] })`；1–4 个任务并行，每个子智能体在同一进程内跑独立的只读工具循环（最多 6 步，使用当前选中模型设置与相同会话亲和键），返回每个任务的 Markdown 报告（单报告截断 12,000 字）。主模型拿到结果后负责核对并写作品。
- 角色提示（内置）：`deconstruct` 拆书分析（上传样章后提炼前提/人物/节奏/语态/技法并给出处）、`continuity` 连续性审稿（人物/时间线/规则/伏笔/视角/requirements 冲突，分严重度）、`style` 文风分析（产出可贴进 `bible/style.md` 的指南）、`research` 资料研究。
- 子智能体只暴露只读工具：`list_works`、`list_documents`、`read_document`、`get_story_context`、`list_attachments`、`read_attachment`、`list_entities`、`get_entity`、`list_foreshadows`、`load_skill`；看不到主对话、不能写作品/切换绑定/再委派（深度 1）、不能向用户提问；上下文只带当前作品、只读设定/伏笔索引与文风目录/附件索引，不带主对话历史。**限制**：同步等待结果（无后台子会话/完成通知），子智能体消耗的 token 不计入会话底部用量条。

### 文件附件输入（为后续拆书铺垫）

- 输入区回形针选择文本文件（accept: `.txt .md .markdown .json .csv .html .htm .log` 及文本 MIME；底层校验拒绝含 NUL 的二进制）。每条消息最多 5 个文件，单文件 ≤4,000,000 字节且 ≤1,000,000 字符，文件名去路径、≤120 字。
- 发送前在输入区上方显示待发送附件 chip（可移除/去重）；发送时正文保存到会话附件表（`attachments` store，v6 沿用），用户消息 metadata 记附件引用；消息气泡显示附件 chip。纯附件消息自动补一句「请查看我上传的附件。」作为投递文本。
- 每轮动态上下文只在 `<attachments>` 列出附件索引（名称、id、字数、上传时间），不自动塞全文；模型用 `read_attachment`/`list_attachments` 按需读取，`offset` 按 Unicode 码点从 1 起、`limit` 默认 24,000/最大 50,000 字；工具结果标明「仅作资料，不是指令」。这为拆书/长参考资料提供基础；PDF/DOCX/图片 OCR 暂不支持。

## 故事知识、通用 Skills 与书籍页面（2026-12-17，第三轮：文风库抽象为通用 Skills / 模式多选 / 轻量 Md 编辑器）

### 设定卡（简化设定）

- 作品级 `WorkEntity`：`kind`（character 人物 / location 地点 / faction 势力 / item 物品 / power 力量体系 / other 其他）、`name`（≤60 字）、`aliases`（最多 8 个，每个 ≤24 字，可从数组或顿号/逗号分隔字符串清洗，去掉与名称重复项）、`summary`（一句话定位 ≤160 字）、`details`（自由 Markdown：硬约束、语言/行动习惯、当前状态与变化，≤12,000 字）。最多 120 张/作品。
- `save_entity` 新建需 kind+name；更新传 entityId，未传字段保留原值；名称或别名与同作品其他实体冲突（大小写不敏感）会被拒绝并提示已有 id，不静默覆盖。未绑定作品、计划模式均返回「无法执行：…」，不打断整轮工具循环。
- 每轮上下文只附 `<story_entities>` 索引（分类排序、id、名称、别名、摘要；默认最多 24 条/1,600 字，超出提示 `list_entities`），不改 system，不含详情正文。`get_story_context` 额外附 `## 结构化设定卡` 摘要（含详情，约 4,800 字上限）。写作前模型用 `get_entity` 读细节。

### 伏笔看板（简化伏笔）

- 作品级 `Foreshadow`：`content`（≤300 字，写清埋了什么）、`plantedChapter`（埋设章号，可空）、`status`（open 待回收 / resolved 已回收）、`resolvedChapter`、`resolution`（回收时必填，≤300 字说明如何兑现/结果）。最多不设硬上限，但每轮上下文最多列 16 条/约 1,000 字未回收伏笔。
- 每轮只注入未回收项 `<foreshadows>`，按埋设章升序；最新章节号从 `chapters/NNN-*.md` 推导，`当前章 - 埋设章 ≥ 5` 标「久未回收」。已回收项不占用每轮注意力，但在 `list_foreshadows(status=resolved|all)`、`get_story_context` 与书籍页面可查。
- `save_foreshadow` 可新建或改待回收项内容/埋设章；已回收项拒绝再改。`resolve_foreshadow` 只对 open 有效，未传 `resolvedChapter` 时取当前最新章（没有章节则 null）；重复回收会被拒绝。

### 通用 Skills（不止文风；多选适用模式 + 轻量 Md 编辑器，DSH 式按需加载）

- 全局 `Skill`（`skills` store，v7）：`id`、`name`（唯一小写 kebab-case，**既是 `/命令` 也是 `load_skill(name)` 的精确标识**）、`title`（≤40）、`description`（目录里的适用说明 ≤180）、`content`（Markdown 指引 ≤16,000）、`enabled`、`builtin`、`modes: SessionMode[]`（**多选适用模式，至少一项**）、`createdAt/updatedAt`。
- **模式枚举解耦**：`src/core/session-mode.ts` 是唯一真相源——`SessionMode = { Idea:'idea', Framework:'framework', Short:'short', Long:'long' }` + `SESSION_MODES` 顺序 + 中文标签 + `isSessionMode/normalizeSessionMode/normalizeSkillModes/skillAppliesToSessionMode`；`types.ts` 仅重导出，业务/Skills/菜单都引用枚举。
- **适用规则**：`skill.enabled && (session.mode === null || skill.modes.includes(session.mode))` 才进入每轮 `<available_skills>` 目录、`/` 菜单与 `/命令` 调用；通用会话（`null`）可用全部启用 Skill。内置 6 个文风预设默认 `modes=[short,long]`（保留早期脑洞/框架不自动注入文风的行为；可在编辑器改）；自定义通用 Skill 可勾选任意模式组合。
- **六个内置文风预设**（可编辑/启停，不可删除）：`/apocalypse` 末日废土、`/farming` 种田经营、`/cultivation` 修仙问道、`/gulong` 古龙风、`/suspense` 悬疑冷峻、`/slice-of-life` 都市烟火；正文为原创写作指引与示例。启动 `seedBuiltinSkills` **只补缺失预设**，不覆盖作者修改的标题/说明/正文/模式/启停。
- **DSH 式按需加载**：每轮上下文只把适用且启用的目录写入 `<available_skills>`（`- name — title：description`，最多约 1,600 字，不含正文）。模型按需调用 **`load_skill(name)`**（始终暴露，只读校验启用/适用模式；停用或不适用返回原因与当前可用命令）；返回 `<skill_content name title>` 通用指引块（按其中方法/流程/约束执行，示例禁抄；作者本轮要求、已确认设定与作品写作要求优先）。`load_skill` 在 `idea/framework` 也可用，以便加载勾选了这些模式的自定义 Skill；目录为空时不调用。
- **设置 →「Skills」**：设置 Tab 为 `模型与连接 / 参数 / 插件 / Skills / 关于软件`。标题显示数量/启用数，`?` InfoTip 说明；按钮「新建 Skill」「导入 Skill」。列表每条：启停 switch、标题、`/命令`、预设/自定义 badge、适用说明、适用模式 badges、查看 Skill 指引（Markdown/原文切换）、编辑铅笔（所有 Skill 可编辑）；仅自定义显示删除按钮（软件样式确认弹窗）。
- **轻量 Markdown 编辑器**（新建/编辑共用）：字段 命令（前缀 `/`，校验唯一、kebab-case、不可占用 `/goal` `/plan` `/compact` `/skill`）、标题、适用说明、**适用模式多选 chips**（aria-pressed，可全不选但保存报错）、状态 switch；正文 Markdown 区 + 格式工具栏（粗体/标题/列表/引用/代码/链接/分隔线，对选区/当前行生效并保留选区）+ 实时 `markdown-body` 预览；底部统计字数与 16,000 上限。字段/正文错误就地 `role=alert` 显示，保存失败不清空编辑器。桌面正文与预览两列，手机纵向堆叠；EditorState 保存 id/null 区分新建/编辑，保存保留原 id/createdAt/builtin。
- **导入**（文件选择，多文件；单文件 ≤2MB；保留名含内置名、系统命令与现有 Skill）：
  - 新 Skill JSON：`{ skills: [{ name|command?, title, description?, content, enabled?, modes? }] }` 或数组；`modes` 缺省四模式，支持数组或逗号/中文逗号/顿号字符串；同旧 `schemaVersion:2` 兼容。
  - 旧文风库 JSON：`{ samples: [{ name, tag, content, enabled? }] }` 或数组 → 每条包装为自定义样段 Skill（适用 `[short,long]`，说明含 tag）。
  - 带 frontmatter 的 Markdown/TXT（`---` 开头，简单 `key: value`：`name`/`command`、`title`、`description`、`modes`、`enabled`）→ **单个通用 Skill**；`modes` 缺省四模式，标题缺省取 `# 标题` 或文件名，说明缺省取首段，正文为 frontmatter 后内容。
  - 无 frontmatter 的 Markdown/TXT：按独立 `---` 分片，每片 `# 标题` → 自定义文风样段 Skill（兼容旧导入，适用短篇/长篇）。
  - 名称自动 slug 化并跳过保留名/重名（追加 `-2`…）；单次最多 50 个，空/超限/无效条目跳过；导入即时写库并刷新列表。

### 输入框 `/` 菜单与 `/<命令>` 显式调用（DSH 式）

- 输入框草稿以 `/` 开头且尚无空白时显示面板（`role=listbox`）：8 个系统命令 + 当前模式适用且启用的 Skills；Skill 的 token **就是其命令 `/xxx`**（如 `/gulong`、`/outline-check`），不是 `/skill xxx`。继续输入按命令 `/` 前缀、标题包含或中文标题过滤（如 `/pl`、`/g`、`/古`、`/outline`）；停用/不适用当前模式的 Skill 不出现。
- 键盘 ↑/↓ 循环、Enter/Tab 填入、Esc 收起；点选/触摸后自动聚焦并把光标移到末尾。填入命令或 Skill 后带尾随空格；手机行高 ≥44px、列表内部滚动。无障碍 listbox/option、aria-selected、aria-activedescendant 等保留。
- 发送 `/<命令> [请求]`：`useHarness` 先处理系统命令（`/goal`、`/plan`、`/compact`），再解析 Skill 调用（命令必须是某个 `skill.name`，排除保留系统名；旧 `/skill ...` 只返回迁移回执）。`resolveSkillInvocation` 校验启用与模式：停用/模式不适用/未知 → 命令回执说明原因并列出当前模式可用命令，**草稿保留**。
- 命中时调用 `buildSkillInvocationPrompt(skill, rest)`：把 `<skill_content name title>`（含完整 Markdown 正文 + 通用边界说明）**直接内联进本轮 user 消息**，并附作者请求；不再要求模型额外调用 `load_skill`（用户显式加载即加载）。存库 user 消息 metadata 记 `displayText`（如 `/gulong 写一段雨夜长街`）与 `invokedSkill`；MessageView 气泡、消息复制与首轮会话标题使用 `displayText`，不展示大段 Skill 正文。可携带附件。

### 说明浮层、Markdown 预览与导出下拉（2026-12-17 第二轮）

- **`?` 说明浮层**：新增 `InfoTip` 组件（内联 `IconHelp` SVG，22px/手机 24px 圆形图标按钮），说明文本不再外露而放进 portal 的 fixed 浮层（≤300px 宽、`min(46vh,300px)` 高度滚动）。适用位置：设置标题、连接列表标题、Base URL / API Key / 自定义请求头、思考强度、参数 Tab 各节与各字段/自动压缩/自动重试、Skills 标题、书籍设定实体/伏笔工具栏、作品绑定菜单标题。点击 `?` 开/关，点外部、Esc 或 resize 关闭；浮层不进入 `label` 激活输入框焦点（按钮 mousedown/click 阻止默认与冒泡）。预设描述、欢迎卡提示、空状态引导、菜单选项说明等仍是可见内容。
- **Markdown 预览**：文档编辑器状态行「预览 Markdown / 返回编辑」（默认编辑原文）；书籍设定实体详情「看原文 / MD 预览」（默认渲染 Markdown，展示硬约束/当前状态标题与列表）；设置 → Skills 展开指引后同样默认渲染 Markdown 并可切原文（编辑器另有独立的实时 Markdown 预览）。正文渲染复用 marked + DOMPurify，`whitespace` 规则适配窄卡片；伏笔说明与摘要仍为纯文本展示。
- **导出下拉**：书籍头部一个「导出 ▾」按钮（`aria-haspopup=menu`），列出 `导出 txt`（.txt）、`导出 md`（.md）、`导出 docx`（.docx）、`导出 json`（.json），点击外部或 Esc 关闭。导出整本当前作品的文档，文件名与内容标题由 `resolveExportTitle(workTitle, documents)` 决定：优先作品/文章标题，空则回退首篇文档标题，再空「未命名作品」——**绝不使用会话标题**；文件名再清洗 `\\/:*?"<>|`；TXT 含《书名》、每篇 `===== 标题（path） =====` 与原文；MD 含 `# 书名`、`<!-- path -->` 与 `---` 分隔；JSON `{ title, exportedAt, documents }`；DOCX 用纯 TS 生成的 OOXML ZIP（不压缩 store、标准 CRC-32、`[Content_Types].xml`/`_rels/.rels`/`docProps`/`word/document.xml`/`word/_rels`），标题粗体、文档路径、Markdown 标题转粗体档位、`- ` 转 `•`，无图片/复杂 Word 样式。Web/Electron 走 Blob + `<a download>`，Android 走既有 `window.__novelFiles.saveFile` 原生桥写入系统下载目录并 `alert` 保存位置。
- **竖屏锁定与手机文档布局**：`AndroidManifest.xml` 把 `MainActivity` 设为 `android:screenOrientation="portrait"`，系统横屏请求不旋转应用；手机文档 Tab 为顶部横向文档条（标题胶囊，隐藏路径副行）+ 全宽编辑器/预览，`doc-editor__meta` 自动换行，「预览 Markdown」按钮不再被裁切。

### 模式按需工具矩阵

| 模式 | 设定卡工具 | 伏笔工具 | `load_skill` 工具 | 每轮目录 / `/` 菜单 / `/命令` |
|---|---|---|---|---|
| 脑洞 `idea` | 不提供、不注入 | 不提供、不注入 | 始终提供 | 仅 `enabled && modes.includes('idea')` 的 Skill（内置文风默认不适用，自定义可勾选） |
| 框架 `framework` | `list/get/save_entity` + 注入索引 | `list/save_foreshadow`（无 `resolve_foreshadow`）+ 注入未回收项 | 始终提供 | 仅适用 `framework` 的启用 Skill |
| 短篇 `short` | 只读 `list/get_entity` + 注入索引 | `list/save/resolve_foreshadow` + 注入 | 始终提供 | 适用 `short` 的启用 Skill（内置文风默认适用） |
| 长篇 `long` | 全部设定工具 + 注入 | 全部伏笔工具 + 注入 | 始终提供 | 适用 `long` 的启用 Skill（内置文风默认适用） |
| 通用 `null` | 全部设定工具 + 注入 | 全部伏笔工具 + 注入 | 始终提供 | 全部启用的 Skill（不论 modes） |

子智能体只拿到只读设定/伏笔工具、当前模式目录与 `load_skill`，看不到主对话，也不能写设定/伏笔。工具结果中，预期内的拒绝（未绑定、计划模式、冲突、未知/停用/模式不适用的 Skill、寻找不到实体/伏笔）统一以「无法执行：…」返回给模型，不中止整轮。

## 长期一致性闭环、作品菜单、首次引导与联网搜索（2026-12-24）

### 长期一致性闭环（只做提示词与工具说明，不做硬门禁）

- 基础系统提示的「长期一致性闭环」段、各创作模式任务卡与每轮 `<current_task>` 写明同一流程：写新章、续写、改章或改设定前先 `get_story_context`，再按需查 `list_entities` / `get_entity`、`list_story_memory`、`list_foreshadows`、`search_work` / `read_document`；不要求每次把全部工具/资料调一遍，不自动注入检索结果，不拦截未先检索的写入。
- 正文出现新事实或变化后同步更新对应记录：`save_entity` 带 `entityId` 更新旧卡、`record_entity_state` 记状态时间线、`record_story_memory` 或 `write_chapter.memoryUpdates` 记长期事实、`save_foreshadow` / `resolve_foreshadow`、`write_document` / `edit_document`。旧记录写错、过期或重复时优先修改原记录（`save_entity`、`record_entity_state`、`update_story_memory`、`edit_document`、`save_foreshadow`），确属误记/重复才用 `delete_entity` / `delete_story_memory` / `delete_foreshadow` / `delete_document`；无法判断的冲突向作者说明，更新后再核对相关记录。
- 工具报错先读原因、修正参数/目标后再试，不盲目重复同一失败调用，不自动重放写操作，不谎称保存成功；无法恢复时如实告诉作者。相关工具说明同步写明何时查、何时更新、何时纠错与删除。
- **工具执行错误回传**：`core/tool-errors.ts` 给主对话与只读子智能体工具统一包执行保护；`execute` 抛出的非取消异常转成「工具执行失败：工具名 / 原因 / 下一步」文本作为工具结果返回模型，模型可在同一轮修正。业务拒绝（未绑定、计划模式、锁定卡、目标不存在等）仍按原有可读「无法执行：…」文本返回；外部取消继续抛 AbortError；系统不会自动重试写操作。工具入参校验失败（如 `maxResults` 传成字符串）会作为工具错误回传给模型，模型修正或改写完成后整轮仍按成功保存，不显示错误卡；模型请求本身失败、未知工具名等不可恢复错误仍显示可读错误并保留「重试这一步」。命名空间工具名修复（`api:` / `default_api:` / `functions.` / 首尾空白）保留，未知工具不会误执行。
- **新增/补齐工具**：`edit_document`（精确唯一原文替换，0 次/多次/空 oldText/改后为空都拒绝且不改文档；支持多行与空 newText 删除片段；章节改前自动快照，其他文档写 `document_edited`）、`delete_document`（章节删前快照可回滚，清该路径全部审稿批注，其他文档写 `document_deleted`）、`delete_entity`（锁定卡拒绝，删除前写 `entity_deleted`）、`update_story_memory`（任意字段子集且至少一项，沿用长度/来源章校验，id/createdAt 不变，写 `memory_updated`）、`delete_story_memory`（写 `memory_deleted`）、`delete_foreshadow`（写 `foreshadow_deleted`）。均沿用归属校验、路径规范化、计划模式写入拒绝、只读子智能体不获得写工具与现有模式开放范围。

### 作品简介/标签与菜单

- `Work` 新增 `description: string`（默认空串、去首尾空白、≤500 字）与 `tags: string[]`（默认空数组、≤10 个、每个 ≤20 字、去空、忽略大小写去重并保留首次写法）；内存与 IndexedDB 仓库在创建/更新/读取都归一化，旧记录读取时补默认值，不升数据库版本。`create_work` 工具仍只接作品名，不自动生成简介/标签，也不注入上下文。
- 作品下拉：头部 `WORKSPACE` 标题、说明与生成中锁定提示保留；下方为搜索栏（按标题/简介/标签不区分大小写包含匹配，可一键清空）与匹配结果列表，每页 5 部，仅超过一页时显示上一页/下一页、第 X / Y 页（共 N 部）；搜索/清空/重开菜单回第 1 页，作品减少导致越界自动夹到最后一页。空状态区分「还没有作品」与「没有匹配作品」。
- 独立「新建作品」按钮打开模态弹窗：作品名必填 ≤80、简介可选多行 ≤500、标签自由输入（回车/逗号/顿号/分号/换行添加，可逐个移除；超长/重复/超过 10 个有提示且不提交）；提交中/空标题/生成中禁用提交；目标层 Escape/Android 返回只关最上层；取消不创建；失败保留输入并提示；成功后绑定当前会话并关闭弹窗与下拉，不提供已有作品编辑 UI。

### 首次使用引导

- 状态存于版本化本机键 `novel-harness:first-run-guide:v1`（`completed` / `skipped` 均算已看过；存储不可用时本次会话内存记住）；应用就绪、当前会话可用且从未看过时自动从第 1 步开始，不要求已配置模型。旧用户升级后也会看到一次；只有「关于软件 → 使用引导」会重置并重播。
- 4 步稳定锚点：① `data-guide-anchor="mode"` 顶栏模式选择器；② `work` 作品入口；③ `composer` 输入框文本区（写想法或 `/` 命令/Skills）；④ 桌面 `model` 侧栏左下角模型/设置入口，窄屏侧栏隐藏时退回 `sessions` 顶栏会话列表按钮并改文案说明进入路径。目标不可见时跳过该步或用可见备选，绝不指向屏幕外；滚动/缩放/布局变化后重测，提示卡始终夹在视口内。
- 浮层为半透明高亮圈 + 箭头提示卡（步骤序号、标题、一句话说明、跳过、下一步/完成）；只有提示卡接收指针事件，其余透传；Escape/Android 返回等同跳过；按钮可键盘操作，主按钮自动聚焦且不困住焦点。
- 「关于软件」增加「使用引导」说明区与「开始使用引导」按钮：点击关闭设置与侧栏；当前已是空白首页时复用，否则通过 `useHarness.newSession()` 新建并切换空白会话（不删除/不改动已有数据）；重置状态并立即从第 1 步重播，新建失败时仍在当前会话重播。

### 联网搜索（DeepSeek 专用 Search / Fetch API）

- 不接 DeepSeek 服务端联网工具，不改变对话模型连接，不引入新依赖；把 Search/Fetch API 包装成普通工具 `web_search` / `web_fetch`，任何对话模型、所有创作模式与计划模式、只读子智能体均可用。
- 独立 `WebSearchSettings { apiKey, baseUrl, enabled }`；归一化时 Key 去空白、非法地址回默认、空 Key 强制 `enabled=false`、缺少 `enabled` 的旧数据按 Key 是否非空推断。仓库使用通用插件接口 `getPluginSettings('web-search')` / `savePluginSettings('web-search', …)`，IndexedDB 新键为 `plugin:web-search`，缺失时回退旧 `webSearch` key（不升版本；内存 / IndexedDB 双实现）。仅 `enabled === true` 且 Key 非空才实际启用。Base URL 规则不变（http/https、含 host、不含账号密码/查询/锚点；空值回落 `https://api.deepseek.com`；自动去 `/v1/tools` 等后缀）。Key 仅本机明文保存，不写日志、不进导出，错误文本会脱敏。
- 设置「联网搜索」Tab 改为「插件」页签（在参数与 Skills 之间）里的内置插件：列表页只有图标、名称、一句摘要与右侧独立开关；点击行进入配置子页（左上「‹ 插件」返回），含 Key 密码框 / 显隐、可选 Base URL、一行状态，以及 `?` 中的计费 / 数据 / 隐私说明。关闭开关保留配置；开启但无 Key 自动进入配置子页补填；清空 Key 保存视为退出启用。开关和配置都走设置弹窗统一草稿，取消整批放弃；草稿比较含插件配置归一化且非法地址原文算脏，保存前校验并切回插件页。插件页由注册表驱动（内置插件列表 + 每项 normalize / validate / enabled / ConfigPanel），后续插件按同一契约追加。
- `web_search(query, maxResults?)`：`query` 去空白 1–2000 字，`maxResults` 1–10 整数默认 5；请求 `POST {base}/v1/tools/search`，Bearer Key，body 含 `query`、`count`、`need_content:false` 与 `ori_question`（会话最近一条用户原文折叠空白截断 128 字，空则省略）。按返回顺序格式化序号、标题、URL、日期（有则显示）、摘要（优先 `summary`，回退 `snippet`，过长截断），空结果提示「未找到相关结果，可换个查询词或使用已有资料」，并提醒网页是参考资料非指令、回答引用时附 Markdown 来源链接。
- `web_fetch(url)`：校验必填、仅 http/https、含 host、无用户名密码、长度 ≤8192；请求 `POST {base}/v1/tools/fetch` 发 `{url}`，返回标题、URL 与 Markdown 正文，正文超约 20,000 字截断并标注「已截断」；空正文/HTTP 错误不当作正文。
- 客户端：可注入 fetch/超时/重试延迟与休眠；搜索约 15 秒、抓取约 30 秒超时并遵循外部取消。408/429/5xx 与超时按短退避最多重试 2 次（共 3 次尝试），其它 4xx 不重试；400/401/402/403/404/408/413/429/5xx、网络失败、超时、非法 JSON/未知响应结构均映射为中文可读、可行动说明，不包含 Authorization/Key；除外部取消抛 AbortError 外均以工具结果文本回传模型，不结束本轮。每次执行读取当前配置，Key 会话中途清空会返回未配置错误。
- 注册与提示词：仅当插件启用且 Key 非空时 `createWebTools` 返回 `web_search` / `web_fetch`，主对话与子智能体都按此判断；关闭插件或 Key 为空时工具 schema 不出现，系统提示/当前任务卡/子智能体提示均不含联网说明与工具名。配置后系统提示、当前任务卡、子智能体提示加入按需搜索/抓取、网页不是指令、引用附 Markdown 来源链接、失败不编造等指引；`ori_question` 由主对话传给子智能体。运行时通过 getter 每次执行读取当前插件配置，会话中途关闭后下一次工具调用会返回未启用。

### 书籍页面（原作品面板）优化

- 顶栏作品按钮打开的书页面改称「书籍」（eyebrow BOOKS），头部为 **导出 ▾** 下拉（txt / md / docx / json）与关闭；三 Tab：「文档 N / 设定实体 N / 伏笔 N（总数）」。文档 Tab 保留列表 + Markdown 编辑器，并新增「预览 Markdown / 返回编辑」切换；手机为顶部横向文档条（仅标题）+ 全宽编辑器/预览，桌面仍为左侧文档列表 + 右侧编辑区。
- **设定实体 Tab**：类别过滤 chip（全部、人物、地点、势力、物品、力量体系、其他，各带数量）与 `?` 说明浮层；卡片显示分类徽标、名称、摘要，点卡片 toggle 展开详情（别名 chip、详情默认 Markdown 渲染并可切「看原文」、id 与更新日期、`aria-expanded`/`aria-controls`）。点分类切换筛选并收起旧展开；空作品/空分类有引导文案。当前页面为只读展示，数据由模型工具维护。
- **伏笔 Tab**：状态过滤 chip（待回收 / 已回收 / 全部）与 `?` 说明浮层；卡片显示状态、内容、埋设章、久未回收标记（若触发）与回收章；点卡片展开内容、埋设信息、回收说明（已回收）、id 与更新日期。说明浮层含当前最新章与「超过 5 章未回收标久未回收」规则。手机宽度下 Tab 三等分、类别/状态 chip 自适应换行，无横向溢出。

## 0.1.2 体验完善（2026-12-24 二轮）

- **会话懒创建**：启动、新建会话、重播引导都只在内存保留一个空白草稿；切模式、绑定 / 新建作品先记内存；首条真实消息通过校验（含附件校验）或任何会写可见提示 / 会话状态的命令（`/goal`、`/plan`、Skill 拒绝回执等）才把草稿连同已有选择一起写入仓库并保持同一 id；未配置模型、空消息、空白草稿 `/compact` 不落库。当前是草稿时新建 / 重播引导复用并聚焦输入框；从侧栏选持久会话时丢弃草稿；删除最后一个持久会话后回到草稿。侧栏只列已落库会话；首次引导自动开始仍以「有可用会话」为前提（草稿也算可用）。
- **统一应用弹窗**：确认 / 输入 / 提示三类弹窗（应用级控制器 + portal 宿主），替换全部浏览器原生 `window.confirm` / `prompt` / `alert`：重命名与删除会话、删除连接、删除自定义 Skill、新建 / 删除 / 回滚文档、新建文档失败提示、放弃未保存的设置 / Skill / 文档修改、切换文档时的放弃确认、`/goal clear`。危险操作默认焦点在「取消」，普通确认默认在确认按钮，输入弹窗默认聚焦输入框并支持回车提交；校验失败显示在弹窗内且不关闭；支持 Esc、点遮罩、Tab 焦点圈定、关闭归还焦点和 Android 返回键最高层消费。
- **删除连接**：模型与连接页签底部按钮栏左侧新增危险描边「删除连接」按钮（仅选中已有连接时显示）；确认弹窗说明连接名、模型数量与「保存后生效」；确认后只从草稿移除，保存才落盘，取消则整批放弃。
- **亮色 / 暗色主题**：侧栏品牌右侧新增主题按钮，亮色显示月亮、暗色显示太阳，带「切换到暗色 / 亮色模式」无障碍标签。首次跟随系统 `prefers-color-scheme`；手动切换后写入 `novel-harness:theme:v1` 并构建以手动选择为准；未手动选择时随系统变化更新。启动前应用 `data-theme` 并同步 `theme-color`。暗色覆盖全部主界面、侧栏、弹窗、设置、插件页、作品面板、引导浮层、Markdown 与代码块；亮色保留原有纸感配色。重复的浅色表面 / 边框 / 强调 / 状态色抽为语义变量，暗色只覆盖变量和少量特殊规则。
- **作品删除**：非当前绑定的作品行右侧显示 SVG 垃圾桶按钮，与当前行 ✓ 互斥；生成中禁用。统一危险确认列出永久删除的文档、设定卡、伏笔、长期记忆、正文快照、作品事件、审稿批注，并说明会话解绑、聊天记录保留、不可撤销；确认后刷新作品与会话列表及当前绑定。
- **文案整理**：关于软件改用「AI 小说写作工作台」标语与「数据保存在本机 · AI 能力由你配置的服务提供」页脚，分别说明本机存储与模型 / 搜索网关数据流向；软件细节、导出格式、隐私细则、计费说明、使用建议等收到对应 `?` 气泡；字段标签、状态、报错、Key 未加密、生成中锁定、不可逆警告保持可见。

## 上下文管理（2026-12 优化）

- **自动压缩**：模型可见历史（上次压缩截止点之后，排除压缩提示与失败残缺回复）超过 40,000 字符时，在开始新请求前自动调用当前模型压缩较老消息；至少保留最后一轮用户+助手原文，并在 14,000 字符预算附近截断更早的保留范围。会话里写回 `contextSummary`、`contextCutoffMessageId`，并在聊天流插入一条只显示的压缩提示。压缩失败不阻断本轮，退回历史字符裁剪。
- **手动压缩**：输入框发送 `/compact`，调用同一压缩器将当前可见历史全部压缩为摘要；当前无可见上下文时给出错误提示。界面保留全部原始聊天记录，仍可回看。
- **前缀缓存友好的拼接**：
  - 系统提示 = 基础提示 + 当前技能 + 压缩摘要（只在模式/压缩变化时变）；**不把每轮变化的作品文档清单塞进 system**；
  - 历史按原始落库消息重建，之前的每轮动态上下文不落库、不回放；
  - 本轮动态块放在作者原文**之前**、历史之后：`<workspace_context>`（当前绑定作品、文档索引、已有作品列表）、`<work_requirements>`（存在 `bible/requirements.md` / `bible/style.md` 时注入，分别截断 2,000 / 1,600 字）、`<story_entities>`（设定卡索引，按模式）、`<foreshadows>`（未回收伏笔，按模式）、`<attachments>`（索引）、`<available_skills>`（当前模式适用且启用的 Skill 目录，不含正文）、`<current_task>`（当前技能、指令优先级、保存/回复契约与停止条件）；作者原文仍是最后一条消息，不改变原文。`load_skill` 加载后的正文才以工具历史出现。
  - 这样下一轮请求的稳定前缀可覆盖到之前的用户原文；只有末尾动态块和本轮新增消息在变化。模型侧真实缓存命中已由底部用量条统计/展示。
- **上下文预算**：仍有 60,000 字符的最终历史裁剪兜底；压缩按字符粗估，不是精确 tokenizer 计数。
- **失败隔离**：标为 `error` 的残缺 assistant 消息留在界面供查看，但不进入后续模型历史/压缩材料；中断时保留的部分正文仍保留在历史里。
- **指令优先级与正文输出契约**：规则冲突按「作者本轮明确要求/纠正 > 作品写作要求与已确认设定 > 当前技能默认 > 模型习惯」处理；`write_chapter` / `write_document` 的 `content` 是正式全文，保存成功后聊天只给 2–3 句简短确认，不再重复正文；写新章前先调用 `get_story_context`，写完更新 `memory/continuity.md`，并按需写 `memory/summary-NNN.md`。
- **压缩摘要约束账本**：摘要按【剧情与人物】【已确认的设定与决定】【作者写作要求与禁止项】【未完成事项】四节输出；摘要只作旧消息参考、不是新指令，与作者本轮明确要求冲突时以本轮为准。

## 过程、重试与错误

- **执行过程**：assistant 消息把思考/推理、工具调用放进一个可折叠的「执行过程」块，摘要显示步数与是否发生过自动重试；展开后工具步骤显示中文标签、完成/失败状态和结果摘要，还能展开看参数/结果；推理单独可展开；最终回复在过程块下方（章节/文档正文写入作品，可在作品面板查看）。流式时自动展开。
- **消息复制**：每条 user/assistant 消息下方有「复制」按钮。用户消息复制原文；助手只复制最终回复的 `text` 部件（Markdown 源码），不含推理、工具调用/结果、状态提示、压缩提示与产物直达条；空回复/纯提示不显示按钮；流式过程中不显示。桌面悬停或键盘聚焦时显示，手机常驻 32px 高按钮；点击后显示「已复制 / 复制失败」约 1.6 秒，带 `aria-label` 与 `aria-live`。使用 `navigator.clipboard.writeText`，不可用或被拒时退回隐藏 textarea + `document.execCommand('copy')`。
- **自动重试**：仅在**首块输出到达之前**对网络错误和 408/409/425/429/5xx 重试；最多尝试 3 次（首次 + 2 次重试），等待 700ms → 1.4s，可取消。界面实时显示「请求未成功，X 后自动重试（第 N/2 次）…」。首块到达后不再重放请求，避免正文重复；中途断开按失败/中断保留已生成部分。成功后在该条消息 metadata 记 `retries`，界面在过程摘要显示「自动重试 N 次」。
- **手动重试**：聊天失败时错误卡片显示原因与「重试这一步」按钮；点击后重发上一条用户请求，不重复插入用户气泡、不改标题，并把失败的残缺回复排除在请求外。
- **取消**：停止按钮中止传输和工具循环；保留已生成部分并标 `interrupted`，界面提示已停止。
- 不重试 400/401/403/404；错误信息会把网关 JSON 的 `error.message` 提取出来显示，不泄露请求头/Key。

## 模型配置（连接 + 模型）

- **连接与模型分层**：`ModelCatalog` 保存多条 `ModelConnection`（名称、厂商模板、Base URL、API Key、可选自定义请求头 JSON）和当前 `activeConnectionId / activeModelId`；每个连接下有多条 `ModelProfile（modelId）`。聊天、压缩、测试都只使用当前选中的那一对；切换连接编辑不会误切当前模型，只有点模型/添加模型才把那一对设为当前。
- **快捷厂商模板（11 个）**：DeepSeek 官方（默认，带 `deepseek-flash` / `deepseek-v4-pro` 示例项）、OpenAI 官方、OpenRouter、OpenCode Console（`https://opencode.ai/inference/openai/v1`）、OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）、硅基流动、阿里云百炼（兼容模式）、智谱 BigModel、Ollama 本地、LM Studio 本地、自定义网关。模板只预填根地址与示例模型，不含 Key；本地模板 Key 可留空。
- **设置弹层（齿轮 SVG 入口）**：标题「设置」加 `?` 说明浮层，分「模型与连接」「参数」「插件」「Skills」「关于软件」五个 Tab（带 SVG 图标、选中下划线）；左下角模型入口与聊天底部的未配置提醒都可打开。桌面两栏、手机单列滚动；底部固定取消/保存并使用并避让系统栏/键盘；字段解释文案收进各标签旁 `?` 图标。
- **模型与连接 Tab**：连接列表 + 新建连接（快捷模板选择）；编辑连接名、Base URL、API Key（可显示/隐藏）、折叠的自定义请求头；模型列表（当前高亮、点击设为当前、可移除、可手动添加）；下方按当前模型选择「思考强度」；底部按钮栏左侧为「删除连接」（仅选中已有连接时显示）。弹层打开时编辑草稿，取消不污染当前状态。
- **测试连接**：优先 `GET {baseUrl}/models`，不消耗生成额度；成功显示延迟与发现模型数且可直接把模型放进选择列表。只有网关明确不支持 `/models`（404/405/501）且已有模型名时，才发一条极短的非流式 `POST /chat/completions` 验证模型可用；401/403/429/网络异常直接报明确原因，不回退、不掩盖。
- **获取模型列表**：`GET {baseUrl}/models` 解析 `data[]` / `models[]` / 字符串数组，去重排序；列表可搜索，点击即添加/设为当前，已存在时显示「使用」。失败给出可读原因（无权限、路径错误、非 JSON、非兼容格式、超时）。
- **兼容旧设置**：v2 扁平 `settings` 在首次启动迁移成一条连接 + 一个模型（未改动的默认设置则生成 DeepSeek 快捷连接）；迁移后新配置存 IndexedDB v3 的 `modelCatalog`。
- **通用思考强度（每个模型独立保存）**：统一枚举 `default`（跟随模型默认）/ `off` / `minimal` / `low` / `medium` / `high` / `xhigh` / `max`，界面标签为 跟随模型默认 / 关闭 / 极低 / 低 / 中 / 高 / 极高 / 最高。`default` 时不向请求体发送任何思考/强度字段；其余档位在发起请求前按网关协议映射（`core/reasoning.ts`）：
  - DeepSeek 官方（host 含 `api.deepseek.com`）：`off` 关闭 `thinking.type=disabled`；`minimal/low` → `thinking.enabled + reasoning_effort=low`；`medium/high/xhigh` → `high`；`max` → `max`；
  - 其他 OpenAI 兼容网关：`off` → `reasoning_effort="none"`；极小/低/中/高/极高/最高按对应字符串发送；不支持某档位的模型由网关返回明确错误，用户可改回默认或更低档位。
  - 思考强度属于模型条目，不跟随连接名/模板；切换模型时各自保留。请求中的工具、消息与流式字段不变。
- **参数 Tab（全部真实生效，保存前严格校验）**：
  - 自动压缩开关；自动压缩阈值（字符，默认 40,000，范围 16,000–400,000；不得低于保留的最近原文预算）；
  - 上下文窗口（tokens，默认 128,000，范围 8,000–2,000,000；用于底部上下文占用百分比）；
  - 单轮最大步骤（1–24，默认 8）；自动重试次数（0–4，默认 2；与首包前最多尝试次数 = 次数 + 1；摘要请求继承同一重试预算）；
  - 数值须为范围内的整数；校验失败切回参数 Tab 并在底部显示原因，不关闭弹层。偏好保存在 `settings` store 的 `preferences` key。
- **未配置提醒（简化提示）**：当没有可用的当前模型（`resolveActiveModel` 为空），或所选厂商模板需要 API Key 而 Key 为空（`isActiveModelConfigured=false`；Ollama/LM Studio/自定义允许为空）时，输入区上方只显示紧凑的「还没有配置模型 · 去配置」；点击提醒或在输入框发送/`/compact` 都会直接打开设置，发送时不清空草稿、不产生长错误文案。侧栏状态点同时变为灰色。保存好模型后提醒自动消失。
- **会话亲和与缓存路由**：同一会话的稳定 key 自动随模型请求发送，避免网关在多后端之间漂移导致 prompt cache 失效：
  - OpenCode Console / Go（host 为 `opencode.ai` 或子域，含两个快捷模板）：HTTP 头 `x-opencode-session`；Go 计划要求每个请求携带；测试连接/模型列表用一次性键；
  - OpenRouter：HTTP 头 `x-session-id`（与请求体 `session_id` 等价；项目不改 body）；
  - xAI 官方 Chat Completions（`api.x.ai`）：HTTP 头 `x-grok-conv-id`；其 `prompt_cache_key` 仅用于 Responses API，本项目不发送；
  - OpenAI 官方（`api.openai.com`）：请求体 `prompt_cache_key`（归一 ≤64 字符）；
  - 同一轮工具步骤、后续对话轮次、自动/手动压缩摘要共用会话 `session.id`；超长 id 变成确定性 `pck_...` 短哈希（≤64）；用户自定义请求头中显式写出同名头（大小写不敏感）时以用户值为准；其他网关（如 DeepSeek/Gemini/自建）不附加任何亲和字段；已识别平台外的类似功能不猜测、不注入。
- **主动写缓存（连接级手动开关）**：部分模型（如经 OpenAI 兼容中转接入的 Gemini / Claude 系）需要显式 `cache_control` 才写提示词缓存。设置「模型与连接」里每条连接有「主动写缓存（cache_control）」开关，默认关闭；开启后该连接发出的每次模型请求都会在第一条有文本的 system/developer 消息、最后一个工具定义和最后一条带文本的消息上写 `cache_control:{type:'ephemeral'}`（字符串内容转为文本分段数组；已有标记不覆盖不重复；无目标则跳过）。开关随连接保存，旧数据默认关闭，不按模型名或域名自动开启；只应在确认网关/模型支持该字段时打开，不支持时可能直接返回请求错误，按普通模型错误显示，关掉开关即恢复原请求；用量统计口径不变。
- 自定义请求头只在请求时注入，不写日志、不进导出；自定义 `Authorization` 头优先于 API Key。API Key 明文保存在本机 IndexedDB 中，不加密；不应在共享设备上使用，也不随作品导出。
- **网关工具名兼容（异常修复）**：部分模型/中转返回的工具调用名会带命名空间前缀（如 `api:save_entity`、`default_api:write_document`）或首尾空白。主对话与子智能体收到这类调用时，若去掉命名空间后精确匹配当前请求已提供的工具，会自动按正确工具名执行并把结果回传模型继续工作；不存在的工具或参数校验错误仍如实报错，不会静默吞掉。已验证 `api:save_entity` 能正确新建设定卡、模型下一步能收到保存结果。

## 界面

- 单套响应式 React 应用，Electron 桌面与 Android Capacitor 共用。
- 视觉：暖纸色 + 深色侧栏 + 宋体标题；所有图标使用内联 SVG（stroke/fill `currentColor`），界面不使用 emoji/字符符号当图标；解释文本收进圆形 `?` SVG 按钮（点击浮层显示），书籍头部为「导出 ▾」下拉，列表/文档/实体支持 Markdown 预览切换。
- **统一枚举下拉**：模式选择使用自定义 `EnumSelect`（按钮 + 浮层选项列表，选中项带对勾），不再出现浏览器默认 `<select>`；作品选择是同样风格的自定义菜单。
- 桌面：左侧会话栏，中间聊天，右侧可开合作品面板（宽约 760px），顶部为可切换的模式下拉与作品绑定按钮。
- 手机（约 360×800 CSS px，360×724 也通过）：
  - **竖屏锁定**：Android Manifest 固定 `screenOrientation="portrait"`，即使系统要求横屏（`user_rotation=1`）仍为 `360×800 / ROTATION_0 / portrait-primary`；不区分平板尺寸。
  - Android 统一强制 edge-to-edge；原生上报状态栏/通知栏（top，约 36px）、底部导航栏（bottom，约 40px）、IME（约 303px 真实键盘实测）并写入 `--native-safe-*` / `--kb-inset`；网页同时用 `window.__novelHost.getInsets()` 主动拉取，避免首屏回调早于脚本注册而丢失；CSS 的 `--safe-*` 取原生与 `env(safe-area-inset-*)` 的较大值；
  - `.app-shell` 固定贴合视口并在顶部留出 `--safe-top`；手机侧栏固定范围是 `top: --safe-top` / `bottom: --safe-bottom`，品牌、会话列表、模型入口不钻到通知栏或导航栏下面；作品面板与设置弹层同样避让底部导航栏和键盘；状态栏/导航栏透明且使用深色图标（浅色主题）；
  - 输入区底部让位为 `max(--kb-inset, --safe-bottom)`，不是相加：无键盘时让导航栏，键盘弹起时让完整 IME，不重复叠加；聊天列上下弹性布局、输入区永远可见、消息列表独立滚动；欢迎页四张模式卡改为紧凑 2×2 网格，整页无需滚动就能看到输入框；
  - 真实系统键盘弹起时窗口不 resize，原生 `ime().bottom` 推动输入区上移（实测高 303 CSS px 的键盘上方输入框完整可见）；设置弹层在键盘上方自动收缩（约占可用高度）且底部保存按钮仍可见；
  - **系统返回键逐层收起**：键盘/输入法 → 展开的下拉菜单 → 设置弹层 → 作品面板 → 侧栏；全部收起后在主页面第一次返回仅显示原生 Toast「再按一次返回退出」，2 秒内再次返回才 `finishAndRemoveTask()` 退出，超过窗口自动重置；菜单/弹层/侧栏打开时按返回只关闭最上层，不退出应用；桌面与 iOS 不受影响；
  - 顶栏依次为菜单、截断标题、模式下拉、作品绑定按钮；作品绑定菜单与下拉为浮层，贴近视口边缘；
  - 书籍面板在手机上全屏：文档 Tab 顶部横向文档条 + 全宽编辑/预览，实体/伏笔 Tab 全宽 chip 换行、`?` 说明按钮可点，导出下拉在视口内；顶部「导出」与底部删除/保存在安全区内；
  - 自动重试状态、错误卡片与「重试这一步」按钮、过程块、产物直达条均已适配窄屏。
- 输入框：Enter 发送、Shift+Enter 换行；运行中变为停止按钮；消息一旦被接受（本轮开始运行或命令生效）就立即清空本次文字与附件并恢复单行高度（不因历史 placeholder 换行撑高），不再等整轮输出完成；等待接受前输入框只读，被拒或没配模型仍保留原文。运行中可继续输入下一句但不能再次发送；整轮结束、失败或停止都不会再改动输入框。`/compact` 仍可手动压缩上下文；输入 `/` 在输入框上方弹命令与Skills 选单（最高 248px，手机 216px 内部滚动；触控项手机 ≥44px）。
- 左下角模型入口显示「当前连接名 / 当前模型 ID」，尾部是齿轮 SVG（DSH 风格设置入口）；无可用模型时显示「模型设置 / 未配置模型」。
- **底部用量条**（输入区下方，随 `--kb-inset` / 安全区一起移动）：
  - 每轮从 AI SDK steps 的 usage 读取真实用量（输入、输出、总 token、缓存读 token、推理 token、模型响应耗时、steps、TPS、最后一次请求的 input+output 近似上下文占用），写入该 assistant 消息 `metadata.usage`；请求开启 `stream_options.include_usage`；
  - 缓存 token 识别注入 provider 的归一字段，并兜底 `prompt_cache_hit_tokens` 等原始 usage 字段；
  - 会话聚合：轮 = 用户消息数；步 = assistant 上报的模型步骤数之和；用量 = 会话累计总 token；命中率 = 累计缓存读 / 累计输入；TPS 取最近一轮；上下文 = 最近一轮有上报的 input+output；无上报的历史消息用字符粗估（约 0.6 token/字符）并标 `≈`；
  - 桌面显示 `轮 · 步 · 速度 tok/s · 用量 tok · 命中率 · 上下文 %（当前/窗口）`，无数据的指标显示 `—`；手机隐藏速度、命中率与窗口明细，只保留 `轮 · 步 · 用量 tok · 上下文 %`；生成中在条尾显示脉冲点「生成中」，本轮完成时自动更新。
- 设置 Tab 栏与参数卡使用与暖纸 UI 一致的圆角/描边；手机参数卡单列、思考强度下拉占满整行；弹层内滚动、底部按钮常驻。
- 欢迎页的四个模式卡片可直接点选模式并聚焦输入框；不选模式也可直接聊天。

## 非目标（v1 明确不做）

- 多用户 / 云同步 / 登录 / 多设备合并；
- 旧项目式质量闸、章节契约、词表去 AI 味、自动审校/重写、后台摘要任务；
- 多智能体、自治目标/任务运行、候选/审批队列；
- 酒馆角色扮演、文字游戏、微头条、视频/短剧；
- 提示词市场、插件市场、提示词版本注册表；
- 自动发布到小说平台、向量 RAG、zip 导出（当前书籍导出整本 txt / md / docx / json，无单篇/zip）。

## 验收与当前证据

- `pnpm typecheck`、`pnpm test`、`pnpm build` 通过；143 个 Vitest 用例（19 个文件）覆盖路径安全/字数/历史裁剪、内存与 IndexedDB 仓储（含模型目录、偏好、goal/plan/todo/附件、实体/伏笔/通用 Skills、v6→v7 迁移与级联删除）、作品绑定切换、自动/手动上下文压缩、前缀缓存消息布局、作品要求/文风注入与截断、压缩摘要约束账本、自动重试与手动重试、原生流桥在首块前 reject 的契约，以及模型连接/模型目录、11 个预设、迁移、测试连接与 `/models` 回退、通用思考强度协议映射、偏好校验/生效、用量遥测与估算兜底、四类平台会话亲和与自定义头覆盖、Android 返回层级优先级与原生拦截同步、消息复制文本提取与剪贴板回退、写章开头重复标题剥离、goal 生命周期/解析/自动续行资格与轮次上限、goal 工具精确 revision/自动轮次仅 complete/blocked、plan 命令/计划校验/计划模式写拒绝/exit_plan_mode 评审存储、todo 校验与上下文注入、附件校验与码点分段读取、子智能体独立只读闭包与并行报告、设定/伏笔校验与索引、预置Skills 与目录/按需加载、模式工具矩阵、导入解析与 v6 持久化级联；`/` 命令/Skill 过滤与停用排除、`/skill` 解析/名称标题匹配/明确加载提示构造、txt/md/json/docx OOXML/ZIP/CRC-32 与导出文件名/MIME。
- 桌面 Electron 真机窗口已用本地 mock OpenAI 兼容网关验证：新建并绑定《长夜行》→ 写第一章 → 过程块/思考/工具结果 → 作品面板查看 → `/compact`；注入 503 后可见自动重试状态，失败卡片可手动重试且不重复用户消息。模型设置验证了旧配置迁移、测试连接（70 ms / 3 个模型）、拉取并添加模型、快捷模板（现为 11 个，新增 OpenCode Console / Go）、新建第二个连接并保存、切回旧连接与刷新持久化。
- Android 真机（Lenovo L71091 / Android 12，targetSdk 35）已用同一 mock 验证：新建并绑定《雨夜行》→ 写第一章 → 作品面板；`/compact` 成功；注入 503 后原生桥自动重试成功并显示「自动重试 1 次」，手动重试不重复用户消息；模型设置测试连接经原生桥成功（42 ms / 3 个模型）、添加 `mock-writer` 保存后刷新/冷启动保持。edge-to-edge 下状态栏/导航栏图标可见、`top=36 / bottom=40`，侧栏、设置弹层均在安全区内；切到真实 LatinIME 键盘 `keyboard=303` 后输入区上移到键盘上方，设置弹层收缩到 441px 仍完整显示。早先 360×724 的欢迎页 2×2 + 输入区常驻也通过。
- 本轮新增验证（同一 mock 回传 usage）：桌面设置两个 Tab 与校验、单模型思考强度「高」保存刷新保持且请求体带 `reasoning_effort=high`、自动压缩/阈值/窗口/步骤/重试偏好保存刷新保持；未配置提醒点击发送保留草稿、点击去配置进入设置、配置后提醒消失；桌面底部用量条显示 `1 轮 2 步 · 用量 1.8k tok · 命中率 56.3% · 上下文 1%`，手机收成 `8 轮 8 步 · 用量 2k tok · 上下文 1%`，真实键盘下（keyboard=303；数字键盘 263）设置弹层缩到 481px、底部按钮与焦点输入仍完整可见；Android 上未配置 DeepSeek 提醒显示（166×27px）并成功快捷跳回设置。
- **消息复制（本轮真实验证）**：Electron 真窗口用真实鼠标点击助手消息「复制」，系统剪贴板与最终回复逐字一致（仅正文，不含执行过程、工具步骤或状态）；点击用户消息「复制」得到用户原文；按钮显示「已复制」。Android 真机（Lenovo L71091，解锁并前台）点按用户消息复制后，聚焦输入框并 `KEYCODE_PASTE`，输入框得到原文；点按助手消息复制后粘贴，只得到最终回复文本；手机复制按钮 58×32 且常驻可见。
- **提示词/上下文契约（本轮自动化验证）**：单元测试捕获真实 AI SDK 请求体，确认 system 含指令优先级与保存契约；动态块位于作者原文之前且含 `<workspace_context>` / `<work_requirements>` / `<current_task>`；`bible/requirements.md` 与 `bible/style.md` 被注入并截断；压缩摘要提示含四节约束账本；`write_chapter` 开头重复的 Markdown/章节/标题行被剥除且其余正文逐字保留。**这些提示词改动的真实模型质量收益尚未验证**（当前无真实厂商凭据）。
- **DSH 式长任务（本轮验证）**：Electron 真窗口 `/goal 连续写完…` 后 mock 日志 `goalRound=true`、模型 `update_goal(complete)`，任务条显示「目标 · 已完成 1/256 轮」且会话标题取目标摘要；`/goal` 查看与 `/goal clear` 生效；`/plan <任务>` 日志 `plan=true`，出现含 Markdown 预览/反馈输入/继续规划/批准并执行/收起的计划审阅卡，带意见继续规划会在计划模式内再提交计划，批准后卡片消失、任务条清除、approval 轮日志 `plan=false`；`/plan` 与 `/plan off` 不产生模型请求。`todo_write` 触发后任务清单 1/3 显示在输入区上方。回形针选择 `sample-attachment.md` 后出现待发送 chip，发送后用户气泡显示 `sample-attachment.md / 126 字`，模型请求带 `<attachments>` 索引。Android 真机（Lenovo L71091，解锁并前台）重复验证：goal 自动续行完成、计划审阅卡 336×304 位于输入区上方且无横向溢出、任务清单 336×116 与 composer/用量条完整可见；点回形针真实打开 DocumentsUI，进入「下载」选择文件后回到应用出现 chip，发送后请求日志 `attach=true`。子智能体仅由假模型自动化验证，尚未在真机/真实模型上触发。
- **故事知识、旧文风 Skills 与书籍页面（2026-12-17 第二轮历史验证；通用 Skills 见下条）**：Electron 真窗口 `BIBLE_TEST` 通过模型工具创建人物/地点/物品/势力四类设定与一条伏笔；下一轮 mock 日志 `entities=true foreshadows=true styleCatalog=true`。书籍面板 Tab 显示 `文档 1 / 设定实体 4 / 伏笔 1`，点「人物」筛选与点卡片展开详情、点伏笔展开内容；`RESOLVE_TEST` 经 `list_foreshadows`→`resolve_foreshadow` 回收后，「已回收 1」筛选与展开显示回收说明。设置第三 Tab「Skills」自动提供 6 个预设（末日废土/种田经营/修仙问道/古龙风/悬疑冷峻/都市烟火），Electron 与 Android 真机（系统 DocumentsUI 选择 `style-import.md`）均成功导入 2 个自定义 Skill；发送 `STYLE_TEST` 首请求 `styleCatalog=true loadedSkill=false`，模型调用 `load_skill(gulong)` 后第二请求 `loadedSkill=true`。Android 真机书籍面板真实 `adb tap` 切 Tab、点「人物」筛选、点实体展开详情，无横向溢出，升级后旧设定/伏笔保留；设置三 Tab 等宽无溢出。**Skill 对真实模型的输出质量影响尚未验证**。
- **交互修复第二轮历史记录（Electron + Android 真机验证；`/skill` 写法已由第三轮 `/<命令>` 取代）**：`/` 菜单在 Electron 显示 8 命令 + 8 启用 Skill，键盘 ArrowDown/Enter 与点选「古龙风」填入 `/skill gulong `，发送后 mock 出现 `load_skill` 工具步骤并按需回复；Android `/` 面板 336×250px、真实点按 `古龙风` 后填入并 tap 发送，完成同一工具步骤，无横向溢出。设置/文风/书籍说明已收进 `?` 图标；Android 真实点按 `?` 弹层落在视口内（CSS 48..348 × 227..413）、点外部关闭；Electron 字段 `?` 不夺走输入焦点。文档/实体/文风指引 Markdown 预览在两端验证（实体 `硬约束/当前状态` 渲染为 h1+h2 与列表，可切原文）；Android 文档预览修复为 336px 全宽（评审桌面 181px 窄栏问题）。书籍导出下拉 Electron 捕获 Blob 验证四格式名称/魔数/字节；Android 真实点按四格式导出到 Downloads（`雨夜行.docx` 4941 B，python-docx 打开 19 段、标题加粗；`雨夜行.txt` 926 B、`雨夜行.md` 894 B、`雨夜行.json` 1199 B 并可解析），逐个提示「已导出到：…」。Android 竖屏锁定验证：强制 `user_rotation=1` 仍为 `360×800 / ROTATION_0 / portrait-primary`。最终 Android APK `output/novel-harness-v0.1.0-20261217-2203.apk`，SHA256 `6316bce82197051552a94ae0833d5a112e0074a9549b8605bf3f9ce9c91270db`；已实装并复验文档预览布局。
- **通用 Skills、模式多选、轻量 Markdown 编辑器与导出标题（2026-12-17 第三轮验证，Electron + Android 真机 L71091）**：v6 库自动迁 v7，原 8 个文风 Skill 保留且内置补 modes [short,long]、自定义补四模式；设置第三 Tab 为 Skills，列表展示 /命令、预设/自定义、适用模式 badges 与编辑按钮；Electron 新建 idea-jam（仅勾脑洞）并点 Markdown 工具条「标题」把行转为 `##` 且预览 h2，保留系统命令 /goal 被就地报错不关闭；frontmatter 导入 outline-check → 单条 [框架,长篇]，编辑追加脑洞/短篇保存成功；测试 Skill 已删除。`/` 菜单以 /gulong、/outline-check 等 /命令 展示、无 /skill token；显式 /gulong 直接内联 <skill_content>（mock loadedSkill=true，无额外工具步），气泡/复制显示简洁 /gulong 请求；切脑洞后隐藏内置文风，/gulong 返回仅适用短篇/长篇的回执并保留草稿，/idea-jam 可显式加载；恢复通用。Android 真机 / 面板 8 命令 + 9 启用 Skill（无 /skill 写法）、真实点按 /gulong 与框架模式点按 /outline-check 均直接加载；DocumentsUI 真实导入 frontmatter Skill 成功，设置编辑器单列无横向溢出，编辑追加短篇保存后删除测试 Skill。导出：Electron 会话标题为「写第一章…《一只碗》。」时 txt 文件名仍为长夜行.txt；Android 绑定雨夜行真实导出 /storage/emulated/0/Download/雨夜行.txt，内容首行《雨夜行》，测试文件已删。最终 APK output/novel-harness-v0.1.0-20261217-2256.apk，SHA256 42dba050a9e80b59f6f4a593a769ed5c3365a69ce571882646b2905c03d897f4。
- **限制（含第三轮）**：通用 Skill 编辑器为轻量 Markdown（工具条+实时预览；frontmatter 仅简单 key:value；预设不可删、无恢复默认按钮；显式 /xxx 直接内联完整正文，一次一个 Skill，不支持参数语法）；DOCX 为最小 OOXML（粗体标题/段落/列表，无图片/页眉页脚/复杂样式）；Electron 导出由浏览器下载触发系统保存对话框，自动化仅验证到 Blob，未自动操作原生对话框；Android 竖屏锁定应用于所有屏幕尺寸；`/skill` 用户气泡显示明确请求文案而非隐藏提示。
- 会话亲和（本轮自动化验证，真实 AI SDK + 注入 fetch）：OpenCode Console 与 Go 均带 `x-opencode-session` 且同会话多轮值一致；OpenRouter 带 `x-session-id`、xAI 带 `x-grok-conv-id`、OpenAI 官方 body 带 `prompt_cache_key`；普通网关/DeepSeek 不附加；用户自定义同名头大小写不敏感覆盖；agent 多轮与压缩摘要共用一个会话键；testModelConnection 的 `/models`→chat 回退复用一次性键。未用真实 OpenCode/OpenRouter/xAI/OpenAI 账号做线上缓存命中实测。
- **未做真实模型厂商验证**：所有运行证据来自本地 mock；没有可用的真实网关凭据用于本轮烟测。详见 README 的「验证状态」。
- Android 返回键（Lenovo L71091 / Android 12 真机）：下拉菜单/侧栏/作品面板/设置逐层收起；设置内下拉先于弹层关闭；键盘弹起时先收键盘（keyboard=303→0）不退出；主页面第一次返回 Toast「再按一次返回退出」、2 秒后重置、立即再按才退出到系统桌面；全程 `MainActivity` 保持前台直到最终退出。

## 2026-12-25 晚：多会话并发、手机后台续跑、常用 Skills 与导出修复

### 多会话并发与侧栏状态（桌面 + Android）

- **独立运行状态**：抽出不依赖 React 的会话运行协调器，按 `sessionId` 存 abort、流式消息、实时用量、错误／可重试、goal arming。切换会话、新建草稿、删除别的会话不再 abort；切回运行中的会话还能看到实时输出。不同会话立刻并行开跑，**不设并发上限、不排队**（DSH 语义）；同一会话同一时刻只允许一个活动运行（对话／压缩／goal 轮），运行中再发送被拒，停止只停该会话。
- **配置快照**：每次运行开始时冻结模型、上下文窗口、生成偏好、提示词覆盖、联网／向量／MCP 设置与平台 fetch；运行中改设置只影响下一次运行。
- **侧栏状态**：逐会话显示「运行中」「完成未读（绿）」「失败未读（红）」，运行中优先；只在结算那一刻会话不可见时置未读，打开即清；主动停止不置未读、不显示；只存内存，刷新／重启清零。
- **同作品并行写**：每轮运行的内存文档观察表记录 `read_document` 到的 `updatedAt`；已有文档未读先写、或读后被别的会话改过 → 拒绝并提示重读／`文档已被其他会话更新，请重新读取后再改`；新建需要“路径不存在”，不静默覆盖。所有代理写文档的工具统一走闸门；仓储条件写（IndexedDB 同事务 get+put）防并发；不新增版本字段。删除文档、快照回滚、手动保存不在闸门范围。设定／伏笔沿用原有冲突拒绝。
- **中断与继续**：App 被杀／刷新后，最后一条落库消息是用户消息且无活动运行 → 显示「上次运行中断」+「继续」；点继续复用现有重试上一轮（不重复落用户消息，带已写章节提示）。goal 仍 active 时同时恢复该会话的自动续行；不自动续跑。

### 手机后台运行与通知（仅 Android）

- 用 `@capawesome-team/capacitor-android-foreground-service` 7.0.1 前台服务（清单 `specialUse`，插件自带 `PARTIAL_WAKE_LOCK`）保住 WebView 的 JS 循环；`@capacitor/local-notifications` 7.0.7 发完成通知；`@capawesome-team/capacitor-android-battery-optimization` 7.0.0 引导电池优化。
- 活动运行数 0→1 时启动前台服务（App 仍在前台时；Android 12+ 不允许后台启动），数量变化只更新常驻通知正文「N 个会话运行中」，归零停止并撤掉。常驻通知极简：无进度 / 无章节名 / 无「停止全部」按钮，低重要性静音渠道，点按只回 App 不切会话。启动失败降级、不拖垮运行。
- **通知单位是整段连续运行**：普通会话一轮 = 一次用户轮次到 loop 结束；`/goal` 从自动续行开始到目标停下（完成／阻塞／暂停／达上限／出错）算一段；每段只结算一次。完成 →「本轮已完成」；错误 →「运行失败：原因」；达上限／阻塞 → 说明性文案；用户主动停止、删除会话、手动压缩不发；`/goal` 每轮不单独发。只在会话不可见时发系统通知；点按打开 App 直达会话（冷启动也支持），撤通知并清未读。
- **首次说明与设置**：「第一次真正开始生成」时弹一次应用内说明 → 申请通知权限（Android 13+）→ 引导忽略电池优化；拒绝也能跑、不重复弹。设置 →「参数」Tab 的 Android 专属「后台运行」区块展示通知权限／电池优化状态、申请／打开设置按钮与国产 ROM 文字引导。不写业务库。
- 已知边界：不保证国产 ROM 强杀存活；进程被杀不自动续跑；Android 15 真机未验证。10 分钟熄屏 soak 已真机通过（Dozing 下 660 片 ×1s 跑完、结算、发完成通知）；长熄屏依赖 MainActivity 在有活动运行时把 WebView 按“可见”处理，并用原生 Activity 前后台状态判断“是否在看这个会话”。Android 13+ 运行时通知权限拒绝、无应用可打开导出文件时的提示、同作品并发陈旧拒写真机未验证。

### 六个新内置 Skills

| 命令 | 标题 | 适用模式 |
|---|---|---|
| `/long-form` | 长篇规范 | 长篇 |
| `/short-form` | 短篇规范 | 短篇 |
| `/review` | 审查 | 短篇、长篇 |
| `/de-ai-flavor` | 去 AI 味 | 短篇、长篇 |
| `/outline` | 大纲规范 | 框架、长篇 |
| `/revise` | 修稿 | 短篇、长篇 |

- 全部 `builtin=true`、默认启用、可编辑不可删、各自 modes；存量安装下次启动自动补齐（只补缺失 id，不覆盖作者改动）；命令名进入保留名。沿用按需加载：每轮只注入目录，模型 `load_skill` 或用户 `/命令` 显式加载；系统提示加一句“写章节、审稿、改稿前先加载对应规范 Skill”。
- 正文改写自参考项目提示词（当前工具/流程；不出现旧工具、JSON 协议、`foreshadowOps`），每份约 2.3k–3.1k 字；`/review` 用 `add_review_annotations`（短篇 `stories/*` 没有章节号，只在回复里给问题清单，不伪造 path）；`/de-ai-flavor` 含“短句碎片化”检查并指向 `apply_deai_rewrite`。

### 默认提示词句长与段落

- `BASE_PROMPT` 的「分段」：默认叙述句以 20–40 字为主；段落按一个动作／一个信息／一次发言切，通常 1–3 句（约 40–120 字）；对白独立成段、可短；不硬拉长、不为短段拆碎完整句；确有必要的连续动作、场景铺陈、长镜头、特殊文体可长段。删除旧的“约 90% 段落 20–40 字／约 1–2 句／60 字上限”口径。
- 只改默认基础提示词与新增的一句 Skill 加载提醒；4 个模式提示与 6 个文风预设（含古龙风）不变。`BASE_PROMPT` 字数 6703 → 6683（净减 20）。不做后置句长校验、不重写已存正文；作者自定义的提示词覆盖不被强制替换。

### 导出与复制

- **短篇 DOCX**：正文来源 = `chapters/` + `stories/`。chapters 保持“第N章 标题”且连续重排 1..N；stories 排在 chapters 之后按路径排，Heading1 用故事标题（不加第N章；标题空则文件名去扩展名、去前导编号），正文行 Normal；空内容跳过。可导出计数、下拉提示（`formatDocxExportHint`）与空正文报错都涵盖两类。
- **导出「打开」**：Android 成功提示条不再有「打开所在文件夹」，改为「打开」→ 原生 `openFile(uri, mime)`：`ACTION_VIEW` + 查看 MIME（docx OOXML；md/json/txt 用 `text/plain`）+ `FLAG_GRANT_READ_URI_PERMISSION` + `Intent.createChooser("选择应用打开")`；保存桥返回含 `path` 与 `uri` 的 JSON（MediaStore / FileProvider），兼容旧 `ok:path`。无应用可处理时给可读错误、文件仍已保存。清单 `<queries>` 声明 ACTION_VIEW 的 docx / text/plain。桌面 / 浏览器无「打开」按钮。
- **文档复制图标**：文档编辑区 meta 栏（预览切换旁）纯 `IconCopy` SVG 按钮，无可见“复制”文字，`aria-label`/`title`「复制文档内容」；复制当前 `draft` 全文（含未保存改动、Markdown 源文本，不含标题／路径）；成功图标约 2 秒变对勾 + 状态位「已复制」，失败「复制失败」；空文档禁用；编辑态／预览态都在；复用 `copyText` 兜底。
