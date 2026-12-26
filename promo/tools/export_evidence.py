"""Turn the local capture state into a human-readable, key-free evidence pack."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parent
STATE = REPO / ".scratch" / "promo" / "live" / "state.json"
TRACE = REPO / ".scratch" / "promo" / "live" / "trace.json"
OUT = ROOT / "evidence" / "real-run"
CN_TZ = timezone(timedelta(hours=8))


def iso_from_ms(value: int) -> str:
    return datetime.fromtimestamp(value / 1000, tz=CN_TZ).isoformat(timespec="seconds")


def main() -> None:
    state = json.loads(STATE.read_text(encoding="utf-8"))
    trace = json.loads(TRACE.read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)

    assistant = next(message for message in state["messages"] if message["role"] == "assistant")
    final_reply = "\n\n".join(
        part.get("text", "") for part in assistant["parts"] if part.get("type") == "text"
    ).strip()
    work = state["works"][0]
    documents = {document["path"]: document for document in state["documents"]}
    chapter = documents["chapters/001-寄往明天的信.md"]
    continuity = documents["memory/continuity.md"]

    steps = []
    for part in assistant["parts"]:
        if not part["type"].startswith("tool-"):
            continue
        name = part["type"][len("tool-") :]
        args = part.get("input", {})
        if name == "write_chapter":
            args = {
                "chapterNo": args.get("chapterNo"),
                "title": args.get("title"),
                "contentChars": len(args.get("content", "")),
                "contentPreview": args.get("content", "")[:120] + "…",
            }
        elif name == "write_document":
            args = {"path": args.get("path"), "contentChars": len(args.get("content", ""))}
        steps.append(
            {
                "step": len(steps) + 1,
                "tool": name,
                "input": args,
                "outputSummary": part.get("output", "")[:400],
            }
        )

    usage = assistant["metadata"]["usage"]
    run = {
        "runDate": iso_from_ms(work["createdAt"])[:10],
        "workCreatedAt": iso_from_ms(work["createdAt"]),
        "verificationMode": "real desktop UI capture + real DeepSeek official API call",
        "endpoint": "https://api.deepseek.com/v1",
        "providerPreset": "DeepSeek 官方",
        "model": "deepseek-v4-pro",
        "availableModelsFromModelsEndpoint": ["deepseek-flash", "deepseek-v4-pro"],
        "connectionTestObserved": {"result": "连接成功", "latencyMs": 397, "modelsDiscovered": 2},
        "captureSetup": {
            "ui": "Novel Harness frontend (Vite dev server, source at HEAD fe954dc)",
            "browser": "Google Chrome 157 headless, CDP-driven",
            "viewport": "1600x900 CSS px, DPR 2",
            "rawScreencastFrames": len(trace["frames"]),
            "wallSeconds": trace["elapsedMs"] / 1000,
        },
        "prompt": trace["prompt"],
        "toolChain": steps,
        "finalReply": final_reply,
        "usage": usage,
        "results": {
            "work": work["title"],
            "documents": [
                {"path": document["path"], "title": document["title"], "chars": len(document["content"])}
                for document in state["documents"]
            ],
            "entities": [
                {
                    "kind": entity["kind"],
                    "name": entity["name"],
                    "summary": entity["summary"],
                    "detailsChars": len(entity["details"]),
                }
                for entity in state["entities"]
            ],
            "foreshadows": [
                {
                    "plantedChapter": foreshadow["plantedChapter"],
                    "status": foreshadow["status"],
                    "content": foreshadow["content"],
                }
                for foreshadow in state["foreshadows"]
            ],
        },
        "captureScreenshotsUsedInFilm": [
            "public/live/live-ready.png",
            "public/live/live-thinking.png",
            "public/live/live-final.png",
            "public/live/live-run-timelapse.mp4",
            "public/live/book-documents.png",
            "public/live/book-entities.png",
            "public/live/book-entity-chen-du.png",
            "public/live/book-foreshadows.png",
            "public/live/book-continuity.png",
            "public/live/home-fresh.png",
            "public/live/slash-skills-crop.png",
        ],
        "captureSourceScreens": [
            "public/live/slash-skills.png",
            "public/live/slash-skills-crop.png (cropped from slash-skills.png in tools/make_textures.py workflow)",
        ],
        "archiveScreensFromEarlierMockRuns": [
            "public/archive/plan-review-crop.png",
            "public/archive/todo-crop.png",
            "public/archive/goal-crop.png",
        ],
        "androidDeviceScreenshot": [
            "public/android/android-doc-preview.png (from docs/screenshots, earlier real-device capture; not part of this DeepSeek run)",
        ],
        "notRunInThisPass": [
            "A second live generation on the Android device; the phone image in the film is an earlier real-device UI capture.",
            "A full automated evaluation of prose quality or long-form consistency beyond the produced outputs saved above.",
        ],
        "secrets": "No API key, Authorization header, or modelCatalog record is included in this evidence pack or in the deliverable files.",
    }
    (OUT / "run.json").write_text(json.dumps(run, ensure_ascii=False, indent=2), encoding="utf-8")
    (OUT / "chapter.md").write_text(chapter["content"], encoding="utf-8")
    (OUT / "continuity.md").write_text(continuity["content"], encoding="utf-8")
    (OUT / "final-reply.md").write_text(final_reply, encoding="utf-8")

    print(f"exported to {OUT.relative_to(ROOT)}")
    print(f"start={run['workCreatedAt']} tools={len(steps)} usage={usage}")


if __name__ == "__main__":
    main()
