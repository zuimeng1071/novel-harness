"""Turn the real UI capture frames into a compact 3x real-run replay clip.

Raw frames come from Chrome DevTools Page.startScreencast recorded during the
real DeepSeek V4 Pro run. The raw capture lives in .scratch/promo/live and is
intentionally ignored by git; the rendered promo only needs the output clip.
"""

from __future__ import annotations

import bisect
import json
import os
import shutil
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parent
SCRATCH_LIVE = REPO / ".scratch" / "promo" / "live"
TRACE_PATH = SCRATCH_LIVE / "trace.json"
WORK_DIR = ROOT / "out" / "tmp" / "live-clip"
OUT_PATH = ROOT / "public" / "live" / "live-run-timelapse.mp4"
FPS = 30
SPEED = 3.0
SOURCE_START_SEC = 203.45
SOURCE_END_SEC = 238.15


def find_ffmpeg() -> str:
    if os.environ.get("FFMPEG"):
        return os.environ["FFMPEG"]
    found = shutil.which("ffmpeg")
    if found:
        return found
    for rel in [
        "node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe",
        "node_modules/@remotion/compositor-linux-x64-gnu/ffmpeg",
    ]:
        candidate = ROOT / rel
        if candidate.exists():
            return str(candidate)
    raise FileNotFoundError("ffmpeg not found")


def main() -> None:
    trace = json.loads(TRACE_PATH.read_text(encoding="utf-8"))
    frames = trace["frames"]
    times = [frame["elapsedMs"] for frame in frames]
    if WORK_DIR.exists():
        shutil.rmtree(WORK_DIR)
    WORK_DIR.mkdir(parents=True)
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    clip_duration = (SOURCE_END_SEC - SOURCE_START_SEC) / SPEED
    out_frame_count = int(round(clip_duration * FPS))
    for out_index in range(out_frame_count):
        target_ms = (SOURCE_START_SEC + (out_index / FPS) * SPEED) * 1000
        source_index = bisect.bisect_left(times, target_ms)
        source_index = min(source_index, len(frames) - 1)
        if source_index > 0 and abs(times[source_index - 1] - target_ms) < abs(times[source_index] - target_ms):
            source_index -= 1
        source_file = SCRATCH_LIVE / frames[source_index]["file"]
        shutil.copyfile(source_file, WORK_DIR / f"frame-{out_index:05d}.jpg")
    subprocess.run(
        [
            find_ffmpeg(),
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-framerate",
            str(FPS),
            "-i",
            str(WORK_DIR / "frame-%05d.jpg"),
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "17",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(OUT_PATH),
        ],
        check=True,
    )
    report = {
        "source": "Page.startScreencast of real deepseek-v4-pro run",
        "fps": FPS,
        "speed": SPEED,
        "sourceStartSec": SOURCE_START_SEC,
        "sourceEndSec": SOURCE_END_SEC,
        "durationSec": round(out_frame_count / FPS, 3),
        "frames": out_frame_count,
    }
    (ROOT / "evidence" / "real-run" / "live-clip.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
