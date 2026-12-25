"""スプライトシートの PNG と絵の JSON を相互に変換する。

シートは 1 行が 1 つのアニメ、1 列が 1 コマ。逆向きの組 anims_other は anims の行の下に続ける。色はパレットの昼の色、背景は透明。
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from PIL import Image, ImageDraw

from . import pix
from .assets import GROUNDED, MAX_FRAMES

LEGEND_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
EMPTY = '.'
SPRITE_ORDER = (
    'key',
    'w',
    'h',
    'anchor',
    'anchor_other',
    'facing',
    'mirror',
    'perch',
    'legend',
    'anims',
    'anims_other',
    'anims_opposite',
)
ANIM_ORDER = ('fps', 'facing', 'hold', 'dx', 'dy', 'frames')


@dataclass
class Settings:
    """PNG にはない値。rows は行ごとの (アニメの名前, {fps・facing・hold・dx・dy})。"""

    w: int
    h: int
    rows: list[tuple[str, dict[str, Any]]]
    other_rows: list[tuple[str, dict[str, Any]]] = field(default_factory=list)
    facing: str = 'right'
    mirror: bool = True
    anchor: list[int] | None = None
    anchor_other: list[int] | None = None


def settings_of(sprite: Mapping[str, Any]) -> Settings:
    """今の絵の設定。PNG を編集して取り込み直すときに引き継ぐ。"""

    def rows(name: str) -> list[tuple[str, dict[str, Any]]]:
        found = sprite.get(name) or {}
        return [(anim, {k: v for k, v in body.items() if k != 'frames'}) for anim, body in found.items()]

    return Settings(
        w=sprite['w'],
        h=sprite['h'],
        rows=rows('anims'),
        other_rows=rows('anims_other'),
        facing=sprite['facing'],
        mirror=sprite.get('mirror', True),
        anchor=sprite['anchor'],
        anchor_other=sprite.get('anchor_other'),
    )


def to_png(sprite: Mapping[str, Any], palette: pix.Palette) -> Image.Image:
    anims = [*sprite['anims'].values(), *(sprite.get('anims_other') or {}).values()]
    w, h = sprite['w'], sprite['h']
    out = Image.new('RGBA', (max(len(a['frames']) for a in anims) * w, len(anims) * h), (0, 0, 0, 0))
    for r, anim in enumerate(anims):
        for c, frame in enumerate(anim['frames']):
            out.paste(pix.frame_image(frame, sprite['legend'], palette), (c * w, r * h))
    return out


def _bbox(frame: Sequence[str]) -> tuple[int, int, int, int] | None:
    """絵のあるドットを囲む箱の (左, 上, 右, 下)。端を含む。"""
    ys = [y for y, row in enumerate(frame) if row.strip(EMPTY)]
    xs = [x for row in frame for x, ch in enumerate(row) if ch != EMPTY]
    return (min(xs), ys[0], max(xs), ys[-1]) if ys else None


def default_anchor(frame: Sequence[str], motion: str, *, side: bool) -> list[int]:
    """接地点のデフォルト。絵の中央で、地面に接する横向きの絵は最も下の行。植物とキノコの x は根元の中央。"""
    box = _bbox(frame)
    if box is None:
        return [0, 0]
    left, top, right, bottom = box
    if side and motion == 'sway':
        xs = [x for x, ch in enumerate(frame[bottom]) if ch != EMPTY]
        return [(xs[0] + xs[-1]) // 2, bottom]
    return [(left + right) // 2, bottom if side and motion in GROUNDED else (top + bottom) // 2]


def size_of(sprite: Mapping[str, Any]) -> list[int]:
    """cast.json の size。待機の 1 コマ目で、絵のあるドットを囲む箱の幅と高さ。"""
    clear = {ch for ch, name in sprite['legend'].items() if name is None}
    frame = [''.join(EMPTY if ch in clear else ch for ch in row) for row in sprite['anims']['idle']['frames'][0]]
    left, top, right, bottom = _bbox(frame) or (0, 0, 0, 0)
    return [right - left + 1, bottom - top + 1]


def ordered_sprite(sprite: Mapping[str, Any]) -> dict[str, Any]:
    """絵の項目を SPRITE_ORDER と ANIM_ORDER の順にする。"""
    out: dict[str, Any] = {k: sprite[k] for k in SPRITE_ORDER if k in sprite}
    out.update({k: v for k, v in sprite.items() if k not in out})
    for name in ('anims', 'anims_other', 'anims_opposite'):
        if isinstance(out.get(name), dict):
            out[name] = {
                anim: {**{k: body[k] for k in ANIM_ORDER if k in body and k != 'frames'}, 'frames': body['frames']}
                for anim, body in out[name].items()
            }
    return out


def from_png(
    img: Image.Image,
    settings: Settings,
    palette: pix.Palette,
    *,
    key: str,
    motion: str,
    legend: Mapping[str, Any] | None = None,
    snap: bool = False,
) -> tuple[dict[str, Any], list[str]]:
    """PNG を絵にする。返り値は (絵, 誤り)。snap が真なら、パレットにない色を最も近い色にする。
    legend に編集前の絵の対応を渡すと、同じ色に同じ文字を使用する。"""
    w, h = settings.w, settings.h
    rows = [*settings.rows, *settings.other_rows]
    if img.width % w or img.height != len(rows) * h:
        size = f'{img.width} x {img.height}'
        return {}, [f'PNG は {size}。幅は {w} の倍数、高さは {len(rows)} 行 x {h} = {len(rows) * h} にする']
    img = img.convert('RGBA')
    names = {pix.hex_rgb(color['day']): name for name, color in reversed(list(palette.items()))}
    errors: list[str] = []
    used: dict[tuple[int, ...], str] = {}
    lines: list[list[str | None]] = []
    for y in range(img.height):
        line: list[str | None] = []
        for x in range(img.width):
            rgba = img.getpixel((x, y))
            assert isinstance(rgba, tuple)
            if rgba[3] == 0:
                line.append(None)
                continue
            if rgba not in used:
                rgb = rgba[:3]
                if snap or (rgba[3] == 255 and rgb in names):
                    used[rgba] = names.get(rgb) or pix.nearest_colors(rgb, palette, 1)[0][1]
                else:
                    near = pix.nearest_colors(rgb, palette, 1)[0][1]
                    what = '半透明の画素' if rgba[3] != 255 else f'パレットにない色 {pix.hex_of(rgb)}'
                    place = f'{y // h + 1} 行目 {x // w + 1} コマ目の ({x % w}, {y % h})'
                    errors.append(f'{what}が {place} にある。最も近い色は {near}')
                    used[rgba] = near
            line.append(used[rgba])
        lines.append(line)
    chars = {name: ch for ch, name in (legend or {}).items() if name}
    for name in palette:
        if name in used.values() and name not in chars:
            chars[name] = next(c for c in LEGEND_CHARS if c not in chars.values())
    text = [''.join(EMPTY if name is None else chars[name] for name in line) for line in lines]
    sets: list[dict[str, Any]] = [{}, {}]
    for r, (name, body) in enumerate(rows):
        frames = [[row[c * w : (c + 1) * w] for row in text[r * h : (r + 1) * h]] for c in range(img.width // w)]
        while frames and not any(row.strip(EMPTY) for row in frames[-1]):
            frames.pop()
        if not frames or any(not any(row.strip(EMPTY) for row in f) for f in frames):
            errors.append(f'{r + 1} 行目（{name}）に空のコマがある')
            continue
        sets[r >= len(settings.rows)][name] = {**body, 'frames': frames}
    total = sum(len(body['frames']) for group in sets for body in group.values())
    if total > MAX_FRAMES:
        errors.append(f'コマの合計 {total} が上限の {MAX_FRAMES} を超える')
    if errors:
        return {}, errors
    kept = {name: ch for name, ch in chars.items() if name in used.values()}
    sprite: dict[str, Any] = {'key': key, 'w': w, 'h': h, 'facing': settings.facing}
    idle = sets[0]['idle']
    side = (idle.get('facing') or settings.facing) in ('right', 'left')
    sprite['anchor'] = settings.anchor or default_anchor(idle['frames'][0], motion, side=side)
    if settings.anchor_other:
        sprite['anchor_other'] = settings.anchor_other
    if not settings.mirror:
        sprite['mirror'] = False
    sprite['legend'] = {EMPTY: None, **{ch: name for name, ch in kept.items()}}
    sprite['anims'] = sets[0]
    if sets[1]:
        sprite['anims_other'] = sets[1]
    return ordered_sprite(sprite), []


def palette_png(palette: pix.Palette, columns: int = 5) -> Image.Image:
    """色名・昼・夜の一覧。"""
    cell_w, cell_h = 210, 24
    rows = -(-len(palette) // columns)
    img = Image.new('RGB', (columns * cell_w, rows * cell_h), '#f3f1ea')
    d = ImageDraw.Draw(img)
    for i, (name, color) in enumerate(palette.items()):
        x, y = i // rows * cell_w, i % rows * cell_h
        d.rectangle([x + 2, y + 2, x + 40, y + cell_h - 2], fill=color['day'])
        d.rectangle([x + 41, y + 2, x + 62, y + cell_h - 2], fill=color['night'])
        d.text((x + 70, y + 4), name, fill='#1f1b20', font=pix.font(13))
    return img


def palette_gpl(palette: pix.Palette) -> str:
    """Aseprite・GIMP・Krita が読むパレットのファイル。"""
    lines = ['GIMP Palette', 'Name: fauna', 'Columns: 10', '#']
    for name, color in palette.items():
        r, g, b = pix.hex_rgb(color['day'])
        lines.append(f'{r:3d} {g:3d} {b:3d}\t{name}')
    return '\n'.join(lines) + '\n'
