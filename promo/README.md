# Novel Harness 项目宣传片 · 用代码拍一次真实写小说

> **2026-12-26 新增：约 60 秒竖屏使用指引版（1080×1920，开场白 + 双端独立说明修订）**  
> 成片、文案、真实截图来源与复现方式见 [README-guide.md](README-guide.md)。  
> 下面保留 2026-12-18 的 88 秒横屏项目宣传片说明，二者互不覆盖。旧横屏版里关于双端衔接的旧旁白不再采用；当前口径以竖屏指引为准：**PC 与 Android 都是完整工作台，本地保存、无需账号**。

> **88 秒 · 1920×1080 · 30 fps · H.264 + AAC 48 kHz 立体声**  
> 主题：**把脑洞，写成作品。** 聊天是入口，作品才是答案。

![Novel Harness 宣传片封面](out/novel-harness-promo-cover.png)

成片：[out/novel-harness-promo.mp4](out/novel-harness-promo.mp4)  
封面：[out/novel-harness-promo-cover.png](out/novel-harness-promo-cover.png)  
发布文案与旁白全文：[文案.md](文案.md)  
12 格抽帧总览：[out/contact-sheet.jpg](out/contact-sheet.jpg)  
自动质检报告：[out/verify-report.json](out/verify-report.json)

### 最终交付实测

- 成片：**26,529,448 bytes**（约 25.3 MiB），SHA256 `facaaf78cdb9dfd073bdea5c95aaffd87f45b2869ba124499fc3380f5b355550`
- 视频：H.264 High，`yuv420p` limited range，BT.709，1920×1080，30/1 fps，2,640 帧，88.000 s
- 音频：AAC 48,000 Hz 立体声，RMS 0.1114（−19.07 dBFS）、峰值 0.9058（−0.86 dBFS）、无削波采样；最终渲染 2 并发约 458 s
- 自动质检 17/17 通过；首帧平均亮度 30.55（非空白/非黑帧），12 格抽帧场景平均亮度均 > 32；源码与文档 API-key 形态扫描 clean

---

## 这支片子是什么

不是把功能列表做成 PPT，而是用「一个雨夜脑洞 → 真的被写进书里 → 书越长越有记忆 → 作者继续按自己的方式写」讲一遍 Novel Harness：

| # | 时间 | 章节 | 这一场在讲什么 / 用了什么画面 |
|---|---|---|---|
| 1 | 00:00–00:07.73 | 雨夜 · 一句还没被写下的故事 | 代码绘制的夜雨、路灯和灯下光锥；一句脑洞被逐字打出，随后被灯光卷进纸页。开场有灯、有字，不是黑帧。 |
| 2 | 00:07.73–00:27.50 | **01 / 真机实跑** | 真实产品界面放在浏览器窗框里：同一句提示词、真实 DeepSeek 官方模型、真实工具回放（3×）、最终回复与「已保存到作品」。所有主画面来自本次实际运行；屏幕帧录了 10,119 张，成片用其中约 347 个采样点做加速回放。画面下方弹出本次落库统计：1,220 字 / 8 步 / 3 张设定卡 / 1 条待回收伏笔。 |
| 3 | 00:27.50–00:46.63 | **02 / 作品记忆** | 左侧是编辑式大标题与三张能力卡，右侧是同一部《长夜修灯人》的真实书籍抽屉：第 1 章正文 → 设定实体 → 陈渡展开详情 → 伏笔看板 → 连续性笔记。强调「写进作品，就不会散」。 |
| 4 | 00:46.63–00:53.73 | 03 / 四种模式 | 深色舞台上的四张阶梯色卡：脑洞 / 框架 / 短篇 / 长篇；随旁白逐张点亮并抬起。 |
| 5 | 00:53.73–01:03.23 | 03 / 按需 Skills | 左侧 /gulong → /suspense 的打字终端预览 + 六个内置 Skill 卡片；右侧放真实项目界面的「命令与 Skills」菜单截图（裁掉原界面外框杂物，仅做圆角容器）。点明「本次实跑模型自己加载了 /suspense」。 |
| 6 | 01:03.23–01:09.97 | 03 / 长任务 | 一条线串起 /goal、/plan、todo_write、subagent 四个检查点；底部拼接真实界面的计划待审阅、任务清单、目标条三个裁片。 |
| 7 | 01:09.97–01:21.10 | **04 / 本地优先** | 米色纸上「故事，只属于你。」；三条本机 / 无账号 / 无云同步；设备叠放（桌面上是真实主界面的欢迎页，手机上是项目已留档的 Android 真机截图）；TXT / Markdown / Word / JSON 四张文件卡依次入画。 |
| 8 | 01:21.10–01:28.00 | 收束 | 回到雨夜与那盏灯：品牌、终极金句「聊天是入口，作品才是答案。」、三个事实 chip、手绘感的发光打开的书。 |

## 真实在哪里，设计在哪里

**真机 × 真模型**是这支片的锚点，不是泛泛的卖点包装：

- 2026-12-18 在本机用 Novel Harness 的真实前端（`pnpm dev`，源码 HEAD `fe954dc`）设置 **DeepSeek 官方** 连接。设置页测到「连接成功 · 397 ms · 发现 2 个模型」，模型列表返回 `deepseek-flash`、`deepseek-v4-pro`。
- 用 `deepseek-v4-pro` 运行一次真实写章任务：新建并绑定《长夜修灯人》→ 自主加载「悬疑冷峻」Skill → 写入第 1 章《寄往明天的信》（界面显示 1,220 字）→ 保存陈渡 / 槐安巷 / 寄给十年后的信 3 张设定卡 → 埋 1 条待回收伏笔 → 写入 `memory/continuity.md` 并显示「已保存到作品」。最终用量条：1 轮 / 4 步 / 72.0 tok/s / 95.1k tok / 89.2% 命中率 / 20% 上下文。
- 完整脱敏证据包在 [`evidence/real-run/`](evidence/real-run/)；`run.json` 保留提示词、8 步工具调用、用量、落库产物清单。成片不含 API Key。
- **设计部分**：夜景、灯光、转场、模式四卡、Skills 终端视觉、长任务流程、旁白与配乐均为代码生成；其中模式卡与长任务四节点是对产品能力的图形化信息设计，不冒充实时截图。真实 UI 截图/裁片均在画面上给出「真实界面 / REAL UI」等提示或直接来自本次运行。
- **不夸大的边界**：本次只重新跑了桌面浏览器里的真实 DeepSeek 流程。手机画面来自项目此前 Android 真机验证保存的界面截图，用于说明双端形态，并非本次模型运行在手机上再次跑了一遍；计划审阅、清单、目标条三个真实界面裁片来自既有本地 mock 验证，不是本次 DeepSeek 的截图。详见 [`evidence/real-run/README.md`](evidence/real-run/README.md) 的「证据边界」。

## 设计语言

不套模板，也不把产品片做成深蓝科技风：

- **夜与纸的双色叙事**：开篇/收尾是深墨蓝的雨夜与琥珀色路灯，产品段落是暖米色纸、墨黑宋体、朱砂橙和鼠尾草绿的「编辑手记」色。进入产品是灯光把纸点亮；结束再回到雨夜那盏灯。
- **字体**：大标题用 Noto Serif SC（Noto Serif SC VF 变量字重，900/860 的厚宋体），正文用 Noto Sans SC，代码 / 标签用 Cascadia Code / Mono。字体文件随工程放在 `public/fonts/`，`src/fonts.ts` 用 FontFace + `delayRender` 等全部字体加载好才渲染第一帧。
- **镜头与纪律**：真实 UI 永远可读且完整；字幕统一放底部深色圆角胶囊里，不压 UI 关键内容（浏览器窗、书籍抽屉都给它留了安全间距）。转场用「纸页掀起」/「灯光圆形擦除」，不是黑场转场。
- **动效**：每个场景只让一个重点动；大标题逐行揭示，模式卡按旁白逐张点亮；终端命令按语音节奏从 `/gulong` 切到 `/suspense`；数字统计在真机最终帧才弹入。所有动效都由 `useCurrentFrame` + 帧率驱动，渲染结果可复现。
- **配乐**：**纯代码合成**，没有采样素材，也没有找现成 BGM。84 BPM、F 大调的毛毡钢琴 + 暖 pad + 很轻的 sub bass / soft kick / shaker，场景切换点有低脉冲、钟声与 riser；开篇和结尾加入程序化带通噪声模拟夜雨。
- **交付编码**：Remotion 用 PNG 中间帧 + H.264 CRF 16 + AAC 320k 输出，显式设置 `colorSpace: 'bt709'`，成片为标准 `yuv420p`、limited range、BT.709 元数据（不是 JPEG 中间帧容易产生的全范围 `yuvj420p`）。`render_video.mjs` 默认就是 PNG 中间帧；实测重渲染 2640 帧约 6 分钟。

## 代码结构与产物

```text
promo/
├── script.json                     旁白稿 + 音色参数（唯一文案源）
├── src/
│   ├── index.ts / Root.tsx         注册合成，启动前确保字体就绪
│   ├── NovelHarnessPromo.tsx       8 个 Sequence、纸页转场、全局字幕、Audio
│   ├── timeline.json               由脚本生成的时间线：88.0s / 2640f / 16 条旁白
│   ├── timeline.ts / theme.ts / anim.ts / fonts.ts
│   ├── components/                 CaptionBar、Stage、Rain、BrowserWindow
│   └── scenes/                     Hook / Proof / Book / Modes / Skills / LongGame / Own / Outro
├── public/
│   ├── fonts/                      Noto Serif/Sans SC 与 Cascadia（随工程）
│   ├── live/                       本次真机 + 真模型采集的真实界面静帧 + 实跑回放 mp4 + 裁切素材
│   ├── archive/                    既有真实界面的计划/清单/目标裁片（非本次模型）
│   ├── android/                    既有 Android 真机界面截图
│   ├── textures/grain.png          程序生成纸纹颗粒
│   └── audio/                      bgm.wav、voice/*.mp3、mix.wav
├── tools/
│   ├── make_voice.py               Edge TTS 逐句合成
│   ├── build_timeline.py           实测音频时长 → 帧精度时间线
│   ├── make_music.py               纯 numpy 合成配乐
│   ├── build_audio.py              人声归一 + 侧链压乐 + 夜雨 + 峰值保护
│   ├── build_live_clip.py          原始 CDP 帧 → 3× 实跑回放 (需要 .scratch 原帧)
│   ├── make_textures.py            颗粒纹理 + archive 裁片
│   ├── render_stills.mjs           一次 bundle 多帧静帧质检
│   ├── render_video.mjs            正式 H.264/AAC 渲染（系统 Chrome）
│   ├── export_evidence.py          脱敏证据包导出
│   ├── make_srt.py                 外挂字幕
│   └── verify_video.py             成片容器/音频/帧/密钥扫描/联系表质检
├── evidence/real-run/              真实运行留档（run.json、第一章、连续性笔记、脱敏说明）
├── 文案.md                          发布标题/简介/标签/章节/旁白全文
└── out/                            最终交付（mp4、cover、srt、contact-sheet、verify-report）
```

## 复现

环境：Windows 11 + Node.js 22 + npm + Python 3.14（`numpy`、`Pillow`、`edge-tts==7.4.2`）+ 已安装的 Google Chrome（`C:\Program Files\Google\Chrome\Application\chrome.exe`）。ffmpeg/ffprobe 用 `@remotion/renderer` 自带的 Windows 二进制，无需全局安装。

```powershell
cd promo
npm install --no-audit --no-fund

# 1) 旁白：16 条短句，Edge TTS，一个音色
python tools/make_voice.py            # 需要重来加 --force

# 2) 时间线：以实测每句 mp3 时长为依据；输出 88.0s / 2640f / src/timeline.json
python tools/build_timeline.py

# 3) 配乐（纯 numpy 合成，约 88s）
python tools/make_music.py

# 4) 混音：旁白 + 侧链压低后的配乐 + 首尾夜雨；输出 public/audio/mix.wav 和 out/audio/mix-metrics.json
python tools/build_audio.py

# 5) 先看若干静帧，确认字体、遮挡、字幕安全边距（约 45 秒）
node tools/render_stills.mjs --frames "0,60,150,220,320,550,790,885,1080,1340,1500,1780,2000,2280,2530,2635" --out-dir out/preview

# 6) 正式渲染：1920×1080、30fps、H.264 CRF 16 + AAC 320k，2 并发
node tools/render_video.mjs --out out/novel-harness-promo.mp4 --concurrency 2 --crf 16

# 7) 质检：流规格、时长、音频 RMS/峰值、首帧亮度、12 格抽帧、密钥扫描、SHA256
python tools/verify_video.py

# 8) 外挂字幕
python tools/make_srt.py
```

**关于实跑回放的再生成**：`public/live/live-run-timelapse.mp4` 是从真实运行期间 CDP `Page.startScreencast` 抓到的 10,119 张屏幕帧中抽取的（源 203.45–238.15 s，3× 加速，30 fps，347 帧）。原始帧和 trace 留在被 `.gitignore` 忽略的 `.scratch/promo/live/`。仅仅重新渲染成片不需要它们——回放 mp4 已在 `public/live/`；若要重做这 10 秒，需先保留/恢复原始采集帧，再运行 `python tools/build_live_clip.py`。

## 质检基线（最终产物 17/17 通过）

`python tools/verify_video.py` 会检查并写入 `out/verify-report.json`：时长 88.00s、1920×1080、30fps 恒定帧率、H.264 + yuv420p、AAC 48 kHz 立体声、音频非静音且无削波、首帧不黑、12 个抽帧场景均非空、封面尺寸、外挂 SRT 16 条、交付源码/文档中无 API key 形态字符串、并计算成片 SHA256。画面抽帧总览写到 `out/contact-sheet.jpg`。

音频设计值（`build_audio.py`）：旁白有效 RMS 0.135（约 −17.4 dBFS），人声说话时配乐自动压到约 0.45× 以下，停顿处让配乐回到正常底噪；加上首尾夜雨（RMS ~0.021）后，终混 RMS 约 0.112、峰值 0.905（≈ −0.87 dBFS），无削波。`out/audio/mix-metrics.json` 保留逐秒 RMS/峰值。

## 素材 / 技术说明

- 本工程不依赖 Remotion Studio 的云端渲染，也不需要另装无头 Chrome；`render_stills.mjs` / `render_video.mjs` 显式指向系统 Chrome 并用 `chromeMode: 'chrome-for-testing'`，避免首次自动下载 headless shell 卡住。
- 运行 `npm run typecheck` 检查 TS/JSON 时间线类型。
- 图标、灯、雨、打开的书、纸纹、配乐全部是本工程代码/生成器的产出；仅有的外部素材是项目自己的界面截图、随字体分发的开源字体、以及 Edge TTS 生成的合成旁白。
- 旁白音色 `zh-CN-XiaoxiaoNeural`，语速 +8%，音高 −3 Hz。发布文案中写明这是 AI 合成语音。
- 字体许可：Noto Serif SC / Noto Sans SC 与 Cascadia Code 为 SIL Open Font License 1.1；字体原文件来自本机 Windows 字体目录，仅复制进本宣传片工程随附，供复现与渲染使用。
- **不要把 API Key 写进本目录任何文件**。真机运行的凭据只在运行时由操作者输入；采集用的 Chrome profile 已在完成后删除，成片和证据包不含 key。
