#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FirstK — 1200x630 Open Graph share card generator (Pillow).

Output: kpop-live-hub/og-image.png  (1200x630, RGB)

The generated PNG is committed to the repository; GitHub Actions and CI never
need Pillow (CI only checks the committed file's size/dimensions).  Re-run this
script locally (or whenever the brand copy changes):

    python3 collector/generate_og_image.py
    python3 collector/generate_og_image.py --out kpop-live-hub/og-image.png

Brand: dark #1B1B26 → #0A0A10 gradient, Toss-blue #3182F6 accent, the FirstK
"K" app icon (icons/icon-512.png) and a 7-language pill row.
"""
from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path
from typing import List, Optional, Tuple

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

WIDTH, HEIGHT = 1200, 630
HERE = Path(__file__).resolve().parent          # kpop-live-hub/collector
ROOT = HERE.parent                               # kpop-live-hub/
DEFAULT_OUT = ROOT / "og-image.png"
ICON_PATH = ROOT / "icons" / "icon-512.png"

TOSS_BLUE = (49, 130, 246)
TOSS_BLUE_LIGHT = (111, 179, 255)
TOP_BG = (27, 27, 38)       # #1B1B26
BOTTOM_BG = (10, 10, 16)    # #0A0A10
TEXT_MAIN = (245, 247, 250)
TEXT_MUTED = (156, 166, 184)
PILL_BG = (32, 40, 58)
PILL_BORDER = (64, 88, 132)

WORDMARK = "FirstK"
HEADLINE = "Korea-first K-pop news & schedules"
SUBLINE = "Comebacks · live stages · broadcasts in 7 languages"
URL_TEXT = "rwn929-sketch.github.io/firstk"
BADGE_TEXT = "Auto-updated every 30 min"
LANG_PILLS = ["EN", "ES", "ZH", "JA", "AR", "RU", "KO"]

FONT_CANDIDATES_BOLD = [
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/workspace/.local/lib/python3.12/site-packages/cv2/qt/fonts/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
    "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf",
]
FONT_CANDIDATES_REGULAR = [
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/workspace/.local/lib/python3.12/site-packages/cv2/qt/fonts/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
    "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",
]


def _find_font(candidates: List[str]) -> Optional[str]:
    for p in candidates:
        if Path(p).is_file():
            return p
    return None


def _font(size: int, bold: bool = False, override: Optional[str] = None) -> ImageFont.FreeTypeFont:
    path = override or _find_font(FONT_CANDIDATES_BOLD if bold else FONT_CANDIDATES_REGULAR)
    if path is None:
        raise SystemExit("generate_og_image: no usable TrueType font found on this machine")
    return ImageFont.truetype(path, size)


def _fit_font(draw: ImageDraw.ImageDraw, text: str, size: int, max_width: int,
              bold: bool = False, override: Optional[str] = None) -> ImageFont.FreeTypeFont:
    """Shrink the font size until `text` fits inside max_width."""
    s = size
    while s > 10:
        f = _font(s, bold=bold, override=override)
        if draw.textlength(text, font=f) <= max_width:
            return f
        s -= 2
    return _font(s, bold=bold, override=override)


def _background() -> Image.Image:
    # vertical gradient #1B1B26 -> #0A0A10
    grad = Image.new("RGB", (1, HEIGHT))
    px = grad.load()
    for y in range(HEIGHT):
        t = y / (HEIGHT - 1)
        px[0, y] = tuple(int(TOP_BG[i] * (1 - t) + BOTTOM_BG[i] * t) for i in range(3))
    bg = grad.resize((WIDTH, HEIGHT), Image.BILINEAR)

    # soft Toss-blue radial glows (right icon halo + subtle top-left lift)
    def glow(cx: float, cy: float, radius: float, strength: float) -> Image.Image:
        sw, sh = 96, 48
        small = Image.new("L", (sw, sh), 0)
        sp = small.load()
        for yy in range(sh):
            for xx in range(sw):
                dx = (xx + 0.5) / sw * WIDTH - cx
                dy = (yy + 0.5) / sh * HEIGHT - cy
                d = math.sqrt(dx * dx + dy * dy) / radius
                v = max(0.0, 1.0 - d)
                sp[xx, yy] = int(255 * strength * (v ** 2))
        big = small.resize((WIDTH, HEIGHT), Image.BICUBIC).filter(ImageFilter.GaussianBlur(18))
        layer = Image.new("RGB", (WIDTH, HEIGHT), TOSS_BLUE)
        return Image.composite(layer, Image.new("RGB", (WIDTH, HEIGHT), (0, 0, 0)), big)

    glow_r = glow(965, 255, 420, 0.80)
    glow_l = glow(80, 620, 380, 0.28)
    bg = ImageChops.screen(bg, ImageChops.screen(glow_r, glow_l))

    # thin accent bar along the top edge
    d = ImageDraw.Draw(bg)
    d.rectangle([0, 0, WIDTH, 6], fill=TOSS_BLUE)
    return bg


def _paste_icon(card: Image.Image, x: int, y: int, size: int) -> None:
    if ICON_PATH.is_file():
        icon = Image.open(ICON_PATH).convert("RGBA").resize((size, size), Image.LANCZOS)
        # soft shadow under the rounded tile
        shadow = Image.new("RGBA", (size + 48, size + 48), (0, 0, 0, 0))
        sd = ImageDraw.Draw(shadow)
        sd.rounded_rectangle([24, 30, size + 24, size + 34], radius=int(size * 0.225),
                             fill=(0, 0, 0, 150))
        shadow = shadow.filter(ImageFilter.GaussianBlur(14))
        card.paste(shadow, (x - 24, y - 24), shadow)
        card.paste(icon, (x, y), icon)
    else:
        # fallback: blue rounded tile with a white K
        tile = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        td = ImageDraw.Draw(tile)
        td.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.225),
                             fill=(24, 34, 56, 255), outline=TOSS_BLUE, width=6)
        f = _font(int(size * 0.62), bold=True)
        td.text((size / 2, size / 2), "K", font=f, fill=(245, 247, 250), anchor="mm")
        card.paste(tile, (x, y), tile)


def _draw_pills(draw: ImageDraw.ImageDraw, x: int, y: int, h: int = 52,
                gap: int = 12, pad_x: int = 22, font_size: int = 26) -> int:
    f = _font(font_size, bold=True)
    cx = x
    for code in LANG_PILLS:
        tw = draw.textlength(code, font=f)
        w = int(tw + pad_x * 2)
        draw.rounded_rectangle([cx, y, cx + w, y + h], radius=h // 2,
                               fill=PILL_BG, outline=PILL_BORDER, width=2)
        draw.text((cx + w / 2, y + h / 2 - 1), code, font=f, fill=TEXT_MAIN, anchor="mm")
        cx += w + gap
    return cx - gap


def _draw_badge(draw: ImageDraw.ImageDraw, right_x: int, y: int, text: str) -> None:
    f = _font(22, bold=False)
    tw = draw.textlength(text, font=f)
    dot_r = 7
    total = dot_r * 2 + 10 + tw
    x0 = right_x - total
    draw.ellipse([x0, y + 6, x0 + dot_r * 2, y + 6 + dot_r * 2], fill=(56, 211, 159))
    draw.text((x0 + dot_r * 2 + 10, y), text, font=f, fill=TEXT_MUTED)


def build_card(out_path: Path) -> Path:
    card = _background()
    draw = ImageDraw.Draw(card)

    margin_x = 80
    right_edge = WIDTH - margin_x

    # --- top: app icon + wordmark
    icon_top = 62
    icon_size = 104
    _paste_icon(card, margin_x, icon_top, icon_size)
    wm_font = _fit_font(draw, WORDMARK, 86, 520, bold=True)
    wm_y = icon_top + icon_size // 2 - 4
    draw.text((margin_x + icon_size + 26, wm_y), WORDMARK, font=wm_font,
              fill=TEXT_MAIN, anchor="lm")

    # --- right: big K icon with halo
    big_size = 250
    _paste_icon(card, WIDTH - margin_x - big_size - 10, 190, big_size)

    # --- headline + subline (left column, never wider than the big icon gap)
    text_max_w = WIDTH - margin_x - big_size - 10 - 60 - margin_x
    head_y = 248
    head_font = _fit_font(draw, HEADLINE, 50, text_max_w, bold=True)
    draw.text((margin_x, head_y), HEADLINE, font=head_font, fill=TEXT_MAIN)
    sub_font = _fit_font(draw, SUBLINE, 28, text_max_w, bold=False)
    draw.text((margin_x, head_y + 76), SUBLINE, font=sub_font, fill=TEXT_MUTED)

    # --- language pills
    pills_y = 392
    end_x = _draw_pills(draw, margin_x, pills_y)
    assert end_x <= right_edge, "language pills overflow the card"

    # --- bottom row: URL (left) + auto-update badge (right)
    url_font = _fit_font(draw, URL_TEXT, 30, text_max_w, bold=True)
    draw.text((margin_x, 548), URL_TEXT, font=url_font, fill=TOSS_BLUE_LIGHT)
    _draw_badge(draw, right_edge, 556, BADGE_TEXT)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(out_path.suffix + ".tmp")
    card.convert("RGB").save(tmp, "PNG", optimize=True)
    tmp.replace(out_path)
    return out_path


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="FirstK 1200x630 OG image generator (Pillow)")
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    args = ap.parse_args(argv)
    out = build_card(Path(args.out))
    with Image.open(out) as im:
        print("[og-image] %s  %dx%d  %s  %.1f KB"
              % (out, im.size[0], im.size[1], im.mode, out.stat().st_size / 1024.0))
    return 0


if __name__ == "__main__":
    sys.exit(main())
