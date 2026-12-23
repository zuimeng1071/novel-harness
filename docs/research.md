# 调研：写作专用 Harness 应该长什么样

> 目的：为 `novel-harness` 新项目定范围。旧仓库只作经验参考；不沿用旧质量闸、契约和自动改写路线。

## 1. DeepSeek Harness（DSH）给我们的启发

DSH 的核心不是一个写作页面，而是一套 **agent harness**：

- 会话是主要入口：独立会话、可新建、持久化、可切换；
- 模型循环：流式输出、工具调用、多步迭代、取消、错误恢复；
- 工具与技能按需装配；解耦成 `ctx` 服务，能力是可插拔的，而不是把业务塞进循环；
- 会话日志是事实源，模型看到的内容能从日志重建；
- 客户端只负责显示与输入，桌面/Web 只是外壳。

对小说写作工具的启发：**写作模式是一次会话的初始技能；生成出来的作品是工具写入工作区的文件/文档。** 不要在核心循环里写死“必须先有卷纲”“必须质检通过才能保存”。

DSH 的插件生态已有小说工作台类插件（如把书库、人物、大纲、正文做成侧栏分区）。它们证明“小说 + harness”有需求，但多数在做一个比聊天更重的工作台。新项目反过来：**聊天/envelope 是主体，书库只是可查看、可编辑的结果区**。

来源：本地 DSH 文档 `docs/architecture.zh.md`、`README.zh.md`（`E:\Projects\deepseek-harness`，MIT）；社区示例 `lyjsyyds/dsh-novel-studio`、`EastChilde/dsh-novel-forge`（只作形态参考，不复制代码）。

## 2. 星月写作公开能力拆解

星月写作对自己的定位是网文/剧本创作者的 AI 增效工具，官网公开宣传的模块包括：

- 正文：AI 写作、续写、扩写润色；
- 故事：书名/简介/大纲/细纲生成、黄金开篇、金手指、人名/人设生成；
- 分析：AI 拆书（拆解热门作品结构、人物、节奏）；
- 创作前：脑洞生成、创意/提示词库；
- 基础设施：多模型、长篇一致性/记忆、素材与作品管理。

第三方评测和社区讨论反复提到：它的实际价值是**提示词资产 + 一体化工作流 + 多模型接入**，不是自动写出可发布成稿。公开材料提到作者仍需手撸大纲、检查改写；盲目批量生成也引发过平台下架争议。

新项目不复制其闭源提示词/界面，而是抽成四种创作技能：

| 模式 | 用户目标 | 主要产出 |
|---|---|---|
| 脑洞 | 从零找可写的点子 | 多个方向明显不同的脑洞卡（钩子、冲突、主角欲望、差异点） |
| 框架 | 把一个想法搭成能写的书 | 一句话卖点、简介、世界/人物、冲突线、卷/章骨架 |
| 长篇 | 持续写一部长篇 | 大纲/章纲/设定/正文文档，按章续写或修改 |
| 短篇 | 一次写完整短篇 | 完整短篇（按用户要求可先给结构再写），重翻转/结尾 |

辅助工具（按需调用，不属于每章必经流程）：人物/世界观设定、拆书/风格样本、书名简介、续写扩写润色、一致性检查、摘要/连续性记忆、导出。它们只产出建议或文档，不自动否决、改写或重试正文。

来源：官网 <https://xingyuexiezuo.com/>、百度百科词条「星月写作」、社区公开教程整理；均为公开信息，功能细节以实际产品为准。

## 3. 对旧项目的教训

旧项目证明了跨端、流式、候选采纳、真机落库、长篇记忆都能做，但把“模型写得不够好”都当成工程问题：不断加章节契约、质量词表、阈值、模型审校和自动重写。结果是一次 15 章回归里 119 次模型调用只有 16 次在写正文，全绿成稿仍被作者认为 AI 味重。规则的上限不是文笔。

新项目不重复这些：

- 不设章节契约、质量评分、固定爽点节拍、AI 味词表与自动重写；
- 不设目标/收件箱/任务/制品/事件一套持久任务运行时；
- 不在核心做多智能体编排、候选事务和复杂审批；
- 摘要、设定记忆、文风样本、拆书是辅助；由模型/作者按需调用，写入普通文档；
- 模型输出好坏主要靠模型选择、技能提示词、上下文和作者修改，不靠事后测词频。

## 4. 结论

做一个 **chat-first 的小说写作 harness**：

1. **PC + Android 同一套界面/核心**：先做一个响应式 Web 应用，Electron 与 Capacitor 只做薄壳；避免两套渲染层。
2. **只做四个会话技能**：脑洞、框架、短篇、长篇。
3. **核心循环薄**：一个 OpenAI 兼容客户端 + 流式 + 工具调用循环 + 会话/工作区存储。
4. **工具少而通用**：作品文档读写/列举；写章；按需记忆摘要；其余用技能提示词表达。
5. **一致性/文风辅助有明确入口但不挡路**：文风样本进入工作区文档，写章上下文可带；连续性由设定/摘要文档与按需审读支持；没有自动重写。
6. **数据可带走**：所有内容存本地（IndexedDB），支持导出为 Markdown/JSON 文件；不把内容锁在数据库里。

---

## 5. 温度参数：2026-12 调研与决定

**决定：新项目从设置 UI 和模型请求里彻底移除 `temperature`（也不发送 `top_p` 等采样参数），使用模型默认值。** 旧版本存在 IndexedDB 里的 `temperature` 字段会被忽略；自定义请求头仍保留，供特殊网关使用。

理由与证据（模型厂商文档在 2025–2026 的方向）：

1. **DeepSeek 思考模式**：官方《思考模式》文档说明思考模式下 `temperature` 等采样参数不起作用（请求仍可带但被忽略）；同时新的 Chat Completions 请求体以 `thinking`、`reasoning_effort`、`max_tokens` 为主。用户很可能通过 OpenAI 兼容网关接到处于思考模式的 DeepSeek。来源：<https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/>、<https://api-docs.deepseek.com/zh-cn/api/create-chat-completion/>。
2. **OpenAI 推理模型**：o 系列及启用推理的 GPT-5 系模型不接受任意 `temperature`（只支持默认值，或在推理开启时直接忽略/返回 400）；官方推理指南把调参重点放在 `reasoning_effort` / 输出预算，而不是采样温度。来源：<https://platform.openai.com/docs/guides/reasoning>。第三方适配实践（2026-06、2026-09 的 issue/ADR）也记录了“给推理模型传自定义 temperature 导致 400”，说明一个全局默认 0.8 会直接破坏网关兼容性。
3. **Anthropic 新模型**：Claude 新模型的迁移指南明确建议省略 `temperature`、`top_p`、`top_k`，通过提示词/思考强度引导行为；继续发送这些参数可能被拒绝或被忽略。来源：<https://platform.claude.com/docs/zh-TW/models/opus-5-5/migration-guide#3>。
4. **Gemini 2.5 系列**：仍接受 0–2 的 temperature，但参数默认值是 1.0（Google Cloud 模型文档）；没有针对“写小说”必须调到 0.8 的证据。来源：<https://docs.cloud.google.com/gemini/platform/models/gemini/2-5-flash?hl=en>。
5. **产品判断**：一个通用 OpenAI 兼容写作 harness 面对不同模型/网关/是否思考模式，无法用单一温度值给出普适最佳；错误值会成为兼容性故障源。大多数作者也不需要采样滑杆；保留它只会增加误配和“看似可调、实际无效”的噪音。

因此实现：`ModelSettings` 删除 `temperature`；`runAgentTurn`/`compactSessionContext` 不传温度；设置界面不展示采样参数，也不再解释未提供的参数；相关测试断言请求体不含 `temperature`。若未来需要某供应商特有的采样参数，应在确认目标模型支持后做成显式高级能力，而不是恢复全局滑杆。

---

## 6. 模型连接设置参考（2026-12）

参考 DSH 及同类 agent harness 的模型配置形态：**连接（服务商/网关 + 凭据）与模型（具体模型 ID）分层**，而不是一个全局 `baseUrl + apiKey + model` 扁平表单；配置新连接时从内置厂商预设开始，保存后可以测试连通性并从网关拉取模型列表，最后在会话/任务里选用哪个连接下的哪个模型。

本项目的落地（限定为 OpenAI 兼容协议）：

- `ModelConnection`（名称、厂商模板、Base URL、API Key、自定义请求头）下挂多个 `ModelProfile`；`ModelCatalog.activeConnectionId / activeModelId` 标记当前聊天使用的模型；可同时保存多条连接并切换。
- 快捷模板（11 个）：DeepSeek 官方、OpenAI 官方、OpenRouter、OpenCode Console、OpenCode Go、硅基流动、阿里云百炼、智谱 BigModel、Ollama 本地、LM Studio 本地、自定义网关；模板只预填地址与示例模型，不含密钥。OpenCode 两个模板分别对应 `/inference/openai/v1` 与 `/inference/go/openai/v1`。
- 新连接可「测试连接」：`/models` 无生成成本；404/405/501 且已有模型名时才用极短 chat 请求回退验证；401/403/429/网络错误直接显示原因。
- 「获取模型列表」读取 `/models`，结果可搜索，点击添加并切换；也支持手动增删模型、显示/隐藏 Key、删除连接。
- 设置入口参考 DSH 用齿轮 SVG；设置弹层分「模型与连接 / 参数 / 文风 Skills」三个 Tab（第二轮加入文风 Skills 与 `?` 说明图标）。参数 Tab 放真实生效的自动压缩开关/阈值、上下文窗口、单轮最大步骤、自动重试次数；未配置模型或 Key 时只在输入区上方给一条可点击的「还没有配置模型 · 去配置」快捷提醒，不写长说明。
- 思考强度参考 DSH 的通用档位（默认跟随模型 / off / minimal / low / medium / high / xhigh / max），挂在每个模型条目上；本项目没有远端模型能力目录，因此展示统一超集，请求前按网关协议折叠映射（DeepSeek 官方用 `thinking.type` + `reasoning_effort`，其他 OpenAI 兼容用 `reasoning_effort`；`default` 完全不发）。
- 底部用量条参考 DSH：从 AI SDK steps usage 聚合当前会话的轮、步、TPS、总 token、缓存命中率与上下文占用；桌面显示全量，手机收成轮/步/用量/上下文；缓存字段兼容 OpenAI `prompt_tokens_details.cached_tokens`、DeepSeek `prompt_cache_hit_tokens` 等。当前仅会话级展示，跨会话统计图表尚未做。
- 会话亲和参考各平台 prompt-cache 文档（OpenCode Console/Go `x-opencode-session`；OpenRouter `x-session-id`；xAI Chat Completions `x-grok-conv-id`；OpenAI Chat Completions body `prompt_cache_key`）。同一会话的工具步骤、后续轮次、压缩摘要共用会话键；超长 id 哈希到 64 字符内；自定义头覆盖自动值；DeepSeek/Gemini/自建中转不附加字段。OpenCode Go 要求每个请求携带该头，测试连接/模型列表用一次性键。
- 旧版扁平设置自动迁移；当前 UI 仍只有一个“当前使用”槽位，尚未做按用途（写作/摘要/压缩）分别指定模型的 DSH 式条目分工；该能力列在 README 的后续项。

---

## 7. 文本质量、指令遵从与消息复制（2026-12-17）

本轮先做了一轮一手来源调研（另见本地笔记 `.scratch/research-quality-copy.md`，不入库），结论：

1. **不加旧项目式质量闸/词表/每章固定多轮自动改写**。审查与改写的收益有条件且增加调用（例如 Self-Refine 在 7 个任务上平均约 +20 个百分点，但最多约 9 次调用、未测整章长篇；无外部反馈的内在自我纠错在推理上可能退化——<https://arxiv.org/abs/2303.17651>、<https://arxiv.org/abs/2310.01798>）。中文网文语境也缺少“词表→质量提升”的对照证据。
2. **先改提示词与上下文，不增加模型调用**：显式指令优先级；同一规则的唯一 owner（基础提示/技能提示/工具描述不重复冲突）；每轮末尾的短任务卡（静态 system 保持稳定以不破坏前缀缓存）；长历史与文档资料在前、作者本轮原文最后（长上下文建议与 lost-in-the-middle：<https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices>、<https://arxiv.org/abs/2307.03172>）。OpenAI 的指令层级与 GPT-5 提示指南也强调明确优先级、停止条件、简短清楚和显式输出契约（<https://openai.com/index/the-instruction-hierarchy/>、<https://github.com/openai/openai-cookbook/blob/main/examples/gpt-5/gpt-5_prompting_guide.ipynb>）。
3. **写作质量的关键输入**：结构化计划 + 故事状态注入（Re3 人类评审整体情节连贯 +14 个百分点、贴合初始前提 +20 个百分点：<https://aclanthology.org/2022.emnlp-main.296/>）；作者认可的风格样例 few-shot 比抽象形容词可靠（<https://arxiv.org/abs/2509.14543>）；长度要明确目标并用真实字数核对（目前工具返回 `countChars`）；更强的模型与合适的 reasoning effort 是上限（无“推理越强文采越好”的通用结论，应按任务盲测）。
4. **不做全局温度**：DeepSeek 思考模式忽略 `temperature`/penalty（<https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/>），新一代模型也各自限制采样参数；项目继续默认不发送。
5. **质量要能度量**：冻结一组真实作者任务，硬约束用代码校验（字数、必须出现/禁止项、是否落库、改稿是否只改指定处），质量用盲测成对比较（换序、控制长度、允许平局）；LLM 判官有位置/冗长/自我偏好偏差（<https://arxiv.org/abs/2306.05685>、<https://arxiv.org/abs/2404.04475>）。当前无真实厂商凭据，真实模型收益仍未验证。

据此本轮落地的低风险项：

- 基础提示写明指令优先级「作者本轮明确要求/纠正 > 作品写作要求与已确认设定 > 当前技能默认 > 模型习惯」和正文输出契约；技能提示整理冲突（短篇不再让模型“把正文再展示给作者看”，统一为保存成功后只给简短确认）。
- `buildTurnContext` 增加可选的 `<work_requirements>`（`bible/requirements.md` ≤2,000 字、`bible/style.md` ≤1,600 字）与 `<current_task>`；动态块放在作者原文之前，作者原文仍是最后一条消息。`bible/requirements.md`、`bible/style.md` 可在作品面板编辑（新建文档弹窗已给出示例路径）。
- 压缩摘要改为【剧情与人物】【已确认的设定与决定】【作者写作要求与禁止项】【未完成事项】四节约束账本；system 中注明摘要不是新指令、与作者本轮冲突以本轮为准。
- `write_chapter` 去掉正文开头重复的章节标题（Markdown 标题、「第 N 章…」或与标题匹配的短标题行），其余正文逐字保留；聊天只回简短确认，不再重复整章。写新章前先 `get_story_context`，写完更新 `memory/continuity.md` 与按需 `memory/summary-NNN.md`。
- 消息复制：每条 user/assistant 消息下方「复制」；复制用户原文或助手最终 `text` 部件（Markdown 源码），排除推理、工具、状态提示；桌面悬停/聚焦显示，手机常驻；`navigator.clipboard.writeText` 被拒/不可用时退回隐藏 textarea + `execCommand('copy')`（Electron 45 渲染进程已移除 `clipboard` 模块，官方建议用 `navigator.clipboard`；Chromium 2023 起允许 Android WebView 在用户手势下 async 写入：<https://chromium.googlesource.com/chromium/src/+/1c68b3c5be460478836d5693bf6528f16f07b3f2>）。
- 后续（未做）：章节工作包自动组装、作者触发的「按清单改一次」、可选深思写作/plan→draft→审阅提案、按用途分配模型与 effort、真实模型小样本盲测。质量词表硬闸与默认自动重写继续保持不做。

---

## 8. DSH 式 `/goal`、`/plan`、todo、子智能体与附件（2026-12-17）

目标是让 Novel Harness 从“单轮聊天 + 文件工具”走向**小说特化的长任务 harness**。参考的是当前已安装的 DeepSeek Harness（ASAR 内 `@deepseek-ai/dsh-*` 包的 README.zh.md 与源码约定，不复制其运行时）：

- **goal**（`dsh-goal` / `dsh-command-goal` / `dsh-goal-round-driver` / `dsh-tool-goal`）：每会话至多一个持久完成目标（active/paused/blocked/complete + revision 乐观校验），`/goal` 创建/查看/暂停/恢复/清除/编辑；续行授权（armed）是进程本地的，重载后 active 目标不自动继续，需作者 `/goal resume`；驱动器只在 agent 空闲、无剩余工作、目标 active 且 armed 时排入一个 `<goal_round>`；模型只能凭可验证证据 complete、同一阻塞连续至少 3 轮才 blocked；`create/edit/pause/resume` 仅作者直接轮次，自动轮次仅 complete/blocked。
- **plan mode**（`dsh-plan-mode` / `dsh-client-ui-plan`）：`/plan` 进入、`/plan <message>` 连同任务发送、`/plan off` 退出；计划模式通过 system policy 引导只探索设计，用 `exit_plan_mode` 提交 Markdown 计划（# 标题开头）并等作者审阅；批准后退出模式继续执行，保留意见可继续规划；DSH 是软约束 + 沙箱/审批，没有硬拒绝工具。
- **todo**（`dsh-tool-todo`）：整表替换任务清单，条目只有 content/status；本会话唯一，UI 与投影共享。
- **subagent**（`dsh-tool-subagent` / `dsh-subagent`）：`subagent` 把独立任务交给独立上下文的子级，子级名称、完成通知、可继续执行；本机实现支持显式只读工具集、并行启动、深度上限；适合把独立可并行的调研/审阅/拆书拆出去，主 agent 保留写入与决策权。
- **附件**（`dsh-attachment` / `dsh-client-ui-attachment`）：用户上传的文件是本地存储物；模型上下文只给句柄/元数据，需要内容再经工具读取，避免把大文件直接灌入 prompt；正文内容作为不可信资料而非指令。

### 小说场景下的取舍

- **保留 DSH 的状态机与安全语义**：goal 单会话唯一、revision CAS、armed 进程本地、自动轮次只能 complete/blocked 且至少 3 轮才能 blocked；`/plan off` 与 `/goal` 控制词精确匹配；计划审批权归作者。
- **为写作减重**：
  - goal 的取消/失败简化为 paused（不做 DSH 的独立持久化策略代码）；无独立完成判定器/evaluator、无 token/费用预算，只保留 256 轮默认上限（可设 1–1000）；goal 状态只放易变 turn context，不进稳定 system，以保前缀缓存。
  - plan 模式除提示词外，主写作工具（新建/切换作品、写文档、写章节）在计划模式下直接返回「无法执行：…」——DSH 的软约束依赖沙箱/审批，本项目没有那套审批沙箱，所以用工具级硬拒绝兑现“批准前不写作品”；`exit_plan_mode` 计划原文放 `session.planReview` 与输入区上方的审阅卡，不做侧栏 artifact 标签页。
  - todo 只保留整表覆盖、最多 30 项、同时最多 1 个 in-progress；不实现 DSH 的 todo reminder 投影/间隔提醒（后续可在模型长任务中复用 `todo_write` 提示）。
  - subagent 做成**同步、单层、只读、角色化**：4 个小说角色（拆书分析 / 连续性审稿 / 文风分析 / 资料研究）、最多 4 个并行任务、每个 6 步、每份报告 12k 字上限；结果作为主工具结果返回，主模型审核后再写入作品。不做 DSH 的异步子会话生命周期、完成通知、跨会话消息、独立子 preset/模型路由或递归委派（深度 1）。子智能体 token 暂不计入底部用量条（已列限制）。
  - 附件只接受文本类文件（txt/md/markdown/json/csv/html/log 等），无 PDF/DOCX/OCR；单文件 ≤4MB 且 ≤1M 字、每条消息 ≤5 个；附件正文存本机会话表（v4），每轮上下文只给索引与字数，模型用 `read_attachment(offset, limit)` 分片按需读取（默认 24k、最大 50k 字），子智能体同样可读；为拆书提供“上传参考样章 → 索引 → 子智能体拆解 → 主模型整理写入作品”的通路。后续若要支持 PDF/DOCX/图片，建议在平台侧或依赖里做文本抽取后仍存为文本附件，并保持只读/资料隔离。
- **验证重点**：纯函数测试 goal 状态机/命令解析、plan/todo/附件校验；agent 工具测试 goal 创建+get/complete 的 revision、自动轮次权限拒绝、todo 注入、附件索引与分段读取、计划模式禁写与计划评审、子智能体独立只读循环与并行报告；IndexedDB v4 持久化与删除级联；Electron 真窗与 Android 真机验证 UI 路径（`/goal` 自动续行完成、`/plan` 审阅/反馈/批准、附件选择与发送、todo 条、任务条布局）。

## 9. 设定 / 伏笔 / 文风 Skills 调研与决策（2026-12-17 第二轮）

### 9.1 联网调研要点（外部资料）

- **Story Bible / Codex：索引 + 按需读取 + 可追溯状态**
  - [Novelcrafter Codex](https://www.novelcrafter.com/features/codex)：人物、地点、物品、设定按分类条目保存；强调名称/别名/昵称自动提及与一键跳到条目、自定义分类与灵活字段、以及「Progressions」按时间线记录角色状态变化（避免用静态笔记写动态故事）。
  - [Sudowrite Worldbuilding](https://feedback.sudowrite.com/help/articles/0051483-worldbuilding) / [Story Bible Template](https://sudowrite.com/blog/story-bible-template/)：Story Bible 分人物、世界、设定、大纲等层，写作时只取相关上下文；条目是给模型的写作上下文，不是长篇设定倾倒。
  - [long-novel-writer 记忆协议](https://github.com/jiaw-Zh/long-novel-writer/blob/main/references/memory-protocol.md)：每个实体档案包含「正典摘要 / 硬约束 / 关键节点 / 当前状态」；写某章只按本章 outline 命中的角色、地点、道具、伏笔加载相关实体，配合只追加的 canon ledger 与 `known_by` 视角知识边界。
  - [chinese-longnovel-skill (MyNovel)](https://github.com/xiaofeng-928/chinese-longnovel-skill)：面向长篇中文网文的分层上下文、状态回证、伏笔追踪与回收、一致性审查；强调不要把整本书粗暴塞进上下文，而要区分已发生事实与计划。
  - **取舍**：旧项目的 `story_entity / story_fact / story_relation / story_hook` 关系图与七类字段迁移成本高，本版简化为作品级 `WorkEntity {kind,name,aliases,summary,details}` + 每轮紧凑索引 `<story_entities>`（不含 details）+ `get_entity` 按需读取 + `get_story_context` 摘要；`details` 用自由 Markdown 承载硬约束/当前状态/变化（对应「正典摘要 / 当前状态」），不建关系表/时间线/自动抽取。

### 9.2 伏笔（简化）

- [MyNovel](https://github.com/xiaofeng-928/chinese-longnovel-skill)与[记忆协议](https://github.com/jiaw-Zh/long-novel-writer/blob/main/references/memory-protocol.md)都把伏笔/因果债当作长期账本：记录埋设证据与应回收点、在写前读取未回收项、回收要有正文证据；旧项目 `foreshadow-board.ts` 用 `STALE_AFTER_CHAPTERS=5` 标「久未回收」，区分 BURIED / RETRIEVED，并有回收说明。
- **本版取舍**：`Foreshadow {content, plantedChapter, status: open|resolved, resolvedChapter, resolution}`；每轮只注入 open 项，按 `最新已保存章 - 埋设章 >= 5` 标久未回收；`save_foreshadow` 仅在正文埋下后登记，`resolve_foreshadow` 必须有回收说明（可在正文兑现后调用），不提前揭晓；不做自动抽取、自动结算、定时提醒或质量闸。

### 9.3 文风：从自动注入样段改为按需加载「文风 Skills」（第二轮历史；第三轮已泛化为通用 Skills，见第 11 节）

- **few-shot / 风格样例的最佳实践**：Alibaba Cloud 的[Prompt 样例库](https://www.alibabacloud.com/help/zh/model-studio/prompt-sample-optimization/)与 [Statsig 的 few-shot 指南](https://www.statsig.com/perspectives/fewshotpromptingguide)都指出相关示例能稳定风格、格式与行为，但应精选少量、与任务相关，避免挤占上下文；旧项目 `style-library.ts` 也采用「最多 3 条 / 1200 字 + 相关性排序 + 只供语感不要照抄」的限制。
- **用户决定**：原方案的全局文风库样本（自动挑 3 条塞入上下文）改为 **DSH 式文风 Skills**：一种文风一个 Skill；设置页「文风 Skills」管理预设与自定义。参考已安装 DSH 的 `dsh-skill` / `dsh-tool-skill` / `dsh-skill-filesystem` 文档：会话自动发布持久目录（name + description，不含正文），模型先看目录，在需要时调用 `skill` 精确加载，工具返回规范 `<skill_content>` 正文并留在工具历史；用户也可 `/name` 显式调用（本版未实现后者）。
- **本版映射**：`StyleSkill {name,title,description,content,enabled,builtin}` 存入全局 `styleSkills`（IndexedDB v6）。`short / long / 通用` 每轮在 turn context 自动带 `<available_style_skills>` 启用目录（不自动带正文）；模型按需调用 `load_style_skill(name)` 获取 `<skill_content>` 完整指引（通常 1 个、最多 2 个）；`idea / framework` 不提供也不注入。`seedBuiltinStyleSkills` 在启动时补齐/同步 6 个预设并保留启停。导入支持完整 Skill JSON、旧 `samples` JSON 与 Markdown/TXT 样段；旧样段每条自动包装成带「只参考语感、不要照抄」说明的自定义 Skill。

### 9.4 预设文风 Skills 的来源与定位

预设采用「题材气质 + 可操作写作惯例」，均为原创指引与原创短示例，不复制任何小说原文；不是强制模板或评分器。

| Skill | 名称 | 核心风格抓手（调研来源 → 设计） |
|---|---|---|
| `apocalypse` | 末日废土 | Cormac McCarthy《The Road》书评强调 stripped-down urgency、残酷意象与具体求生（[NYT 书评](http://www.nytimes.com/2006/09/25/books/25masl.html)）→ 冷硬克制、环境/资源约束、具体实物、微小希望、避免廉价血浆 |
| `farming` | 种田经营 | 网文种田流总结的积累成就感、烟火气、慢中带快、金手指围绕经营（[B 站写作思路汇总](https://www.bilibili.com/opus/1160555126091415559)、[webnovel-writer 种田模板](https://github.com/lingfengqaq/webnovel-writer/blob/e5b6a4b3798224dd2e78c806b6923abb3924dd56/webnovel-writer/templates/genres/%E7%A7%8D%E7%94%B0.md)）→ 可见积累、工序细节、日常回收、经营型金手指 |
| `cultivation` | 修仙问道 | [古典仙侠](https://book.qq.com/baike/3dyr9wrwxdfe1)的古典范式/法度/文化土壤讨论与旧项目修炼体系教训 → 稳定境界与代价、古典简炼与仪式感、宗门秩序、资源因果、斗法层次、禁现代梗与境界通胀 |
| `gulong` | 古龙风 | [孔庆东《古龙的语言迷宫》](http://epaper.gmw.cn/zhdsb/html/2025-12/03/nw.D110000zhdsb_20251203_1-03.htm)、[罗立群《古龙对武侠小说的创新与贡献》](http://mp.weixin.qq.com/s?__biz=Mzk0MjcwNzI2MQ==&mid=2247485335&idx=1&sn=beebc5c3a0b3bd291bf582f482835026)所述：短句/断行/留白、诗化意象、电影感分镜、机锋对话、打斗留白与宿命寂寞 → 原创示例，明确不照搬原句/人物/专名 |
| `suspense` | 悬疑冷峻 | 悬疑作家我会修空调访谈：气氛由外向内分层、让日常先正常再出现不对劲、公平伏笔与连点成面（[中国作家网](https://www.chinawriter.com.cn/n1/2022/0901/c441011-32517558.html)）→ 受限视角/信息差、可回看线索、具体异常细节、避免万能反转 |
| `slice-of-life` | 都市烟火 | 日常治愈/市井生活类写作共识（与旧项目「烟火气、小人物奋斗」教训一致）→ 生活质感、自然对话与停顿、克制不煽情、普通人尊严、小行动推动成长 |

**第二轮时仍待定的点（第三轮已决策）**：预设可在线编辑（保留不可删）、新增轻量 Markdown Skill 编辑器、显式 `/<命令>` 调用（直接内联正文）、Skill 适用模式多选（枚举集中在 `session-mode.ts`）；是否保留「自动注入少量样段」目前不做（仍按需/显式加载），真实模型下不同 Skill 的触发准确性/收益仍需作者提供网关做 A/B。

## 10. 交互与导出修复（2026-12-17 第二轮历史记录；`/skill` 写法在第三轮已改为 `/<命令>`，见第 11 节）

这一轮针对作者实测后反馈的四类缺陷与导出优化，没有引入新依赖：

- **输入 `/` 菜单与可加载 Skills**：采用输入法补全常见模式——以 `/` 开头且未输入空格时展示 listbox，命令与启用 Skill 同屏，支持前缀/中文标题过滤、↑↓/Enter/Tab/Esc 与触控点选；手机列表内部滚动并保留 ≥44px 触控行高。选择文风 Skill 不直接把正文塞进用户消息，而是填入 `/skill <name> `，由客户端转为「请先调用 `load_style_skill(name=…)`」的明确指令，保持 DSH 式按需加载与可审计的工具历史；停用/未知/缺参保留草稿并回执。未采用把 Style Skill 自动提升为 system 指令，避免绕过目录/加载语义。
- **解释文案收进 `?` SVG 图标**：属于渐进披露（progressive disclosure）设计：核心操作保持清爽，帮助文本与图标关联、点击即显、外部点击/Esc 关闭；浮层用 portal + fixed 防被设置弹层或面板裁切，并阻止 `<label>` 激活输入焦点。扫读路径不再被大段提示打断；尚未放入浮层的预设描述、空状态与占位符仍承担即时应答/引导职责。
- **可选 Markdown 预览**：原文编辑保留 Markdown 源码，阅读时用 marked + DOMPurify 渲染并可切回原文；实体详情/文风指引默认渲染（此前只显示 `#`/`-` 源码），文档默认编辑以不改变写作输入习惯。渲染只读展示、不改变落库内容。
- **导出下拉**：从两个直出按钮统一为格式菜单（TXT / Markdown / DOCX / JSON）。DOCX 采用最小 OOXML + 手写 store ZIP（标准 CRC-32），避免为单一格式引入打包依赖；已用 python-docx 打开验证结构/中文/粗体标题。限制是复杂排版（表格、图片、页眉页脚）尚未实现，适合纯小说正文导出；Word/LibreOffice 本机未做 GUI 实测。Electron 走浏览器下载（原生保存对话框），Android 走既有 `FileSaveBridge` 原生 MediaStore 写入系统下载目录并提示路径，四格式已在 Android 真机落盘验证。
- **手机竖屏锁定**：直接在 AndroidManifest 为 `MainActivity` 声明 `screenOrientation="portrait"`，无需额外 JS 调用；真机为横屏请求后仍保持 `360×800`。这是整应用（含所有 Android 屏幕尺寸）锁定，未做平板自适配/按设备切换。同时修复了手机文档 Tab 原 128px 左列挤压编辑区的问题，改成上方横向文档条 + 下方全宽编辑/预览。

**后续待定**：DOCX 是否需模板/样式、表格与封面；是否将平板从竖屏锁定改回自适应；说明浮层是否继续覆盖预设描述/空状态；`/skill` 是否支持用户自定义显式别名或 `/name` 直接加载。

## 11. 第三轮调研与决策：通用 Skills、多选适用模式、轻量 Markdown 编辑器与 `/<命令>`（2026-12-17）

### 11.1 需求与 DSH 交互纠正

- 作者要求把文风库进一步抽象为 **Skills（不止文风，可导入）**、**可多选适用模式**、**轻量级 md 编辑器**，并修复「导出标题应为文章标题而不是会话标题」。
- 作者随后纠正：`/命令` 设计应与 DSH 一致——**触发命令是 Skill 自己的 `/<name>`**（如 `/gulong`、`/outline-check`），而不是客户端再造 `/skill <name>` 这种非 DSH 语法。本版据此删除 `/skill <name> [请求]` 的转换路径，仅保留旧写法的迁移回执。
- **显式调用语义**：作者发送 `/<命令> [请求]` 表示「我已明确要求加载此 Skill」，客户端直接校验并取得正文，以 `<skill_content>` 内联进本轮作者消息，再附请求；不让模型先做一轮 `load_skill` 工具调用（省一步、避免模型把显式命令又当普通文本）。模型仍可自主通过始终可用的 `load_skill(name)` 加载目录中契合的 Skill（工具历史保留）。界面不展示长篇正文：消息 metadata `displayText` 只存 `/命令 请求`，供气泡/复制/自动标题使用，完整正文仍在 user 消息正文里供模型与审计。
- **适用模式**：`SessionMode` 枚举唯一放在 `src/core/session-mode.ts`（常量对象 + 同名 union 类型，避免 TS 关键字 enum 与字符串字面量摩擦），保存 `idea/framework/short/long` 与中文标签/规范化函数；`Skill.modes: SessionMode[]` 多选。规则：`enabled && (会话 mode === null || modes.includes(mode))` 才进入每轮目录、`/` 菜单和显式调用；通用会话 `mode===null` 可用全部启用 Skill。内置文风预设默认 `[short,long]`（保留第二轮「脑洞/框架不自动注入文风」的策略），作者可在编辑器改；自定义 Skill 可勾选任意模式（如仅脑洞的 idea-jam、只用于框架/长篇的 outline-check）。`knowledgeAccessForMode` 不再管 style 权限，仅保留设定/伏笔工具裁剪；`load_skill` 工具始终存在以支持加载适用于任意模式的通用 Skill。
- **条目泛化**：`StyleSkill` 更名 `Skill`（保留类型别名）；IndexedDB v7 `skills` store，从 v6 旧 `styleSkills` 迁移保留编辑内容/启停/id/name，旧内置补 `[short,long]`、旧自定义样段补四模式；`seedBuiltinSkills` 改为只补缺失预设，**不覆盖作者编辑过的内置 Skill**（使编辑器可编辑预设有意义）。目录标签 `<available_skills>`、工具 `load_skill`、渲染通用边界（「按其中的方法、流程与约束完成当前任务」），而不再只限文风语感。

### 11.2 导入与编辑器

- **可导入格式**：新通用 Skill JSON（`{skills:[…]}`/数组，支持 `modes`、`enabled`，`modes` 缺省四模式）；旧 `{samples:[…]}` JSON 与无 frontmatter 的 Markdown `---` 分片继续兼容为自定义文风样段 Skill（`[short,long]`，正文带不要照抄提示）；新增带 YAML frontmatter 的 Markdown/TXT 作为**单个通用 Skill**（简单 `key: value`：`name/command/title/description/modes/enabled`）。基于零新增依赖与安全边界，不引入完整 YAML 解析器/嵌套 frontmatter；名称走统一 slug + 保留命令/重名后缀（最多 50）。
- **轻量 Markdown 编辑器**：沿用「原文 + 可选预览」思路；编辑器采用原生 textarea + 纯函数格式变换（粗体、标题、列表、引用、代码、链接、分隔线，返回新选区）+ 右侧/下方 marked+DOMPurify 实时预览。未引入 ProseMirror/TipTap/CodeMirror 等重型富文本依赖：需求是轻量指令包编辑而非所见即所得排版，维持纯文本可迁移、可测试、移动端不卡。移动端 ≤820px 时字段、正文、预览均单列堆叠；桌面正文/预览两列。校验失败在对应字段就地 `role=alert`，不关闭、不丢草稿；保存保留原 id/createdAt/builtin（预设可编辑、仅自定义可删）。本轮实测捕获并修复了 `.skill-editor__field input` 样式污染 checkbox 开关宽高的问题（用 `:not([type='checkbox'])` 排除）。
- **预设定位**：6 个内置文风预设保持原创指引与示例、可编辑/启停/不可删；可导入或新建任意非文风流程（大纲体检、拆书、修订、去 AI 味、设定整理等），由 `modes` 控制出现时机；没有内置非文风预设，界面 `?` 说明与文档举出用途示例。

### 11.3 导出标题缺陷

- **问题**：会话自动标题（如「写第一章，林青被赵虎克扣口粮，标题叫《一只碗》。」）与作品/文章标题（《长夜行》/《雨夜行》）是两件事；导出文件名/内容标题若回退到会话标题，会得到长会话标题命名的文件。
- **修复**：`src/core/export.ts` 新增纯函数 `resolveExportTitle(workTitle, documents)`：作品/文章标题去空白非空优先 → 首篇文档标题 → 「未命名作品」，**不接收也不使用会话标题**；`WorkspacePanel` 不再依赖 `session` prop，所有 txt/md/docx/json 导出一律传入此标题作为文件名与内容标题。真机/真窗口与单测均覆盖「会话标题为长标题时导出仍为 `长夜行.txt` / `雨夜行.txt`」。

### 11.4 验证与后续

- 自动化：19 文件 / 143 用例通过；新增/更新 `SessionMode` 与多选 modes、`validateSkillInput`、frontmatter/JSON/兼容导入、seed 不覆盖编辑、v6→v7 迁移、目录模式过滤、`load_skill` 工具面、`/<命令>` 菜单/解析/拒绝/内联 prompt、`applyMarkdownEdit`、`resolveExportTitle`；`message-copy` 覆盖显式 Skill 复制简洁文本。
- 真窗口/真机：Electron 与 Lenovo L71091（Android 12）验证迁移、编辑器新建/编辑/校验/导入、模式切换过滤与拒绝保留草稿、显式 `/gulong` 与 `/outline-check` 直接加载、导出标题与文件清理；细节见 README「验证状态」。
- **仍待定/未验证**：真实模型对通用 Skill 指引（非文风流程）的遵循质量需真实网关 A/B；是否支持 Skill 参数（`/<name> args`）、每 Skill 指定模型/工具权限、版本与恢复默认、按作品覆盖、外部 Skill 目录热加载；是否需要在「脑洞/框架」默认启用内置文风预设（目前作者可在编辑器勾选）；Markdown 编辑器是否升级到语法高亮/预览滚动同步/图片上传；DOCX 模板化与单篇导出；完整 YAML frontmatter 解析。

## 12. 下一步优化调研：上下文管理闭环（2026-12-19）

基线：`fe954dc`（移除单轮步骤上限、上下文窗口跟模型走、按窗口百分比自动压缩）。本地实测 `pnpm test`：24 个测试文件 / 173 个用例全部通过。

**结论**：下一步最值得做的是把**上下文管理做成闭环**，而不是再加写作功能。上一轮只解决了「何时压缩」的配置（窗口 + 百分比）；「发多少（发送预算）」「循环中途超了怎么办（步级守卫）」「压缩有没有丢东西（保真）」三件事还没闭环，其中三处按现有代码就会在真实长任务里出问题。修完这层，再做真实模型评测基线与长篇记忆检索。

### 12.1 本地代码体检（按影响排序）

1. **窗口只影响触发，不影响真正送出的历史长度。** 自动压缩检查会按窗口读够历史（`src/core/agent.ts:240-276`），但真正送模型前仍是固定 `HISTORY_CHAR_BUDGET = 60_000` 字符（`src/core/history.ts:13`，`src/core/agent.ts:344`）；`existingVisible` 也按默认预算读（`src/core/agent.ts:279`）。按 0.6 token/字符算约 36k tokens：128K 的模型只用到约 28%，256K / 512K / 1M 开大窗口几乎不增加可用历史。反过来，8K / 12.8K 的小窗口在压缩未触发或压缩失败时仍可能收到 60k 字符（约 36k tokens），直接越窗。用户设的窗口应同时决定「触发压缩」和「最多送多少」，现在只做了前者。
2. **工具循环中途没有任何守卫。** 步骤上限删除后，`streamText` 一次调用跑到模型自然停（`src/core/agent.ts:385-397`，`stopWhen: isLoopFinished()`）；自动压缩只在本轮开始前做一次（`src/core/agent.ts:240-276`）。单轮里模型可以连续调很多次 `read_document`（每次最多 24,000 字符，`src/core/tools.ts:17`）或 `read_attachment`（每次最多 50,000 字符，`src/core/attachments.ts:8`），每一步的「工具调用 + 结果」都会追加进下一步的 messages。一轮写十章或读十几个文档，就会在轮内撞穿窗口，而下一轮开始前才压缩——已经晚了。
3. **大窗口下压缩会静默丢掉最早一段。** `buildCompactionPrompt` 只保留转录的最后 `COMPACT_TRANSCRIPT_MAX_CHARS = 80_000` 字符（`src/core/compaction.ts:28`、`106-121`），但被压的 `older` 可以远大于 80k 字符：默认 128K 窗口在 60% 触发时，总历史可达约 128k 字符，扣掉保留的最近 14k 后 `older` 约 114k，最早约 34k 字符没有进摘要；256K 约丢 160k；1M 约丢 90 万字符。随后 `contextCutoffMessageId` 仍然前移到整个 `older` 的最后一条（`src/core/compaction.ts:255-260`）——被转录截掉的那段既不在保留原文里，也不在新摘要里，从此退出模型上下文。窗口开得越大，丢得越多。
4. **小窗口压不到阈值以下。** `splitAutoCompaction` 永远保留最近至多 `AUTO_KEEP_RECENT_CHARS = 14_000` 字符（`src/core/compaction.ts:26`、`47-64`）。8K 窗口、默认 60% 的阈值是 4,800 tokens ≈ 8,000 字符，比必留的 14k 字符还小；压完仍超阈值，下一轮再压时 `older` 已为空，返回 `below-threshold`（`src/core/compaction.ts:221-222`）。12.8K 同理。保留量应与窗口成比例，而不是固定 14k。
5. **两套 token 口径。** 压缩判断与上下文占用估算用 `JSON.stringify(parts).length × 0.6`（`src/core/history.ts:26-41`、`src/core/context-config.ts:24`），把 reasoning、工具入参/结果和 JSON 标点一起算，且系数恒定；底部用量条则优先用模型上报的 usage。工具 JSON / 英文内容会被高估，中文正文按真实 tokenizer 可能是低估也可能是高估——没有一个模型经过校准。AI SDK 官方建议需要更紧的账时用真实 tokenizer 或 provider usage。
6. **摘要体积只有口头约束。** 提示词写「尽量控制在 1000 字以内」（`src/core/compaction.ts:36`），落库前没有长度校验或截断；而摘要是每轮都进 system 的（`src/core/prompts.ts:67-73`）。次要，但顺手应设上限。

另外：一切仍只在 mock 网关上验证过（见 README「验证状态（如实）」），60% 默认值、0.6 系数、80k 转录上限、14k 保留量都没有真实模型数据支撑。

### 12.2 外部一手调研

- **AI SDK 已提供步级上下文钩子。** 本地安装的 `ai@7.1.7` 里，`PrepareStepFunction` 在每一步模型调用前拿到将要发送的 `messages`，`PrepareStepResult.messages` 可以整体替换，且「changes carry forward to later steps」（`node_modules/ai/dist/index-DUjk1rMW.d.ts:3564-3662`）；`pruneMessages` 是内置清理工具，支持 `reasoning`、`toolCalls`（如保留最后 N 条消息内的工具调用）、`emptyMessages`（同文件 `8088-8096`）。官方配方《Compact Agent Context》直接演示：工具循环会累积消息，用 `prepareStep` 在步间返回新的 `messages` 来压缩，并提醒要更紧的核算就用真实 tokenizer 或 provider usage。[AI SDK: Compact Agent Context](https://ai-sdk.dev/resources/recipes/guides/agent-context-compaction)
- **v7 还自带一套压缩原语，优先复用而不是自己造。** `tokenUsage()`（取真实用量作阈值锚点）、`splitMessages`（按完整 tool-call/result 交换切分，支持 `keepRecentExchanges` / `maxRecentTokens`）、`mapToolResults`（只截旧工具结果，保持配对）、`createSummaryMessage` / `extractSummary`、`validateModelMessages`（本地 `node_modules/ai/dist/index-DUjk1rMW.d.ts:10806-11111`）。官方 Compaction 页给出了把它们串起来的推荐流程。[AI SDK: Compaction](https://ai-sdk.dev/docs/ai-sdk-core/compaction)
- **Anthropic 的官方做法可作设计参照（API 自身不适用于当前的 OpenAI 兼容链路）。** 服务端 compaction 在接近窗口（默认 150,000 tokens，触发下限 50,000）时自动摘要并继续当前响应，明确面向 chat 和「需要大量后续工具调用、可能超出窗口的任务」；它支持 `pause_after_compaction`，便于把要保留的最近消息插回去；触发压缩会让下一次请求 cache miss。[Amazon Bedrock: Compaction](https://docs.aws.amazon.com/bedrock/latest/userguide/claude-messages-compaction.html)。另一条是 context editing：`clear_tool_uses_20250919` 在超过阈值时按时间清除最旧的工具结果、换成占位文本，可用 `keep` / `clear_at_least` / `clear_tool_inputs` 控制保留多少、一次至少清多少；工具结果清除会使已缓存前缀失效，所以官方建议一次清够、让失效值得。[Anthropic: Context editing](https://platform.claude.com/docs/en/build-with-claude/context-editing)
- **OpenAI 的服务端压缩只在 Responses API 有。** 它用 `context_management: [{ type: 'compaction', compact_threshold }]` 在一次响应流里压缩续写，或走 `POST /responses/compact`；Chat Completions 没有这些服务端参数。本项目走的是 OpenAI 兼容 Chat Completions，所以预算、裁剪、摘要全都得在客户端做。[OpenAI: Compaction](https://developers.openai.com/api/docs/guides/compaction)
- **清历史与省缓存矛盾，要批量做。** DeepSeek 官方说明：只有两个请求「从第 0 个 token 开始的前缀相同」才命中硬盘缓存，中间开始的重复不算；usage 里可看 `prompt_cache_hit_tokens`。[DeepSeek API: 上下文硬盘缓存](https://api-docs.deepseek.com/zh-cn/news/news0802)。这与项目「稳定 system + 每轮末尾动态块」的缓存友好布局一致：步级清理不要在每一步都改 messages，只在越过水位时批量做，并在清理后观察缓存命中率。
- **更长 ≠ 更好。** Chroma 2025-07 对 18 个模型的研究：即使任务复杂度不变，输入越长表现越不稳定；在 LongMemEval 上，只给约 300 tokens 的相关片段（focused）显著优于约 113k tokens 的完整历史（full），跨模型家族一致。结论是主动减少无关上下文，而不是把窗口填满。[Chroma: Context Rot](https://www.trychroma.com/research/context-rot)。经典依据是 Lost in the Middle（TACL 2023）：关键信息在开头/结尾最好，在中间显著变差。[arXiv:2307.03172](https://arxiv.org/abs/2307.03172)
- **头部写作工具的上下文也是「挑」而不是「全塞」。** Novelcrafter 官方帮助页《How is Codex context added in Novelcrafter prompts?》给出的顺序：先加生成段落/消息里提到以及该段之前的正文，再加手动引用的条目、POV 条目、全局条目、已加入条目的关联子条目。[Novelcrafter Help](https://www.novelcrafter.com/help/faq/ai-and-prompting/codex-context-in-prompting)。它的 Codex 条目可设 Tracking 为「始终包含 / 默认在正文、选区或聊天里检测到时加入 / 从不」，还有记录条目随剧情变化的 Progressions。[Novelcrafter: Codex Tracking](https://www.novelcrafter.com/help/docs/codex/codex-tracking)、[Progressions](https://www.novelcrafter.com/help/docs/codex/progressions-codex-details)。Sudowrite 的 Story Bible 是项目级事实源，Draft 只读正文里**明确提到**的角色/世界观条目，而不是全量灌入。[Sudowrite Docs: What is Story Bible](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/what-is-story-bible/jmWepHcQdJetNrE991fjJC)。对照本项目：作品文档、设定卡、伏笔已经齐了，但模型只能靠索引 + 整篇 `read_document` 自己翻，没有「按当前场景挑相关条目 / 前情」的检索层。

### 12.3 建议的下一步（按优先级）

**P0：上下文管理闭环（建议现在做；改动集中在 `src/core/agent.ts`、`history.ts`、`compaction.ts`、`context-config.ts` + 测试）**

1. **统一预算源**：由当前模型窗口 × 阈值百分比推出「可发送历史字符预算」，扣除 system、工具定义、turnContext、输出预留，以及摘要调用自身要占的上限（compaction buffer）；`loadRecentVisibleMessages` / `trimMessagesForModel` 不再用固定 60k。验收：1M 窗口能真正多用历史，8K 窗口在估算口径下不越窗。
2. **步级守卫（`prepareStep`）**：每步模型调用前，用上一步 `steps[].usage.inputTokens`（或 `tokenUsage()`）作锚点（真实 prompt 大小），加上步间新增消息的估算；只在越水位时动手，顺序为先 `mapToolResults` / `pruneMessages` 清旧工具结果与推理（保留工具调用骨架或换成一行占位），仍超再用 `splitMessages`（按完整 tool-call/result 交换切）→ `createSummaryMessage` → `validateModelMessages` 做更早步的摘要。不要在每一步都改写历史（前缀缓存）。验收：假模型连续 N 步工具调用（每步读大文档）的 turn，请求的 prompt 始终 ≤ 窗口，工具调用/结果配对合法。
3. **压缩保真**：超过转录上限时对 `older` 分块滚动合并（先压最早块并并入上一份摘要，每块都保证真的进了摘要），或把转录上限与窗口成比例；`contextCutoffMessageId` 只前移到「确实已纳入摘要」的最后一条；`keepRecent` 改为按窗口比例（有上下限）；压缩后做不变量校验（估算 ≤ 阈值），不满足就返回失败并保持原样、不移动 cutoff，并停止继续重压（Claude Code 面对「压缩后立刻又满」的单个巨大输出就是这样停自动压缩并报错的，[Explore the context window](https://code.claude.com/docs/en/context-window)）。验收：128K / 1M 窗口压完不丢最早事实；8K 窗口压完回落到阈值内。
4. **口径统一**：底部占用、压缩触发、步级守卫共用「provider 上报的 inputTokens 锚点 + 本地增量估算」，或引入真实 tokenizer；`0.6 token/字符` 仅作无 usage 时的兜底；摘要输出设硬上限。
5. **先补评测再调参**：建议加一个小而硬的真实模型评测——连续写 5 章的长任务、读多文档、跨压缩轮追问前文约束（人物别名、禁写项、伏笔），记录越窗次数、压缩前后约束保留率、总 tokens / 缓存命中率、工具调用成功率。用任意一个真实 OpenAI 兼容网关跑 3 个模型，就能定 60% / 0.6 / 80k 这些默认值。没有这组数，它们都还是猜。

**P1：长篇记忆从「全量历史 + 索引」升级为「按需检索」**

- 加只读的 `search_work`（先关键词 / BM25 或按章节、实体名过滤即可，向量库不是第一步），命中章节正文、`memory/` 摘要、设定卡与伏笔，返回带路径与章节号的短片段；再补一个自动维护的「每章摘要 + 当前人物状态」账本（现在只在 system 里要求模型自己写 `memory/continuity.md`）。这对应 Chroma 的 focused-vs-full 结论与 Novelcrafter 的相关条目优先顺序。
- 设定卡升级为可回溯的状态时间线（谁在第几章变成什么样），伏笔支持自动抽取 / 提醒——这是现状「设定卡自由文本、伏笔只读展示」的自然下一步，也对应 Novelcrafter 的 Progressions 与 Sudowrite「按明确提及选入」的做法。

**P2：本地优先的数据安全**

- 整库备份 / 恢复（所有作品、会话、设置、Skills；密钥不入备份）。现在只有按作品的单向导出（txt / md / docx / json），IndexedDB 一旦被清或被卸载没有恢复路径；相比再加功能，这是更便宜的保险。

**不建议现在做**：向量检索 / 插件市场 / 多设备同步、更多厂商原生协议、DOCX 模板 / 封面、继续扩 `modes` / Skill 能力——在发送预算与步级守卫没闭环前，加功能只会让上下文越窗更快。

## 13. 续调研：小说写作与 harness 的优秀设计与证据（2026-12-23）

承接第 12 节（上下文管理闭环）。这次把两条线放在一起看：**小说产品如何组织长篇创作**（Novelcrafter、Sudowrite、Campfire、Plottr、Scrivener、蛙蛙写作、阅文作家助手、星月写作×Cola、AI 灵笔）与 **agent harness 如何保证长任务可靠**（Claude Code、OpenAI Codex、Cline、Aider、Anthropic 工程文章、本机 DSH 安装版 0.3.0-rc.4 的发布文档），再用论文/预印本校准哪些做法真有证据。基线仍是 `fe954dc`，工作区仅 `docs/research.md` 有改动。来源 URL 全部 2026-12-23 访问；页面自标日期晚于训练截止的照实记录。**事实（来源）与落点（推断）分开写**。

### 13.1 五条跨来源共识

1. **写长靠「分级制品 + 章纲契约」，不靠更大的窗口。** 头部工具都设 脑洞/简介→世界观→角色→总纲→卷纲→章纲（场景/Beat）→正文；星月写作把 150 章排成 10 章小循环 / 30 章大循环，每章绑定「核心内容 + 结尾钩子」；Re3、DOC 的受控实验显示层级大纲与修订提升连贯/大纲贴合，但过强控制可能压创意（13.4）。
2. **设定是「带位置/时间的状态」，不是静态卡片。** Novelcrafter Progressions 把新增/替换锚到稿件位置，只在该场景及之后可见；Campfire Arc 绑时间线事件；AI 灵笔在写前用记忆模板校验章纲、写后自动更新；Zep/Graphiti 用「事实何时为真 / 何时被学到」的双时间线建模记忆。
3. **上下文按需装配、可解释、可回溯。** Novelcrafter 有固定装配顺序与 Tracking；Sudowrite 有字数上限与丢弃顺序，并列出实际带入项；蛙蛙默认自动带核心信息，同时允许手动挂「参考剧情 / 关联角色 / 关联设定」；阅文「妙笔通鉴·问全书」按原文回答全书范围的设定/伏笔/线索问题；AI 灵笔长期记忆按模板分区，避免一次塞太杂。
4. **修订要有证据、可由作者接受、可回滚。** Sudowrite Feedback 产出带「观察 + 下一步」的批注，可 Apply/Accept 或 Dismiss；星月审稿以定稿前文 + 设定为事实基准，保留剧情/伏笔/章末钩子，字数锁原稿 97%–101%；AI 灵笔质检流水线「检查→精确修改→复检」最多自动重试 3 轮后降级手动；Scrivener/Claude Code 都有快照/回退机制。
5. **硬规则靠机制，不靠提示词。** Claude Code 文档明确 CLAUDE.md 是上下文而非强制配置，必须每次发生的规则要写 hooks；DSH 审批 fail-closed 且入日志；子代理上下文隔离、任务自包含、只读返回报告。多代理有增益证据，但成本/延迟显著上升，只适合可并行、自包含的子任务。

### 13.2 小说工具：值得借鉴的 15 个设计

**设定与状态**

1. **类型化条目 + 可扩展字段。** Novelcrafter Codex 支持文本、快捷事实、标签/下拉、条目引用；人物示例含身份、冲突、目标、声音；Sudowrite 人物卡有代词、群组、别名、性格、背景、外貌、对白风格且可改。来源：[NC Features/Codex](https://www.novelcrafter.com/features/codex)、[NC Character Details](https://www.novelcrafter.com/help/docs/codex/character-codex-details)、[SW Characters](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/characters/a7tdE1ZB8KvAwMD3Mopwpd)。落点：现有 `entities` 是 kind/name/aliases/summary/自由 Markdown details；下一步给常用 kind 可选「字段模板」，字段既给人看也给检索/校验用，不强推给所有题材。
2. **关系语义与「带入上下文」分离。** Novelcrafter Relations 是组织链接：提及父条目会带入子条目，但关系本身不写进提示词；Campfire Relationships 才是人物关系网。来源：[NC Relations](https://www.novelcrafter.com/help/docs/codex/codex-relations)、[Campfire Relationships](https://campfirewriting.com/learn/relationships-tutorial)。落点：实体关联（谁属于谁/谁并肩）与「关系可用于上下文」分开建模；别把关系名当 canon 注入。
3. **字段级 AI 可见性。** Novelcrafter 每条可选始终带入 / 检测到才带入（默认）/ 不带入等档位，单个 Detail 也可设为 Never Include，正文片段可对 AI 隐藏。来源：[NC Tracking](https://www.novelcrafter.com/help/docs/codex/codex-tracking)、[NC Hiding Information](https://www.novelcrafter.com/help/faq/write/hiding-information-from-ai)。落点：给设定卡/伏笔加「模型可见 vs 作者私注/剧透」；作者备忘可以存，但不能漏进提示词。
4. **状态变更锚定稿件位置（Progressions）。** Novelcrafter 把变化记成绑定到稿件位置的 addition 或 replacement：只在其所在场景及之后对 AI 可见，支持乱序写作；addition 保留旧信息，replacement 覆盖已错信息。来源：[NC Progressions/Additions](https://www.novelcrafter.com/help/docs/codex/progressions-additions)、[NC Cookbook: Tracking Evolving Heist Plans](https://www.novelcrafter.com/courses/codex-cookbook/tracking-evolving-heist-plans)。落点：人物卡不再直接覆写「当前状态」，而是记「第 N 章起：某某状态=…」的事件流，提供「截至本章」视图；这是第 12 节 P1 状态时间线的直接产品参照。
5. **剧情线视图（矩阵/泳道）。** Novelcrafter 支线是 Codex 条目，Matrix 可叠看 POV、支线、Progressions 的密度；Plottr 时间线可放主线/支线/角色弧并挂角色地点。来源：[NC Subplots](https://www.novelcrafter.com/help/docs/write/subplots)、[NC Planning with the Matrix](https://www.novelcrafter.com/help/docs/plan/planning-with-the-matrix)、[Plottr Timeline](https://docs.plottr.com/article/54-timeline-overview)。落点：给「每章哪些线在推进、哪条休眠」一个矩阵视图，而不是只列章节。

**上下文与记忆**

6. **确定性装配顺序 + 预算降级。** Novelcrafter 的顺序：当前 beat/聊天与 prior text 的提及 → 场景手动引用 → POV 条目 → 全局条目 → 已加入条目的关联子条目；Sudowrite 写入有字数上限、明确丢弃顺序，并显示实际带入哪些条目。来源：[NC Codex context in prompting](https://www.novelcrafter.com/help/faq/ai-and-prompting/codex-context-in-prompting)、[SW Chapter continuity](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/chapter-continuity/4KL8gFeLZQ6GSBjDWtSbV6)。落点：每轮生成一份 **context manifest**（带了哪些实体/伏笔/前情、各多少字、为何带入、被预算删了什么），并在设置或调试面板可见——正好补上第 12 节「发送预算」的可解释性。
7. **自动默认 + 手动 pin（参考剧情）。** 蛙蛙写作的续写正文自动同步目标读者、视角、题材、总纲、章纲、章末标题与最近上文；作者还能手动指定「参考剧情」（例如第 50 章要出场的配角，上次在第 10 章，就勾第 10 章）并关联角色/设定卡。来源：[蛙蛙写作：续写正文](https://wawawriter.com/notes/article/6ae82904034e9a8221b909f6)。落点：除自动索引，给 chat 一个显式「引用章节/实体/伏笔」的 pin（类似附件 chip），不依赖模型自己翻目录。
8. **全书级检索问答，答案落到原文。** 阅文作家助手 2025 年开放「妙笔通鉴·问全书」：理解千万字级作品、基于原文回答，覆盖查设定、找伏笔、算数值、理线索、挖角色、定大纲，并建议一次只问一个聚焦问题。来源：[阅文作家助手官方文章](https://m.write.qq.com/portal/article/detail?CAID=91435970443932901)。落点：`search_work` 返回「路径 + 章号 + 片段」，模型再按需 `read_document`；全书问答不带出处不采信。这也是第 12 节 P1 的直接依据。
9. **长期记忆按模板分区，写前校验、写后更新。** AI 灵笔有独立的「长期记忆/角色面板」：每章质检后自动更新角色面板字段与长期记忆条目（新人物、地点、事件转折、物品线索、状态变化），每条记忆带内容摘要、来源章节、创建时间，可手动补充/删除；其官方文章强调按物品清单、时间线、伏笔追踪等模板**分区存储**，一次只让 AI 记一类，写章前用记忆校验章纲（如「记忆里只剩 10 颗筑基丹，章纲写 12 颗」则先修章纲），写完自动回写。来源：[AI 灵笔：角色面板与长期记忆](https://ailingbi.com/tutorials/advanced-character-management)、[AI 灵笔：章节质检流水线](https://ailingbi.com/tutorials/polish-and-optimize-chapters)、[AI 灵笔官方公众号：长期记忆上线](http://mp.weixin.qq.com/s?__biz=MzA4MTk5MDI4Mw==&mid=2649246540&idx=1&sn=928a3728c0c840bf8f11f24242955a26)。落点：本项目现在只在 system 里叮嘱模型自己写 `memory/continuity.md`；应把「状态/物品/时间线/伏笔/未决冲突」做成有来源章的分区记忆块，用写前检查 + 写后更新工具保证发生。

**流程与节拍**

10. **分级制品链，粒度由作者选。** Sudowrite：Braindump→Synopsis→Characters/Worldbuilding→Outline（章摘要）→Scenes→Draft，Draft 只读正文明确提及的角色与世界观元素；Novelcrafter：Act→Chapter→Scene→Beat（Beat 是短指令，约 500 词，一个场景多个 Beat）。来源：[SW Story Bible](https://feedback.sudowrite.com/en/help/articles/1671191-what-is-story-bible)、[SW Glossary](https://docs.sudowrite.com/getting-started/dQph1snuwbfMWG9wRjsNug/glossary/1Symu5y4wtu65nQVYHjhxa)、[NC Beats per Scene](https://www.novelcrafter.com/help/faq/write/beats-per-scene)。落点：给总纲/卷纲/章纲/场景提供模板工作流（Skill 或结构化文档），不强制每部书都用满五级；短篇/脑洞仍可只写章纲。
11. **连载章纲契约。** 蛙蛙官方链路是总纲→卷纲→章纲→正文续写，批量可配分卷数/章数；星月写作×Cola 的官方 Skill 仓库把 150 章按 10/30 章循环排布，黄金开篇要求前 300 字亮金手指与危机、第 2 章末牵出长线，续写第 N 章要读齐前 N−1 章定稿 + 设定集 + 第 N 章大纲。来源：[蛙蛙写作官方升级说明](https://wawawriter.com/notes/article/6ae831e076ceb17210b90a80)、[星月×Cola 仓库](https://github.com/marswaveai/xingyue-cola-novel)。落点：章纲字段建议含 POV、核心事件、冲突/反转、爽点（可选）、章末钩子、目标字数、关联伏笔；默认给网文模板，其他模式可关掉爽点/钩子字段。
12. **对话与成稿分轨，聊天产出可晋升。** Novelcrafter 明确成稿优化在 Write，Chat 用于头脑风暴/角色/情节/世界观，可把回答 Extract 成 Codex 条目、章节/场景摘要或 beats。来源：[NC Uses for Chat](https://www.novelcrafter.com/help/docs/chat/uses-for-chat)、[NC Transferring Information from Chat](https://www.novelcrafter.com/help/docs/chat/transfering-information)、[NC Chat prose writing](https://www.novelcrafter.com/help/faq/chat/chat-prose-writing)。落点：`/plan`、goal 轮或普通聊天的产出应能一键变成实体/伏笔/章纲/文档；正文仍写入作品并保留人工审阅，不把聊天当存档。

**审校与回滚**

13. **带证据的批注 + 接受才应用。** Sudowrite Feedback 读取 Characters、Outline、Worldbuilding 与所选风格，按场景/章/全书跑内置或自定义评审类型，批注给「观察 + 下一步」，可 Apply/Accept 或 Dismiss；Style Guide 可从样本生成并复用；Write 先生成候选，Insert 才进入正文。来源：[SW Feedback](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/feedback/7Ew1KgpEwabQSgvijq8QNr)、[SW Style Guide](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/style-guide/9gCe9ug7WVd6RLLdjcV5zr)、[SW Write](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/write/pvxUvbQqYybfEosqx1sXjY)。落点：现有只读审稿子智能体返回自由文本；下一步把审稿输出成结构化批注（类型、严重度、位置、依据/原文证据、建议改法），逐条接受/忽略后再写入——比整段重写更像「审稿意见」。
14. **保真修订：去 AI 味不是再创作。** 星月写作的审稿规范以全部前文定稿 + 设定集为事实基准，排查 A/B 级逻辑硬伤与 AI 模板痕迹，禁改剧情、人物关系、伏笔、章末钩子、感情进度，不新增人物/事件/设定，正文字数锁原稿 97%–101%。来源：[星月×Cola 审稿精修](https://raw.githubusercontent.com/marswaveai/xingyue-cola-novel/main/references/04-review-polish.md)、[续写一章](https://raw.githubusercontent.com/marswaveai/xingyue-cola-novel/main/references/03-continue-chapter.md)。AI 灵笔的质检流水线是「质量检查（问题清单+修改对照）→ 文风增强（只改怎么说，不改说什么）→ 去 AI 味（逐条替换）→ 角色面板更新 → 长期记忆更新」；自动模式每步最多重试 3 轮，仍不过就降级为手动确认。来源：[AI 灵笔：章节质检流水线](https://ailingbi.com/tutorials/polish-and-optimize-chapters)。落点：去 AI 味/润色类 Skill 加「事实冻结 + 守恒检查」（剧情事件、章末钩子、字数区间、爽点强度），审稿与改写分开；自动修订失败要能退回原稿而不是继续重试烧钱。
15. **快照、对比、恢复。** Scrivener 快照保存某时点文档全文，可与当前文本及不同快照比较、回滚（只覆盖文字，不含注释/摘要/元数据）；Campfire 自动保留至多 50 个章版本；Novelcrafter 每 3 分钟生成修订历史可恢复。来源：[Scrivener snapshots](https://www.literatureandlatte.com/blog/how-to-manage-compare-and-restore-snapshots-in-your-scrivener-projects)、[Campfire Manuscript](https://campfirewriting.com/learn/manuscript-tutorial)、[NC Revision History](https://www.novelcrafter.com/help/getting-started/quick-start/revision-history-saving-work)。落点：AI 应用补丁、改写、去 AI 味之前自动留正文快照，提供 diff 与恢复；把「版本历史」和「对话记录」分开存。

### 13.3 Harness 侧：值得借鉴的机制

1. **分层指令、路径作用域。** Claude Code 把 managed→user→project→local 的 CLAUDE.md 拼接；祖先目录启动时载入，子目录文件在首次读写该目录时载入；官方建议单份 <200 行（过长降低遵循度），`@import` 不会省 token。Codex 取 `~/.codex` 首个非空文件，再沿项目根→cwd 每目录一份、后者覆盖前者，受大小上限约束。来源：[Claude Code Memory](https://code.claude.com/docs/en/memory)、[Codex AGENTS.md](https://developers.openai.com/codex/guides/agents-md)。落点：小说的「作品宪法（写作要求/禁区）→ 卷账本 → 本章事实」应按作用域按需注入，别把整本设定库塞进 system；单文件保持短小。
2. **索引式自动记忆。** Claude Code auto memory 由模型写 user/feedback/project/reference 主题笔记；启动只载 `MEMORY.md` 前 200 行或 25KB，主题文件按需读，超限要求改写索引；压缩后从磁盘重载记忆。来源：[Claude Code Context Window](https://code.claude.com/docs/en/context-window)。落点：记忆入口做成「索引 + 主题文件」（人物状态/伏笔/时间线/未决冲突分开），有硬字数上限；压缩/切模型后重新载入，而不是只留在摘要里。
3. **Skills 渐进披露。** Claude Code 目录常驻只有 name+description（目录总长有截断），命中才读 SKILL.md 正文，脚本/参考文件再按需取；可配 `disable-model-invocation`、`user-invocable`、`allowed-tools`、`context: fork`，一条消息可叠加多个技能。来源：[Claude Code Skills](https://code.claude.com/docs/en/skills)。落点：现有 Skills 已是「目录 + `load_skill`」；把触发时机写进 description，把长示例/词表拆成资源文件按需读；可选给 Skill 限定工具/是否允许模型自动调用。
4. **计划是受审工件，与 todo 分离。** Claude Code plan mode 阻止文件编辑，用户可选自动执行/逐次批准/继续规划，可在编辑器中直接改计划，批准即切权限模式；DSH `exit_plan_mode` 要求 `#` 开头的完整 Markdown 计划，经用户问答审阅，拒绝会把反馈退回模型重做并记日志；Codex 明确 `update_plan` 只是待办工具，不负责进出 Plan mode。来源：[Claude Code Permission Modes](https://code.claude.com/docs/en/permission-modes)、[Codex plan.rs](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/handlers/plan.rs)、[Codex plan 模板](https://github.com/openai/codex/blob/main/codex-rs/collaboration-mode-templates/templates/plan.md)；DSH 0.3.0-rc.4 发布文档 `docs/subsystems/plan.md`、`docs/subsystems/goal.md`。落点：卷纲/章纲审批记录 revision、决定（approve/reject）与意见；章纲管「写什么」，todo 管「写到哪」，长章任务的 todo 加久未更新提醒。
5. **必须每轮发生的规则靠 hooks/工具，不靠叮嘱。** Claude Code 官方直言 CLAUDE.md 不是强制配置，必须执行的规则写 hooks：`PreToolUse` 可拦截、`PostToolUse` 后置、exit code 2 阻断；`SessionStart` 的 `compact` matcher 可在压缩后重注关键内容。来源：[Claude Code Hooks](https://code.claude.com/docs/en/hooks-guide)。落点：锁定设定/已定稿禁改/写完章必须更新状态账本/完成 goal 前做连续性校验，应做成工具前后置硬检查（本项目的「写后检查」可以做成确定性 pipeline，而不是 system 里一句要求）。
6. **沙箱与审批正交。** Codex 用 sandbox 限可写范围/网络（read-only / workspace-write / danger-full-access），用 approval 决定何时问人（untrusted / on-request / never）；Claude Code 有 default / acceptEdits / plan / dontAsk / bypassPermissions / auto 等权限模式，deny 规则任何模式生效，部分高危操作永不自动批；DSH 审批 fail-closed、只授 `allowed-once`、`asked/decided` 双事件入日志。来源：[Codex Sandboxing](https://developers.openai.com/codex/concepts/sandboxing)、[Claude Code Permission Modes](https://code.claude.com/docs/en/permission-modes)；DSH 发布文档 `docs/subsystems/approval.md`。落点：设定库只读、正文可写、删除/整章重写/覆盖已定稿需人批；审批决定写进日志。
7. **子代理隔离、自包含、只读返回。** Claude Code 子代理有独立上下文与工具，可限 model/maxTurns/memory/permissionMode，最终只回摘要；非 fork 不继承主对话；可 resume；回传前扫描仿指令文本；并发上限可配。DSH 子代理任务要求完整自包含、默认深度 1、每树并发 8，另有 send_message/wait_agent/interrupt_agent；Codex 仅在显式要求时派生并设并发上限。来源：[Claude Code Subagents](https://code.claude.com/docs/en/sub-agents)、[Codex Subagents](https://developers.openai.com/codex/subagents)。落点：现有的 continuity/deconstruct/research 只读子代理符合方向；把「完整任务包 + 产物自包含 + 不共享主上下文 + 步数/并发上限」固化，别把「多代理」当写作默认。
8. **分级压缩：先微压缩、再摘要、压缩后重载锚点。** DSH 阈值约为 `floor(min(0.8W, W−O−65536))`，保留最近 16%×(W−O) 原文；先裁超大工具结果再摘要，压缩 start/summary/end 与遮蔽范围入日志、可恢复（DSH 发布文档 `docs/subsystems/compaction.md`）。Claude Code 压缩后从磁盘重载 CLAUDE.md、auto memory、技能目录与 plan，已调用技能正文按上限回填；`/compact` 可带 focus。[Claude Code Context Window](https://code.claude.com/docs/en/context-window)。落点：配合第 12 节 P0，压缩后重新注入当前目标、章纲、锁定设定与未收束伏笔；摘要请求别把本轮动态资料一起算进前缀。
9. **轻索引 + 按需取全文。** Anthropic 提倡 just-in-time：常驻只放路径/查询/链接等轻标识；Aider 用依赖图排序在 `--map-tokens` 预算内挑最相关代码；DSH 对超大工具输出保留首尾预览并落盘全文，让模型用 read/grep 取。来源：[Anthropic Effective context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents)、[Aider Repo map](https://aider.chat/docs/repomap.html)；DSH 发布文档 `docs/subsystems/` 中 spill 策略。落点：`read_document` 24k 字符上限是对的，但检索结果先给摘要片段；长工具输出可落成会话文件、只回预览 + id。
10. **完成要证据，阻塞要复现；检查点不是备份。** DSH `/goal` 默认最多 256 轮；`complete` 只在目标确实达成，`blocked` 需同一阻塞连续 3 轮并带原因码；每次 goal 变更写 revision CAS 的快照事件。Anthropic 长任务 harness 用 init 脚本、进度文件、git 提交、功能清单与测试，并明令不得改测试。Claude Code 在新回合为编辑工具改动的文件做快照，`/rewind` 可选只退文件/只退对话或都退；局限包括 Bash 改动、多数子代理改动不追踪，且不能替代版本控制。来源：[Anthropic Effective harnesses](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents)、[Claude Code Checkpointing](https://code.claude.com/docs/en/checkpointing)。落点：goal 完成条件应附「连续性校验通过 + 章已保存 + 状态账本已更新」的证据，而不是口头说完成；快照要能回退正文而保留对话。
11. **后台作业与后代收敛。** Claude Code 后台命令/子代理跨压缩继续运行，压缩后会提醒仍在跑的任务；DSH 只在整 agent 空闲且后代收敛后才开下一个 goal 轮，job 用游标增量读取、可取消、完成以消息注入。来源：[Claude Code Context Window](https://code.claude.com/docs/en/context-window)；DSH `docs/subsystems/jobs.md`、`docs/subsystems/compaction.md`。落点：整章生成/长审校可放后台，主对话只收完成摘要与证据；当前 novel-harness 的 goal 自动续行是前台串行，够用但长任务可观测性弱。

**官方明确的反模式**：把一整本规则塞进指令文件（CLAUDE.md >200 行反而降低遵循度，`@import` 不省 token）；把必须执行的规则写成提示；一律派子代理（Anthropic 称多代理约耗 15× 聊天 token，只适合并行自包含任务）；把 rewind 当备份；Cline 的 Memory Bank「每次开头读全部」是人工约定而非产品强制，文件膨胀代价自担。

### 13.4 研究证据：哪些有效、哪些只是方向

- **层级大纲与修订有效，但要克制。** Re3（Yang et al., EMNLP 2022，[arXiv:2210.06774](https://arxiv.org/abs/2210.06774)）在 2,000 词以上故事上，用「滚动计划 + 递归重提示 + 修订」相对滚动窗口被人工判连贯 +14pp、切题 +20pp；消融里 plan 与 rerank/rewrite 有用，编辑本身几乎无增益，事实检测器 AUC 仅 0.684。DOC（Yang et al., ACL 2023，[arXiv:2212.10077](https://arxiv.org/abs/2212.10077)）加详细大纲与控制器，在约 3,500 词故事上比 Re3 连贯 +22.5pp、大纲贴合 +28.2pp、有趣 +20.7pp；但消融显示详细大纲/控制器主要显著提升的是大纲贴合，过强控制可能压有趣度，且慢约 2–3 倍。→ 只控关键节点（卷/章/场景目标与转折），不要逐句锁死；大纲有用但别把创作挤没。
- **串行分块写长文有直接证据。** LongWriter（Bai et al., 2024，[arXiv:2408.07055](https://arxiv.org/abs/2408.07055)）的 AgentWrite 先拆段、再串行写并读回已写全文，使 GPT-4o 的长度分 65.3→86.6、质量分 91.8→91.6；并行版质量下降、连贯约 −6%。→ 写章顺序推进、把已定稿前文作为事实来源；这也是星月/蛙蛙把「前 N−1 章 + 设定 + 第 N 章大纲」读入的现实理由。
- **多代理有中等证据，但不是免费午餐。** Agents' Room（ICLR 2025，[arXiv:2410.02603](https://arxiv.org/abs/2410.02603)）用 4 个规划 + 5 个写作代理，9,900 次专家成对比评优于单次端到端基线（产出约 3k 词 vs 基线约 1k 词），但人类写的故事仍更受偏好，最佳变体还微调了子代理。StoryWriter（CIKM 2025，[arXiv:2506.16445](https://arxiv.org/abs/2506.16445)）在 GPT-4o-mini 上写出 8,081 词 vs 直接生成 1,078 词，六维人工均分 4.2 vs 3.6，但基线只是直接提示、非等算力；篇幅、成本与延迟必须一起看。→ 固定分工（规划/写作/审稿/文风）的可控流水线，比自由辩论靠谱；每加一个角色都要在等 token、等延迟预算下证明收益。
- **评测默认要成对、换序、控长度、人工抽检。** MT-Bench 研究表明强 LLM 评审与人类一致率可 >80%，但有位置、冗长、自我偏好偏差（[arXiv:2306.05685](https://arxiv.org/abs/2306.05685)）；Length-Controlled AlpacaEval 用长度控制去偏后与人类偏好排名更一致（[arXiv:2404.04475](https://arxiv.org/abs/2404.04475)）。WritingBench 用 1,000 题/100 子域、逐题生成评分标准，微调 7B 评审在 300 题×5 名语言学者验证上约 84% 与人类一致，优于通用评审与静态标准（[arXiv:2503.05244](https://arxiv.org/abs/2503.05244)）。→ 第 12 节说的真实模型评测：同题 A/B、随机换序、质量分与长度分开报、rubric 至少含切题/连贯/人物一致性/文风/重复度，两个不同模型评审分歧时送人工，抽 5–10% 人工复核（具体比例是合理推断，不是论文规定）。
- **一致性错误有现成检查表。** ConStory-Bench（Findings of ACL 2026，[arXiv:2603.05890](https://arxiv.org/abs/2603.05890)）整理 5 类 19 子类一致性错误，多数出在事实/时间与叙事中段；检查器对注入错误的 F1=0.678——适合当审校检查表与回归集，不能当金标准。ConWriter（预印本，[arXiv:2608.05169](https://arxiv.org/abs/2608.05169)）用动态叙事记忆 + 符号状态 + 局部修复，在该基准上匹配/超过直接生成并优于 DOME（NAACL 2025，动态分层大纲 + 记忆增强，[arXiv:2412.13575](https://arxiv.org/abs/2412.13575)）。→ 状态账本 + 局部修复（只改冲突处）比整章重写更贴合证据；这些新论文先按预印本看待。
- **中文网文证据薄弱。** WebNovelBench（Findings of EACL 2026，[arXiv:2505.14818](https://arxiv.org/abs/2505.14818)）由 4,000+ 部中文网文构建 1,000 条「梗概→故事」测试，8 维度（含角色一致性、场景衔接）用 DeepSeek-V3 评审并映射人类作品百分位；但上下文上限 4,096 tokens、输出约 800–1,200 字。没有找到高可信的「十万字中文连载生成」受控研究——网文的黄金三章、章末钩子、10/30 章循环是行业实践与商业工具 playbook，不是论文结论。
- **记忆架构可借 Letta/Zep 的思路。** MemGPT（[arXiv:2310.08560](https://arxiv.org/abs/2310.08560)）把上下文当分层内存（主上下文/召回/归档，按需查找）；Letta 的 memory blocks 是模型可直接编辑的具名记忆块，sleep-time compute（[arXiv:2504.13171](https://arxiv.org/abs/2504.13171)）让后台空闲时整理记忆；Zep/Graphiti（[arXiv:2501.13956](https://arxiv.org/abs/2501.13956)）给每条事实记「何时为真 / 何时学到」的双时间线，新事实矛盾时关闭旧事实而不删除。→ 对应小说：人物状态用「截至第 N 章」的 as-of 查询，写后离线整理记忆，别让作者/模型互相覆盖。

### 13.5 对 novel-harness 的落点：一张分阶段蓝图

现状（`fe954dc`）：已有作品文档、自由文本设定卡、待回收/已回收伏笔、Skills + `/<命令>`、goal/plan/todo、只读四角色子代理、附件、四格式导出；没有章纲契约/剧情线视图、状态时间线、检索工具、结构化批注、写后自动记忆、正文快照、真实模型评测。上一节的证据与产品都指向同一顺序：**先把上下文闭环与「状态可信」做对，再加检索与修订闭环**。

| 层 | 借鉴的成熟做法 | 对 novel-harness 的下一步增量 | 优先级 |
|---|---|---|---|
| 上下文 | 预算降级、manifest、前缀缓存（§12 + NC/SW） | 窗口感知预算、步级守卫、压缩保真、manifest 可查看 | P0（§12） |
| 设定状态 | Progressions / ARC / 双时间线 | 实体状态事件流（锚定章/场景、addition/replacement、as-of 查询） | P1 |
| 长期记忆 | AI 灵笔分区模板 + Claude Code 索引 | 人物/物品/时间线/伏笔/未决冲突分区记忆，来源章，写前校验章纲、写后自动更新 | P1 |
| 大纲 | SW 分级链、星月章纲契约 | 章纲模板字段（POV/事件/冲突/爽点/章末钩子/目标字数/关联伏笔），给连载提供 10/30 章循环预设而非硬编码 | P1 |
| 上下文装配 | NC 确定性顺序、蛙蛙参考剧情 | 自动装配顺序 + 作者 pin 章节/实体/伏笔；每轮显示带入清单 | P1 |
| 记忆检索 | 阅文「问全书」、Anthropic JIT | `search_work`（先关键词/BM25 + 章节/实体过滤；结果带路径/章号/片段，再按需读原文） | P2 |
| 审校 | SW Feedback、星月保真修订 | 结构化批注（类型/严重度/位置/证据/建议改法），逐条接受；去 AI 味加事实冻结与字数/钩子守恒 | P2 |
| 安全可逆 | Scrivener 快照、Claude Code rewind、DSH 事件日志 | 正文快照 + diff + 回滚；实体/伏笔/章纲/审批/压缩 cutoff 记 append-only 事件 | P2 |
| 硬规则 | hooks、fail-closed 审批 | 锁定设定/定稿只读、写章后必须更新账本、goal 完成需校验证据、整章重写/删除需确认 | P2 |
| 评测 | WritingBench / ConStory-Bench / 成对盲评 | 真实模型小型评测：5 章连续写、跨压缩追问约束、人物一致性/伏笔回收/章末钩子/字数，记录 tokens/时延/重试/采纳率；先 A/B 单代理 vs 草稿→审校流水线 | P0 之后立即可做 |

**P1 的具体形态（建议按这个顺序落地）**：

1. 把 `entities` 的「当前状态」从自由文本里拆出少量可选结构：`facts/state` 字段带 `fromChapter`，改状态 = 追加一条事件而不是覆盖；查询 `get_entity(name, asOfChapter)` 返回截至该章的状态。`foreshadows` 增加 planted/resolved 的原文出处与「读者已知/角色已知」字段（对应信息差与钩子台账）。
2. 章纲/卷纲/总纲用 Markdown 模板（可由 Skill 生成），其中章纲加可解析的元数据块（POV、目标字数、章末钩子、关联伏笔 id）；不用模板的书照旧自由写。
3. 写后确定性 pipeline：写完章 → 提示/调用「状态提取」子任务（结构化 JSON 候选：新事实、状态变化、伏笔埋/收、未决冲突）→ 校验 schema 与来源章 → 写入待确认队列或直接落账本（低风险字段），**不静默改正文**。这比把「写完请更新 continuity.md」留在 system 提示里可靠得多（hooks 原则）。
4. 写前检查：生成章纲或写正文前，用相关记忆块校验硬冲突（物品数量、时间、死亡/离场角色、已揭示信息），只出清单让作者/主模型修章纲，不自动改故事。

**P2 的两个落点**：`search_work` 先把「全书问答」做扎实（无须向量库；先章节标题/实体名/关键词过滤即可，返回带出处片段）；审校先做「结构化批注 + 接受/忽略」与「去 AI 味保真校验」两件事，再做自动多轮质检流水线。每次接受修改前留快照。

**本轮明确不建议做**：向量库/图数据库/记忆服务（先把状态账本与发送预算做对）；自由辩论式多代理写正文（证据只到固定分工流水线且成本未对等证明）；自动把事实修订写回 canon 而不经确认；给所有题材强推大型类型化 schema / 强制分级制品；把 rewind 或摘要当备份。评测上，没有真实模型数据前不要给 60% 阈值、0.6 系数、80k 转录上限、代理数量定「最优」。

### 13.6 来源（2026-12-23 访问）

- 小说工具官方：Novelcrafter [Codex](https://www.novelcrafter.com/features/codex) · [Tracking](https://www.novelcrafter.com/help/docs/codex/codex-tracking) · [Progressions](https://www.novelcrafter.com/help/docs/codex/progressions-additions) · [Relations](https://www.novelcrafter.com/help/docs/codex/codex-relations) · [Subplots](https://www.novelcrafter.com/help/docs/write/subplots) · [Matrix](https://www.novelcrafter.com/help/docs/plan/planning-with-the-matrix) · [Context order](https://www.novelcrafter.com/help/faq/ai-and-prompting/codex-context-in-prompting) · [Hiding info](https://www.novelcrafter.com/help/faq/write/hiding-information-from-ai) · [Uses for Chat](https://www.novelcrafter.com/help/docs/chat/uses-for-chat) · [Extract from Chat](https://www.novelcrafter.com/help/docs/chat/transfering-information) · [Revision History](https://www.novelcrafter.com/help/getting-started/quick-start/revision-history-saving-work)
- Sudowrite：[What is Story Bible](https://feedback.sudowrite.com/en/help/articles/1671191-what-is-story-bible) · [Characters](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/characters/a7tdE1ZB8KvAwMD3Mopwpd) · [Worldbuilding](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/worldbuilding/uc5NfWSz4x8Wm3S19LZeo8) · [Chapter continuity](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/chapter-continuity/4KL8gFeLZQ6GSBjDWtSbV6) · [Feedback](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/feedback/7Ew1KgpEwabQSgvijq8QNr) · [Style Guide](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/style-guide/9gCe9ug7WVd6RLLdjcV5zr) · [Write](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/write/pvxUvbQqYybfEosqx1sXjY)
- Campfire / Plottr / Scrivener：[Campfire Relationships](https://campfirewriting.com/learn/relationships-tutorial) · [Arcs](https://www.campfirewriting.com/learn/arcs-tutorial) · [Timeline](https://www.campfirewriting.com/learn/timeline-tutorial) · [Manuscript versions](https://campfirewriting.com/learn/manuscript-tutorial) · [Plottr Timeline](https://docs.plottr.com/article/54-timeline-overview) · [Scrivener snapshots](https://www.literatureandlatte.com/blog/how-to-manage-compare-and-restore-snapshots-in-your-scrivener-projects)
- 中文工具官方：[蛙蛙写作·官方网文 AI 工具升级](https://wawawriter.com/notes/article/6ae831e076ceb17210b90a80) · [蛙蛙写作·续写正文](https://wawawriter.com/notes/article/6ae82904034e9a8221b909f6) · [星月写作×Cola 仓库](https://github.com/marswaveai/xingyue-cola-novel)（含 [审稿精修](https://raw.githubusercontent.com/marswaveai/xingyue-cola-novel/main/references/04-review-polish.md)、[续写一章](https://raw.githubusercontent.com/marswaveai/xingyue-cola-novel/main/references/03-continue-chapter.md) 等参考文件）· [阅文作家助手·妙笔通鉴·问全书](https://m.write.qq.com/portal/article/detail?CAID=91435970443932901) · AI 灵笔：[工具总览](https://ailingbi.com/tutorials/tools-overview) · [角色面板与长期记忆](https://ailingbi.com/tutorials/advanced-character-management) · [章节质检流水线](https://ailingbi.com/tutorials/polish-and-optimize-chapters) · [官方公众号：长期记忆上线](http://mp.weixin.qq.com/s?__biz=MzA4MTk5MDI4Mw==&mid=2649246540&idx=1&sn=928a3728c0c840bf8f11f24242955a26)
- Harness：[Claude Code Memory](https://code.claude.com/docs/en/memory) · [Context Window](https://code.claude.com/docs/en/context-window) · [Skills](https://code.claude.com/docs/en/skills) · [Subagents](https://code.claude.com/docs/en/sub-agents) · [Hooks](https://code.claude.com/docs/en/hooks-guide) · [Permission Modes](https://code.claude.com/docs/en/permission-modes) · [Checkpointing](https://code.claude.com/docs/en/checkpointing) · [Codex AGENTS.md](https://developers.openai.com/codex/guides/agents-md) · [Codex Sandboxing](https://developers.openai.com/codex/concepts/sandboxing) · [Codex Subagents](https://developers.openai.com/codex/subagents) · [Codex plan.rs](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/handlers/plan.rs) · [Anthropic Effective context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) · [Anthropic Effective harnesses](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents) · [Anthropic Multi-agent research system](https://www.anthropic.com/research/multi-agent-research-system) · [Cline Memory Bank](https://docs.cline.bot/features/memory-bank) · [Aider Repo map](https://aider.chat/docs/repomap.html) · DSH 0.3.0-rc.4 本机发布文档（`docs/subsystems/{goal,plan,compaction,subagent,skills,approval,jobs}.md`，只读查阅；部分 Codex 文档直连受限，用官方文档索引摘要与官方源码互证）
- 论文/预印本：[Re3](https://arxiv.org/abs/2210.06774) · [DOC](https://arxiv.org/abs/2212.10077) · [Agents' Room](https://arxiv.org/abs/2410.02603) · [StoryWriter](https://arxiv.org/abs/2506.16445) · [LongWriter](https://arxiv.org/abs/2408.07055) · [WritingBench](https://arxiv.org/abs/2503.05244) · [WebNovelBench](https://arxiv.org/abs/2505.14818) · [ConStory-Bench（预印本/ACL 2026 Findings）](https://arxiv.org/abs/2603.05890) · [ConWriter（预印本）](https://arxiv.org/abs/2608.05169) · [DOME](https://arxiv.org/abs/2412.13575) · [MT-Bench / LLM-as-a-Judge](https://arxiv.org/abs/2306.05685) · [Length-Controlled AlpacaEval](https://arxiv.org/abs/2404.04475) · [Lost in the Middle](https://arxiv.org/abs/2307.03172) · [MemGPT](https://arxiv.org/abs/2310.08560) · [Sleep-time Compute](https://arxiv.org/abs/2504.13171) · [Zep](https://arxiv.org/abs/2501.13956) · [Chroma Context Rot](https://www.trychroma.com/research/context-rot)

**未核实/边界**：Fictionary 本次 403，未纳入；笔灵、番茄、百度作家平台、墨狐等未取得足够官方结构文档，未下结论；Sudowrite Story Bible 的界面细节部分只读到搜索索引摘要，AI 灵笔公众号文章经搜索索引摘要与官网教程互证（未直接打开全文）；部分 2026 年论文/工具页面以预印本或页面自述为准，未逐条复现；DSH 文档仅只读查阅，未改任何配置；「多代理约 15× token」来自 Anthropic 自家研究系统文章，不等于所有多代理系统。

## 14. UX 体验调研：多方式走查与优化点（2026-12-23）

承接 §12（上下文闭环）与 §13（小说/harness 设计）。本轮**不改源码**，用四种方式交叉验证：

1. **截图走查**：`docs/screenshots/` 的桌面与 Android 截图（拍摄于 `23b1e8e`，12-17；最新 `fe954dc` 之后有设置、消息折叠等改动，旧截图只用于布局与稳定问题，不用于判断最新设置页/正文折叠）。
2. **源码走查**：`src/app/` 全部组件与 `styles.css`、`src/core/` 中用户可见文案/状态（只读、基线 `fe954dc`）。
3. **规范对照**：WCAG 2.2 AA、WAI-ARIA APG、NN/g 10 条启发式与响应时间阈值、Material 3 / Android / Apple HIG。
4. **外部模式**：ChatGPT 写作块/分支、Claude Code 可中断/折叠/检查点、Cursor Plan mode、Codex 远程 diff 评审、Sudowrite/Novelcrafter 的设定、反馈与导出。

**边界**：本轮没有做真实用户可用性测试、没有真机/桌面实时复跑；以下分级是「代码 + 旧截图 + 规范」的评估，不是实测结论。源码证据的行号基于当前工作树（HEAD 与 §12/§13 文档修改）。

### 14.1 最该先修的 7 件事（用户视角）

1. **最终回复的正文默认被折叠。** `MessageView.tsx:244-261,383` 把助手最终文本放进没有 `open` 的 `<details>`「正文」，摘要只给 52 字预览（`oneLine(text, 52)`）。这是本轮最反直觉的回归：作者刚等到模型写完，却只看到「正文 · 276 字 · 开头 52 字」。旧截图（`23b1e8e`）里最终回复还是直接展开；`996f7ba` 把工具步骤改为默认折叠时把正文也一起收进了折叠块（`git blame` 已确认 244-261 来自该提交）。→ **完成的最终正文默认展开**；只折叠执行过程/思考/超长正文，并记住偏好。
2. **离开就丢：会话草稿、设置/文档/Skill 编辑。** `App.tsx:76-78` 用 `key={session.id}` 强制重建 `Chat`，`Chat.tsx:110` 的 `draft`/附件是组件本地 `useState`，**切会话即丢提示词草稿与待发附件**；设置弹层点遮罩/取消/Esc 直接关闭丢弃草稿（`SettingsDialog.tsx:677-707,979-981`）；书籍文档切换直接载入（`WorkspacePanel.tsx:119-135,410-423`）；Skill 编辑器关闭无脏检查（`SkillEditorModal.tsx:139-150,394`）。→ 草稿按会话持久化；文档自动保存或关闭前确认；设置/Skill 关闭前提示未保存。
3. **手机 Enter 直接发送，写多段极难。** `Chat.tsx:339-368` 对 `Enter && !shiftKey` 调 `submit()`；手机软键盘没有 Shift，写多段提示词/对白只能误发或贴文本。→ 触屏下 Enter 换行、按钮发送；桌面保留 Enter 发送并给快捷键提示。
4. **计划/目标关键动作不可恢复或易误触。** 计划卡「×」仅设 `dismissedPlanAt`（`Chat.tsx:421-425,523`），收起后 `TaskStatusBar` 只显示「计划待审阅」+「退出计划」（`TaskStatusBar.tsx:44-52`），没有「查看计划/批准」入口；批准后首轮失败也无还原（`useHarness.ts:984-990` 先清 `planReview`）。目标清除是紧挨暂停的 26px `×`，直接 `onGoalAction('clear')` 无确认（`TaskStatusBar.tsx:81-90`；对比删除会话/文档/Skill 都有 `window.confirm`）。→ 计划收起保留入口并可还原；清除目标二次确认或可撤销；把清除放进更多菜单。
5. **「/」菜单里没有「创建长期目标」。** `src/core/slash-commands.ts:29-66` 只有 `/goal`（查看）、`resume/pause/edit/clear`，创建语法 `/goal <目标>` 只藏在 `/goal` 的状态回执里；空会话没有入口（`Welcome.tsx:1-30` 只给模式卡）。→ 菜单加「开始长期目标…」项（填入 `/goal ` 并给示例），首次说明会持续消耗用量、可暂停/清除。
6. **失败后的「重试这一步」在已有部分输出时会失效。** `useHarness.ts:831-834` 对任何 `result.error` 都 `setCanRetry(true)`；而 `core/agent.ts:229-238` 的重试要求最后一条可见消息是 user；`core/agent.ts:439-456` 会把有内容的失败回复存为 assistant（含工具步骤/半段正文）。→ 按钮实际会报「没有可重试的上一条用户消息」。应改为按轮次重试并跳过失败的 assistant，或把按钮文案改为「重新生成上一轮」并说明会重置范围。
7. **未绑定作品时，作者看到的是写给模型的工具名。** `core/tools.ts:74-78` 抛「先用 create_work 新建…或 list_works…再 switch_work」，`Chat.tsx:485-498` 原样展示。→ 面向作者映射为「还没有绑定作品，绑定后才能保存」，给「选择/新建作品」按钮并保留已生成内容；工具名只留在模型侧/日志。

### 14.2 完整问题清单（16 项，按主题）

**A. 写作主流程**

- **I1 最终正文折叠**（见 14.1-1，P1）。`MessageView.tsx:244-261,383`。建议：完成态 `open`，仅过程/思考折叠。
- **I2 手机 Enter 直接发送**（见 14.1-3，P1）。`Chat.tsx:339-368,645-663`。建议：触屏 Enter 换行，发送按钮/⌘↵；空态提示。
- **I5 部分失败后重试失效**（见 14.1-6，P1）。`useHarness.ts:831-834,964-1000`；`core/agent.ts:229-238,439-456`。建议：按轮次重试；防重复 `write_chapter`（已有半章时先提示）。
- **I10 长期目标创建入口不可发现**（见 14.1-5，P1）。`slash-commands.ts:29-66`、`goal.ts:44-60`、`Welcome.tsx`。
- **I11 未绑定错误暴露工具名**（见 14.1-7，P1）。`core/tools.ts:74-78`、`Chat.tsx:485-498`。建议同 14.1-7。
- **I15 子智能体/长步骤无细粒度进度**（P2）。`core/subagent.ts:174-181` 多个独立任务 `Promise.all` 后只合成一个报告，界面仍只显示笼统的「正在执行「子智能体调研」…」；看不到跑第几个、是否还活着。建议：在过程块列出每个子任务的「角色/标题/状态/耗时」，超阈值显示「仍在运行」，完成后保留可复看的摘要。

**B. 草稿、可逆性与确认**

- **I3 切会话/关面板丢草稿**（见 14.1-2，P1）。`App.tsx:76-78`、`Chat.tsx:110-111`；`SettingsDialog.tsx:677-707,979-981`；`WorkspacePanel.tsx:119-135,180-240,410-423`；`SkillEditorModal.tsx:139-150,394`。建议：按会话持久化输入与附件；文档自动保存（失焦/输入防抖）或显示未保存标记并在关闭/切换前确认；设置/Skill 草稿只对显式「取消/保存」丢弃，点遮罩改为不关闭（或仅在有脏标记时确认）。
- **I4 计划卡收起后不可恢复**（见 14.1-4，P1）。`Chat.tsx:421-425,523`、`TaskStatusBar.tsx:44-52`、`useHarness.ts:984-990`。建议：保留「查看待审阅计划（1）」入口；计划评论与批准状态持久化；批准后首轮失败自动把 `planReview` 还原。
- **I6 清除长期目标无确认/撤销**（见 14.1-4，P1）。`TaskStatusBar.tsx:81-90`、`core/goal.ts:107-111`。建议：`window.confirm` 展示目标与已完成轮数，或 5–8 秒撤销；与暂停留间距。

**C. 移动端、触控与可访问性**

- **I7 高频触控目标低于平台建议**（P1）。`styles.css`：复制按钮 24px（803-807；手机 32px，3650-3653），关闭/编辑/删除图标按钮 26×26（273-278），附件移除 20×20（4339-4342），发送 38×36（1512-1525），回形针 32×36/30×36（4389-4392,4484-4487），目标暂停 26px、清除 30×30（4113-4116,4131-4136,4455-4463），说明「?」22/24px（5343-5346,5799-5802），顶栏菜单/模式/作品触发器 32px 高（3850-3873），筛选 chip 32px（4836-4839），Skill 编辑/删除 30/34px（5954-5958,6276-6282）。对比：slash 项 44px、导出项 44px、预设卡 48px 已达标（5809-5812,5831-5834,3802-3805）。**标准**：WCAG 2.2 SC 2.5.8 AA ≥24×24 CSS px（有间距/等价控件等例外）；Material 3 / Android 建议 ≥48dp；Apple HIG 建议 ≥44pt。→ 用不可见 padding/伪元素把命中区统一到 ≥44×44（桌面至少 24），危险图标与相邻操作留 8px 间距。
- **I8 次要文字对比度与字号不足**（P1）。`--muted:#847b6d`（`styles.css:9`）在 `#f4efe5`/`#fffdf8` 上实测对比度 **3.64:1 / 4.10:1**；输入框 placeholder `#9a9081`（1508-1511）在 `#fffdf8` 上 **3.09:1**；用量条 10.5px（3440-3447）、手机 10px（4002-4006）。WCAG 1.4.3 AA 要求普通文字 ≥4.5:1（大字 ≥3:1）；占位符、提示、悬浮文字都算。→ `--muted` 与 placeholder 加深到 ≥4.5:1；关键说明 ≥12px；用量条的说明要可点按（见 I14）。
- **I9 弹层没有初始焦点、焦点陷阱与归还**（P1）。`SettingsDialog.tsx:983` 设 `role="dialog" aria-modal="true"`，但只有 Esc 关闭（700-707），打开后焦点仍在背后，Tab 可走出弹窗，关闭也不还原触发元素；`SkillEditorModal.tsx:141-150,235-237` 同样；导入弹窗仅靠 aria 属性（`SkillImportDialogs.tsx`）。APG Dialog (Modal) 要求：打开聚焦首项/标题、Tab 在内部循环、Esc 关闭、关闭回触发元素；WCAG 2.1.2/2.4.3/2.4.7/2.4.11 相关。→ 抽出统一 `Modal`（或 `useModalFocus`）：初始焦点、focus trap、`inert` 背景、归还焦点；InfoTip（`role="tooltip"` 但无 `aria-describedby`、不可聚焦）一并改成可 Esc 关闭并带描述的弹出层。
- **I16 状态语义与复合控件**（P2）。`TaskStatusBar.tsx:103-111` 的状态只用 `aria-hidden` 图标+样式；`WorkspacePanel.tsx:456` 的「已保存」是普通 span；书籍/设置 Tab 只有 `role="tab"` 无左右键/roving tabindex（`WorkspacePanel.tsx:353-390`、`SettingsDialog.tsx:997-1015`）；消息列表可加 `role="log"`。WCAG 4.1.3 要求状态消息能被程序识别；→ 保存/压缩/完成加 `role="status"`（或 sr-only 文本），Tab 实现方向键与 `aria-controls`，InfoTip 加关联。

**D. 信息架构、术语与等待**

- **I12 空态没有讲清「模型前提 + 怎么开始」**（P2）。`Welcome.tsx:9-28` 只有 4 张模式卡与「直接输入」；未配置提醒在输入框上方（`Chat.tsx:536-546`），模式提示与脚注在手机被隐藏（`styles.css:3626-3629`）；没有示例开头。→ 空会话按「两步开始」：① 连接模型（说明 Key 只存本机、可测试连接）② 选一个起点并给 2–3 个可点示例；点击示例同时填入草稿。
- **I13 命名不统一、内部信息外露**（P2）。同一对象在欢迎卡/顶栏叫「作品」、面板标题叫「BOOKS 书籍」、Tab 叫「设定实体」、卡片里还有 `设定卡` 的旧称；展开实体显示 `id: entity-… · 更新于 12/17`（`desktop-book-entities.png`、`android-book-entities.png`、`WorkspacePanel.tsx:598`）；`Skills / harness / API Key / Base URL` 等英文术语直接露出。→ 主对象统一一个词（建议「作品」），「书籍」作图标副标题或去掉；Tab 叫「文档 / 人物与设定 / 伏笔」；`id` 移到「详情」折叠或删除；`Skills` 首次出现加白话解释（「写作方法包」）。
- **I14 用量条是术语墙，手机没有帮助入口**（P2）。`UsageBar.tsx:15-16,29-56` 的输入/输出、速度、缓存、上下文解释全部靠 `title`（触屏无 hover）；手机隐藏速度/缓存但仍有「轮/步/tok/命中率/上下文≈1%」。→ 点按「?」或整条打开说明面板：轮=你发的一段话，步=模型调用次数；用「本次约占模型记忆 1%」替代「上下文 1%」；接近阈值时提示「将自动压缩 / 可 /compact」。
- **I15**（见 A 组）。**I16**（见 C 组）。

### 14.3 截图与启发式走查（界面层）

- **桌面聊天**：顶栏标题过长时挤压模式/作品下拉（长会话标题截断）；侧栏会话标题单行省略没有 hover 全称（`title` 只有删除/重命名按钮有）；底部用量条 10px 灰字贴边，层级低到近乎装饰，但它是「上下文快满了」的唯一常驻信号。
- **slash 菜单**：`desktop-slash-menu.png` / `android-slash-menu.png` 中 8 个 `/goal` 系统命令排在最前且未分组，Skills 要滚动才能看到；手机菜单占据近半屏无可见关闭按钮（只能 Esc/点外/继续输入）；建议加分组标题（命令 / 我的 Skills）、最近使用、键入 `/` 后默认显示「Skills 优先」或按模式筛选，并在手机给「关闭」按钮。
- **书籍面板**：`BOOKS / 书籍` 与顶栏 `作品` 并用；设定卡展开显示内部 ID；「看原文/收起/详情」动作名不统一；移动端文档预览底部仍有「保存修改」按钮（预览只读却出现保存，虽然禁用），应改为「返回编辑」或隐藏保存。
- **设置弹层**：桌面为左侧连接列表 + 右侧长表单、内部滚动，底部固定「取消 / 保存并使用」；表单有解释、测试结果有 `role=status`，做得好。问题在：三个 Tab 文案混用英文 `Skills`；打开无焦点管理；关闭即丢弃；手机端多 Tab 与长表单的滚动位置保持/键盘遮挡需真机复测（旧截图 `android-settings-keyboard.png` 只到上一版）。
- **欢迎/空态**：四张卡片信息量不错，但 `welcome__footnote` 在手机隐藏、卡片没有示例句；模式卡点击后只改下拉，没有把「选完模式后说第一句话」讲清。
- **已做对、应保持**：Android 安全区与真实键盘避让（`android-safe-keyboard.png`、`android-settings-keyboard.png`）；`prefers-reduced-motion` 已有全局降级（`styles.css:3922-3931`）；全局 `focus-visible` 样式（75-80）；复制按钮 `aria-live="polite"`（`MessageCopyButton.tsx:58`）；删除会话/文档/Skill 有 `window.confirm`；导出下拉 4 格式、导出标题取作品名；消息「已保存到作品」直达条。

### 14.4 外部可借鉴模式（一手来源）

1. **生成可控、可中断、可重试**：OpenAI 指引先点停止再重新生成；ChatGPT 写作块自带 Undo/Redo/Copy，修改随对话保存；Claude Code 桌面端点停止即中断，也可直接输入修正。[OpenAI 错误/重试帮助](https://help.openai.com/en/articles/7996703-troubleshooting-chatgpt-error-messages)、[OpenAI 写作块](https://help.openai.com/en/articles/20001246-working-with-writing-blocks-and-code-blocks-in-chatgpt)、[Claude Code Desktop](https://code.claude.com/docs/en/desktop)。→ 对照 I1/I2/I5：停止、重试、编辑上一条要区分「中断的这轮」与「已保存的历史」。
2. **分支而不是覆盖**：ChatGPT 回复的「•••」菜单有「Branch in new chat」，分支只含截至该回复的消息，后面消息留在原对话。[OpenAI 帮助：分支](https://help.openai.com/en/articles/20001639-why-does-chatgpt-say-context-window-full-or-chat-memory-full)。→ 对应 §13 的版本/分支：写第 2 版前先快照，可同会话分叉对比，不覆盖原稿。
3. **差异审阅 + 行内评论**：Codex 远程在聊天里给变更摘要，可开 diff 视图逐文件看、展开/折叠区段，并在相关行旁写评论发回再改。[OpenAI: Mastering remote engineering work from your phone](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)。→ 审稿/去 AI 味应落到「逐段 diff + 句段旁批注 + 接受/拒绝」，而不是把整章替换成新版本。
4. **计划模式 + 细粒度授权**：Cursor Plan Mode 先产出可编辑计划，确认才执行；ACP 权限分为 allow-once/allow-always/reject-once；Claude Code plan mode 在批准前阻止文件工具编辑。[Cursor Plan Mode](https://cursor.com/docs/agent/plan-mode)、[Cursor ACP](https://cursor.com/docs/cli/acp)、[Claude Code Permission modes](https://code.claude.com/docs/en/permission-modes)。→ 对照 I4/I6：计划、清除、覆盖等动作应「先审批」，权限分本次/始终/拒绝。
5. **检查点回退可选范围**：Claude Code `/rewind` 列出检查点，可选同时恢复代码与对话、只恢复对话或只恢复代码，并显示可恢复改动。[Claude Code Checkpointing](https://code.claude.com/docs/en/checkpointing)。→ 对应 I3：不仅正文，对话/草稿/计划状态也要能回到上一步。
6. **默认折叠只给过程，作者要看的是结果**：Claude Code Ctrl+O 才展开详细工具记录，MCP 调用默认一行；NN/g 渐进披露主张高级/低频选项放次级层。[Claude Code Interactive mode](https://code.claude.com/docs/en/interactive-mode)、[NN/g Progressive Disclosure](https://www.nngroup.com/videos/progressive-disclosure/)。→ **不要**把最终正文当过程折叠（I1）。
7. **等待要有具体阶段与时间预期**：NN/g 响应时间阈值——0.1s 需即时感、1s 内不打断心流、10s 内需进度百分比；Apple HIG 生成式 AI 指引建议生成中给具体反馈并允许调整/纠正，错误用平实语言并给下一步。[NN/g Response Time Limits](https://www.nngroup.com/articles/response-times-3-important-limits/)、[Apple HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)。→ 对照 I15：子智能体应显示「连续性审稿 1/3 · 已完成 2 项 · 12s」这类具体阶段，而非一个转圈。
8. **故事上下文要同屏、可 pin、可解释**：Sudowrite Story Bible 集中角色/世界设定供随时开关；Novelcrafter 中 beat/聊天的提及进入上下文并可追踪在何处被提到，写界面可用「/」调出 Section 并切换该段是否入 AI 上下文；项目级导出为 zip。[Sudowrite Story Bible](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/what-is-story-bible/jmWepHcQdJetNrE991fjJC)、[Novelcrafter Codex context](https://www.novelcrafter.com/help/faq/ai-and-prompting/codex-context-in-prompting)、[Novelcrafter Sections](https://www.novelcrafter.com/help/docs/write/sections)、[Sudowrite 导出](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/exporting-files/3NtVWXcnwYaRCmPW2iwcCB)、[Novelcrafter 代码库导出](https://www.novelcrafter.com/help/faq/codex/codex-export)。→ 与 §13 的 P1 对齐：写作时侧边/底部能看到本次带入了哪些人物/伏笔，点 chip 可取消或 pin。
9. **生成式 UI 的快捷选择**：NN/g 研究「GenUI」中按钮/复选框让用户直接点选澄清项，减少打字；Apple HIG 要求生成式 AI 让用户掌控、可细化、可回退，并标明 AI 介入。[NN/g GenUI Buttons and Checkboxes](https://www.nngroup.com/articles/genui-buttons-and-checkboxes/)、[Apple HIG Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)、[Microsoft HAX 18 条](https://www.microsoft.com/en-us/haxtoolkit/ai-guidelines/)。→ 欢迎页、重试/分支、审稿反馈分类都可用「点选」而非纯打字。

### 14.5 规范阈值与验收清单（可直接用）

| 检查项 | 要求 / 来源 | 本项目现状（本次走查） |
|---|---|---|
| 触控目标 | WCAG 2.5.8 AA ≥24×24 CSS px（例外见规范）；Material 3 / Android 建议 ≥48dp；Apple HIG ≥44pt | 多数 icon 按钮 20–32px；I7 列了清单；↔ 统一 ≥44 命中区、危险操作间距 ≥8px |
| 文字对比度 | WCAG 1.4.3 AA 正文 ≥4.5:1（大字 ≥3:1）；1.4.11 UI/图形 ≥3:1；1.4.1 不得只靠颜色 | `--muted` 3.64/4.10:1，placeholder 3.09:1；目标/计划状态有文字标签（好）；↔ 加深变量并保留非颜色线索 |
| 弹层键盘/焦点 | APG Dialog：初始焦点、Tab 循环、Esc、关闭归还焦点；WCAG 2.1.2/2.4.7/2.4.11 | `SettingsDialog`/`SkillEditorModal` 缺陷进/归还；InfoTip 不可键盘触达 |
| 状态播报 | WCAG 4.1.3 A：状态消息可被读屏获知；`role=status` polite、`role=alert` 用于需立刻知道；不要逐 token 播报 | 生成阶段、错误、计划条已有 status/alert；保存、待办、Tab、InfoTip 缺语义（I16）；流式正文不要立刻 `aria-live` |
| 自动更新/动效 | WCAG 2.2.2 A：自动开始且 >5s 的移动/更新需可暂停/停止/隐藏；`prefers-reduced-motion` 已有全局降级 | 已做对：`styles.css:3922-3931`；goal 自动续行有暂停/停止（`TaskStatusBar`） |
| 错误与确认 | WCAG 3.3.1/3.3.3 A/AA：错误指明字段并用文字给修正建议；3.3.4 AA：删除用户数据需可逆/确认/复核；3.4.1 只读/变更提示 | 设置/技能校验文案具体、红色文本+文案（好）；I11 未绑定文学名错误；I6 清目标无确认；覆盖/删除整章应快照+确认 |
| 移动键盘/返回 | Android 16+（target 36+）默认预测性返回，官方 codelab 不建议根层拦截返回；安全区用 WindowInsets/IME insets | 已做对：真实键盘弹起时输入区/设置避开（截图）、`prefers-reduced-motion` 全局降级（`styles.css:3922-3931`）；**前瞻风险**：当前「再按一次返回退出」与预测性返回/根层默认返回冲突，target 升 36 前需迁移（改用 `OnBackPressedCallback`/`OnBackInvokedCallback` 或仅保留返回栈内行为） |
| 复合控件 | APG Tabs 左右方向键 + roving tabindex；Listbox 单 Tab 停靠 + 方向键/`aria-activedescendant`；Dialog 正常 Tab 循环 | slash 菜单已用 `aria-activedescendant`（好）；设置/书籍 Tab 与 Select 需补方向键验证；`slash` 的过滤输入在同一个 textarea，保持 PDN 即可 |
| 信息架构 | NN/g 10 条：系统状态可见、与现实匹配、用户控制自由、一致性、防错、识别非回忆、效率、极简、帮助恢复、帮助文档 | I1–I16 对应：状态可见性（I1/I15）、用户控制（I3/I4/I6/I5）、一致性（I13）、防错（I2/I6）、识别（I10/I11）、效率（I7）、极简/帮助（I12/I14） |

### 14.6 建议路线与小实验

**先做（半天–1 天，低风险快赢）**

- I1 最终正文默认展开（只折叠过程/思考；长回复默认展开、超长可折叠并记住偏好）。
- I2 触屏 Enter 换行 + 发送按钮/快捷键提示；桌面保留 Enter 发送。
- I11 未绑定作品报错改为「绑定作品后才能保存」+ 选择/新建按钮；保留已生成内容。
- I4 计划卡收起后保留「待审阅计划」入口；I6 清除目标加确认或撤销；I10 slash 菜单加「开始长期目标…」。
- I13 隐藏内部 `id`；统一「作品/文档/人物与设定/伏笔」；I8 调深 `--muted` 与 placeholder；I7 先给附件移除、复制、清除目标、图标关闭加命中区。

**接着（2–5 天，需要小重构但价值高）**

- I3 草稿/附件按会话持久化 + 文档自动保存/脏标记 + 设置/Skill 关闭确认。
- I9 统一 Modal 焦点管理（打开聚焦、Tab 循环、Esc、归还；背景 inert）。
- I12 空会话「两步开始」与示例；I14 用量条点击解释与通俗文案；I15 子智能体逐项进度；I16 状态 sr-only / Tabs 方向键 / InfoTip 关联。
- I5 重试按轮次：（a）有部分工具/正文时按钮变「继续生成」或「重新生成上一轮」，并在重跑前确认是否会重复写章；（b）保存失败/中断时保留已完成内容并可续写，不依赖“最后一条必须是 user”。

**再往后（和 §13 的 P1/P2 对齐，不单独排期）**

- 每轮生成 context manifest（带了哪些人物/伏笔/前情、各占多少字、被丢掉什么）做成可点开的 chip；写作侧栏可 pin/取消章节与设定（外部模式 8）。
- 审稿结果以「逐段 diff + 句段旁批注 + 接受/拒绝」呈现（外部模式 3）；改写/去 AI 味前给正文快照，提供「回退到这次修改前」；分支写作（外部模式 2/5）。
- 子智能体/审校报告保留为可复看的结构化卡片（角色、严重度、证据、建议改法），与 §13 的审稿批注模型同一套。

**三个小实验（任务式可用性测试，每组 5–6 位写作者，30 分钟）**

1. **「5 秒找最新回复」**：同一段成稿，对比「默认展开」vs「默认折叠」，任务是用一句话复述最后一段并复制它；指标：找到并完成的时间、误判「没写成」的比例。成功线：默认展开使时间降 ≥30%，且查执行过程不受影响。
2. **「手机写三段」**：真机键盘输入三自然段提示词（含对白换行），对比「Enter 发送+Shift 换行」vs「Enter 换行+按钮发送」；指标：误发次数、完成时间、主观负担。成功线：误发 0–1 次且完成时间不升。
3. **「离开再回来」**：可点击原型：切会话、误点遮罩、收起计划、关闭文档再回来，看能否在 15 秒内找回提示词/计划/未保存修改；指标：找回率、是否重输、能否发现待审阅计划入口。

**本轮未做/待验证**：真实用户测试、TalkBack/VoiceOver 播报、Android 16 预测性返回、深浅色对比度（当前只有浅色主题截图）、键盘焦点实机顺序、设置页最新提交后的移动端布局。

### 14.7 来源（2026-12-23 访问）

- 规范/可用性：WCAG 2.2 [总览](https://www.w3.org/TR/WCAG22/) · [2.5.8 目标尺寸](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) · [2.5.5 增强 44px](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html) · [1.4.3 对比度](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [1.4.11 非文本对比](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) · [2.4.11 焦点不被遮挡](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) · [2.2.2 暂停停止隐藏](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) · [4.1.3 状态消息](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) · [3.3.1 错误识别](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html) · [3.3.3 错误建议](https://www.w3.org/WAI/WCAG22/Understanding/error-suggestion.html) · [3.3.4 错误预防](https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html) · [WAI-ARIA APG Dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) · [APG Tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) · [MDN prefers-reduced-motion](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion) · [MDN ARIA live regions](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions) · [NN/g 10 heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) · [NN/g Response Time Limits](https://www.nngroup.com/articles/response-times-3-important-limits/) · [NN/g Progressive Disclosure](https://www.nngroup.com/videos/progressive-disclosure/) · [NN/g Error-Message Guidelines](https://www.nngroup.com/articles/error-message-guidelines/) · [NN/g Confirmation Dialogs](https://www.nngroup.com/articles/confirmation-dialog/) · [NN/g GenUI Buttons and Checkboxes](https://www.nngroup.com/articles/genui-buttons-and-checkboxes/)
- 平台/竞品：Material 3 [Accessibility designing](https://m3.material.io/foundations/designing/structure) · [State layers](https://m3.material.io/foundations/interaction/states/state-layers) · [Snackbar guidelines](https://m3.material.io/components/snackbar/guidelines) · Apple HIG [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) · [Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai) · Android [Predictive back](https://developer.android.com/guide/navigation/custom-back/predictive-back-gesture) · [Edge-to-edge](https://developer.android.com/develop/ui/compose/system/setup-e2e) · [Window insets in WebView](https://developer.android.com/develop/ui/views/layout/webapps/understand-window-insets) · [Capacitor Keyboard API](https://capacitorjs.com/docs/apis/keyboard) · [Microsoft HAX 18](https://www.microsoft.com/en-us/haxtoolkit/ai-guidelines/) · [OpenAI 错误/重试](https://help.openai.com/en/articles/7996703-troubleshooting-chatgpt-error-messages) · [OpenAI 写作块](https://help.openai.com/en/articles/20001246-working-with-writing-blocks-and-code-blocks-in-chatgpt) · [OpenAI 分支](https://help.openai.com/en/articles/20001639-why-does-chatgpt-say-context-window-full-or-chat-memory-full) · [Claude Code Desktop](https://code.claude.com/docs/en/desktop) · [Claude Code Permission modes](https://code.claude.com/docs/en/permission-modes) · [Claude Code Checkpointing](https://code.claude.com/docs/en/checkpointing) · [Claude Code Interactive mode](https://code.claude.com/docs/en/interactive-mode) · [Cursor Plan Mode](https://cursor.com/docs/agent/plan-mode) · [Cursor ACP](https://cursor.com/docs/cli/acp) · [OpenAI Codex remote](https://developers.openai.com/blog/mastering-codex-remote-for-engineering) · [Sudowrite Story Bible](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/what-is-story-bible/jmWepHcQdJetNrE991fjJC) · [Sudowrite Feedback](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/feedback/7Ew1KgpEwabQSgvijq8QNr) · [Sudowrite 导出](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/exporting-files/3NtVWXcnwYaRCmPW2iwcCB) · [Novelcrafter Codex context](https://www.novelcrafter.com/help/faq/ai-and-prompting/codex-context-in-prompting) · [Novelcrafter Sections](https://www.novelcrafter.com/help/docs/write/sections) · [Novelcrafter Codex 导出](https://www.novelcrafter.com/help/faq/codex/codex-export)
- 本地代码证据：见各条 `src/app/...` / `src/core/...` 行号；截图 `docs/screenshots/*.png`（`23b1e8e` 时期，仅作布局与稳定问题佐证；`996f7ba` 的正文折叠与 `fe954dc` 的设置改动以代码为准）。
