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
