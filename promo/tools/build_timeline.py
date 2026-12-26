"""Build the single timeline used by Remotion and the audio mixer.

Timing is driven by measured edge-tts cue durations, not by round-number
guesses. Outputs src/timeline.json.
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
FPS = 30
WIDTH = 1920
HEIGHT = 1080
SCRIPT_PATH = ROOT / "script.json"
VOICE_DIR = ROOT / "public" / "audio" / "voice"
TIMELINE_PATH = ROOT / "src" / "timeline.json"


def find_tool(name: str) -> str:
    env_name = name.upper()
    if os.environ.get(env_name):
        return os.environ[env_name]
    found = shutil.which(name)
    if found:
        return found
    patterns = [f"compositor-win32-x64-msvc/{name}.exe", f"compositor-linux-x64-gnu/{name}"]
    for pattern in patterns:
        candidate = ROOT / "node_modules" / "@remotion" / pattern
        if candidate.exists():
            return str(candidate)
    raise FileNotFoundError(f"Cannot find {name}; install ffmpeg or set {env_name}")


def audio_duration(cue_id: str) -> float:
    path = VOICE_DIR / f"{cue_id}.mp3"
    if not path.exists():
        raise FileNotFoundError(f"Missing voice cue {path}; run python tools/make_voice.py")
    result = subprocess.run(
        [find_tool("ffprobe"), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        check=True,
        capture_output=True,
        text=True,
    )
    return float(result.stdout.strip())


class Builder:
    def __init__(self, durations: dict[str, float]):
        self.durations = durations
        self.cues: dict[str, dict] = {}
        self.scenes: dict[str, dict] = {}
        self.cursor = 0.0

    def scene(self, scene_id: str, start: float, end: float) -> None:
        self.scenes[scene_id] = {"start": round(start, 4), "end": round(end, 4)}

    def cue(self, cue_id: str, start: float, next_gap: float, texts: dict[str, str]) -> float:
        duration = self.durations[cue_id]
        self.cues[cue_id] = {
            "start": round(start, 4),
            "end": round(start + duration, 4),
            "duration": round(duration, 4),
            "text": texts[cue_id],
        }
        return start + duration + next_gap


def main() -> None:
    script = json.loads(SCRIPT_PATH.read_text(encoding="utf-8"))
    texts = {cue["id"]: cue["text"] for cue in script["cues"]}
    all_ids = list(texts)
    durations = {cue_id: audio_duration(cue_id) for cue_id in all_ids}
    b = Builder(durations)

    # 01 — 雨夜：一句脑洞先被听见
    scene_start = 0.0
    cursor = 1.55
    cursor = b.cue("s1_question", cursor, 0.26, texts)
    cursor = b.cue("s1_answer", cursor, 0.0, texts)
    cursor += 0.30
    b.scene("hook", scene_start, cursor)

    # 02 — 真机实跑：真实 DeepSeek 官方模型
    scene_start = cursor
    cursor = scene_start + 0.65
    cursor = b.cue("s2_real", cursor, 0.20, texts)
    cursor = b.cue("s2_work", cursor, 0.20, texts)
    cursor = b.cue("s2_saved", cursor, 0.0, texts)
    cursor += 0.90
    b.scene("proof", scene_start, cursor)

    # 03 — 书会记得：设定卡、伏笔与连续性
    scene_start = cursor
    cursor = scene_start + 0.65
    cursor = b.cue("s3_forget", cursor, 0.22, texts)
    cursor = b.cue("s3_cards", cursor, 0.22, texts)
    cursor = b.cue("s3_foreshadow", cursor, 0.22, texts)
    cursor = b.cue("s3_context", cursor, 0.0, texts)
    cursor += 0.75
    b.scene("book", scene_start, cursor)

    # 04a — 四种创作模式
    scene_start = cursor
    cursor = scene_start + 0.55
    cursor = b.cue("s4a_modes", cursor, 0.0, texts)
    cursor += 0.55
    b.scene("modes", scene_start, cursor)

    # 04b — 按需 Skills
    scene_start = cursor
    cursor = scene_start + 0.55
    cursor = b.cue("s4b_ask", cursor, 0.22, texts)
    cursor = b.cue("s4b_notall", cursor, 0.0, texts)
    cursor += 0.70
    b.scene("skills", scene_start, cursor)

    # 04c — 长任务
    scene_start = cursor
    cursor = scene_start + 0.65
    cursor = b.cue("s4c_split", cursor, 0.0, texts)
    cursor += 0.90
    b.scene("longgame", scene_start, cursor)

    # 05 — 本地优先、双端、导出
    scene_start = cursor
    cursor = scene_start + 0.70
    cursor = b.cue("s5_local", cursor, 0.20, texts)
    cursor = b.cue("s5_export", cursor, 0.0, texts)
    cursor += 1.05
    b.scene("own", scene_start, cursor)

    # 06 — 品牌收束
    scene_start = cursor
    cursor = scene_start + 0.60
    cursor = b.cue("s6_brand", cursor, 0.0, texts)
    cursor += 2.45
    b.scene("outro", scene_start, cursor)

    # Snap scene cuts to frames so Remotion Sequences never overlap or gap.
    boundaries = [0.0]
    for scene in b.scenes.values():
        boundaries.append(scene["start"])
        boundaries.append(scene["end"])
    for scene in b.scenes.values():
        scene["startFrame"] = int(round(scene["start"] * FPS))
        scene["endFrame"] = int(round(scene["end"] * FPS))
        scene["durationInFrames"] = scene["endFrame"] - scene["startFrame"]
        scene["start"] = scene["startFrame"] / FPS
        scene["end"] = scene["endFrame"] / FPS
    for cue in b.cues.values():
        cue["startFrame"] = int(round(cue["start"] * FPS))
        cue["endFrame"] = int(round(cue["end"] * FPS))

    duration_in_frames = b.scenes["outro"]["endFrame"]
    timeline = {
        "fps": FPS,
        "width": WIDTH,
        "height": HEIGHT,
        "durationInFrames": duration_in_frames,
        "durationSec": round(duration_in_frames / FPS, 3),
        "scenes": b.scenes,
        "cues": b.cues,
        "voice": script["voice"],
        "video": {
            "liveClipSourceStartSec": 203.45,
            "liveClipSpeed": 3.0,
            "liveClipSourceEndSec": 238.15,
            "liveClipDurationSec": round((238.15 - 203.45) / 3.0, 3),
        },
    }
    TIMELINE_PATH.parent.mkdir(parents=True, exist_ok=True)
    TIMELINE_PATH.write_text(json.dumps(timeline, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"duration: {timeline['durationSec']:.2f}s / {duration_in_frames} frames")
    for scene_id, scene in b.scenes.items():
        print(f"  {scene_id:9s} {scene['start']:6.2f} → {scene['end']:6.2f}  ({scene['durationInFrames']}f)")
    print("  cues:")
    for cue_id, cue in b.cues.items():
        print(f"    {cue_id:16s} {cue['start']:6.2f} → {cue['end']:6.2f}")


if __name__ == "__main__":
    main()
