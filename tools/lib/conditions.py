"""条件への反応 conditions の検査。書き方は docs/format.md の「条件への反応」。"""

import functools
import json
import math
import os
from collections.abc import Mapping, Sequence
from typing import Any

from . import assets

VOCAB_PATH = os.path.join(assets.BASE_DIR, 'field_conditions.json')
# 条件の要素を表す key。語彙の factors と同じ順
FACTOR_KEYS = ('season', 'time', 'weather', 'ground', 'temp', 'moon', 'moonlight', 'dryness', 'dev')
# 効果の mode を低い順に並べ、重ねると低い方を採る。pace は待機と移動の割合
MODE_ORDER = ('hidden', 'rest', 'active')
PACES = ('still', 'normal', 'active', 'hold')
# 効果の欄と、規則の then のみに書ける欄。set は w を掛けずに置き換え、up は w を ladder で 1 段上げる
EFFECT_FIELDS = ('w', 'mode', 'habitats', 'shelter', 'anim', 'speed', 'pace', 'override')
RULE_ONLY_FIELDS = ('set', 'up')
# 規則の set が true なら表から求めた w を置き換える。SET_WHEN なら when にある要素の w のみを置き換え、ほかの要素とは
# 表と同じく重ねる
SET_WHEN = 'when'
# override に書ける値と要素。この要素の効果に override があれば時間帯の効果を比べない。
# このとき activity から求めた 0 は除外し、時間帯の表に書いた 0 は維持する
OVERRIDE_TIME = 'time'
OVERRIDE_FACTORS = ('weather', 'dryness')
W_MAX = 5  # 効果に書ける w の上限
MAX_RULES = 32  # 1 種に設定できる rules の最大数
MAX_CONDITIONS_BYTES = 16_000  # conditions を JSON にした字数の上限


@functools.cache
def vocabulary() -> dict[str, Any]:
    with open(VOCAB_PATH, encoding='utf-8') as f:
        return json.load(f)


def factor_values(factor: str) -> tuple[str, ...]:
    """要素が取る値の key を語彙の順で返す。"""
    return next(tuple(v['key'] for v in f['values']) for f in vocabulary()['factors'] if f['key'] == factor)


def _is_num(v: Any) -> bool:
    return isinstance(v, int | float) and not isinstance(v, bool) and math.isfinite(v)


def check_conditions(
    conditions: Any, *, where: str = 'conditions', vocab_keys: Mapping[str, list[str]] | None = None
) -> list[str]:
    """1 種の conditions を検査して誤りを返す。空なら使用できる。形は {要素: {値: 効果}} と rules。"""
    if conditions is None:
        return []
    keys = vocab_keys if vocab_keys is not None else {f: list(factor_values(f)) for f in FACTOR_KEYS}
    if not (isinstance(conditions, dict) and conditions):
        return [f'{where} は {{要素: {{値: 効果}}}}（今 {assets.short_repr(conditions)}）']
    errs: list[str] = []
    try:
        size = len(json.dumps(conditions, ensure_ascii=False))
    except (TypeError, ValueError):
        return [f'{where} が JSON にできない']
    if size > MAX_CONDITIONS_BYTES:
        errs.append(f'{where} は {MAX_CONDITIONS_BYTES} 字まで（今 {size} 字）')
    for factor, table in conditions.items():
        if factor == 'rules':
            errs.extend(_check_rules(table, f'{where} の rules', keys))
        elif factor not in FACTOR_KEYS:
            errs.append(
                f'{where} の {assets.short_repr(factor)} は使用できない要素（{"・".join(FACTOR_KEYS)}・rules のどれか）'
            )
        elif not (isinstance(table, dict) and table):
            errs.append(f'{where} の {factor} は {{値: 効果}}（今 {assets.short_repr(table)}）')
        else:
            for value, effect in table.items():
                if value not in keys.get(factor, []):
                    errs.append(
                        f'{where} の {factor} の {assets.short_repr(value)} は書けない値。値の一覧は fauna/field_conditions.json'
                    )
                else:
                    errs.extend(_check_effect(f'{where} の {factor} の {value}', effect, factor=factor))
    return errs


def _check_rules(rules: Any, where: str, keys: Mapping[str, list[str]]) -> list[str]:
    if not (isinstance(rules, list) and len(rules) <= MAX_RULES):
        return [f'{where} は {MAX_RULES} 個までの配列（今 {assets.short_repr(rules)}）']
    errs: list[str] = []
    for i, rule in enumerate(rules):
        at = f'{where} の {i + 1} 番'
        if not (isinstance(rule, dict) and set(rule) == {'when', 'then'}):
            errs.append(f'{at}は {{when, then}}')
            continue
        when = rule['when']
        if not (isinstance(when, dict) and when):
            errs.append(f'{at}の when は {{要素: [値]}}')
        else:
            for factor, values in when.items():
                if factor not in FACTOR_KEYS:
                    errs.append(f'{at}の when の {assets.short_repr(factor)} は使用できない要素')
                elif not (
                    isinstance(values, list)
                    and values
                    and all(v in keys.get(factor, []) for v in values)
                    and len(set(values)) == len(values)
                ):
                    errs.append(
                        f'{at}の when の {factor} は fauna/field_conditions.json にある値の重複しない配列（今 {assets.short_repr(values)}）'
                    )
        errs.extend(_check_effect(f'{at}の then', rule['then'], factor=None))
    return errs


def _check_effect(where: str, effect: Any, *, factor: str | None) -> list[str]:
    """効果 1 つの誤りを返す。factor が None なら rules の then として検査する。"""
    if _is_num(effect) and not isinstance(effect, bool):
        return [] if 0 <= effect <= W_MAX else [f'{where} の重みは 0〜{W_MAX}（今 {assets.short_repr(effect)}）']
    allowed = EFFECT_FIELDS + (RULE_ONLY_FIELDS if factor is None else ())
    if not (isinstance(effect, dict) and effect):
        return [f'{where} は数か {{{"・".join(allowed)}}} のオブジェクト（今 {assets.short_repr(effect)}）']
    errs: list[str] = []
    extra = '・'.join(sorted(str(k) for k in effect if k not in allowed))
    if extra:
        names = assets.short_text(extra)
        errs.append(f'{where} に使用できない欄 {names}')
    w = effect.get('w')
    if 'w' in effect and not (_is_num(w) and 0 <= w <= W_MAX):
        errs.append(f'{where} の w は 0〜{W_MAX} の数（今 {assets.short_repr(w)}）')
    mode = effect.get('mode')
    if 'mode' in effect and mode not in MODE_ORDER:
        errs.append(f'{where} の mode は {"・".join(MODE_ORDER)} のどれか（今 {assets.short_repr(mode)}）')
    shelter = effect.get('shelter')
    if mode == 'hidden' and not _names(shelter, assets.SHELTERS):
        errs.append(
            f'{where} の shelter は {"・".join(assets.SHELTERS)} の重複しない配列（今 {assets.short_repr(shelter)}）'
        )
    elif mode != 'hidden' and 'shelter' in effect:
        errs.append(f'{where} の shelter は mode が hidden のときのみ')
    if 'habitats' in effect and not _names(effect['habitats'], assets.FIELD_HABITATS):
        errs.append(f'{where} の habitats は {"・".join(assets.FIELD_HABITATS)} の重複しない配列')
    if 'anim' in effect and effect['anim'] not in assets.OPTIONAL_ANIMS | {'idle', 'move'}:
        errs.append(f'{where} の anim は絵のアニメの名前（今 {assets.short_repr(effect["anim"])}）')
    speed = effect.get('speed')
    if 'speed' in effect and not (_is_num(speed) and assets.SPEED_RANGE[0] <= speed <= assets.SPEED_RANGE[1]):
        errs.append(f'{where} の speed は {assets.SPEED_RANGE[0]}〜{assets.SPEED_RANGE[1]} の数')
    if 'pace' in effect and effect['pace'] not in PACES:
        errs.append(f'{where} の pace は {"・".join(PACES)} のどれか')
    if 'override' in effect and not (effect['override'] == OVERRIDE_TIME and factor in OVERRIDE_FACTORS):
        errs.append(f'{where} の override は天気・乾燥の効果に "time" のみ')
    if 'set' in effect and not ((isinstance(effect['set'], bool) or effect['set'] == SET_WHEN) and 'w' in effect):
        errs.append(f'{where} の set は w と一緒の true / false / "{SET_WHEN}"')
    if 'up' in effect and effect['up'] != 1:
        errs.append(f'{where} の up は 1')
    return errs


def _names(value: Any, allowed: Sequence[str]) -> bool:
    return (
        isinstance(value, list)
        and bool(value)
        and all(isinstance(v, str) and v in allowed for v in value)
        and len(set(value)) == len(value)
    )


def month_states(spec: Mapping[str, Any]) -> dict[int, str]:
    """月ごとの状態。active は出現する月、hidden は隠れ場所で越冬する月、none は出現しない月。"""
    season = (spec.get('conditions') or {}).get('season') or {}
    months = spec.get('months') or []
    out = {}
    for m in range(1, 13):
        e = season.get(str(m))
        if e is None:
            out[m] = 'active' if not months or m in months else 'none'
            continue
        w = e.get('w', 1) if isinstance(e, dict) else e
        mode = e.get('mode', 'active') if isinstance(e, dict) else 'active'
        out[m] = 'none' if w == 0 else 'hidden' if mode == 'hidden' else 'active'
    return out
