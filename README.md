# Novel Harness

聊天优先、数据保存在本机的小说写作 harness。PC（Electron）与 Android 共用一套 React UI 和 TypeScript core；支持脑洞、框架、短篇、长篇四种创作技能，模型通过工具把设定、大纲和章节存进可随时查看、编辑的「作品」。

> 当前是 v0.1.2 可运行原型。**模型链路只用本地 mock OpenAI 兼容网关验证过，尚未用真实厂商模型/真实 Key 做 smoke**；详见下方「验证状态」。

## 界面

桌面会话：执行过程、产物直达条、最终回复都在消息流里；章节/文档正文写入作品，可在作品面板查看和编辑。底部实时显示当前会话的轮、步、速度、用量、缓存命中率与上下文占用。

![桌面会话与用量条](docs/screenshots/desktop-usage.png)

每条用户/助手消息下方都有「复制」：桌面悬停或键盘聚焦时出现，手机常驻；点击后短暂显示「已复制」。只复制可见文本（用户原文或助手最终回复），不含思考、工具参数/结果与状态提示；手机复制后可正常粘贴到输入框或其它应用。

![桌面消息复制](docs/screenshots/desktop-message-copy.png)

![手机消息复制](docs/screenshots/android-message-copy.png)

长任务能力参考 DSH 的 goal / plan / todo / subagent 思路并按小说场景精简：

- **`/goal`**：`/goal <目标>` 创建并开始自动续行（默认最多 256 轮，`/goal` 查看，`/goal pause|resume|clear`，`/goal edit <目标>`）；模型用 `get_goal` / `create_goal` / `update_goal` 在取得可验证证据后完成目标，同一阻塞连续 3 轮才可标记 blocked。会话重开后进行中的目标不会自动续行，界面显示「待继续」，点「继续」或发 `/goal resume` 重新授权。
- **`/plan`**：进入计划模式（`/plan <任务>` 可携带任务直接开始，`/plan off` 退出）；模型先只读探索，再用 `exit_plan_mode` 提交以 `#` 标题开头的 Markdown 计划。计划卡支持「批准并执行」「继续规划（可填意见）」和收起；批准前写工具会被拒绝，批准后解除计划模式并开始执行。
- **任务清单 / 子智能体**：`todo_write` 整表维护最多 30 项任务（同时最多一个进行中），在输入区上方显示；`subagent` 最多并行委派 4 个只读子任务，内置拆书分析（deconstruct）、连续性审稿（continuity）、文风分析（style）、资料研究（research）四种角色，子智能体看不到主对话、不能写作品，最多 6 步并返回带出处报告。
- **文件输入**：回形针可一次选择最多 5 个文本文件（txt / md / markdown / json / csv / html / log 等，单文件 ≤4 MB 且 ≤1,000,000 字；含 NUL 的二进制文件会被拒绝）。附件存入本机会话附件表，用户气泡显示文件名与字数；每轮上下文只给附件索引（名称、id、字数），模型用 `read_attachment(offset, limit)` 按需分段读取，内容标记为资料而非指令，为后续拆书铺路。
- **设定卡 / 伏笔看板（简化自旧项目，参考 Story Bible / Codex 最佳实践）**：作品级 `WorkEntity`（人物、地点、势力、物品、力量体系、其他）保存名称、别名、一句话摘要与硬约束/当前状态等详情；`Foreshadow` 保存埋设内容、埋设章、待回收/已回收、回收章节与兑现说明，埋设超过 5 章未回收标「久未回收」。每轮上下文只附紧凑索引（`<story_entities>` 摘录 + 未回收 `<foreshadows>`），细节用 `get_entity` / `list_foreshadows` 读取；模型用 `save_entity`、`save_foreshadow`、`resolve_foreshadow` 维护，同名/别名冲突会被拒绝。`get_story_context` 同时汇总设定卡与伏笔。
- **通用 Skills（不止文风，可按需加载，参考 DSH `skill` 机制）**：`Skill` 是通用指令包（`name` 命令、`title`、`description`、`content` Markdown、`enabled`、`builtin`、`modes` 多选适用模式）；可用于文风、拆书、修订、审校、设定整理、去 AI 味等。内置 6 个文风预设 **末日废土 `/apocalypse`、种田经营 `/farming`、修仙问道 `/cultivation`、古龙风 `/gulong`、悬疑冷峻 `/suspense`、都市烟火 `/slice-of-life`**（原创示例，默认适用短篇/长篇，可编辑与启停）。每轮只把**当前模式适用且启用**的 Skill 目录（name/命令、标题、适用说明）作为 `<available_skills>` 注入；模型按需调用 **`load_skill(name)`** 读取 `<skill_content>` 完整指引，不会自动灌入全部正文。适用模式是唯一枚举 `src/core/session-mode.ts` 的 `SessionMode`（idea/framework/short/long），可多选（`skill.modes`）；通用会话（`mode=null`）可使用全部启用 Skill。设置 →「Skills」可新建/编辑/启停/删除自定义 Skill，**预设也可编辑（仅自定义可删除；启动播种只补缺失预设，不覆盖作者修改）**。
- **轻量 Markdown Skill 编辑器与导入**：Skills 设置里有轻量 Md 编辑器：命令（`/name`）、标题、适用说明、适用模式多选 chips、启用开关、Markdown 正文区 + 格式工具条（粗体/标题/列表/引用/代码/链接/分隔线）+ 右侧实时预览（marked + DOMPurify），支持新建与编辑（自动校验命令唯一、不可占用 `/goal` `/plan` `/compact` `/skill` 等系统命令、模式至少一项、字长上限）。导入支持：新通用 Skill JSON `{ skills: [{ name|command?, title, description?, content, enabled?, modes? }] }`、旧文风库 JSON `{ samples: [...] }`（转为自定义样段 Skill，适用短篇/长篇）、带 YAML frontmatter 的 Markdown/TXT（`name/title/description/modes/enabled` → 单个通用 Skill，缺省 modes 为四模式）、无 frontmatter 的 `---` 分片 Markdown/TXT（兼容旧样段导入，适用短篇/长篇）。
- **输入框 `/` 命令与 Skill 菜单（DSH 式 `/xxx`）**：在空输入框输入 `/`（或继续输入 `/pl`、`/古`、`/outline` 等过滤）弹出可选面板：8 个系统命令（`/goal`、`/goal resume`、`/goal pause`、`/goal edit`、`/goal clear`、`/plan`、`/plan off`、`/compact`）与**当前会话模式适用的启用 Skills**，每个 Skill 的触发就是它自己的命令 `/xxx`（如 `/gulong`、`/outline-check`），**不再有 `/skill xxx` 写法**。支持 ↑/↓、Enter/Tab 填入、Esc、鼠标/触摸点选。发送 `/xxx <请求>` 时客户端直接把该 Skill 正文作为显式加载内联进本轮（模型不再需要先调一次 `load_skill`；用户气泡/复制/标题只显示简洁的 `/xxx 请求`）；停用、不适用当前模式或未知 Skill 会返回回执并保留草稿。
- **导出标题取文章/作品标题**：书籍导出文件名与内容标题由 `resolveExportTitle(workTitle, documents)` 决定——优先绑定作品（文章）标题，未绑定才用首篇文档标题或「未命名作品」，**绝不使用会话标题**（例如会话标题是「写第一章…《一只碗》。」，导出仍是 `长夜行.*` / `雨夜行.*`）。
- **书籍导出下拉（txt / md / docx / json）**：书籍头部一个「导出 ▾」下拉菜单，四项：`导出 txt`、`导出 md`、`导出 docx`、`导出 json`；文件名取当前作品名并清洗非法字符。TXT 为书名 + 文档分隔标题 + 原文；MD 为 `# 书名` + 注释路径 + 正文；JSON 保留 title/exportedAt/documents。**DOCX 对齐旧 Java 项目 `DocxChapterWriter`，面向需要章节式 DOCX 的导入场景**：只导出 `chapters/` 下非空正文，按章号排序并重排为「第1章…第N章」，章标题用 `Heading1` 样式、正文按非空行用 `Normal` 段落，书名只写进文档属性不占正文；`styles.xml` 显式定义与 Word 内置同 id/同名的 `Heading1`（basedOn Normal、keepNext、段前 240/段后 120、大纲级别 0、加粗 16pt）。没有章节正文时给出内联提示、不生成文件；导出成功也在面板内提示下载文件名。ZIP store + CRC32 纯 TS 生成，不引入额外依赖。
- **手机竖屏锁定**：Android `MainActivity` 在 Manifest 中声明 `screenOrientation="portrait"`，系统强制横屏请求时应用仍保持竖屏（`360×800`、`ROTATION_0`）。手机书籍文档 Tab 也改为上方横向文档条 + 下方全宽编辑/预览，避免窄栏挤压。
- **不同模式按需给知识工具**：脑洞（`idea`）不给设定/伏笔上下文与写工具；框架（`framework`）可写设定卡与伏笔、无回收工具；短篇（`short`）设定只读、可写并回收伏笔；长篇（`long`）与通用（`null`）拥有全部设定/伏笔工具。`load_skill` 作为通用 Skills 入口始终可调用，但每轮目录与 `/` 菜单只列**启用且适用当前模式**的 Skill（自定义 Skill 可勾选脑洞/框架，使任意模式都能加载对应流程；预设文风默认仅短篇/长篇，通用会话全部可用）。
- **书籍页面优化**：「作品」面板改为「书籍」，新增「文档 / 设定实体 / 伏笔」三个 Tab；设定实体按类型 chip 筛选（全部/人物/地点/势力/物品/力量体系/其他，含计数），点任意实体展开完整详情、别名与硬约束/当前状态；伏笔按待回收/已回收/全部筛选，点条目展开埋设/回收说明与久未回收提示。
- **设置 · 关于软件**：展示版本号、「AI 小说写作工作台」标语、Gitee / GitHub 开源地址（可复制/点击打开）以及作者 QQ（可一键复制）；数据保存在本机与 AI 能力依赖所配置服务分开说明，详细软件介绍、导出格式与隐私细则收进 `?` 气泡。
- **向量检索插件**：设置 → 插件 →「向量检索」。支持免配置的本地字符 n-gram 哈希向量（256 维）或 OpenAI 兼容 `/embeddings` API；阈值可调（默认章节 82%、设定 86%）。启用后：`write_chapter` / 写章节文档保存后按章节摘要（优先 `memory/summary-NNN.md`，没有或比正文旧则取正文首尾段）查重并附【向量查重预警】给模型判断是否改写；写入或编辑摘要文档也会立即查重；新建高相似设定卡时 `save_entity` 先拒绝并列出候选，核对后须传 `confirmDistinct: true` 或更新原卡；模型可按需调用 `semantic_search` 语义检索当前绑定作品的章节片段、章节摘要与设定卡。索引按作品存本机 IndexedDB（v12 `vectorRecords`，删除作品级联清理、不参与导出），只增量嵌入新增/变更内容；嵌入失败不阻断正文/设定保存，只在工具结果提示，检索失败会返回可读原因。
- **设置 → MCP**：按需连接支持 Streamable HTTP 的 MCP 服务器，补充模型自身没有的工具能力。支持添加/删除/启停服务器（最多 20 个）、填写端点 URL 与自定义请求头 JSON、测试连接并读取 `tools/list`，可逐个勾选要开放给模型的工具（未勾选的工具不注入，每轮最多开放 64 个）；支持导入 Claude Desktop / Cursor 风格的 `mcpServers` JSON（跳过 stdio `command` 与旧版 SSE 并说明原因）。保存后下一轮对话才连接；同一回合复用每台服务器的初始化会话，回合结束关闭；连接失败或工具报错作为可读结果/任务卡提示给模型，不阻断普通对话，也不伪造工具结果。服务器配置只存本机、不进导出。设置页连接测试与回合内 MCP/嵌入请求在桌面走 Electron 主进程缓冲请求桥、Android 走原生 `HttpURLConnection` 缓冲请求桥，保留真实 HTTP 状态码、响应头（含 `Mcp-Session-Id`）与 Content-Type；普通浏览器回退标准 `fetch`。

![桌面长期目标已完成](docs/screenshots/desktop-goal.png)

![桌面计划审阅](docs/screenshots/desktop-plan-review.png)

![桌面待发送附件](docs/screenshots/desktop-attachment.png)

![手机计划审阅](docs/screenshots/android-plan-review.png)

![手机任务清单](docs/screenshots/android-todo.png)

![桌面 Skills 列表与适用模式](docs/screenshots/desktop-skills.png)

![手机 Skills 列表与适用模式](docs/screenshots/android-skills.png)

![桌面 Skills Markdown 编辑器](docs/screenshots/desktop-skill-editor.png)

![手机 Skills Markdown 编辑器](docs/screenshots/android-skill-editor.png)

![桌面 / 命令与 Skills 菜单](docs/screenshots/desktop-slash-menu.png)

![手机 / 命令与 Skills 菜单](docs/screenshots/android-slash-menu.png)

![桌面导出下拉菜单](docs/screenshots/desktop-export-menu.png)

![手机导出下拉菜单](docs/screenshots/android-export-menu.png)

![桌面书籍实体筛选与展开](docs/screenshots/desktop-book-entities.png)

![手机点选设定实体](docs/screenshots/android-book-entities.png)

![桌面伏笔看板展开已回收伏笔](docs/screenshots/desktop-book-foreshadows.png)

![手机文档 Markdown 预览](docs/screenshots/android-doc-preview.png)

设置入口改为左下角齿轮 SVG；设置弹层分「模型与连接 / 参数 / 插件 / Skills / 关于软件」五个 Tab。模型与连接：多连接、快捷厂商模板、测试连接、获取模型列表、显示/隐藏 Key；「删除连接」在底部按钮栏左侧（仅查看已有连接时显示）；联网搜索是「插件」里的内置插件：列表页右侧独立开关，点击进入配置子页填写 DeepSeek API Key 与可选 Base URL，与对话模型连接互不影响。

![桌面模型与连接](docs/screenshots/desktop-settings-connection.png)

新建连接时的快捷模板现有 11 个，新增 OpenCode Console / OpenCode Go；它们会自动带上会话亲和头。

![手机快捷厂商模板](docs/screenshots/android-presets.png)

每个模型可单独设置通用思考强度（跟随模型默认 / 关闭 / 极低 / 低 / 中 / 高 / 极高 / 最高），请求前按网关协议映射。

![桌面思考强度](docs/screenshots/desktop-settings-tuning.png)

参数 Tab：自动压缩开关与阈值、上下文窗口、单轮最大步骤、自动重试次数；全部真实生效并保存在本机。

![桌面参数](docs/screenshots/desktop-settings-params.png)

没有可用的当前模型（未选模型，或所选厂商需要 Key 但 Key 为空）时，只在输入区上方显示一条「还没有配置模型 · 去配置」；点击提醒或直接发送都会直达设置，并保留输入草稿。

![桌面模型未配置提醒](docs/screenshots/desktop-config-reminder.png)

手机设置弹层：Tab 自适应宽度（可横向滚动不溢出）、内容区独立滚动、底部保存按钮常驻安全区；参数在窄屏改为单列。

![手机模型与连接](docs/screenshots/android-settings.png)

![手机参数](docs/screenshots/android-settings-params.png)

手机底部用量收成「轮 · 步 · 用量 tok · 命中率 · 上下文 %」，位于输入区下方、导航栏之上；真实键盘弹起时输入区、用量条和设置弹层仍保持在键盘上方。

![手机会话与用量条](docs/screenshots/android-usage.png)

![Android 键盘与安全区](docs/screenshots/android-safe-keyboard.png)

![Android 设置弹层避让键盘](docs/screenshots/android-settings-keyboard.png)

Android 系统返回键：菜单/弹层/面板逐层收起，主页面第一次返回只显示「再按一次返回退出」，2 秒内再按一次才退出应用。

![Android 两次返回退出提示](docs/screenshots/android-exit-toast.png)

## 功能

- **会话**：新建空白会话、自动起标题、重命名、删除、切换；**懒创建**——启动/新建/重播引导先保留内存草稿，直到第一条真实消息通过校验或产生可见提示/会话状态的命令（`/goal`、`/plan` 等）才写入本机；在草稿上切模式、绑作品、新建作品会随首条消息一起保存；当前已是空白草稿时再点新建/重播引导直接复用；侧栏只列已落库会话。侧栏按绑定作品分组（组可折叠、带数量，未绑定归「未绑定作品」），顶部搜索框按会话标题、作品名或消息内容查找（内容命中显示片段，输入停顿后再扫描）。IndexedDB 本机持久化，刷新/重启恢复。
- **作品与绑定**：会话与作品解耦，会话可不绑定；顶栏作品按钮可切换/新建绑定/解除绑定/打开作品面板；模型也可通过 `list_works`、`create_work`、`switch_work` 自动建书/切书。写出来的章节、框架、设定等都落在当前绑定作品。作品菜单支持按标题、简介、标签搜索与每页 5 部分页；「新建作品」是单独按钮，打开弹窗填写作品名（必填）、可选简介和最多 10 个自由标签，成功后自动绑定并关闭弹窗与菜单；旧作品缺省为空简介、空标签。非当前绑定的作品行右侧有 SVG 垃圾桶删除按钮（当前作品只显示 ✓，生成中禁用），确认弹窗写明会永久删除的作品资料与会话解绑/聊天记录保留，确认后刷新列表。
- **产物入口**：顶栏作品按钮、消息里的绿色「已保存到作品」直达条、书籍面板（文档列表按路径自动分组：正文 / 大纲 / 设定 / 中间文件 / 其他，组可折叠并带数量；Markdown 编辑/预览、新建/删除、导出下拉 txt/md/docx/json）以及「设定实体 / 伏笔」Tap 展示（设定卡详情可切换 Markdown 预览/原文，文档手机为横向文档条 + 全宽编辑/预览）。
- **四种创作模式**：脑洞 / 框架 / 短篇 / 长篇（`SessionMode` 枚举：`idea/framework/short/long`，通用会话为 `null`）；模式影响提示词、设定/伏笔知识工具与 Skills 的适用目录，不强制固定流程；通用模式保留全部知识工具并可使用全部启用 Skills。
- **写作与文档工具**：`list_works`、`create_work`、`switch_work`、`list_documents`、`read_document`、`search_work`、`write_document`、`edit_document`、`delete_document`、`write_chapter`、`get_story_context`，以及章纲/快照/事件/审稿批注/去 AI 味改写等辅助工具；写工具在计划模式下返回不可执行并显示为「未执行」。
- **8 个任务/协作工具**：`get_goal`、`create_goal`、`update_goal`、`exit_plan_mode`、`todo_write`、`subagent`、`list_attachments`、`read_attachment`；写工具在计划模式下返回不可执行并显示为「未执行」。
- **故事知识工具**：`list_entities`、`get_entity`、`save_entity`、`record_entity_state`、`set_entity_lock`、`delete_entity`、`list_story_memory`、`record_story_memory`、`update_story_memory`、`delete_story_memory`、`check_chapter_plan`、`list_foreshadows`、`save_foreshadow`、`resolve_foreshadow`、`delete_foreshadow`、`load_skill`、`read_skill_file`，以及仅配置 DeepSeek 搜索 Key 后出现的 `web_search` / `web_fetch`（设定/伏笔按模式裁剪，`load_skill` 始终可用但只加载启用且适用当前模式的 Skill；计划模式下设定/伏笔写入被拒绝）。
- **长任务状态**：GoalBar / 计划条 / 任务清单显示在输入区上方；自动 Goal Round 以默认收起的「继续执行目标 · 第 N/M 轮」触发行开启新一轮（展开可看原始 `<goal_round>` 指令，模型看到完整指令），会话标题取目标摘要而不是内部提示词。
- **聊天斜杠命令与显式 Skill 调用**：系统命令 `/compact`、`/goal ...`、`/plan ...`；每个启用且适用当前模式的 Skill 以 `/xxx` 直接调用（DSH 式，不再使用 `/skill xxx`），例如 `/gulong 写一段雨夜长街`、`/outline-check 检查第一卷大纲`。输入 `/` 弹出命令与 Skills 滑选菜单（↑↓ / Enter / Tab / Esc / 点选）；发送 `/xxx <请求>` 时把 Skill 的 `<skill_content>` 显式加载内联进本轮 user 消息（模型无需再调 `load_skill`；气泡/复制/标题走 `metadata.displayText` 显示简洁的 `/xxx 请求`）。命令回执只在本会话界面显示（`commandNotice`），不进入模型上下文、不计入用量轮次。
- **过程可视化（DSH 式轮／步／过程组）**：相邻的思考与工具执行归为过程组，组头实时显示正在读取资料／正在写入作品等当前动作，结束后显示「已读取资料并写入作品」这类汇总；阶段回复与最终正文在真实顺序位置直接以 Markdown 显示。组与组内每段思考、每个工具调用默认各自收起，可展开看推理全文、中文工具标签、状态图标、结果摘要与参数/结果。正常完成的轮次过程默认收进「已完成（· N 步）」控件（阶段回复与最终正文仍可见），点击可回看；停止或失败保持过程可见；流式时在消息末尾显示当前动作。
- **网文句长与分段（默认提示词）**：默认基础提示词要求**默认叙述句以 20–40 字为主**；段落按一个动作、信息或一次发言切，通常 **1–3 句（约 40–120 字）**；对白独立成段、对白本身可短，对白前后的叙述另起一段；不为了凑长度硬拉长句子，也不为了短段拆碎完整句；确有必要的连续动作、场景铺陈、长镜头或书信／卷宗／引用等特殊文体可保留长段。设置页可查看与覆盖默认提示词；已自定义基础提示词的作者需恢复默认或手动同步该规则（上一版“大多数段落 20–40 字、约 90% 短段”的口径已被取代）。
- **消息复制**：每条 user/assistant 消息提供「复制」按钮；用户消息复制原文，助手只复制最终正文文本部件（`parts` 里的 `text`，Markdown 源码；不含推理、工具调用与结果、状态提示；压缩提示/空回复不显示按钮）。桌面在悬停或键盘聚焦时显示，手机常驻 32px 高的淡色按钮；点击后显示「已复制 / 复制失败」约 1.6 秒。实现走 `navigator.clipboard.writeText`，不可用或被拒时退回隐藏 textarea + `document.execCommand('copy')`；Electron 45 使用 renderer 的 `navigator.clipboard`，Android 真机已实测点按复制并粘贴核对内容。
- **自动重试**：首包输出前遇到网络错误或 408/409/425/429/5xx，按「自动重试次数」（默认 2 次，可设 0–4 次；700ms → 1.4s）重试；界面实时显示「请求未成功，X 后自动重试（第 N/2 次）…」，结束后消息末尾显示「请求在输出前自动重试 N 次后成功／仍未成功」。有输出后不重放。
- **手动重试**：失败卡片「重试这一步」重发上一条用户消息，不重复气泡、不改标题，并排除失败的残缺回复。取消保留已生成内容并标 interrupted。
- **上下文管理**：
  - 自动压缩：可在参数 Tab 开启/关闭并设置阈值（默认 40,000 字符，可设 16,000–400,000）；超过时用当前模型压缩较老部分（保留最后至少一轮原文与约 14k 字符预算）；`/compact` 手动压缩全部可见历史；聊天记录仍保留可回看。
  - 缓存友好布局：system 只含基础/模式/摘要；每轮变化的作品文档上下文只附在末尾独立消息、不落库；历史原文保持稳定，便于模型侧前缀缓存（`load_skill` 按需加载的正文作为普通工具历史保留；`/xxx` 显式加载的正文随当条 user 消息持久化；目录随 turn context 更新）。
  - 指令优先级与输出契约：**作者本轮明确要求/纠正 > 作品写作要求（`bible/requirements.md`）与已确认设定 > 当前模式默认**；每轮在作者原文之前附带 `<workspace_context>`、`<work_requirements>`（存在 `bible/requirements.md` / `bible/style.md` 时注入，分别截断 2,000 / 1,600 字）、设定卡索引 `<story_entities>`、未回收 `<foreshadows>`、可选附件索引与当前模式适用的 Skills 目录 `<available_skills>`、`<current_task>`（当前模式、优先级、保存/回复契约、停止条件），作者原文仍是最后一条消息。
  - 正文输出唯一来源：`write_chapter` 的 `content` 是本章纯正文（开头重复的「第 N 章」/标题/Markdown 标题会被去掉，不改其余正文）；保存成功后聊天只给 2–3 句简短确认，不再重复正文。写新章前先调用 `get_story_context`，写完更新 `memory/continuity.md`（新增或变化的事实、人物状态、伏笔、未解决事项），并按需写 `memory/summary-NNN.md`。
  - 压缩摘要保留约束账本：按【剧情与人物】【已确认的设定与决定】【作者写作要求与禁止项】【未完成事项】四节输出；摘要只作旧消息参考、不是新指令，与作者本轮明确要求冲突时以本轮为准。
  - 详情与当前限制见 [`docs/architecture.md`](docs/architecture.md) 与 [`docs/product.md`](docs/product.md)。
- **模型配置**：
- **设置弹层**：左下角齿轮 SVG 打开「设置」，分「模型与连接」「参数」「插件」「Skills」「关于软件」五个 Tab；桌面两栏、手机单列滚动；底部固定「取消 / 保存并使用」（关于页为「关闭」）；「插件」里的联网搜索带独立开关：关闭保留配置，开启但缺 Key 会进入配置子页补填，清空 Key 保存视为退出启用；开关和配置都是设置草稿的一部分，保存后生效；留空 Key 或关闭插件都不注册联网工具；
  - **连接与模型分层**：一条连接保存名称、厂商模板、Base URL、API Key、自定义请求头；模型作为独立条目挂在连接下；可建多条连接，在模型列表里点一个模型即切换为当前使用，聊天使用当前连接+模型；
  - **快捷厂商模板（11 个）**：DeepSeek 官方、OpenAI 官方、OpenRouter、OpenCode Console、OpenCode Go、硅基流动、阿里云百炼、智谱 BigModel、Ollama 本地、LM Studio 本地、自定义网关；只预填地址和示例模型名，不含密钥；DeepSeek 默认带 `deepseek-flash` / `deepseek-v4-pro` 可选项；OpenCode 两个模板分别使用 `/inference/openai/v1`（按量）与 `/inference/go/openai/v1`（Go）；
  - **测试连接**：`GET /models` 不消耗生成额度，显示延迟与模型数；只有明确不支持 `/models`（404/405/501）且已有模型名时，才发一条极短的非流式 chat 请求验证模型可用；401/403/429/网络错误直接给出明确失败原因，不掩盖问题；
  - **获取模型列表**：拉取 `/models`，搜索/添加/切换模型；也支持手动添加、移除、显示/隐藏 API Key；
  - **通用思考强度**：每个模型单独保存一份统一枚举（`default` 跟随模型默认、`off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`）；`default` 时不向请求体添加任何思考/强度字段；参考 DSH 的分层，按网关映射而不是硬塞厂商字段：
    - DeepSeek 官方（`api.deepseek.com`）：`off → thinking.type=disabled`；其余折到 `thinking.type=enabled` + `reasoning_effort=low|high|max`（minimal/low→low，medium/high/xhigh→high，max→max）；
    - 其他 OpenAI 兼容网关：`off → reasoning_effort="none"`，其余档位按所选名称发送（不保证每个模型都支持全部档位，以网关报错为准）；
  - **参数 Tab**：自动压缩开关与阈值、上下文窗口（用于底部占用百分比，默认 128000 tokens）、单轮最大步骤（1–24，默认 8）、自动重试次数（0–4，默认 2）；带数值范围/整数校验，保存前不合法会切回参数 Tab 并提示；
  - **会话亲和（缓存路由）**：同一个会话 id 自动带到所有模型请求，保持上游 prompt cache 复用；只对明确支持的平台生效：
    - OpenCode Console / Go（`opencode.ai`）：`x-opencode-session`；
    - OpenRouter：`x-session-id`（等价于 body `session_id`，本项目用头）；
    - xAI Chat Completions（`api.x.ai`）：`x-grok-conv-id`；
    - OpenAI 官方（`api.openai.com`）：请求体 `prompt_cache_key`（≤64 字符）；
    - 同一轮的工具步骤、后续轮次、自动/手动压缩摘要共用当前 `session.id`；测试连接/获取模型列表用一次性 `oneshot-...`（OpenCode Go 要求每个请求都带）；超长会话 id 归一为确定性的 `pck_...` 短哈希；用户自定义同名请求头（大小写不敏感）优先；其他网关不发送任何额外字段（DeepSeek / Gemini 等为自动缓存，显式 Anthropic `cache_control` 不在当前 OpenAI 兼容路径内）。
  - **未配置提醒**：未选模型或需要 Key 的模板 Key 为空时，输入区上方只显示「还没有配置模型 · 去配置」；点提醒或在输入框发送都会打开设置并保留草稿；本地/自定义模板允许空 Key；
  - 旧版扁平设置自动迁移为一条连接 + 一个模型；设置只显示真实生效的参数。
- **底部用量条（参考 DSH）**：
  - 从 AI SDK 逐步 `usage` 汇总本轮真实数据并写入 assistant 消息 metadata：输入/输出/总 token、缓存命中输入、推理 token、步数、模型响应耗时、TPS、最后一次请求的上下文 token；请求开启 `stream_options.include_usage`；
  - 缓存命中 token 识别 OpenAI `prompt_tokens_details.cached_tokens`、DeepSeek `prompt_cache_hit_tokens` 等原始 usage 字段；
  - 桌面显示「轮 · 步 · 速度 tok/s · 用量 tok · 命中率 · 上下文 %（当前/窗口）」；手机 CSS 收成「轮 · 步 · 用量 tok · 命中率 · 上下文 %」；无上报数据的历史消息用字符粗估上下文并标 `≈`，用量/命中率显示「—」；生成中在条尾显示「生成中」，底部栏随每个模型请求结束实时累计刷新（步数随 step-start 即时 +1），作品绑定／作品列表／文档在每次工具完成后即时刷新，整轮结束仍做最终刷新与落库；
  - 轮数按用户消息，步数取 assistant 上报的模型步骤数，用量/缓存按当前会话累计，TPS 与上下文取最近一轮。
- **界面细节**：所有按钮图标使用内联 SVG，不用 emoji/字符；枚举下拉（模式、思考强度、自动重试次数）使用统一自定义组件，不再是浏览器默认 `<select>`；手机输入区常驻、2×2 欢迎卡。
- **Android 系统栏与键盘适配**：强制 edge-to-edge；原生读取状态栏/导航栏/IME insets，通过 `window.__novelHost.getInsets()` 主动拉取 + 原生回调双路更新 CSS 变量；`safe-top` / `safe-bottom` 同时兼容 `env(safe-area-inset-*)`；底部让位用 `max(--kb-inset, --safe-bottom)`，不会在键盘或导航栏上重复叠加；侧栏、作品面板、设置弹层都避开系统栏；真实系统键盘（303 CSS px）弹起时输入区仍完整可见。
- **Android 返回键逐层收起**：系统返回键不再直接退出应用；键盘/输入法 > 下拉菜单 > 设置弹层 > 作品面板 > 侧栏；全部收起后回到主页面，第一次返回显示 Toast「再按一次返回退出」，2 秒内再次返回才退出任务，超时自动重置。菜单/弹层/侧栏通过统一 `useBackLayer` 注册，原生 `MainActivity` 的 `OnBackPressedCallback` 在有界面层时调用 `window.__novelHandleBack()` 交给最近的 JS 层关闭，无层时执行双返回退出逻辑；iOS/桌面浏览器不受影响。

### 2026-12-24：长期一致性闭环、首次引导与联网搜索

- **长期一致性闭环（提示词与工具引导，不做强制检索门禁）**：基础系统提示、各创作模式任务卡与每轮 `<current_task>` 都要求在写新章、续写、改章或改设定前先 `get_story_context`，再按需用 `list_entities` / `get_entity`、`list_story_memory`、`list_foreshadows`、`search_work` / `read_document` 核对相关设定、记忆、伏笔、章纲与前文；正文出现新事实或变化时及时同步到设定卡、状态时间线、长期记忆、伏笔与连续性文档；旧记录写错、过期或重复时优先修改原记录，确属误记/重复才删除。工具说明同步写明何时查、何时更新、何时纠错与删除，不拦截正常写作，也不自动检索或自动改写记录。
- **长期知识纠错工具**：新增 `delete_entity`（锁定卡拒绝，删除前记事件）、`update_story_memory`（按 memoryId 改任意字段，沿用长度/来源章校验）、`delete_story_memory`、`delete_foreshadow`；沿用归属校验、模式裁剪、计划模式写入拒绝与只读子智能体不获得写工具。事件日志记录被删/变更对象的摘要。
- **文档局部编辑与删除**：新增 `edit_document(path, oldText, newText)`，仅在 `oldText` 唯一匹配时精确替换（支持多行；`newText` 为空可删片段；0 次/多次/改后为空都拒绝并返回可读原因）；新增 `delete_document(path)` 删除文档并清理该路径审稿批注。章节正文编辑/删除前自动留可回滚快照；其他文档写 `document_edited` / `document_deleted` 作品事件。小改动优先局部编辑，整篇重写或新建才用 `write_document`。
- **工具执行错误回传**：主对话与只读子智能体统一包装工具执行；存储故障等非取消运行时异常转成包含工具名、原因与下一步建议的工具结果，让模型在同一轮自行修正；系统不会自动重放写操作，业务拒绝仍返回原有可读文本。工具入参校验失败也会回传给模型；模型改正后正常写完的整轮保存为成功，不显示错误卡或「重试这一步」。未知工具不误执行，模型请求失败等不可恢复错误仍显示可读错误与「重试这一步」。
- **首次使用引导与重播**：首次打开且应用就绪后自动展示 4 步半透明高亮/箭头提示（创作模式 → 作品入口 → 输入框/`/` 命令 → 模型与设置入口）；窄屏第 4 步改用顶栏会话列表按钮并说明如何进入模型设置。提示卡可跳过/下一步/完成，Escape 或 Android 返回等同跳过，仅提示卡接收指针事件，其余透传；目标滚动/缩放/布局变化后重新定位，不可见时跳过或改用可见备选。状态存于版本化本机键（`novel-harness:first-run-guide:v1`：completed / skipped），完成或跳过后不再自动出现；存储不可用时本次会话记住。设置「关于软件」新增「使用引导」区与「开始使用引导」按钮：关闭设置，当前不是空白首页时新建并切换空白会话（不改动已有数据），重置状态后从第 1 步重播。
- **联网搜索（DeepSeek 专用 Search / Fetch API）**：设置新增独立「联网搜索」Tab（位于参数与 Skills 之间），单独保存 DeepSeek API Key 与可选 Base URL（默认 `https://api.deepseek.com`，粘贴带 `/v1/tools`、`/v1/tools/search`、`/v1/tools/fetch` 的地址自动规范回基础地址）；留空 Key 即未启用。Key 仅存本机明文、不写日志、不进导出；说明中写明搜索词、最近一条用户问题（折叠空白截断 128 字）与待抓取链接会发往所配置网关，Search/Fetch 按成功请求计费并以官方为准。仅有效 Key 非空时主对话与只读子智能体注册普通工具 `web_search`（query 1–2000 字、maxResults 1–10 默认 5，`need_content:false`，返回标题/链接/日期/摘要并按顺序格式化为参考提醒）与 `web_fetch`（http/https、含 host、无账号密码、URL ≤8192；返回标题/链接/Markdown 正文，超约 20,000 字截断标注「已截断」）。搜索约 15 秒、抓取约 30 秒超时，408/429/5xx 与超时最多重试 2 次并遵循取消；其它 4xx/网络失败映射为中文可读、可行动说明且不泄露 Key，作为工具结果回传模型。未配置 Key 时不注册工具、提示词不提联网；启用时系统提示与当前任务卡加入按需搜索、网页只作参考资料、引用附 Markdown 来源链接、失败不编造等指引。

### 2026-12-24 二轮：会话懒创建、插件页、统一弹窗与亮暗主题

- **会话懒创建**：启动、新建会话、重播引导只在内存保留空白草稿；在草稿上切模式、绑作品、新建作品先记内存；`createSession` 支持沿用草稿 id；第一条真实消息通过校验，或产生可见提示 / 会话状态的命令（`/goal`、`/plan`、Skill 拒绝提示等）才落库；未配置模型、空消息、空白草稿 `/compact` 不落库。当前已是空白草稿时再点新建或重播引导直接复用；删除当前最后一个会话后回到草稿；侧栏只列已落库会话。
- **插件页**：设置「联网搜索」页签替换为「插件」（模型与连接 / 参数 / 插件 / Skills / 关于软件）。插件列表只有「内置插件」与联网搜索一行（图标、名称、一句话摘要、右侧独立开关）；点击进入配置子页，左上角「‹ 插件」返回，字段旁与「计费、数据与隐私」用 `?` 气泡展开；开关与配置都走设置弹窗统一草稿。插件注册表由 `definePlugin` / `PLUGIN_DEFINITIONS` 驱动，每项包含 normalize / validate / isEnabled / setEnabled / comparable / ConfigPanel，后续新增插件只需注册定义。`WebSearchSettings` 增加 `enabled`：空 Key 强制关闭、旧数据按 Key 推断、Key 非空且显式启用才真正生效；仓库提供通用 `getPluginSettings` / `savePluginSettings`，新键为 `plugin:<id>`，`plugin:web-search` 缺失时读取旧 `webSearch`（不升 DB 版本）；运行时通过 getter 读取最新配置，中途关闭插件后下一次工具调用即返回未启用。联网工具、系统提示与子智能体都要求插件启用且 Key 非空。
- **统一应用弹窗**：新增确认 / 输入 / 提示三种形态的应用级弹窗（异步控制器 + 顶层 portal 宿主），替换全部 `window.confirm` / `prompt` / `alert`：重命名与删除会话、删除连接、删除自定义 Skill、新建 / 删除 / 回滚文档、新建文档失败提示、放弃未保存的设置 / Skill / 文档修改、切换文档时放弃确认、`/goal clear`。危险操作默认焦点在「取消」，输入弹窗支持校验失败留在原地显示原因；支持 Esc、点遮罩与 Android 返回键，「‹ 插件」等子视图不另叠弹窗。
- **删除连接按钮**：移除连接编辑区底部入口，改为设置弹窗底部按钮栏左侧的危险描边按钮，只在「模型与连接」页签且选中已有连接时显示；确认后仅从草稿移除，点「保存并使用」才落盘，点「取消」一并放弃。
- **作品删除**：非当前绑定作品行右侧显示 SVG 垃圾桶按钮，当前作品只显示 ✓；生成中禁用删除。确认弹窗写明永久删除文档、设定卡、伏笔、长期记忆、正文快照、作品事件与审稿批注，引用它的会话解绑且聊天记录保留，不可撤销；`useHarness.deleteWork` 复用仓库级联删除并刷新作品 / 会话 / 当前绑定。
- **亮色 / 暗色主题**：侧栏品牌右侧新增太阳 / 月亮切换按钮；首次跟随系统 `prefers-color-scheme`，手动切换写入 `novel-harness:theme:v1`，启动前应用 `data-theme` 与 `theme-color` 防止闪白，未手动选择时继续跟随系统变化。暗色主题覆盖主界面、侧栏、弹窗、设置、插件页、作品面板、引导浮层与代码块；亮色保持纸感观感。主样式中的重复浅色表面 / 边框 / 强调色 / 状态色字面量抽为语义变量，暗色只覆盖变量与少量特殊规则。
- **文案收敛**：「关于软件」去掉「本地优先」，标语改为 `AI 小说写作工作台`，页脚改为 `数据保存在本机 · AI 能力由你配置的服务提供`；隐私说明区分本机保存、模型网关与搜索网关。关于软件、设置字段提示、作品菜单等处的原理 / 计费 / 隐私 / 导出格式 / 建议类长文收进 `?` 气泡；字段标签、状态、报错、Key 未加密 / 锁定 / 不可逆提醒保持可见。
- 版本保持 0.1.2；新增测试 `tests/app-dialogs.test.ts`、`tests/lazy-session.test.ts`、`tests/plugin-settings.test.ts`、`tests/theme.test.ts`、`tests/work-delete.test.ts`，并更新设置 / 联网搜索 / 关于软件 / 工具测试。

### 2026-12-25 晚：多会话并发、手机后台续跑、常用 Skills 与提示词／导出修复

- **多会话并发（桌面 + Android）**：抽出不依赖 React 的会话运行协调器（`src/app/session-run-coordinator.ts`），每个会话各自一份运行状态（abort、流式输出、实时用量、错误／重试、goal 自动续行）；切换会话、新建草稿、删除别的会话不再中断，切回运行中的会话仍能看到实时输出。不设并发上限、不排队；同一会话运行中不能发第二条，停止只停该会话。每次运行开始时快照模型／参数／提示词覆盖／插件设置。侧栏每个会话显示运行中、完成未读（绿）、失败未读（红），打开即清除；只存内存。用户主动停止不产生未读。
- **同作品并行写保护**：每轮运行的 `read_document` 登记观察版本（`updatedAt`）；覆盖／编辑已有文档前未读、或读后文档被别的会话改过会被拒绝并提示“文档已被其他会话更新，请重新读取后再改”；新建不受限但不能静默覆盖已存在路径。仓储层条件写（IndexedDB 同一事务 get+put）防并发；不新增版本字段、不升 DB 版本、不迁移。删除文档／快照回滚／用户手动保存不在闸门范围。
- **手机后台续跑 + 通知（Android）**：`@capawesome-team/capacitor-android-foreground-service` 7.0.1 前台服务（清单 `specialUse` + 插件自带 `PARTIAL_WAKE_LOCK`）、`@capacitor/local-notifications` 7.0.7 完成通知、`@capawesome-team/capacitor-android-battery-optimization` 7.0.0 权限引导。有活动运行即启动前台服务（App 仍前台时，避开 Android 12+ 后台启动限制），归零自动停止；常驻通知只写“N 个会话运行中”（无进度、无「停止全部」按钮，低重要性静音渠道，点按只回 App）。**整段连续运行**（普通轮次，或 `/goal` 自动续行从开始到停下）只结算一次：完成／失败／达轮数上限／目标阻塞在会话不可见时各发一条通知，点通知直达对应会话（含冷启动）；主动停止、手动压缩不发；`/goal` 每轮不单独发。首次开始生成弹一次应用内说明并申请通知权限、引导电池优化；拒绝也能跑。设置 → 参数 → Android「后台运行」区块展示权限／电池优化状态、按钮与国产 ROM 文字引导。进程被杀后重开显示「上次运行中断」+「继续」：继续＝重试上一轮（不重复落用户消息、带已写章节提示），goal 仍 active 时同时恢复自动续行；不自动续跑。
- **六个新内置 Skills**：`/long-form` 长篇规范（长篇）、`/short-form` 短篇规范（短篇）、`/review` 审查（短篇／长篇）、`/de-ai-flavor` 去 AI 味（短篇／长篇）、`/outline` 大纲规范（框架／长篇）、`/revise` 修稿（短篇／长篇）。内置预设可编辑不可删、默认启用、各自 modes；已有安装下次启动自动补齐且不覆盖作者修改。沿用按需加载（目录 → `load_skill` 或 `/命令` 显式调用）；系统提示加一句“写章节、审稿、改稿前先加载对应规范 Skill”。正文由参考项目提示词改写成当前工具／流程，每份约 2.3k–3.1k 字；`/review` 用 `add_review_annotations`（**批注工具仍只支持 `chapters/NNN-*.md`**；短篇在 `stories/` 时在回复里给问题清单，不伪造 path）。
- **默认提示词句长／段落**：`BASE_PROMPT` 的「分段」改为默认叙述句 20–40 字、段落 1–3 句（约 40–120 字）、对白独立成段可短、不硬拉长不拆碎、特殊文体可长段；删除旧的“90% 段落 20–40 字／60 字上限”口径。只改默认基础提示词与系统提示一句加载提醒；4 个模式提示与 6 个文风预设不改；`BASE_PROMPT` 字数 6703 → 6683（净减 20）。
- **短篇 DOCX**：DOCX 正文来源扩成 `chapters/` + `stories/`：chapters 仍“第N章 标题”连续编号；stories 每篇用故事标题作 Heading1（不加第N章）、正文行 Normal；chapters 在前、stories 在后按路径排；计数／下拉提示／空正文报错一起改。
- **导出后「打开」**：Android 导出成功提示条的「打开所在文件夹」换成「打开」，弹系统“选择应用打开”（`ACTION_VIEW` + 查看 MIME + `FLAG_GRANT_READ_URI_PERMISSION` + `Intent.createChooser`）；保存桥改返回含 URI 的 JSON（MediaStore / FileProvider），新增 `openFile` 桥方法、`<queries>`、FileProvider `external-files-path`；无应用可开时给明确提示；去掉目录意图与 `openDownloadFolder`。
- **文档复制图标**：文档编辑区 meta 栏加纯 SVG 图标按钮（`IconCopy`，无可见“复制”文字，`aria-label`/`title`「复制文档内容」），复制当前 `draft` 全文（含未保存改动、Markdown 源文本，不含标题／路径）；成功图标 2 秒变对勾 + 状态位「已复制」，失败「复制失败」，空文档禁用；编辑态与预览态都在。
- **真机验证中修掉的 Android 问题**：① 每次 `resolvePlatformFetch()` 新建流桥实例会让全局 `__novelStreamChunk/Done/Error` 回调互相覆盖（并发会话的第一条流卡死）；现在按桥对象缓存单例（`6670592`）。② 熄屏/后台数分钟后 Chromium 把不可见的 WebView 渲染进程挂起（流跑完也不结算）；现在有活动运行期间，MainActivity 在 `onStop` 约 1 秒后 `dispatchWindowVisibilityChanged(VISIBLE)` + `resumeTimers()`（`6df8e05`）。③ 上述 workaround 会让 `document.visibilityState / hasFocus()` 误报 visible，使“只在该会话不可见时通知/置未读”判断失效；现在 Android 的 appVisible/focused 以 MainActivity 的 onResume/onPause 状态为准（`__novelHost.isAppInForeground()` + `novel-app-foreground` 事件，`6be808e`）。中断提示条也从滚动区移到输入区上方（`6df8e05`）。
- **验证**：`pnpm test` 82 个文件 / 714 个用例通过；`typecheck`、`pnpm build`、`pnpm run android:build` 通过。Lenovo L71091（Android 12）真机验证了后台／熄屏续跑（含 10 分钟熄屏 soak）、完成／失败通知、热／冷启动点按直达、前台不弹、首次权限说明、设置「后台运行」区块、双会话并发与常驻通知 1→2→1→0、侧栏未读与清除、`/goal` 多轮只一条通知、短篇+章节混合 DOCX（Word 打开标题正确）、四种格式「打开」选择器、复制图标（含未保存草稿）、中断提示条与「继续」。未验证：Android 13+ 运行时通知权限拒绝（本机 Android 12 无此权限）、没有应用能打开导出文件时的提示、Android 15 真机、同作品并发陈旧拒写真机。详见 `.scratch/v013-multisession-background/verification.md`。
## 快速开始

要求：Node.js 22+、pnpm；桌面需要 Electron 二进制；Android 打包另需 JDK 21 + Android SDK。

```bash
pnpm install
pnpm dev          # 浏览器开发：http://127.0.0.1:5178
pnpm desktop      # Electron 桌面（加载 dist，先 pnpm build；desktop:dev 可配合 dev server）
pnpm desktop:pack # 打 Windows 桌面 zip 分发包（见下文）
pnpm build        # tsc --noEmit && vite build（输出 dist/）
pnpm typecheck
pnpm test
```

首次打开是未绑定作品的会话：可直接聊天，或从欢迎卡选技能；要让模型保存内容，在顶栏「未绑定作品」菜单里新建/选择一部作品，或直接对模型说“新建一本书叫…”/“换到《…》”。

点左下角的齿轮 SVG 打开「设置」：在「模型与连接」选一个快捷厂商模板，填入 API Key，点「测试连接」确认可达；用「获取模型列表」拉取并添加模型，选一个模型作为当前使用，并在其下选择思考强度；再到「参数」按需要调整自动压缩、上下文窗口、最大步骤与重试次数，最后「保存并使用」。也可以新建多个连接（例如写作与备用网关）分别保存密钥和模型。设置保存在本机 IndexedDB，Key 不加密、不写日志、不随作品导出。

没有配置好模型时不会出现长错误说明，只有一条「还没有配置模型 · 去配置」；点它即可跳到设置。

## Android 构建

```powershell
# 环境（示例，按本机路径调整）
$env:JAVA_HOME = '<JDK 21 路径>'
$env:ANDROID_HOME = '<Android SDK 路径>'
# 或把 sdk.dir=... 写进 android/local.properties（已忽略）
pnpm android:build
```

`pnpm android:build` 会依次执行：`pnpm build` → `cap sync android` → `gradlew assembleDebug --console=plain` → 把 APK 复制到 `output/novel-harness-v<version>-<时间>.apk` 与 `output/novel-harness-latest.apk`，末尾打印大小与 SHA256。本机缓存目录可用 `GRADLE_USER_HOME` 指定；离线构建加 `GRADLE_OFFLINE=1`。`output/` 在 `.gitignore` 中。

- 工程：Capacitor 7.6.9（为匹配本机缓存固定，不升 8），appId `com.novelharness.app`，Android 12 真机实测。
- 手机竖屏锁定：`android/app/src/main/AndroidManifest.xml` 的 `MainActivity` 声明 `android:screenOrientation="portrait"`；系统请求横屏时仍保持竖屏。
- Android 原生流桥在首块前把 HTTP 错误作为 `emitError("HTTP <status>：...")` 抛回，以参与首包前重试；不把错误 JSON 当 SSE。
- `MainActivity` 强制 edge-to-edge 并注入 `window.__novelHost.getInsets()`；首屏 insets 回调早于页面脚本注册时，页面加载后主动拉取，不会出现状态栏/导航栏遮挡。
- `src/platform/polyfills.ts` 为旧 WebView 补 `AbortSignal.any` / `throwIfAborted`。
- 当前真机验证使用的 debug APK 未做 release 签名。

## Windows 桌面版打包

```powershell
pnpm desktop:pack
```

脚本会先 `pnpm build`、把 `dist/` 与 `electron/` 放进临时最小运行目录，再用 `@electron/packager`（asar）生成 `output/desktop/Novel Harness/`，最后打成 `output/novel-harness-v<version>-win64.zip`。分发包**免安装**：解压后运行 `Novel Harness\Novel Harness.exe` 即可。为减少下载失败，脚本优先使用本机 `node_modules/electron/dist` 打出的本地 Electron zip 缓存（`output/.electron-cache/`）；首次构建需要本机已经 `pnpm install`。当前只构建 Windows x64；没有代码签名，别人首次打开时 SmartScreen 可能提示，点「更多信息 → 仍要运行」即可。桌面端数据保存在 `%APPDATA%\Novel Harness`，与浏览器/PWA 的站点数据互不相通。

- 应用图标由 `scripts/generate-icons.py` 生成（陶土渐变底 + 奶油衬线 N + 金色短横），同时产出 `build/icon.ico`、`build/icon.png` 与 Android `mipmap-*/ic_launcher*.png`。

## 数据与隐私

- 全部数据在本机 IndexedDB：库名 `novel-harness`（**v7**，stores：`sessions`、`works`、`messages`、`documents`、`settings`、`modelCatalog`、`attachments`、`entities`、`foreshadows`、`skills`）。`settings` store 保存旧 `model`、`preferences`；`modelCatalog` 保存连接、模型、思考强度和当前选中对；消息 metadata 保存每轮用量与显式 Skill 调用的 `displayText`/`invokedSkill`；`sessions` 额外保存 `goal`、`planMode`、`planReview`、`todos`；`attachments` 按会话索引保存上传的文本附件（正文只在本机，列表只返回元数据）；`entities` / `foreshadows` 按作品索引保存设定卡与伏笔看板；`skills` 是全局通用 Skill 库（`Skill { id, name, title, description, content, enabled, builtin, modes, createdAt, updatedAt }`，`name` 即 `/命令`，`modes` 为多选 `SessionMode[]`）。无服务端、无账号、无云同步。
- v1→v2 自动迁移：旧的每会话工作区变成可复用作品记录，文档 id 不变。
- v2→v3：新增 `modelCatalog`；旧的扁平模型设置按连接+模型迁移（未改动的默认设置会得到带 DeepSeek 快捷模型的连接）。
- v3→v4：新增 `attachments` store；新字段均为可选，旧会话/旧消息无需迁移即可读取。删除会话会级联删除其消息与附件，不删除作品文档。
- v4→v6：新增 `entities`、`foreshadows`（按作品索引，删除作品级联删除）与旧 `styleSkills`。
- **v6→v7（本轮）**：新增 `skills` store 并把旧 `styleSkills` 记录迁入（保留作者编辑/导入内容、启停、id/name；旧内置文风补 `modes: [short,long]`，旧自定义样段补四模式）；旧 `styleSkills` store 留在库中但不再读写。启动 `seedBuiltinSkills` **只补建缺失预设**，不再覆盖作者编辑过的内置 Skill。
- API Key 明文存在本机 settings 中；不写日志、不进作品导出；共享设备/公共电脑请勿保存敏感 Key。
- 删除会话只删聊天记录，不删除作品/文档；作品删除在作品菜单中对非当前绑定作品开放，删除前二次确认，作品资料永久删除而引用它的会话解绑并保留聊天记录。

## 测试

```bash
pnpm typecheck
pnpm test       # 143 个用例（以实际输出为准）
pnpm build
```

测试覆盖：路径安全/字数/故事上下文/历史裁剪；内存与 IndexedDB 仓储（会话、作品、文档解耦、删除语义、模型目录与偏好持久化、设置归一化）；模型目录（11 个快捷模板、连接/模型分层与回退、旧设置迁移、空 Key 的未配置判定、思考强度归一）；模型服务（自定义头与 Authorization 优先级、`/models` 解析与排序、测试连接、404 回退 chat、401 不掩盖、原生桥 HTTP 错误映射）；agent 流式回复、工具写章、401、历史回放、取消、自动重试与原生桥；作品新建与切换；稳定上下文布局、自动/手动压缩、消息尾部上下文与作者原文顺序、作品要求/文风注入与截断、压缩摘要约束账本；通用思考强度枚举/协议映射/实际请求体；用量遥测/估算兜底/格式化；会话亲和与自定义头覆盖；Android 返回层级；消息复制（含显式 Skill 调用时复制 `displayText` 而非内联正文）、剪贴板回退、写章标题剥离；`/goal`、`/plan`、todo、附件、子智能体、只读工具集与并行报告、goal/plan/todo/附件持久化与删除级联；设定卡/伏笔校验、索引与摘要裁剪、`get_story_context`、模式矩阵、`resolve_foreshadow` 真实工具循环、计划模式/未绑定拒绝、v6→v7 Skills 迁移与内存/IndexedDB 持久化及 `deleteWork` 级联。

本轮新增测试：`SessionMode` 枚举与 `normalizeSkillModes` 多选规范化；`validateSkillInput`（命令/保留系统命令/重名/标题/说明/正文/modes 至少一项/编辑自身）；预置播种不覆盖作者编辑、导入通用 Skill JSON/旧样本 JSON/frontmatter Markdown/旧分片 Markdown；目录/工具 `load_skill` 与 `bible/style`/模式过滤；`/` 菜单 `/<command>` token、按命令/标题/模式过滤与停用排除、`parseSkillInvocation` 排除系统命令、`resolveSkillInvocation`/拒绝文案、`buildSkillInvocationPrompt` 内联 `<skill_content>` 与请求；轻量 Markdown 编辑器选区变换（粗体/标题/列表/引用/代码/链接/分隔线）；导出标题 `resolveExportTitle` 取文章/作品标题而非会话标题、txt/md/json/docx OOXML/ZIP/CRC-32/文件名/MIME。

## 验证状态（如实）

已用本地 mock OpenAI 兼容网关完成：

- **Electron 桌面真窗口**（CDP 驱动）：新建并绑定《长夜行》→ 发送写章请求 → `write_chapter` 工具步骤/思考/最终回复 → 「已保存到作品」→ 作品面板显示并编辑文档；`/compact` 显示压缩提示；注入 503 触发首包前自动重试并显示重试状态与重试次数 metadata；错误卡片「重试这一步」成功且用户气泡不重复；模型设置迁移旧配置、测试连接（70 ms / 3 个模型）、拉取并添加模型、9 个快捷厂商模板、新建第二个连接并保存、切回旧连接后刷新仍保持；输入框与设置弹层均无误。
- **本轮设置/参数/用量（桌面 Electron + 本地 mock）**：「模型与连接 / 参数」两 Tab 生效；单模型思考强度选「高」保存后刷新保持，下一轮真实请求体带 `reasoning_effort=high`（mock 日志可核）；参数校验（单轮步骤 1.5 → 提示必须整数且不关闭弹层）、保存并刷新后自动压缩/阈值/窗口/步骤/重试值保持；未配置 DeepSeek（无 Key）时显示简短提醒，点发送打开设置并保留草稿，点提醒/配置自定义模型后提醒消失；用量条显示 `1 轮 2 步 · 速度 … tok/s · 用量 1.8k tok · 命中率 56.3% · 上下文 1%`（与 mock 回传 usage 一致；mock 的 TPS 为本地瞬时速度，只验证计算链路）。
- **会话亲和（本轮自动化验证）**：通过真实 AI SDK `streamText` + 注入 fetch 验证四类平台的出站请求：OpenCode Console/Go 带 `x-opencode-session`（同一会话多轮保持一致）、OpenRouter 带 `x-session-id`、xAI 带 `x-grok-conv-id`、OpenAI 官方 body 带 `prompt_cache_key`；普通网关与 DeepSeek 不附加；自定义 `X-OpenCode-Session` 大小写不敏感覆盖自动值且思考强度映射仍生效；agent 两轮与压缩摘要请求复用 `session.id`，testModelConnection 的 `/models`→chat 回退共用同一一次性亲和键。**未用真实 OpenCode/OpenRouter/xAI/OpenAI 账号端点做线上 smoke**，实际缓存命中仍需真实账号观测。
- **Android 真机 Lenovo L71091（Android 12，targetSdk 35）**：同 mock 经 `adb reverse` 验证—新建并绑定《雨夜行》→ 写第一章 → 产物直达条/作品面板；`/compact` 提交给 mock 并显示压缩提示；注入 503 后原生桥首包前报错、自动重试成功并显示「自动重试 1 次」；手动重试成功且不重复用户消息。模型设置中「测试连接」经原生桥成功（42 ms / 3 个模型），添加 `mock-writer` 并保存后刷新/冷启动保持；新 edge-to-edge 布局下状态栏/导航栏图标清晰、内容避让，侧栏/设置弹层均在安全区内；切到真实 LatinIME 键盘（insets=303 CSS px）时输入区上移到键盘上方，设置弹层（高 441 CSS px）仍完整显示在键盘上方；360×800 欢迎页 2×2 且输入区常驻。
- **Android 真机验证（参数/用量/键盘轮次）**：安装该轮 APK 后，设置齿轮 SVG、设置 Tab、单列参数卡、模型思考强度「高」保存并生效（mock 日志 `effort=high`）；手机上发消息后用量条显示 `8 轮 8 步 · 用量 2k tok · 上下文 1%`，输入框清空后高度回到单行；真实 LatinIME 键盘弹起时（keyboard=303/263 CSS px）输入区、紧凑用量条均在键盘上方（用量条底 489 / 键盘顶 497）且设置弹层缩到 481px、底部按钮仍可见；未配置 DeepSeek 时出现 `还没有配置模型 | 去配置`（166×27px），点提醒进入设置并切回已配置模型后提醒消失；安全区 top=36 / bottom=40 保持。
- **Android 返回键（本轮真机逐项验证）**：安装本版 APK（Lenovo L71091 / Android 12）；模式菜单展开时按返回只收起菜单；侧栏展开时按返回只收起侧栏；作品面板打开时按返回只收起面板；设置内先展开重试次数下拉，按返回第一次只收起下拉（设置仍在），第二次才关闭设置；均停留在 `MainActivity` 未退出。真实 LatinIME 键盘弹起（keyboard=303）时按返回先收起键盘（keyboard=0）且应用仍在主页面。主页面第一次按返回出现 Toast「再按一次返回退出」且应用保持前台；等待超过 2 秒后再按一次仍只提示不退出；紧接着再按一次回到系统桌面（`finishAndRemoveTask`，任务从最近使用中移除）。
- **消息复制（本轮真实验证）**：Electron 真窗口中悬停/聚焦显隐正常；用真实鼠标点击助手消息「复制」，`Get-Clipboard` 读到的内容与最终回复逐字一致（不含执行过程/工具步骤/状态），点击用户消息「复制」读到用户原文；按钮显示「已复制」并在稍后恢复。Android 真机（Lenovo L71091，解锁并前台）安装本版 APK 后点按用户消息复制，再聚焦输入框并发送 `KEYCODE_PASTE`，输入框得到原文；点按助手消息复制后粘贴，只得到最终回复文本（不含思考、工具与状态提示）；按钮均显示「已复制」，手机 58×32 复制按钮常驻可见。
- **提示词/上下文契约（本轮自动化验证）**：单元测试捕获真实 AI SDK 请求体，确认 system 含优先级与保存契约；本轮动态块在作者原文之前且含 `<workspace_context>` / `<work_requirements>` / `<current_task>`，`bible/requirements.md` 与 `bible/style.md` 被注入并截断；压缩提示含四节约束账本；`write_chapter` 开头重复的 Markdown/章节/标题行会被去掉，其余正文逐字保留。**这些改动的真实模型质量收益尚未验证**（当前仍无真实厂商凭据）。
- **DSH 式长任务（本轮验证）**：
  - **自动化（当前 19 个文件 / 143 个用例，以 `pnpm test` 实际输出为准）**：在既有 goal/plan/todo/附件/子智能体用例之外，包含 `knowledge.test.ts`、`story-tools.test.ts`、`knowledge-persistence.test.ts` 与 `slash-export.test.ts`：捕获真实 AI SDK 请求体确认设定/伏笔工具与模式裁剪、目录只含元数据直到 `load_skill` 被调用、`get_story_context` 含设定与伏笔摘要、IndexedDB v7 作品隔离/级联删除/v6→v7 迁移，以及通用 Skills/编辑器/`/<命令>`/四格式导出。
  - **Electron 真窗口**：新会话 `/goal 连续写完…` → mock 日志 `goalRound=true` → 模型 `update_goal(complete)` → 任务条「目标 · 已完成 1/256 轮」、会话标题取目标摘要；`/goal` 查看、`/goal clear` 生效。`/plan <任务>`（mock 日志 `plan=true`）→ 显示计划待审阅卡；填写意见点「继续规划」会在计划模式内再提交一份计划；「批准并执行」后计划卡消失、任务条清除，approval 轮日志 `plan=false`；`/plan` 与 `/plan off` 可切换模式且不产生模型请求。`TODO_TEST` 驱动 `todo_write` 后输入区上方显示任务清单 1/3（含待办/进行中/已完成样式）。选 `sample-attachment.md` 后出现待发送 chip，发送后用户气泡显示附件 chip（126 字），模型请求体带 `<attachments>`。
  - **Android 真机 Lenovo L71091（Android 12，解锁并前台）**：安装候选 APK 后 `/goal` 自动续行到 completed 并显示「1/256 轮」；`/plan` 计划审阅卡 336×304 CSS px，位于输入区上方、无横向溢出，composer/用量条均在视口内；`TODO_TEST` 后任务清单块 336×116、composer/用量条完整可见；点回形针真实打开系统 DocumentsUI，进入「下载」选择 `sample-attachment.md` 后回到应用出现待发 chip，发送后用户气泡显示 `sample-attachment.md / 126 字`，mock 请求确认带附件索引（`attach=true`）。该轮最终构建（SHA256 `e17cf8f1228cad0e152ff97d9767e96c63d8b0ac1c29b7f5d59a712053340bd9`）覆盖安装后再次冒烟：TODO 清单、`/plan` 与 `/plan off` 正常。
  - **限制**：子智能体仅用假模型自动化覆盖独立工具循环/并行报告，未在真机上从主模型触发；Goal/Plan/附件在真实厂商模型上的稳定性与拆书质量尚未验证。
- **前两轮验证记录（故事知识/文风 Skills/书籍页；本轮已把文风 Skills 演进为通用 Skills，见下一节）**：
  - **Electron 真窗口（本地 mock）**：在已绑定《长夜行》的会话触发 `BIBLE_TEST`，模型通过工具链依次保存人物（林青/别名阿青）、地点（井边）、物品（账册）、势力（赵虎一伙）与一条待回收伏笔（第 1 章）；下一轮真实请求体确认上下文同时带上 `entities=true foreshadows=true styleCatalog=true`。打开书籍面板：Tab 显示 `文档 1 / 设定实体 4 / 伏笔 1`；点「人物」筛选只剩林青，点卡片展开别名、硬约束/当前状态全文与 id；点伏笔 Tab 并展开条目；随后 `RESOLVE_TEST` 经 `list_foreshadows`→`resolve_foreshadow` 回收（回收第 2 章），「已回收 1」筛选与展开显示回收说明。
  - **文风 Skills（Electron + Android 真机）**：设置为三个 Tab（`模型与连接 / 参数 / 文风 Skills`），启动自动有 6 个启用的预设 Skill（末日废土 `apocalypse`、种田经营 `farming`、修仙问道 `cultivation`、古龙风 `gulong`、悬疑冷峻 `suspense`、都市烟火 `slice-of-life`）；Electron 导入 `style-import.md` 生成 2 个自定义 Skill（`style-1rq8qo`、`style-rb0qn0`），Android 真机用回形针/系统 DocumentsUI 真实选择同一文件导入成功，界面提示「已导入 2 个自定义文风 Skill」。发送 `STYLE_TEST` 时 mock 日志首请求 `styleCatalog=true loadedSkill=false`（只有目录），模型调用 `load_style_skill(gulong)` 后第二请求 `loadedSkill=true`，最终回复带「已按需加载文风 Skill（古龙风）」；Electron 与 Android 均验证。**未用真实模型验证预设文风的质量效果**。
  - **Android 真机（Lenovo L71091，Android 12，解锁并前台）**：书籍面板 `BOOKS / 书籍 / 雨夜行` 三个 Tab 真实 `adb tap` 切到「设定实体 4」；类别 chip 显示 全部 4 / 人物 1 / 地点 1 / 势力 1 / 物品 1 / 力量体系 0 / 其他 0；真实点按「人物」只剩林青，再点实体卡片展开详情，无横向溢出（360×360 CSS 视口）；升级后旧设定与伏笔仍保留。设置第三 Tab「文风 Skills」三 Tab 等宽无溢出；预设 6 个与导入后 2 个自定义 Skill 显示正常。该轮最终构建为 2119 版。
  - **限制**：设定卡当前只读展示（模型经工具写入，书籍页暂不支持手工新建/编辑/删除）；伏笔看板只支持模型记录/回收与页面筛选展示；预设文风内容为原创指引，未做真实模型 A/B 质量评测。
- **交互修复（2026-12-17 第二轮历史记录，Electron + Android 真机；`/skill` 写法在第三轮已改为 `/<命令>`）**：
  - **`/` 菜单与文风 Skill 选择**：Electron 输入 `/` 弹出 8 命令 + 8 已启用 Skill（6 预设 + 2 导入），↑/↓ 加 Enter 选中、输入 `/skill` 过滤点选「古龙风」填入 `/skill gulong `并自动聚焦；补上请求后发送，mock 轨迹出现 1 个工具步骤并回「已按需加载文风 Skill（古龙风）」。Android 输入 `/` 面板 336×250 CSS px、无横向溢出；真实点按 `/skill` 过滤后的「古龙风」和发送按钮，同样完成 `load_style_skill` 并按需回复；停用 Skill 不在菜单中、未知名称/停用名称与 `/skill` 缺参有回执且保留草稿（自动化验证）。
  - **说明浮层 `?` 与 Markdown 预览**：Electron 的设置（模型/参数/文风 Skills）与书籍实体/伏笔工具栏不再显示 `.field__hint` / `.style-library__hint` / `.knowledge-board__intro` 段落，全部改为 22px（手机 24px）`?` SVG 按钮；真实点按（Android 设置文风页）弹出说明浮层在 360×800 视口内（48..348 × 227..413），点外部关闭。文档编辑可切「预览 Markdown / 返回编辑」，书籍实体详情与文风 Skill 指引默认 Markdown 预览并可切「看原文」（Electron 与 Android 真机均验证 `硬约束`/`当前状态` 渲染为标题+列表，Android 文档预览 336px 全宽）。
  - **导出下拉四格式**：Electron 与 Android 菜单均为 `导出 txt / 导出 md / 导出 docx / 导出 json` 并带扩展名；Electron 用脚本捕获下载 Blob 验证四种文件名/字节/魔数（txt 文本、md `#`、docx `PK\x03\x04`、json 可解析）。Android 真机真实点按导出：系统 Downloads 实际保存 `雨夜行.docx`（4941 B，python-docx 成功打开 19 段、标题加粗）、`雨夜行.txt`（926 B）、`雨夜行.md`（894 B）、`雨夜行.json`（1199 B，title/exportedAt/documents），逐个弹「已导出到：…」；导出的 docx 已拉回校验，测试文件随后清理。测试导出的 `长夜行` 样张也由 python-docx 验证。**Electron 桌面端通过浏览器下载对话框保存（CDP 只验证到 Blob 生成，未自动点原生保存对话框）**。
  - **手机竖屏锁定与文档移动布局**：Android 真机把系统 `user_rotation` 设为 1（横屏请求）后 WebView 仍为 `360×800`、`screen.orientation.type=portrait-primary`、`ROTATION_0`，测试后恢复系统原值；最终 APK 保留竖屏锁定。书籍文档 Tab 在手机上改为顶部横向文档条 + 全宽编辑/预览（列表 360×82、编辑器 360×534、预览 336px，无横向溢出），解决此前后 128px 窄栏挤压和按钮裁切。
  - **最终 APK**：`output/novel-harness-v0.1.0-20261217-2203.apk`（`output/novel-harness-latest.apk` 同文件），SHA256 `6316bce82197051552a94ae0833d5a112e0074a9549b8605bf3f9ce9c91270db`；已安装到 Lenovo L71091 真机并复验文档预览布局。
- **通用 Skills、模式多选、轻量 Md 编辑器与导出标题（2026-12-17 第三轮，Electron + Android 真机）**：
  - **数据库迁移**：Electron 既有 v6 库（6 内置文风 + 2 旧样段自定义 `style-1rq8qo/style-rb0qn0`）打开后自动升 v7；设置 →「Skills」仍为 8 个启用，6 个内置补为 `[短篇, 长篇]`，旧自定义样段补为四模式；名称/正文/启停均保留。Android 覆盖安装同样迁移 8 个。
  - **Skills 设置与轻量 Markdown 编辑器（Electron）**：三 Tab 为 `模型与连接 / 参数 / Skills`；列表显示 `/命令`（如 `/gulong`）、预设/自定义、适用模式 badges、编辑铅笔与自定义删除；「新建 Skill」打开编辑器（命令/标题/适用说明、适用模式多选 chips、启用开关、格式工具条 7 项、Markdown 文本区与实时预览）。验证选择首行点「标题」将 `脑洞扩写` 转为 `## 脑洞扩写` 且右侧预览为 `<h2>`；新建 `idea-jam`（仅选「脑洞」）保存成功；保留命令 `/goal` 被编辑器内联拒绝「/goal 是系统命令，请换一个 Skill 命令」且不关闭；导入 frontmatter Markdown `.scratch/skills-import.md` 新增 `大纲体检 /outline-check [框架,长篇]`；编辑 `outline-check` 追加「脑洞」并保存成功；测试 Skill 随后删除。
  - **`/<command>` 调用（Electron + Android 真机）**：Electron `/` 菜单 8 系统命令 + 10 Skills 全部以 `/xxx` 展示（`/gulong`、`/outline-check` 等），不存在 `/skill xxx` token；发送 `/gulong 写一段雨夜长街，用短句和留白。` 后用户气泡/复制文本为简洁 `/gulong …`，mock 请求 `skillsCatalog=true loadedSkill=true`，助手直接回「已按 /gulong 直接加载 Skill（古龙风）…」（无额外工具步骤）。切到「脑洞」模式后目录只剩勾选脑洞/适用该模式的自定义 Skill，内置 `/gulong` 被隐藏；发送 `/gulong …` 返回「仅适用于：短篇、长篇。当前模式可用：…」并保留草稿；选 `/idea-jam` 直接加载成功；恢复「通用」。Android 真机真实点按 `/` 菜单中的 `/gulong` 并发送同样直接加载；切「框架」后真实点按 `/outline-check` 并发送成功，mock 日志 `loadedSkill=true`。
  - **Android 真机 Skills 与编辑器**：Lenovo L71091 安装最终 APK 后设置 →「Skills」显示 8 个 Skill 及 `/命令`、模式 badges；点「新建 Skill」编辑器单列布局（字段 288px、无横向溢出 360/360、开关恢复标准 37×22px），通过系统 DocumentsUI 真实选择 `skills-import.md` 导入「大纲体检 /outline-check [框架,长篇]」，进入编辑追加「短篇」并保存成功，随后删除测试 Skill（恢复 8 个）；导入文件/测试 Skill 已清理。
  - **导出标题修复**：绑定《长夜行》的会话标题仍为「写第一章，林青被赵虎克扣口粮，标题叫《一只碗》。」；Electron 书籍「导出 ▾ → 导出 txt」捕获下载文件名 **`长夜行.txt`**（作品/文章标题，不是会话标题）。Android 绑定《雨夜行》，真实点按导出 txt 弹「已导出到：/storage/emulated/0/Download/雨夜行.txt」，拉回内容首行 `《雨夜行》`（非会话标题），测试文件已删；设备上原先会话标题命名的旧导出文件未动。单元测试覆盖 `resolveExportTitle('长夜行', docs)='长夜行'`、空作品标题回退首篇文档标题、无文档回退「未命名作品」。
  - **最终 APK**：`output/novel-harness-v0.1.0-20261217-2256.apk`（`latest.apk` 同文件），SHA256 `42dba050a9e80b59f6f4a593a769ed5c3365a69ce571882646b2905c03d897f4`；已安装真机验证。
- **未验证**：真实 DeepSeek/OpenAI/Claude/Gemini 端点与真实 Key（本会话没有可用凭据）；真实模型下的工具调用稳定性、真实上下文缓存命中与计费。若你有可用网关，可在设置里填入后按同样的写章流程做首次真实 smoke。

## 已知未做 / 后续

- 真实模型 smoke、真实网关兼容性/输出质量验证；用量条已实现按会话的 token/缓存/TPS/上下文实时展示，尚无跨会话历史统计图表；
- DSH 式长任务的简化项：goal 无独立 evaluator/token 预算（只有轮数上限，失败/中断置 paused）；plan 没有多会话持久 artifact 侧栏（计划存 session.planReview 与消息工具参数）；todo 无定时提醒；subagent 是同步、单层、只读、共用当前模型，无后台子会话/跨会话消息，子智能体 token 不计入底部用量条；附件仅支持文本类文件（无 PDF/DOCX/图片 OCR），最多 5 个/单文件 4MB 且 100 万字、暂不能单独删除已发送附件；暂无真实模型下的拆书/长任务质量评测；
- 设定/伏笔与 Skills 简化项：设定卡是自由 Markdown 详情而非旧项目结构化字段/关系图/时间线；伏笔无自动抽取/结算/提醒；书籍页设定/伏笔只读（无手工 CRUD/搜索/分页）；Skills 为全局库、**用 `modes` 多选控制适用模式**（所有启用+适用当前模式的进入目录；通用 `null` 全部启用可用）；`/xxx` 一次显式加载一个 Skill 并把其正文内联进当条 user 消息（最多 16k 字，无法一次组合多个 `/xxx`；没有 DSH 的 `/name args` 参数语法、外部目录 watcher/热更新、Skill 版本管理或按 Skill 独立模型）；frontmatter 只解析简单 `key: value` 与 `modes` 列表（不支持嵌套 YAML）；预设与自定义都可编辑正文/模式/标题/命令（预设不可删除、无「恢复默认」按钮；修改内置命令会改名，由作者自行管理）；暂无真实模型下不同 Skill 的触发准确性/流程收益评测；
- 作品重命名/删除 UI（仓储已有）、作品导入/合并、zip 导出（当前书籍导出整本 txt/md/docx/json，无单篇导出与 zip）；DOCX 为最小 OOXML（标题/粗体/段落/列表，无图片、页眉页脚或复杂 Word 样式）；Electron 导出走浏览器下载对话框，未做原生另存为桥；竖屏锁定对所有 Android 屏幕尺寸生效（平板同样锁定竖屏）；说明浮层仅覆盖设置/Skills/书籍说明，空状态、占位符与预设文案仍直接显示；
- 多设备同步、云同步、登录；提示词/插件市场；向量检索的跨会话/跨作品统一检索、重排或混合检索权重优化；设定/伏笔/长期记忆目前不进入向量索引（仅章节正文片段、章节摘要与设定卡）；
- MCP 暂只支持 Streamable HTTP（远程或本机 HTTP 服务），不支持 stdio 本地命令（command）与旧版 HTTP+SSE 传输；未做 MCP resources/prompts/sampling、每服务器独立超时或自动重连/重试（会话失效时需下一轮重连）；工具列表每轮开始时发现，服务器离线时该轮不提供其工具；
- 模型用途分工（例如写作/摘要分别指定不同模型，目前只区分连接与当前模型）；思考强度按具体模型能力裁剪选项（当前统一枚举 + 网关映射，超出模型支持范围时由网关报错）；远端模型列表缓存；各厂商原生协议（Anthropic/Responses 等，目前统一 OpenAI 兼容 `/models` + `/chat/completions`）；
- 会话亲和目前覆盖 OpenCode Console/Go、OpenRouter、xAI Chat Completions、OpenAI 官方；未知/自建网关不自动注入（可手动填自定义请求头）；Anthropic 等原生协议的显式 `cache_control` 缓存尚未接入；
- 质量闸、章节契约、自动审校/重写、候选审批队列、后台自动摘要任务——按产品边界明确不做；
- 多会话并发 / 后台运行（2026-12-25）的简化与限制：不设并发上限、不排队；同一会话运行中不能插话或追加消息，也不能跨会话发消息；运行状态、未读、goal arming、文档观察表只在内存，刷新或重开即清；进程被杀后要手动点「继续」，不自动续跑；同作品并行写用“本轮先读 + updatedAt 条件写”，无整本作品锁；后台续跑只做 Android（iOS / 网页不做），前台服务用 `specialUse` 类型（Android 15 真机未验证）；国产 ROM 强杀不保证存活；短篇在 `stories/` 时 `/review` 只能回复问题清单，不能写结构化批注（批注工具只接受 `chapters/NNN-*.md`）；提示词句长改动只有单元测试契约，真实模型质量收益未做 A/B。- 自动压缩阈值为字符粗估（可在参数 Tab 配置 16k–400k），不是精确 tokenizer 计数；底部上下文占用优先用模型上报，无 usage 的历史消息用「0.6 token/字符」粗估并标 `≈`。

## 文档

- [`docs/product.md`](docs/product.md)：当前产品规格、工具、重试、压缩与界面验收。
- [`docs/architecture.md`](docs/architecture.md)：代码结构、数据模型、AI SDK 链路、缓存布局、重试/压缩、思考强度与用量遥测、平台桥。
- [`docs/research.md`](docs/research.md)：DSH/星月写作调研、旧项目教训、思考强度与连接参考。
