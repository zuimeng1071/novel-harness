"""Synthesize the promo narration with one consistent Chinese voice.

Uses Edge TTS (no API key needed). Each cue is synthesized separately so the
timeline can be locked to measured audio instead of guessed durations.
"""

from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

import edge_tts


ROOT = Path(__file__).resolve().parents[1]
SCRIPT_PATH = ROOT / "script.json"
OUT_DIR = ROOT / "public" / "audio" / "voice"


async def synthesize_cue(cue: dict, voice: dict, force: bool) -> None:
    cue_id = cue["id"]
    audio_path = OUT_DIR / f"{cue_id}.mp3"
    words_path = OUT_DIR / f"{cue_id}.words.json"
    if audio_path.exists() and words_path.exists() and not force:
        print(f"[skip] {cue_id}")
        return
    last_error: Exception | None = None
    for attempt in range(1, 4):
        try:
            communicate = edge_tts.Communicate(
                cue["text"],
                voice["name"],
                rate=voice["rate"],
                pitch=voice["pitch"],
                volume=voice["volume"],
            )
            audio_bytes = bytearray()
            words: list[dict] = []
            async for chunk in communicate.stream():
                if chunk["type"] == "audio":
                    audio_bytes.extend(chunk["data"])
                elif chunk["type"] == "WordBoundary":
                    words.append(
                        {
                            "text": chunk["text"],
                            "offset": chunk["offset"],
                            "duration": chunk["duration"],
                        }
                    )
            if len(audio_bytes) < 1000:
                raise RuntimeError(f"TTS returned only {len(audio_bytes)} audio bytes")
            audio_path.write_bytes(audio_bytes)
            words_path.write_text(json.dumps(words, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"[ok] {cue_id}: {len(audio_bytes)} bytes, {len(words)} word boundaries")
            return
        except Exception as exc:  # network failure is retried, then surfaced
            last_error = exc
            print(f"[retry {attempt}/3] {cue_id}: {exc}", file=sys.stderr)
            await asyncio.sleep(1.5 * attempt)
    raise RuntimeError(f"Failed to synthesize {cue_id}: {last_error}")


async def main() -> None:
    script = json.loads(SCRIPT_PATH.read_text(encoding="utf-8"))
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    force = "--force" in sys.argv
    for cue in script["cues"]:
        await synthesize_cue(cue, script["voice"], force)
    print(f"Voice cues ready in {OUT_DIR}")


if __name__ == "__main__":
    asyncio.run(main())
