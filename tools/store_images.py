#!/usr/bin/env python3
"""Makes Chrome Web Store images (needs Pillow: pip install pillow).

    python3 tools/store_images.py

- Every PNG/JPEG in store/raw/ is scaled to fit 1280×800 and centered on a plain background
  → store/screenshot-N.png. Take the raw screenshots at any size; a browser window around
  1280 px wide looks best. Crop out your name, email and avatar first.
- store/promo-440x280.png: the small promo tile, made from the icon and the extension name.
"""

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
STORE = ROOT / "store"
BG = (247, 244, 239)
INK = (34, 34, 34)


def font(size):
    for name in ("/System/Library/Fonts/Helvetica.ttc", "/System/Library/Fonts/SFNS.ttf",
                 "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()


def fit(src, size):
    img = Image.open(src).convert("RGB")
    img.thumbnail(size, Image.LANCZOS)
    canvas = Image.new("RGB", size, BG)
    canvas.paste(img, ((size[0] - img.width) // 2, (size[1] - img.height) // 2))
    return canvas


def promo():
    name = json.loads((ROOT / "_locales/en/messages.json").read_text())["extName"]["message"]
    tile = Image.new("RGB", (440, 280), BG)
    icon = Image.open(ROOT / "icons/icon-128.png").convert("RGBA").resize((96, 96), Image.LANCZOS)
    tile.paste(icon, ((440 - 96) // 2, 48), icon)
    draw = ImageDraw.Draw(tile)
    f = font(28)
    w = draw.textlength(name, font=f)
    draw.text(((440 - w) / 2, 168), name, fill=INK, font=f)
    small = font(15)
    line = "Unofficial · for Dreaming Spanish and French"
    draw.text(((440 - draw.textlength(line, font=small)) / 2, 212), line, fill=(110, 110, 110), font=small)
    return tile


def main():
    STORE.mkdir(exist_ok=True)
    raw = sorted(p for p in (STORE / "raw").glob("*") if p.suffix.lower() in (".png", ".jpg", ".jpeg")) \
        if (STORE / "raw").exists() else []
    for i, p in enumerate(raw[:5], 1):   # the store takes at most 5
        out = STORE / f"screenshot-{i}.png"
        fit(p, (1280, 800)).save(out)
        print(f"✓ {out.relative_to(ROOT)}  ← {p.name}")
    if not raw:
        print("- No screenshots: put them in store/raw/ and run again.")
    promo().save(STORE / "promo-440x280.png")
    print("✓ store/promo-440x280.png")


if __name__ == "__main__":
    main()
