"""ドット絵と cast.json の形の検査、ファイルの書き方。項目の意味は docs/format.md に書いた。"""

import json
import math
import os
import re
import unicodedata
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE_DIR = os.path.join(ROOT, 'fauna')  # 描き終えた種。変更しない
SPECIES_DIR = os.path.join(ROOT, 'species')  # 追加する種。1 種に 1 つのフォルダ


# ───────── 名前の一覧。engine/fauna.js と同じ値 ─────────

HABITATS = (
    'sky',
    'canopy',
    'trunk',
    'shrub',
    'meadow',
    'forest_floor',
    'rock',
    'under_stone',
    'log',
    'stream',
    'pond',
    'sea',
    'seabed',
    'shore',
    'sand',
)
ACTIVITIES = ('day', 'night', 'both')
# 描いた向き。right と left は横から見た頭の向きで、fauna.js が左右反転と 90° の回転をする。up と down は背面から見た
# 頭の向きで、縦の線を歩く種のみ 180° 回す
FACINGS = ('right', 'left', 'up', 'down')
# motion ごとに必須のアニメーションと最低のコマ数
MOTIONS: dict[str, dict[str, int]] = {
    'crawl': {'idle': 2, 'move': 3},
    'walk': {'idle': 2, 'move': 4},
    'sidestep': {'idle': 2, 'move': 4},
    'hop': {'idle': 2, 'move': 3},
    'dash': {'idle': 2, 'move': 4},
    'slither': {'idle': 2, 'move': 4},
    'flutter': {'idle': 2, 'move': 3},
    'dart': {'idle': 2, 'move': 2},
    'fly': {'idle': 2, 'move': 4},
    'perch': {'idle': 2, 'move': 2},
    'swim': {'idle': 2, 'move': 4},
    'sway': {'idle': 2, 'move': 2},
}
# motion が分からない絵に求めるアニメーション
_DEFAULT_NEED = {'idle': 2, 'move': 2}
# 必須のほかに追加してよいアニメーションで、fauna.js が読む名前
OPTIONAL_ANIMS = frozenset(
    {'rest', 'sleep', 'hover', 'glide', 'walk', 'hop', 'jump', 'land', 'climb', 'climb_idle', 'burrow', 'swim', 'float'}
)
# 行動周期 tempo の値。NO_TEMPO は「なし」
TEMPOS = ('ambush', 'bottom', 'perch', 'moth', 'percher', 'burrow')
NO_TEMPO = 'none'
# field_habitats にのみ使用できる生息地で、fauna.js の HABITATS にはない。forest_edge は林縁、tree_root は大木の根元、
# sea_sand は砂底。砂浜の sand と区別し、生息地が砂浜のみの種が水の中を歩かないようにする
FIELD_EXTRA_HABITATS = ('forest_edge', 'tree_root', 'sea_sand')
FIELD_HABITATS = (*HABITATS, *FIELD_EXTRA_HABITATS)
# 習性 scene の値。light_trap は走光性のあるガ、web は網を張るクモ。どちらも背面を描いた種のみが出現する
SCENES = ('light_trap', 'web')
# 反応の効果が hidden のときに休む隠れ場所
SHELTERS = ('log', 'stone', 'litter', 'root', 'soil', 'mud')
# rest のアニメーションがない種が入る隠れ場所。engine/field_plan.js の SLEEP_SITES_AWAKE と同じ値
SHELTERS_WITHOUT_REST = ('log', 'stone')
# 地面・幹・枝に接する motion。anchor を待機の 1 コマ目で絵がある最も下の行に設定する
GROUNDED = frozenset({'crawl', 'walk', 'sidestep', 'hop', 'dash', 'slither', 'perch', 'sway'})
# 絵と cast.json で perch に指定できる区画の kind。絵の値は fauna.js の KINDS から air を除いたもの
SPRITE_PERCH_KINDS = ('ground', 'water', 'surface', 'path')
CAST_PERCH_KINDS = ('ground', 'path', 'surface')
# w と h に指定できるドット数の上限で、size と、dx と dy の絶対値にも適用する。
# 描き方のルールで長辺は 64 までとし、超える体は曲げて収める
MAX_SIDE = 64
MAX_FPS = 30  # fauna.js は 1 秒を 30 に刻んで動作する
# hold の上限。hold は 1 コマの長さが 1/fps の何倍か
MAX_HOLD = 120
MAX_KEY_LENGTH = 80
# 識別点 features に書ける字数の上限
MAX_FEATURES_LENGTH = 1000
# 1 種で使用できるコマは合計でこの数まで。anims・anims_other・anims_opposite を全部数える
MAX_FRAMES = 64
# 1 組に含められるアニメーションはこの数まで。必須と追加した名前を合わせて数える
MAX_ANIMS = 8
COLOR_LIMIT = 16  # 1 種で使用する色の目安。超えると警告する
LARGE_SIDE, LARGE_SHORT = 40, 32  # 長辺が LARGE_SIDE を超え、短辺も LARGE_SHORT を超えると警告する
SIZE_TOLERANCE = 4  # cast.json の size と、待機の 1 コマ目との差の目安。単位はドット
SPEED_RANGE = (0.2, 5)  # speed は速さの倍率
# JS のオブジェクトが最初から含む 2 つの名前は key にしない
_KEY = re.compile(r'(?!(?:constructor|__proto__)\Z)[a-z0-9_]+')
_GROUP = re.compile(r'[a-z_]+')
_HEX = re.compile(r'#[0-9a-fA-F]{6}')
# legend の文字は ASCII の英数字か記号の 1 字。fauna.js は行の 1 字を UTF-16 の 1 単位で読むので、
# 2 単位の字では行の長さが合わない
_LEGEND_CHAR = re.compile(r'[\x21-\x7e]')
# 仲間 group の値
GROUPS = (
    'butterfly',
    'beetle',
    'dragonfly',
    'bee',
    'cicada_bug',
    'grasshopper',
    'mantis',
    'fly',
    'spider',
    'crab',
    'myriapod',
    'snail',
    'bivalve',
    'cephalopod',
    'urchin',
    'flatworm',
    'fish',
    'frog',
    'salamander',
    'turtle',
    'snake_lizard',
    'bird',
    'mammal',
    'mushroom',
    'fern',
    'flower',
    'insect',
    'other',
)


# ───────── key ─────────


def cast_key(sci_name: str | None) -> str:
    """学名から key を生成する。生成できない学名は空の文字列にする。"""
    text = unicodedata.normalize('NFKD', sci_name or '').encode('ascii', 'ignore').decode('ascii').lower()
    return re.sub(r'[^a-z0-9]+', '_', text).strip('_')


def is_key(text: object) -> bool:
    """key の形が _KEY に合い、MAX_KEY_LENGTH 字までか。"""
    return isinstance(text, str) and len(text) <= MAX_KEY_LENGTH and _KEY.fullmatch(text) is not None


def norm_sci(sci: str | None) -> str:
    """学名を比べる形にする。空白を 1 つにつめ、小文字にする。"""
    return ' '.join((sci or '').split()).lower()


# ───────── 検査 ─────────


@dataclass
class Report:
    """検査の結果。errors は修正が必要な点、warnings は見直す点。"""

    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def _is_int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _is_num(v: Any) -> bool:
    return isinstance(v, int | float) and not isinstance(v, bool) and math.isfinite(v)


def _is_point(v: Any) -> bool:
    return isinstance(v, list) and len(v) == 2 and all(_is_int(x) for x in v)


SHORT_REPR_MAX = 60  # 誤りの文に含める値はこの字数で切る


def short_text(text: str) -> str:
    """SHORT_REPR_MAX を超える文字列を、末尾を … にして切る。"""
    return text if len(text) <= SHORT_REPR_MAX else text[: SHORT_REPR_MAX - 1] + '…'


def short_repr(value: Any) -> str:
    """誤りの文に含める値の repr。長ければ切る。"""
    try:
        text = repr(value)
    except ValueError:  # sys.get_int_max_str_digits の桁数を超える整数
        return '（文字列にできない桁数の整数）'
    return short_text(text)


def _frames_of(anim: Any) -> list[Any]:
    if isinstance(anim, dict) and isinstance(anim.get('frames'), list):
        return anim['frames']
    return []


def _valid_frame(frame: Any, w: int, h: int) -> bool:
    return isinstance(frame, list) and len(frame) == h and all(isinstance(r, str) and len(r) == w for r in frame)


def check_palette(doc: Any) -> tuple[dict[str, dict[str, str]], Report]:
    """palette.json を検査し、使用できる色と結果を返す。
    色名が英小文字・数字・_ でないか、day と night が #rrggbb でない色は誤りにして除外する。"""
    report = Report()
    colors = doc.get('colors') if isinstance(doc, dict) else None
    if not isinstance(colors, dict) or not colors:
        report.errors.append('colors がない')
        return {}, report
    if doc.get('version') != 1:
        report.warnings.append('version が 1 でない')
    out: dict[str, dict[str, str]] = {}
    for name, value in colors.items():
        if not _KEY.fullmatch(name):
            report.errors.append(f'色名が規則外: {short_repr(name)}')
        elif not (
            isinstance(value, dict)
            and all(isinstance(value.get(m), str) and _HEX.fullmatch(value[m]) for m in ('day', 'night'))
        ):
            report.errors.append(f'色 {name} に day / night の #rrggbb がない')
        else:
            out[name] = {'day': value['day'], 'night': value['night']}
    return out, report


def check_cast_entry(spec: Any) -> list[str]:
    """cast.json の 1 種を検査して誤りのリストを返し、空なら使用できる。"""
    if not isinstance(spec, dict):
        return ['種の行が JSON のオブジェクトでない']
    errs: list[str] = []
    key = spec.get('key')
    if not (isinstance(key, str) and _KEY.fullmatch(key)):
        errs.append(f'key は英小文字・数字・_（今 {short_repr(key)}）')
    elif len(key) > MAX_KEY_LENGTH:
        errs.append(f'key は {MAX_KEY_LENGTH} 字まで（今 {len(key)} 字）')
    for name in ('sci_name', 'name'):
        if not (isinstance(spec.get(name), str) and spec[name].strip()):
            errs.append(f'{name} がない')
    group = spec.get('group')
    if not (isinstance(group, str) and _GROUP.fullmatch(group)):
        errs.append(f'group は英小文字と _（今 {short_repr(group)}）')
    habitats = spec.get('habitats')
    if not (isinstance(habitats, list) and habitats and all(h in HABITATS for h in habitats)):
        errs.append(f'habitats は {"・".join(HABITATS)} の配列（今 {short_repr(habitats)}）')
    motion = spec.get('motion')
    if not (isinstance(motion, str) and motion in MOTIONS):
        errs.append(f'motion は {"・".join(MOTIONS)} のどれか（今 {short_repr(motion)}）')
    if spec.get('activity') not in ACTIVITIES:
        errs.append(f'activity は {"・".join(ACTIVITIES)} のどれか（今 {short_repr(spec.get("activity"))}）')
    months = spec.get('months')
    if not (
        isinstance(months, list)
        and all(_is_int(m) and 1 <= m <= 12 for m in months)
        and len(set(months)) == len(months)
    ):
        errs.append(f'months は 1〜12 の整数の重複しない配列（今 {short_repr(months)}）')
    size = spec.get('size')
    if size is not None and not (_is_point(size) and all(1 <= v <= MAX_SIDE for v in size)):
        errs.append(f'size は [幅, 高さ] の 1〜{MAX_SIDE} の整数（今 {short_repr(size)}）')
    tempo = spec.get('tempo')
    if tempo is not None and tempo not in (*TEMPOS, NO_TEMPO):
        errs.append(f'tempo は {"・".join((*TEMPOS, NO_TEMPO))} のどれか（今 {short_repr(tempo)}）')
    perch = spec.get('perch')
    if perch is not None and not (isinstance(perch, list) and all(k in CAST_PERCH_KINDS for k in perch)):
        errs.append(f'perch は {"・".join(CAST_PERCH_KINDS)} の配列（今 {short_repr(perch)}）')
    for flag in ('cross', 'solid'):
        if flag in spec and not isinstance(spec[flag], bool):
            errs.append(f'{flag} は true / false')
    speed = spec.get('speed')
    if speed is not None and not (_is_num(speed) and SPEED_RANGE[0] <= speed <= SPEED_RANGE[1]):
        errs.append(f'speed は {SPEED_RANGE[0]}〜{SPEED_RANGE[1]} の数（今 {short_repr(speed)}）')
    features = spec.get('features')
    if features is not None and not (isinstance(features, str) and len(features) <= MAX_FEATURES_LENGTH):
        errs.append(f'features は {MAX_FEATURES_LENGTH} 字までの文字列')
    errs.extend(_check_field_rules(spec))
    errs.extend(_check_conditions(spec.get('conditions')))
    return errs


def _is_month_list(value: Any) -> bool:
    return (
        isinstance(value, list)
        and bool(value)
        and all(_is_int(m) and 1 <= m <= 12 for m in value)
        and len(set(value)) == len(value)
    )


def _check_field_rules(spec: dict[str, Any]) -> list[str]:
    """field_habitats・habitat_months・scene の誤りを返す。"""
    errs: list[str] = []
    field_habitats = spec.get('field_habitats')
    if field_habitats is not None and not (
        isinstance(field_habitats, list)
        and field_habitats
        and all(isinstance(h, str) and h in FIELD_HABITATS for h in field_habitats)
        and len(set(field_habitats)) == len(field_habitats)
    ):
        errs.append(
            f'field_habitats は {"・".join(FIELD_HABITATS)} の重複しない配列（今 {short_repr(field_habitats)}）'
        )
    used = field_habitats if field_habitats is not None else spec.get('habitats')
    used_set = set(used) if isinstance(used, list) and all(isinstance(h, str) for h in used) else set()
    habitat_months = spec.get('habitat_months')
    if habitat_months is not None:
        months = spec.get('months')
        allowed_months = (
            set(months) if isinstance(months, list) and months and all(_is_int(m) for m in months) else None
        )
        if not (isinstance(habitat_months, dict) and habitat_months):
            errs.append(f'habitat_months は {{生息地: [月]}}（今 {short_repr(habitat_months)}）')
        else:
            for habitat, values in habitat_months.items():
                if habitat not in used_set:
                    errs.append(f'habitat_months の {short_repr(habitat)} は使用する生息地にない')
                elif not _is_month_list(values):
                    errs.append(
                        f'habitat_months の {habitat} は 1〜12 の整数の重複しない配列（今 {short_repr(values)}）'
                    )
                elif allowed_months is not None and not set(values) <= allowed_months:
                    errs.append(f'habitat_months の {habitat} の月が months の外（今 {short_repr(values)}）')
    scene = spec.get('scene')
    if scene is not None:
        if scene not in SCENES:
            errs.append(f'scene は {"・".join(SCENES)} のどれか（今 {short_repr(scene)}）')
        elif scene == 'light_trap' and not (
            spec.get('motion') == 'flutter' and spec.get('activity') in ('night', 'both')
        ):
            errs.append('scene が light_trap なら motion は flutter、activity は night か both')
        elif scene == 'web' and spec.get('group') != 'spider':
            errs.append('scene が web なら group は spider')
    return errs


def _check_conditions(conditions: Any) -> list[str]:
    """conditions の誤りを返す。検査は conditions.check_conditions にある。"""
    if conditions is None:
        return []
    from . import conditions as rules  # conditions.py は assets.py を読むので、ここで読む

    return rules.check_conditions(conditions)


def check_sprite(
    sprite: Any, palette: Mapping[str, Any], *, key: str | None = None, cast: Mapping[str, Any] | None = None
) -> Report:
    """絵の形を検査する。key を渡すと絵の key と比べ、cast を渡すと motion・size・group・scene を参照する。
    パレットにない色は透明で描くと体の一部が消えるので誤りにし、dx は fauna.js が負の値を 0 にするので 0 以上にする。"""
    report = Report()
    err, warn = report.errors.append, report.warnings.append
    if not isinstance(sprite, dict):
        err('絵が JSON のオブジェクトでない')
        return report
    for name in ('key', 'w', 'h', 'anchor', 'facing', 'legend', 'anims'):
        if name not in sprite:
            err(f'{name} がない')
    if key is not None and sprite.get('key') != key:
        err(f'絵の key（{short_repr(sprite.get("key"))}）が種の key（{key}）と違う')
    w: Any = sprite.get('w')
    h: Any = sprite.get('h')
    if not (_is_int(w) and _is_int(h) and 1 <= w <= MAX_SIDE and 1 <= h <= MAX_SIDE):
        err(f'w・h は 1〜{MAX_SIDE} の整数（今 幅 {short_repr(w)}・高さ {short_repr(h)}）')
        return report
    if max(w, h) > LARGE_SIDE and min(w, h) > LARGE_SHORT:
        warn(f'幅 {w}・高さ {h} はどちらも大きい。配置できる上限は docs/field.md')
    anchor: Any = sprite.get('anchor')
    if not _is_point(anchor):
        err('anchor は [x, y] の整数 2 つ')
        anchor = None
    elif not (0 <= anchor[0] < w and 0 <= anchor[1] < h):
        err(f'anchor {short_repr(anchor)} が絵の外（0〜{w - 1}, 0〜{h - 1}）')
    other: Any = sprite.get('anchor_other')
    if other is not None and not (_is_point(other) and 0 <= other[0] < w and 0 <= other[1] < h):
        err(f'anchor_other は絵の中の [x, y]（今 {short_repr(other)}）')
    if sprite.get('facing') not in FACINGS:
        err('facing は right / left（横から）か up / down（背面。頭の向き）')
    if 'mirror' in sprite and not isinstance(sprite['mirror'], bool):
        err('mirror は true / false')
    perch: Any = sprite.get('perch')
    if perch is not None and not (isinstance(perch, list) and all(k in SPRITE_PERCH_KINDS for k in perch)):
        err(f'perch は {"・".join(SPRITE_PERCH_KINDS)} の配列')

    legend: dict[str, Any] = sprite['legend'] if isinstance(sprite.get('legend'), dict) else {}
    if 'legend' in sprite and not legend:
        err('legend は {文字: 色名} の対応')
    for ch, name in legend.items():
        if not _LEGEND_CHAR.fullmatch(ch):
            err(f'legend の文字は ASCII の英数字か記号の 1 文字（今 {short_repr(ch)}）')
        if name is not None and not (isinstance(name, str) and name in palette):
            err(f'legend の {short_repr(ch)} の色 {short_repr(name)} がパレットにない')
    if legend.get('.') is not None:
        warn("'.' は透明（null）に当てる約束")

    spec = cast or {}
    motion = spec.get('motion')
    need = MOTIONS.get(motion, _DEFAULT_NEED) if isinstance(motion, str) else _DEFAULT_NEED
    sets = [(name, sprite.get(name)) for name in ('anims', 'anims_other', 'anims_opposite') if name in sprite]
    if any(name != 'anims' for name, _ in sets) and sprite.get('mirror') is not False:
        warn('anims_other があるなら mirror: false にする')
    total = sum(len(_frames_of(anim)) for _, anims in sets if isinstance(anims, dict) for anim in anims.values())
    if total > MAX_FRAMES:
        err(f'コマの合計 {total} が上限の {MAX_FRAMES} を超える')
    used_chars: set[str] = set()
    for set_name, anims in sets:
        if not isinstance(anims, dict) or not anims:
            err(f'{set_name} が空')
            continue
        if len(anims) > MAX_ANIMS:
            err(f'{set_name} のアニメが {len(anims)} 個（{MAX_ANIMS} 個まで）')
        for name, minimum in need.items():
            got = len(_frames_of(anims.get(name)))
            if got == 0:
                err(f'{set_name}.{name} がない（{motion or "motion 不明"} の必須）')
            elif got < minimum:
                err(f'{set_name}.{name} が {got} 枚（{motion or "motion 不明"} は {minimum} 枚以上）')
        for name, anim in anims.items():
            label = f'{set_name}.{name}'
            if name not in need and name not in OPTIONAL_ANIMS:
                warn(f'{label} は fauna.js が使用しない名前')
            used_chars |= _check_anim(label, anim, w, h, legend, report)
    for ch in sorted(set(legend) - used_chars):
        warn(f'legend の {short_repr(ch)} はどのフレームでも使用していない')
    colors = {legend[c] for c in used_chars if isinstance(legend.get(c), str)}
    if len(colors) > COLOR_LIMIT:
        warn(f'色が {len(colors)}色で目安の {COLOR_LIMIT}色より多い')
    _check_shape(sprite, legend, spec, w, h, anchor, sets, warn)
    return report


def _check_anim(label: str, anim: Any, w: int, h: int, legend: Mapping[str, Any], report: Report) -> set[str]:
    """アニメーション 1 つの誤りと警告を report に書き、フレームで使用した文字を返す。"""
    err = report.errors.append
    if not isinstance(anim, dict):
        err(f'{label} が {{fps, frames}} でない')
        return set()
    fps: Any = anim.get('fps')
    if not (_is_num(fps) and 0 < fps <= MAX_FPS):
        err(f'{label}.fps は 0 を超え {MAX_FPS} 以下')
    if 'facing' in anim and anim['facing'] not in FACINGS:
        err(f'{label}.facing は right / left / up / down')
    frames = _frames_of(anim)
    if not frames:
        err(f'{label}.frames が空')
    for opt in ('hold', 'dx', 'dy'):
        if opt not in anim:
            continue
        vals = anim[opt]
        low, high = {'hold': (1, MAX_HOLD), 'dx': (0, MAX_SIDE)}.get(opt, (-MAX_SIDE, MAX_SIDE))
        if not (isinstance(vals, list) and len(vals) == len(frames) and all(_is_int(v) for v in vals)):
            err(f'{label}.{opt} はフレームと同じ数の整数')
        elif not all(low <= v <= high for v in vals):
            err(f'{label}.{opt} は {low}〜{high} の整数')
    used: set[str] = set()
    prev = None
    for fi, frame in enumerate(frames):
        where = f'{label}[{fi}]'
        chars = _check_frame(where, frame, w, h, legend, err)
        if chars is None:
            continue
        used |= chars
        if prev is not None and frame == prev:
            report.warnings.append(f'{where} が前のフレームと同じ。静止させるなら hold を使用する')
        prev = frame
    return used


def _check_frame(
    where: str, frame: Any, w: int, h: int, legend: Mapping[str, Any], err: Callable[[str], None]
) -> set[str] | None:
    """フレーム 1 枚の誤りを err に書き、使用した文字を返す。文字列の配列でなければ None を返す。"""
    if not (isinstance(frame, list) and all(isinstance(r, str) for r in frame)):
        err(f'{where} が文字列の配列でない')
        return None
    if len(frame) != h:
        err(f'{where} の行数 {len(frame)}（h は {h}）')
    bad_rows = [i for i, r in enumerate(frame, 1) if len(r) != w]
    if bad_rows:
        others = f'ほか {len(bad_rows) - 1} 行' if len(bad_rows) > 1 else ''
        err(f'{where} の {bad_rows[0]} 行目{others}の文字数が w（{w}）でない')
    chars = {c for r in frame for c in r}
    unknown = chars - set(legend)
    if unknown:
        err(f'{where} に legend にない文字 {short_repr("".join(sorted(unknown)))}')
    if all(legend.get(c) is None for c in chars):
        err(f'{where} が空（透明のみ）')
    return chars


def _check_shape(
    sprite: dict[str, Any],
    legend: Mapping[str, Any],
    spec: Mapping[str, Any],
    w: int,
    h: int,
    anchor: Any,
    sets: list[tuple[str, Any]],
    warn: Callable[[str], None],
) -> None:
    """接地点の行・孤立したドット・size との差・巻貝の mirror・scene と向きを警告する。"""
    main: Any = sprite['anims'] if isinstance(sprite.get('anims'), dict) else {}
    idle_anim: Any = main.get('idle')
    idle = _frames_of(idle_anim)
    first = idle[0] if idle and _valid_frame(idle[0], w, h) else None
    motion = spec.get('motion')
    # 地面や幹に接する種の anchor は、待機の 1 コマ目で絵がある最も下の行と同じ高さにする
    idle_facing = idle_anim.get('facing') if isinstance(idle_anim, dict) else None
    side_view = (idle_facing or sprite.get('facing')) in ('right', 'left')
    if anchor and first and motion in GROUNDED and side_view:
        rows = [y for y, r in enumerate(first) if any(legend.get(c) is not None for c in r)]
        if rows and rows[-1] != anchor[1]:
            warn(f'anchor の y（{anchor[1]}）が待機の 1 枚目の足もと（{rows[-1]} 行目）と違う')
    # 8 近傍に何もない不透明のドットは、たいてい描き損じ
    lonely = sum(
        _lonely_dots(frame, legend)
        for _, anims in sets
        if isinstance(anims, dict)
        for anim in anims.values()
        for frame in _frames_of(anim)
        if _valid_frame(frame, w, h)
    )
    if lonely:
        warn(f'周りに何もないドットが {lonely}個ある')
    # size は待機の姿のサイズなので、枠の広い跳ぶ種や羽ばたく種も待機の 1 コマ目と比べる
    size: Any = spec.get('size')
    if _is_point(size) and first:
        box = _bbox(first, legend)
        if box and (abs(size[0] - box[0]) > SIZE_TOLERANCE or abs(size[1] - box[1]) > SIZE_TOLERANCE):
            warn(
                f'cast.json の size {size} と待機の 1 枚目（幅 {box[0]}・高さ {box[1]}）の差が {SIZE_TOLERANCE} ドットを超える'
            )
    if spec.get('group') == 'snail' and sprite.get('mirror') is not False:
        warn('巻貝は mirror: false（反転すると巻き方向が逆になる）')
    # 灯火と網には、背面を描いた種のみが出現する
    scene = spec.get('scene')
    if scene in SCENES and (idle_facing or sprite.get('facing')) not in ('up', 'down'):
        warn(f'scene が {scene} のときは、待機の向きが背面（up・down）でないと灯火と網に出現しない')
    if not spec:
        warn('種の行がない。motion が分からないので idle と move のみを検査した')


def _bbox(frame: list[str], legend: Mapping[str, Any]) -> tuple[int, int] | None:
    """不透明のドットを囲む箱の幅と高さ。"""
    xs = [x for r in frame for x, c in enumerate(r) if legend.get(c) is not None]
    ys = [y for y, r in enumerate(frame) if any(legend.get(c) is not None for c in r)]
    if not xs:
        return None
    return max(xs) - min(xs) + 1, max(ys) - min(ys) + 1


def _lonely_dots(frame: list[str], legend: Mapping[str, Any]) -> int:
    solid = {(x, y) for y, r in enumerate(frame) for x, c in enumerate(r) if legend.get(c) is not None}
    return sum(
        1 for x, y in solid if not any((x + dx, y + dy) in solid for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy)
    )


# ───────── ファイルの書き方 ─────────


def dumps_sprite(sprite: Mapping[str, Any]) -> str:
    """絵を、フレームの 1 行を 1 行に書いた文字列にする。中身と項目の順番は変えない。"""

    def anims_text(anims: Mapping[str, Any]) -> str:
        parts = []
        for name, anim in anims.items():
            head = {k: v for k, v in anim.items() if k != 'frames'}
            frames = anim.get('frames') or []
            ftxt = ',\n'.join(
                '      [\n' + ',\n'.join('        ' + json.dumps(r, ensure_ascii=False) for r in f) + '\n      ]'
                for f in frames
            )
            hd = json.dumps(head, ensure_ascii=False)[1:-1]
            parts.append(f'    {json.dumps(name)}: {{{hd}, "frames": [\n{ftxt}\n    ]}}')
        return '{\n' + ',\n'.join(parts) + '\n  }'

    lines = []
    for k, v in sprite.items():
        if k in ('anims', 'anims_other', 'anims_opposite') and isinstance(v, dict):
            lines.append(f'  {json.dumps(k)}: {anims_text(v)}')
        elif k == 'legend' and isinstance(v, dict):
            inner = ',\n'.join(f'    {json.dumps(c, ensure_ascii=False)}: {json.dumps(n)}' for c, n in v.items())
            lines.append(f'  "legend": {{\n{inner}\n  }}')
        else:
            lines.append(f'  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}')
    return '{\n' + ',\n'.join(lines) + '\n}\n'


# cast.json でオブジェクトを 1 行に書くのは、行がこの字数に収まるときのみ。字下げ・キー・末尾のカンマを含めて数える
CAST_LINE_MAX = 100


def dumps_cast(doc: Mapping[str, Any]) -> str:
    """cast.json の文字列を返す。スカラーのみの配列と、CAST_LINE_MAX 字に収まるオブジェクトは 1 行に書く。"""
    # json.dumps と同じく、キーを文字にし、タプルを配列にする
    return _cast_text(json.loads(json.dumps(doc, ensure_ascii=False)), 0, '', '') + '\n'


def _cast_text(value: Any, depth: int, head: str, tail: str) -> str:
    """value を depth の深さに書いた文字列。
    head は同じ行で前に来る字下げとキー、tail は後ろに来るカンマで、行の長さを数えるのに使用する。"""
    flat = json.dumps(value, ensure_ascii=False)
    if not isinstance(value, dict | list) or not value:
        return flat
    if isinstance(value, list) and not any(isinstance(v, dict | list) for v in value):
        return flat
    if isinstance(value, dict) and len(head) + len(flat) + len(tail) <= CAST_LINE_MAX:
        return flat
    pad = '  ' * (depth + 1)
    if isinstance(value, dict):
        leads = [f'{pad}{json.dumps(key, ensure_ascii=False)}: ' for key in value]
        items = list(value.values())
        opening, closing = '{', '}'
    else:
        leads = [pad] * len(value)
        items = value
        opening, closing = '[', ']'
    lines = []
    for i, (lead, item) in enumerate(zip(leads, items, strict=True)):
        comma = ',' if i < len(items) - 1 else ''
        lines.append(lead + _cast_text(item, depth + 1, lead, comma) + comma)
    return opening + '\n' + '\n'.join(lines) + '\n' + '  ' * depth + closing


# ───────── 読み込み ─────────


CAST_ORDER = (
    'key',
    'sci_name',
    'name',
    'group',
    'habitats',
    'motion',
    'activity',
    'months',
    'size',
    'features',
    'tempo',
    'perch',
    'field_habitats',
    'habitat_months',
    'scene',
    'cross',
    'solid',
    'speed',
    'conditions',
)
ENTRY_FILE = 'cast.json'
SPRITE_FILE = 'sprite.json'


def ordered(spec: Mapping[str, Any]) -> dict[str, Any]:
    """種の行の項目を CAST_ORDER の順にする。"""
    out = {k: spec[k] for k in CAST_ORDER if k in spec}
    out.update({k: v for k, v in spec.items() if k not in out})
    return out


def read_json(path: str) -> Any:
    with open(path, encoding='utf-8-sig') as f:
        return json.load(f)


def write_text(path: str, text: str) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)


@dataclass
class Item:
    """1 種の行と絵。base は fauna/ にある描き終えた種か。"""

    key: str
    spec: dict[str, Any]
    sprite: dict[str, Any] | None
    base: bool
    folder: str = ''


def entry_path(key: str) -> str:
    return os.path.join(SPECIES_DIR, key, ENTRY_FILE)


def sprite_path(key: str) -> str:
    """絵のファイル。追加する種のフォルダになければ、描き終えた種の絵。"""
    own = os.path.join(SPECIES_DIR, key, SPRITE_FILE)
    base = os.path.join(BASE_DIR, 'sprites', f'{key}.json')
    return base if not os.path.exists(own) and os.path.exists(base) else own


def load_palette() -> dict[str, dict[str, str]]:
    palette, report = check_palette(read_json(os.path.join(BASE_DIR, 'palette.json')))
    if report.errors:
        raise SystemExit('palette.json の誤り: ' + ' / '.join(report.errors))
    return palette


def load_items() -> list[Item]:
    """fauna/cast.json の種と、species/ の種を key の順で返す。"""
    items = [
        Item(s['key'], s, read_json(os.path.join(BASE_DIR, 'sprites', f'{s["key"]}.json')), True)
        for s in read_json(os.path.join(BASE_DIR, 'cast.json'))['species']
    ]
    names = sorted(os.listdir(SPECIES_DIR)) if os.path.isdir(SPECIES_DIR) else []
    for name in names:
        folder = os.path.join(SPECIES_DIR, name)
        entry = os.path.join(folder, ENTRY_FILE)
        if not os.path.isfile(entry):
            continue
        sprite = os.path.join(folder, SPRITE_FILE)
        items.append(Item(name, read_json(entry), read_json(sprite) if os.path.isfile(sprite) else None, False, folder))
    return items


def _effects(conditions: Mapping[str, Any]):
    """conditions のすべての効果。表の値と規則の then。"""
    for factor, table in conditions.items():
        if factor == 'rules':
            yield from (rule['then'] for rule in table)
        else:
            yield from table.values()


def check_item(item: Item, palette: Mapping[str, Any], others: Mapping[str, str]) -> Report:
    """1 種の行と絵を検査する。others は、ほかの種の {学名: key}。"""
    report = Report()
    spec = item.spec
    report.errors.extend(check_cast_entry(spec))
    if report.errors:
        return report
    if spec['key'] != item.key:
        report.errors.append(f'key（{spec["key"]}）がフォルダの名前（{item.key}）と違う')
    if spec['key'] != cast_key(spec['sci_name']):
        report.errors.append(f'key は学名から生成した {cast_key(spec["sci_name"])} にする')
    if spec['group'] not in GROUPS:
        report.errors.append(f'group は {"・".join(GROUPS)} のどれか')
    same = others.get(norm_sci(spec['sci_name']))
    if same and same != item.key:
        report.errors.append(f'同じ学名の種がもうある（{same}）')
    unknown = [k for k in spec if k not in CAST_ORDER]
    if unknown:
        report.errors.append('使用できない欄: ' + '・'.join(unknown))
    if not str(spec.get('features') or '').strip():
        report.errors.append('features が空')
    if item.sprite is None:
        report.errors.append('絵 sprite.json がない')
        return report
    shape = check_sprite(item.sprite, palette, key=item.key, cast=spec)
    report.errors.extend(shape.errors)
    report.warnings.extend(shape.warnings)
    if shape.errors:
        return report
    anims = item.sprite['anims']
    conditions = spec.get('conditions')
    if not conditions:
        report.errors.append('conditions がない')
        return report
    season = conditions.get('season', {})
    hidden = {int(m) for m, e in season.items() if isinstance(e, dict) and e.get('mode') == 'hidden'}
    if hidden & set(spec['months']):
        report.errors.append(f'months の月に越冬の効果がある: {sorted(hidden & set(spec["months"]))}')
    for effect in _effects(conditions):
        if not isinstance(effect, dict):
            continue
        if (
            effect.get('mode') == 'hidden'
            and 'rest' not in anims
            and not set(effect['shelter']) <= set(SHELTERS_WITHOUT_REST)
        ):
            report.errors.append('rest のアニメーションがない種の shelter は log と stone のみ')
        if 'anim' in effect and effect['anim'] not in anims:
            report.errors.append(f'conditions の anim {effect["anim"]} が絵にない')
    if spec.get('scene') and anims['idle'].get('facing', item.sprite['facing']) not in ('up', 'down'):
        report.errors.append('scene のある種の待機は背面で描く')
    return report


def unformatted(item: Item) -> list[str]:
    """決まった形で書いていないファイル。"""
    out = []
    for name, text in ((ENTRY_FILE, dumps_cast(ordered(item.spec))), (SPRITE_FILE, dumps_sprite(item.sprite or {}))):
        path = os.path.join(item.folder, name)
        if not os.path.isfile(path):
            continue
        with open(path, 'rb') as f:
            if f.read().replace(b'\r\n', b'\n') != text.encode('utf-8'):
                out.append(f'species/{item.key}/{name}')
    return out
