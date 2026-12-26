"""Automated delivery QA: container/streams, audio levels, frames and contact sheet."""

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
VIDEO = ROOT / "out" / "novel-harness-promo.mp4"
COVER = ROOT / "out" / "novel-harness-promo-cover.png"
SRT = ROOT / "out" / "novel-harness-promo.srt"
REPORT = ROOT / "out" / "verify-report.json"
SHEET = ROOT / "out" / "contact-sheet.jpg"
EXPECTED_DURATION = 88.0
EXPECTED_FPS = 30.0
EXPECTED_WIDTH = 1920
EXPECTED_HEIGHT = 1080
SR = 48000

SHEET_ITEMS = [
    (1.2, "00:01  雨夜 · 一句脑洞"),
    (5.2, "00:05  一个念头，能走多远"),
    (11.2, "00:11  真机实跑 · 真实请求"),
    (19.8, "00:20  真实工具链回放"),
    (25.8, "00:26  已保存 · 本次数据"),
    (31.0, "00:31  设定卡与连续性"),
    (39.2, "00:39  伏笔看板"),
    (50.0, "00:50  四种模式"),
    (59.0, "00:59  按需 Skills"),
    (67.0, "01:07  长任务"),
    (78.0, "01:18  本地优先 · 四格式导出"),
    (87.0, "01:27  品牌收束"),
]


def find_tool(name: str) -> str:
    env_value = os.environ.get(name.upper())
    if env_value:
        return env_value
    found = shutil.which(name)
    if found:
        return found
    for rel in [
        f"node_modules/@remotion/compositor-win32-x64-msvc/{name}.exe",
        f"node_modules/@remotion/compositor-linux-x64-gnu/{name}",
    ]:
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
        assert wav.getframerate() == SR and wav.getnchannels() == 2 and wav.getsampwidth() == 2
        data = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
    return data.reshape(-1, 2)


def main() -> int:
    if not VIDEO.exists():
        print(f"Missing video: {VIDEO}")
        return 1
    checks: list[dict] = []

    def check(name: str, passed: bool, detail: object) -> None:
        checks.append({"name": name, "passed": bool(passed), "detail": detail})
        print(("PASS " if passed else "FAIL ") + name + ": " + str(detail))

    probe = json.loads(
        run(
            [find_tool("ffprobe"), "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(VIDEO)]
        ).stdout.decode("utf-8")
    )
    fmt = probe["format"]
    streams = probe["streams"]
    video_stream = next((stream for stream in streams if stream.get("codec_type") == "video"), None)
    audio_stream = next((stream for stream in streams if stream.get("codec_type") == "audio"), None)
    duration = float(fmt["duration"])
    fps = video_stream.get("r_frame_rate", "0/1") if video_stream else "0/1"
    num, den = fps.split("/")
    fps_value = float(num) / float(den or 1)

    check("has video stream", video_stream is not None, video_stream.get("codec_name") if video_stream else None)
    check("has audio stream", audio_stream is not None, audio_stream.get("codec_name") if audio_stream else None)
    check("duration 88.00s ± 0.10s", abs(duration - EXPECTED_DURATION) <= 0.10, duration)
    check("1920×1080", bool(video_stream) and video_stream.get("width") == EXPECTED_WIDTH and video_stream.get("height") == EXPECTED_HEIGHT, f"{video_stream.get('width')}×{video_stream.get('height')}" if video_stream else None)
    check("30 fps constant frame rate", abs(fps_value - EXPECTED_FPS) < 0.01, fps)
    check("video codec h264", bool(video_stream) and video_stream.get("codec_name") == "h264", video_stream.get("codec_name") if video_stream else None)
    check("pixel format yuv420p", bool(video_stream) and video_stream.get("pix_fmt") == "yuv420p", video_stream.get("pix_fmt") if video_stream else None)
    check("audio codec aac", bool(audio_stream) and audio_stream.get("codec_name") == "aac", audio_stream.get("codec_name") if audio_stream else None)
    check("audio 48 kHz stereo", bool(audio_stream) and int(audio_stream.get("sample_rate", 0)) == SR and int(audio_stream.get("channels", 0)) == 2, f"{audio_stream.get('sample_rate')} Hz / {audio_stream.get('channels')} ch" if audio_stream else None)

    tmp_dir = Path(tempfile.mkdtemp(prefix="nh-promo-verify-"))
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

    # Frame brightness and non-blank checks at the opening and the 12 sheet times.
    def frame_at(seconds: float) -> Image.Image:
        out = tmp_dir / f"f-{seconds:.3f}.png"
        run([find_tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{seconds:.3f}", "-i", str(VIDEO), "-frames:v", "1", str(out)])
        return Image.open(out).convert("RGB")

    first = frame_at(0.0)
    first_arr = np.asarray(first, dtype=np.float32)
    first_luma = float(np.mean(first_arr[..., 0] * 0.2126 + first_arr[..., 1] * 0.7152 + first_arr[..., 2] * 0.0722))
    check("opening frame is not blank", first_luma > 6.0 and float(np.std(first_arr)) > 8.0, f"mean_luma={first_luma:.1f}, std={float(np.std(first_arr)):.1f}")

    sheet = Image.new("RGB", (1920, 810), "#171411")
    draw = ImageDraw.Draw(sheet)
    font_path = Path("C:/Windows/Fonts/msyhbd.ttc")
    font = ImageFont.truetype(str(font_path), 20) if font_path.exists() else ImageFont.load_default()
    frame_stats = []
    for index, (seconds, label) in enumerate(SHEET_ITEMS):
        image = frame_at(seconds).resize((480, 270), Image.Resampling.LANCZOS)
        x, y = (index % 4) * 480, (index // 4) * 270
        sheet.paste(image, (x, y))
        luma = float(np.mean(np.asarray(image, dtype=np.float32) @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)))
        frame_stats.append({"time": seconds, "label": label, "mean_luma": round(luma, 1)})
        label_height = 34
        overlay = Image.new("RGBA", (480, label_height), (15, 13, 11, 190))
        sheet.paste(Image.alpha_composite(sheet.crop((x, y + 270 - label_height, x + 480, y + 270)).convert("RGBA"), overlay).convert("RGB"), (x, y + 270 - label_height))
        draw.rectangle([x + 12, y + 270 - label_height + 9, x + 15, y + 270 - label_height + 25], fill="#F4B65F")
        draw.text((x + 24, y + 270 - label_height + 5), label, font=font, fill="#FFF7EB")
    sheet.save(SHEET, quality=92, optimize=True)
    check("sampled scenes all non-blank", all(item["mean_luma"] > 8 for item in frame_stats), {"min_luma": min(item["mean_luma"] for item in frame_stats), "max_luma": max(item["mean_luma"] for item in frame_stats)})

    check("cover exists 1920×1080", COVER.exists() and Image.open(COVER).size == (1920, 1080), Image.open(COVER).size if COVER.exists() else None)
    check("sidecar SRT has 16 cues", SRT.exists() and SRT.read_text(encoding="utf-8").count(" --> ") == 16, SRT.read_text(encoding="utf-8").count(" --> ") if SRT.exists() else None)

    # Secret scan over delivered text/source files (excluding deps, temp caches and built media).
    pattern = re.compile(r"sk-[A-Za-z0-9]{20,}")
    leaks = []
    allowed_ext = {".md", ".json", ".ts", ".tsx", ".mjs", ".py", ".srt", ".txt", ".jsonl"}
    skip_dirs = {"node_modules", "tmp", "preview", "audio", "frames"}
    for path in ROOT.rglob("*"):
        if not path.is_file() or path.suffix not in allowed_ext:
            continue
        if any(part in skip_dirs for part in path.parts) or path == REPORT:
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        if pattern.search(text):
            leaks.append(str(path.relative_to(ROOT)))
    check("no API-key-shaped secret in delivered source/docs", not leaks, leaks or "clean")

    # Remove temp dir explicitly; this is only decoded QA material.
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
        "cover": {"path": str(COVER.relative_to(ROOT)), "sha256": sha256(COVER)},
        "contactSheet": str(SHEET.relative_to(ROOT)),
        "checks": checks,
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print("\n" + ("ALL CHECKS PASSED" if all_passed else "SOME CHECKS FAILED"))
    print(json.dumps({key: report[key] for key in ("ok", "sha256", "bytes", "audio")}, ensure_ascii=False))
    return 0 if all_passed else 1


if __name__ == "__main__":
    sys.exit(main())
