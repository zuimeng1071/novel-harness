"""Export the guide's narration cues as a sidecar SRT."""

from __future__ import annotations

import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TIMELINE = json.loads((ROOT / "src" / "guide-timeline.json").read_text(encoding="utf-8"))
OUT = ROOT / "out" / "guide" / "novel-harness-guide.srt"


def timestamp(seconds: float) -> str:
    total_ms = int(round(seconds * 1000))
    hours, remainder = divmod(total_ms, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    secs, millis = divmod(remainder, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{millis:03d}"


def main() -> None:
    cues = sorted(TIMELINE["cues"].items(), key=lambda item: item[1]["start"])
    blocks = []
    for index, (_, cue) in enumerate(cues, start=1):
        blocks.append(
            "\n".join(
                [
                    str(index),
                    f"{timestamp(cue['start'])} --> {timestamp(cue['end'])}",
                    cue["text"],
                ]
            )
        )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({len(cues)} cues)")


if __name__ == "__main__":
    main()
