# Novel Harness · 约 60 秒竖屏使用指引

> **1080×1920 · 30 fps · 约 60 秒（当前版 61.77 s）· H.264 + AAC 48 kHz 立体声**  
> 一支「从第一句话到成稿」的上手指南：先有开场白，再照着六个步骤看一遍。

![Novel Harness 竖屏使用指引封面](out/guide/novel-harness-guide-cover.png)

## 交付物

| 文件 | 用途 |
|---|---|
| [out/guide/novel-harness-guide-60s-vertical.mp4](out/guide/novel-harness-guide-60s-vertical.mp4) | **竖屏使用指引成片**（1080×1920，30 fps，H.264 + AAC） |
| [out/guide/novel-harness-guide-cover.png](out/guide/novel-harness-guide-cover.png) | 1080×1920 封面（源码第 1840 帧） |
| [out/guide/novel-harness-guide.srt](out/guide/novel-harness-guide.srt) | 15 条旁白的独立字幕文件 |
| [out/guide/contact-sheet.jpg](out/guide/contact-sheet.jpg) | 15 格全片抽帧总览 |
| [out/guide/verify-report.json](out/guide/verify-report.json) | 自动质检报告（规格、音频、抽帧、时间线、文案与密钥扫描） |
| [out/guide/render-report.json](out/guide/render-report.json) | Remotion 正式渲染耗时与参数 |

### 最终交付实测

- 成片 **12,696,534 bytes**（约 12.1 MiB），SHA256 `9764d5093cc34aa4187c88a66c100b0747339b1db280c3daaf170c151d751215`
- 视频：H.264、`yuv420p`、1080×1920、30/1 fps、1853 帧；视频轨 61.77 s，容器时长 **61.781 s**
- 音频：AAC 48 kHz 立体声；整片 RMS 0.1055（−19.54 dBFS）、有效段 RMS 0.1235、峰值 0.9354（−0.58 dBFS）、无削波采样
- 自动质检 **24/24 通过**：规格、音频、时间线与 15 条旁白、双端文案检查、开场白检查、15 个采样场景（亮度 38.3–221.7）、封面、SRT 与密钥扫描全部通过
- 正式渲染耗时 **315 s**（2 并发、CRF 16、PNG 中间帧）

> 2026-12-18 的 88 秒横屏版保留在本目录，说明见 [README.md](README.md)；本文件说明当前这支竖屏使用指引版。

### 版本要点

- **开场白**：片头由旁白问候「大家好，花一分钟，带你上手 Novel Harness」，画面打出「一分钟使用指引」并配六步路线图；随后进入「写小说，从第一句话开始」。开场约 7 秒，不省略任何功能章节。
- **双端正向表述**：双端部分只介绍用户能得到的体验——「PC 和 Android 都完整可用，写作、阅读、编辑、导出都能完成」。标题用「随时，开写」，面板用「都是完整工作台」，收尾强调「本地保存 · 无需账号」。不引入设备间数据关系的说明，也不使用否定句来定义产品。
- 本版 61.77 s / 1853 帧，仍是一分钟级的竖屏短片。

## 这支片怎么讲

| 时间 | 章节 | 旁白 | 画面 |
|---|---|---|---|
| 00:00–00:04.0 | 开场白 · 一分钟使用指引 | 大家好，花一分钟，带你上手 Novel Harness。 | 夜雨与暖光；品牌开场、功能导览说明；六步路线卡依次进场。 |
| 00:04.0–00:07.1 | 从第一句话开始 | 写小说，从第一句话开始。 | 稿纸逐字打出「暴雨夜，修灯人捡到一封寄给十年后的信。」；三步导语预告。 |
| 00:07.1–00:14.3 | **01 / 选一个起点** | 先选一个起点：脑洞、框架、短篇、长篇。每种模式，都配好了趁手的工具。 | 四张代码绘制的模式卡 + 选择建议卡（信息设计，不是界面截图）。 |
| 00:14.3–00:21.9 | **02 / 直接开聊** | 说出你的想法，选好模式，绑定作品，边聊边写。写完，自动存进作品。 | PC 真实界面 + Android 真机界面；PC 上框出「已保存到作品」，配三步说明和示例提示词。 |
| 00:21.9–00:29.7 | **03 / 写进书里，就不会散** | 打开书籍：正文、设定卡、伏笔，都在这。点开能看，随时能改。 | PC 真实界面「书籍 · 设定实体」与 Android 真机同款界面并排；四张功能卡：文档 / 设定卡 / 伏笔 / 连续性笔记。 |
| 00:29.7–00:38.2 | **04 / 长篇有章法** | 长篇先规划：用 plan 审计划，用 goal 自动续跑。任务清单和子智能体，让进度看得见。 | PC + Android 真机「计划待审阅」；四张卡分清「你的命令」`/plan` `/goal` 与「模型工具」`todo_write` `subagent`；提示输入框打 `/` 看菜单。 |
| 00:38.2–00:46.0 | **05 / 文风与 Skills** | 输入斜杠，调用 Skills：古龙、悬疑、修仙。想换什么文风，就换哪支笔。 | 六枚内置文风命令胶囊依次点亮；PC 与 Android 真机「设置 → Skills」；两条上手路径：输入框打 `/` 直接选，或到设置里新建 / 编辑 / 导入。 |
| 00:46.0–00:57.3 | **06 / 导出与双端** | 写完，一键导出 TXT、Markdown、Word 或 JSON。PC 和 Android 都完整可用，写作、阅读、编辑、导出都能完成。 | 左侧四种格式说明，右侧 PC 与 Android 真机导出菜单；深色面板「PC + Android，都是完整工作台」提前滑入，中间是 `SAME UI + CORE / DESKTOP + MOBILE`，底部写「本地保存 · 无需账号」。 |
| 00:57.3–01:01.8 | 收束 · 把脑洞，写成作品 | Novel Harness，把脑洞，写成作品。 | 夜雨、灯光、打开的书；品牌与行动提示；三枚胶囊为「PC + Android」「本地保存」「TXT / MD / DOCX / JSON」。 |

完整旁白与音色参数见 [`script-guide.json`](script-guide.json)；时间线见 [`src/guide-timeline.json`](src/guide-timeline.json)。

## 文案方法

- **先讲用户能得到什么**：完整工作台、四种导出格式、本地保存、无需账号。把功能翻译成用户的动作与结果，不用术语堆砌。
- **不预设质疑，不用否定句做卖点**：不主动引入与核心体验无关的数据关系说明；也不靠反复声明「不支持什么」来建立可信度。
- **不写容易让人误会的衔接想象**：双端部分写清每端都能完成什么，不使用「换一台设备继续同一份内容」这类暗示，让画面和旁白聚焦在当下的使用体验。
- **真实素材不冒充设计图**：界面画面来自已有真实截图，代码设计的导览卡、模式卡与命令卡明确标注为信息设计。

## 真实素材与边界

**画面里的界面不是手绘，也不是生成图。** 本片用到的全部界面画面，均来自仓库 [`docs/screenshots/`](../docs/screenshots/) 中留存的真实应用截图：

| 片中素材 | 来源文件 | 边界 |
|---|---|---|
| 会话与用量（PC / Android） | `desktop-usage.png`、`android-usage.png` | 真实界面；其中的章节 / 用量是项目验证时的示例数据，不是本次新跑的模型评测。 |
| 书籍 · 设定实体（PC / Android） | `desktop-book-entities.png`、`android-book-entities.png` | 真实界面；Android 截图来自项目此前的 **Lenovo L71091 / Android 12 真机**验证留档。 |
| 计划待审阅（PC / Android） | `desktop-plan-review.png`、`android-plan-review.png` | 真实界面；展示交互流程，不代表本次重新执行。 |
| Skills 设置（PC / Android） | `desktop-skills.png`、`android-skills.png` | 真实界面；预设与开关状态取自留档截图。 |
| 导出菜单（PC / Android） | `desktop-export-menu.png`、`android-export-menu.png` | 真实界面；四格式菜单与真实选项一致。 |

- **代码设计、不是截图的部分**：开场白导览卡、夜雨 / 稿纸与逐字打字、模式四卡、`/plan` 等命令卡、格式说明卡、章节编号、进度条与转场、字幕、片尾书页与 CTA，以及全部旁白和配乐。它们在片上不冒充应用界面。
- **双端介绍原则**：PC（Electron）与 Android 使用同源的 React UI 和 TypeScript core，两端都提供写作、阅读、编辑与导出，且都强调本地保存、无需账号。片子按正向功能卖点介绍，不对设备间的数据关系作延伸说明。
- Android 截图是此前真机验证留档，不是本次重新拍摄；本次没有在手机上重跑模型。
- 片中没有出现 API Key、账号、真实密钥输入框或私人数据；密钥只通过进程环境变量提供给 TTS 脚本，不写入仓库和交付物。
- 这是一支**使用指引**，不是「真实模型跑分」或「本次实跑证明」。需要看真实 DeepSeek 运行记录与证据边界，请看旧横屏版留档 [`evidence/real-run/README.md`](evidence/real-run/README.md)。

## 设计语言

- **创作手册，而不是科技发布会**：暖米色纸、墨色宋体、赤陶橙 / 鼠尾草绿 / 琥珀金；开场与片尾回到深墨蓝夜雨，首尾呼应「从一句话开始，写成作品」。
- **竖屏专属版式**：1080×1920 安全区内排版；顶部固定品牌 + 8 段进度条（`START HERE` 后进入 01/06 … 06/06），底部独立深色字幕胶囊；先导览再展开，界面卡片按竖屏阅读顺序分区，不做横屏裁切拉伸。
- **真实界面始终可读**：PC 截图保留 16:9 主画面或按内容需要裁切；Android 截图放入带边框的竖屏设备壳。每处界面角落都标注 `真机界面 · PC` / `Android 真机界面`。
- **一屏只讲一件事**：开场六张路线卡依次进场；模式四卡逐张进场；会话场景在「已保存到作品」处加呼吸高亮；书籍四卡在「随时能改」处依次点亮；命令卡按旁白逐张高亮；六个 Skills 命令在旁白念到「古龙、悬疑、修仙」时同步点亮；双端说明面板在导出段提前滑入，留足阅读时间。
- **转场**：场景边界用 4 帧进 / 5 帧出的纸页上翻擦除（暖纸与深墨交替），不做黑场；每场进场元素从 20–36 px 下方淡入。
- **字体**：Noto Serif SC（大标题）、Noto Sans SC（正文）、Cascadia Code / Mono（命令、标签）；字体随工程放在 `public/fonts/`，由 `src/fonts.ts` 通过 FontFace + delayRender 预加载。

## 声音设计

- **旁白**：`qwen3-tts-flash`，音色 `Cherry`，15 句，通过百炼原生多模态生成接口逐句合成；`tools/guide_make_voice.py` 只从运行时环境变量 `BAILIAN_API_KEY` 读取凭据。15 句全部用于时间线。
- **配乐**：`tools/guide_make_music.py` 纯 numpy 合成，84 BPM、F 大调：毛毡钢琴、暖 pad、轻 sub bass、soft kick、shaker 与场景转折 chime / riser；开收场加很轻的程序化夜雨。不含采样素材或第三方 BGM。
- **终混**：`tools/guide_build_audio.py` 将 15 句旁白统一到约 0.129 有效 RMS，配乐侧链避让人声，首尾夜雨低音量铺底，最后峰值保护并写 48 kHz 立体声 WAV。`out/guide/audio-mix-metrics.json` 保存逐秒 RMS / 峰值，最终成片指标以 `out/guide/verify-report.json` 为准。

## 代码结构（本次新增）

```text
promo/
├── script-guide.json                 竖屏版旁白稿 + 音色参数（唯一文案源）
├── src/guide/
│   ├── GuidePromo.tsx                8 场 Sequence + 顶部栏 / 转场 / 字幕 / 音轨
│   ├── GuideChrome.tsx               顶部品牌与进度条、字幕、纸页转场
│   ├── GuideFrames.tsx               PcFrame / PhoneFrame / CropImage / 标签组件
│   ├── guide-timeline.ts             类型化读取 guide-timeline.json
│   └── scenes/                       Hook / Modes / Chat / Book / Plan / Skills / Export / Outro
├── src/guide-timeline.json           1853 帧 / 61.77 秒 / 8 场 / 15 句的单一时间线
├── public/guide/                     20 张来自 docs/screenshots 的真实界面截图
└── public/audio/
    ├── guide/*.wav                   15 条百炼 TTS 原始旁白
    ├── guide-bgm.wav                 合成配乐
    └── guide-mix.wav                 48 kHz 立体声终混
```

渲染入口仍是共享的 `src/index.ts`，composition 为 `NovelHarnessGuide`。原 `NovelHarnessPromo` 与 88 秒成片保持不动。

## 复现

环境：Windows 11、Node.js 22、Python 3.14（`numpy`、`Pillow`）、Google Chrome；ffmpeg / ffprobe 使用 `@remotion/renderer` 自带的 Windows 二进制，无需全局安装。

```powershell
cd promo
npm install --no-audit --no-fund

# 1) 旁白：需要先在当前进程里设置凭据，不要写进任何文件
$env:BAILIAN_API_KEY = "<你的百炼 API Key>"
$env:BAILIAN_TTS_ENDPOINT = "https://<你的百炼网关>/api/v1/services/aigc/multimodal-generation/generation"
python tools/guide_make_voice.py --force

# 2) 以实测音频时长生成 1853f / 61.77s 时间线
python tools/guide_build_timeline.py

# 3) 合成配乐并混音
python tools/guide_make_music.py
python tools/guide_build_audio.py

# 4) 视觉预览（一次 bundle，多帧静帧）
npm run typecheck
node tools/render_stills.mjs --composition NovelHarnessGuide --frames "55,165,205,310,535,780,1040,1280,1440,1620,1800,1840" --out-dir out/guide/preview

# 5) 正式渲染：1080×1920 / 30fps / H.264 CRF 16 / AAC 320k / 2 并发
node tools/render_video.mjs --composition NovelHarnessGuide --out out/guide/novel-harness-guide-60s-vertical.mp4 --report out/guide/render-report.json --concurrency 2 --crf 16

# 6) 封面、外挂字幕、自动质检
node tools/render_stills.mjs --composition NovelHarnessGuide --frames "1840" --out-dir out/guide/cover
Copy-Item out/guide/cover/frame-1840.png out/guide/novel-harness-guide-cover.png
python tools/guide_make_srt.py
python tools/guide_verify_video.py
```

`guide_verify_video.py` 检查并写入 `out/guide/verify-report.json`：时长与时间线一致且在约 60 秒窗口、1080×1920 竖屏、30 fps、H.264 + yuv420p、AAC 48 kHz 立体声、音频非静音且无削波、首帧非空白、15 个采样场景非空白、封面尺寸、SRT 15 条、8 场连续且 15 条旁白无重叠、双端文案不含误导性衔接表述且采用正向完整体验表述、开场白存在，以及全部文案 / 源码无 API Key 形态字符串，并生成 15 格抽帧总览。

## 质检结果

本次交付自动质检 **24/24 通过**。成片 SHA256、字节数、音量与逐项检查状态以 [`out/guide/verify-report.json`](out/guide/verify-report.json) 为准；同时保留 `out/guide/render-report.json`、`out/guide/audio-mix-metrics.json` 与 `out/guide/contact-sheet.jpg`，便于复核。视频轨按时间线制作；AAC 封装让容器时长比 1853 帧的时间线长 0.014 s，不影响音画同步。

## 素材与安全说明

- 不用任何第三方图片 / BGM 采样；外部素材只有项目自己的界面截图与随工程分发的开源字体（Noto Serif SC / Noto Sans SC / Cascadia，SIL OFL 1.1）。
- 旁白为 AI 合成语音（百炼 `qwen3-tts-flash`，`Cherry`）；发布到平台时建议按平台要求标注 AI 生成语音。
- **不要把 API Key 写进本目录任何文件**；`guide_make_voice.py` 只读 `BAILIAN_API_KEY`，`guide_verify_video.py` 每次都会扫描源码与文档中的密钥形态字符串。
