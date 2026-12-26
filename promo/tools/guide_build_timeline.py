"""Build the frame-accurate timeline for the vertical usage guide.

Timing comes from the measured Bailian TTS wav durations. The cut lands just
over one minute because the revised opening greeting and the explicit
"PC / Android data are separate" narration take priority over hitting an
artificial 60.00s mark.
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
WIDTH = 1080
HEIGHT = 1920
NOMINAL_DURATION_SEC = 60.0
SCRIPT_PATH = ROOT / "script-guide.json"
VOICE_DIR = ROOT / "public" / "audio" / "guide"
TIMELINE_PATH = ROOT / "src" / "guide-timeline.json"


def find_tool(name: str) -> str:
    env_name = name.upper()
    if os.environ.get(env_name):
        return os.environ[env_name]
    found = shutil.which(name)
    if found:
        return found
    for rel in (
        f"compositor-win32-x64-msvc/{name}.exe",
        f"compositor-linux-x64-gnu/{name}",
    ):
        candidate = ROOT / "node_modules" / "@remotion" / rel
        if candidate.exists():
            return str(candidate)
    raise FileNotFoundError(f"Cannot find {name}; set {env_name}")


def audio_duration(cue_id: str) -> float:
    path = VOICE_DIR / f"{cue_id}.wav"
    if not path.exists():
        raise FileNotFoundError(f"Missing {path}; run tools/guide_make_voice.py")
    result = subprocess.run(
        [
            find_tool("ffprobe"),
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "csv=p=0",
            str(path),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    return float(result.stdout.strip())


SCENE_PLAN = [
    ("hook", ["s1_intro", "s1_hook"], 0.42, 0.14, 0.26),
    ("modes", ["s2_modes_a", "s2_modes_b"], 0.13, 0.08, 0.14),
    ("chat", ["s3_chat_a", "s3_chat_b"], 0.13, 0.08, 0.14),
    ("book", ["s4_book_a", "s4_book_b"], 0.13, 0.08, 0.14),
    ("plan", ["s5_plan_a", "s5_plan_b"], 0.13, 0.08, 0.14),
    ("skills", ["s6_skills_a", "s6_skills_b"], 0.13, 0.08, 0.14),
    ("export", ["s7_export_a", "s7_devices"], 0.13, 0.08, 0.18),
    ("outro", ["s8_brand"], 0.18, 0.0, 1.02),
]


def main() -> None:
    script = json.loads(SCRIPT_PATH.read_text(encoding="utf-8"))
    texts = {cue["id"]: cue["text"] for cue in script["cues"]}
    durations = {cue_id: audio_duration(cue_id) for cue_id in texts}
    scenes: dict[str, dict] = {}
    cues: dict[str, dict] = {}
    cursor = 0.0

    for scene_id, cue_ids, lead_sec, gap_sec, tail_sec in SCENE_PLAN:
        start = cursor
        speech_cursor = start + lead_sec
        for index, cue_id in enumerate(cue_ids):
            duration = durations[cue_id]
            cues[cue_id] = {
                "start": round(speech_cursor, 4),
                "end": round(speech_cursor + duration, 4),
                "duration": round(duration, 4),
                "text": texts[cue_id],
            }
            speech_cursor += duration
            if index < len(cue_ids) - 1:
                speech_cursor += gap_sec
        cursor = speech_cursor + tail_sec
        scenes[scene_id] = {"start": round(start, 4), "end": round(cursor, 4)}

    for cue in cues.values():
        cue["startFrame"] = int(round(cue["start"] * FPS))
        cue["endFrame"] = int(round(cue["end"] * FPS))

    total_frames = int(round(cursor * FPS))
    ordered_ids = [item[0] for item in SCENE_PLAN]
    start_frames = [
        int(round(scenes[scene_id]["start"] * FPS)) for scene_id in ordered_ids
    ]
    for index, scene_id in enumerate(ordered_ids):
        start_frame = start_frames[index]
        end_frame = (
            start_frames[index + 1]
            if index + 1 < len(start_frames)
            else total_frames
        )
        scenes[scene_id] = {
            "start": round(start_frame / FPS, 4),
            "end": round(end_frame / FPS, 4),
            "startFrame": start_frame,
            "endFrame": end_frame,
            "durationInFrames": end_frame - start_frame,
        }

    timeline = {
        "fps": FPS,
        "width": WIDTH,
        "height": HEIGHT,
        "durationInFrames": total_frames,
        "durationSec": round(total_frames / FPS, 4),
        "nominalDurationSec": NOMINAL_DURATION_SEC,
        "scenes": scenes,
        "cues": cues,
        "voice": script["voice"],
    }
    TIMELINE_PATH.write_text(
        json.dumps(timeline, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(
        f"duration: {timeline['durationSec']:.2f}s / {total_frames} frames"
    )
    for scene_id, scene in scenes.items():
        print(
            f"  {scene_id:7s} {scene['start']:6.2f} → {scene['end']:6.2f} "
            f"({scene['durationInFrames']}f)"
        )
    print("  cues:")
    for cue_id, cue in cues.items():
        print(
            f"    {cue_id:16s} {cue['start']:6.2f} → {cue['end']:6.2f} "
            f"({cue['duration']:5.2f}s)"
        )
    if abs(timeline["durationSec"] - NOMINAL_DURATION_SEC) > 2.2:
        raise RuntimeError(
            f"Duration {timeline['durationSec']:.2f}s drifted too far from the nominal "
            f"{NOMINAL_DURATION_SEC:.0f}s cut; retune SCENE_PLAN or narration"
        )


if __name__ == "__main__":
    main()
