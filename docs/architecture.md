# 架构

## 运行形态

```
React UI (src/app) ──useHarness──> core/agent.runAgentTurn ──AI SDK streamText──> OpenAI 兼容 /chat/completions
        │                                  │
        │                                  ├─ core/tools.ts（8 个工具）
        │                                  ├─ core/compaction.ts（上下文压缩）
        │                                  └─ core/retrying-fetch.ts（首包前重试）
        │
        └─ useHarness 直接调用 core/compaction（/compact）与仓储接口
                                           │
                     store/db.ts (IndexedDB) 或 store/memory.ts（测试）
```

- `src/core` 是纯 TypeScript：不导入 React / DOM / Electron / Capacitor，不直接读平台网络。
- UI 不实现模型循环或 SSE 解析：这两件事由 **Vercel AI SDK 7**（`ai@^7.1.7` + `@ai-sdk/openai-compatible@^3.0.106`）负责；本项目只提供工具、提示词、仓储、上下文与平台 fetch。
- 平台差异集中在 `src/platform/fetch.ts` 与原生壳；Electron / Android 最终拿到的都是标准 `fetch` 形状，返回 `Response` 流。

## 目录

```
src/
  core/
    types.ts             Session（goal/planMode/planReview/todos）/ Work / WorkEntity / Foreshadow / StyleSkill / StoredMessage / StoredAttachment / ModelSettings
    repository.ts        仓储接口（会话、消息、作品、文档、附件、设定卡、伏笔、文风 Skills、旧设置、模型目录、生成偏好）
    ids.ts               id 生成
    modes.ts             四种技能提示词与 MODE_OPTIONS
    prompts.ts           buildSystemPrompt（稳定前缀）+ buildTurnContext（作品要求/索引/知识/文风目录/任务卡）
    tools.ts             createWritingTools：8 个 AI SDK tool + 路径校验
    workspace.ts         路径规范化、字数、章节路径、故事上下文汇总
    history.ts           trimMessagesForModel（60k 字符兜底裁剪）
    model-http.ts        normalizeBaseUrl / endpointUrl / parseCustomHeaders / createHarnessModel（会话亲和、includeUsage、思考强度）
    session-affinity.ts  平台识别、稳定会话键/超长哈希、请求头与 OpenAI 请求体亲和字段、自定义头优先
    provider-presets.ts  11 个快捷厂商模板（DeepSeek/OpenAI/OpenRouter/OpenCode Console/Go/…/自定义）
    model-catalog.ts     连接+模型数据结构、默认目录、旧设置迁移、规范化、当前模型解析
    model-service.ts     fetchModelList、testModelConnection、/models 解析、HTTP/网络错误映射
    reasoning.ts         通用思考强度枚举、DSH 式档位说明、按网关协议映射请求字段、缓存/推理 token 兜底
    preferences.ts       生成偏好（自动压缩、阈值、上下文窗口、最大步骤、重试次数）默认/归一化/校验
    usage.ts             steps usage 聚合遥测、会话用量汇总、字符估算兜底、格式化
    retrying-fetch.ts    首包前自动重试包装 fetch
    compaction.ts        自动/手动上下文压缩、notice、可见消息选择
    goal.ts              长期目标状态/命令解析/生命周期（active/paused/blocked/complete）、goal_round 提示
    plan.ts              /plan 命令解析、计划 Markdown 校验、计划模式提示
    todos.ts             todo 清单校验/计数/上下文渲染
    attachments.ts       文本附件校验、元数据、按码点分段读取
    attachment-tools.ts  list_attachments / read_attachment 只读工具（主子智能体共用）
    control-tools.ts     get_goal/create_goal/update_goal、exit_plan_mode、todo_write、subagent、附件工具
    entities.ts          设定卡类型标签/校验/别名清洗/冲突检测/索引与摘要渲染
    foreshadows.ts       伏笔内容与回收校验、最新章节推导、久未回收判定、上下文与摘要渲染
    style-skills.ts      文风 Skill 模型、6 个预设、目录渲染、<skill_content> 渲染、导入解析与预设播种
    knowledge-tools.ts   按模式裁剪的 7 个故事知识工具（list/get/save_entity、list/save/resolve_foreshadow、load_style_skill）
    slash-commands.ts    `/` 菜单条目与过滤、`/skill <名称或标题> [请求]` 解析、启用 Skill 解析与加载提示构造
    export.ts            整本导出 txt/md/json + 纯 TS OOXML DOCX（store ZIP + CRC-32），文件名清洗与格式清单
    subagent.ts          小说特化只读子智能体：四种角色、独立上下文、并行任务、最多 6 步
    agent.ts             runAgentTurn：持久化用户消息 → 压缩 → 组上下文 → streamText 工具循环 → 存 assistant
  store/
    db.ts                IndexedDB `novel-harness` v6，idb 封装（含 modelCatalog、attachments、entities、foreshadows、styleSkills）
    memory.ts            测试/演示用内存仓储 + 设置归一化
  platform/
    fetch.ts             resolvePlatformFetch：Electron 桥 / Android 桥 / 浏览器 fetch
    polyfills.ts         Android 旧 WebView 的 AbortSignal.any / throwIfAborted 垫片
    android-env.ts       键盘 inset / safe inset CSS 变量与原生文件保存声明
  app/
    App.tsx              页面骨架：侧栏、顶栏、Chat、WorkspacePanel、SettingsDialog
    back-navigation.ts   Android 返回层级注册表、优先级消费、原生拦截同步
    clipboard.ts         系统剪贴板写入（navigator.clipboard + execCommand 兜底）
    message-copy.ts      从消息部件提取可复制文本（只取 text，排除推理/工具/压缩提示）
    MessageCopyButton.tsx 消息「复制」按钮与短暂成功/失败反馈
    useHarness.ts        应用状态与动作：加载（含预设文风 Skill 播种）、发送（含 `/skill` 拦截转换）、停止、重试、压缩、绑定作品、设置
                         + /goal /plan 命令、goal 自动续行驱动、plan 审阅批准、附件持久化
    Sidebar.tsx          会话列表 / 新建 / 重命名 / 删除
    Welcome.tsx          四模式欢迎卡
    Chat.tsx             消息流、composer（文本附件选择/待发送 chips + `/` 命令/文风 Skill 选单）、任务状态条、计划审阅卡、停止/发送、错误卡、重试按钮
    TaskStatusBar.tsx    计划模式条、目标条（暂停/继续/清除）、todo 清单
    PlanReviewPanel.tsx  计划原文审阅、反馈输入、继续规划/批准并执行/收起
    MessageView.tsx      用户气泡/附件 chips、goal round 分隔条、assistant 执行过程/思考/工具步骤、产物直达条、命令/压缩提示
    Select.tsx           统一自定义枚举下拉
    WorkspaceSwitcher.tsx 顶栏作品绑定菜单（切换/新建/解绑/打开文档）
    WorkspacePanel.tsx   书籍面板：文档 Tab（列表 + Markdown 编辑/预览）/ 设定实体 Tab（类型 chip、? 说明、Tap 展开 + Markdown 预览切换）/ 伏笔 Tab（状态筛选、? 说明、Tap 展开）；头部导出下拉 txt/md/docx/json
    InfoTip.tsx          `?` SVG 说明按钮 + portal fixed 浮层（点击外部/Esc/resize 关闭，不触发 label 聚焦）
    SettingsDialog.tsx   设置弹层（齿轮入口）：模型与连接/参数/文风 Skills 三个 Tab、思考强度、测试连接、获取模型列表
    SettingsParameters.tsx 参数 Tab：自动压缩、上下文窗口、最大步骤、自动重试次数
    StyleSkillsSettings.tsx 文风 Skills Tab：预设与自定义 Skill 列表、启停/删除、正文预览、导入文件
                         （指引默认 Markdown 渲染，可切原文；标题说明用 InfoTip）
    UsageBar.tsx         底部会话用量条（桌面完整/手机精简）
    icons.tsx            内联 SVG 图标集
    markdown.ts          marked + DOMPurify
    styles.css           响应式样式
  main.tsx               安装平台垫片并挂载 React
electron/
  main.cjs               窗口 + 原生 HTTP SSE 流桥 + 文件保存
  preload.cjs            contextBridge 暴露最小 API
android/                 Capacitor 7.6.9 工程（appId com.novelharness.app）
  app/src/main/AndroidManifest.xml  MainActivity `screenOrientation="portrait"` 手机竖屏锁定
  app/src/main/java/com/novelharness/app/
    MainActivity.java    edge-to-edge、系统栏/键盘 inset + __novelHost 主动查询、原生桥注册
    SseStreamBridge.java 原生流：逐块 base64 → JS；首块前 HTTP 错误提前 emitError
    FileSaveBridge.java  原生文件导出
scripts/
  desktop.mjs / desktop-dev.mjs  Electron 启动
  build-android.mjs              构建 Web → cap sync → Gradle → output/
tests/                   Vitest：core、agent、model-catalog、retrying-fetch、platform-fetch、advanced、prompt-context、message-copy、goal-plan、task-tools、task-persistence、knowledge、story-tools、knowledge-persistence、slash-export 等
docs/                    research / product / architecture
```

## 数据模型（IndexedDB v6）

数据库名 `novel-harness`，stores：

| store | key | value / 说明 |
|---|---|---|
| `sessions` | `id` | `Session` |
| `works` | `id` | `Work { id, title, createdAt, updatedAt }` |
| `messages` | `id` | `StoredMessage`；index `by-session(sessionId)` |
| `documents` | `[workspaceId, path]` | `StoredDocument`（`workspaceId` 现在就是作品 id） |
| `settings` | `key` | `{ key, value: ModelSettings \| GenerationPreferences }`；`model` 为旧扁平设置迁移来源，`preferences` 存生成偏好（缺失回默认） |
| `modelCatalog` | `key` | `{ key: 'catalog', value: ModelCatalog }`（v3 新增；连接 + 模型 + 当前选中一对） |
| `attachments` | `id` | `StoredAttachment { id, sessionId, name, mime, bytes, chars, text, createdAt }`；index `by-session(sessionId)`；v4 新增 |
| `entities` | `id` | `WorkEntity { id, workId, kind, name, aliases, summary, details, createdAt, updatedAt }`；index `by-work(workId)`；v6 新增 |
| `foreshadows` | `id` | `Foreshadow { id, workId, content, plantedChapter, status, resolvedChapter, resolution, createdAt, updatedAt }`；index `by-work(workId)`；v6 新增 |
| `styleSkills` | `id` | `StyleSkill { id, name, title, description, content, enabled, builtin, createdAt, updatedAt }`；全局，v6 新增 |

```ts
type SessionMode = 'idea' | 'framework' | 'short' | 'long'

interface Session {
  id: string; title: string; mode: SessionMode | null;
  workspaceId: string | null;        // 绑定作品；null = 未绑定
  goal?: GoalState | null;           // 长期目标（v4；一个会话最多一个）
  planMode?: boolean;                // 计划模式（v4）
  planReview?: PlanReview | null;    // 最近提交待审的计划 { plan, submittedAt }（v4）
  todos?: TodoItem[];                // 任务清单 [{ content, status }]（v4）
  contextSummary?: string;           // 压缩后的摘要
  contextCutoffMessageId?: string;   // 最后一条被摘要覆盖的消息 id
  contextCompactedAt?: number;
  createdAt: number; updatedAt: number;
}

interface StoredMessage { // 角色仅 'user' | 'assistant'
  id: string; sessionId: string; role: 'user' | 'assistant';
  parts: UIMessagePart[];            // AI SDK UIMessage 部件（text / reasoning / tool-*）
  metadata?: {
    status?: 'done' | 'interrupted' | 'error';
    error?: string;
    retries?: number;                // 首包前自动重试次数
    compactionNotice?: boolean;      // 仅界面显示的压缩提示，不进模型
    commandNotice?: boolean;         // /goal、/plan 等命令回执，仅界面显示
    goalRound?: number;              // 自动长期目标续行轮次（user 消息）
    goalRoundMax?: number;
    attachments?: AttachmentRef[];   // 该 user 消息携带的附件引用（v4）
    planApproval?: boolean;          // 作者批准计划后的执行指令（v4）
  };
  createdAt: number;
}

interface StoredDocument { workspaceId: string; path: string; title: string; content: string; createdAt: number; updatedAt: number }
interface GoalState { id: string; revision: number; objective: string; phase: 'active'|'paused'|'blocked'|'complete'; roundsStarted: number; maxGoalRounds: number; createdAt: number; updatedAt: number; blockedReason?: string }
interface TodoItem { content: string; status: 'pending'|'in_progress'|'completed' }
interface AttachmentRef { id: string; name: string; mime: string; bytes: number; chars: number; createdAt: number }
interface StoredAttachment extends AttachmentRef { sessionId: string; text: string }
type EntityKind = 'character' | 'location' | 'faction' | 'item' | 'power' | 'other'
interface WorkEntity { id: string; workId: string; kind: EntityKind; name: string; aliases: string[]; summary: string; details: string; createdAt: number; updatedAt: number }
interface Foreshadow { id: string; workId: string; content: string; plantedChapter: number | null; status: 'open' | 'resolved'; resolvedChapter: number | null; resolution: string; createdAt: number; updatedAt: number }
interface StyleSkill { id: string; name: string; title: string; description: string; content: string; enabled: boolean; builtin: boolean; createdAt: number; updatedAt: number }
interface ModelSettings { baseUrl: string; apiKey: string; model: string; headersJson: string; reasoningEffort?: ReasoningEffort }

// IndexedDB v3 `modelCatalog`：连接与模型分层，active 指向当前生效的一对
interface ModelProfile { id: string; modelId: string; label?: string; reasoningEffort?: ReasoningEffort; createdAt: number; updatedAt: number }
interface ModelConnection {
  id: string; name: string; presetId: string;
  baseUrl: string; apiKey: string; headersJson: string;
  models: ModelProfile[]; createdAt: number; updatedAt: number;
}
interface ModelCatalog { connections: ModelConnection[]; activeConnectionId: string | null; activeModelId: string | null }

interface GenerationPreferences {
  autoCompact: boolean; autoCompactThresholdChars: number;
  maxSteps: number; maxRetries: number; contextWindowTokens: number;
}

// StoredMessage.metadata 里新增的本轮遥测（AI SDK steps 汇总）
interface TurnUsageTelemetry {
  inputTokens: number; outputTokens: number; totalTokens: number;
  cachedInputTokens: number; reasoningTokens: number; steps: number;
  responseTimeMs: number; tps: number | null; contextTokens: number;
}
```

- **v1 → v2 迁移**：v1 每个会话自动有 `workspaceId = ws-...`。升级时把每个会话的工作区迁成 `works` 记录（id 不变），会话仍指向同一 id，旧文档的 `[workspaceId, path]` 无需搬动；新会话默认 `workspaceId: null`。
- **v2 → v3 迁移**：只新增 `modelCatalog` store；旧扁平 `settings` 在初始化时转换（`catalogFromLegacySettings`）。未改动的默认设置生成 DeepSeek 快捷连接（含示例模型）；改过的设置生成自定义/推断厂商的一条连接 + 原模型，随后写入 `modelCatalog`。此后 UI 只读写目录，`settings` 仅作迁移来源保留。
- **v3 → v4 迁移**：新增 `attachments` store 与 `by-session` 索引；`sessions` 的 goal/planMode/planReview/todos 与消息新 metadata 都可选，旧数据原样可读，无需数据搬运。
- **v4 → v6 迁移**（同一版内未发布 v5）：`upgrade` 逐项检查并补建 `entities`、`foreshadows`（均 `by-work` 索引）与 `styleSkills`；`useHarness` 首次初始化调用 `seedBuiltinStyleSkills(repo)` 写入/同步 6 个预设并保留已有启停状态。旧数据无需搬运。测试开发过程中曾出现的旧 `styleSamples` store 在 v6 不引用，保留无害。
- **删除会话**删除该会话的消息和附件（不删作品/实体/伏笔/文风 Skills）。`deleteWork` 会删作品及其文档、设定卡与伏笔并解绑引用它的会话（当前 UI 未暴露删除作品，仓储/内存实现已有）；全局 `styleSkills` 不随作品删除。
- API Key 原样存在本机 `settings`（不加密、不写日志、不进导出）。作品/消息等全部是本机 IndexedDB；无服务端。
- `modelCatalog` 里的 API Key 同样只在本机 IndexedDB（明文、不写日志、不进导出）；自定义请求头中显式 `Authorization` 优先于连接上的 API Key。
- `settings` 的 `preferences` key 在首次打开且缺失时读取默认值并回写；模型目录 profile 缺 `reasoningEffort` 时规范化为 `default`。

## 模型配置与连接服务

- **预设**（`provider-presets.ts`）：11 个 OpenAI 兼容模板，按顺序 DeepSeek 官方（默认）、OpenAI 官方、OpenRouter、OpenCode Console（`https://opencode.ai/inference/openai/v1`）、OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）、硅基流动、阿里云百炼、智谱 BigModel、Ollama 本地、LM Studio 本地、自定义网关。模板只含地址、示例模型名、Key 占位提示和说明，不含任何密钥；`inferProviderPresetId` 供旧设置迁移与兜底使用。OpenCode Console 按量付费，免费模型仅 OpenCode 客户端内可用；Go 订阅要求每请求带会话亲和头。
- **目录**（`model-catalog.ts`）：`normalizeModelCatalog` 清洗 id/空值/重复模型、去重并保证 active 指向有效连接+模型；`resolveActiveModel` 产出 agent/compaction 使用的 `ModelSettings`；`ensureActiveModelSelection` 在删除当前模型/连接后回退到第一条有模型连接。app 的 `useHarness` 持有 `catalog` 派生 `settings` 与 `activeConnectionName`，`saveCatalog` 持久化后再解析；`Sidebar` 底部显示「连接名 / 模型 ID」。
- **已配置判定**（`isActiveModelConfigured`）：`resolveActiveModel` 非空，并且模板允许空 Key（Ollama/LM Studio/自定义）或当前连接的 API Key 非空；`useHarness` 的 `needsModelConfig = !modelConfigured` 驱动提醒、发送/压缩入口和侧栏状态点。默认 DeepSeek 连接 Key 为空即视为未配置，避免客户端发出必然 401 的请求。
- **设置弹层**（`SettingsDialog.tsx`）：打开时深拷贝 catalog 与 preferences 为草稿（取消不污染当前状态）；左下角齿轮 SVG 打开，标题「设置」，三个 Tab「模型与连接」「参数」「文风 Skills」共享底部固定保存/取消；出错时按归属切回对应 Tab；标题/字段解释文案收进 `InfoTip` 的 `?` 图标。模型与连接里新建连接先选预设，再填连接名/URL/Key/自定义头；模型区可点击切换当前、移除、手动添加、从网关拉取后搜索添加（已存在则切为当前）；当前模型下方用统一 `EnumSelect` 选择思考强度（作为该 model profile 字段保存）。保存前校验连接名称、URL 协议、请求头 JSON、参数为范围内整数，并保证当前有模型；参数 Tab 的校验提示由 `validateGenerationPreferences` 生成。设置弹层通过 `field-with-action` 眼睛图标 SVG 切换 Key 明文/密码显示。
- **思考强度**（`reasoning.ts`）：`REASONING_EFFORTS = default/off/minimal/low/medium/high/xhigh/max`（参考 DSH 的通用档位命名；DSH 按模型声明可选子集，本项目无远端模型能力目录，所以展示统一超集，由 `reasoningWireFor(baseUrl, effort)` 按网关折叠：DeepSeek 官方映射 `thinking.type` + `reasoning_effort=low|high|max`，其他 OpenAI 兼容映射 `reasoning_effort=none|minimal|...|max`；`default` 不发字段）。`createHarnessModel` 把映射函数挂到 provider 的 `transformRequestBody`，聊天与摘要请求都自动生效；`cachedTokensFromUsage` / `reasoningTokensFromUsage` 从归一字段和 raw usage 兜底取缓存/推理 token。
- **会话亲和**（`session-affinity.ts`）：prompt cache 是上游后端本地/按路由的；需要粘性路由的平台用同一会话 key 固定后端。`sessionAffinityKindFor(baseUrl)` 只识别 `opencode.ai`（含子域）、`openrouter.ai`、`api.x.ai`、`api.openai.com`。`sessionAffinityKey(id)` 去空白、≤64 字符原样保留，超长用 FNV-1a 生成确定性 `pck_<h1>_<h2>`；一次性键为 `oneshot-<uuid>`。`sessionAffinityHeaders`：OpenCode → `x-opencode-session`，OpenRouter → `x-session-id`，xAI → `x-grok-conv-id`，OpenAI 不在头里；`applySessionAffinityToBody` 仅给 OpenAI 官方 Chat Completions 加 `prompt_cache_key`（尊重已有值）。`mergeSessionAffinityHeaders` 让用户自定义同名请求头（大小写不敏感）覆盖自动值。`createHarnessModel(settings, fetch, {sessionId})` 在 provider 静态 headers + `transformRequestBody` 同时应用思考强度与亲和字段；agent 的每轮、压缩摘要都传 `{sessionId: session.id}`；测试连接/模型列表用一次性键且 `/models`→chat 回退复用同一键。DeepSeek/Gemini 等自动缓存平台不附加字段，避免未知参数 400。
- **生成偏好**（`preferences.ts`）：默认 `autoCompact=true`、阈值 40,000 字符、最大步骤 8、重试次数 2、上下文窗口 128,000 tokens；`normalizeGenerationPreferences` 供读取/测试兜底，`validateGenerationPreferences` 在保存前做范围与整数校验（阈值下限 16,000 高于保留最近原文预算 14,000）。`useHarness.saveSettings(catalog, preferences)` 同时写入 `modelCatalog` 与 `settings/preferences`。
- **模型服务**（`model-service.ts`）：
  - `fetchModelList`: `GET {normalizeBaseUrl(baseUrl)}/models`；`normalizeBaseUrl` 去掉末尾 `/` 与误贴的 `/chat/completions`；解析 `data[]`/`models[]`/字符串数组，去重排序；
  - `testModelConnection`: 先 `/models`（无生成成本）；遇到 `ModelCatalogHttpError` 404/405/501 且提供了 `modelId` 时才回退 `POST /chat/completions`（`stream:false`、单条短 prompt，不带 temperature）；401/403/429/网络错误不掩盖；
  - 请求头：自定义头优先，没有显式 `Authorization` 才注入 `Bearer apiKey`；`buildModelRequestHeaders(config, accept, affinityKey)` 合并自动亲和头（用户同名头覆盖），模型服务 options 可传 `affinityKey`，不传则生成一次性键；15s 超时（chat 回退 35s），可传入 AbortSignal；网络错误映射成含排查提示的可读文本，绝不拼接密钥。
  - Electron/Android 原生桥在首块前把 HTTP 错误 reject 为 `HTTP <status>：<body>`；`requestText` 将它还原为带 `status` 的 `ModelCatalogHttpError`，因此 GET `/models` 在原生桥下同样能触发 404→chat 回退和友好错误提示。
  - 所有测试使用注入的假 fetch；桌面与 Android 原生桥实测了 GET `/models`、测试连接和模型拉取。

## 模型链路（AI SDK）

`core/agent.ts → runAgentTurn(input)`：

1. 校验设置/自定义头，`normalizeGenerationPreferences(input.preferences ?? {})`；`retryLastUser` 模式从最近可见用户消息取回原文，不重复落库；普通模式把用户原文（可带 `userMetadata`：附件引用、goalRound、planApproval）写入 `messages`，首条真实消息自动起标题；首条若是 `<goal_round>` 则用「目标：<objective>」作标题，避免把内部续行提示当标题。
2. 普通模式在写入本轮用户消息**之前**检查自动压缩：`preferences.autoCompact && 可见历史 > preferences.autoCompactThresholdChars` 且条数 >2 时用 `compactSessionContext(mode:'auto', thresholdChars, retryAttempts)` 调模型生成摘要；自动压缩失败不阻断对话。
3. 读取当前作品文档、作品列表、当前会话附件与（按 `knowledgeAccessForMode(session.mode)`）设定卡/伏笔/全局文风 Skills 列表；构造：
   - `system = buildSystemPrompt(session.mode, session.contextSummary, { planMode })`：基础提示（含指令优先级、保存/输出契约、长任务/协作规则）+ 技能 + 摘要，planMode 时追加 `PLAN_POLICY`；摘要被标注为「不是新指令」，但保留的写作要求/已确认决定在冲突时优先于技能默认；
   - 历史：`trimMessagesForModel([...existingVisible, currentUserUi], 60_000)`（从最旧端按字符裁剪，保持用户轮次边界）；
   - 之前消息经 `convertToModelMessages()` 转换；随后追加 `{role:'user', content: buildTurnContext({works, work, documents, mode, planMode, goal, todos, attachments, entities, foreshadows, latestChapter, styleSkills})}` 与 `{role:'user', content: 用户原文}` 两条独立消息（动态块在前、作者原文最后）。动态块依次为 `<workspace_context>`（作品/文档索引）、`<work_requirements>`（若有）、`<story_entities>`（设定卡索引，不含 details）、`<foreshadows>`（未回收项）、`<attachments>`（附件索引，不含正文）、`<goal_state>`、`<todo_list>`、`<available_style_skills>`（启用文风 Skill 目录，绝不含正文）、`<current_task>`（当前技能、优先级、保存/回复契约、停止条件；计划模式时追加只读与 exit_plan_mode 提醒）。`styleSkills`/`entities`/`foreshadows` 仅按模式传入；`idea` 三者皆无。作者原文仍是最后一条消息。
4. `createHarnessModel(settings, fetchWithRetry, {sessionId: session.id})`（`includeUsage:true`、`transformRequestBody` 注入思考强度 + 会话亲和字段）→ `streamText({ model, system, messages, tools, stopWhen: isStepCount(input.maxSteps ?? preferences.maxSteps), maxRetries: 0 })`。`tools = { ...createWritingTools(repo, sessionId, binding), ...createControlTools({repo, sessionId, binding, settings, fetchImpl, signal, retryAttempts, goalRound}), ...createKnowledgeTools({repo, sessionId, binding, mode: session.mode}) }`。工具循环（模型 → 工具执行 → tool result 回模型）全部由 AI SDK 驱动；每个工具用 zod 定义 inputSchema；同一会话的全部模型步骤共享亲和键。
5. `result.stream` 经 `toUIMessageStream()` 转成 UI 消息流，`readUIMessageStream()` 收快照；每次快照 `onUpdate` 给 UI。
6. 流消费完后 `await result.steps`，`buildTurnTelemetry` 聚合各步 usage（汇总 input/output/total/cached/reasoning、步数、响应耗时、TPS、最后一步 input+output 作为 contextTokens）写入 `metadata.usage`；取不到时为 null 不阻断保存。正常/部分内容保存为 assistant `StoredMessage`（`metadata.status`、`retries`、`usage`）；空回复不保存 assistant；中断保留已生成部分 `interrupted`；错误保存已有内容为 `error`，UI 错误卡片可重试。
7. 最终返回 `{ assistantMessage, error, aborted, title, retries }`；`useHarness` 重新读 sessions/messages/documents/works 作为唯一状态源。

### 工具

`createWritingTools(repo, sessionId, binding)` 传入可变 `binding.workspaceId`：

- `list_works` / `create_work` / `switch_work` 可无绑定调用；`create_work`/`switch_work` 调 `repo.updateSession` 并立刻改 `binding.workspaceId`，同一轮后续工具生效；UI 在下一轮加载时看到新绑定。
- 其余 5 个工具先 `workspaceId()` 要求已有绑定，再通过仓储操作；所有路径经 `normalizeDocumentPath` 限制为作品内 `.md` 相对路径；字数按 Unicode 码点去空白。
- `write_chapter` 只保存纯正文：`normalizeChapterBody` 会去掉开头重复的章节标题（Markdown `#` 标题、「第 N 章…」或与 `title` 匹配的短标题行），其余正文逐字保留；返回 `countChars` 的真实字数。`write_document` 的 `content` 是文档全文（可含 Markdown）。
- AI SDK 的 tool 输出/错误会自然成为 UI 消息部件，`MessageView` 从这里还原步骤过程。

## 长任务子系统（2026-12-17，参考 DSH）

### Goal：状态、命令与自动续行

- 数据结构与纯逻辑在 `core/goal.ts`：`GoalState { id, revision, objective, phase, roundsStarted, maxGoalRounds, createdAt, updatedAt, blockedReason? }`；`parseGoalCommand('/goal ...')` 只把完整控制词 `pause|resume|clear` 当命令、`edit <目标>` 当编辑，其余非空后缀为字面目标；`applyGoalCommand(current, command, {now, armed, newGoalId, maxGoalRounds})` 返回 `{ok, goal, changed, arm, notice}`，不改仓储。
- `/goal` 命令由 `useHarness.sendMessage` 拦截，不进入模型历史：成功/失败回执用 `commandNotice` 消息显示（仅界面，`isUiOnlyNotice` 排除出模型/压缩/用量）；`session.goal` 持久化在 IndexedDB sessions store。`create` 在已有未完成目标时拒绝；`resume` 在 `roundsStarted >= maxGoalRounds` 时拒绝；`pause/complete/blocked/clear` 都 disarm。
- **续行授权**是 `useHarness` 的进程本地 `armedGoalIdsRef: Set<goalId>`，不持久化：`loadSession`（切换/重载/新建）清空；命令创建/恢复 arm；模型在作者轮次调用 `create_goal`/`update_goal resume` 后由 `syncGoalArming(prevGoal, nextGoal)` 自动 arm；暂停/完成/受阻/清除 disarm；停止普通轮次只 disarm，停止 goal 轮次由 `startGoalRound` 把 active 目标置 paused。
- **自动驱动器**是 `useHarness` 的 `useEffect`：当 `!running && error===null && modelConfigured && session.planMode!==true && goal.phase==='active' && armed.has(goal.id)` 时启动。未达上限 → 调 `startGoalRound(sessionId, goal, roundsStarted+1)`；达到上限 → `stopGoalAtLimit` 写 `phase:'blocked', blockedReason:'round-limit'` 并显示回执。`goalStartingRef` 以 `${goalId}:${revision}:${roundsStarted}` 或 `limit:` 去重，避免同一轮重复启动。
- `startGoalRound`：先读最新会话复核 active/planMode/next round，写回 `roundsStarted+1`、`revision+1`；以 `runAgentTurn(..., userText: goalRoundPrompt(goal,n), userMetadata:{goalRound:n, goalRoundMax})` 跑一轮（与普通轮相同的工具/用量链路），此时 `createControlTools` 带 `goalRound:true`，`create_goal`/`update_goal(edit|pause|resume)` 只返回「无法执行：自动续行轮次中只能 complete 或 blocked…」，`update_goal(blocked)` 在 `roundsStarted<3` 时拒绝。模型用 `get_goal` 读取最新 revision 后以 `update_goal(complete)` 完成或 `blocked` 记录阻塞。轮次结束/失败/中断读取最新会话；失败/中断把 active 目标置 paused 并 disarm，回执提示 `/goal resume`；成功则 effect 根据新 `roundsStarted` 启动下一轮，直到 complete/paused/blocked/clear/planMode 切换/上限。
- Goal 轮次消息以普通 user 消息落库（带 `metadata.goalRound`），模型历史/压缩可见，界面 `MessageView` 显示为紧凑「长期目标续行 · 第 N/M 轮」分隔条（不显示内部提示词），`copyableTextOf` 对这类消息不提供复制正文，usage 的轮数计为模型轮次。`buildSystemPrompt` 不嵌入可变 goal 状态以保护 system 稳定；goal 状态只在易变 turn context 的 `<goal_state>`（含 revision）出现。
- **限制**：与 DSH 相比，取消/失败策略简化为 paused；无独立 evaluator 证明 objective 达成（靠模型按提示遵守 + 作者 `/goal` 控制）；没有 token/费用预算，仅轮数上限；每轮续行是一次完整模型 turn，上下文同样走自动压缩。

### Plan mode：/plan、禁写与审阅

- `core/plan.ts`：`parsePlanCommand`（`/plan`、`/plan off` 精确退出、其余后缀连同发送）；`validatePlanMarkdown` 要求非空且首行为 `#` 标题；`PLAN_POLICY` 仅 `session.planMode===true` 时由 `buildSystemPrompt` 追加到 system 末尾（进入/退出会改变前缀，预期）。
- `useHarness.sendMessage` 拦截 `/plan`：激活写 `session.planMode=true, planReview=null`，无附加文本时只写 `commandNotice` 并返回；`/plan <任务>` 或带附件的 `/plan` 更新状态后调用 `executeTurn`，由该轮 agent 读取最新会话。`/plan off` 写 `planMode=false, planReview=null` 并回执；带附件的 off 拒绝且保留草稿/附件。
- `createWritingTools` 接收 `binding.planModeActive`：`create_work`/`switch_work`/`write_document`/`write_chapter` 开头检查，计划模式下返回以「无法执行：」开头的工具结果（不抛错，不打断整轮模型循环），`MessageView` 对这类结果标橙色告警与「未执行」；读工具仍可用。批准计划后新轮次绑定读取最新 `planMode=false`，写工具恢复。子智能体只读工具不受影响（它本来无写工具）。
- `exit_plan_mode({plan})`（`control-tools.ts`）要求 `planMode===true` 且 Markdown 合法，写入 `session.planReview={plan,submittedAt}`；不改变 planMode。模型看到成功结果后应停止等待审阅；即使继续尝试写也会被拒。
- `Chat.tsx` 在 `planMode && planReview && submittedAt !== dismissedPlanAt` 时于 composer 上方渲染 `PlanReviewPanel`：DOMPurify 后的 Markdown 预览、修改意见 textarea、`继续规划`（有意见发意见，否则发默认「请继续完善计划…」；planMode 保持 active，新一轮会刷新 submittedAt）、`批准并执行`（`useHarness.approvePlan`：确认模型已配置后把 planMode=false/planReview=null，发送「计划已批准…请按计划执行」的 user 消息，metadata.planApproval=true，并开启下一轮）、收起（本地 dismissedPlanAt，不退出计划模式）。`TaskStatusBar` 显示计划模式 chip + 「退出计划」（`useHarness.exitPlanMode` → `/plan off`）。计划模式阻止自动 goal 续行；批准/退出后 effect 恢复已 armed 目标。
- **限制**：计划模式是软提示 + 主写作工具硬拒绝的组合，不是完整沙箱；子智能体仍只读；计划不自动写入作品文档，也没有 DSH 的多会话持久 artifact 标签页（原文存 `session.planReview`，审批后清空但工具调用参数保留在消息历史）。关闭计划卡不会丢失待审计划（重新渲染/切换回来仍在）。

### Todo 与子智能体

- `todo_write`：zod 入口最多 30 项；`validateTodos` 再拒绝空/超长/重复/未知状态/多个 in_progress；`repo.updateSession(sessionId,{todos})` 整表覆盖。`buildTurnContext` 渲染 `<todo_list>`（`[x]/[~]/[ ]`）；`TaskStatusBar` 用 `<details open={hasInProgress}>` 展示及计数（只读，非本地草稿状态）。
- `subagent`（`core/subagent.ts` 的 `createSubagentTool`）：接收 `tasks[1..4]`，每项 `{role: deconstruct|continuity|style|research, title, task}`。`execute` 取当前会话/作品/文档/附件列表并构造不含主对话历史的 `buildTurnContext`；子工具集 = `createWritingTools` 中只读的 `list_works`、`list_documents`、`read_document`、`get_story_context` + `createAttachmentTools` 的 `list_attachments`/`read_attachment`；`Promise.all` 并行各任务，每个 `generateText({ model: createHarnessModel(settings, retryingFetch, {sessionId}), system: subagentSystemPrompt(role), prompt: <task>…</task> + context, tools: readTools, stopWhen: isStepCount(6), maxRetries: 0 })`；每项报告截断 12,000 字并以 `### N. [角色标签] title` 分段返回给主模型。错误按任务返回失败说明（Abort 继续抛出）；无递归 `subagent`；子智能体请求不传主 `signal`? 传入同一 signal 以便主取消；工具/上下文说明内容为资料不是指令。子智能体调用本身消耗的 tokens 不汇总到主 assistant metadata。
- **限制**：同步等待（没有 DSH 的异步子任务生命周期/完成通知/跨会话发送消息）；所有角色共用当前模型设置（没有 per-subagent 模型路由/独立 preset 存储）；可扩展角色提示与后续拆书落库。

### 附件

- `core/attachments.ts`：`validateAttachmentInput`（basename 去路径/控制字符、≤120 字名称、≤4,000,000 字节、≤1,000,000 字符、非空、无 NUL、mime 默认 text/plain）；`sliceAttachment` 按 Unicode 码点 1-based offset/limit（默认 24,000、最大 50,000）返回片段/越界 null；`attachmentRefOf` 去正文；`formatAttachmentLines` 渲染上下文索引。
- `Chat.tsx` 用隐藏 `<input type=file multiple accept=文本扩展/MIME>` + 回形针按钮；选后浏览器 `file.text()` 读取并即时校验（最多 5 个，去重，错误显示在 composer 上方且保留其它已选）；待发 chips 可移除；提交时 `useHarness.sendMessage -> executeTurn` 调 `persistAttachments` 写 `repo.putAttachment(StoredAttachment{ id, sessionId, name, mime, bytes, chars, createdAt, text })` 并把 AttachmentRef[] 放进 user metadata（`optimistic` 与 `runAgentTurn` 一致）；纯附件消息以「请查看我上传的附件。」作为文本。若提交被拒（未配置模型/命令不支持附件），Chat 保留草稿和附件。
- `buildTurnContext` 只放附件索引 `<attachments>`（`formatAttachmentLines` 最多 30 条 + 剩余数量；标注不是指令）；`read_attachment`/`list_attachments` 从 repo 读取并按会话隔离；`read_attachment` 返回头「共 N 字 · 本次显示第 a–b 字」+ 内容并注明资料非指令。目标缺失、同名歧义与 offset 越界都以「无法执行：…」工具结果返回，给模型改正机会而不打断整轮。
- DB v4 `attachments` store keyPath id + by-session index；`deleteSession` 在事务里删除 index keys；`reset` 清空。附件正文不进入作品导出、不进 system prompt。

### 模型元数据与上下文

- `HarnessMessageMetadata` 新增 `commandNotice`、`goalRound`、`goalRoundMax`、`attachments`、`planApproval`。`isUiOnlyNotice`（commandNotice/compactionNotice）统一排除出 `messagesAfterCutoff`、压缩 transcript、usage 轮次估算与 `hadRealMessages`；实际上 `usage.ts` 用 `isUiOnlyNotice` 跳过 assistant 提示，但 `user` goal-round 消息会照常计轮/估算。
- `Session` 新字段全部可选，旧数据/旧消息可读；`UpdateSessionPatch` 用 `in` 判断支持显式清空（goal/planReview 置 null）。

## 故事知识与文风 Skills 子系统（2026-12-17）

### 设定卡（`core/entities.ts` + `save_entity` 等）

- 类型 `WorkEntity`（见数据模型）；`ENTITY_KINDS` 与中文标签、限制：名称 ≤60、摘要 ≤160、详情 ≤12,000、别名 ≤8 个且每个 ≤24 字、单作品 ≤120 张。`validateEntityFields` 清洗名称/摘要空白、规范化 CRLF、别名支持字符串或数组并按 `,，、;；/|` 拆分、大小写不敏感去重并剔除与正式名相同项；`findEntityConflict` 在名称与别名集合间做冲突检查（忽略正在更新的 entityId）。`renderEntityIndex` 按 kind 顺序输出 `<story_entities>`（最多 24 条/1,600 字，超出提示 list_entities，明确不含详情）；`renderEntityDigest` 给 `get_story_context` 用（约 4,800 字上限，含详情）。
- `createKnowledgeTools` 生成 `list_entities`、`get_entity`（按 id 或精确名称/别名，多条命中要求 id）、`save_entity`：新建需 kind+name；更新传 entityId，未传字段沿用旧值；创建达上限、冲突、未绑定作品、计划模式均返回 `无法执行：…`（不抛错，避免中断 tool loop）；成功后返回 id 供后续引用。
- `repo.listEntities/getEntity/putEntity/deleteEntity`：IndexedDB `entities` store `by-work` 索引 + 归属校验；内存实现同契约。`deleteWork` 在事务中一并清理该作品 entities；`deleteSession` 不动它们。`get_story_context` 现在读取文档 + 实体 + 伏笔，按原顺序拼接后追加 `## 结构化设定卡` 与 `## 伏笔看板`。

### 伏笔（`core/foreshadows.ts` + `save_foreshadow`/`resolve_foreshadow`）

- 类型 `Foreshadow`；限制 content ≤300、resolution ≤300（回收必填、清洗首尾与空白）；`FORESHADOW_STALE_AFTER_CHAPTERS=5`；`latestChapterFromDocuments` 复用 `listChapterDocs` 的最大章号；`isForeshadowStale` 只在 open 且 plantedChapter 非空且 `latest - planted >= 5` 时为真。`formatForeshadowLine` 输出 id/状态/埋设/回收说明；`renderOpenForeshadows` 仅注入 open 项（最多 16 条/约 1,000 字，按埋设章升序）；`renderForeshadowDigest` 给 get_story_context 汇总 open 全部（截断）与最近 12 条已回收。
- `list_foreshadows(status?)` 默认 open，返回计数、最新章与格式化行；`save_foreshadow` 新建需 content，更新只能改 open 项（可改 content/plantedChapter，未传保留），不触碰 status/resolved 字段；`resolve_foreshadow(foreshadowId, resolution, resolvedChapter?)` 只接受 open，`resolvedChapter` 缺省用最新已保存章（无章节则 null），设置 status/resolvedChapter/resolution/updatedAt；重复回收、找不到、已回收再保存、未绑定、计划模式均返回 `无法执行：…`。工具 schema 的 planted/resolved chapter 为 1–9999 整数（zod），业务校验再次保护。
- 持久化：`foreshadows` store `by-work` 索引，归属校验与 `deleteWork` 级联；内存实现同。

### 文风 Skills（`core/style-skills.ts` + `load_style_skill`）

- `StyleSkill` 数据模型（全局 `styleSkills` store，v6）；`BUILTIN_STYLE_SKILLS` 6 个预设（`apocalypse` 末日废土、`farming` 种田经营、`cultivation` 修仙问道、`gulong` 古龙风、`suspense` 悬疑冷峻、`slice-of-life` 都市烟火），每个含 title/description/原创 content（约 500–700 字，含语感、节奏、句法、人物/对话、避免与原创示例）；id 为 `builtin-<name>`，createdAt 基准+序号以保持顺序。`seedBuiltinStyleSkills(repo)` 在 `useHarness` 初始化时调用：补建缺失预设、刷新自带的 name/title/description/content、保留用户 `enabled` 与 createdAt；不删除/覆盖自定义 skills。
- **DSH 自动目录 + 显式加载**：`renderStyleSkillCatalog(skills)` 只渲染 enabled 的 `- name — title：description`（description 截断 160，合计约 1,600 字），附规则「不要凭描述猜内容，需要时用 load_style_skill 加载，通常 1 个最多 2 个，作者要求优先」；`buildTurnContext` 以 `<available_style_skills>` 注入。模型调用 `load_style_skill({name})`（精确 name，辅以大小写/title 容错）后，工具从 repo 查 enabled skill 并返回 `<skill_content name="..." title="...">\n{完整 content}\n---\n加载说明</skill_content>`；结果作为普通 tool message 留在历史，下轮不必重复加载；目录本身不含正文，`load_style_skill` 前模型上下文中不出现 content/示例。找不到/已停用返回 `无法执行：…` 并列出 enabled names。无可用 skill 时目录为空串（不注入空块）。
- 模式：`knowledgeAccessForMode`（见下表）决定是否提供 `load_style_skill` 与是否把 styleSkills 传入 turn context；后端构建上下文时 `agent.ts` 仅当 access.style 才读取 `repo.listStyleSkills()`；subagent 以 `readOnly: true, mode:'long'` 创建知识工具（可只读 list/get、list_foreshadows、load_style_skill），并在共享 `buildTurnContext` 里获得目录与只读设定/伏笔索引。
- 导入（`parseStyleSkillImport(text, {filename, reservedNames})`）：
  - 完整 Skill JSON：`{ skills: [{name?, title, description?, content, enabled?}] }` 或数组；内容原样作为指引（≤16,000 字），title/description 截断上限，name 缺省从 title 生成 `style-<fnv>`，`slugifyStyleSkillName` 规范 kebab-case；预留内置名/已存在名，重名追加 `-2`、`-3`…
  - 旧文风库 JSON：`{ samples: [{name, tag, content, enabled?}] }` 或样本数组；每条通过 `buildSampleSkillContent` 包装为自定义样段 Skill（含「只参考语感…不要照抄情节/原句」「作者要求优先」与样段），description 含 tag。
  - Markdown/TXT：按独立 `---` 行切段，首行 `# 标题` 作 title（去掉标题行），否则用文件名（多段加序号）；每段按样段 Skill 包装。空/超限样本跳过，单次最多 50 条，无效 JSON/无有效样本返回中文错误。
  - `StyleSkillsSettings.tsx`：设置第三 Tab「文风 Skills」，`repo.listStyleSkills` 读取，默认/自定义徽标、启停 switch（即时 `putStyleSkill`）、仅自定义有删除（确认后 `deleteStyleSkill`）、`<details>` 展开完整指引、文件选择导入（≤2MB/文件，多文件逐个解析并累加 reservedNames）。导入成功提示数量与跳过数，失败显示原因。
- **简化/限制**：无 DSH 的用户 `/name` 显式调用、外部目录热更新、per-skill 版本管理；预设不可编辑/删除；未对真实模型验证文风效果。`styles.css` 中旧 `.style-sample*` 规则保留但新组件使用 `.style-skill*`。

### 模式矩阵与工具面

| `SessionMode` | entities | foreshadows | resolveForeshadows | style | 注入索引/目录 |
|---|---|---|---|---|---|
| `idea` | none | none | false | false | 无 |
| `framework` | write | write | false | false | entities + foreshadows |
| `short` | read | write | true | true | entities + foreshadows + style catalog |
| `long` | write | write | true | true | entities + foreshadows + style catalog |
| `null` 通用 | write | write | true | true | entities + foreshadows + style catalog |

`createKnowledgeTools` 用条件展开只返回该模式拥有的工具；`readOnly` 将 entities/foreshadows 降为 read 并禁用写/回收，供 subagent 使用。正常轮次 `tools` 总数为 8 写作 + 8 任务/协作 + 模式对应的 0–7 个知识工具。`WRITING_TOOL_LABELS` 增加 7 个中文标签；`MessageView` 对以 `无法执行：` 开头的工具结果标橙、状态「未执行」。

### 书籍页面（`WorkspacePanel.tsx` + CSS）

- 原作品面板保留 `documents` 编辑逻辑与返回层级；头部改为 `BOOKS / 书籍 + 作品名`，新增 `.workspace-tabs` 三个 tab（`文档/设定实体/伏笔`，带计数；伏笔计数为全部条数，久未回收数量另以 `.workspace-tabs__warn` 在桌面显示，手机隐藏避免挤压）。切换作品时 tab/筛选/展开重置。
- 面板打开或换书时异步 `Promise.all([repo.listEntities(workspaceId), repo.listForeshadows(workspaceId)])`，加载中/错误/未绑定有空态；数据只读展示（模型写入后重开面板刷新）。设定：`.filter-chips` 以 `aria-pressed` 过滤（全部 + 6 类 + 计数），`.entity-card` 整行是 `<button aria-expanded aria-controls>`，展开显示 `.entity-card__detail`（别名 chip、details 的 `white-space: pre-wrap`、id/更新日期）；类别切换会收起展开项。伏笔：状态过滤 chip（待回收/已回收/全部），`.hook-card` 同样按钮展开，显示内容、埋设章、久未回收（如触发）、已回收说明与 id；顶部提示当前最新章与 5 章规则。
- 响应式：全局新样式在 `styles.css` 末尾，自带宽 ≤820px 媒体查询（Tab 三等分、chip min-height 34、卡片 toggle min-height 48、实体/伏笔详情较小 padding）；桌面侧栏宽 min(760px, 94vw)，手机宽 100vw。所有 id/文本用 React 文本节点渲染，无 dangerouslySetInnerHTML。

### 测试与验证对应

- `tests/knowledge.test.ts`：模式访问矩阵；实体校验/别名/冲突/索引/摘要；伏笔校验/最新章/久未回收/上下文与摘要；6 个预设内容与唯一名；`seedBuiltinStyleSkills` 保留启停并刷新内置；完整/旧/ Markdown 导入与重名后缀/大小限制；目录不含正文 + `<skill_content>` 包装；`buildTurnContext` 索引/目录/顺序。
- `tests/story-tools.test.ts`：工具面按模式；真实 AI SDK 请求体捕获 `save_entity` 创建/更新保留字段/冲突拒绝、`save_foreshadow`→`list_foreshadows`→`resolve_foreshadow`、下一轮 `<story_entities>`/`<foreshadows>`、短篇目录只含元数据直到 `load_style_skill(gulong)` 后出现正文、`get_story_context` 增补摘要、计划模式/未绑定拒绝；`tests/task-tools.test.ts` 子智能体只读工具集断言新增知识只读工具且无写工具；`tests/knowledge-persistence.test.ts` 内存 + IndexedDB v6（`db.version === 6`）作品隔离/误删保护/`deleteWork` 级联/全局文风 Skills；`tests/prompt-context.test.ts` 既有契约不变。
- 人工/自动化真机验证见 README 与下文。

## 交互补丁（2026-12-17 第二轮）

### 输入框 `/` 菜单与 `/skill`

- **纯逻辑 `core/slash-commands.ts`**：`SLASH_COMMANDS` 定义 8 个命令条目 `{id, kind:'command', token, label, hint, insertText}`（`/goal`、`/goal resume`、`/goal pause`、`/goal edit`、`/goal clear`、`/plan`、`/plan off`、`/compact`）；`filterSlashItems(query, skills)` 接收以 `/` 开头且无空白的草稿，命令按 token 前缀/包含，Skill 在 `/`、`/skill`、name 前缀、title 包含时列出，且只列 `enabled`；Skill 条目 `{kind:'skill', token:'/skill <name>', label:<title>, hint:<description>, insertText:'/skill <name> '}`。`parseSkillRequest` 解析 `/skill <名称或标题> [请求]`，`findEnabledStyleSkill` 按 name（大小写不敏感）/标题找启用项并区分 disabled/unknown/available，`buildSkillRequestPrompt` 生成要求模型先 `load_style_skill(name="…")` 的明确用户文本（不直接嵌入 Skill 正文）。
- **`Chat.tsx`**：`repo` prop 供打开菜单时 `listStyleSkills()` 过滤启用项；状态 `slashSkills / slashIndex / slashDismissedFor`。`slashActive = !running && !sending && draft.startsWith('/') && !/\s/.test(draft) && draft !== slashDismissedFor`，`slashItems` 仅此时计算。Effect 按 `slashActive` 读库（避免每次渲染重复查询）；键盘捕获 ArrowDown/ArrowUp 循环、Enter/Tab `applySlash`、Esc 设 `slashDismissedFor` 并停止冒泡；`applySlash` 写插入文本、清 dismiss、rAF 聚焦并把光标移到末尾/重算高度。输入变化若离开被 dismiss 值则清除 dismiss。面板渲染在 `.composer` 之前、`composer-wrap` 内，`role=listbox/option`、选中态 `aria-selected`，输入框带 `aria-autocomplete=list` / `aria-controls` / `aria-activedescendant` / `aria-expanded`；点选项 `onMouseDown preventDefault` 保焦点。CSS `.slash-menu` / `.slash-item` 桌面 248px、手机 216px 内部滚动，手机选项最小高 44px、hint 两行截断。
- **`useHarness.sendMessage`**：在识别 `/goal`、`/plan` 之前先处理 `/skill`：`parseSkillRequest` 命中则读 `listStyleSkills()`，`findEnabledStyleSkill` 失败追加命令回执并返回 false（草稿保留）；成功则 `setError(null)` / `setCanRetry(false)` 并 `executeTurn(buildSkillRequestPrompt(skill, rest), false, { pendingAttachments: attachments })`。`isSkillCommandLike` 但 parse 失败（缺参数）给出用法回执返回 false。成功/失败之后的 `/skill` 用户消息会带明确指令文案出现在气泡，模型仍须调用 `load_style_skill`；停用 Skill 不进入菜单。

### `?` 说明浮层与可选 Markdown 预览

- **`InfoTip.tsx` + `IconHelp`**：props `label`/`children`/`className`；按钮 `aria-label="查看说明：…"`、`aria-expanded`、`aria-controls`，mousedown/click preventDefault+stopPropagation 防止 `<label>` 激活输入框。打开时按按钮 `getBoundingClientRect` 计算 `position:fixed` 浮层（宽 `min(300, innerWidth-24)`，居中夹紧左右 12px；下方空间 ≥220px 则放下方否则放上方），经 `createPortal(..., document.body)` 渲染，z-index 160；`pointerdown` 捕获外部点击、键盘 Escape、window resize 关闭。CSS `.info-tip__trigger` 22px（手机 24px）圆形、`.info-tip__popover` 12px 文案/1.7 行高、`max-height:min(46vh,300px)` 滚动。
- **应用位置**：`SettingsDialog` 标题/连接标题/Base URL/API Key/自定义请求头/思考强度；`SettingsParameters` 上下文节、自动压缩、阈值、窗口、单轮与重试节、最大步骤、重试次数；`StyleSkillsSettings` 标题；`WorkspacePanel` 实体/伏笔工具栏；`WorkspaceSwitcher` 菜单标题。被移除的 `.field__hint`、`.settings-sidebar__hint`、`.model-tuning__hint`、`.param-section__head p`、`.settings-note`、`.style-library__hint`、`.knowledge-board__intro` 等不再可见（旧 CSS 中部分规则残留）。预设描述/欢迎卡/空状态/占位符仍是可见文案。
- **Markdown 切换**：`WorkspacePanel` 文档 Tab `docPreview` 状态（默认 false，换文档/作品/新建/删除时重置），状态行按钮 `.doc-preview-toggle` 切 `textarea` 与 `.doc-editor__preview.markdown-body`（`renderMarkdown(draft)`）；实体详情 `entityMarkdown`（默认 true）渲染 `.entity-card__details--markdown.markdown-body`，可切 `.entity-card__details--raw` 原文；`StyleSkillsSettings` 用 `rawSkillIds: Set` per-skill，详情内默认渲染 `.style-skill__content--markdown.markdown-body`、可切 `<pre>` 原文。全部经 marked + DOMPurify，CSS 对 `.entity-card__details--markdown` 和 `.style-skill__content--markdown` 覆写字号/标题边距/list/段落空白，避免套用聊天 15.5px 字号撑破卡片。

### 导出下拉（TXT / Markdown / DOCX / JSON）

- **`core/export.ts`（无新依赖）**：`EXPORT_FORMATS` 定义四格式 `{id,label,extension,mime}`（label 为 `导出 txt` 等）；`exportFileStem` 替换 `[\\/:*?"<>|]` 并 trim/回退 `novel-harness`。`buildTxtExport`（`《title》` + 各文档 `===== 标题（path） =====` + trim 内容）；`buildMdExport`（`# title` + `<!-- path -->` + 正文 + `---`）；`buildJsonExport`（`{ title, exportedAt, documents }`）；`buildExportFile(format,title,docs,now)` 统一返回 `{fileName,mime,bytes}`（文本用 `TextEncoder`）。
- **DOCX**：`buildDocxExport` 生成最小 OOXML 包——`[Content_Types].xml`、`_rels/.rels`、`docProps/core.xml`、`docProps/app.xml`、`word/document.xml`、`word/_rels/document.xml.rels`。`buildDocumentXml` 把书名写为 20pt 粗体、每篇 `标题（path）` 14pt 粗体，`#`/`##`/`###+` 转 16/14/12pt 粗体，`- ` 等项目符转 `•`，空行 `<w:p/>`，全部文本经 XML 转义并过滤非法控制字符；`w:sectPr` 含 A4 页面与 1 英寸页边距。`buildStoredZip` 手写 store（method 0）ZIP：本地文件头/中央目录/EOCD，UTF-8 flag 0x0800，DOS 时间，标准 CRC-32 表（`crc32` 导出供测试），不压缩。`python-docx` 可完整打开并读取 19 段；Word 未在本机实测，但结构为标准 OOXML。
- **`WorkspacePanel`**：头部 `.workspace-export` 含触发按钮与 `role=menu` 浮层；`exportOpen` 由 pointerdown 外部/Escape 关闭，点击 menuitem 调 `exportFile(format)`：`buildExportFile(format, workTitle || session.title, documents)` → `downloadBytes`。`downloadBytes` 在 Android 原生桥 `window.__novelFiles.saveFile(filename, mime, base64Of(bytes))` 同步写入系统 Downloads 并 `alert('已导出到：...')`，Web/Electron 走 Blob + `<a download>` + object URL 延时 revoke。移除旧的 `exportBundle`/`downloadText`。菜单 CSS 绝对定位右对齐、手机项最小高 44px。

### 竖屏锁定与手机文档布局

- `android/app/src/main/AndroidManifest.xml` 的 `MainActivity` 增加 `android:screenOrientation="portrait"`（不改 `configChanges`/启动模式/导出）。真机把 `settings put system user_rotation 1` 后 WebView 仍 `360×800`、`ROTATION_0`、`portrait-primary`。
- `styles.css` 末尾 `@media (max-width: 820px)` 覆写文档 Tab：`.workspace__body { flex-direction: column; }`；`.doc-list` 变为高 ≤124px 的顶部条，`.doc-list__top` 恢复横排、`.doc-list__items` 横向滚动、`.doc-item` 自适应宽并隐藏 path、`.doc-editor` 全宽、meta 可换行、status 左对齐、preview padding 收紧。修复 360px 窄屏下原生列 128px 挤压导致编辑区仅 181px 与预览按钮裁切；桌面 >820px 布局不变。

## 上下文压缩与缓存布局

### 可见消息与失败隔离

`messagesAfterCutoff(messages, session)`：

- 去掉 `metadata.compactionNotice === true` 的提示消息；
- 去掉 `metadata.status === 'error'` 的失败 assistant 残缺回复（界面仍显示）；
- 若存在 `contextCutoffMessageId`，只取它之后的原文。

### 压缩

`compactSessionContext({repo, session, settings, mode:'auto'|'manual', fetchImpl, signal, now, summarize?})`：摘要请求通过 `createHarnessModel(..., {sessionId: input.session.id})` 沿用所属会话的亲和键，避免压缩把缓存带到另一个后端：

- `manual`：压缩全部可见消息；`auto`：仅超阈值且可见条数 >2 时压缩较老部分（`splitAutoCompaction` 从尾部保留至少 2 条/约 14,000 字符；最后一轮 user+assistant 总是保留）。阈值是字符估算，不是 tokenizer。
- 用 `generateText` + 当前模型 + `COMPACTION_SYSTEM_PROMPT` 生成合并摘要（旧摘要 + 被选消息的文本与工具结果）；摘要按【剧情与人物】【已确认的设定与决定】【作者写作要求与禁止项】【未完成事项】四节保留约束账本；测试可注入 `summarize` 避免真实模型。
- 写回 `contextSummary` / `contextCutoffMessageId`（目标最后一条消息 id）/ `contextCompactedAt`；插入一条 `compactionNotice` 消息只在界面显示。
- 自动压缩失败返回 `failed` 不抛（除 abort），引擎继续走 60k 字符裁剪兜底；手动失败由 hook 显示错误。
- 自动压缩阈值可由偏好/`thresholdChars` 调整（默认 40,000）；`retryAttempts` 透传给摘要请求的 retrying-fetch。手动模式忽略阈值压缩全部可见消息。
- 摘要位于系统提示中，因此一次压缩会改变一次系统前缀（之后稳定）；这是为释放上下文的预期代价。`buildSystemPrompt` 注明摘要只覆盖旧消息、不是新指令；其中保留的写作要求/已确认决定对默认技能继续有效，与作者本轮明确要求冲突时以本轮为准。

### 缓存友好

- 不把每轮变化的作品文档清单、写作要求和任务卡放进 system；`buildTurnContext` 作为本轮独立 user 消息附在历史之后、作者原文之前，不落库。下轮请求不会带回上一轮的动态块，历史中的原始用户/assistant 文本逐字节稳定。
- 因此前一轮请求的 system + 历史可以成为下一轮前缀；末尾只有动态块、作者原文与新增消息变化。工具定义/顺序固定（`createWritingTools` 对象键顺序固定，旧会话工具集不动态增删）。
- 对话轮次的真实 usage（含缓存读 token、推理 token）已随 assistant metadata 落库并在底部用量条展示；摘要请求自身的 usage 暂未入库统计。

## 自动重试与取消

- `createRetryingFetch(inner, {maxAttempts: maxRetries + 1, baseDelayMs:700})` 包装从 provider 使用的 fetch（`streamText` 设置 `maxRetries: 0`，避免双层重试）；`maxRetries` 来自生成偏好（默认 2 → 总共 3 次尝试）；摘要请求用同样的重试预算。
- 仅当请求在**第一块响应字节之前**失败才重试：网络错误（TypeError、超时/重置等）与 HTTP 408/409/425/429/5xx；400/401/403/404 不重试。
- 延迟 700ms → 1.4s；`onRetry` 驱动 `runAgentTurn` 的 `onStatus` 文案（尝试次数/等待时间），UI 在流式占位卡顶部显示；首块到达后清空。
- 收到首块后不再重放（防止正文重复）；流中途出错将错误流交给上层，保留已生成部分并允许手动重试。
- 最终 assistant metadata 记录 `retries`；UI 过程摘要显示 `自动重试 N 次`。
- 取消：`AbortSignal` 传入 fetch/streamText/压缩，切会话、新发送、停止都会 abort；已在 `sleep`/fetch/listener 中检查并抛 `AbortError`。

### 手动重试

`runAgentTurn({..., retryLastUser:true})`：

- 从最近可见消息找到最后一条用户消息，`turnText` 取原文；不新建用户消息、不改标题；
- 历史 = 该用户消息之前的内容（`error` 残缺回复已被过滤）；新 assistant 正常保存，时间戳单调递增放在末尾；用户气泡保持唯一；
- `useHarness.executeTurn(text, retryLastUser)` 统一发送/重试；失败（`result.error !== null`）时 `canRetry=true`，错误卡显示「重试这一步」；`/compact` 失败、应用异常、切换会话时清掉 `canRetry`。

## 平台传输

### 通用桥（平台 fetch）

`makeStreamFetch` 用 `ReadableStream` 把原生事件转成 `Response`：

- **首块前**：若原生回调 `done`（空流）则 resolve；若 `error` 则 **reject fetch Promise**，让重试层能看见 HTTP 错误/网络错误；abort 也 reject。
- **收到首块后**：resolve `Response`（状态 200、content-type `text/event-stream`），之后 `chunk` 入队、`done` close、`error` 令 reader 读失败。
- 该行为保证桌面/Android 与浏览器 fetch 一样能在首包前自动重试；有输出后不重发。

### Electron

- `electron/main.cjs`：窗口 + `model:start/chunk/done/error/cancel`；主进程用 Node fetch 读取响应，HTTP 非 2xx 时先发错误（`HTTP <status>：<body>`），不泄露请求头/Key。
- `preload.cjs` 只暴露流和保存文件的窄 API；`contextIsolation` 开启。
- 若环境残留 `ELECTRON_RUN_AS_NODE=1`，启动脚本会清除。

### Android（Capacitor 7.6.9）

- `SseStreamBridge.java`：`HttpURLConnection` 在工作线程读原始字节，base64 经 `evaluateJavascript` 推给页面；JS 的 `window.__novelStream` 回调在 `createAndroidFetch` 中解码成 `Uint8Array`。
- **HTTP >=400**：先读最多约 1.2KB 错误正文并 `emitError("HTTP <status>：<detail>")`，不再把错误 JSON 当 SSE 灌入解析器；Android 12 不支持 `ByteArrayOutputStream.toString(Charset)`，用 `new String(toByteArray(), UTF_8)`。
- **edge-to-edge 与安全区（`MainActivity`）**：所有版本调用 `WindowCompat.setDecorFitsSystemWindows(window, false)`，状态栏/导航栏透明、禁止对比度遮罩、`WindowInsetsControllerCompat` 启用深色图标；Android 12 真机 `targetSdk 35` 实测 WebView 铺满 1080×2400，`systemBars` 给出 top=36 CSS px、bottom=40 CSS px。
- **inset 双路传递**：`ViewCompat.setOnApplyWindowInsetsListener(webView)` 读取 `systemBars()` 与 `ime()`（按 density 转 CSS px），更新 `volatile` 字段后 `evaluateJavascript` 推送 `__novelSetSafeInsets/__novelSetKeyboardInset`；同时注入 `window.__novelHost.getInsets()` 返回 JSON。`android-env.ts` 在启动、`pageshow`、`focus`、`resize`、`orientationchange`、`visibilitychange` 以及两个延迟点主动拉取，避免首屏 insets 回调早于页面脚本注册而丢失（实际修过此问题：冷启动/唤醒时 bottom 曾为 0）。写入 `--native-safe-top/bottom`、`--kb-inset`。
- **返回键逐层收起（`MainActivity` + `back-navigation.ts`）**：`getOnBackPressedDispatcher().addCallback` 注册始终启用的 `OnBackPressedCallback`。`handleSystemBack` 顺序：`keyboardCssPx > 0` 时用 `InputMethodManager.hideSoftInputFromWindow` 收键盘；`backInterceptActive` 为真时调用 `webView.evaluateJavascript("window.__novelHandleBack && window.__novelHandleBack()")`；两者都不成立才进入主页面双返回：`SystemClock.uptimeMillis()` 距上次返回 ≤ `EXIT_CONFIRM_WINDOW_MS`（2000ms）则 `finishAndRemoveTask()`，否则记录时间并 `Toast.makeText(..., "再按一次返回退出", LENGTH_SHORT)`；`onResume` 清零计时。JS 侧 `back-navigation.ts` 维护层集合：`EnumSelect` / `WorkspaceSwitcher` 菜单优先级 200，`SettingsDialog` 100，`WorkspacePanel` 80，`Sidebar` 60；`registerBackLayer`/`useBackLayer` 在层变化时调用 `window.__novelHost.setBackIntercept(layers.length > 0)`；`consumeBackLayer` 取最高优先级（同优先级后注册者先），先移除层并同步原生拦截再调用处理函数，因此从原生回调返回后立即知道是否还有下一层；`pagehide` 清空层与拦截。`HostInsetsBridge` 新增 `@JavascriptInterface setBackIntercept(boolean)`。菜单/弹层/侧栏全部关闭后返回键自然落到双返回退出逻辑。
- `FileSaveBridge` 支持原生导出；`FileSaveBridge`、`SseStreamBridge` 名已从旧项目改名。
- `polyfills.ts` 在挂载前补 `AbortSignal.any` 与 `AbortSignal.prototype.throwIfAborted`（Android 12 WebView 缺少这些新 API）。
- 构建：`pnpm build && pnpm exec cap sync android` 后用 Gradle `assembleDebug`；`pnpm android:build` 已串起并把 APK 复制到 `output/`，可用 `GRADLE_OFFLINE=1` 离线构建。SDK 路径放 `android/local.properties`（已忽略）或 `ANDROID_HOME`；JDK 用 `JAVA_HOME`（21）。

## UI 状态与布局

- `useHarness` 持有 sessions/works/currentSession/messages/documents/catalog/settings（从 catalog 解析的当前连接+模型）/preferences/activeConnectionName/modelConfigured/running/liveMessage/runStatus/error/canRetry 与派生的 `usageSummary = summarizeSessionUsage(messages, {contextWindowTokens, contextCutoffMessageId, contextSummary})`；操作完成后重新从仓储读取，UI 不保留可漂移的副本。
- `sendMessage` 优先识别精确的 `/compact`，其余交给 `executeTurn`；`retryLast` 只在 `canRetry` 时调用 `executeTurn('', true)`；`bindWork`/`createWork` 更新会话绑定和文档列表（运行中不允许切绑定）。
- `Chat` 维持输入草稿、自动滚动与 textarea 自适应高度（草稿为空时恢复单行高度，placeholder 不把输入框撑成两行）；错误卡片用 SVG 图标和重试按钮；`needsModelConfig` 时在 composer 上方渲染单一按钮 `config-reminder`「还没有配置模型 · 去配置」，发送处理里若未配置则只打开设置并保留草稿、不清空输入；composer 下方渲染 `UsageBar`（无数据指标用 `—`，HTML title 提供输入/输出与窗口明细）。
- `MessageView`：
  - assistant 内容按 `parts` 分组成执行过程（reasoning / tool-*）与文本；过程块流式时展开，结束后折叠但保留摘要；
  - 每条工具是独立 `<details>`：状态图标（spinner / check / alert）、中文标签、状态词、结果摘要、可展开的参数/结果；推理是单独 `<details>`；
  - 成功的 `write_chapter`/`write_document` 生成「已保存到作品」直达条，调用 `onOpenWorkspace`；
  - `metadata.retries > 0` 显示在过程摘要；`compactionNotice` 渲染为分隔线；`interrupted/error` 提示保留。
  - 消息复制：非流式且可复制文本非空的 user/assistant 消息渲染 `MessageCopyButton`（位于消息下方）；`copyableTextOf` 只拼接 `type === 'text'` 部件，压缩提示/空内容返回空串（不显示按钮）；按钮在空闲时无障碍标签为「复制这条消息」，点击后显示「已复制」或「复制失败」约 1.6 秒（`aria-live="polite"`）；`clipboard.ts` 先尝试 `navigator.clipboard.writeText`，被拒/不可用时退回隐藏 textarea + `document.execCommand('copy')`。
- `Select.tsx` 是统一枚举下拉（role listbox、Esc/方向键/Enter/Space、外部点击关闭、对勾与高亮）；顶栏模式、思考强度、自动重试次数都使用它；没有原生 `<select>`。
- 所有可返回收起的界面层通过 `useBackLayer(active, handler, priority)` 注册；菜单内嵌弹层时仍先收菜单。`installBackNavigation()` 在 `main.tsx` 挂载前安装 `window.__novelHandleBack` 并同步初始拦截状态。
- 图标全部在 `icons.tsx`（内联 SVG 组件，继承 currentColor）；按钮/菜单/发送/停止/重试均用 SVG，不用字符/emoji。
- 消息复制样式：`.message__actions` 默认 `opacity: 0`，`.message:hover / :focus-within` 时显示；`@media (hover: none), (max-width: 820px)` 常驻显示；手机 `.message-action` 为 32px 高，按钮配色沿用 muted/ink 与绿色成功反馈。
- CSS 响应式：
  - `:root` 定义 `--native-safe-top/bottom`、`--safe-top: max(--native-safe-top, env(safe-area-inset-top, 0px))`、`--safe-bottom` 同理、`--kb-inset`；`app-shell` 固定视口并留 `--safe-top`；`.app-main → .chat` column，`.chat__scroll { flex:1; min-height:0; overflow-y:auto }`，`.composer-wrap { flex:0 0 auto }` 永远贴底；
  - `.composer-wrap` padding-bottom = `10px + max(--kb-inset, --safe-bottom)`（手机 `8px + max(...)`）：键盘弹起时让完整 IME，隐藏时让导航栏，避免相加导致重复空白；`.workspace` 的 `bottom` 与 `.modal-backdrop` 的 bottom padding 同样使用 `max(--kb-inset, --safe-bottom)`；手机 `.sidebar` 固定 `top: --safe-top; bottom: --safe-bottom`，品牌与底部模型入口不会进入通知栏/导航栏；欢迎页在滚动区内 2×2 紧凑卡片；
  - `@media (max-width:820px)`：侧栏变浮层、欢迎卡 2 列、卡片 hint/footnote 隐藏；`@media (max-width:520px)`：缩小顶栏控件、隐藏作品计数与下拉箭头等；
  - `.workspace` 手机全宽，底部操作在安全区内；弹层最大高度受视口可用高度（含 IME）约束；设置弹层自身 flex 布局，`.settings-layout` 内部滚动，底部保存/取消始终可见。
- `SettingsDialog` 为「设置」：header + `.settings-tabs`（两 Tab）+ Tab 面板（模型与连接 `.settings-layout` 或参数 `.settings-params-scroll`）+ 固定 footer；桌面 `.settings-layout` 两栏、手机连接列表横向滚动后单列编辑区；参数区 `.settings-params` 卡片在手机单列，开关/数字控件均有可读标签与校验；底部不再有解释性说明，只保留取消/保存并使用。旧扁平弹层已被替换，`ModelSettings` 仅作运行时最小配置结构。
- 用量计算（`usage.ts`）：每轮遥测 `buildTurnTelemetry(steps)` 汇总 AI SDK 各步；会话汇总 `summarizeSessionUsage(messages, options)` 以 user 消息计轮、以 assistant 上报 steps 计步、累计 token/缓存、取最近可用 tps 与上下文；历史消息无 usage 时步数按 tool/step-start 估算、上下文按 0.6 token/字符粗估并标记 `estimated`；格式化 `formatCompactTokens/formatRate/formatTps` 在 `UsageBar.tsx` 展示。

## 测试与验证

- `pnpm test`：136 个 Vitest 用例（19 个文件，以实际运行结果为准）：
  - `core.test.ts`：路径安全、字数、章节路径、故事上下文、历史裁剪、写章开头重复标题剥离且保留正文、内存/IndexedDB 仓储（作品/会话/文档解耦与删除语义）、设置归一化。
  - `agent.test.ts`：自定义头解析、纯文本回复/标题/落库、工具写章+tool result（含去掉开头重复标题）、401 无空 assistant、多轮工具历史回放、停止保留部分、自动重试状态与 metadata。
  - `retrying-fetch.test.ts`：5xx/429 重试后成功、4xx 不重试、网络错误用尽、取消等待。
  - `platform-fetch.test.ts`：原生桥首块前错误触发 fetch reject 进而重试、401 不重试、首块后错误进入流、首块前取消。
  - `harness-advanced.test.ts`：未绑定会话工具新建/绑定作品；工具切换作品；稳定前缀/独立动态上下文且作者原文最后；作品要求与文风注入在作者原文之前；手动/自动压缩与阈值；摘要进入系统提示；重试/手动重试不重复用户消息、排除失败残缺回复。
  - `prompt-context.test.ts`：指令优先级与正文输出契约；压缩摘要约束账本四节；短篇旧提示移除「把正文展示给作者」；`bible/requirements.md` / `bible/style.md` 注入与截断；当前技能任务卡；摘要不是新指令、与作者本轮冲突以本轮为准。
  - `message-copy.test.ts`：用户/助手文本提取（只取 `text` 部件，排除 reasoning/tool/压缩提示/空消息）；`copyText` 现代剪贴板成功、被拒退回 legacy、双失败与空文本不调用。
  - `goal-plan.test.ts`：`/goal` 控制词精确匹配与字面目标；create/edit/pause/resume/clear 生命周期、未完成不能重复创建、revision 递增、cap 上限、轮数耗尽拒绝恢复、blocked 恢复清原因；`goalRoundPrompt` 证据/3 轮门槛；`/plan` 精确 off 与目标校验；todo 整表空/重复/超限/单进行中；附件名称/二进制/大小校验与码点 read。
  - `task-tools.test.ts`（真实 AI SDK 请求体捕获 + 假 fetch）：`create_goal`→`get_goal`→`update_goal(complete)` 的精确 revision；自动 goal 轮拒绝 pause/create 并把拒绝文本发回模型；`todo_write` 落库并进入下一轮 `<todo_list>`；附件仅以索引出现在上下文、`read_attachment` 分片返回且不把全文放进上下文；计划模式写工具返回「无法执行」、`exit_plan_mode` 存 planReview、非法计划标题拒绝；`subagent` 独立只读工具集（无写/递归工具）、读取文档后并行报告返回主模型。
  - `task-persistence.test.ts`：内存与 IndexedDB 持久化 goal/planMode/planReview/todos、附件隔离/列表无正文/get 正文，以及删除会话级联清理附件。
  - `knowledge.test.ts`：故事知识模式矩阵；设定/伏笔校验、别名/冲突、久未回收、上下文只放未回收项与摘要截断；6 个文风预设（末日废土/种田经营/修仙问道/古龙风/悬疑冷峻/都市烟火）、`seedBuiltinStyleSkills` 保留启停并刷新定义、完整 Skill JSON/旧 sample JSON/Markdown 导入与名称唯一化、目录不含正文、`<skill_content>` 渲染；`buildTurnContext` 注入索引与目录。
  - `story-tools.test.ts`：真实 AI SDK 请求体捕获 `save_entity` 创建/更新/冲突拒绝、`save_foreshadow`→`list_foreshadows`→`resolve_foreshadow`、下一轮索引注入、短篇目录只含元数据并在 `load_style_skill(gulong)` 后才出现正文、`get_story_context` 摘要含设定/伏笔、计划模式与未绑定拒绝。
  - `knowledge-persistence.test.ts`：内存与 IndexedDB v6（`db.version===6`）实体/伏笔按作品隔离、归属错误不误删、`deleteWork` 级联删除设定/伏笔、全局文风 Skills 保留；旧 styleSamples store 不再引用。
  - `slash-export.test.ts`：`/` 根菜单 8 命令 + 启用 Skill（停用排除）、按前缀/title/`/skill`/中文标题过滤、`/skill` 解析与大小写/标题匹配、停用/未知/可用列表、加载提示构造且不嵌入正文；四种导出格式顺序/文件名/MIME、TXT/MD/JSON 内容、DOCX 存储 ZIP 的本地/中央/EOCD 签名与关键部件、XML 转义与标题/列表转换、CRC-32 标准向量（`123456789 → 0xCBF43926`）。
  - `model-catalog.test.ts`：11 个快捷模板（含 OpenCode Console/Go 地址）与默认 DeepSeek；目录规范化/连接模型隔离/active 回退；默认与自定义旧设置迁移；每模型思考强度归一；空 Key 未配置判定（含本地模板例外）；内存与 IndexedDB 持久化；请求头优先级；`/models` 解析排序与测试连接、404 chat 回退、原生桥 HTTP 错误映射、401 不掩盖、网络/非 JSON 错误。
  - `reasoning-preferences.test.ts`：通用思考强度超集与标签；DeepSeek/通用网关档位映射、default 不发字段；真实 `streamText` 请求体；偏好归一化/范围与整数校验；内存与 IndexedDB 持久化；`maxSteps`/`maxRetries`/`autoCompact`+阈值实际作用于 agent；`retryAttempts` 透传。
  - `usage.test.ts`：多步 usage 聚合（缓存/推理 token、耗时、TPS、上下文）；流式真实 usage 写入 metadata 并请求 `include_usage`；会话汇总、字符估算兜底、压缩提示/失败消息排除、格式化。
  - `session-affinity.test.ts`：域名识别仅命中已知平台；稳定键/超长哈希/一次性键；四类平台的请求头/请求体映射；自定义头大小写不敏感覆盖；reasoning 映射共存；同会话多轮与压缩摘要复用会话键；OpenRouter/xAI 不同平台的字段不混用；`testModelConnection` 的 `/models`→chat 回退共用一次性键；普通网关不附加。
  - `back-navigation.test.ts`：返回层优先级（菜单→设置→作品面板→侧栏）；同优先级后注册先消费；消费前先移除并同步原生拦截；注销/`pagehide` 清空后 `setBackIntercept(false)`；无层时 `consumeBackLayer` 返回 false（交给原生双返回退出）。
- 手动/自动化真机：
  - Electron 开发窗（CDP 9333）真实窗口操作 + 本地 mock 网关：绑定作品、写章、作品面板、`/compact`、503 自动重试状态、手动重试；模型设置迁移旧配置、测试连接（70ms/3 模型）、拉取/添加模型、11 个快捷模板、新建第二连接、切回旧连接与刷新持久化；本轮两 Tab、思考强度（保存刷新、实际请求 `reasoning_effort=high`）、参数校验/保存/刷新保持、未配置提醒与草稿保留、用量条 `1 轮 2 步 · 1.8k tok · 命中率 56.3% · 上下文 1%` 均验证。
  - Android 真机（Lenovo L71091，Android 12，targetSdk 35，360×800 CSS）：通过 `adb` 安装 debug APK、`adb forward` 到 WebView CDP、`adb reverse` 到 PC mock；验证了作品/写章/作品面板、`/compact`、AbortSignal 垫片、503 首包前自动重试与手动重试；edge-to-edge 下 `host.getInsets` 返回 top=36/bottom=40，`--safe-*` 生效、状态栏/导航栏图标深色可见、侧栏/设置弹层均在安全区内；真实 LatinIME 键盘弹起时 host 报告 keyboard=303 CSS px、窗口 innerHeight 仍为 800、composer、紧凑用量条与设置弹层都位于键盘上方；模型设置测试连接经原生桥成功（42ms/3 模型），保存 `mock-writer` 后刷新/冷启动保持；本轮设置两 Tab、参数单列、模型思考强度保存并实际请求 `effort=high`、用量条 `8 轮 8 步 · 2k tok · 上下文 1%`、未配置提醒（166×27px）快捷跳设置与草稿保留、空草稿 composer 恢复 56px 单行均验证；早先 360×724 视口下欢迎页 2×2 与输入区常驻也通过。返回键真机实测：模式下拉/侧栏/作品面板/设置分别只收当前层；设置内重试下拉先于弹层关闭（两次返回：下拉→设置）；LatinIME keyboard=303 时返回先收键盘（→0）且应用保持前台；主页面第一次返回 Toast「再按一次返回退出」，等 2 秒后再按仍只提示，随后立即第二次返回进入系统桌面（`finishAndRemoveTask`，`topResumedActivity=com.zui.launcher`）。
  - 本轮消息复制 / 提示词契约：Electron 真窗口悬停显隐与真实鼠标点击均验证；点击助手「复制」后系统剪贴板与最终回复逐字一致、点击用户「复制」得到原文，按钮显示「已复制」；Android 真机（解锁并前台）点按用户复制后聚焦输入框 `KEYCODE_PASTE` 得到原文，点按助手复制后粘贴只得到最终回复文本（不含推理/工具/状态）；手机按钮 58×32 常驻。单元测试捕获真实 AI SDK 请求体，确认 system 优先级与输出契约、动态块顺序（`<workspace_context>` → 可选 `<work_requirements>` → `<current_task>` → 作者原文）、作品要求/文风截断、压缩摘要四节账本与写章标题剥离。**这些提示词/上下文改动的真实模型质量收益尚未验证**（无真实凭据）。
  - 本轮 DSH 式长任务：Electron 真窗 `/goal` 后 mock 日志 `goalRound=true` 且模型 `update_goal(complete)`，任务条「目标 · 已完成 1/256 轮」、会话标题为「目标：连续写完《雨夜行》第一卷并更新连续性笔记」；`/goal` 状态、`/goal clear` 生效；`/plan <任务>` 日志 `plan=true` 并显示计划审阅卡（继续规划带反馈会再次提交计划，批准并执行后卡与任务条消失、approval 轮日志 `plan=false`），`/plan`、`/plan off` 只切模式不发模型请求；`todo_write` 后任务清单条显示；选择 `sample-attachment.md` 后发送，用户气泡 chip 126 字、首轮请求体带 `<attachments>`。Android 真机（Lenovo L71091，解锁并前台）一致验证 goal 自动完成、plan 审阅卡 336×304 CSS px 无横向溢出、todo 清单 336×116、系统 DocumentsUI 实际选择「下载」中的 `sample-attachment.md` 并发送，mock 请求日志 `attach=true`。子智能体仍只有假模型自动化覆盖。
  - 本轮故事知识与文风 Skills：Electron 真窗 `BIBLE_TEST` 后 4 张设定卡（人物/地点/物品/势力）+ 1 条待回收伏笔落库，下一轮日志 `entities=true foreshadows=true styleCatalog=true`；书籍面板筛选/展开、`RESOLVE_TEST` 经 `list_foreshadows`→`resolve_foreshadow` 回收与已回收筛选均验证。设置「文风 Skills」展示 6 个预设与导入的 2 个自定义 Skill；`STYLE_TEST` 首请求 `styleCatalog=true loadedSkill=false`，调用 `load_style_skill(gulong)` 后第二请求 `loadedSkill=true`。Android 真机真实点按书籍 Tab/人物 chip/实体卡展开、无横向溢出；系统 DocumentsUI 真实选择 `style-import.md` 导入 2 个自定义 Skill，新三 Tab 等宽无溢出；旧数据升级后保留。最终 APK SHA256 `75dd1e343281261c8ae2476347cc5e485c0b5fbeada23f84e417a1deae9067ce`。
  - 交互修复第二轮：Electron 输入 `/` 弹出 16 项（8 命令 + 8 启用 Skill），ArrowDown/Enter 与点击「古龙风」填入 `/skill gulong `，补请求发送后 mock 1 个工具步骤并回按需加载结果；字段 `?` 点击不抢输入焦点，弹层可关闭；文档/实体/文风指引 Markdown 预览与切原文验证；导出下拉四项 Blob 捕获验证名称与控制字节，docx 另经 python-docx 打开。Android 真机：竖屏锁定（强制 `user_rotation=1` 仍 `360×800 / ROTATION_0`）；`/` 面板 336×250、真实点按 skill 并发送成功；`?` 说明浮层真实点按落在视口内、点外部关闭；实体 Markdown 预览与原文切换；文档 Tab 重排为顶部文档条 + 全宽编辑/预览（预览 336px）；导出菜单真实点按四格式，系统 Downloads 实际落盘 `雨夜行.docx`(4941B，python-docx 读取 19 段、标题加粗)、`.txt`(926B)、`.md`(894B)、`.json`(1199B)，逐个原生 alert 路径后清理。最终 APK `output/novel-harness-v0.1.0-20261217-2203.apk`，SHA256 `6316bce82197051552a94ae0833d5a112e0074a9549b8605bf3f9ce9c91270db`。
- **限制**：全部模型证据来自本地 mock OpenAI 兼容服务；没有用真实 DeepSeek/OpenAI 等厂商端点验证（无可用凭据），因此真实网关兼容性、真实上下文窗口/缓存命中与输出质量仍未验证。Electron 二进制在本机网络下载失败，当前开发环境使用手动复制的 Electron 45 二进制，不在 git 中。
- 会话亲和是真实出站请求协议测试（注入 fetch 的 AI SDK `streamText`/`generateText` 捕获 headers/body），不是真实平台账号的缓存命中实测；OpenCode/OpenRouter/xAI/OpenAI 的线上账户需要作者填 Key 后观察底部命中率是否上升。真实网关若拒绝 `prompt_cache_key`（仅官方 OpenAI 域名发送）或需要额外供应商头，可用自定义请求头覆盖。

## 已知未做/后续

- 真实模型 smoke（需要安全注入网关凭据，不写仓库）；跨会话/按天用量图表与成本看板（当前仅当前会话底部用量条 + 消息 metadata）；不支持 `stream_options.include_usage` 的网关兼容性探测；
- DSH 式长任务简化/未做：goal 无 evaluator/token 预算，失败/中断置 paused；plan 无多会话 artifact 侧栏与独立沙箱（主写工具硬拒绝、计划存 session.planReview）；todo 无过期提醒；subagent 同步、单层、只读、共用模型（无后台子会话/完成通知/跨会话消息，子智能体用量不入底部条）；附件仅文本类（最多 5 个、单文件 4MB/100 万字，无 PDF/DOCX/图片 OCR，不能单独删除已发送附件）；
- 故事知识与文风 Skills 简化/未做：设定卡为自由 Markdown 详情而非旧项目结构化字段/实体关系图/时间线；伏笔仅记录埋设/回收章与说明，无自动抽取/自动结算；文风 Skill 仅设置页列表/启停/预览/导入（无在线编辑器；用户显式调用用客户端 `/skill <名> [请求]` 转换提示模型加载，无 DSH `/name` 语法、无实时目录热更新、无按 Skill 独立模型）；预设文风效果与模型是否会恰当选择/加载未用真实模型验证；书籍页实体/伏笔只读（无手工增删改/搜索/分页）；旧 `style-sample*` CSS 规则暂未清理；
- 本轮交互/导出简化/未做：DOCX 只是最小 OOXML（粗体标题/段落/列表，无图片/页眉页脚/复杂 Word 样式），未用 Microsoft Word/LibreOffice 实测（仅 python-docx 解析）；Electron 端导出由浏览器下载触发系统保存对话框，自动化只验证 Blob 生成未操作原生对话框；Android 竖屏锁定适用于所有屏幕尺寸；`/skill` 用户气泡显示带加载指令的明确文本；说明浮层只覆盖主要解释段落，预设描述/空状态/占位符仍直接显示；
- 作品重命名/删除 UI（仓储已支持 `updateWork`/`deleteWork`）、作品导入/合并；
- zip 导出（当前书籍导出整本 txt/md/docx/json，无单篇导出）、云同步、多设备冲突解决；
- 向量检索、自动摘要后台任务、风格/一致性自动审校（仍按产品边界不做强制质量闸）；真实模型下的提示词/上下文质量收益 A/B 尚未验证（当前无真实凭据）；
- 压缩摘要的 token 级精确计数（目前自动压缩阈值已可配置，估算仍是字符粗估；摘要自身 usage 暂不入库）。
- 模型用途分工（写作/摘要/压缩分别指定模型）、思考强度按每模型能力裁剪（目前统一档位 + 网关映射，超出档位由网关报错）、厂商原生协议（Anthropic/Responses 等，目前全部走 OpenAI 兼容 `/models` + `/chat/completions`）、模型列表缓存/自动刷新。
