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
- 设置入口参考 DSH 用齿轮 SVG；设置弹层分「模型与连接 / 参数」两个 Tab。参数 Tab 放真实生效的自动压缩开关/阈值、上下文窗口、单轮最大步骤、自动重试次数；未配置模型或 Key 时只在输入区上方给一条可点击的「还没有配置模型 · 去配置」快捷提醒，不写长说明。
- 思考强度参考 DSH 的通用档位（默认跟随模型 / off / minimal / low / medium / high / xhigh / max），挂在每个模型条目上；本项目没有远端模型能力目录，因此展示统一超集，请求前按网关协议折叠映射（DeepSeek 官方用 `thinking.type` + `reasoning_effort`，其他 OpenAI 兼容用 `reasoning_effort`；`default` 完全不发）。
- 底部用量条参考 DSH：从 AI SDK steps usage 聚合当前会话的轮、步、TPS、总 token、缓存命中率与上下文占用；桌面显示全量，手机收成轮/步/用量/上下文；缓存字段兼容 OpenAI `prompt_tokens_details.cached_tokens`、DeepSeek `prompt_cache_hit_tokens` 等。当前仅会话级展示，跨会话统计图表尚未做。
- 会话亲和参考各平台 prompt-cache 文档（OpenCode Console/Go `x-opencode-session`；OpenRouter `x-session-id`；xAI Chat Completions `x-grok-conv-id`；OpenAI Chat Completions body `prompt_cache_key`）。同一会话的工具步骤、后续轮次、压缩摘要共用会话键；超长 id 哈希到 64 字符内；自定义头覆盖自动值；DeepSeek/Gemini/自建中转不附加字段。OpenCode Go 要求每个请求携带该头，测试连接/模型列表用一次性键。
- 旧版扁平设置自动迁移；当前 UI 仍只有一个“当前使用”槽位，尚未做按用途（写作/摘要/压缩）分别指定模型的 DSH 式条目分工；该能力列在 README 的后续项。
