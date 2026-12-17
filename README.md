# Novel Harness

聊天优先、本地优先的小说写作 harness。PC（Electron）与 Android 共用一套 React UI 和 TypeScript core；支持脑洞、框架、短篇、长篇四种创作技能，模型通过工具把设定、大纲和章节存进可随时查看、编辑的「作品」。

> 当前是 v0.1.0 可运行原型。**模型链路只用本地 mock OpenAI 兼容网关验证过，尚未用真实厂商模型/真实 Key 做 smoke**；详见下方「验证状态」。

## 界面

桌面：执行过程、产物直达条、最终正文都在消息流里；顶栏是统一自定义下拉与作品绑定菜单。

![桌面聊天界面](docs/screenshots/desktop-chat.png)

桌面：自动重试耗尽后的错误卡片，可「重试这一步」，不重复用户气泡。

![桌面错误与手动重试](docs/screenshots/desktop-error-retry.png)

手机（360×724 CSS）：欢迎页四模式 2×2 紧凑排列，输入区常驻底部无需滚动。

![手机欢迎页](docs/screenshots/android-welcome.png)

手机：绑定作品后的对话，过程摘要、已保存到作品、最终回复；输入区仍在底部可见。

![手机对话页](docs/screenshots/android-chat.png)

模型与连接（桌面）：多条连接各带自己的模型；测试连接直接显示延迟与发现模型数。Android 真机键盘弹起时输入区同样保持在键盘上方。

![桌面模型与连接](docs/screenshots/desktop-settings-connection.png)

新建连接时的快捷厂商模板（只预填地址与示例模型，不含密钥）：

![桌面快捷厂商模板](docs/screenshots/desktop-settings-presets.png)

![手机设置弹层](docs/screenshots/android-settings.png)

![Android 键盘与安全区](docs/screenshots/android-safe-keyboard.png)

## 功能

- **会话**：新建空白会话、自动起标题、重命名、删除、切换；IndexedDB 本机持久化，刷新/重启恢复。
- **作品与绑定**：会话与作品解耦，会话可不绑定；顶栏作品按钮可切换/新建绑定/解除绑定/打开作品面板；模型也可通过 `list_works`、`create_work`、`switch_work` 自动建书/切书。写出来的章节、框架、设定等都落在当前绑定作品。
- **产物入口**：顶栏作品按钮、消息里的绿色「已保存到作品」直达条、作品面板（文档列表、Markdown 编辑、新建/删除、导出 MD/JSON）。
- **四种技能**：脑洞 / 框架 / 短篇 / 长篇；模式是提示词技能，不锁工具、不自动强制流程。
- **8 个写作工具**：`list_works`、`create_work`、`switch_work`、`list_documents`、`read_document`、`write_document`、`write_chapter`、`get_story_context`。
- **过程可视化**：assistant 的执行过程汇总成可折叠块（步骤数、自动重试次数）；思考单独折叠；工具步骤显示中文标签、状态图标、结果摘要，展开可看参数/结果；流式时自动展开。
- **自动重试**：首包输出前遇到网络错误或 408/409/425/429/5xx，自动重试最多 3 次尝试（700ms → 1.4s）；界面实时显示「请求未成功，X 后自动重试（第 N/2 次）…」，成功后过程摘要显示「自动重试 1 次」。有输出后不重放。
- **手动重试**：失败卡片「重试这一步」重发上一条用户消息，不重复气泡、不改标题，并排除失败的残缺回复。取消保留已生成内容并标 interrupted。
- **上下文管理**：
  - 自动压缩：可见历史超过 40,000 字符时用当前模型压缩较老部分（保留最后至少一轮原文与约 14k 字符预算）；`/compact` 手动压缩全部可见历史；聊天记录仍保留可回看。
  - 缓存友好布局：system 只含基础/技能/摘要；每轮变化的作品文档上下文只附在末尾独立消息、不落库；历史原文保持稳定，便于模型侧前缀缓存。
  - 详情与当前限制见 [`docs/architecture.md`](docs/architecture.md) 与 [`docs/product.md`](docs/product.md)。
- **模型配置**：
  - **连接与模型分层**：一条连接保存名称、厂商模板、Base URL、API Key、自定义请求头；模型作为独立条目挂在连接下；可建多条连接，在模型列表里点一个模型即切换为当前使用，聊天使用当前连接+模型；
  - **快捷厂商模板**：DeepSeek 官方、OpenAI 官方、OpenRouter、硅基流动、阿里云百炼、智谱 BigModel、Ollama 本地、LM Studio 本地、自定义网关；只预填地址和示例模型名，不含密钥；DeepSeek 默认带 `deepseek-flash` / `deepseek-v4-pro` 可选项；
  - **测试连接**：`GET /models` 不消耗生成额度，显示延迟与模型数；只有明确不支持 `/models`（404/405/501）且已有模型名时，才发一条极短的非流式 chat 请求验证模型可用；401/403/429/网络错误直接给出明确失败原因，不掩盖问题；
  - **获取模型列表**：拉取 `/models`，搜索/添加/切换模型；也支持手动添加、移除、显示/隐藏 API Key；
  - 旧版扁平设置自动迁移为一条连接 + 一个模型；**不发送 temperature 等采样参数**（调研见下）。
- **界面细节**：所有按钮图标使用内联 SVG，不用 emoji/字符；枚举下拉（模式）使用统一自定义组件，不再是浏览器默认 `<select>`；手机输入区常驻、2×2 欢迎卡。
- **Android 系统栏与键盘适配**：强制 edge-to-edge；原生读取状态栏/导航栏/IME insets，通过 `window.__novelHost.getInsets()` 主动拉取 + 原生回调双路更新 CSS 变量；`safe-top` / `safe-bottom` 同时兼容 `env(safe-area-inset-*)`；底部让位用 `max(--kb-inset, --safe-bottom)`，不会在键盘或导航栏上重复叠加；侧栏、作品面板、设置弹层都避开系统栏；真实系统键盘（303 CSS px）弹起时输入区仍完整可见。

## 快速开始

要求：Node.js 22+、pnpm；桌面需要 Electron 二进制；Android 打包另需 JDK 21 + Android SDK。

```bash
pnpm install
pnpm dev          # 浏览器开发：http://127.0.0.1:5178
pnpm desktop      # Electron 桌面（加载 dist，先 pnpm build；desktop:dev 可配合 dev server）
pnpm build        # tsc --noEmit && vite build（输出 dist/）
pnpm typecheck
pnpm test
```

首次打开是未绑定作品的会话：可直接聊天，或从欢迎卡选技能；要让模型保存内容，在顶栏「未绑定作品」菜单里新建/选择一部作品，或直接对模型说“新建一本书叫…”/“换到《…》”。

在左下角的当前连接入口（显示「连接名 / 模型名」）打开「模型与连接」：选一个快捷厂商模板，填入 API Key，点「测试连接」确认可达；用「获取模型列表」拉取并添加模型，再「保存并使用」。也可以新建多个连接（例如写作与备用网关）分别保存密钥和模型。设置保存在本机 IndexedDB，Key 不加密、不写日志、不随作品导出。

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
- Android 原生流桥在首块前把 HTTP 错误作为 `emitError("HTTP <status>：...")` 抛回，以参与首包前重试；不把错误 JSON 当 SSE。
- `MainActivity` 强制 edge-to-edge 并注入 `window.__novelHost.getInsets()`；首屏 insets 回调早于页面脚本注册时，页面加载后主动拉取，不会出现状态栏/导航栏遮挡。
- `src/platform/polyfills.ts` 为旧 WebView 补 `AbortSignal.any` / `throwIfAborted`。
- 当前真机验证使用的 debug APK 未做 release 签名。

## 数据与隐私

- 全部数据在本机 IndexedDB：库名 `novel-harness`（v3，stores：`sessions`、`works`、`messages`、`documents`、`settings`、`modelCatalog`）。无服务端、无账号、无云同步。
- v1→v2 自动迁移：旧的每会话工作区变成可复用作品记录，文档 id 不变。
- v2→v3：新增 `modelCatalog`；旧的扁平模型设置按连接+模型迁移（未改动的默认设置会得到带 DeepSeek 快捷模型的连接）。
- API Key 明文存在本机 settings 中；不写日志、不进作品导出；共享设备/公共电脑请勿保存敏感 Key。
- 删除会话只删聊天记录，不删除作品/文档；作品删除仓储能力已存在但当前 UI 未暴露。

## 调研：为什么移除温度

厂商方向（2025–2026）已经从采样温度转向推理强度/思考模式：

- DeepSeek 思考模式下 `temperature` 等采样参数不起作用（[DeepSeek 思考模式](https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/)）；
- OpenAI 推理模型不接受任意 `temperature`，推理开启时只支持默认值或忽略采样参数（[OpenAI Reasoning guide](https://platform.openai.com/docs/guides/reasoning)）；
- Anthropic 新模型迁移指南建议省略 `temperature`/`top_p`/`top_k`（[Claude migration guide](https://platform.claude.com/docs/zh-TW/models/opus-5-5/migration-guide#3)）；
- Gemini 2.5 仍可传温度，但默认 1.0，没有“写小说要 0.8”的证据。

结论：通用 OpenAI 兼容写作 harness 不发送 temperature，使用模型默认值；设置里不再出现温度滑杆或“不传温度”复选框。完整记录见 [`docs/research.md`](docs/research.md) 第 5 节。

## 测试

```bash
pnpm typecheck
pnpm test       # 43 个用例（以实际输出为准）
pnpm build
```

测试覆盖：路径安全/字数/故事上下文/历史裁剪；内存与 IndexedDB 仓储（会话、作品、文档解耦、删除语义、模型目录持久化、设置归一化）；模型目录（快捷模板、连接/模型分层与回退、旧设置迁移）；模型服务（自定义头与 Authorization 优先级、`/models` 解析与排序、测试连接、404 回退 chat 且不带 temperature、401 不掩盖、原生桥 HTTP 错误映射）；agent 流式回复、工具写章、401、历史回放、取消；自动重试（5xx/429、4xx 不重试、网络错误、取消等待）；原生流桥首块前 reject/重试/首块后错误/取消；作品新建与切换；稳定上下文布局、自动/手动压缩；手动重试不重复用户消息并排除失败残缺回复。

## 验证状态（如实）

已用本地 mock OpenAI 兼容网关完成：

- **Electron 桌面真窗口**（CDP 驱动）：新建并绑定《长夜行》→ 发送写章请求 → `write_chapter` 工具步骤/思考/最终回复 → 「已保存到作品」→ 作品面板显示并编辑文档；`/compact` 显示压缩提示；注入 503 触发首包前自动重试并显示重试状态与重试次数 metadata；错误卡片「重试这一步」成功且用户气泡不重复；模型设置迁移旧配置、测试连接（70 ms / 3 个模型）、拉取并添加模型、9 个快捷厂商模板、新建第二个连接并保存、切回旧连接后刷新仍保持；输入框与设置弹层均无误。
- **Android 真机 Lenovo L71091（Android 12，targetSdk 35）**：同 mock 经 `adb reverse` 验证—新建并绑定《雨夜行》→ 写第一章 → 产物直达条/作品面板；`/compact` 提交给 mock 并显示压缩提示；注入 503 后原生桥首包前报错、自动重试成功并显示「自动重试 1 次」；手动重试成功且不重复用户消息。模型设置中「测试连接」经原生桥成功（42 ms / 3 个模型），添加 `mock-writer` 并保存后刷新/冷启动保持；新 edge-to-edge 布局下状态栏/导航栏图标清晰、内容避让，侧栏/设置弹层均在安全区内；切到真实 LatinIME 键盘（insets=303 CSS px）时输入区上移到键盘上方，设置弹层（高 441 CSS px）仍完整显示在键盘上方；360×800 欢迎页 2×2 且输入区常驻。
- **未验证**：真实 DeepSeek/OpenAI/Claude/Gemini 端点与真实 Key（本会话没有可用凭据）；真实模型下的工具调用稳定性、真实上下文缓存命中与计费。若你有可用网关，可在设置里填入后按同样的写章流程做首次真实 smoke。

## 已知未做 / 后续

- 真实模型 smoke、真实网关兼容性/输出质量验证、用量与缓存命中统计（当前无 token/cache 仪表盘）；
- 作品重命名/删除 UI（仓储已有）、作品导入/合并、zip 导出（当前仅 MD/JSON 单文档/作品导出）；
- 多设备同步、云同步、登录；提示词/插件市场；向量检索；
- 模型用途分工（例如写作/摘要分别指定不同模型，目前只区分连接与当前模型）；远端模型列表缓存；各厂商原生协议（Anthropic/Responses 等，目前统一 OpenAI 兼容 `/models` + `/chat/completions`）；
- 质量闸、章节契约、自动审校/重写、候选审批队列、后台自动摘要任务——按产品边界明确不做；
- 上下文压缩阈值为字符粗估常量（`compaction.ts`），不是精确 tokenizer 计数；后续可做成按模型配置。

## 文档

- [`docs/product.md`](docs/product.md)：当前产品规格、工具、重试、压缩与界面验收。
- [`docs/architecture.md`](docs/architecture.md)：代码结构、数据模型、AI SDK 链路、缓存布局、重试/压缩/平台桥。
- [`docs/research.md`](docs/research.md)：DSH/星月写作调研、旧项目教训、温度参数调研与决定。
