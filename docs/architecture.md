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
    types.ts             Session / Work / StoredMessage / StoredDocument / ModelSettings
    repository.ts        仓储接口（会话、消息、作品、文档、设置）
    ids.ts               id 生成
    modes.ts             四种技能提示词与 MODE_OPTIONS
    prompts.ts           buildSystemPrompt（稳定前缀）+ buildTurnContext（每轮尾部）
    tools.ts             createWritingTools：8 个 AI SDK tool + 路径校验
    workspace.ts         路径规范化、字数、章节路径、故事上下文汇总
    history.ts           trimMessagesForModel（60k 字符兜底裁剪）
    model-http.ts        parseCustomHeaders、createHarnessModel（OpenAI 兼容 provider）
    retrying-fetch.ts    首包前自动重试包装 fetch
    compaction.ts        自动/手动上下文压缩、notice、可见消息选择
    agent.ts             runAgentTurn：持久化用户消息 → 压缩 → 组上下文 → streamText 工具循环 → 存 assistant
  store/
    db.ts                IndexedDB `novel-harness` v2，idb 封装
    memory.ts            测试/演示用内存仓储 + 设置归一化
  platform/
    fetch.ts             resolvePlatformFetch：Electron 桥 / Android 桥 / 浏览器 fetch
    polyfills.ts         Android 旧 WebView 的 AbortSignal.any / throwIfAborted 垫片
    android-env.ts       键盘 inset / safe inset CSS 变量与原生文件保存声明
  app/
    App.tsx              页面骨架：侧栏、顶栏、Chat、WorkspacePanel、SettingsDialog
    useHarness.ts        应用状态与动作：加载、发送、停止、重试、压缩、绑定作品、设置
    Sidebar.tsx          会话列表 / 新建 / 重命名 / 删除
    Welcome.tsx          四模式欢迎卡
    Chat.tsx             消息流、composer、停止/发送、错误卡、重试按钮
    MessageView.tsx      用户气泡、assistant 执行过程/思考/工具步骤、产物直达条、压缩提示
    Select.tsx           统一自定义枚举下拉
    WorkspaceSwitcher.tsx 顶栏作品绑定菜单（切换/新建/解绑/打开文档）
    WorkspacePanel.tsx   作品文档列表 + Markdown 编辑 + 导出
    SettingsDialog.tsx   Base URL / API Key / 模型名 / 自定义请求头
    icons.tsx            内联 SVG 图标集
    markdown.ts          marked + DOMPurify
    styles.css           响应式样式
  main.tsx               安装平台垫片并挂载 React
electron/
  main.cjs               窗口 + 原生 HTTP SSE 流桥 + 文件保存
  preload.cjs            contextBridge 暴露最小 API
android/                 Capacitor 7.6.9 工程（appId com.novelharness.app）
  app/src/main/java/com/novelharness/app/
    MainActivity.java    安全区/键盘 inset、原生文件桥注册
    SseStreamBridge.java 原生流：逐块 base64 → JS；首块前 HTTP 错误提前 emitError
    FileSaveBridge.java  原生文件导出
scripts/
  desktop.mjs / desktop-dev.mjs  Electron 启动
  build-android.mjs              构建 Web → cap sync → Gradle → output/
tests/                   Vitest：core、agent、retrying-fetch、platform-fetch、advanced
docs/                    research / product / architecture
```

## 数据模型（IndexedDB v2）

数据库名 `novel-harness`，stores：

| store | key | value / 说明 |
|---|---|---|
| `sessions` | `id` | `Session` |
| `works` | `id` | `Work { id, title, createdAt, updatedAt }` |
| `messages` | `id` | `StoredMessage`；index `by-session(sessionId)` |
| `documents` | `[workspaceId, path]` | `StoredDocument`（`workspaceId` 现在就是作品 id） |
| `settings` | `key` | `{ key, value: ModelSettings }` |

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
interface ModelSettings { baseUrl: string; apiKey: string; model: string; headersJson: string }
```

- **v1 → v2 迁移**：v1 每个会话自动有 `workspaceId = ws-...`。升级时把每个会话的工作区迁成 `works` 记录（id 不变），会话仍指向同一 id，旧文档的 `[workspaceId, path]` 无需搬动；新会话默认 `workspaceId: null`。
- **删除会话**只删该会话的消息，不删作品与文档。`deleteWork` 会删作品及其文档并解绑引用它的会话（当前 UI 未暴露删除作品，仓储/内存实现已有）。
- API Key 原样存在本机 `settings`（不加密、不写日志、不进导出）。作品/消息等全部是本机 IndexedDB；无服务端。

## 模型链路（AI SDK）

`core/agent.ts → runAgentTurn(input)`：

1. 校验设置/自定义头；`retryLastUser` 模式从最近可见用户消息取回原文，不重复落库；普通模式把用户原文写入 `messages`，首条消息自动起标题。
2. 普通模式在写入本轮用户消息**之前**检查自动压缩：可见历史 > 40,000 字符时用 `compactSessionContext(mode:'auto')` 调模型生成摘要，写回 session。
3. 读取当前作品文档与作品列表；构造：
   - `system = buildSystemPrompt(session.mode, session.contextSummary)`：基础提示 + 技能 + 摘要，稳定；
   - 历史：`trimMessagesForModel([...existingVisible, currentUserUi], 60_000)`（从最旧端按字符裁剪，保持用户轮次边界）；
   - 之前消息经 `convertToModelMessages()` 转换；随后追加 `{role:'user', content: 用户原文}` 与 `{role:'user', content: buildTurnContext(...)}` 两条独立消息。
4. `createHarnessModel(settings, fetchWithRetry)` → `streamText({ model, system, messages, tools, stopWhen: isStepCount(maxSteps ?? 8), maxRetries: 0 })`。工具循环（模型 → 工具执行 → tool result 回模型）全部由 AI SDK 驱动；每个工具用 zod 定义 inputSchema。
5. `result.stream` 经 `toUIMessageStream()` 转成 UI 消息流，`readUIMessageStream()` 收快照；每次快照 `onUpdate` 给 UI。
6. 正常/部分内容保存为 assistant `StoredMessage`（`metadata.status`、`retries`）；空回复不保存 assistant；中断保留已生成部分 `interrupted`；错误保存已有内容为 `error`，UI 错误卡片可重试。
7. 最终返回 `{ assistantMessage, error, aborted, title, retries }`；`useHarness` 重新读 sessions/messages/documents/works 作为唯一状态源。

### 工具

`createWritingTools(repo, sessionId, binding)` 传入可变 `binding.workspaceId`：

- `list_works` / `create_work` / `switch_work` 可无绑定调用；`create_work`/`switch_work` 调 `repo.updateSession` 并立刻改 `binding.workspaceId`，同一轮后续工具生效；UI 在下一轮加载时看到新绑定。
- 其余 5 个工具先 `workspaceId()` 要求已有绑定，再通过仓储操作；所有路径经 `normalizeDocumentPath` 限制为作品内 `.md` 相对路径；字数按 Unicode 码点去空白。
- AI SDK 的 tool 输出/错误会自然成为 UI 消息部件，`MessageView` 从这里还原步骤过程。

## 上下文压缩与缓存布局

### 可见消息与失败隔离

`messagesAfterCutoff(messages, session)`：

- 去掉 `metadata.compactionNotice === true` 的提示消息；
- 去掉 `metadata.status === 'error'` 的失败 assistant 残缺回复（界面仍显示）；
- 若存在 `contextCutoffMessageId`，只取它之后的原文。

### 压缩

`compactSessionContext({repo, session, settings, mode:'auto'|'manual', fetchImpl, signal, now, summarize?})`：

- `manual`：压缩全部可见消息；`auto`：仅超阈值且可见条数 >2 时压缩较老部分（`splitAutoCompaction` 从尾部保留至少 2 条/约 14,000 字符；最后一轮 user+assistant 总是保留）。阈值是字符估算，不是 tokenizer。
- 用 `generateText` + 当前模型 + `COMPACTION_SYSTEM_PROMPT` 生成合并摘要（旧摘要 + 被选消息的文本与工具结果）；测试可注入 `summarize` 避免真实模型。
- 写回 `contextSummary` / `contextCutoffMessageId`（目标最后一条消息 id）/ `contextCompactedAt`；插入一条 `compactionNotice` 消息只在界面显示。
- 自动压缩失败返回 `failed` 不抛（除 abort），引擎继续走 60k 字符裁剪兜底；手动失败由 hook 显示错误。
- 摘要位于系统提示中，因此一次压缩会改变一次系统前缀（之后稳定）；这是为释放上下文的预期代价。

### 缓存友好

- 不把每轮变化的作品文档清单放进 system；`buildTurnContext` 只附在本轮最后一条独立消息中，不落库。下轮请求不会带回上一轮的动态块，历史中的原始用户/assistant 文本逐字节稳定。
- 因此前一轮请求的 system + 历史 + 本轮用户原文可以成为下一轮前缀；只有末尾动态块与本轮新增消息变化。工具定义/顺序固定（`createWritingTools` 对象键顺序固定，旧会话工具集不动态增删）。
- 实际服务端缓存命中率/计费尚未采集（`generateText` 用量也未落库），当前优化是协议布局层面的。

## 自动重试与取消

- `createRetryingFetch(inner, {maxAttempts:3, baseDelayMs:700})` 包装从 provider 使用的 fetch（`streamText` 设置 `maxRetries: 0`，避免双层重试）。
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
- `MainActivity` 推送键盘/安全区 inset 到 CSS 变量；`FileSaveBridge` 支持原生导出；`FileSaveBridge`、`SseStreamBridge` 名已从旧项目改名。
- `polyfills.ts` 在挂载前补 `AbortSignal.any` 与 `AbortSignal.prototype.throwIfAborted`（Android 12 WebView 缺少这些新 API）。
- 构建：`pnpm build && pnpm exec cap sync android` 后用 Gradle `assembleDebug`；`pnpm android:build` 已串起并把 APK 复制到 `output/`，可用 `GRADLE_OFFLINE=1` 离线构建。SDK 路径放 `android/local.properties`（已忽略）或 `ANDROID_HOME`；JDK 用 `JAVA_HOME`（21）。

## UI 状态与布局

- `useHarness` 持有 sessions/works/currentSession/messages/documents/settings/running/liveMessage/runStatus/error/canRetry；操作完成后重新从仓储读取，UI 不保留可漂移的副本。
- `sendMessage` 优先识别精确的 `/compact`，其余交给 `executeTurn`；`retryLast` 只在 `canRetry` 时调用 `executeTurn('', true)`；`bindWork`/`createWork` 更新会话绑定和文档列表（运行中不允许切绑定）。
- `Chat` 维持输入草稿、自动滚动与 textarea 自适应高度；错误卡片用 SVG 图标和重试按钮。
- `MessageView`：
  - assistant 内容按 `parts` 分组成执行过程（reasoning / tool-*）与文本；过程块流式时展开，结束后折叠但保留摘要；
  - 每条工具是独立 `<details>`：状态图标（spinner / check / alert）、中文标签、状态词、结果摘要、可展开的参数/结果；推理是单独 `<details>`；
  - 成功的 `write_chapter`/`write_document` 生成「已保存到作品」直达条，调用 `onOpenWorkspace`；
  - `metadata.retries > 0` 显示在过程摘要；`compactionNotice` 渲染为分隔线；`interrupted/error` 提示保留。
- `Select.tsx` 是统一枚举下拉（role listbox、Esc/方向键/Enter/Space、外部点击关闭、对勾与高亮）；顶栏模式使用它；没有原生 `<select>`。
- 图标全部在 `icons.tsx`（内联 SVG 组件，继承 currentColor）；按钮/菜单/发送/停止/重试均用 SVG，不用字符/emoji。
- CSS 响应式：
  - `.app-shell { position: fixed; inset: 0; }` 固定视口，避免 Android 旧 WebView 无 `dvh` 或整页高度撑开；`.app-main → .chat` column，`.chat__scroll { flex:1; min-height:0; overflow-y:auto }`，`.composer-wrap { flex:0 0 auto }` 永远贴底；
  - `.composer-wrap` padding-bottom 计入 `--kb-inset` / `--safe-bottom`；欢迎页在滚动区内 2×2 紧凑卡片，手机无需滚动即可看到输入框；
  - `@media (max-width:820px)`：侧栏变浮层、欢迎卡 2 列、卡片 hint/footnote 隐藏；`@media (max-width:520px)`：缩小顶栏控件、隐藏作品计数与下拉箭头等；
  - `.workspace` 手机全宽，底部操作在安全区内；弹层最大高度受视口可用高度约束。
- `SettingsDialog` 仅 Base URL/API Key/模型/自定义头；底部说明「不发送 temperature 等采样参数」。

## 测试与验证

- `pnpm test`：32 个 Vitest 用例（以实际运行结果为准）：
  - `core.test.ts`：路径安全、字数、章节路径、故事上下文、历史裁剪、内存/IndexedDB 仓储（作品/会话/文档解耦与删除语义）、设置归一化。
  - `agent.test.ts`：自定义头解析、纯文本回复/标题/落库、工具写章+tool result、401 无空 assistant、多轮工具历史回放、停止保留部分、自动重试状态与 metadata。
  - `retrying-fetch.test.ts`：5xx/429 重试后成功、4xx 不重试、网络错误用尽、取消等待。
  - `platform-fetch.test.ts`：原生桥首块前错误触发 fetch reject 进而重试、401 不重试、首块后错误进入流、首块前取消。
  - `harness-advanced.test.ts`：未绑定会话工具新建/绑定作品；工具切换作品；稳定前缀/独立动态上下文；手动/自动压缩与阈值；摘要进入系统提示；重试/手动重试不重复用户消息、排除失败残缺回复。
- 手动/自动化真机：
  - Electron 开发窗（CDP 9333）真实窗口操作 + 本地 mock 网关：绑定作品、写章、作品面板、`/compact`、503 自动重试状态、手动重试。
  - Android 真机（Lenovo L71091，Android 12，360×724 CSS）：通过 `adb` 安装 debug APK、`adb forward` 到 WebView CDP、`adb reverse` 到 PC mock；验证了欢迎页/菜单、绑定新作品、写章、作品面板、`/compact`、AbortSignal 垫片、503 首包前自动重试与手动重试，以及 360 宽下输入区常驻。
- **限制**：全部模型证据来自本地 mock OpenAI 兼容服务；没有用真实 DeepSeek/OpenAI 等厂商端点验证（无可用凭据），因此真实网关兼容性、真实上下文窗口/缓存命中与输出质量仍未验证。Electron 二进制在本机网络下载失败，当前开发环境使用手动复制的 Electron 45 二进制，不在 git 中。

## 已知未做/后续

- 真实模型 smoke（需要安全注入网关凭据，不写仓库）；用量/缓存命中采集与上下文预算看板；
- 作品重命名/删除 UI（仓储已支持 `updateWork`/`deleteWork`）、作品导入/合并；
- zip 导出、云同步、多设备冲突解决；
- 向量检索、自动摘要后台任务、风格/一致性自动审校（仍按产品边界不做强制质量闸）；
- 压缩摘要的 token 级预算与可配置阈值（当前常量在 `compaction.ts`）。
