"""Automated QA for the ~60s vertical Novel Harness usage guide."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
GUIDE_OUT = ROOT / "out" / "guide"
VIDEO = GUIDE_OUT / "novel-harness-guide-60s-vertical.mp4"
COVER = GUIDE_OUT / "novel-harness-guide-cover.png"
SRT = GUIDE_OUT / "novel-harness-guide.srt"
REPORT = GUIDE_OUT / "verify-report.json"
SHEET = GUIDE_OUT / "contact-sheet.jpg"
TIMELINE_PATH = ROOT / "src" / "guide-timeline.json"
EXPECTED_FPS = 30.0
EXPECTED_WIDTH = 1080
EXPECTED_HEIGHT = 1920
SR = 48000

SHEET_ITEMS = [
    (2.8, "00:03  开场 · 一分钟使用指引"),
    (6.3, "00:06  从第一句话开始"),
    (11.0, "00:11  四种模式"),
    (12.0, "00:12  选模式建议"),
    (16.3, "00:16  直接开聊"),
    (20.4, "00:20  写完自动入库"),
    (25.0, "00:25  写进书里"),
    (28.5, "00:28  设定卡 / 伏笔 / 连续性"),
    (32.0, "00:32  计划待审阅"),
    (36.4, "00:36  清单与子智能体"),
    (41.2, "00:41  调用 Skills"),
    (44.4, "00:44  换一种笔法"),
    (48.6, "00:49  四种导出格式"),
    (53.8, "00:54  双端完整可用"),
    (61.2, "01:01  品牌收束"),
]


def find_tool(name: str) -> str:
    env_value = os.environ.get(name.upper())
    if env_value:
        return env_value
    found = shutil.which(name)
    if found:
        return found
    for rel in (
        f"node_modules/@remotion/compositor-win32-x64-msvc/{name}.exe",
        f"node_modules/@remotion/compositor-linux-x64-gnu/{name}",
    ):
        candidate = ROOT / rel
        if candidate.exists():
            return str(candidate)
    raise FileNotFoundError(name)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def run(cmd: list[str]) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(cmd, check=True, capture_output=True)


def load_audio(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as wav:
        assert wav.getframerate() == SR
        assert wav.getnchannels() == 2
        assert wav.getsampwidth() == 2
        data = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
    return data.reshape(-1, 2)


def find_leaks() -> list[str]:
    pattern = re.compile(r"sk-[A-Za-z0-9][A-Za-z0-9._-]{18,}")
    allowed_ext = {".md", ".json", ".ts", ".tsx", ".mjs", ".py", ".srt", ".txt", ".yaml", ".yml"}
    skip_dirs = {"node_modules", "tmp", "preview", "preview2", "preview3", "audio", "frames"}
    leaks: list[str] = []
    for path in ROOT.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in allowed_ext:
            continue
        if any(part in skip_dirs for part in path.parts) or path == REPORT:
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        if pattern.search(text):
            leaks.append(str(path.relative_to(ROOT)))
    return leaks


def main() -> int:
    if not VIDEO.exists():
        print(f"Missing video: {VIDEO}")
        return 1
    checks: list[dict] = []

    def check(name: str, passed: bool, detail: object) -> None:
        checks.append({"name": name, "passed": bool(passed), "detail": detail})
        print(("PASS " if passed else "FAIL ") + name + ": " + str(detail))

    timeline = json.loads(TIMELINE_PATH.read_text(encoding="utf-8"))
    expected_duration = float(timeline["durationSec"])
    probe = json.loads(
        run(
            [find_tool("ffprobe"), "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(VIDEO)]
        ).stdout.decode("utf-8")
    )
    fmt = probe["format"]
    streams = probe["streams"]
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    duration = float(fmt["duration"])
    fps = video_stream.get("r_frame_rate", "0/1") if video_stream else "0/1"
    num, den = fps.split("/")
    fps_value = float(num) / float(den or 1)

    check("has video stream", video_stream is not None, video_stream.get("codec_name") if video_stream else None)
    check("has audio stream", audio_stream is not None, audio_stream.get("codec_name") if audio_stream else None)
    check(
        "duration matches timeline (±0.20s) and stays in the ~60s window",
        abs(duration - expected_duration) <= 0.20 and 59.0 <= duration <= 62.5,
        f"container={duration:.3f}s, timeline={expected_duration:.3f}s",
    )
    check(
        "1080×1920 vertical",
        bool(video_stream) and video_stream.get("width") == EXPECTED_WIDTH and video_stream.get("height") == EXPECTED_HEIGHT,
        f"{video_stream.get('width')}×{video_stream.get('height')}" if video_stream else None,
    )
    check("30 fps", abs(fps_value - EXPECTED_FPS) < 0.01, fps)
    check("video codec h264", bool(video_stream) and video_stream.get("codec_name") == "h264", video_stream.get("codec_name") if video_stream else None)
    check("pixel format yuv420p", bool(video_stream) and video_stream.get("pix_fmt") == "yuv420p", video_stream.get("pix_fmt") if video_stream else None)
    check("audio codec aac", bool(audio_stream) and audio_stream.get("codec_name") == "aac", audio_stream.get("codec_name") if audio_stream else None)
    check(
        "audio 48 kHz stereo",
        bool(audio_stream) and int(audio_stream.get("sample_rate", 0)) == SR and int(audio_stream.get("channels", 0)) == 2,
        f"{audio_stream.get('sample_rate')} Hz / {audio_stream.get('channels')} ch" if audio_stream else None,
    )

    tmp_dir = Path(tempfile.mkdtemp(prefix="nh-guide-verify-"))
    audio_wav = tmp_dir / "final-audio.wav"
    run([find_tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(VIDEO), "-vn", "-ac", "2", "-ar", str(SR), "-acodec", "pcm_s16le", str(audio_wav)])
    audio = load_audio(audio_wav)
    rms = float(np.sqrt(np.mean(audio.astype(np.float64) ** 2)))
    peak = float(np.max(np.abs(audio)))
    clipped = int(np.sum(np.abs(audio) >= 0.999))
    active_rms = float(np.sqrt(np.mean(audio[np.max(np.abs(audio), axis=1) > 0.02].astype(np.float64) ** 2)))
    check("audio is not silent", rms > 0.02, f"rms={rms:.4f} active_rms={active_rms:.4f}")
    check("audio has headroom / no clipping", peak < 0.99 and clipped == 0, f"peak={peak:.4f} clipped_samples={clipped}")
    check("audio duration matches video", abs(len(audio) / SR - duration) < 0.08, round(len(audio) / SR, 3))

    # Timeline integrity: contiguous scenes, 15 cues, no overlaps.
    scenes = timeline["scenes"]
    ordered = sorted(scenes.items(), key=lambda item: item[1]["startFrame"])
    contiguous = ordered[0][1]["startFrame"] == 0 and ordered[-1][1]["endFrame"] == timeline["durationInFrames"]
    for index in range(len(ordered) - 1):
        contiguous = contiguous and ordered[index][1]["endFrame"] == ordered[index + 1][1]["startFrame"]
    cues = sorted(timeline["cues"].items(), key=lambda item: item[1]["startFrame"])
    no_overlap = all(cues[i][1]["endFrame"] <= cues[i + 1][1]["startFrame"] for i in range(len(cues) - 1))
    in_scene = True
    for cue_id, cue in cues:
        if not any(s["startFrame"] <= cue["startFrame"] and cue["endFrame"] <= s["endFrame"] for _, s in ordered):
            in_scene = False
            print("  cue outside any scene:", cue_id)
    check(
        "timeline is 30fps, contiguous and within 60–62s",
        timeline["fps"] == 30
        and abs(timeline["durationInFrames"] / timeline["fps"] - expected_duration) < 0.01
        and 1800 <= timeline["durationInFrames"] <= 1860,
        f"{timeline['durationInFrames']} frames / {expected_duration:.2f}s",
    )
    check("eight contiguous scenes", len(ordered) == 8 and contiguous, [(name, scene["startFrame"], scene["endFrame"]) for name, scene in ordered])
    check("15 narration cues, none overlap, all inside scenes", len(cues) == 15 and no_overlap and in_scene, {"cues": len(cues), "no_overlap": no_overlap, "in_scene": in_scene})
    check("voice metadata is Bailian qwen3-tts-flash / Cherry", timeline["voice"].get("model") == "qwen3-tts-flash" and timeline["voice"].get("name") == "Cherry", timeline["voice"])
    cue_text = {cue_id: cue["text"] for cue_id, cue in cues}
    forbidden = [
        "互通",
        "换端",
        "接着写",
        "接着跑",
        "共用一套体验",
        "手机上也能",
        "同一套写作体验",
        "数据同步",
        "自动同步",
        "云同步",
    ]
    guide_sources = [
        ROOT / "script-guide.json",
        TIMELINE_PATH,
        ROOT / "README-guide.md",
        *sorted((ROOT / "src" / "guide").rglob("*.tsx")),
    ]
    guide_text = "\n".join(
        path.read_text(encoding="utf-8", errors="ignore") for path in guide_sources if path.exists()
    )
    hits = [phrase for phrase in forbidden if phrase in guide_text]
    check("no data-sync or hand-off wording in narration/on-screen copy", not hits, hits or "clean")
    devices_line = cue_text.get("s7_devices", "")
    positive = all(
        token in devices_line
        for token in ["PC", "Android", "完整可用", "写作", "阅读", "编辑", "导出"]
    )
    visual_positive = all(
        token in guide_text
        for token in ["完整工作台", "SAME", "MOBILE", "本地保存", "随时，开写"]
    )
    check(
        "dual-device copy leads with positive complete-experience benefits",
        positive and visual_positive,
        devices_line,
    )
    check(
        "opening greeting and what-this-is line are present",
        cue_text.get("s1_intro", "").startswith("大家好")
        and "带你上手" in cue_text.get("s1_intro", "")
        and "一分钟使用指引" in guide_text,
        cue_text.get("s1_intro"),
    )

    def frame_at(seconds: float) -> Image.Image:
        out = tmp_dir / f"f-{seconds:.3f}.png"
        run([find_tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{seconds:.3f}", "-i", str(VIDEO), "-frames:v", "1", str(out)])
        return Image.open(out).convert("RGB")

    first = frame_at(0.0)
    first_arr = np.asarray(first, dtype=np.float32)
    first_luma = float(np.mean(first_arr[..., 0] * 0.2126 + first_arr[..., 1] * 0.7152 + first_arr[..., 2] * 0.0722))
    check("opening frame is not blank", first_luma > 6.0 and float(np.std(first_arr)) > 8.0, f"mean_luma={first_luma:.1f}, std={float(np.std(first_arr)):.1f}")

    cell_w, cell_h, label_h, cols = 270, 480, 34, 5
    rows = (len(SHEET_ITEMS) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell_w, rows * (cell_h + label_h)), "#171411")
    draw = ImageDraw.Draw(sheet)
    font_path = Path("C:/Windows/Fonts/msyhbd.ttc")
    font = ImageFont.truetype(str(font_path), 17) if font_path.exists() else ImageFont.load_default()
    frame_stats = []
    for index, (seconds, label) in enumerate(SHEET_ITEMS):
        image = frame_at(seconds).resize((cell_w, cell_h), Image.Resampling.LANCZOS)
        x = (index % cols) * cell_w
        y = (index // cols) * (cell_h + label_h)
        sheet.paste(image, (x, y))
        luma = float(np.mean(np.asarray(image, dtype=np.float32) @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)))
        frame_stats.append({"time": seconds, "label": label, "mean_luma": round(luma, 1)})
        draw.rectangle([x + 10, y + cell_h + 9, x + 14, y + cell_h + 25], fill="#E76B42")
        draw.text((x + 22, y + cell_h + 5), label, font=font, fill="#FFF7EB")
    sheet.save(SHEET, quality=90, optimize=True)
    check(
        "15 sampled scenes all non-blank",
        all(item["mean_luma"] > 8 for item in frame_stats),
        {"min_luma": min(item["mean_luma"] for item in frame_stats), "max_luma": max(item["mean_luma"] for item in frame_stats)},
    )

    cover_ok = COVER.exists() and Image.open(COVER).size == (EXPECTED_WIDTH, EXPECTED_HEIGHT)
    check("cover exists 1080×1920", cover_ok, Image.open(COVER).size if COVER.exists() else None)
    srt_cues = SRT.read_text(encoding="utf-8").count(" --> ") if SRT.exists() else 0
    check("sidecar SRT has 15 cues", srt_cues == 15, srt_cues)

    leaks = find_leaks()
    check("no API-key-shaped secret in delivered source/docs", not leaks, leaks or "clean")

    shutil.rmtree(tmp_dir, ignore_errors=True)
    all_passed = all(item["passed"] for item in checks)
    report = {
        "ok": all_passed,
        "file": str(VIDEO.relative_to(ROOT)),
        "sha256": sha256(VIDEO),
        "bytes": VIDEO.stat().st_size,
        "format": {
            "durationSec": duration,
            "videoCodec": video_stream.get("codec_name") if video_stream else None,
            "width": video_stream.get("width") if video_stream else None,
            "height": video_stream.get("height") if video_stream else None,
            "fps": fps,
            "pixFmt": video_stream.get("pix_fmt") if video_stream else None,
            "audioCodec": audio_stream.get("codec_name") if audio_stream else None,
            "audioSampleRate": int(audio_stream.get("sample_rate", 0)) if audio_stream else None,
            "audioChannels": int(audio_stream.get("channels", 0)) if audio_stream else None,
            "bitrate": int(fmt.get("bit_rate", 0)),
        },
        "audio": {
            "rms": round(rms, 5),
            "activeRms": round(active_rms, 5),
            "peak": round(peak, 5),
            "clippedSamples": clipped,
            "rmsDb": round(20 * float(np.log10(max(rms, 1e-9))), 2),
            "peakDb": round(20 * float(np.log10(max(peak, 1e-9))), 2),
        },
        "openingFrame": {"meanLuma": round(first_luma, 2), "std": round(float(np.std(first_arr)), 2)},
        "sampledScenes": frame_stats,
        "timeline": {
            "durationInFrames": timeline["durationInFrames"],
            "durationSec": timeline["durationSec"],
            "scenes": {
                name: {"start": s["start"], "end": s["end"], "frames": s["durationInFrames"]}
                for name, s in scenes.items()
            },
            "cueCount": len(cues),
            "voice": timeline["voice"],
        },
        "cover": {"path": str(COVER.relative_to(ROOT)), "sha256": sha256(COVER)} if cover_ok else None,
        "contactSheet": str(SHEET.relative_to(ROOT)),
        "checks": checks,
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("\n" + ("ALL CHECKS PASSED" if all_passed else "SOME CHECKS FAILED"))
    print(json.dumps({key: report[key] for key in ("ok", "sha256", "bytes", "audio")}, ensure_ascii=False))
    return 0 if all_passed else 1


if __name__ == "__main__":
    sys.exit(main())
