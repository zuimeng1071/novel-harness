"""Generate reusable grain texture and clean crops of archive screenshots."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"


def make_grain() -> None:
    rng = np.random.default_rng(20261218)
    size = 512
    base = rng.normal(128, 15, (size, size))
    coarse = Image.fromarray(np.uint8(np.clip(rng.normal(128, 20, (64, 64)), 0, 255))).resize(
        (size, size), Image.Resampling.BICUBIC
    )
    coarse_arr = np.asarray(coarse, dtype=np.float32) - 128
    fibers = rng.normal(0, 5, (size, 1)).repeat(size, axis=1)
    for _ in range(90):
        x = int(rng.integers(1, size - 2))
        y = int(rng.integers(0, size))
        length = int(rng.integers(8, 48))
        for dy in range(length):
            yy = (y + dy) % size
            fibers[yy, x] += float(rng.normal(0, 7))
            if dy % 3 == 0:
                fibers[yy, (x + 1) % size] += float(rng.normal(0, 3))
    gray = np.uint8(np.clip(base + coarse_arr * 0.22 + fibers, 0, 255))
    out_dir = PUBLIC / "textures"
    out_dir.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.stack([gray, gray, gray], axis=-1), "RGB").save(out_dir / "grain.png", optimize=True)
    print("wrote", out_dir / "grain.png")


def crop_archive() -> None:
    archive = PUBLIC / "archive"
    crops = [
        ("desktop-plan-review.png", "plan-review-crop.png", (500, 340, 1630, 800)),
        ("desktop-todo.png", "todo-crop.png", (500, 684, 1630, 844)),
        ("desktop-goal.png", "goal-crop.png", (500, 780, 1630, 842)),
    ]
    for source, output, box in crops:
        path = archive / source
        if not path.exists():
            print("skip missing", path)
            continue
        Image.open(path).convert("RGB").crop(box).save(archive / output, optimize=True)
        print("wrote", archive / output)


if __name__ == "__main__":
    make_grain()
    crop_archive()
