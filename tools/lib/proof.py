"""1 種の絵を確認する画像と GIF、種を並べた一覧の画像を生成する。

画像の中身:
- 全アニメの全コマの拡大図。上が昼、下が夜。枠の左と下にある赤い線は接地点 anchor の位置
- 実寸の 2 倍で、生息地の色の上に並べた図。右端に 1 倍と 3 倍
- move の連続。1 行が 1 コマで、dx と dy を当てた位置に描く。接地した足が次の行でも同じ縦線の上にあれば、足が滑らない。
  幹を歩く背面の種は縦に進むので、1 列が 1 コマで、足が同じ横線の上にあるかを見る
- 影絵と、使用した色ごとのドット数
"""

from collections.abc import Mapping, Sequence
from typing import Any

from PIL import Image, ImageDraw

from . import pix
from .assets import GROUNDED, Item

PAGE_W = 1600
PAGE_H = 1900  # 1 枚の高さの上限。超える分は次の画像にする
PAD = 16
GAP = 10
PAPER = '#f3f1ea'
INK = '#1f1b20'
SUB = '#6b6670'
RED = '#b03a2e'
SKY = pix.BACKS['sky']
SOIL = pix.BACKS['soil']
MODES = ('day', 'night')


def sets_of(sprite: Mapping[str, Any]) -> list[tuple[str, Mapping[str, Any]]]:
    return [(name, sprite[name]) for name in ('anims', 'anims_other', 'anims_opposite') if name in sprite]


def anchor_of(sprite: Mapping[str, Any], set_name: str) -> tuple[int, int]:
    """接地点。逆向きの絵に anchor_other がなければ、fauna.js と同じく anchor を左右反転した点。"""
    x, y = sprite['anchor']
    if set_name == 'anims':
        return x, y
    if set_name == 'anims_other' and sprite.get('anchor_other'):
        ox, oy = sprite['anchor_other']
        return ox, oy
    return sprite['w'] - 1 - x, y


def on_ground(item: Item) -> bool:
    """横から描いた、地面・幹・枝に接する種か。偽なら anchor は体の中心にある。"""
    sprite = item.sprite or {}
    facing = sprite['anims']['idle'].get('facing') or sprite['facing']
    return item.spec['motion'] in GROUNDED and facing in ('right', 'left')


def _label(text: str, size: int = 15, color: str = INK, height: int | None = None) -> Image.Image:
    img = Image.new('RGBA', (pix.text_width(text, size) + 4, height or size + 9), PAPER)
    ImageDraw.Draw(img).text((0, 3), text, fill=color, font=pix.font(size))
    img.info['title'] = True
    return img


def _wrap(cells: Sequence[Image.Image], width: int, gap: int = GAP, back: str = PAPER) -> list[Image.Image]:
    """画像を左から並べ、width を超えたら次の行にする。"""
    rows: list[list[Image.Image]] = [[]]
    x = 0
    for cell in cells:
        if rows[-1] and x + cell.width > width:
            rows.append([])
            x = 0
        rows[-1].append(cell)
        x += cell.width + gap
    out = []
    for row in rows:
        if not row:
            continue
        img = Image.new('RGBA', (sum(c.width + gap for c in row), max(c.height for c in row) + gap), back)
        x = 0
        for cell in row:
            img.alpha_composite(cell, (x, 0))
            x += cell.width + gap
        out.append(img)
    return out


def _pages(pieces: Sequence[Image.Image], width: int = PAGE_W) -> list[Image.Image]:
    """上から積み、PAGE_H を超えたら次の画像にする。題はその下の図と同じ画像にする。"""
    groups: list[list[Image.Image]] = [[]]
    y = 2 * PAD
    for piece in pieces:
        if groups[-1] and y + piece.height > PAGE_H:
            moved = [groups[-1].pop()] if len(groups[-1]) > 1 and groups[-1][-1].info.get('title') else []
            groups.append(moved)
            y = 2 * PAD + sum(p.height for p in moved)
        groups[-1].append(piece)
        y += piece.height
    pages = []
    for group in groups:
        size = (max([width, *(p.width + 2 * PAD for p in group)]), sum(p.height for p in group) + 2 * PAD)
        page = Image.new('RGBA', size, PAPER)
        y = PAD
        for piece in group:
            page.alpha_composite(piece, (PAD, y))
            y += piece.height
        pages.append(page)
    return pages


def _scene(
    item: Item,
    frame: Sequence[str],
    palette: pix.Palette,
    *,
    anchor: tuple[int, int],
    mode: str,
    back: str,
    scale: int,
    width: int,
    x: int = 1,
    lift: int = 0,
    head: int = 2,
    flip: bool = False,
) -> Image.Image:
    """back の色の上に 1 コマを描く。width・x・lift・head はドット。
    地面に接する種は、接地点の下の辺に土の上の辺を合わせる。"""
    sprite = item.sprite or {}
    above, below = anchor[1] + 1, sprite['h'] - 1 - anchor[1]
    img = Image.new('RGBA', (width * scale, (head + above + max(below, 2)) * scale), back)
    if on_ground(item):
        box = [0, (head + above) * scale, img.width, img.height]
        ImageDraw.Draw(img).rectangle(box, fill=SOIL[MODES.index(mode)])
    drawn = pix.frame_image(frame, sprite['legend'], palette, mode, scale, flip=flip)
    img.alpha_composite(drawn, (x * scale, max(head + lift, 0) * scale))
    return img


def _zoomed(item: Item, palette: pix.Palette, scale: int, grid: bool, only: set[str]) -> list[Image.Image]:
    sprite = item.sprite or {}
    w, h = sprite['w'], sprite['h']
    pieces = []
    for set_name, anims in sets_of(sprite):
        ax, ay = anchor_of(sprite, set_name)
        for name, anim in anims.items():
            if only and name not in only:
                continue
            notes = '  '.join(f'{k} {anim[k]}' for k in ('facing', 'hold', 'dx', 'dy') if k in anim)
            title = f'{set_name}.{name}  fps {anim["fps"]}  {len(anim["frames"])} frames  {notes}'
            pieces.append(_label(title))
            cells = []
            for i, frame in enumerate(anim['frames']):
                cell = Image.new('RGBA', (w * scale + 8, 2 * h * scale + 26), PAPER)
                d = ImageDraw.Draw(cell)
                for row, mode in enumerate(MODES):
                    x0, y0 = 7, row * (h * scale + 6)
                    d.rectangle([x0, y0, x0 + w * scale - 1, y0 + h * scale - 1], fill=SKY[row])
                    cell.alpha_composite(pix.frame_image(frame, sprite['legend'], palette, mode, scale), (x0, y0))
                    if grid:
                        pix.draw_grid(cell, (x0, y0, x0 + w * scale, y0 + h * scale), scale, night=mode == 'night')
                        d = ImageDraw.Draw(cell)
                    cx, cy = x0 + ax * scale + scale // 2, y0 + ay * scale + scale // 2
                    d.line([(cx, y0 + h * scale), (cx, y0 + h * scale + 5)], fill=RED, width=2)
                    d.line([(0, cy), (5, cy)], fill=RED, width=2)
                d.text((x0, 2 * h * scale + 11), str(i), fill=SUB, font=pix.font(12))
                cells.append(cell)
            pieces.extend(_wrap(cells, PAGE_W - 2 * PAD, 6))
    return pieces


def _actual(item: Item, palette: pix.Palette) -> list[Image.Image]:
    """実寸の 2 倍で、生息地の色の上に全アニメのコマを並べる。"""
    sprite = item.sprite or {}
    anims = sprite['anims']
    w = sprite['w']
    frames = [f for name in anims for f in anims[name]['frames'][:6]]
    room = max((PAGE_W - 2 * PAD - 80 - 5 * (w + 4)) // ((w + 2) * 2), 1)
    backs = ['sky', *dict.fromkeys(pix.BACK_OF_HABITAT[h] for h in item.spec['habitats'] if h != 'sky')]
    anchor = anchor_of(sprite, 'anims')
    pieces = [_label('actual size x2 (right end: x1 and x3)')]
    for back in backs[:4]:
        for row, mode in enumerate(MODES):
            shared: dict[str, Any] = {'anchor': anchor, 'mode': mode, 'back': pix.BACKS[back][row], 'width': w + 2}
            cells = [_label(f'{back} {mode}', 12, SUB)]
            cells[0] = _padded(cells[0], 74)
            cells += [_scene(item, f, palette, scale=2, **shared) for f in frames[:room]]
            cells += [_scene(item, frames[0], palette, scale=s, **shared) for s in (1, 3)]
            pieces.extend(_wrap(cells, PAGE_W * 2, 0))
    return pieces


def _padded(img: Image.Image, width: int) -> Image.Image:
    out = Image.new('RGBA', (max(width, img.width), img.height), PAPER)
    out.alpha_composite(img)
    return out


def _climb(item: Item, palette: pix.Palette, set_name: str, anim: Mapping[str, Any]) -> Image.Image:
    """幹を歩く背面の種の move の 2 周を 1 コマ 1 列で、dx を縦に当てた位置に描く。"""
    sprite = item.sprite or {}
    frames, scale = anim['frames'], 3
    n = len(frames)
    dx = anim.get('dx') or [0] * n
    steps = min(2 * n, 12)
    places = [sum(dx[k % n] for k in range(1, i + 1)) for i in range(steps)]
    far = places[-1]
    down = (anim.get('facing') or sprite['facing']) == 'down'
    cells = []
    for i, at in enumerate(places):
        cell = _scene(
            item,
            frames[i % n],
            palette,
            anchor=anchor_of(sprite, set_name),
            mode='day',
            back=SKY[0],
            scale=scale,
            width=sprite['w'] + 2,
            lift=at - far if down else -at,
            head=far + 1,
        )
        d = ImageDraw.Draw(cell, 'RGBA')
        for gy in range(0, cell.height // scale + 1, 4):
            d.line([(0, gy * scale), (cell.width, gy * scale)], fill=(31, 27, 32, 60))
        cells.append(cell)
    return _wrap(cells, PAGE_W * 2, 2)[0]


def _moves(item: Item, palette: pix.Palette) -> list[Image.Image]:
    """move の 2 周を 1 コマ 1 行で、dx と dy を当てた位置に描く。"""
    sprite = item.sprite or {}
    w, scale = sprite['w'], 3
    columns = []
    for set_name, anims in sets_of(sprite):
        anim = anims.get('move')
        if not anim:
            continue
        if item.spec['motion'] in GROUNDED and (anim.get('facing') or sprite['facing']) in ('up', 'down'):
            title = f'{set_name}.move, one frame per column (horizontal lines every 4 dots)  dx {anim.get("dx")}'
            return [_label(title), _climb(item, palette, set_name, anim)]
        frames = anim['frames']
        n = len(frames)
        dx = anim.get('dx') or [0] * n
        dy = anim.get('dy') or [0] * n
        steps = []
        at = 0
        for k in range(min(2 * n, 12)):
            at += dx[k % n] if k else 0
            steps.append((frames[k % n], at, dy[k % n]))
        reverse = set_name != 'anims'
        if (anim.get('facing') or sprite['facing']) == 'left':
            reverse = not reverse
        head = max([0, *(-lift for _, _, lift in steps)]) + 1
        span = w + at + 2
        rows = []
        for frame, x, lift in steps:
            row = _scene(
                item,
                frame,
                palette,
                anchor=anchor_of(sprite, set_name),
                mode='day',
                back=SKY[0],
                scale=scale,
                width=span,
                x=1 + (at - x if reverse else x),
                lift=lift,
                head=head,
            )
            d = ImageDraw.Draw(row, 'RGBA')
            for gx in range(0, span + 1, 4):
                d.line([(gx * scale, 0), (gx * scale, row.height)], fill=(31, 27, 32, 60))
            rows.append(row)
        title = _label(f'{set_name}.move  dx {anim.get("dx")}  dy {anim.get("dy")}', 12, SUB)
        height = title.height + sum(r.height + 2 for r in rows)
        column = Image.new('RGBA', (max(title.width, rows[0].width), height), PAPER)
        column.alpha_composite(title, (0, 0))
        y = title.height
        for row in rows:
            column.alpha_composite(row, (0, y))
            y += row.height + 2
        columns.append(column)
    return [_label('move, one frame per line (vertical lines every 4 dots)'), *_wrap(columns, PAGE_W - 2 * PAD, 20)]


def color_counts(sprite: Mapping[str, Any]) -> dict[str, int]:
    """使用した色ごとの、全コマのドット数。"""
    counts: dict[str, int] = {}
    for _, anims in sets_of(sprite):
        for anim in anims.values():
            for frame in anim['frames']:
                for row in frame:
                    for ch in row:
                        name = sprite['legend'].get(ch)
                        if name:
                            counts[name] = counts.get(name, 0) + 1
    return dict(sorted(counts.items(), key=lambda kv: -kv[1]))


def _colors(item: Item, palette: pix.Palette) -> list[Image.Image]:
    sprite = item.sprite or {}
    shapes = [
        pix.frame_image(sprite['anims'][name]['frames'][0], sprite['legend'], palette, 'day', 4, color=INK)
        for name in sprite['anims']
    ]
    cells = []
    for name, count in color_counts(sprite).items():
        cell = Image.new('RGBA', (200, 20), PAPER)
        d = ImageDraw.Draw(cell)
        d.rectangle([0, 1, 16, 17], fill=palette[name]['day'])
        d.rectangle([17, 1, 25, 17], fill=palette[name]['night'])
        d.text((32, 2), f'{name} {count}', fill=INK, font=pix.font(13))
        cells.append(cell)
    return [
        _label('silhouette (first frame of each animation)'),
        *_wrap(shapes, PAGE_W - 2 * PAD, 20),
        _label(f'colors ({len(cells)}): day and night, dots in all frames'),
        *_wrap(cells, PAGE_W - 2 * PAD, 4),
    ]


def proof(
    item: Item, palette: pix.Palette, *, scale: int = 8, grid: bool = False, only: set[str] | None = None
) -> list[Image.Image]:
    """1 種の確認の画像。1 枚に収まらなければ複数枚。only にアニメの名前を渡すと、その拡大図のみを描く。"""
    sprite, spec = item.sprite or {}, item.spec
    facts = [
        f'{sprite["w"]} x {sprite["h"]}',
        f'anchor {sprite["anchor"]}',
        f'facing {sprite["facing"]}',
        f'mirror {sprite.get("mirror", True)}',
        f'motion {spec["motion"]}',
        f'activity {spec["activity"]}',
        f'months {spec["months"]}',
        f'habitats {", ".join(spec["habitats"])}',
    ]
    pieces = [_label(item.key, 22), _label('   '.join(facts), 13, SUB)]
    pieces += _zoomed(item, palette, scale, grid, only or set())
    if not only:
        pieces += _actual(item, palette) + _moves(item, palette) + _colors(item, palette)
    return _pages(pieces)


def gif(item: Item, palette: pix.Palette, path: str, scale: int = 4) -> str:
    """上が昼、下が夜の GIF。待機、移動、ほかのアニメの順に再生する。"""
    sprite = item.sprite or {}
    w = sprite['w']
    anims = sprite['anims']
    width = max(w * 4, 120)
    anchor = anchor_of(sprite, 'anims')
    images, times = [], []
    x = 4
    for name in ['idle', 'move', *(n for n in anims if n not in ('idle', 'move')), 'idle']:
        anim = anims[name]
        frames = anim['frames']
        n = len(frames)
        hold, dx, dy = (anim.get(k) or [v] * n for k, v in (('hold', 1), ('dx', 0), ('dy', 0)))
        if name == 'move' and not any(dx):
            dx = [1] * n
        for _ in range({'idle': 3, 'move': 6}.get(name, 2)):
            for i, frame in enumerate(frames):
                if name == 'move':
                    x = (x + dx[i]) % (width - w)
                left = sprite['facing'] == 'left'
                both = [
                    _scene(
                        item,
                        frame,
                        palette,
                        anchor=anchor,
                        mode=mode,
                        back=SKY[row],
                        scale=scale,
                        width=width,
                        x=width - w - x if left else x,
                        lift=dy[i],
                        head=14,
                    )
                    for row, mode in enumerate(MODES)
                ]
                image = Image.new('RGB', (both[0].width, 2 * both[0].height))
                for row, half in enumerate(both):
                    image.paste(half.convert('RGB'), (0, row * half.height))
                images.append(image)
                times.append(int(1000 / anim['fps'] * hold[i]))
    images[0].save(path, save_all=True, append_images=images[1:], duration=times, loop=0, disposal=2)
    return path


def sheet(items: Sequence[Item], palette: pix.Palette, *, scale: int = 4, plain: bool = False) -> list[Image.Image]:
    """種を同じ倍率で並べる。仲間と key の順で、上が昼、下が夜。species/ の種は名前を赤で書く。
    plain なら名前を書かず、昼のみ活動する種は昼のみ描く。"""
    cells = []
    drawn = sorted((i for i in items if i.sprite), key=lambda i: (i.spec['group'], i.key))
    for item in drawn:
        sprite = item.sprite or {}
        shared: dict[str, Any] = {'anchor': anchor_of(sprite, 'anims'), 'scale': scale, 'width': sprite['w'] + 2}
        frame = sprite['anims']['idle']['frames'][0]
        modes = MODES[:1] if plain and item.spec['activity'] == 'day' else MODES
        halves = [_scene(item, frame, palette, mode=mode, back=SKY[row], **shared) for row, mode in enumerate(modes)]
        genus, _, rest = item.key.partition('_')
        names = [f'{genus[0]}. {rest}'[:26], f'{item.spec["group"]} {sprite["w"]}x{sprite["h"]}']
        lines = [] if plain else names
        cell_w = max([halves[0].width, *(pix.text_width(t, 12) + 6 for t in lines)])
        bottom = len(halves) * halves[0].height + 2
        cell = Image.new('RGBA', (cell_w, bottom + 18 * len(lines)), PAPER)
        for row, half in enumerate(halves):
            cell.alpha_composite(half, (0, row * half.height))
        d = ImageDraw.Draw(cell)
        for k, text in enumerate(lines):
            color = SUB if k or item.base else RED
            d.text((0, bottom + 16 * k), text, fill=color, font=pix.font(12))
        cells.append(cell)
    return _pages(_wrap(cells, PAGE_W - 2 * PAD, 8)) if cells else []
