"""Synthesize the 60s usage-guide narration with Bailian Qwen3 TTS.

The API key is read from BAILIAN_API_KEY at runtime and is never written to
disk. Override the endpoint with BAILIAN_TTS_ENDPOINT when needed.
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPT_PATH = ROOT / "script-guide.json"
OUT_DIR = ROOT / "public" / "audio" / "guide"
DEFAULT_ENDPOINT = (
    "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation"
)


def endpoint_from_env() -> str:
    if os.environ.get("BAILIAN_TTS_ENDPOINT"):
        return os.environ["BAILIAN_TTS_ENDPOINT"]
    base = os.environ.get("DASHSCOPE_BASE_URL", "").strip().rstrip("/")
    if base.endswith("/api/v1"):
        return f"{base}/services/aigc/multimodal-generation/generation"
    return DEFAULT_ENDPOINT


def post_json(url: str, key: str, payload: dict, timeout_sec: int = 120) -> dict:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=data,
        method="POST",
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json; charset=utf-8",
        },
    )
    with urllib.request.urlopen(request, timeout=timeout_sec) as response:
        return json.loads(response.read().decode("utf-8"))


def download(url: str, target: Path, timeout_sec: int = 90) -> None:
    with urllib.request.urlopen(url, timeout=timeout_sec) as response:
        target.write_bytes(response.read())


def synthesize_cue(cue: dict, voice: dict, endpoint: str, key: str, force: bool) -> None:
    cue_id = cue["id"]
    target = OUT_DIR / f"{cue_id}.wav"
    if target.exists() and target.stat().st_size > 1000 and not force:
        print(f"[skip] {cue_id}")
        return
    payload = {
        "model": voice["model"],
        "input": {
            "text": cue["text"],
            "voice": voice["name"],
            "language_type": voice["language_type"],
        },
    }
    last_error: Exception | None = None
    for attempt in range(1, 4):
        try:
            result = post_json(endpoint, key, payload)
            audio = (result.get("output") or {}).get("audio") or {}
            audio_url = audio.get("url")
            if not audio_url:
                raise RuntimeError(f"TTS response has no audio URL: {json.dumps(result, ensure_ascii=False)[:500]}")
            download(audio_url, target)
            print(f"[ok] {cue_id}: {target.stat().st_size} bytes, request_id={result.get('request_id')}")
            return
        except (urllib.error.URLError, TimeoutError, RuntimeError, OSError) as exc:
            last_error = exc
            print(f"[retry {attempt}/3] {cue_id}: {exc}", file=sys.stderr)
            time.sleep(1.5 * attempt)
    raise RuntimeError(f"Failed to synthesize {cue_id}: {last_error}")


def main() -> None:
    key = os.environ.get("BAILIAN_API_KEY", "").strip()
    if not key:
        raise SystemExit("Set BAILIAN_API_KEY in the process environment first.")
    script = json.loads(SCRIPT_PATH.read_text(encoding="utf-8"))
    endpoint = endpoint_from_env()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    force = "--force" in sys.argv
    print(f"[bailian] model={script['voice']['model']} voice={script['voice']['name']} cues={len(script['cues'])}")
    for cue in script["cues"]:
        synthesize_cue(cue, script["voice"], endpoint, key, force)
    print(f"Voice cues ready in {OUT_DIR}")


if __name__ == "__main__":
    main()
