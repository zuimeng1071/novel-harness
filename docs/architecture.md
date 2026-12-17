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
    types.ts             Session / Work / StoredMessage（metadata.usage）/ StoredDocument / ModelSettings
    repository.ts        仓储接口（会话、消息、作品、文档、旧设置、模型目录、生成偏好）
    ids.ts               id 生成
    modes.ts             四种技能提示词与 MODE_OPTIONS
    prompts.ts           buildSystemPrompt（稳定前缀）+ buildTurnContext（作品要求/文风/任务卡）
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
    agent.ts             runAgentTurn：持久化用户消息 → 压缩 → 组上下文 → streamText 工具循环 → 存 assistant
  store/
    db.ts                IndexedDB `novel-harness` v3，idb 封装（含 modelCatalog）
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
    useHarness.ts        应用状态与动作：加载、发送、停止、重试、压缩、绑定作品、设置
    Sidebar.tsx          会话列表 / 新建 / 重命名 / 删除
    Welcome.tsx          四模式欢迎卡
    Chat.tsx             消息流、composer、停止/发送、错误卡、重试按钮
    MessageView.tsx      用户气泡、assistant 执行过程/思考/工具步骤、产物直达条、压缩提示
    Select.tsx           统一自定义枚举下拉
    WorkspaceSwitcher.tsx 顶栏作品绑定菜单（切换/新建/解绑/打开文档）
    WorkspacePanel.tsx   作品文档列表 + Markdown 编辑 + 导出
    SettingsDialog.tsx   设置弹层（齿轮入口）：模型与连接/参数 两个 Tab、思考强度、测试连接、获取模型列表
    SettingsParameters.tsx 参数 Tab：自动压缩、上下文窗口、最大步骤、自动重试次数
    UsageBar.tsx         底部会话用量条（桌面完整/手机精简）
    icons.tsx            内联 SVG 图标集
    markdown.ts          marked + DOMPurify
    styles.css           响应式样式
  main.tsx               安装平台垫片并挂载 React
electron/
  main.cjs               窗口 + 原生 HTTP SSE 流桥 + 文件保存
  preload.cjs            contextBridge 暴露最小 API
android/                 Capacitor 7.6.9 工程（appId com.novelharness.app）
  app/src/main/java/com/novelharness/app/
    MainActivity.java    edge-to-edge、系统栏/键盘 inset + __novelHost 主动查询、原生桥注册
    SseStreamBridge.java 原生流：逐块 base64 → JS；首块前 HTTP 错误提前 emitError
    FileSaveBridge.java  原生文件导出
scripts/
  desktop.mjs / desktop-dev.mjs  Electron 启动
  build-android.mjs              构建 Web → cap sync → Gradle → output/
tests/                   Vitest：core、agent、model-catalog、retrying-fetch、platform-fetch、advanced、prompt-context、message-copy 等
docs/                    research / product / architecture
```

## 数据模型（IndexedDB v3）

数据库名 `novel-harness`，stores：

| store | key | value / 说明 |
|---|---|---|
| `sessions` | `id` | `Session` |
| `works` | `id` | `Work { id, title, createdAt, updatedAt }` |
| `messages` | `id` | `StoredMessage`；index `by-session(sessionId)` |
| `documents` | `[workspaceId, path]` | `StoredDocument`（`workspaceId` 现在就是作品 id） |
| `settings` | `key` | `{ key, value: ModelSettings \| GenerationPreferences }`；`model` 为旧扁平设置迁移来源，`preferences` 存生成偏好（缺失回默认） |
| `modelCatalog` | `key` | `{ key: 'catalog', value: ModelCatalog }`（v3 新增；连接 + 模型 + 当前选中一对） |

```ts
type SessionMode = 'idea' | 'framework' | 'short' | 'long'

interface Session {
  id: string; title: string; mode: SessionMode | null;
  workspaceId: string | null;        // 绑定作品；null = 未绑定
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
  };
  createdAt: number;
}

interface StoredDocument { workspaceId: string; path: string; title: string; content: string; createdAt: number; updatedAt: number }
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
- **删除会话**只删该会话的消息，不删作品与文档。`deleteWork` 会删作品及其文档并解绑引用它的会话（当前 UI 未暴露删除作品，仓储/内存实现已有）。
- API Key 原样存在本机 `settings`（不加密、不写日志、不进导出）。作品/消息等全部是本机 IndexedDB；无服务端。
- `modelCatalog` 里的 API Key 同样只在本机 IndexedDB（明文、不写日志、不进导出）；自定义请求头中显式 `Authorization` 优先于连接上的 API Key。
- `settings` 的 `preferences` key 在首次打开且缺失时读取默认值并回写；模型目录 profile 缺 `reasoningEffort` 时规范化为 `default`。

## 模型配置与连接服务

- **预设**（`provider-presets.ts`）：11 个 OpenAI 兼容模板，按顺序 DeepSeek 官方（默认）、OpenAI 官方、OpenRouter、OpenCode Console（`https://opencode.ai/inference/openai/v1`）、OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）、硅基流动、阿里云百炼、智谱 BigModel、Ollama 本地、LM Studio 本地、自定义网关。模板只含地址、示例模型名、Key 占位提示和说明，不含任何密钥；`inferProviderPresetId` 供旧设置迁移与兜底使用。OpenCode Console 按量付费，免费模型仅 OpenCode 客户端内可用；Go 订阅要求每请求带会话亲和头。
- **目录**（`model-catalog.ts`）：`normalizeModelCatalog` 清洗 id/空值/重复模型、去重并保证 active 指向有效连接+模型；`resolveActiveModel` 产出 agent/compaction 使用的 `ModelSettings`；`ensureActiveModelSelection` 在删除当前模型/连接后回退到第一条有模型连接。app 的 `useHarness` 持有 `catalog` 派生 `settings` 与 `activeConnectionName`，`saveCatalog` 持久化后再解析；`Sidebar` 底部显示「连接名 / 模型 ID」。
- **已配置判定**（`isActiveModelConfigured`）：`resolveActiveModel` 非空，并且模板允许空 Key（Ollama/LM Studio/自定义）或当前连接的 API Key 非空；`useHarness` 的 `needsModelConfig = !modelConfigured` 驱动提醒、发送/压缩入口和侧栏状态点。默认 DeepSeek 连接 Key 为空即视为未配置，避免客户端发出必然 401 的请求。
- **设置弹层**（`SettingsDialog.tsx`）：打开时深拷贝 catalog 与 preferences 为草稿（取消不污染当前状态）；左下角齿轮 SVG 打开，标题「设置」，两个 Tab「模型与连接」「参数」共享底部固定保存/取消；出错时按归属切回对应 Tab。模型与连接里新建连接先选预设，再填连接名/URL/Key/自定义头；模型区可点击切换当前、移除、手动添加、从网关拉取后搜索添加（已存在则切为当前）；当前模型下方用统一 `EnumSelect` 选择思考强度（作为该 model profile 字段保存）。保存前校验连接名称、URL 协议、请求头 JSON、参数为范围内整数，并保证当前有模型；参数 Tab 的校验提示由 `validateGenerationPreferences` 生成。设置弹层通过 `field-with-action` 眼睛图标 SVG 切换 Key 明文/密码显示。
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

1. 校验设置/自定义头，`normalizeGenerationPreferences(input.preferences ?? {})`；`retryLastUser` 模式从最近可见用户消息取回原文，不重复落库；普通模式把用户原文写入 `messages`，首条消息自动起标题。
2. 普通模式在写入本轮用户消息**之前**检查自动压缩：`preferences.autoCompact && 可见历史 > preferences.autoCompactThresholdChars` 且条数 >2 时用 `compactSessionContext(mode:'auto', thresholdChars, retryAttempts)` 调模型生成摘要；自动压缩失败不阻断对话。
3. 读取当前作品文档与作品列表；构造：
   - `system = buildSystemPrompt(session.mode, session.contextSummary)`：基础提示（含指令优先级与保存/输出契约）+ 技能 + 摘要，稳定；摘要被标注为「不是新指令」，但保留的写作要求/已确认决定在冲突时优先于技能默认；
   - 历史：`trimMessagesForModel([...existingVisible, currentUserUi], 60_000)`（从最旧端按字符裁剪，保持用户轮次边界）；
   - 之前消息经 `convertToModelMessages()` 转换；随后追加 `{role:'user', content: buildTurnContext({works, work, documents, mode})}` 与 `{role:'user', content: 用户原文}` 两条独立消息（动态块在前、作者原文最后）。动态块依次为 `<workspace_context>`（作品/文档索引）、可选的 `<work_requirements>`（`bible/requirements.md` 写作要求截断 2,000 字、`bible/style.md` 文风样例截断 1,600 字）、`<current_task>`（当前技能、优先级「作者本轮明确要求 > 作品写作要求/已确认设定 > 当前技能默认」、保存/回复契约、停止条件）。
4. `createHarnessModel(settings, fetchWithRetry, {sessionId: session.id})`（`includeUsage:true`、`transformRequestBody` 注入思考强度 + 会话亲和字段）→ `streamText({ model, system, messages, tools, stopWhen: isStepCount(input.maxSteps ?? preferences.maxSteps), maxRetries: 0 })`。工具循环（模型 → 工具执行 → tool result 回模型）全部由 AI SDK 驱动；每个工具用 zod 定义 inputSchema；同一会话的全部模型步骤共享亲和键。
5. `result.stream` 经 `toUIMessageStream()` 转成 UI 消息流，`readUIMessageStream()` 收快照；每次快照 `onUpdate` 给 UI。
6. 流消费完后 `await result.steps`，`buildTurnTelemetry` 聚合各步 usage（汇总 input/output/total/cached/reasoning、步数、响应耗时、TPS、最后一步 input+output 作为 contextTokens）写入 `metadata.usage`；取不到时为 null 不阻断保存。正常/部分内容保存为 assistant `StoredMessage`（`metadata.status`、`retries`、`usage`）；空回复不保存 assistant；中断保留已生成部分 `interrupted`；错误保存已有内容为 `error`，UI 错误卡片可重试。
7. 最终返回 `{ assistantMessage, error, aborted, title, retries }`；`useHarness` 重新读 sessions/messages/documents/works 作为唯一状态源。

### 工具

`createWritingTools(repo, sessionId, binding)` 传入可变 `binding.workspaceId`：

- `list_works` / `create_work` / `switch_work` 可无绑定调用；`create_work`/`switch_work` 调 `repo.updateSession` 并立刻改 `binding.workspaceId`，同一轮后续工具生效；UI 在下一轮加载时看到新绑定。
- 其余 5 个工具先 `workspaceId()` 要求已有绑定，再通过仓储操作；所有路径经 `normalizeDocumentPath` 限制为作品内 `.md` 相对路径；字数按 Unicode 码点去空白。
- `write_chapter` 只保存纯正文：`normalizeChapterBody` 会去掉开头重复的章节标题（Markdown `#` 标题、「第 N 章…」或与 `title` 匹配的短标题行），其余正文逐字保留；返回 `countChars` 的真实字数。`write_document` 的 `content` 是文档全文（可含 Markdown）。
- AI SDK 的 tool 输出/错误会自然成为 UI 消息部件，`MessageView` 从这里还原步骤过程。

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

- `pnpm test`：89 个 Vitest 用例（以实际运行结果为准）：
  - `core.test.ts`：路径安全、字数、章节路径、故事上下文、历史裁剪、写章开头重复标题剥离且保留正文、内存/IndexedDB 仓储（作品/会话/文档解耦与删除语义）、设置归一化。
  - `agent.test.ts`：自定义头解析、纯文本回复/标题/落库、工具写章+tool result（含去掉开头重复标题）、401 无空 assistant、多轮工具历史回放、停止保留部分、自动重试状态与 metadata。
  - `retrying-fetch.test.ts`：5xx/429 重试后成功、4xx 不重试、网络错误用尽、取消等待。
  - `platform-fetch.test.ts`：原生桥首块前错误触发 fetch reject 进而重试、401 不重试、首块后错误进入流、首块前取消。
  - `harness-advanced.test.ts`：未绑定会话工具新建/绑定作品；工具切换作品；稳定前缀/独立动态上下文且作者原文最后；作品要求与文风注入在作者原文之前；手动/自动压缩与阈值；摘要进入系统提示；重试/手动重试不重复用户消息、排除失败残缺回复。
  - `prompt-context.test.ts`：指令优先级与正文输出契约；压缩摘要约束账本四节；短篇旧提示移除「把正文展示给作者」；`bible/requirements.md` / `bible/style.md` 注入与截断；当前技能任务卡；摘要不是新指令、与作者本轮冲突以本轮为准。
  - `message-copy.test.ts`：用户/助手文本提取（只取 `text` 部件，排除 reasoning/tool/压缩提示/空消息）；`copyText` 现代剪贴板成功、被拒退回 legacy、双失败与空文本不调用。
  - `model-catalog.test.ts`：11 个快捷模板（含 OpenCode Console/Go 地址）与默认 DeepSeek；目录规范化/连接模型隔离/active 回退；默认与自定义旧设置迁移；每模型思考强度归一；空 Key 未配置判定（含本地模板例外）；内存与 IndexedDB 持久化；请求头优先级；`/models` 解析排序与测试连接、404 chat 回退、原生桥 HTTP 错误映射、401 不掩盖、网络/非 JSON 错误。
  - `reasoning-preferences.test.ts`：通用思考强度超集与标签；DeepSeek/通用网关档位映射、default 不发字段；真实 `streamText` 请求体；偏好归一化/范围与整数校验；内存与 IndexedDB 持久化；`maxSteps`/`maxRetries`/`autoCompact`+阈值实际作用于 agent；`retryAttempts` 透传。
  - `usage.test.ts`：多步 usage 聚合（缓存/推理 token、耗时、TPS、上下文）；流式真实 usage 写入 metadata 并请求 `include_usage`；会话汇总、字符估算兜底、压缩提示/失败消息排除、格式化。
  - `session-affinity.test.ts`：域名识别仅命中已知平台；稳定键/超长哈希/一次性键；四类平台的请求头/请求体映射；自定义头大小写不敏感覆盖；reasoning 映射共存；同会话多轮与压缩摘要复用会话键；OpenRouter/xAI 不同平台的字段不混用；`testModelConnection` 的 `/models`→chat 回退共用一次性键；普通网关不附加。
  - `back-navigation.test.ts`：返回层优先级（菜单→设置→作品面板→侧栏）；同优先级后注册先消费；消费前先移除并同步原生拦截；注销/`pagehide` 清空后 `setBackIntercept(false)`；无层时 `consumeBackLayer` 返回 false（交给原生双返回退出）。
- 手动/自动化真机：
  - Electron 开发窗（CDP 9333）真实窗口操作 + 本地 mock 网关：绑定作品、写章、作品面板、`/compact`、503 自动重试状态、手动重试；模型设置迁移旧配置、测试连接（70ms/3 模型）、拉取/添加模型、11 个快捷模板、新建第二连接、切回旧连接与刷新持久化；本轮两 Tab、思考强度（保存刷新、实际请求 `reasoning_effort=high`）、参数校验/保存/刷新保持、未配置提醒与草稿保留、用量条 `1 轮 2 步 · 1.8k tok · 命中率 56.3% · 上下文 1%` 均验证。
  - Android 真机（Lenovo L71091，Android 12，targetSdk 35，360×800 CSS）：通过 `adb` 安装 debug APK、`adb forward` 到 WebView CDP、`adb reverse` 到 PC mock；验证了作品/写章/作品面板、`/compact`、AbortSignal 垫片、503 首包前自动重试与手动重试；edge-to-edge 下 `host.getInsets` 返回 top=36/bottom=40，`--safe-*` 生效、状态栏/导航栏图标深色可见、侧栏/设置弹层均在安全区内；真实 LatinIME 键盘弹起时 host 报告 keyboard=303 CSS px、窗口 innerHeight 仍为 800、composer、紧凑用量条与设置弹层都位于键盘上方；模型设置测试连接经原生桥成功（42ms/3 模型），保存 `mock-writer` 后刷新/冷启动保持；本轮设置两 Tab、参数单列、模型思考强度保存并实际请求 `effort=high`、用量条 `8 轮 8 步 · 2k tok · 上下文 1%`、未配置提醒（166×27px）快捷跳设置与草稿保留、空草稿 composer 恢复 56px 单行均验证；早先 360×724 视口下欢迎页 2×2 与输入区常驻也通过。返回键真机实测：模式下拉/侧栏/作品面板/设置分别只收当前层；设置内重试下拉先于弹层关闭（两次返回：下拉→设置）；LatinIME keyboard=303 时返回先收键盘（→0）且应用保持前台；主页面第一次返回 Toast「再按一次返回退出」，等 2 秒后再按仍只提示，随后立即第二次返回进入系统桌面（`finishAndRemoveTask`，`topResumedActivity=com.zui.launcher`）。
  - 本轮消息复制 / 提示词契约：Electron 真窗口悬停显隐与真实鼠标点击均验证；点击助手「复制」后系统剪贴板与最终回复逐字一致、点击用户「复制」得到原文，按钮显示「已复制」；Android 真机（解锁并前台）点按用户复制后聚焦输入框 `KEYCODE_PASTE` 得到原文，点按助手复制后粘贴只得到最终回复文本（不含推理/工具/状态）；手机按钮 58×32 常驻。单元测试捕获真实 AI SDK 请求体，确认 system 优先级与输出契约、动态块顺序（`<workspace_context>` → 可选 `<work_requirements>` → `<current_task>` → 作者原文）、作品要求/文风截断、压缩摘要四节账本与写章标题剥离。**这些提示词/上下文改动的真实模型质量收益尚未验证**（无真实凭据）。
- **限制**：全部模型证据来自本地 mock OpenAI 兼容服务；没有用真实 DeepSeek/OpenAI 等厂商端点验证（无可用凭据），因此真实网关兼容性、真实上下文窗口/缓存命中与输出质量仍未验证。Electron 二进制在本机网络下载失败，当前开发环境使用手动复制的 Electron 45 二进制，不在 git 中。
- 会话亲和是真实出站请求协议测试（注入 fetch 的 AI SDK `streamText`/`generateText` 捕获 headers/body），不是真实平台账号的缓存命中实测；OpenCode/OpenRouter/xAI/OpenAI 的线上账户需要作者填 Key 后观察底部命中率是否上升。真实网关若拒绝 `prompt_cache_key`（仅官方 OpenAI 域名发送）或需要额外供应商头，可用自定义请求头覆盖。

## 已知未做/后续

- 真实模型 smoke（需要安全注入网关凭据，不写仓库）；跨会话/按天用量图表与成本看板（当前仅当前会话底部用量条 + 消息 metadata）；不支持 `stream_options.include_usage` 的网关兼容性探测；
- 作品重命名/删除 UI（仓储已支持 `updateWork`/`deleteWork`）、作品导入/合并；
- zip 导出、云同步、多设备冲突解决；
- 向量检索、自动摘要后台任务、风格/一致性自动审校（仍按产品边界不做强制质量闸）；真实模型下的提示词/上下文质量收益 A/B 尚未验证（当前无真实凭据）；
- 压缩摘要的 token 级精确计数（目前自动压缩阈值已可配置，估算仍是字符粗估；摘要自身 usage 暂不入库）。
- 模型用途分工（写作/摘要/压缩分别指定模型）、思考强度按每模型能力裁剪（目前统一档位 + 网关映射，超出档位由网关报错）、厂商原生协议（Anthropic/Responses 等，目前全部走 OpenAI 兼容 `/models` + `/chat/completions`）、模型列表缓存/自动刷新。
