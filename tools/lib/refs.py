"""iNaturalist にある CC ライセンスの写真を、形と色を見るために refs/<key>/ に保存する。写真はコミットしない。

同定が確かな観察（research grade）の写真のみを取得する。日本の観察を先に並べ、足りない分をほかの国の観察で補完する。
"""

import io
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from typing import Any

from PIL import Image, ImageDraw

from . import pix
from .assets import ROOT, write_text

REFS_DIR = os.path.join(ROOT, 'refs')
API = 'https://api.inaturalist.org/v1/'
# 写真と API のドメイン。通信を制限した環境では、この 3 つを許可する
DOMAINS = ('api.inaturalist.org', 'inaturalist-open-data.s3.amazonaws.com', 'static.inaturalist.org')
LICENSES = 'cc0,cc-by,cc-by-nc,cc-by-sa,cc-by-nc-sa,cc-by-nd,cc-by-nc-nd'
JAPAN = 6737  # iNaturalist の place_id
HEADERS = {'User-Agent': 'reference-photo-viewer/1.0'}
WAIT = 1.0  # API を続けて呼ぶ間隔。秒
TIMEOUT = 30


@dataclass
class Photo:
    url: str
    page: str
    license: str


def _get(url: str) -> bytes:
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=TIMEOUT) as r:
            return r.read()
    except (urllib.error.URLError, TimeoutError) as e:
        host = urllib.parse.urlsplit(url).hostname
        raise SystemExit(f'{host} に接続できない（{e}）。通信を許可するドメイン: {"・".join(DOMAINS)}') from e


def _api(path: str, **query: Any) -> list[dict[str, Any]]:
    time.sleep(WAIT)
    return json.loads(_get(f'{API}{path}?{urllib.parse.urlencode(query)}'))['results']


def find_taxon(sci: str) -> dict[str, Any] | None:
    """学名の分類群。同じ名前、異名の順に選択する。亜種と変種が iNaturalist になければ、種で探す。"""
    words = [w for w in sci.lower().split() if w not in ('var.', 'subsp.', 'f.')]
    for name in dict.fromkeys([' '.join(words), ' '.join(words[:2])]):
        found = _api('taxa', q=name, per_page=30, rank='species,subspecies,variety,form')
        for field in ('name', 'matched_term'):
            hit = next((t for t in found if (t.get(field) or '').lower() == name), None)
            if hit:
                return hit
    return None


def _photos(taxon: int, count: int, **query: Any) -> Iterator[Photo]:
    """観察ごとに最初の写真を 1 枚返す。"""
    rows = _api(
        'observations',
        taxon_id=taxon,
        quality_grade='research',
        photo_license=LICENSES,
        order_by='votes',
        per_page=count,
        **query,
    )
    for row in rows:
        photo = next((p for p in row.get('photos', []) if p.get('license_code')), None)
        if photo:
            yield Photo(
                photo['url'].replace('/square.', '/large.'),
                f'https://www.inaturalist.org/observations/{row["id"]}',
                photo['license_code'],
            )


def search(taxon: int, count: int) -> list[Photo]:
    out: dict[str, Photo] = {}
    for query in ({'place_id': JAPAN}, {}):
        if len(out) < count:
            for photo in _photos(taxon, count, **query):
                out.setdefault(photo.page, photo)
    return list(out.values())[:count]


def contact_sheet(images: Sequence[Image.Image], columns: int = 4, side: int = 380) -> Image.Image:
    """番号を付けて並べた一覧。"""
    rows = -(-len(images) // columns)
    out = Image.new('RGB', (columns * side, rows * side), '#f3f1ea')
    d = ImageDraw.Draw(out)
    for i, image in enumerate(images):
        small = image.copy()
        small.thumbnail((side - 6, side - 6))
        x, y = i % columns * side, i // columns * side
        out.paste(small, (x, y))
        d.rectangle([x, y, x + 26, y + 20], fill='#1f1b20')
        d.text((x + 5, y + 2), str(i + 1), fill='#ffffff', font=pix.font(14))
    return out


def fetch(key: str, sci: str, count: int) -> str | None:
    """写真と一覧と出典を refs/<key>/ に保存し、フォルダを返す。写真がなければ None。"""
    taxon = find_taxon(sci)
    if taxon is None:
        return None
    photos = search(taxon['id'], count)
    if not photos:
        return None
    folder = os.path.join(REFS_DIR, key)
    os.makedirs(folder, exist_ok=True)
    for old in os.listdir(folder):  # 前に保存した写真
        if re.fullmatch(r'\d+\.jpg', old):
            os.remove(os.path.join(folder, old))
    images, lines = [], [f'{taxon["name"]} https://www.inaturalist.org/taxa/{taxon["id"]}']
    for i, photo in enumerate(photos, 1):
        image = Image.open(io.BytesIO(_get(photo.url))).convert('RGB')
        image.save(os.path.join(folder, f'{i:02d}.jpg'), quality=92)
        images.append(image)
        lines.append(f'{i:02d}.jpg {photo.page} {photo.license}')
    contact_sheet(images).save(os.path.join(folder, 'sheet.jpg'), quality=88)
    write_text(os.path.join(folder, 'sources.txt'), '\n'.join(lines) + '\n')
    return folder
