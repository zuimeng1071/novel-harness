"""Export the narration cues as a sidecar SRT for accessibility/reuse."""

from __future__ import annotations

import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TIMELINE = json.loads((ROOT / "src" / "timeline.json").read_text(encoding="utf-8"))


def timestamp(seconds: float) -> str:
    total_ms = int(round(seconds * 1000))
    hours, remainder = divmod(total_ms, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    secs, millis = divmod(remainder, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{millis:03d}"


def main() -> None:
    cues = sorted(TIMELINE["cues"].items(), key=lambda item: item[1]["start"])
    lines = []
    for index, (_, cue) in enumerate(cues, start=1):
        lines += [str(index), f"{timestamp(cue['start'])} --> {timestamp(cue['end'])}", cue["text"], ""]
    out = ROOT / "out" / "novel-harness-promo.srt"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")
    print("wrote", out.relative_to(ROOT), "cues", len(cues))


if __name__ == "__main__":
    main()
