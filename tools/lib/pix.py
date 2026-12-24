"""絵を画像にする関数と、色を比べる関数。画像の中の字は ASCII のみにし、日本語の書体がない環境でも同じに描く。"""

import functools
import os
from collections.abc import Mapping, Sequence
from typing import Any

from PIL import Image, ImageDraw, ImageFont

RGB = tuple[int, int, int]
Palette = Mapping[str, Mapping[str, str]]

# 生き物の後ろに見える色の (昼, 夜)。engine/field_colors.js の sky・cano_2・bark_2・soil・rock_2・sand_1・sea_2・pond_2・st_2
BACKS = {
    'sky': ('#d2d9cb', '#232234'),
    'leaf': ('#5d7343', '#2a3528'),
    'bark': ('#5e4a3b', '#2e2729'),
    'soil': ('#5f4634', '#2d2529'),
    'rock': ('#838075', '#3e3d46'),
    'sand': ('#d5c6a8', '#524d45'),
    'sea': ('#5e8682', '#253945'),
    'pond': ('#587a67', '#223233'),
    'stream': ('#6f9690', '#283d48'),
}
BACK_OF_HABITAT = {
    'canopy': 'leaf',
    'shrub': 'leaf',
    'meadow': 'leaf',
    'trunk': 'bark',
    'log': 'bark',
    'forest_floor': 'soil',
    'under_stone': 'soil',
    'rock': 'rock',
    'shore': 'rock',
    'sand': 'sand',
    'sea': 'sea',
    'seabed': 'sea',
    'pond': 'pond',
    'stream': 'stream',
}


def hex_rgb(text: str) -> RGB:
    value = text.lstrip('#')
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def hex_of(rgb: Sequence[int]) -> str:
    return '#{:02x}{:02x}{:02x}'.format(*rgb[:3])


@functools.cache
def font(size: int) -> Any:
    return ImageFont.load_default(size)


def text_width(text: str, size: int) -> int:
    return int(font(size).getlength(text)) + 1


def frame_image(
    frame: Sequence[str],
    legend: Mapping[str, Any],
    palette: Palette,
    mode: str = 'day',
    scale: int = 1,
    *,
    flip: bool = False,
    color: str | None = None,
) -> Image.Image:
    """1 コマを RGBA の画像にする。color を渡すと、絵のあるドットを全部その色で塗る。"""
    table = {ch: hex_rgb(color or palette[name][mode]) for ch, name in legend.items() if name in palette}
    img = Image.new('RGBA', (len(frame[0]), len(frame)), (0, 0, 0, 0))
    for y, row in enumerate(frame):
        for x, ch in enumerate(row):
            if ch in table:
                img.putpixel((x, y), (*table[ch], 255))
    if flip:
        img = img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    if scale != 1:
        img = img.resize((img.width * scale, img.height * scale), Image.Resampling.NEAREST)
    return img


def draw_grid(img: Image.Image, box: tuple[int, int, int, int], scale: int, *, night: bool = False) -> None:
    """box（左, 上, 右, 下）に 1 ドットの方眼を引く。4 ドットごとの線を濃くする。"""
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x0, y0, x1, y1 = box
    tone = (255, 255, 255) if night else (0, 0, 0)
    for i, x in enumerate(range(x0, x1 + 1, scale)):
        d.line([(x, y0), (x, y1)], fill=(*tone, 90 if i % 4 == 0 else 34))
    for i, y in enumerate(range(y0, y1 + 1, scale)):
        d.line([(x0, y), (x1, y)], fill=(*tone, 90 if i % 4 == 0 else 34))
    img.alpha_composite(layer)


def save(img: Image.Image, path: str) -> str:
    """画像を保存し、書いたパスを返す。"""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    img.convert('RGB').save(path)
    return path


# ───────── 色 ─────────


def oklab(rgb: Sequence[int]) -> tuple[float, float, float]:
    """sRGB の 0〜255 を OKLab にする。"""

    def linear(v: float) -> float:
        v /= 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    r, g, b = (linear(v) for v in rgb[:3])
    lo = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    me = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    sh = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (
        0.2104542553 * lo + 0.7936177850 * me - 0.0040720468 * sh,
        1.9779984951 * lo - 2.4285922050 * me + 0.4505937099 * sh,
        0.0259040371 * lo + 0.7827717662 * me - 0.8086757660 * sh,
    )


def nearest_colors(rgb: Sequence[int], palette: Palette, count: int) -> list[tuple[float, str]]:
    """昼の色が近い順に (OKLab の距離, 色名) を返す。"""
    here = oklab(rgb)
    found = [
        (sum((a - b) ** 2 for a, b in zip(here, oklab(hex_rgb(color['day'])), strict=True)) ** 0.5, name)
        for name, color in palette.items()
    ]
    return sorted(found)[:count]
