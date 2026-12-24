"""フィールドのエンジンに渡すデータを、種の行と絵から生成する。"""

import json
import os
from collections.abc import Mapping, Sequence
from typing import Any

from .assets import ROOT, Item, write_text

ENGINE_DIR = os.path.join(ROOT, 'engine')
# 読む順。どのファイルも window に名前を 1 つ公開する
FIELD_SCRIPTS = (
    'fauna.js',
    'field_conditions.js',
    'field_colors.js',
    'field_terrain.js',
    'field_plan.js',
    'field_reserve.js',
    'field.js',
)
FIELD_STYLES = ('fauna.css', 'field.css')
OPTIONAL = ('tempo', 'perch', 'cross', 'solid', 'speed', 'field_habitats', 'habitat_months', 'scene', 'conditions')


def _actor(spec: Mapping[str, Any], number: int) -> dict[str, Any]:
    sci = ' '.join(spec['sci_name'].split())
    out: dict[str, Any] = {
        'key': spec['key'],
        'cast_name': spec['name'],
        'group': spec['group'],
        'habitats': spec['habitats'],
        'motion': spec['motion'],
        'activity': spec['activity'],
        'months': sorted(spec['months']),
        'id': number,
        'url': f'#{spec["key"]}',
        'name': spec['name'],
        'name_latin': spec['name'] == sci,
        'sci_name': sci,
        'sci_parts': [[sci, True]],
    }
    out.update({k: spec[k] for k in OPTIONAL if k in spec})
    return out


def build(items: Sequence[Item], palette: Mapping[str, Any]) -> dict[str, Any]:
    """絵のある種のデータ。色は、種が使用する色のみを含める。"""
    drawn = [i for i in items if i.sprite]
    sprites = {i.key: i.sprite or {} for i in drawn}
    used = {name for sprite in sprites.values() for name in sprite['legend'].values() if name}
    return {
        'version': 1,
        'month': None,
        'night': None,
        'actors': [_actor(item.spec, n) for n, item in enumerate(drawn, 1)],
        'sprites': sprites,
        'palette': {name: color for name, color in palette.items() if name in used},
    }


def compact(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def write_inputs(folder: str, data: Mapping[str, Any]) -> None:
    """tools/field/ のスクリプトが読むファイルを folder に書く。"""
    write_text(os.path.join(folder, 'field_scripts.json'), compact(FIELD_SCRIPTS))
    write_text(os.path.join(folder, 'payload_all.json'), compact(data))
