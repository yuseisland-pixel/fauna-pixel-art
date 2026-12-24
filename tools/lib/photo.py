"""参照写真を絵のドットの方眼に重ねて拡大する。部位の比と位置を測るための図。"""

from collections.abc import Sequence

from PIL import Image, ImageDraw

from . import pix


def photo_grid(
    photo: Image.Image,
    corner: Sequence[float],
    dot: float,
    cells: tuple[int, int, int, int],
    *,
    scale: int = 20,
    rotate: float = 0.0,
    flip: bool = False,
    sprite: Image.Image | None = None,
) -> Image.Image:
    """写真の画素 corner を絵の (0, 0) の左上の角とし、写真の dot 画素を 1 ドットとして方眼を引く。

    cells は表示するドットの範囲（左, 上, 右, 下）で、端を含む。rotate（反時計回りの度）と flip は、座標を読む前に当てる。
    sprite に 1 倍の絵を渡すと、右に同じ範囲を同じ方眼で並べる。"""
    x0, y0, x1, y1 = cells
    nx, ny = x1 - x0 + 1, y1 - y0 + 1
    photo = photo.convert('RGB')
    if rotate:
        photo = photo.rotate(rotate, resample=Image.Resampling.BICUBIC, expand=True, fillcolor='#ffffff')
    if flip:
        photo = photo.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    left, top = corner[0] + x0 * dot, corner[1] + y0 * dot
    box = (round(left), round(top), round(left + nx * dot), round(top + ny * dot))
    panels = [photo.crop(box).resize((nx * scale, ny * scale), Image.Resampling.LANCZOS)]
    if sprite is not None:
        back = Image.new('RGBA', (nx, ny), pix.BACKS['sky'][0])
        back.alpha_composite(sprite.convert('RGBA').crop((x0, y0, x1 + 1, y1 + 1)))
        panels.append(back.convert('RGB').resize((nx * scale, ny * scale), Image.Resampling.NEAREST))
    pad = 26
    out = Image.new('RGB', (sum(p.width + pad for p in panels) + pad, ny * scale + 2 * pad), '#f3f1ea')
    d = ImageDraw.Draw(out)
    ox = pad
    for panel in panels:
        out.paste(panel, (ox, pad))
        for i in range(nx + 1):
            x = ox + i * scale
            d.line([(x, pad), (x, pad + ny * scale)], fill='#c81e1e' if (x0 + i) % 5 == 0 else '#787878')
            if i < nx and (x0 + i) % 5 == 0:
                d.text((x + 2, 8), str(x0 + i), fill='#1f1b20', font=pix.font(12))
        for j in range(ny + 1):
            y = pad + j * scale
            d.line([(ox, y), (ox + nx * scale, y)], fill='#c81e1e' if (y0 + j) % 5 == 0 else '#787878')
            if j < ny and (y0 + j) % 5 == 0:
                d.text((ox - 20, y + 2), str(y0 + j), fill='#1f1b20', font=pix.font(12))
        ox += panel.width + pad
    return out
