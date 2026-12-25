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
    types.ts             Session（goal/planMode/planReview/todos）/ Work / WorkEntity / Foreshadow / Skill（name/title/description/content/enabled/builtin/modes）/ StoredMessage（metadata.displayText/invokedSkill）/ StoredAttachment / ModelSettings
    repository.ts        仓储接口（会话、消息、作品、文档、附件、设定卡、伏笔、全局 Skills `listSkills/putSkill/deleteSkill`、旧设置、模型目录、生成偏好）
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
    session-mode.ts      创作模式唯一枚举（SessionMode 常量+类型、SESSION_MODES/LABELS、normalizeSkillModes、skillAppliesToSessionMode）
    skills.ts            通用 Skill 模型、6 个文风预设、validateSkillInput、目录/<skill_content>、Frontmatter/JSON 导入、只补缺失的预设播种
    markdown-edit.ts     轻量 Md 编辑器纯文本选区变换（粗体/标题/列表/引用/代码/链接/分隔线）
    knowledge-tools.ts   7 个故事知识工具（设定/伏笔按模式裁剪；load_skill 始终暴露并校验 enabled+适用模式）
    slash-commands.ts    `/` 菜单（系统命令 + 当前模式启用 Skill 的 /<命令>）、parse/resolveSkillInvocation、拒绝文案、显式加载内联 prompt、旧 /skill 迁移检测
    export.ts            整本导出 txt/md/json + 纯 TS OOXML DOCX（store ZIP + CRC-32），文件名清洗与格式清单
    subagent.ts          小说特化只读子智能体：四种角色、独立上下文、并行任务、最多 6 步
    agent.ts             runAgentTurn：持久化用户消息 → 压缩 → 组上下文 → streamText 工具循环 → 存 assistant
  store/
    db.ts                IndexedDB `novel-harness` v7，idb 封装（含 modelCatalog、attachments、entities、foreshadows、skills；v6→v7 迁移旧 styleSkills）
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
    useHarness.ts        应用状态与动作：加载（seedBuiltinSkills 只补缺失）、发送（系统命令后解析 /<command>：显式内联 Skill 或回执保留草稿）、停止、重试、压缩、绑定作品、设置
                         + /goal /plan 命令、goal 自动续行驱动、plan 审阅批准、附件持久化
    Sidebar.tsx          会话列表 / 新建 / 重命名 / 删除
    Welcome.tsx          四模式欢迎卡
    Chat.tsx             消息流、composer（文本附件 + `/` 命令/当前模式适用 Skill 选单，token 即 /<命令>）、任务状态条、计划审阅卡、停止/发送、错误卡
    TaskStatusBar.tsx    计划模式条、目标条（暂停/继续/清除）、todo 清单
    PlanReviewPanel.tsx  计划原文审阅、反馈输入、继续规划/批准并执行/收起
    MessageView.tsx      用户气泡/附件 chips、goal round 分隔条、assistant 执行过程/思考/工具步骤、产物直达条、命令/压缩提示
    Select.tsx           统一自定义枚举下拉
    WorkspaceSwitcher.tsx 顶栏作品绑定菜单（切换/新建/解绑/打开文档）
    WorkspacePanel.tsx   书籍面板：文档 Tab（列表 + Markdown 编辑/预览）/ 设定实体 Tab（类型 chip、? 说明、Tap 展开 + Markdown 预览切换）/ 伏笔 Tab（状态筛选、? 说明、Tap 展开）；头部导出下拉 txt/md/docx/json
    InfoTip.tsx          `?` SVG 说明按钮 + portal fixed 浮层（点击外部/Esc/resize 关闭，不触发 label 聚焦）
    SettingsDialog.tsx   设置弹层（齿轮入口）：模型与连接/参数/Skills 三个 Tab、思考强度、测试连接、获取模型列表
    SettingsParameters.tsx 参数 Tab：自动压缩、上下文窗口、最大步骤、自动重试次数
    SkillsSettings.tsx   Skills Tab：列表（/命令、预设/自定义、模式 badges、启停、编辑、自定义删除）、轻量 Md 编辑器（工具条+实时预览+模式多选+校验）、导入
    WorkspacePanel.tsx   书籍面板（文档 Markdown 编辑/预览、设定实体/伏笔、四格式导出；导出标题只取作品/文章标题）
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

## 数据模型（IndexedDB v11；本轮不升版）

数据库名 `novel-harness`，stores：

| store | key | value / 说明 |
|---|---|---|
| `sessions` | `id` | `Session` |
| `works` | `id` | `Work { id, title, description, tags, createdAt, updatedAt }`；旧记录读取时 `description` 补空串、`tags` 补空数组并按同一规则归一化 |
| `messages` | `id` | `StoredMessage`；index `by-session(sessionId)` |
| `documents` | `[workspaceId, path]` | `StoredDocument`（`workspaceId` 现在就是作品 id） |
| `settings` | `key` | `{ key, value }`；`model` 为旧扁平设置迁移来源，`preferences` 存生成偏好（缺失回默认），插件配置使用 `plugin:<插件 id>`（`plugin:web-search` 存联网搜索；旧 `webSearch` 只在新键缺失时读取回退） |
| `modelCatalog` | `key` | `{ key: 'catalog', value: ModelCatalog }`（v3 新增；连接 + 模型 + 当前选中一对） |
| `attachments` | `id` | `StoredAttachment { id, sessionId, name, mime, bytes, chars, text, createdAt }`；index `by-session(sessionId)`；v4 新增 |
| `entities` | `id` | `WorkEntity { id, workId, kind, name, aliases, summary, details, createdAt, updatedAt }`；index `by-work(workId)`；v6 新增 |
| `foreshadows` | `id` | `Foreshadow { id, workId, content, plantedChapter, status, resolvedChapter, resolution, createdAt, updatedAt }`；index `by-work(workId)`；v6 新增 |
| `skills` | `id` | `Skill { id, name, title, description, content, enabled, builtin, modes: SessionMode[], createdAt, updatedAt }`；全局，v7 新增（旧 `styleSkills` 记录迁入后不再读写） |

```ts
import { SessionMode } from './session-mode.js' // idea / framework / short / long；const object + union type 同文件枚举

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
interface Work { id: string; title: string; description: string; tags: string[]; createdAt: number; updatedAt: number }
interface GoalState { id: string; revision: number; objective: string; phase: 'active'|'paused'|'blocked'|'complete'; roundsStarted: number; maxGoalRounds: number; createdAt: number; updatedAt: number; blockedReason?: string }
interface TodoItem { content: string; status: 'pending'|'in_progress'|'completed' }
interface AttachmentRef { id: string; name: string; mime: string; bytes: number; chars: number; createdAt: number }
interface StoredAttachment extends AttachmentRef { sessionId: string; text: string }
type EntityKind = 'character' | 'location' | 'faction' | 'item' | 'power' | 'other'
interface WorkEntity { id: string; workId: string; kind: EntityKind; name: string; aliases: string[]; summary: string; details: string; createdAt: number; updatedAt: number }
interface Foreshadow { id: string; workId: string; content: string; plantedChapter: number | null; status: 'open' | 'resolved'; resolvedChapter: number | null; resolution: string; createdAt: number; updatedAt: number }
interface Skill { id: string; name: string; title: string; description: string; content: string; enabled: boolean; builtin: boolean; modes: SessionMode[]; createdAt: number; updatedAt: number }
interface ModelSettings { baseUrl: string; apiKey: string; model: string; headersJson: string; reasoningEffort?: ReasoningEffort; cacheControl?: boolean }
interface WebSearchSettings { apiKey: string; baseUrl: string; enabled: boolean } // 默认 '' + 'https://api.deepseek.com' + false；旧数据缺 enabled 按 Key 推断

// IndexedDB v3 `modelCatalog`：连接与模型分层，active 指向当前生效的一对
interface ModelProfile { id: string; modelId: string; label?: string; reasoningEffort?: ReasoningEffort; createdAt: number; updatedAt: number }
interface ModelConnection {
  id: string; name: string; presetId: string;
  baseUrl: string; apiKey: string; headersJson: string; cacheControl: boolean;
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
- **v4 → v7 迁移**：v4→v6 补建 `entities`、`foreshadows`（均 `by-work` 索引）与旧 `styleSkills`；**v6→v7** 新建 `skills`（keyPath `id`），升级事务读取旧 `styleSkills` 全部记录，`normalizeStoredSkill({...row, modes: row.modes ?? []})`（内置缺失回退 `[short,long]`，自定义回退四模式）后写入并保留 id/name/title/description/content/enabled/builtin/createdAt/updatedAt；旧 store 保留但不再读写。`seedBuiltinSkills` 启动只补缺失预设 id，不覆盖作者编辑；`knowledge-persistence.test.ts` 用临时 IndexedDB 验证 v6 行迁入与编辑保留。
- **删除会话**删除该会话的消息和附件（不删作品/实体/伏笔/Skills）。`deleteWork` 会删作品及其文档、设定卡与伏笔并解绑引用它的会话（当前 UI 未暴露删除作品，仓储/内存实现已有）；全局 `skills` 不随作品删除。
- API Key 原样存在本机 `settings`（不加密、不写日志、不进导出）。作品/消息等全部是本机 IndexedDB；无服务端。
- `modelCatalog` 里的 API Key 同样只在本机 IndexedDB（明文、不写日志、不进导出）；自定义请求头中显式 `Authorization` 优先于连接上的 API Key。
- `settings` 的 `preferences` key 在首次打开且缺失时读取默认值并回写；模型目录 profile 缺 `reasoningEffort` 时规范化为 `default`。
- **2026-12-24 数据变更不升 DB 版本**：`works` 仍按 `id` 单键存储，`Work` 新增 `description`/`tags`，内存与 IndexedDB 读取/创建/更新都通过 `normalizeWorkRecord` 归一化（旧记录按空简介、空标签返回；标签去空、忽略大小写去重保留首次写法、每个 ≤20 字、最多 10 个；简介 ≤500 字）。`settings` 的插件配置使用通用键 `plugin:<id>`（`plugin:web-search` 存联网搜索；旧 `webSearch` 只作新键缺失时的读取回退），两个仓库提供通用 `getPluginSettings` / `savePluginSettings`。`WorkEventType` 增加 `entity_deleted`、`foreshadow_deleted`、`memory_updated`、`memory_deleted`、`document_edited`、`document_deleted`；仓储新增批量删除路径批注 `deleteReviewAnnotationsForPath`。模型连接与作品导出不受影响。

## 模型配置与连接服务

- **预设**（`provider-presets.ts`）：11 个 OpenAI 兼容模板，按顺序 DeepSeek 官方（默认）、OpenAI 官方、OpenRouter、OpenCode Console（`https://opencode.ai/inference/openai/v1`）、OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）、硅基流动、阿里云百炼、智谱 BigModel、Ollama 本地、LM Studio 本地、自定义网关。模板只含地址、示例模型名、Key 占位提示和说明，不含任何密钥；`inferProviderPresetId` 供旧设置迁移与兜底使用。OpenCode Console 按量付费，免费模型仅 OpenCode 客户端内可用；Go 订阅要求每请求带会话亲和头。
- **目录**（`model-catalog.ts`）：`normalizeModelCatalog` 清洗 id/空值/重复模型、去重并保证 active 指向有效连接+模型；连接级 `cacheControl`（主动写缓存）缺失时归一为 `false`，`cloneModelCatalog` 与存储往返保留该字段；`resolveActiveModel` 产出 agent/compaction 使用的 `ModelSettings`（含 `cacheControl`）；`ensureActiveModelSelection` 在删除当前模型/连接后回退到第一条有模型连接。app 的 `useHarness` 持有 `catalog` 派生 `settings` 与 `activeConnectionName`，`saveCatalog` 持久化后再解析；`Sidebar` 底部显示「连接名 / 模型 ID」。
- **已配置判定**（`isActiveModelConfigured`）：`resolveActiveModel` 非空，并且模板允许空 Key（Ollama/LM Studio/自定义）或当前连接的 API Key 非空；`useHarness` 的 `needsModelConfig = !modelConfigured` 驱动提醒、发送/压缩入口和侧栏状态点。默认 DeepSeek 连接 Key 为空即视为未配置，避免客户端发出必然 401 的请求。
- **设置弹层**（`SettingsDialog.tsx`）：打开时深拷贝 catalog 与 preferences 为草稿（取消不污染当前状态）；左下角齿轮 SVG 打开，标题「设置」，三个 Tab「模型与连接」「参数」「Skills」共享底部固定保存/取消；出错时按归属切回对应 Tab；标题/字段解释文案收进 `InfoTip` 的 `?` 图标。模型与连接里新建连接先选预设，再填连接名/URL/Key/自定义头；模型区可点击切换当前、移除、手动添加、从网关拉取后搜索添加（已存在则切为当前）；当前模型下方用统一 `EnumSelect` 选择思考强度（作为该 model profile 字段保存）。保存前校验连接名称、URL 协议、请求头 JSON、参数为范围内整数，并保证当前有模型；参数 Tab 的校验提示由 `validateGenerationPreferences` 生成。设置弹层通过 `field-with-action` 眼睛图标 SVG 切换 Key 明文/密码显示。
- **思考强度**（`reasoning.ts`）：`REASONING_EFFORTS = default/off/minimal/low/medium/high/xhigh/max`（参考 DSH 的通用档位命名；DSH 按模型声明可选子集，本项目无远端模型能力目录，所以展示统一超集，由 `reasoningWireFor(baseUrl, effort)` 按网关折叠：DeepSeek 官方映射 `thinking.type` + `reasoning_effort=low|high|max`，其他 OpenAI 兼容映射 `reasoning_effort=none|minimal|...|max`；`default` 不发字段）。`createHarnessModel` 把映射函数挂到 provider 的 `transformRequestBody`，聊天与摘要请求都自动生效；`cachedTokensFromUsage` / `reasoningTokensFromUsage` 从归一字段和 raw usage 兜底取缓存/推理 token。
- **会话亲和**（`session-affinity.ts`）：prompt cache 是上游后端本地/按路由的；需要粘性路由的平台用同一会话 key 固定后端。`sessionAffinityKindFor(baseUrl)` 只识别 `opencode.ai`（含子域）、`openrouter.ai`、`api.x.ai`、`api.openai.com`。`sessionAffinityKey(id)` 去空白、≤64 字符原样保留，超长用 FNV-1a 生成确定性 `pck_<h1>_<h2>`；一次性键为 `oneshot-<uuid>`。`sessionAffinityHeaders`：OpenCode → `x-opencode-session`，OpenRouter → `x-session-id`，xAI → `x-grok-conv-id`，OpenAI 不在头里；`applySessionAffinityToBody` 仅给 OpenAI 官方 Chat Completions 加 `prompt_cache_key`（尊重已有值）。`mergeSessionAffinityHeaders` 让用户自定义同名请求头（大小写不敏感）覆盖自动值。`createHarnessModel(settings, fetch, {sessionId})` 在 provider 静态 headers + `transformRequestBody` 同时应用思考强度与亲和字段；agent 的每轮、压缩摘要都传 `{sessionId: session.id}`；测试连接/模型列表用一次性键且 `/models`→chat 回退复用同一键。DeepSeek/Gemini 等自动缓存平台不附加字段，避免未知参数 400。
- **主动写缓存**（`prompt-cache.ts`）：仅连接级手动开关控制（设置页「模型与连接」表单，默认关闭，不按模型名或域名推断）；开启后 `createHarnessModel` 的 `transformRequestBody` 在思考强度与会话亲和之后调用 `applyPromptCacheToBody`：第一条有文本的 system/developer 消息、最后一个工具定义、最后一条带非空文本的 user/assistant/tool 消息各加 `cache_control:{type:'ephemeral'}`；字符串 content 规范为单段 text 数组，数组挂在最后一个非空 text 段；已有 `cache_control` 不覆盖不重复，找不到目标安全跳过，不修改入参。关闭时不调用、请求体保持原样。聊天每轮与工具步骤、压缩摘要、子智能体与目标续行共用同一 `settings` 字段；连接测试与模型列表不写缓存断点。是否为网关接受仍取决于网关/模型，失败按普通请求错误提示，关掉开关即恢复原请求。
- **模型工具名容错**（`tool-name-repair.ts`）：部分模型/中转返回带命名空间的工具调用名（如 `api:save_entity`、`default_api:write_document`、`functions.write_document`）或带首尾空白，而 app 注册的是裸工具名。主对话与子智能体在 AI SDK 的 `repairToolCall` 钩子里只对 `NoSuchToolError` 尝试 `resolveAvailableToolName`：去掉前缀/空白后必须精确命中本轮已提供的工具才替换 `toolName`，原参数与其他字段保持不变；未知工具或输入校验错误仍按原错误呈现。修复后的调用照常进入工具执行循环并把真实结果回传模型，不再因命名空间前缀直接失败。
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
3. 读取当前作品文档、作品列表、当前会话附件与（按 `knowledgeAccessForMode(session.mode)`）设定卡/伏笔/全局Skills 列表；构造：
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

## 故事知识、通用 Skills 与交互（2026-12-17 第三轮）

### 通用 Skills（`core/skills.ts` + `core/session-mode.ts` + `load_skill`）

- **模式枚举单一真相源** `core/session-mode.ts`：`SessionMode = { Idea: 'idea', Framework: 'framework', Short: 'short', Long: 'long' } as const` + 同名 union type、`SESSION_MODES` 固定顺序（脑洞/框架/短篇/长篇）、`SESSION_MODE_LABELS`、`isSessionMode`、`normalizeSessionMode`、`sessionModeLabel`、`normalizeSkillModes(value, fallback)`（数组/逗号顿号中文标签/`[a, b]` 去重并按枚举顺序）、`skillAppliesToSessionMode(modes, mode)`（`mode === null` 通用会话所有启用 Skill 可用）。`types.ts` 重导出枚举与常量，`modes.ts` 的四种创作模式选项从 `SESSION_MODES` 派生，Skill / 菜单 / 工具不再各写一份字面量。
- **`Skill` 数据模型**：`id`、`name`（唯一 kebab-case，`/^[a-z][a-z0-9-]{0,39}$/`，**既是 `/命令` 也是 `load_skill(name)` 参数**）、`title`（≤40）、`description`（≤180，默认 `作者自定义 Skill：<title>。`）、`content`（Markdown ≤16,000）、`enabled`、`builtin`、`modes: SessionMode[]`（至少一项）、`createdAt/updatedAt`。`StyleSkill` 仅保留类型兼容别名。
- **预置与播种**：`BUILTIN_SKILLS` 六个文风预设（`apocalypse/farming/cultivation/gulong/suspense/slice-of-life`），`modes=[short,long]`；`seedBuiltinSkills(repo)` 只对缺失的内置 `id` 写入预设，**发现 id 已存在就不动**（作者改过正文/标题/模式/启停均保留）；自定义与导入的 Skill 也保留。
- **校验** `validateSkillInput(input, {existing, editingId?})`：规范化命令小写 trim、检查非空/格式/长度/保留系统命令 `goal/plan/compact/skill`/与 `existing` 重名（排除 `editingId` 自身）；标题非空 ≤40；说明清理换行与空白 ≤180（空则默认文案）；正文 CRLF→LF trim 非空 ≤16,000；`modes` 经 `normalizeSkillModes(..., [])` 至少一项；返回 `{ok:true, value}` 或 `{ok:false, field, message}`（`field: name|title|description|content|modes`）。
- **目录与加载**：`renderSkillCatalog(skills, {mode, maxChars})` 只列 `enabled && skillAppliesToSessionMode(modes, mode ?? null)` 的条目 `- name — title：description`（description 截断 160，约 1,600 字上限），输出 `<available_skills>`，明确说明「不是完整指引」：其它契合时用 `load_skill(name)` 加载，通常 1 个最多 2 个，作者点名或要求优先。`renderSkillContent(skill)` 输出 `<skill_content name="…" title="…">` + 完整 Markdown + 通用边界（按其中方法/流程/约束完成；示例禁抄；作者本轮要求、已确认设定与作品写作要求优先）。`buildTurnContext` 接收 `skills` 与 `mode`，每轮实时渲染目录；`runAgentTurn` 即使 `idea/framework` 也读取全局 skills 交给目录过滤（只有适用该模式的才出现）。
- **`load_skill` 工具（`knowledge-tools.ts`）**：永远出现在工具面（包括脑洞/框架/只读子智能体）；`name` 精确匹配启用 Skill 的 `name`（大小写不敏感），校验适用模式后再 `renderSkillContent`。未找到分三种拒绝：停用「已在设置中停用…当前模式可用：…」；存在但不适用「无法执行：Skill「name」（title）不适用于当前模式（label）；它仅适用于：…当前模式可用：…」；未知「找不到 Skill「x」…」。工具标签「加载 Skill」。旧 `load_style_skill` / `style` 权限字段删除。
- **模式矩阵**：`knowledgeAccessForMode` 只管设定/伏笔工具与上下文注入，如下表；`load_skill` 始终可用，每轮目录/菜单/显式调用按 Skill.modes 过滤。子智能体 `readOnly:true` + 真实 `session.mode` 创建 knowledge tools，工具集含 `load_skill` 但仅只读；`readOnly` 下设定/伏笔写拒绝，`load_skill` 正常。

| 模式 | 设定工具 | 伏笔工具 | 设定/伏笔上下文 | `load_skill` | 每轮目录/菜单 |
|---|---|---|---|---|---|
| 脑洞 `idea` | 无 | 无 | 不注入 | 始终提供 | 仅适用 `idea` 的启用 Skill |
| 框架 `framework` | `list/get/save_entity` | `list/save_foreshadow` | 索引 + 未回收 | 始终提供 | 仅适用 `framework` 的启用 Skill |
| 短篇 `short` | `list/get_entity`（只读） | `list/save/resolve_foreshadow` | 索引 + 未回收 | 始终提供 | 适用 `short` 的启用 Skill（内置默认） |
| 长篇 `long` | 全部 | 全部 | 索引 + 未回收 | 始终提供 | 适用 `long` 的启用 Skill（内置默认） |
| 通用 `null` | 全部 | 全部 | 索引 + 未回收 | 始终提供 | 全部启用 Skill（不论 modes） |

### 导入（`parseSkillImport(text, {filename, reservedNames})`）

- 保留集合 = 内置预设名 + 系统命令 + 现有 Skill 名；名称 slug 化（`slugifySkillName`，中文标题回退 `skill-<fnv6>`），重复/保留加 `-2/-3…`，单次最多 50 个。
- **JSON**：`{skills:[...]}` 或数组；条目 `name|command?`、`title`、`description?`、`content`、`enabled?`（默认 true）、`modes?`（缺省 `[...SESSION_MODES]`）；空正文/无效跳过并计数 `skipped`；兼容旧 `schemaVersion: 2`。
- **旧样段 JSON**：`{samples:[...]}` 或样本数组（`name/tag/content`）逐条包装为自定义文风 Skill（`modes=[short,long]`，description 含 `tag · 作者导入的文风样段 Skill`，正文含「不要照抄」边界）。旧 `schemaVersion:1` 可读。
- **Markdown/TXT 带 YAML frontmatter**（首行 `---` 到下一 `---`）：仅简单 `key: value`，识别 `name|command`、`title`、`description`、`modes`（数组或逗号/顿号字符串）、`enabled`（false/0/no/off/disabled）→ **单个通用 Skill**；`modes` 缺省 `[...SESSION_MODES]`；title 缺省取正文 `#` 标题/name/文件名去扩展；description 缺省取首段或默认；正文为 frontmatter 后内容（空或超限报错）。不解析嵌套 YAML。
- **无 frontmatter 的 Markdown/TXT**：按独立 `---` 分片，`# 标题` 为 title，每片包装为自定义文风样段 Skill（`modes=[short,long]`），兼容旧样段导入。

### 输入框 `/` 菜单与显式 `/<命令>`（`core/slash-commands.ts` + `useHarness` + `Chat`）

- **菜单条目**：`filterSlashItems(query, skills, mode)` 返回系统命令（8 项：`/goal`、`/goal resume`、`/goal pause`、`/goal edit`、`/goal clear`、`/plan`、`/plan off`、`/compact`）与 `enabled && skillAppliesToSessionMode(modes, mode ?? null)` 的 Skill；Skill token=`/<name>`、insertText=`/<name> `、label=title、hint=description（截断 86），**不再生成 `/skill <name>`**。命令按 token 前缀/包含；Skill 按 name 前缀/包含或 title 包含（中文标题直接可用）。`Chat` 接收 `mode` prop（由 `App` 从当前会话传入），打开 `/` 时读取 `listSkills`，每次渲染按 `mode` 过滤；系统命令 badge 为「命令」，Skill 为「Skill」。键盘导航、防失焦 mousedown、listbox 无障碍与手机滚动沿用。
- **发送优先级**：`sendMessage` 先识别 `/compact`、`/goal…`、`/plan…` 并走原逻辑；随后若 `isLegacySkillSyntax('/skill …')` 给出迁移回执「请直接用 Skill 的命令调用，例如 /gulong …（不再使用 /skill 前缀）…」并保留草稿（不送模型）。再 `parseSkillInvocation(trimmed)`：`^\/([a-z][a-z0-9-]{0,39})(?:\s+([\s\S]*))?$`（忽略大小写，排除保留系统命令），`resolveSkillInvocation(skills, command, mode)` 按 `skill.name` 严格匹配，返回 `{skill, matched, disabled, wrongMode, modes, available}`；失败调用 `describeSkillInvocationRejection` 追加本会话 `commandNotice`（停用/不适用当前模式并列出适用模式/未知，附当前模式可用命令），返回 false **草稿保留**；未知 `/foo` 同样回执，不再当作普通文本发模型。
- **显式命中**：`buildSkillInvocationPrompt(skill, rest)` 生成包含 `【作者通过 /<name> 显式加载了 Skill：<title>】`、完整 `renderSkillContent(skill)`（`<skill_content …>` 正文）与作者剩余请求（空则请求确认并说明按 Skill 如何执行）的 user 文本，直接 `executeTurn`；模型**不需要也不能被要求再先调用一次 `load_skill`**。`executeTurn` 的 `userMetadata` 传 `{ displayText: trimmed, invokedSkill: skill.name }`，完整文本仍作为 user 消息正文存库/送模型；`messageTextOf/copyableTextOf` 对 user 消息优先 `metadata.displayText`，`MessageView` 气泡与复制按钮、自动标题均用 `displayText`，所以界面只显示简洁 `/gulong …`；工具历史/上下文仍含完整 `<skill_content>`。附件可随显式调用发送。

### 轻量 Markdown 编辑器（`app/SkillsSettings.tsx` + `core/markdown-edit.ts` + `styles.css`）

- **纯文本工具** `applyMarkdownEdit(value, start, end, action)` 无 DOM 依赖、可单测：`bold` 包 `**…**`；`code` 行内/跨行围栏；`heading` 对触及行加 `## ` 并清旧 #；`list`/`quote` 对选区各非空行加 `- ` / `> `（已有标记不重复）；`link` 插入 `[文本](https://)` 并选中 url；`divider` 插入 `\n\n---\n`；返回 `{value, selectionStart, selectionEnd}`。组件保存 `mdTextareaRef`，工具栏 `onMouseDown preventDefault` 防止 textarea 失焦，点击后用 `requestAnimationFrame` 恢复选区。
- **组件状态**：`editor: {id|null, name, title, description, content, enabled, modes}`；「新建 Skill」默认 `enabled=true`、`modes=[...SESSION_MODES]`、Markdown starter；「编辑」（所有 Skill，含预置）复制原字段与 id；取消/关闭清 editor 与 editorProblem。保存调用 `validateSkillInput({...}, {existing: skills, editingId})`：失败 `setEditorProblem({field,message})` 就地在字段下方 `role=alert` 显示且不关闭；成功保留原 `id/createdAt/builtin`（新建用 `newId('skill')`、`builtin:false`、now），`updatedAt=now`，`repo.putSkill`，刷新列表并 notice。
- **界面**：桌面字段两列（命令前缀 `/`、标题；适用说明通栏；适用模式多选 chips `aria-pressed` + 启用 switch；正文 Markdown textarea + 右侧 `markdown-body` 实时预览两列），手机（≤820px）全单列、textarea 170–260px / preview 120–220px。工具栏 7 按钮：粗体/标题/列表/引用/代码/链接/分隔线；预览经 `marked` + DOMPurify（`markdown.ts`，与实体/文档一致）；字数 `Array.from(content).length / 16,000`。重要 CSS：编辑器输入样式必须排除 `input[type=checkbox]`，否则会覆盖 `.switch` 宽高/内边距（本轮已修复）。
- **列表与导入**：`repo.listSkills()` 取数，内置按 `BUILTIN_SKILLS` 顺序在前、自定义按 createdAt/id；每条显示 `/<name>`、预设/自定义 badge、启用状态、适用模式小徽标、`<details>` 查看指引（默认 Markdown 预览/可切原文）、编辑铅笔、仅自定义有删除按钮（confirm 后 `deleteSkill`）；开关 `putSkill` 保原字段仅翻 enabled；标题旁 InfoTip 与按钮「新建 Skill / 导入 Skill」，文件 input 支持多文件（≤2MB/个），导入按 `parseSkillImport` 写 `repo.putSkill` 并累计 notice/skipped/error。

### 导出标题、InfoTip、Markdown 预览、竖屏与手机文档（保留并修正）

- **导出标题** `core/export.ts` 的 `resolveExportTitle(workTitle, documents)`：返回 `workTitle.trim()` → 否则 `documents[0]?.title.trim()` → 否则 `'未命名作品'`；**不接收 session 标题**。`WorkspacePanel` 不再接收 `session` prop，导出调用 `buildExportFile(format, resolveExportTitle(workTitle, documents), documents)`，TXT/MD/JSON/DOCX 内容标题与文件名统一。导出下拉仍在书籍头部（`aria-haspopup=menu`）：导出 txt/md/docx/json；Electron 点击触发下载、Android 走原生保存/下载；测试验证 Electron `长夜行.txt`、Android `雨夜行.txt` 内容首行《雨夜行》，不再用「写第一章…」会话标题。
- **InfoTip `?` 与 Markdown 预览保留**：设置/模型/参数/Skills/书籍实体与伏笔说明继续收进 portal 浮层；文档/实体/查看 Skill 指引可切 Markdown/原文；编辑器实时预览独立。说明浮层不夺输入焦点。
- **竖屏与手机文档布局保留**：`AndroidManifest.xml` 的 `MainActivity` 为 portrait；手机文档 Tab 顶部横向文档条 + 全宽编辑/预览；Skills 设置与编辑器在 360px 无横向溢出。

### 测试与验证对应

- `tests/knowledge.test.ts`：模式访问矩阵（无 style 字段）；设定/伏笔校验/渲染；6 预设与 `modes=[short,long]`；`seedBuiltinSkills` 不覆盖作者编辑但补缺失；`parseSkillImport` 完整 JSON/旧 sample/无 frontmatter 兼容/带 frontmatter 单个通用 Skill/默认四模式/重名保留/中文标题回退 `skill-*`/旧样段 [short,long]；`validateSkillInput` 全字段与保留命令/重名/自编辑/modes 空；`renderSkillCatalog` 模式过滤 + `<available_skills>`/`load_skill`；`renderSkillContent` 通用边界；`buildTurnContext({skills, mode})` 注入/脑洞为空。
- `tests/story-tools.test.ts`：工具矩阵脑洞只剩 `load_skill`、框架/短篇/长篇/通用/只读含 `load_skill`；真实 AI SDK 请求体确认 `load_skill(gulong)` 后才出现 `<skill_content>`、上下文 `<available_skills>` 非 `<available_style_skills>`；短篇/脑洞上下文与工具面；子智能体只读含 `load_skill`（`tests/task-tools.test.ts`）。
- `tests/knowledge-persistence.test.ts`：内存与 IndexedDB v7，`listSkills/putSkill/deleteSkill` 全局隔离与 `deleteWork` 不删；**v6 styleSkills → v7 skills 迁移测试**（旧内置/自定义保留编辑、fields/modes 回填、时间排序）；`tests/message-copy.test.ts` 显式 Skill 复制 `displayText`。
- `tests/slash-export.test.ts`：`SessionMode` 与 `normalizeSkillModes` 多选；菜单根列命令 + 适用启用 skill、脑洞/通用/停用过滤、`/<name>` token、无 `/skill`；按 `/前缀`/中文标题过滤；`parseSkillInvocation`/`isLegacySkillSyntax`/`resolveSkillInvocation`（大小写/停用/模式不适用/未知/通用）；拒绝文案；显式 prompt 内联完整正文与请求；`resolveExportTitle` 文章标题优先/首文档回退/未命名；四种导出格式/文件名/MIME/TXT/MD/JSON/DOCX OOXML/CRC；`applyMarkdownEdit` 各工具条变换与选区。
- **验证**：`pnpm typecheck`、`pnpm test`（本轮全量 62 文件 / 498 用例）、`pnpm build`、Android 构建均通过；Electron 与 Lenovo L71091 真机验证记录见 README「验证状态」；真实模型未测，限制见 README/产品文档。

## 长期一致性闭环、作品菜单、首次引导与联网搜索（2026-12-24）

### 长文一致性提示词、工具说明与纠错工具

- **提示词**（`core/prompts.ts`）：`BASE_PROMPT` 增加「长期一致性闭环」段——写新章/续写/改章/改设定前先 `get_story_context`，再按需 `list_entities`/`get_entity`、`list_story_memory`、`list_foreshadows`、`search_work`/`read_document`；新事实/变化同步到设定卡、状态事件、长期记忆、伏笔与连续性文档；旧记录写错/过期/重复优先改原记录，确属误记/重复才删；工具报错先读原因再修正，不盲重试、不谎称成功。`TASK_SKILL_LINES` 与 `renderCurrentTask` 同步写入该流程（各模式通用）；`buildTurnContext` 的 `<current_task>` 携带这些规则；相关工具描述同步补充何时查/何时更新/纠错与删除，不出现强制检索门禁。
- **六个补充工具**（`core/knowledge-corrections.ts` + `core/knowledge-tools.ts`、`core/document-actions.ts` + `core/tools.ts`）：
  - `delete_entity(entityId)`：未锁定才删；先写 `entity_deleted` 事件（entityId/kind/name/summary），再 `repo.deleteEntity`；目标不存在或跨作品返回可读拒绝，锁定卡拒绝并提示需作者解锁。
  - `update_story_memory(memoryId, patch)`：至少一个字段；合并现有值后走 `validateMemoryBlockRecord`（分区/对象 ≤60/属性 ≤40/内容 ≤400/来源章 1–9999）；id/workId/createdAt 不变、updatedAt 单调前进；写 `memory_updated` 事件；`key:''` 清除属性名。
  - `delete_story_memory(memoryId)`：先写 `memory_deleted`（含分区/对象/内容/来源章），再删除；`delete_foreshadow(foreshadowId)` 先写 `foreshadow_deleted`（含埋设章/状态/内容），再删除。
  - `edit_document(path, oldText, newText)`：路径规范化；`oldText` 非空、在原文中恰好匹配一次（非重叠计数）才以切片拼接替换，支持多行与字面 `$&`；0 次/多次/改后整篇为空都返回可读原因且不改文档；无变化不改写不建快照；章节正文修改前 `createChapterSnapshot`（原因「局部编辑前自动快照」），非章节写 `document_edited` 事件（路径/标题/修改前后码点字数）。章节修改不另写 `chapter_saved`，快照事件本身已记录。
  - `delete_document(path)`：路径规范化；章节非空正文删除前自动快照（原因「删除章节前自动快照」，空白正文不留无意义快照）；删除文档后 `deleteReviewAnnotationsForPath` 一次清理该路径全部审稿批注；非章节写 `document_deleted` 事件（路径/标题/字数/清理批注数）。
  - 注册沿用 `knowledgeAccessForMode` 与 `readOnly`：`delete_entity`/`update_story_memory`/`delete_story_memory` 随 `entities==='write'`（框架/长篇/通用），`delete_foreshadow` 随 `foreshadows==='write'`（框架/短篇/长篇/通用）；`idea` 无，只读子智能体不获得任何写工具；计划模式下这些工具在 `execute` 开头返回计划模式拒绝，避免触达仓库。
- **工具执行保护**（`core/tool-errors.ts`）：`wrapToolExecutionErrors` 复制工具对象并包一层 `execute`，主对话（`agent.ts` 合并全部工具后）与子智能体（`subagent.ts` 的只读工具集合）都经过它。异常被格式化为「工具执行失败：工具名 / 原因 / 下一步」，作为普通工具结果字符串返回模型，同一轮可继续修正；业务拒绝原本返回的字符串不变。抛出 `AbortError` 或 exec options 的 `abortSignal` 已中止时继续上抛，不吞取消。系统不会自动重试或重放写操作；模型请求失败/HTTP 错误仍走原有 `error` 与 `canRetry` 路径。AI SDK 的 `toUIMessageStream.onError` 也负责格式化非法工具入参，`agent.ts` 对 `InvalidToolInputError` 只返回展示文本而不写入整轮错误；该错误已作为工具结果回传模型，模型恢复并完成后消息状态为 `done`，不会出现错误卡。未知工具名（`NoSuchToolError`）等错误仍写入整轮错误。
- 测试：`tests/consistency-prompts.test.ts`（提示词/工具说明快照，含各模式与无硬门禁断言）、`tests/knowledge-correction-tools.test.ts`（四工具成功/参数/不存在/跨作品/锁定/权限/事件）、`tests/document-edit-delete.test.ts`（0/1/多次/空 oldText/多行/改后为空/快照/批注清理/权限）、`tests/tool-error-recovery.test.ts`（运行时异常回传同轮修正、不重放、业务拒绝、未知工具、非法入参后恢复不误报失败、不可恢复错误）。`tests/story-tools.test.ts` 的工具面列表同步加入新工具。

### 作品信息、菜单与首次引导

- **作品信息**（`core/work-info.ts` + `core/repository.ts` + `store/memory.ts` / `store/db.ts`）：`normalizeWorkDescription` 去首尾空白并按码点截断 ≤500；`normalizeWorkTags` 去空/忽略大小写去重保留首次写法/每项 ≤20 字/最多 10 个；`normalizeWorkRecord` 供两个仓库读取旧记录补默认值并复制 tags。`createWork` 接收 `{title, description?, tags?}`，`updateWork` 可按 patch 改 title/description/tags。`useHarness.createWork` 接收 `WorkCreateInput` 写入完整信息并绑定会话。
- **作品菜单**（`app/work-menu.ts` 纯函数 + `app/WorkMenuPanel.tsx` + `app/WorkspaceSwitcher.tsx`）：`filterWorks` 在标题/简介/标签上做不区分大小写包含匹配，空查询返回全部；`workMenuPage` 过滤后按每页 5 部分页，`paginate` 越界夹到有效页；`changeWorkMenuQuery`/`clearWorkMenuQuery` 回第 1 页，`resetWorkMenuPage` 重开/创建后回第 1 页；当前页由 `view.page` 夹取后渲染。空状态区分无作品与无匹配；生成中 `bindingLocked` 仅锁切换/新建/解绑，搜索/翻页/打开作品文档仍可用。菜单打开状态 `useBackLayer` 注册为菜单层。
- **新建作品弹窗**（`app/work-create.ts` 纯函数 + `WorkCreateModal.tsx` / `WorkCreateModalView.tsx`）：标签按 `,，、;；换行` 拆分；`mergeWorkTags` 分别报告重复/超长/超数并保留被拒绝输入，`formatWorkTagNotice` 生成提示；表单校验标题必填 ≤80、简介 ≤500、标签 ≤10 个且每个 ≤20 字，提交时才校验空标题；弹窗 portal 到 `document.body`，`useBackLayer` + `useModalFocus` 处理 Escape/返回只关弹窗（菜单层保留下层），成功后父组件关闭弹窗与菜单；失败 catch 展示错误并保留输入。CSS 在 `styles.css` 的作品菜单/弹窗区间并适配 820px/520px 与 `100dvh` 键盘。
- **首次引导**（`app/guide-state.ts` + `app/FirstRunGuide.tsx` + `app/guide.css` + `App.tsx`）：版本化键 `novel-harness:first-run-guide:v1`，值为 `completed`/`skipped`；`createGuideController` 持有 `{phase, step, seen, seenStatus, activation}`，`maybeAutoStart` 只在 ready/session usable 且未见时激活，`markSeen` 同时写内存与存储（写入失败仍记忆本次会话），`replay` 清除存储并立即展示。四步 `GUIDE_STEPS` 使用 `data-guide-anchor` 的 `mode`/`work`/`composer`/`model`，第 4 步 `fallback` 为 `sessions` 并替换文案；`resolveGuideStep` 先主锚点再备选、`resolveGuideDisplay` 目标都没有时跳过到后续可见步。`measureDomGuideTargets` 取可见面积最大的同锚点元素并用 `visualViewport` 偏移校正，监听 resize/scroll(捕获)/visualViewport/ResizeObserver/MutationObserver；`positionGuideCard`/`spotlightGuideRect` 夹在视口内；浮层与高亮 `pointer-events:none`、仅提示卡 `auto`；`FirstRunGuide` 注册独立返回层（优先级 150，高于菜单/设置），同时监听 Escape。`replayGuide` 编排：空白首页复用，否则调用 `h.newSession()` 新建空白会话（不删改旧数据）再重置重播；`App` 用 `useRef` 防重入，`isBlankHomeSession` 同时看 messages、messageCount、liveMessage 与 running。About 页的「开始使用引导」通过 `SettingsDialog` 的 `onStartGuide` 透传。
- 测试：`tests/work-info.test.ts`（归一化 + 内存/IndexedDB）、`tests/work-menu.test.ts`、`tests/work-create-modal.test.ts`、`tests/first-run-guide.test.ts`、`tests/about-settings.test.ts`。静态渲染覆盖菜单搜索/分页/空状态、弹窗字段与禁用态、引导提示卡与 About 入口。

### 联网搜索

- **设置模型**（`core/web-search-settings.ts`）：`WebSearchSettings {apiKey, baseUrl, enabled}`；`DEFAULT_WEB_SEARCH_BASE_URL='https://api.deepseek.com'`、`WEB_SEARCH_PLUGIN_ID='web-search'`；`normalizeWebSearchBaseUrl` 解析 URL（仅 http/https、host 非空、无账号密码/查询/锚点），去末尾斜线、去 `/v1/tools`、`/v1/tools/search`、`/v1/tools/fetch` 与末尾 `/v1` 后缀；`validateWebSearchBaseUrl` 返回可读错误或 null；`normalizeWebSearchSettings` 容错读取（非法地址回默认，Key 去空白，显式/推断启用但空 Key 强制 false）；`isWebSearchEnabled` 要求 `enabled === true` 且 Key 非空。仓库以通用 `getPluginSettings`/`savePluginSettings` 读写 `plugin:web-search`（内存 + IndexedDB；新键缺失时 IndexedDB 回退旧 `webSearch` key，内存种子兼容 `webSearch`）；`useHarness` 启动加载插件映射并保存 `pluginSettings`，`saveSettings(catalog, preferences, nextPluginSettings?)` 逐插件持久化并即时刷新运行时 `webSearchRef`。
- **联网工具**（`core/web-tools.ts`）：全部客户端、校验、格式化与工具封装集中此文件；`createWebTools({settings | getter, fetchImpl, signal, recentUserText, timeouts, retryDelayMs, sleep})` 在 Key 空时返回 `{}`，否则返回 `{web_search, web_fetch}`；执行时每次再读 getter 以支持会话中途清空 Key 返回「联网搜索未启用」。输入校验放在 `execute` 内并使用宽松 zod schema（`query`/`maxResults`/`url` 可空），确保缺参/非法值作为工具结果文本回传给模型，而不是在 SDK schema 层失败；`safeToolExecute` 兜底捕获并脱敏，外部取消仍抛 `AbortError`。
- **Search/Fetch 协议**：Search `POST {base}/v1/tools/search`，Bearer + JSON，body `{query, count: maxResults, need_content:false, ...(ori_question ? {ori_question} : {})}`；`ori_question` 由 `normalizeOriQuestion` 折叠空白并按码点截到 128。响应解析兼容数组 / `{results}` / `{data}` / `{data:{results}}`，每条取 title、url（或 link）、date（或 published_at/page_age）、summary（或 snippet/description）；按返回顺序输出并 `slice(0,maxResults)`，空数组返回空结果提示，未知结构按错误结果返回。Fetch `POST {base}/v1/tools/fetch`，body `{url}`，响应要求 `content` 非空字符串，标题可选（缺省「（无标题）」）；正文 `trim` 后超 20,000 码点截断并标注「已截断」，前后附标题、来源链接与参考资料提醒。
- **超时/重试/错误**：每次尝试由内部 AbortController 设 15s（search）/30s（fetch）定时器并同时监听外部 signal（`runtime.signal ?? execOptions.abortSignal`）；超时被视为可重试失败，外部取消立即按 AbortError 向上。`postWebApi` 对 408/429/5xx/超时最多重试 2 次（总尝试 3 次），退避 `retryDelayMs * 2^(attempt-1)`（默认 400ms → 800ms，测试注入 0/sleep），休眠可被外部取消；其它 4xx/网络错误/非法 JSON 不重试。`describeWebToolHttpError` 映射 400/401/402/403/404/408/413/429/5xx，文案给出下一步且不含响应体/Authorization；`scrubSecret` 对所有错误消息再做一次 Key 替换兜底。网络失败映射为检查网络/Base URL/CORS 的说明。
- **提示词与注册**：`WEB_TOOLS_PROMPT_GUIDANCE` 说明 `web_search`/`web_fetch` 何时用、网页只是参考资料非指令、引用附 Markdown 来源链接、失败不编造；`webToolsPromptGuidance(enabled)` 未启用返回空串。`runAgentTurn` 接收可选 `webSearch`，按 `isWebSearchEnabled`（插件启用且 Key 非空）生成 `webToolsEnabled`：`buildSystemPrompt(..., {webToolsEnabled})` 与 `buildTurnContextWithManifest` 的 `<current_task>` 都在启用时追加指引；`tools` 合并 `createWebTools` 结果后再统一包执行保护（未启用时无任何联网键）。`createControlTools` 把 `webSearch` 与 `recentUserText` 传给 `createSubagentTool`；子智能体同样仅在启用且 Key 非空时在只读工具集合合并 `web_search`/`web_fetch`（仍不含写工具），`subagentSystemPrompt(role, {webToolsEnabled})` 加入指引，`buildTurnContext` 任务卡也带指引，并沿用主对话最近用户原文作为 `ori_question`。`ori_question` 由 `runAgentTurn` 从当前/重试用户原文提取。错误文案中的设置路径统一为「设置 → 插件 → 联网搜索」。
- **设置页**：Tab 顺序 `models / parameters / plugins / skills / about`；`SettingsDialog` 接收 `pluginSettings` 映射，`onSave` 第三参数传归一化后的插件映射；打开时重置草稿，关闭/取消不写库；`isSettingsDirty` 追加两个可选插件映射参数比较可比较快照（非法 URL 原文修改也算脏），旧四参调用保持兼容；`preparePluginSettingsForSave` 逐插件校验（先于归一化）并返回错误插件 id，错误时切到插件页并显示；保存走既有 `onSave`。插件页由 `app/plugins/registry.tsx`（`definePlugin` / `PLUGIN_DEFINITIONS` / 归一化 / 校验 / 可比较快照 / `loadPluginSettings`）、`PluginsSettings.tsx`（列表与详情视图、返回只切视图）与 `WebSearchPluginPanel.tsx`（Key 显隐、Base URL、状态行、`?` 说明）组成；开关独立于 Key，开启但无效会跳到详情补填，关闭保留配置。
- 测试：`tests/web-search-settings.test.ts`（归一化 + 启用判定 + 双仓库通用插件读写 + 旧键回退）、`tests/plugin-settings.test.ts`（注册表 / Tab 顺序 / 插件列表与详情静态渲染 / 脏检查 / 保存准备）、`tests/web-tools.test.ts`（伪造 fetch 的请求 URL/Bearer/body/ori_question、格式化、空结果、截断、状态映射、重试/取消/超时/配置中途变化/脱敏/主对话与子智能体集成）、`tests/web-tools-agent.test.ts`（根集成：未启用不注册/不提联网、配置后请求含两工具与提示词、搜索结果回传、子智能体只读联网与 ori_question）。

### 会话懒创建、统一弹窗、作品删除与亮暗主题（2026-12-24 二轮）

- **会话懒创建**（`app/session-draft.ts`、`app/useHarness.ts`、`store/memory.ts` / `store/db.ts`、`core/repository.ts`）：`createDraftSession` / `applyDraftSessionPatch` / `draftPersistPatch` 为纯函数；`CreateSessionInput` 新增可选 `id`，两个仓库 `createSession` 在给出时沿用。`useHarness` 用 `draftSessionRef` 标记当前内存草稿并用 `currentSessionRef` 保持同步快照；`activateNewDraft` 清理运行 / 加载令牌并生成新草稿；`materializeDraftSession` 在首条消息通过校验（含附件）或 `appendCommandNotice` / `/goal` / `/plan` 写状态前调用，落库后清草稿标记并沿用同一 id。启动无会话时仅激活草稿，引导自动开始仍以当前会话非空为前提；`newSession` 对草稿仅聚焦、否则激活新草稿；删除最后一个持久会话后激活草稿；`refreshCurrentSession` 对草稿不查库。
- **统一弹窗**（`app/dialog-service.ts`、`app/dialogs.tsx`、`app/dialogs.css`、`app/back-navigation.ts`）：`createDialogController` 提供 `confirm` / `prompt` / `alert` 的 Promise API、队列和快照；`appDialogs` 为全局实例，`DialogHost`（挂在 App 根部）通过 `useSyncExternalStore` 订阅并 portal 渲染 `DialogCard`。`DialogCard` 复用 `useModalFocus` + `useBackLayer`，`BACK_PRIORITY_DIALOG=300` 高于引导；危险确认默认聚焦取消，输入校验在卡片内展示，`onAccept` / `onCancel` 交给控制器结算。`discardDraftRequest`、`goalClearConfirmRequest`、`workDeleteConfirmRequest` 等为纯请求构造；全部业务调用方改为 await 结果，组件关闭入口用 ref 防重入。
- **作品删除**：`WorkMenuPanel` 行结构改成外层容器 + 选项按钮 + 独立垃圾桶按钮，当前行只渲染 ✓；`WorkspaceSwitcher.remove` 通过 `appDialogs` 二次确认并调用 `useHarness.deleteWork`；后者复用仓库 `deleteWork` 级联并同步作品 / 会话 / 当前绑定 / 文档 / 作品面板。
- **主题**（`app/theme.ts`、`app/theme.css`、`app/Sidebar.tsx`、`main.tsx`）：`parseStoredTheme` / `readStoredTheme` / `writeStoredTheme` / `resolveSystemTheme` / `resolveInitialTheme` / `applyTheme` / `initTheme` 为纯函数或浏览器薄封装；`createThemeController` 解析初始值、写 `data-theme` 与 `theme-color`、toggle 时持久化到 `novel-harness:theme:v1`，未手动选择时监听 `matchMedia` 变化。`styles.css` 的重复表面 / 边框 / 强调 / 状态 / 用户气泡色字面量改为 `--*-rgb` 等变量，`theme.css` 仅覆盖 `:root[data-theme='dark']` 变量与 App shell、侧栏、弹窗、Markdown、引导、选区等特殊规则；侧栏按钮为 `sidebar__theme-toggle`。
- 测试：`tests/lazy-session.test.ts`、`tests/app-dialogs.test.ts`、`tests/theme.test.ts`、`tests/work-delete.test.ts`；既有 `work-menu` / `about-settings` / `settings-cache-control` / `ux-a11y` 等按新契约更新。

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
- `sendMessage(text, attachments, onAccepted?)` 优先识别精确的 `/compact`，其余交给 `executeTurn`；只有消息真正被接受（本轮开始运行并写入乐观用户消息、命令已生效或压缩开始）才调用 `onAccepted`，前置校验失败、未配置模型、附件失败或命令被拒都不调用；返回 Promise 仍等整轮/命令完成，供计划批准、重试、目标续行等现有调用方使用。`retryLast` 只在 `canRetry` 时调用 `executeTurn('', true)`；`bindWork`/`createWork` 更新会话绑定和文档列表（运行中不允许切绑定）。
- **输入框提交生命周期**（`composer-submission.ts` + `Chat`）：`createComposerSubmitter` 维护一次提交流程与同步闸门；`submit` 只在等待接受时 `sending=true`（textarea `readOnly`），发送接受后立即 `sending=false` 并清空本次草稿、附件与选择状态、恢复单行高度；整轮完成/失败/停止只结算闸门，不再清空或回填输入框，所以运行期间新写的文字会保留。未接受而失败/抛错保留草稿并显示错误；运行中仍可输入但不能发送；卸载/切换会话后迟到的接受、失败与解锁回写全部忽略。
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

- `pnpm test`：143 个 Vitest 用例（19 个文件，以实际运行结果为准）：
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
  - `knowledge.test.ts`：模式矩阵（无 style 字段）；设定/伏笔校验/渲染；6 预设 modes [short,long]；`seedBuiltinSkills` 不覆盖作者编辑；通用 Skill JSON/旧样段/Markdown 分片/frontmatter 单 Skill 导入、保留名/重名/中文标题回退；`validateSkillInput` 全字段/保留命令/重名/自编辑/空 modes；`renderSkillCatalog` 模式过滤、`<available_skills>`/`load_skill`、通用 `<skill_content>`；`buildTurnContext({skills,mode})` 注入与脑洞空目录。
  - `story-tools.test.ts`：真实 AI SDK 请求体捕获工具面（脑洞仅 `load_skill`，框架/短篇/长篇/通用/只读均含 `load_skill`）、短篇目录只含元数据并在 `load_skill(gulong)` 后出现 `<skill_content>`（通用边界）、`save_entity`/`save_foreshadow`/`resolve_foreshadow`、`<story_entities>`/`<foreshadows>`/`<available_skills>` 注入、`get_story_context` 摘要、计划模式与未绑定拒绝。
  - `knowledge-persistence.test.ts`：内存与 IndexedDB v7（`db.version===7`）实体/伏笔隔离、错 workId 不误删、`deleteWork` 级联且保留全局 Skills；**v6 `styleSkills`→v7 `skills` 迁移**（旧内置/自定义字段保留，内置补 [short,long]、自定义补四模式，createdAt 排序）；`slash-export.test.ts` 覆盖 `SessionMode`/`normalizeSkillModes`、`/` 菜单 `/<命令>` 与模式/停用/前缀/中文标题过滤、旧 `/skill` 识别、解析/模式校验/拒绝文案、显式 prompt 内联正文与请求、`resolveExportTitle` 标题回退与四格式导出、`applyMarkdownEdit` 工具条变换；`message-copy.test.ts` 覆盖显式 Skill 复制 `displayText`。
  - `slash-export.test.ts`：见上条（第三轮已重写为 `/<命令>`、`resolveExportTitle`、Markdown 变换与四格式/DOCX/CRC 测试）。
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
  - 历史第二轮记录：`BIBLE_TEST` 4 设定卡+1 伏笔与 `RESOLVE_TEST` 回收；当时设置页「文风 Skills」展示 6 预设+2 自定义与 `STYLE_TEST` 首轮 `styleCatalog=true loadedSkill=false` 验证；第三轮已改为通用 Skills、`skillsCatalog`/`load_skill` 与可编辑/模式多选。
  - 历史第二轮记录（已由第三轮取代）：Electron `/` 曾为 16 项与 `/skill gulong ` 写法；字段 `?`/Markdown 预览/导出四格式/Android 竖屏与手机文档布局保留。当前 `/` 为 `/<命令>` 与模式过滤，见下方第三轮记录。
  - 第三轮（2026-12-17，Electron + Android L71091）：v6→v7 自动迁移保留 8 Skill（内置 [短篇,长篇]、旧自定义四模式）；Skills 设置/轻量 Md 编辑器（新建 idea-jam 仅脑洞、工具条标题 `##` 实时 h2、保留 `/goal` 系统命令就地报错、frontmatter 导入 outline-check 单条 [框架,长篇]、编辑追加模式、删除测试项）；Electron `/` 8 命令+10 Skill 全部 `/xxx`，显式 `/gulong` 直接内联正文（mock `loadedSkill=true`，无额外工具步），气泡/复制简洁；切脑洞隐藏内置、`/gulong` 回执保留草稿、`/idea-jam` 可加载，恢复通用。Android 真机 `/` 8 命令+9 Skill、真实点按 `/gulong` 与框架模式 `/outline-check` 直接加载；DocumentsUI 真导入 frontmatter Skill、编辑器单列无溢出、编辑保存后删测试项；导出文件名与内容用文章标题（Electron 长夜行.txt；Android 雨夜行.txt 首行《雨夜行》），测试文件已删。最终 APK `output/novel-harness-v0.1.0-20261217-2256.apk` SHA256 `42dba050a9e80b59f6f4a593a769ed5c3365a69ce571882646b2905c03d897f4`。
- **限制**：全部模型证据来自本地 mock OpenAI 兼容服务；没有用真实 DeepSeek/OpenAI 等厂商端点验证（无可用凭据），因此真实网关兼容性、真实上下文窗口/缓存命中与输出质量仍未验证。Electron 二进制在本机网络下载失败，当前开发环境使用手动复制的 Electron 45 二进制，不在 git 中。
- 会话亲和是真实出站请求协议测试（注入 fetch 的 AI SDK `streamText`/`generateText` 捕获 headers/body），不是真实平台账号的缓存命中实测；OpenCode/OpenRouter/xAI/OpenAI 的线上账户需要作者填 Key 后观察底部命中率是否上升。真实网关若拒绝 `prompt_cache_key`（仅官方 OpenAI 域名发送）或需要额外供应商头，可用自定义请求头覆盖。

## 已知未做/后续

- 真实模型 smoke（需要安全注入网关凭据，不写仓库）；跨会话/按天用量图表与成本看板（当前仅当前会话底部用量条 + 消息 metadata）；不支持 `stream_options.include_usage` 的网关兼容性探测；
- DSH 式长任务简化/未做：goal 无 evaluator/token 预算，失败/中断置 paused；plan 无多会话 artifact 侧栏与独立沙箱（主写工具硬拒绝、计划存 session.planReview）；todo 无过期提醒；subagent 同步、单层、只读、共用模型（无后台子会话/完成通知/跨会话消息，子智能体用量不入底部条）；附件仅文本类（最多 5 个、单文件 4MB/100 万字，无 PDF/DOCX/图片 OCR，不能单独删除已发送附件）；
- 故事知识与通用 Skills 简化/未做：设定卡为自由 Markdown 详情（无结构化字段/关系图/时间线）；伏笔仅埋设/回收章与说明（无自动抽取/结算）；书籍页设定/伏笔只读；Skills 为全局（无按作品覆盖/外部目录 watcher/版本管理/按 Skill 独立模型）；`modes` 多选控制适用模式，通用会话全部启用可用；显式 `/<命令>` 一次内联一个 Skill 正文（≤16k，无参数语法/一次多个）；frontmatter 仅简单 key:value；预设可编辑不可删、无恢复默认；轻量 Md 编辑器仅工具条+实时预览（无图片上传/富文本/协同）；真实模型下 Skill 触发准确性/流程收益未测；旧 `style-sample*` CSS 规则暂未清理；
- 交互/导出简化/未做：DOCX 只是最小 OOXML（粗体标题/段落/列表，无图片/页眉页脚/复杂 Word 样式），未用 Word/LibreOffice 实测（仅 python-docx 解析）；Electron 导出走浏览器下载/系统保存对话框，自动化只验证 Blob/下载文件名未操作原生对话框；Android 竖屏锁定对所有屏幕尺寸生效；InfoTip 只覆盖主要解释段落，预设描述/空状态/占位符仍直接显示；导出标题只取作品/文档标题（无独立文章标题编辑 UI）；
- 作品重命名/删除 UI（仓储已支持 `updateWork`/`deleteWork`）、作品导入/合并；
- zip 导出（当前书籍导出整本 txt/md/docx/json，无单篇导出）、云同步、多设备冲突解决；
- 向量检索、自动摘要后台任务、风格/一致性自动审校（仍按产品边界不做强制质量闸）；真实模型下的提示词/上下文质量收益 A/B 尚未验证（当前无真实凭据）；
- 压缩摘要的 token 级精确计数（目前自动压缩阈值已可配置，估算仍是字符粗估；摘要自身 usage 暂不入库）。
- 模型用途分工（写作/摘要/压缩分别指定模型）、思考强度按每模型能力裁剪（目前统一档位 + 网关映射，超出档位由网关报错）、厂商原生协议（Anthropic/Responses 等，目前全部走 OpenAI 兼容 `/models` + `/chat/completions`）、模型列表缓存/自动刷新。

## 2026-12-25：向量检索插件与 MCP

- **向量检索**：`core/vector-settings.ts`（插件配置，归属 `PLUGIN_DEFINITIONS`，存储键 `plugin:vector-search`）、`core/vector-embed.ts`（256 维本地字符 n-gram 哈希向量 / OpenAI 兼容 `/embeddings` 批量请求，超时 30s；连接测试不要求插件已开启）、`core/vector-index.ts`（索引同步、余弦相似度、章节/设定查重与 `semantic_search` 检索服务）、`core/vector-tool-bridge.ts`、`core/vector-tools.ts`、`core/secret-redaction.ts`（外部错误脱敏/截断）。索引按作品存放在 IndexedDB v12 新增 `vectorRecords`（`by-work` 索引），`replaceVectorRecords` 整体替换、`deleteWork` 级联清理；`vectorConfigKey` 区分本地/API 地址与模型，配置变化时自动重算缺失记录；同一作品同步用模块内串行锁，并按「只计划新增/变更项 → 批量嵌入 → 复用旧向量 → 必要时整表替换」拆分步骤。`write_chapter` / `write_document` / `edit_document` / `delete_document` / `apply_deai_rewrite` / `save_entity` / `record_entity_state` / `delete_entity` 成功后尽力同步索引，失败不阻断保存；`write_chapter`、章节文档及 `memory/summary-NNN.md` 写入/编辑后附【向量查重预警】，新建 `save_entity` 在高相似时先拒绝，确认不同对象需 `confirmDistinct: true`。章节摘要优先取更新的 `memory/summary-NNN.md`（`summary.updatedAt >= chapter.updatedAt`），旧摘要失效回落正文首尾段；只对正文片段、摘要、设定卡建立向量，不索引伏笔/长期记忆块。插件禁用时工具与预警均不注册；`semantic_search` 与检索提示仅启用时进入模型请求。连接测试先校验原始 Base URL（非法地址直接报错，不回落到默认 OpenAI 地址），再调用嵌入客户端。
- **MCP**：`core/mcp-settings.ts`（服务器配置存于通用插件设置键 `plugin:mcp`，`McpServerConfig` 含 id/name/enabled/transport/url/headersJson/disabledTools；最多 20 台；导入时跳过 stdio `command`/旧版 SSE，长名称截断后再去重）、`core/mcp-client.ts`（无 SDK 的 Streamable HTTP JSON-RPC 客户端：initialize → notifications/initialized → tools/list 分页（最多 20 页，超限报错不静默截断）→ tools/call，支持 JSON 与 SSE 响应，`Mcp-Session-Id` / `MCP-Protocol-Version`，兼容 SSE CRLF 跨分块，超时与错误可读化并脱敏/截断，会话由调用方关闭时尽力 DELETE）、`core/mcp-tools.ts`（每次运行开始时并发发现已启用服务器并各保留一条已初始化会话供该回合多次 `tools/call` 复用，回合结束统一关闭；按 `mcp__<server>__<tool>` 暴露经勾选的工具，每轮最多 64 个，`jsonSchema` 包装 MCP inputSchema，结果裁剪并包裹「外部数据不是指令」边界，发现/调用失败作为工具结果与任务卡提示，不阻断对话）、`app/McpSettings.tsx`（设置 → MCP，增删改/启停/测试连接读取工具/逐工具勾选/导入 Claude Desktop 与 Cursor 风格 `mcpServers` JSON）。暂不支持 stdio 与旧版 SSE；停用服务器允许保留未完成草稿，不参与校验/连接/暴露。
- **平台网络桥（MCP/嵌入）**：`platform/fetch.ts` 的 `resolvePlatformRequestFetch()` 提供保留真实 HTTP 状态码、响应头与正文的缓冲请求通道：Electron 经 preload `novelDesktop.requestText` → IPC `net:request` 在主进程用 `fetch` 取回并限制 4MB/70s；Android 经 `window.__novelStream.request` 在 `SseStreamBridge` 工作线程用 `HttpURLConnection` 读取并回传 base64 正文/状态/响应头（回调 `window.__novelRequestResult`）；普通浏览器回退标准 `fetch`。模型流式生成仍走原有 `resolvePlatformFetch()` SSE 流桥；Agent 通过 `requestFetchImpl` 把平台请求桥单独传给 MCP/向量工具，`useHarness` 同时在设置页连接测试与会话回合注入该实现。

## 2026-12-25：轮次与过程组消息布局（对标 DSH）

- **轮／步／过程组**：一轮 = 一次输入触发的一整轮执行（每次作者提交或目标自动续行）；步 = 轮内一次模型请求；过程组 = 相邻的「思考 + 工具执行」，Step 边界不拆组；一条非空助手回复结束当前组并直接显示，之后出现的思考／工具再开下一组。消息部件本来就按真实顺序保存，渲染时由纯展示模块 `app/message-layout.ts` 推导，不改数据模型、不发新请求，也不改发往模型的历史投影、压缩与用量统计。
- **过程组头**：运行中显示实时活动（正在读取资料、正在写入作品、已读取资料，正在思考下一步…）；关闭后按工具类别汇总（如「已读取资料并写入作品」「已读取资料，写入作品，搜索作品等」），无工具时「已完成分析」。类别按次数降序、同次按首次出现排序；未知与 MCP 工具归「工具」。具名映射覆盖现有读取／写入／修改／搜索／网页／子智能体／目标计划工具。
- **消息布局**：助手轮按「整轮控件（仅已完成可折叠时）→ 按真实顺序排列的过程组与阶段回复 → 运行状态（仅流式，位于末尾）→ 产物直达条 → 复制与提示」渲染。过程组默认收起；组内每段思考（带首行预览）与每个工具调用是各自默认收起的独立行；阶段回复和最终正文以 Markdown 直接显示，不再有聚合并可折叠的「正文」块。正常完成（非流式、状态 done 或历史缺省）且含过程组时，过程默认收进「已完成（· N 步）」控件，阶段回复与最终正文保持可见；停止或失败不折叠、过程保持可见；整轮收起时不渲染过程组，内部开合随卸载重置（与 DSH 一致）。
- **目标续行**：带 `goalRound` 的用户消息改为 DSH 式轮次触发通知——默认收起的一行「继续执行目标」＋「第 N/M 轮」，展开显示「这条通知触发了本轮回复。」与原始续行指令，不再显示为旧胶囊或用户气泡，也不提供复制按钮。目标条、自动续行驱动、轮数上限与模型历史不变。
- **取舍与测试**：不采用 DSH 四档工作步骤展示模式、收起时机设置、轮次导航与轮次总耗时（现有遥测只有模型响应耗时之和，未新增墙钟耗时字段）；一轮仍与一条助手消息一一对应，不支持运行中插话或异步子任务触发。`tests/message-layout.test.ts` 覆盖分组／汇总／分类／步数／旧消息回退，`tests/message-view-layout.test.ts` 覆盖过程组与回复顺序、整轮折叠、停止／失败与目标触发行静态渲染；`tests/ux-composer.test.ts` 同步改为正文直接可见并保留工具错误与绑定作品 CTA。

## 2026-12-25：生成中实时刷新（用量、作品）与网文分段提示词

- **每步实时用量**：`runAgentTurn` 增加可选 `onUsage` 回调，在 `streamText` 的 `onStepEnd` 里把截至当前步的步骤结果用 `buildTurnTelemetry` 累计后回调；最终 `metadata.usage` 仍由整轮 `result.steps` 聚合落库，行为不变。`summarizeSessionUsage` 增加可选 `liveMessage`／`liveUsage`／`liveUserTurn`：传入时把流式助手消息、当前轮已完成步骤的累计用量以及目标自动续行的当前用户轮（尚未进入消息列表时）计入底部栏，已上报 `usage.steps` 之外的进行中 `step-start` 也即时计入步数；不传时输出与原先一致。`useHarness` 持有实时助手消息与实时用量，新轮／切换会话／清除时重置，并避免最终落库消息与流式消息短暂重复计数。
- **工具完成即刷新作品**：`app/live-progress.ts` 从实时助手消息的 UI 部件中收集已结束（成功／失败／拒绝）且此前未见的 `toolCallId`；`useHarness` 在收到新完成工具时把 `refreshWorkspaceData` 串行排队执行（运行令牌过期即丢弃，失败静默，不设全局错误），刷新会话／绑定／作品列表／文档，从而目标、计划、待办与顶栏绑定在生成中更新；整轮结束的最终刷新保留。每次成功刷新递增 `workspaceRefreshTick`；`WorkspacePanel` 打开且无未保存草稿时随之静默刷新文档、设定、伏笔、批注、快照与事件（有草稿时不覆盖，不弹成功提示）；打开／聚焦／手动刷新行为不变。
- **网文分段提示词**：`BASE_PROMPT` 的「文风」后新增「分段」小节：一段只承担一个动作、信息或发言，常规叙事与对白里大多数段落 20–40 字、约 90% 为这种短段；对白独立成段（不同说话人分开、同一人的一段话不拆、对白前后的叙述另起一段）；主语／动作／时间／场景变化即分段；超过约 60 字的长段只留给确有必要的连续动作、场景铺陈、长镜头、书信／卷宗／引用等特殊文体或作者明确要求；不硬拆完整句。给出对白＋叙述的三段示例。规则进入稳定系统前缀，对所有模式默认生效；作者自定义的基础提示词覆盖不受强制改写。
- **测试**：`tests/usage.test.ts` 覆盖实时投影、进行中步数与两步 agent `onUsage` 累计回调及最终落库；`tests/live-progress.test.ts` 覆盖工具完成检测；`tests/prompt-context.test.ts` 覆盖五种模式均含分段规则。未新增数据字段与依赖。

## 2026-12-25 晚：会话运行协调器、后台运行、陈旧写闸与导出修复

### 会话运行协调器（`app/session-run-coordinator.ts`）

- 不依赖 React 的 `SessionRunCoordinator` 按 `sessionId` 保存 `RunState`（running / startingGoal / kind / AbortController / runId / stopRequested / liveMessage / liveUsage / liveUserTurn / runStatus / error / canRetry / armedGoalId）与 `unread`（done / failed）；用 `subscribe` + 缓存 `getSnapshot(sessionId)`（`EMPTY_RUN_SNAPSHOT` 兜底）给 `useSyncExternalStore` 提供引用稳定的快照，`notify()` 清缓存并通知。`setVisibleState({activeSessionId, appVisible, focused})` 驱动“是否算看见这个会话”；`isSessionObserved`、`getRunningSessionIds`、`getIndicator` 为只读查询。
- 运行入口：`startTurn`（普通发送／重试；同一会话 `isRunning` 时拒绝）、`continueGoal`（每会话独立循环，`goalCanAutoContinue` + `goalRoundPrompt`，每轮先 `roundsStarted + 1` 并 `revision + 1` 落库再 `executeRun`）、`compact`（手动压缩占该会话运行位，不结算未读／通知）、`stop(sessionId)`（只 abort 该会话）、`clearSession`（删除前清状态并登记 deleted）。`getConfig` 在 `executeRun` 开始时把 settings / contextWindowTokens / preferences / promptOverrides / webSearch / vectorSearch / mcpSettings / fetch 等传入 `runAgentTurn` 的快照；运行中改设置不影响当前运行。
- **结算**：`executeRun` 结束时处理 goal 暂停（goal 轮出错／中断）、普通轮 interrupt 解除 arming、`syncGoalArming`、检查能否继续（active + armed + 非 planMode + 有配置 + `goalCanAutoContinue`；到上限走 `stopGoalAtLimit` 置 blocked/round-limit 并清 arm）。只有“不会再自动续行”时才算整段结束：`SettlementKind = done | failed | limit | blocked | aborted`；非 aborted 且会话不可见时写 unread 并调 `deps.onSettled(settlement)`（通知层用）；aborted 不发。`onRunFinished` 每轮（含压缩）都通知 hook 刷新列表／当前会话／作品数据。`dispose()` 中止全部并清监听。
- **`useHarness` 改造**：删除全局 `abortRef/runTokenRef/armedGoalIdsRef/goalStartingRef/liveFrameRef/pendingLiveRef/liveMessage/running/...`；在初始化 effect 里创建协调器（`runAgentTurn` / `compactSessionContext` / `getConfig` / `appendNotice` / `onRunFinished` / `onLiveMessage` / `onSettled`），`coordinatorRef`+`coordinator` state 供回调与渲染使用；`useSyncExternalStore` 取当前会话快照；额外订阅 `setRunTick` 以刷新侧栏状态。`sendMessage` 只做命令解析／Skill 解析后调 `executeTurn`（校验、草稿物化、附件、乐观消息、`startTurn`）或 `compactContext`；`/goal` 用 `applyGoalCommand` 后调 `setGoalArm`；`retryLast` 看 `canRetry` 快照；`approvePlan` 用 `executeTurn` 的 `onTurnFinished`；goal 自动续行 effect 删除，由协调器驱动。`loadSession` / `activateNewDraft` 不再 abort；`deleteSession` 运行中额外确认 + `clearSession`。`runConfigRef` 每次渲染从 state／refs 组装配置快照。
- **未读与中断**：`interrupted` = `isInterruptedRunTail(messages, running)`（`app/interrupted-run.ts`）；「继续」`continueInterrupted` 先 `armGoalForResume`（仅 active goal，不立即开轮）再 `executeTurn('', true)`。`sessionIndicators` 逐会话交给 `Sidebar`（状态点 `session-item__status--running/done-unread/failed-unread`），`Chat` 新增 `interrupted` / `onContinue` 提示条；可见性 effect 在 `visibilitychange` / focus / blur / 当前会话变化时同步 `setVisibleState`。
- **后台胶水**：`app/background-runtime.ts` 的 `BackgroundRunRuntime` 订阅协调器，`getRunningSessionIds().length` 变化就 `foreground.sync(count)`；`handleSettled` 再检查 `isSessionObserved` 后调用通知器，`aborted` 不发；首次活动运行触发 `permissions.runFirstRunIntro()`（仅 Android、只一次）；点按通知 -> `openSession` + 清未读。`useHarness` 里 `runtimeRef` 在初始化时创建，`onSettled` 接 `runtime.handleSettled`；`loadSession` / `openSessionFromNotification` 取消该会话通知；冷启动用 `window.__novelHost.consumeNotificationLaunchSessionId()`（MainActivity 从 local-notifications 的 `LocalNotficationObject` extra 取 sessionId 并清空）等 ready 后切会话。
- **平台适配**：`platform/android-background.ts`（`ForegroundService` 启动／更新／停止，0→1→0 串行队列，渠道 `novel-harness-background` importance 2，标题「Novel Harness 正在后台运行」+ 正文「N 个会话运行中」，无按钮，失败记录并降级；`isAndroidBackgroundPlatform()` 用 Capacitor.getPlatform() === 'android'）；`platform/android-notifications.ts`（`AndroidCompletionNotifier` 渠道 `novel-harness-run-complete` importance 3、按会话稳定 id、`completionNotificationBody`、`subscribeCompletionNotificationTaps`）；`platform/android-background-permissions.ts`（实时权限状态、首次说明与 localStorage key `novel-harness:android-background-intro-v1`、通知 → `BatteryOptimization` 顺序）；`app/AndroidBackgroundSettings.tsx` 渲染在 Settings「参数」Tab 末尾（仅 Android 传 `androidBackground`）。
- **清单与原生**：`AndroidManifest` 加 `FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_SPECIAL_USE`、`POST_NOTIFICATIONS`、`WAKE_LOCK`、`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`、Capawesome 的 `AndroidForegroundService`（`foregroundServiceType="specialUse"` + `PROPERTY_SPECIAL_USE_FGS_SUBTYPE`）与 `NotificationActionBroadcastReceiver`；保留 `<queries>`、FileProvider。`MainActivity` 增加 `captureNotificationLaunch`、`consumeNotificationLaunchSessionId`。插件自持 `PARTIAL_WAKE_LOCK`。依赖版本：local-notifications 7.0.7、android-foreground-service 7.0.1、android-battery-optimization 7.0.0（Capacitor 仍 7.6.9）。

### 文档先读后写 / 陈旧拒写

- `core/document-actions.ts` 新增 `DocumentObservations`（键 `workspaceId + path` → 观察到的 `updatedAt`）与 `writeDocumentGuarded`：先 `checkDocumentWrite`（未观察／陈旧拒绝，提示先 `read_document` 或“文档已被其他会话更新，请重新读取后再改”），再走仓储条件写，成功后更新观察表；`updatedAt = max(now, current+1)`。`createWritingTools` 每轮新建观察表，`read_document` 成功时登记；`write_document`、`write_chapter`（含换标题时旧路径检查）、`edit_document`、`apply_deai_rewrite`、`accept_review_annotation`（仅代理调用传观察表）、`save_chapter_outline`（旧章纲归档用仅创建）接入；工具描述补“覆盖前先读”提示。删除／回滚／作者面板手动保存仍走原 `putDocument`。
- `core/repository.ts` 新增 `createDocumentIfAbsent` 与 `replaceDocumentIfUnchanged`（返回 `{ok, current}`）；`store/memory.ts` 单线程比较写入；`store/db.ts` 在同一 `['documents','works']` readwrite 事务内 get→比较→put→`tx.done`。`StoredDocument`、`DATABASE_VERSION`（12）与迁移不变。`agent.ts` 在 `WorkspaceBinding` 上带 `documentObservations` 传给工具，轮次结束随绑定丢弃。

### Skills、提示词、导出与复制

- `core/skills.ts` 的 `BuiltinSeed` 支持 `modes`；`BUILTIN_SKILLS` 追加 6 个预设（`builtin-long-form/short-form/review/de-ai-flavor/outline/revise`，全部 builtin/enabled，各自 modes），正文在 `core/skill-content/*.ts`（六份，约 2.3k–3.1k 字）；`normalizeStoredSkill` 对缺 modes 的内置项回退；`validateSkillInput` 把内置名纳入保留名校验。播种仍只补缺失 id。`core/prompts.ts` 的 `BASE_PROMPT`「分段」改为默认叙述句 20–40 字、段落 1–3 句（约 40–120 字）、对白独立可短、不硬拉长／拆碎、特殊文体可长段；删除旧“约 90%／60 字上限”句；Skill 规则后加一句“写章节、审稿、改稿前先加载对应规范 Skill”；字数 6703 → 6683。
- `core/export.ts`：新增 `exportStoryDocuments` / `docxStories` / `DocxSection`（story `chapterNo: null`）/ `exportableDocumentCounts` / `formatDocxExportHint`；`exportableChapterCount` 合计 chapters + stories；`buildDocumentXml` 按 sections 输出；`DOCX_NO_CHAPTERS_MESSAGE` 改为“还没有正文（chapters/ 或 stories/）……”。故事标题回退规则与 chapters 编号规则不变（chapters 仍 1..N）。
- `app/WorkspacePanel.tsx`：导出提示条用 `parseNativeSaveResult`（新 JSON `{ok,path,uri,message}` + 旧 `ok:path` / `error:`），保存成功带 `openUri/openMime` 时在成功提示显示「打开」→ `openExportedFile` → `window.__novelFiles.openFile(uri, viewMimeForExport(format))`；删除 `openExportFolder` / `openDownloadFolder` 入口；`DocumentCopyButton` 以 `IconCopy`/`IconCheck` 纯图标按钮渲染在 `.doc-editor__status`（预览切换旁，`docPreview` 分支之外），复制 `draft` 全文，2 秒状态提示；`formatDocxExportHint` 用于下拉提示。`platform/android-env.ts` 的 `AndroidFileBridge` 去掉 `openDownloadFolder`、加 `openFile`。
- `FileSaveBridge.java`：`saveFile` 成功返回 `{ok:true,path,uri}`（API 29+ `target.toString()`；API<29 `FileProvider.getUriForFile(pkg+".fileprovider", target)`）失败返回 `{ok:false,message}`；`openFile(uri, mime)` 校验 content URI、`ACTION_VIEW` + `FLAG_GRANT_READ_URI_PERMISSION` + `ClipData` + `queryIntentActivities` + `Intent.createChooser("选择应用打开")`，无处理器返回错误；`file_paths.xml` 加 `external-files-path`；清单 `<queries>` 声明 ACTION_VIEW 的 docx 与 text/plain。
- **测试（新增/更新）**：`session-run-coordinator.test.ts`（11）、`interrupted-run.test.ts`（4）、`android-export-open.test.ts`（4）、`workspace-copy.test.ts`（4）、`android-background.test.ts`、`android-notifications.test.ts`、`android-permissions.test.ts`、`android-background-runtime.test.ts`、`android-background-settings.test.ts`、`platform-fetch.test.ts`（+1）；扩展 `prompt-context`、`knowledge`、`slash-export`、`document-edit-delete` 等。全量 82 文件 / 714 用例通过；`typecheck`、`pnpm build`、`pnpm run android:build` 通过。真机验证记录与截图在 `.scratch/v013-multisession-background/verification.md` 与 `.scratch/android-verify/`。
- **限制**：没有并发上限／排队；状态只在内存；不保证国产 ROM 存活；进程被杀不自动续跑（手动「继续」）；`stories/` 短篇仍不能写 `ReviewAnnotation`（类型要求 `chapterNo: number`，`add_review_annotations` 只接受 `chapters/NNN-*.md`）；Android 15 `specialUse` 仅构建通过、未真机验证；10 分钟熄屏 soak 已真机通过（660 片 ×1s，Dozing 下跑完、结算并发出完成通知）；仍未验证 Android 13+ 拒绝通知权限、无处理器提示、同作品并发陈旧拒写真机。

### 真机验收中修掉的 Android 层问题（6670592 / 6df8e05 / 6be808e）

- **并发流回调被覆盖**（`6670592`）：`resolvePlatformFetch()` 原来每次调用都对 Android 新建 `createAndroidFetch(window.__novelStream)`；每个实例第一次 fetch 时都会把全局 `window.__novelStreamChunk/Done/Error` 指向自己的 `active` Map。第二个会话开始流式请求时覆盖了第一个会话的回调，第一条流永远收不到 chunk/done、`runAgentTurn` 不结算（固定单会话测试发现不了）。现在 `resolvePlatformFetch()` 按桥对象缓存 fetch 单例（桌面 bridge / Android bridge 都是），同一 `__novelStream` 只创建一次；桥对象换了才重建。`tests/platform-fetch.test.ts` 新增“两次 resolve 同一 fetch、两个并发流分别收到自己的 chunk 并完成”。
- **长时熄屏后 WebView JS 被挂起**（`6df8e05`）：前台服务与插件 `PARTIAL_WAKE_LOCK` 只保进程；活动不可见约 5 分钟后 Chromium 把 WebView 渲染进程当后台页面挂起（`evaluateJavascript` 不执行、流不结算）。`BackgroundRunRuntime` 在活动运行数变化时调用 `window.__novelHost.setBackgroundRunActive(active)`；MainActivity 记录 `backgroundRunActive`，`onStop` / 收到 true 约 1 秒后 `webView.dispatchWindowVisibilityChanged(View.VISIBLE)` + `resumeTimers()`（同 cordova-plugin-force-webview-visibility 手法），归零则停止该行为。真机 660 片 ×1s 熄屏 Dozing 11 分钟流：跑完、结算、发完成通知。
- **可见性误判**（`6be808e`）：上面的 `dispatchWindowVisibilityChanged(VISIBLE)` 让 `document.visibilityState=visible`、`document.hasFocus()=true`，于是 `syncVisibleState` 把“锁屏/后台”误判为“作者正在看这个会话”，`isSessionObserved()` 为 true → 不置未读、不发完成通知。MainActivity 增加 `appInForeground`（`onResume=true` / `onPause=false`），通过 `__novelHost.isAppInForeground()` 与 `window` 的 `novel-app-foreground` 事件告知网页；`useHarness` 的 `syncVisibleState` 在 Android 原生方法存在时以它为准（桌面/浏览器仍用 `document.visibilityState` + `hasFocus`）。短熄屏回归与 10 分钟 soak 真机均通过。
- **中断提示条位置**（`6df8e05`）：从 `.chat__thread` 滚动内容（长会话会被自动滚到底部而看不到）移到 `.composer-wrap` 输入区上方；`am kill` 重开可见并点「继续」成功。最终 APK `output/novel-harness-v0.1.2-20261225-2239.apk`（SHA256 `a157c64d…dd787c8`），真机验证通过后又在 22:39 安装的版本即含以上全部修复。
