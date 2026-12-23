"""生成 Novel Harness 的桌面与 Android 图标（N 字母标 + 陶土色渐变底）。

需要 Pillow 与 numpy（维护者本地一次性生成用，不参与应用打包流程）：
    python scripts/generate-icons.py
输出：build/icon.ico、build/icon.png、android/app/src/main/res/mipmap-* 下的 ic_launcher*.png。
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ANDROID_RES = ROOT / "android" / "app" / "src" / "main" / "res"
BUILD = ROOT / "build"
SIZE = 1024
FONT_CANDIDATES = [
    r"C:\Windows\Fonts\georgiab.ttf",
    r"C:\Windows\Fonts\georgia.ttf",
    r"C:\Windows\Fonts\timesbd.ttf",
]
CREAM = (255, 244, 228, 255)
GOLD = (244, 202, 120, 235)
GRADIENT_START = (0xC4, 0x6F, 0x4C)
GRADIENT_END = (0x7A, 0x35, 0x24)


def font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    raise SystemExit("找不到可用的西文衬线字体")


def gradient_background() -> Image.Image:
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    t = (xx + yy) / (2 * SIZE)
    channels = [
        (GRADIENT_START[i] + (GRADIENT_END[i] - GRADIENT_START[i]) * t).astype(np.uint8)
        for i in range(3)
    ]
    rgb = np.stack(channels, axis=-1)
    return Image.fromarray(rgb, "RGB").convert("RGBA")


def draw_mark(image: Image.Image, scale: float = 1.0) -> None:
    """在图上画奶油色衬线 N 与一条金色短横；scale<1 时用于自适应前景的安全区。"""
    draw = ImageDraw.Draw(image)
    mark_font = font(round(700 * scale))
    bbox = draw.textbbox((0, 0), "N", font=mark_font)
    width = bbox[2] - bbox[0]
    height = bbox[3] - bbox[1]
    x = (SIZE - width) / 2 - bbox[0]
    y = (SIZE - height) / 2 - bbox[1] - 12 * scale
    offset = round(12 * scale)
    draw.text((x + offset, y + offset), "N", font=mark_font, fill=(60, 20, 10, 70))
    draw.text((x, y), "N", font=mark_font, fill=CREAM)
    half = round(98 * scale)
    bar_y = round(838 * scale + (1 - scale) * SIZE / 2)
    draw.rounded_rectangle(
        [SIZE / 2 - half, bar_y, SIZE / 2 + half, bar_y + round(12 * scale)],
        radius=round(6 * scale),
        fill=GOLD,
    )


def rounded_mask(radius: int) -> Image.Image:
    mask = Image.new("L", (SIZE, SIZE), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, SIZE - 1, SIZE - 1], radius=radius, fill=255)
    return mask


def circle_mask() -> Image.Image:
    mask = Image.new("L", (SIZE, SIZE), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, SIZE - 1, SIZE - 1], fill=255)
    return mask


def make_launcher() -> Image.Image:
    base = gradient_background()
    draw_mark(base)
    highlight = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(highlight).rounded_rectangle(
        [26, 26, SIZE - 27, SIZE - 27],
        radius=210,
        outline=(255, 235, 214, 52),
        width=6,
    )
    launcher = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    launcher.paste(base, (0, 0), rounded_mask(230))
    launcher.alpha_composite(highlight)
    return launcher


def make_round_launcher() -> Image.Image:
    base = gradient_background()
    draw_mark(base)
    round_icon = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    round_icon.paste(base, (0, 0), circle_mask())
    return round_icon


def make_adaptive_foreground() -> Image.Image:
    foreground = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    draw_mark(foreground, scale=0.82)
    return foreground


def save_all() -> None:
    BUILD.mkdir(parents=True, exist_ok=True)
    launcher = make_launcher()
    round_launcher = make_round_launcher()
    foreground = make_adaptive_foreground()

    launcher.resize((512, 512), Image.LANCZOS).save(BUILD / "icon.png")
    launcher.resize((256, 256), Image.LANCZOS).save(
        BUILD / "icon.ico",
        format="ICO",
        sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)],
    )

    densities = {
        "mdpi": (48, 108),
        "hdpi": (72, 162),
        "xhdpi": (96, 216),
        "xxhdpi": (144, 324),
        "xxxhdpi": (192, 432),
    }
    for density, (launcher_px, foreground_px) in densities.items():
        folder = ANDROID_RES / f"mipmap-{density}"
        launcher.resize((launcher_px, launcher_px), Image.LANCZOS).save(folder / "ic_launcher.png")
        round_launcher.resize((launcher_px, launcher_px), Image.LANCZOS).save(
            folder / "ic_launcher_round.png"
        )
        foreground.resize((foreground_px, foreground_px), Image.LANCZOS).save(
            folder / "ic_launcher_foreground.png"
        )
    print("icons generated")


if __name__ == "__main__":
    save_all()
