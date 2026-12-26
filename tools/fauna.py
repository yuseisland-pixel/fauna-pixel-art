"""ドット絵の生き物を追加するコマンド。リポジトリの直下で python3 tools/fauna.py <コマンド> と実行する。

各コマンドの引数は python3 tools/fauna.py <コマンド> --help で表示する。画像などの出力は out/ に保存する（git の管理外）。
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Sequence

from lib import assets, conditions
from lib.assets import Item

OUT = os.path.join(assets.ROOT, 'out')
FIELD_DIR = os.path.join(assets.ROOT, 'tools', 'field')
SECTIONS = ('plan', 'sim', 'weave', 'cycle')  # field の項目
NOTES = """# {name} {sci}

## 出典

| 項目 | 内容 | 出典 |
| --- | --- | --- |
| 体のサイズ |  |  |
| 見分ける特徴 |  |  |
| 似た種との違い |  |  |
| 出現する月 |  |  |
| 冬の過ごし方 |  |  |
| 活動する時間帯 |  |  |
| 生息地 |  |  |
| 天気・気温への反応 |  |  |

## 絵

- 測った写真の観察の URL:
- 測った比:
- 描いた特徴:
- 補完した部分:
- 省略した特徴:
- パレットとエンジンへの要望:
"""


def fail(text: str) -> None:
    print(text, file=sys.stderr)
    raise SystemExit(2)


def shown(path: str) -> str:
    """リポジトリの直下からのパス。"""
    return os.path.relpath(path, assets.ROOT).replace(os.sep, '/')


def stem_of(out: str, name: str, suffix: str = '.png') -> str:
    """--out の値から、拡張子を除いた保存先を求める。suffix で終わる値はファイルの名前、ほかはフォルダで、その中の name にする。"""
    stem, ext = os.path.splitext(out)
    return stem if ext.lower() == suffix else os.path.join(out, name)


def pick(items: Sequence[Item], keys: Sequence[str]) -> list[Item]:
    """key で選択する。all は全部の種、省略すると species/ の種。key は先頭の一部でもよい。"""
    if not keys:
        found = [i for i in items if not i.base]
        if not found:
            fail('species/ に種がない。key か all を指定する')
        return found
    if list(keys) == ['all']:
        return list(items)
    out: list[Item] = []
    for key in keys:
        hits = [i for i in items if i.key == key] or [i for i in items if i.key.startswith(key)]
        if len(hits) != 1:
            fail(
                f'{key} に当たる種がない'
                if not hits
                else f'{key} に当たる種が複数ある: ' + ' '.join(i.key for i in hits)
            )
        out.append(hits[0])
    return out


def drawn(items: Sequence[Item]) -> list[Item]:
    """形の誤りがない絵のある種。誤りのある種は理由を表示して除く。"""
    palette = assets.load_palette()
    out = []
    for item in items:
        errors = assets.check_cast_entry(item.spec)
        if item.sprite is None:
            errors.append('絵 sprite.json がない')
        elif not errors:
            errors = assets.check_sprite(item.sprite, palette, key=item.key, cast=item.spec).errors
        if errors:
            print(f'{item.key}: ' + ' / '.join(errors[:3]), file=sys.stderr)
        else:
            out.append(item)
    if not out:
        raise SystemExit(1)
    return out


def months_of(text: str) -> list[int]:
    """4-10 や 11-2 や 4,5,9 を月の配列にする。"""
    out: list[int] = []
    for part in filter(None, text.split(',')):
        a, _, b = part.partition('-')
        first, last = int(a), int(b or a)
        if not (1 <= first <= 12 and 1 <= last <= 12):
            raise argparse.ArgumentTypeError('月は 1〜12')
        out += range(first, last + 1) if first <= last else [*range(first, 13), *range(1, last + 1)]
    return sorted(set(out))


def list_of(text: str) -> list[str]:
    return [v.strip() for v in text.split(',') if v.strip()]


def sections_of(text: str) -> list[str]:
    out = list_of(text)
    if not out or not set(out) <= set(SECTIONS):
        raise argparse.ArgumentTypeError(f'{"・".join(SECTIONS)} をカンマで区切る')
    return out


def numbers_of(text: str) -> list[float]:
    return [float(v) for v in text.split(',')]


# ───────── 種の行 ─────────


def cmd_add(args: argparse.Namespace) -> int:
    key = assets.cast_key(args.sci)
    folder = os.path.join(assets.SPECIES_DIR, key)
    same = [
        i
        for i in assets.load_items()
        if i.key == key or assets.norm_sci(i.spec['sci_name']) == assets.norm_sci(args.sci)
    ]
    if same or os.path.exists(os.path.join(folder, assets.ENTRY_FILE)):
        fail(f'{key} はもうある')
    spec = {
        'key': key,
        'sci_name': ' '.join(args.sci.split()),
        'name': args.name,
        'group': args.group,
        'habitats': args.habitats,
        'motion': args.motion,
        'activity': args.activity,
        'months': args.months,
        'features': args.features,
    }
    for name in ('field_habitats', 'tempo', 'scene'):
        if getattr(args, name):
            spec[name] = getattr(args, name)
    errors = assets.check_cast_entry(spec)
    if errors:
        fail('\n'.join(errors))
    assets.write_text(os.path.join(folder, assets.ENTRY_FILE), assets.dumps_cast(assets.ordered(spec)))
    notes = os.path.join(folder, 'notes.md')
    if not os.path.exists(notes):
        assets.write_text(notes, NOTES.format(name=args.name, sci=spec['sci_name']))
    print(shown(folder))
    return 0


def cmd_check(args: argparse.Namespace) -> int:
    palette = assets.load_palette()
    items = assets.load_items()
    chosen = pick(items, args.keys)
    others = {assets.norm_sci(i.spec.get('sci_name')): i.key for i in reversed(items)}
    bad = warned = 0
    for item in chosen:
        report = assets.check_item(item, palette, others)
        if not item.base:
            report.errors += [f'{path} の形が違う。fmt を実行する' for path in assets.unformatted(item)]
            if not os.path.isfile(os.path.join(item.folder, 'notes.md')):
                report.warnings.append('notes.md がない')
        for text in report.errors:
            print(f'誤り {item.key}: {text}')
        for text in report.warnings:
            print(f'注意 {item.key}: {text}')
        bad += len(report.errors)
        warned += len(report.warnings)
    print(f'{len(chosen)} 種・誤り {bad}・注意 {warned}')
    return 1 if bad else 0


def cmd_fmt(args: argparse.Namespace) -> int:
    from lib import sheet

    for item in pick([i for i in assets.load_items() if not i.base], args.keys):
        spec = dict(item.spec)
        if item.sprite:
            sprite = sheet.ordered_sprite(item.sprite)
            assets.write_text(os.path.join(item.folder, assets.SPRITE_FILE), assets.dumps_sprite(sprite))
            spec['size'] = sheet.size_of(sprite)
        assets.write_text(os.path.join(item.folder, assets.ENTRY_FILE), assets.dumps_cast(assets.ordered(spec)))
        print(shown(item.folder))
    return 0


def cmd_report(args: argparse.Namespace) -> int:
    items = assets.load_items()
    print('生息地ごとの種（+ は species/ の種）')
    for habitat in assets.FIELD_HABITATS:
        names = [
            ('' if i.base else '+') + i.spec['name']
            for i in items
            if habitat in (i.spec.get('field_habitats') or i.spec['habitats'])
        ]
        if names:
            print(f'  {habitat} {len(names)}: ' + '・'.join(names))
    print('\n仲間ごとの種の数')
    print('  ' + '・'.join(f'{g} {n}' for g in assets.GROUPS if (n := sum(i.spec['group'] == g for i in items))))
    print('\n月ごとの種の数')
    print('  月  昼  夜  越冬')
    states = [(i.spec['activity'], conditions.month_states(i.spec)) for i in items]
    for m in range(1, 13):
        day = sum(s[m] == 'active' and a != 'night' for a, s in states)
        night = sum(s[m] == 'active' and a != 'day' for a, s in states)
        hidden = sum(s[m] == 'hidden' for _, s in states)
        print(f'  {m:2d} {day:3d} {night:3d} {hidden:3d}')
    return 0


# ───────── 絵 ─────────


def _save_pages(pages: Sequence, base: str) -> None:
    from lib import pix

    for old in os.listdir(os.path.dirname(base)) if os.path.isdir(os.path.dirname(base)) else []:
        if re.fullmatch(re.escape(os.path.basename(base)) + r'(-\d+)?\.png', old):
            os.remove(os.path.join(os.path.dirname(base), old))
    for i, page in enumerate(pages, 1):
        print(shown(pix.save(page, f'{base}{"" if len(pages) == 1 else f"-{i}"}.png')))


def cmd_proof(args: argparse.Namespace) -> int:
    from lib import proof

    palette = assets.load_palette()
    items = drawn(pick(assets.load_items(), args.keys))
    if len(items) > 1 and args.out.lower().endswith('.png'):
        fail('種が 2 つ以上のときは、--out にフォルダを指定する')
    for item in items:
        base = stem_of(args.out, item.key)
        pages = proof.proof(item, palette, scale=args.scale, grid=args.grid, only=set(args.anim or []))
        _save_pages(pages, base)
        if args.gif:
            print(shown(proof.gif(item, palette, base + '.gif')))
    return 0


def cmd_sheet(args: argparse.Namespace) -> int:
    from lib import proof

    items = pick(assets.load_items(), args.keys or ['all'])
    items = [
        i
        for i in items
        if (not args.group or i.spec['group'] in args.group)
        and (not args.habitat or set(args.habitat) & set(i.spec.get('field_habitats') or i.spec['habitats']))
    ]
    pages = proof.sheet(drawn(items), assets.load_palette(), scale=args.scale, plain=args.plain)
    _save_pages(pages, stem_of(args.out, 'sheet'))
    return 0


def cmd_palette(args: argparse.Namespace) -> int:
    from lib import pix, sheet

    palette = assets.load_palette()
    if args.near:
        for text in args.near:
            found = pix.nearest_colors(pix.hex_rgb(text), palette, args.count)
            print(f'{text}  ' + '  '.join(f'{name} {palette[name]["day"]} ({gap:.3f})' for gap, name in found))
        return 0
    stem = stem_of(args.out, 'palette')
    print(shown(pix.save(sheet.palette_png(palette), stem + '.png')))
    assets.write_text(stem + '.gpl', sheet.palette_gpl(palette))
    print(shown(stem + '.gpl'))
    return 0


def cmd_refs(args: argparse.Namespace) -> int:
    from lib import refs

    if args.sci:
        key = pick(assets.load_items(), args.keys)[0].key if args.keys else assets.cast_key(args.sci)
        targets = [(key, args.sci)]
    else:
        targets = [(i.key, i.spec['sci_name']) for i in pick(assets.load_items(), args.keys)]
    missing = []
    for key, sci in targets:
        folder = refs.fetch(key, sci, args.count)
        if folder:
            print(shown(folder))
        else:
            missing.append(sci)
    if missing:
        print('写真がない: ' + '・'.join(missing), file=sys.stderr)
    return 1 if missing else 0


def cmd_photo(args: argparse.Namespace) -> int:
    from lib import photo, pix
    from PIL import Image, ImageOps

    sprite = None
    if args.sprite:
        key, _, rest = args.sprite.partition(':')
        anim, _, index = rest.partition(':')
        item = drawn(pick(assets.load_items(), [key]))[0]
        body = item.sprite or {}
        frame = body['anims'][anim or 'idle']['frames'][int(index or 0)]
        sprite = pix.frame_image(frame, body['legend'], assets.load_palette())
    with Image.open(args.photo) as opened:
        img = ImageOps.exif_transpose(opened)
    cells = tuple(int(v) for v in args.cells)
    if len(cells) != 4 or len(args.corner) != 2:
        fail('--corner は x,y、--cells は 左,上,右,下')
    out = photo.photo_grid(
        img, args.corner, args.dot, cells, scale=args.scale, rotate=args.rotate, flip=args.flip, sprite=sprite
    )
    print(shown(pix.save(out, stem_of(args.out, 'photo') + '.png')))
    return 0


def cmd_export_png(args: argparse.Namespace) -> int:
    from lib import sheet

    item = drawn(pick(assets.load_items(), [args.key]))[0]
    path = args.png or os.path.join(OUT, f'{item.key}.png')
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    sheet.to_png(item.sprite or {}, assets.load_palette()).save(path)
    print(shown(path))
    return 0


def cmd_import_png(args: argparse.Namespace) -> int:
    from lib import sheet
    from PIL import Image

    item = pick([i for i in assets.load_items() if not i.base], [args.key])[0]
    if args.rows:
        if not (args.cell and len(args.cell) == 2 and args.fps and len(args.fps) in (1, len(args.rows))):
            fail('--rows には --cell 幅,高さ と --fps（1 つか、行と同じ数）も指定する')
        fps = args.fps * len(args.rows) if len(args.fps) == 1 else args.fps
        rows = [(name, {'fps': int(f) if f == int(f) else f}) for name, f in zip(args.rows, fps, strict=True)]
        w, h = (int(v) for v in args.cell)
        settings = sheet.Settings(w, h, rows, rows if args.other else [], args.facing, not args.no_mirror)
        legend = None
    elif item.sprite:
        settings, legend = sheet.settings_of(item.sprite), item.sprite['legend']
    else:
        fail('まだ絵がないので --cell と --rows と --fps を指定する')
    with Image.open(args.png) as img:
        sprite, errors = sheet.from_png(
            img.convert('RGBA'),
            settings,
            assets.load_palette(),
            key=item.key,
            motion=item.spec['motion'],
            legend=legend,
            snap=args.snap,
        )
    if errors:
        fail('\n'.join(errors[:20]))
    path = os.path.join(item.folder, assets.SPRITE_FILE)
    assets.write_text(path, assets.dumps_sprite(sprite))
    spec = {**item.spec, 'size': sheet.size_of(sprite)}
    assets.write_text(os.path.join(item.folder, assets.ENTRY_FILE), assets.dumps_cast(assets.ordered(spec)))
    print(shown(path))
    return cmd_check(argparse.Namespace(keys=[item.key]))


# ───────── フィールド ─────────


def _node(script: str, folder: str, *args: str) -> list[str]:
    """tools/field/ のスクリプトを実行するコマンド。"""
    node = shutil.which('node')
    if node is None:
        raise SystemExit('node がない')
    return [node, os.path.join(FIELD_DIR, script), os.path.join(assets.ROOT, 'engine', 'fauna.js'), folder, *args]


def cmd_inspect(args: argparse.Namespace) -> int:
    from lib import payload

    items = assets.load_items()
    item = drawn(pick(items, [args.key]))[0]
    with tempfile.TemporaryDirectory() as folder:
        payload.write_inputs(folder, payload.build(drawn(items), assets.load_palette()))
        return subprocess.run(_node('inspect.js', folder, item.key), check=False).returncode


def cmd_field(args: argparse.Namespace) -> int:
    from lib import payload

    with tempfile.TemporaryDirectory() as folder:
        payload.write_inputs(folder, payload.build(drawn(assets.load_items()), assets.load_palette()))
        extra = [f'--extra={args.extra}'] if args.extra else []
        # 項目ごとに node を起動し、並列に実行する
        runs = [
            subprocess.Popen(
                _node('rules.js', folder, section, *extra),
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                encoding='utf-8',
            )
            for section in args.sections
        ]
        bad = 0
        for section, run in zip(args.sections, runs, strict=True):
            text, _ = run.communicate()
            print(f'[{section}]\n{text}', flush=True)
            bad += run.returncode != 0
        return 1 if bad else 0


def cmd_preview(args: argparse.Namespace) -> int:
    from lib import payload, preview

    items = drawn(pick(assets.load_items(), args.keys))
    data = payload.build(items, assets.load_palette())
    given = {'season': args.month, 'time': args.time, 'weather': args.weather}
    cond = None
    if any(given.values()):
        cond = {
            'season': str(given['season'] or 7),
            'time': given['time'] or 'midday',
            'weather': given['weather'] or 'clear',
        }
    narrow = args.width <= 768
    options = {'conditions': cond, 'fit': 'page', 'bands': 'one' if narrow else 'auto', 'zoom': args.zoom}
    keys = [i.key for i in items]
    path = preview.write_page(stem_of(args.out, 'preview', '.html') + '.html', data, keys, bar=True, **options)
    print(shown(path))
    if not args.shot:
        return 0
    with tempfile.TemporaryDirectory() as folder:
        size = [args.width, args.height]
        bare = preview.write_page(os.path.join(folder, 'shot.html'), data, keys, bar=False, size=size, **options)
        state = preview.shoot(bare, args.shot, width=args.width, height=args.height, dpr=args.dpr)
        print(shown(args.shot))
        if state:
            print(state)
    return 0


# ───────── 引数 ─────────


def parser() -> argparse.ArgumentParser:
    top = argparse.ArgumentParser(prog='fauna.py', description='ドット絵の生き物を追加するコマンド')
    sub = top.add_subparsers(dest='command', required=True, metavar='<コマンド>')

    def command(name: str, run, text: str) -> argparse.ArgumentParser:
        p = sub.add_parser(name, help=text, description=text)
        p.set_defaults(run=run)
        return p

    keys = {'nargs': '*', 'metavar': 'key', 'help': 'key（先頭の一部でもよい）。all は全部、省略すると species/ の種'}

    p = command('add', cmd_add, 'species/<key>/ に種の行 cast.json と記録 notes.md を作成する')
    p.add_argument('--sci', required=True, help='学名。key はここから生成する')
    p.add_argument('--name', required=True, help='和名。和名がない種は学名')
    p.add_argument('--group', required=True, choices=assets.GROUPS, metavar='仲間', help='・'.join(assets.GROUPS))
    p.add_argument('--habitats', required=True, type=list_of, metavar='a,b', help='・'.join(assets.HABITATS))
    p.add_argument('--motion', required=True, choices=assets.MOTIONS, metavar='動作', help='・'.join(assets.MOTIONS))
    p.add_argument('--activity', required=True, choices=assets.ACTIVITIES)
    p.add_argument(
        '--months',
        type=months_of,
        default=[],
        metavar='4-10',
        help='出現する月。11-2 や 4,5,9 とも書ける。省略すると一年中',
    )
    p.add_argument('--features', default='', help='見分ける特徴')
    p.add_argument(
        '--field-habitats', type=list_of, metavar='a,b', help='フィールドで配置する場所。省略すると habitats'
    )
    p.add_argument('--tempo', choices=(*assets.TEMPOS, assets.NO_TEMPO))
    p.add_argument('--scene', choices=assets.SCENES)

    p = command('check', cmd_check, '種の行と絵を検査する。誤りがあれば終了コード 1')
    p.add_argument('keys', **keys)

    p = command('fmt', cmd_fmt, 'species/ の JSON を決まった形に整え、size を待機の 1 コマ目のサイズにする')
    p.add_argument('keys', **keys)

    p = command('report', cmd_report, '生息地・仲間・月ごとの種の数を表示する')

    p = command('proof', cmd_proof, '1 種の全部のコマ・実寸・move の連続・影絵・色を 1 つの画像にする')
    p.add_argument('keys', **keys)
    p.add_argument('--anim', type=list_of, metavar='idle,move', help='このアニメの拡大図のみを描く')
    p.add_argument('--scale', type=int, default=8, help='拡大図の倍率（デフォルト 8）')
    p.add_argument('--grid', action='store_true', help='拡大図に 1 ドットの方眼を引く')
    p.add_argument('--gif', action='store_true', help='昼と夜の GIF も保存する')
    p.add_argument('--out', default=os.path.join(OUT, 'proof'), help='保存先のフォルダ。1 種なら PNG の名前でもよい')

    p = command('sheet', cmd_sheet, '種を同じ倍率で並べた画像を保存する。サイズと画風を比べるときに使用する')
    p.add_argument('keys', **{**keys, 'help': 'key。省略すると全部'})
    p.add_argument('--group', type=list_of, metavar='snail,frog')
    p.add_argument('--habitat', type=list_of, metavar='trunk,rock')
    p.add_argument(
        '--plain',
        action='store_true',
        help='名前を書かず、昼のみ活動する種の夜の姿を除く。絵のみで種が分かるかを確認するときに使用する',
    )
    p.add_argument('--scale', type=int, default=4)
    p.add_argument('--out', default=OUT, help='保存先のフォルダか PNG の名前')

    p = command('palette', cmd_palette, 'パレットの一覧の画像と .gpl を保存する。--near は近い色を表示する')
    p.add_argument('--near', nargs='+', metavar='#rrggbb')
    p.add_argument('--count', type=int, default=4, help='表示する近い色の数')
    p.add_argument('--out', default=OUT, help='保存先のフォルダか PNG の名前。.gpl も同じ所に保存する')

    p = command('refs', cmd_refs, 'iNaturalist にある CC ライセンスの写真を refs/<key>/ に保存する（git の管理外）')
    p.add_argument('keys', **keys)
    p.add_argument('--sci', help='検索する学名。species/ にない種か、iNaturalist で学名が違う種に指定する')
    p.add_argument('--count', type=int, default=12, help='写真の数（デフォルト 12）')

    p = command('photo', cmd_photo, '写真を絵のドットの方眼に重ねて拡大する。部位の比を測るときに使用する')
    p.add_argument('photo')
    p.add_argument(
        '--corner', required=True, type=numbers_of, metavar='x,y', help='絵の (0, 0) の左上の角に合わせる写真の画素'
    )
    p.add_argument('--dot', required=True, type=float, help='1 ドットに当たる写真の画素の数')
    p.add_argument(
        '--cells', required=True, type=numbers_of, metavar='左,上,右,下', help='表示するドットの範囲。右と下の端を含む'
    )
    p.add_argument(
        '--rotate', type=float, default=0.0, help='写真を回す角度（反時計回りの度）。--corner は回した後の画素'
    )
    p.add_argument('--flip', action='store_true', help='写真を左右反転する。--corner は反転した後の画素')
    p.add_argument('--sprite', metavar='key[:アニメ[:番号]]', help='右に絵を同じ方眼で並べる')
    p.add_argument('--scale', type=int, default=20)
    p.add_argument('--out', default=OUT, help='保存先のフォルダか PNG の名前')

    p = command('export-png', cmd_export_png, '絵をスプライトシートの PNG にする')
    p.add_argument('key')
    p.add_argument('--png', help='保存先')

    p = command(
        'import-png', cmd_import_png, 'スプライトシートの PNG を絵にする。絵がもうあれば、fps などの設定は引き継ぐ'
    )
    p.add_argument('key')
    p.add_argument('png')
    p.add_argument('--cell', type=numbers_of, metavar='幅,高さ', help='1 コマのサイズ')
    p.add_argument('--rows', type=list_of, metavar='idle,move,rest', help='行ごとのアニメの名前')
    p.add_argument('--fps', type=numbers_of, metavar='2,8,1')
    p.add_argument('--facing', choices=assets.FACINGS, default='right')
    p.add_argument('--no-mirror', action='store_true', help='左右反転しない種')
    p.add_argument('--other', action='store_true', help='後半の行は逆向きの絵 anims_other')
    p.add_argument('--snap', action='store_true', help='パレットにない色を最も近い色にする')

    p = command('inspect', cmd_inspect, '1 種の出現の条件と、フィールドで配置される場所を表示する')
    p.add_argument('key')

    p = command('field', cmd_field, '全部の種をフィールドに配置し、性質 R1〜R11 を検査する')
    p.add_argument(
        'sections',
        nargs='?',
        type=sections_of,
        default=list(SECTIONS),
        help='plan（配置。R1・R4・R5・R7・R8・R10・R11）、sim（60 秒の移動。R1・R2・R3・R5・R6・R11）、'
        'weave（蛇行。R10）、cycle（条件の 1 周。R9）。カンマで区切る。省略すると全部',
    )
    p.add_argument('--extra', type=int, default=0, help='既存の種を複製して追加する数')

    p = command('preview', cmd_preview, 'フィールドに種を配置した HTML を out/preview.html に保存する')
    p.add_argument('keys', **keys)
    p.add_argument('--month', type=int, choices=range(1, 13), metavar='1-12', help='省略すると、最も出現しやすい条件')
    p.add_argument('--time', choices=conditions.factor_values('time'))
    p.add_argument('--weather', choices=conditions.factor_values('weather'))
    p.add_argument('--shot', metavar='PNG', help='Chrome で画像も保存する')
    p.add_argument('--zoom', type=int, default=1, help='画像で 1 種目を中央にして拡大する倍率')
    p.add_argument('--width', type=int, default=1280, help='画面の幅（CSS px）')
    p.add_argument('--height', type=int, default=400)
    p.add_argument('--dpr', type=float, default=1, help='画素比。スマホは 3')
    p.add_argument('--out', default=OUT, help='保存先のフォルダか HTML の名前')
    return top


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8')
    args = parser().parse_args()
    try:
        return args.run(args)
    except json.JSONDecodeError as e:
        print(f'JSON として読めない: {e}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
