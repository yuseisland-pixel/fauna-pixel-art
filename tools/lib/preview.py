"""フィールドに種を配置した HTML を 1 つのファイルで生成し、Chrome でその画像を保存する。"""

import html
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from . import conditions
from .assets import ROOT, write_text
from .payload import ENGINE_DIR, FIELD_SCRIPTS, FIELD_STYLES, compact

LABELS = {
    'labels': {
        'actors': 'フィールドの生き物',
        'layers': {'litter': '落ち葉', 'humus': '腐植', 'soil': '土', 'gravel': '礫'},
        'pause': '一時停止',
        'play': '再生',
    }
}
FIELD = (
    '<section class="field" aria-label="フィールド"><div class="field-under"><button type="button" class="field-play" '
    'aria-label="一時停止" hidden><span class="field-play-bars" aria-hidden="true"><i></i><i></i></span>'
    '<span class="field-play-tri" aria-hidden="true" hidden></span></button></div>'
    '<script type="application/json" class="field-conf">{conf}</script></section>'
)
WAIT_MS = 4000  # 画像を保存するまでに、ページの中で経過させる時間
STYLE = """
body { margin: 0; overflow-x: hidden; background: #ebe7d6; color: #1f1b20; font: 14px/1.6 sans-serif; }
.bar { display: flex; flex-wrap: wrap; gap: 8px 16px; padding: 12px 16px; }
.bar[hidden], .note[hidden] { display: none; }
.note { margin: 0; padding: 12px 16px; font: inherit; white-space: pre-wrap; }
"""


def _read(*parts: str) -> str:
    with open(os.path.join(*parts), encoding='utf-8') as f:
        return f.read()


def _embed(name: str, value: Any) -> str:
    text = compact(value).replace('</', '<\\/')
    return f'<script type="application/json" id="{name}">{text}</script>'


def _select(name: str) -> str:
    factor = next(f for f in conditions.vocabulary()['factors'] if f['key'] == name)
    options = ''.join(
        f'<option value="{v["key"]}">{v["key"] if name == "season" else html.escape(v["label"])}</option>'
        for v in factor['values']
    )
    return f'<label>{html.escape(factor["label"])} <select name="{name}">{options}</select></label>'


def page(data: Mapping[str, Any], config: Mapping[str, Any]) -> str:
    """外部のファイルを読まない HTML。config の項目は tools/field/preview.js の先頭に書いた。"""
    styles = ''.join(f'<style>{_read(ENGINE_DIR, name)}</style>\n' for name in FIELD_STYLES)
    scripts = ''.join(f'<script>{_read(ENGINE_DIR, name)}</script>\n' for name in FIELD_SCRIPTS)
    form = _select('season') + _select('time') + _select('weather')
    return (
        '<!DOCTYPE html>\n<html lang="ja">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>フィールドの確認</title>\n'
        f'{styles}<style>{STYLE}</style>\n</head>\n<body>\n<form class="bar">{form}</form>\n'
        f'<div class="view">{FIELD.format(conf=compact(LABELS))}</div>\n<pre class="note"></pre>\n'
        f'{_embed("config", config)}\n{_embed("data", data)}\n{scripts}'
        f'<script>{_read(ROOT, "tools", "field", "preview.js")}</script>\n</body>\n</html>\n'
    )


def find_chrome() -> str | None:
    """環境変数 CHROME_PATH、PATH にあるコマンド、OS の標準の場所の順に探す。"""
    named = os.environ.get('CHROME_PATH')
    if named and os.path.exists(named):
        return named
    for name in ('google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome', 'msedge'):
        found = shutil.which(name)
        if found:
            return found
    places = [
        *(
            os.path.join(os.environ.get(v, ''), 'Google', 'Chrome', 'Application', 'chrome.exe')
            for v in ('PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA')
        ),
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ]
    return next((p for p in places if os.path.exists(p)), None)


def shoot(page_path: str, out: str, *, width: int, height: int, dpr: float) -> str:
    """HTML を Chrome で開き、WAIT_MS の後の画面を PNG に保存する。種ごとに、配置されたかと出現の重みを書いた文を返す。"""
    chrome = find_chrome()
    if chrome is None:
        raise SystemExit('Chrome がない。環境変数 CHROME_PATH に実行ファイルのパスを設定する')
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        command = [
            chrome,
            '--headless=new',
            '--disable-gpu',
            '--hide-scrollbars',
            '--no-first-run',
            '--disable-extensions',
            f'--user-data-dir={profile}',
            f'--window-size={width},{height}',
            f'--force-device-scale-factor={dpr:g}',
            f'--virtual-time-budget={WAIT_MS}',
            f'--screenshot={os.path.abspath(out)}',
            '--dump-dom',
            Path(page_path).resolve().as_uri(),
        ]
        # Linux の root では、Chrome のサンドボックスが起動しない
        if sys.platform.startswith('linux') and os.geteuid() == 0:
            command.insert(1, '--no-sandbox')
        done = subprocess.run(
            command, capture_output=True, encoding='utf-8', errors='replace', timeout=180, check=False
        )
    if done.returncode or not os.path.exists(out):
        raise SystemExit(f'Chrome が画像を保存できない（終了コード {done.returncode}）\n{done.stderr[-2000:]}')
    found = re.search(r'<pre class="note"[^>]*>(.*?)</pre>', done.stdout, re.S)
    return html.unescape(found[1]).strip() if found else ''


def write_page(path: str, data: Mapping[str, Any], keys: Sequence[str], **options: Any) -> str:
    write_text(path, page(data, {'keys': list(keys), **options}))
    return path
