"""絵を描くスクリプトで使用する画布。色は fauna/palette.json の色名で指定し、None は透明にする。

スクリプトは out/<key>/ に保存し（git の管理外）、リポジトリの直下で PYTHONPATH=tools python3 out/<key>/draw.py と実行する::

    from lib.canvas import Anim, Canvas, write_sprite

    body = Canvas(32, 20)
    body.ellipse(14, 12, 9, 5, 'moss_4')
    body.edge('moss_2', sides='bottom right')
    body.edge('moss_5', sides='top')
    body.line([(6, 18), (9, 15), (12, 14)], 'moss_2')
    body.rows((18, 9), ['ab', 'ba'], {'a': 'ink', 'b': 'sheen'})
    low = body.copy().shift((16, 6, 24, 13), 0, 1)
    write_sprite(
        'genus_species',
        {'idle': Anim([body, low], fps=2, hold=[6, 2]), 'move': Anim([...], fps=8, dx=[1, 1, 1, 1])},
        anchor=(14, 18),
    )

座標は左上が (0, 0) で、x は右、y は下へ増える。範囲 (左, 上, 右, 下) は端を含む。
層ごとに画布を分けて描き、コマは paste で重ねて生成する。全部のコマを最初から描くと、変化のない所がちらつく。
"""

import itertools
import math
import os
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from PIL import Image, ImageDraw

from . import assets, sheet

Point = tuple[float, float]
Box = tuple[int, int, int, int]
SIDES = {'left': (-1, 0), 'top': (0, -1), 'right': (1, 0), 'bottom': (0, 1)}


class Canvas:
    """幅 w、高さ h の画布。描く関数は画布を返すので、続けて書ける。画布の外は描かない。"""

    def __init__(self, w: int, h: int) -> None:
        self.w, self.h = w, h
        self.dots: dict[tuple[int, int], str] = {}

    def copy(self) -> 'Canvas':
        out = Canvas(self.w, self.h)
        out.dots = dict(self.dots)
        return out

    def get(self, x: int, y: int) -> str | None:
        return self.dots.get((x, y))

    def dot(self, x: int, y: int, color: str | None) -> 'Canvas':
        if 0 <= x < self.w and 0 <= y < self.h:
            if color is None:
                self.dots.pop((x, y), None)
            else:
                self.dots[x, y] = color
        return self

    def fill(self, points: Iterable[tuple[int, int]], color: str | None) -> 'Canvas':
        for x, y in points:
            self.dot(x, y, color)
        return self

    def rect(self, box: Box, color: str | None) -> 'Canvas':
        x0, y0, x1, y1 = box
        return self.fill(((x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)), color)

    def ellipse(self, cx: float, cy: float, rx: float, ry: float, color: str | None) -> 'Canvas':
        """塗った楕円。中心と半径は小数でもよい。"""
        inside = (
            (x, y)
            for y in range(math.floor(cy - ry), math.ceil(cy + ry) + 1)
            for x in range(math.floor(cx - rx), math.ceil(cx + rx) + 1)
            if ((x - cx) / (rx + 0.01)) ** 2 + ((y - cy) / (ry + 0.01)) ** 2 <= 1
        )
        return self.fill(inside, color)

    def polygon(self, points: Sequence[Point], color: str | None) -> 'Canvas':
        mask = Image.new('1', (self.w, self.h))
        ImageDraw.Draw(mask).polygon(list(points), fill=1, outline=1)
        return self.fill(((x, y) for y in range(self.h) for x in range(self.w) if mask.getpixel((x, y))), color)

    def line(self, points: Sequence[Point], color: str | None) -> 'Canvas':
        """1 ドットの折れ線。L 字の角は残らない。"""
        trail: list[tuple[int, int]] = []
        for (ax, ay), (bx, by) in itertools.pairwise(points):
            x0, y0, x1, y1 = round(ax), round(ay), round(bx), round(by)
            steps = max(abs(x1 - x0), abs(y1 - y0), 1)
            for i in range(steps + 1):
                at = (round(x0 + (x1 - x0) * i / steps), round(y0 + (y1 - y0) * i / steps))
                if not trail or trail[-1] != at:
                    trail.append(at)
        i = 1
        while i < len(trail) - 1:
            (px, py), (nx, ny) = trail[i - 1], trail[i + 1]
            if abs(px - nx) == 1 and abs(py - ny) == 1:
                del trail[i]
            else:
                i += 1
        return self.fill(trail, color)

    def taper(self, points: Sequence[Point], widths: Sequence[float], color: str | None) -> 'Canvas':
        """太さの変わる折れ線。widths は点ごとの太さ。脚・尾・体の下塗りに使用する。"""
        for (a, b), (wa, wb) in zip(itertools.pairwise(points), itertools.pairwise(widths), strict=True):
            steps = max(int(math.dist(a, b) * 4), 1)
            for i in range(steps + 1):
                t = i / steps
                r = (wa + (wb - wa) * t) / 2
                self.ellipse(
                    a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, max(r - 0.5, 0), max(r - 0.5, 0), color
                )
        return self

    def rows(self, at: tuple[int, int], rows: Sequence[str], legend: Mapping[str, str]) -> 'Canvas':
        """文字で描いた絵を at に描く。legend にない文字のドットは変えない。"""
        x0, y0 = at
        for y, row in enumerate(rows):
            for x, ch in enumerate(row):
                if ch in legend:
                    self.dot(x0 + x, y0 + y, legend[ch])
        return self

    def paste(self, other: 'Canvas', dx: int = 0, dy: int = 0) -> 'Canvas':
        """other を手前に重ねる。"""
        for (x, y), color in list(other.dots.items()):
            self.dot(x + dx, y + dy, color)
        return self

    def shift(self, box: Box, dx: int, dy: int) -> 'Canvas':
        """範囲の中の絵を移動する。元の場所は透明にする。"""
        x0, y0, x1, y1 = box
        moved = {p: c for p, c in self.dots.items() if x0 <= p[0] <= x1 and y0 <= p[1] <= y1}
        self.fill(moved, None)
        for (x, y), color in moved.items():
            self.dot(x + dx, y + dy, color)
        return self

    def recolor(self, table: Mapping[str, str], box: Box | None = None) -> 'Canvas':
        """色を置き換える。"""
        x0, y0, x1, y1 = box or (0, 0, self.w - 1, self.h - 1)
        for (x, y), color in list(self.dots.items()):
            if color in table and x0 <= x <= x1 and y0 <= y <= y1:
                self.dots[x, y] = table[color]
        return self

    def edge(self, color: str, *, sides: str = 'left top right bottom', only: Sequence[str] | None = None) -> 'Canvas':
        """透明に接するドットを輪郭の色にする。sides は接する側。only の色のドットのみを変える。"""
        steps = [SIDES[s] for s in sides.split()]
        found = [
            (x, y)
            for (x, y), old in self.dots.items()
            if (only is None or old in only) and any((x + dx, y + dy) not in self.dots for dx, dy in steps)
        ]
        return self.fill(found, color)

    def flip(self) -> 'Canvas':
        """左右反転。"""
        self.dots = {(self.w - 1 - x, y): c for (x, y), c in self.dots.items()}
        return self


@dataclass
class Anim:
    """1 つのアニメ。項目の意味は docs/format.md の「絵」。"""

    frames: Sequence[Canvas]
    fps: float
    hold: list[int] | None = None
    dx: list[int] | None = None
    dy: list[int] | None = None
    facing: str | None = None


def _box(groups: Sequence[Mapping[str, Anim]]) -> Box:
    dots = [p for g in groups for a in g.values() for f in a.frames for p in f.dots]
    xs, ys = [x for x, _ in dots], [y for _, y in dots]
    return min(xs), min(ys), max(xs), max(ys)


def make_sprite(
    key: str,
    anims: Mapping[str, Anim],
    *,
    anchor: tuple[int, int],
    facing: str = 'right',
    mirror: bool = True,
    other: Mapping[str, Anim] | None = None,
    anchor_other: tuple[int, int] | None = None,
    perch: Sequence[str] | None = None,
) -> dict[str, Any]:
    """画布から絵の JSON を組む。枠は全部のコマが収まる最小にし、接地点もその分だけ移動する。"""
    groups = [anims, *([other] if other else [])]
    x0, y0, x1, y1 = _box(groups)
    x0, y0 = min(x0, anchor[0]), min(y0, anchor[1])
    x1, y1 = max(x1, anchor[0]), max(y1, anchor[1])
    if other:
        # 逆向きの絵の接地点。anchor_other を渡さなければ、逆向きの絵も同じ点に接地させて描く
        point = anchor_other or anchor
        x0, x1 = min(x0, point[0]), max(x1, point[0])
        y0, y1 = min(y0, point[1]), max(y1, point[1])
    palette = assets.load_palette()
    used = {c for g in groups for a in g.values() for f in a.frames for c in f.dots.values()}
    unknown = sorted(used - set(palette))
    if unknown:
        raise SystemExit('パレットにない色名: ' + '・'.join(unknown))
    chars = dict(zip([c for c in palette if c in used], sheet.LEGEND_CHARS, strict=False))
    if len(chars) < len(used):
        raise SystemExit(f'色が {len(used)} 色で多すぎる')

    def text(frame: Canvas) -> list[str]:
        return [
            ''.join(chars.get(frame.dots.get((x, y), ''), sheet.EMPTY) for x in range(x0, x1 + 1))
            for y in range(y0, y1 + 1)
        ]

    def body(anim: Anim) -> dict[str, Any]:
        parts = {k: getattr(anim, k) for k in ('fps', 'facing', 'hold', 'dx', 'dy') if getattr(anim, k) is not None}
        return {**parts, 'frames': [text(f) for f in anim.frames]}

    sprite: dict[str, Any] = {
        'key': key,
        'w': x1 - x0 + 1,
        'h': y1 - y0 + 1,
        'anchor': [anchor[0] - x0, anchor[1] - y0],
        'facing': facing,
        'legend': {sheet.EMPTY: None, **{ch: name for name, ch in chars.items()}},
        'anims': {name: body(a) for name, a in anims.items()},
    }
    if not mirror:
        sprite['mirror'] = False
    if perch:
        sprite['perch'] = list(perch)
    if other:
        sprite['anims_other'] = {name: body(a) for name, a in other.items()}
        point = anchor_other or anchor
        sprite['anchor_other'] = [point[0] - x0, point[1] - y0]
    return sheet.ordered_sprite(sprite)


def write_sprite(key: str, anims: Mapping[str, Anim], **options: Any) -> str:
    """species/<key>/sprite.json を書き、サイズと切り詰めたドット数を表示する。cast.json があれば size も書く。
    options は make_sprite と同じ。"""
    folder = os.path.join(assets.SPECIES_DIR, key)
    if not os.path.isdir(folder):
        raise SystemExit(f'species/{key} がない。先に add で作成する')
    sprite = make_sprite(key, anims, **options)
    path = os.path.join(folder, assets.SPRITE_FILE)
    assets.write_text(path, assets.dumps_sprite(sprite))
    entry = os.path.join(folder, assets.ENTRY_FILE)
    if os.path.isfile(entry):
        spec = {**assets.read_json(entry), 'size': sheet.size_of(sprite)}
        assets.write_text(entry, assets.dumps_cast(assets.ordered(spec)))
    left, top = (options['anchor'][i] - sprite['anchor'][i] for i in (0, 1))
    print(f'species/{key}/{assets.SPRITE_FILE} 幅 {sprite["w"]}・高さ {sprite["h"]}・切り詰め 左 {left}、上 {top}')
    return path
