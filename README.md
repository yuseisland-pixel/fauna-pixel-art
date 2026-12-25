# ドット絵の生き物

ウェブページのフィールドに表示する生き物のドット絵を追加するリポジトリ。

フィールドは、海・浜・草地・林・川を横に並べた地形で、季節・時間帯・天気に合う種が出現して移動する。目標は、生き物に詳しいユーザーが名前を見ずに種を言える絵。

## 構成

| 場所 | 内容 | 変更 |
| --- | --- | --- |
| `species/<key>/` | 追加する種。1 種に 1 つのフォルダ | する |
| `fauna/` | 描き終えた 83 種の絵とデータ、パレット、条件の一覧 | しない |
| `engine/` | フィールドを描く JavaScript と CSS | しない |
| `tools/` | 検査・プレビューのコマンド | 誤りの修正のみ |
| `docs/` | 文書 | 誤りの修正のみ |
| `out/` `refs/` | 出力した画像と参照写真。git の管理外 | - |

## 準備

Python 3.10 以上と Node.js 20 以上が必要。`preview --shot` には Chrome か Chromium も必要。

```sh
python3 -m pip install -r requirements.txt
python3 tools/fauna.py check all
```

- 最後の行の誤りが 0 なら準備は完了。`species/` に種がないときは `83 種・誤り 0・注意 1` と表示される。注意 1 件は描き終えた種のもので、修正は不要。
- pip が `externally-managed-environment` と表示したときは、`--break-system-packages` を追加する。

## 文書

描く前に、上から順に読む。

1. [docs/tasks.md](docs/tasks.md): 残りの作業
2. [docs/process.md](docs/process.md): 種の選択から提出までの手順
3. [docs/style.md](docs/style.md): 画風・サイズ・アニメ・点検表
4. [docs/format.md](docs/format.md): `cast.json`・`sprite.json`・条件への反応
5. [docs/field.md](docs/field.md): 場所ごとのサイズの上限と、検査の読み方
6. [docs/candidates.md](docs/candidates.md): 追加する種の候補

## コマンド

`python3 tools/fauna.py <コマンド> --help` で引数を表示する。key は先頭の一部でもよい。

| コマンド | 内容 |
| --- | --- |
| `add` | 種のフォルダを作成する |
| `refs` | 参照写真を保存する |
| `photo` | 写真に絵の方眼を重ねる |
| `palette` | パレットの一覧。`--near '#rrggbb'` で近い色 |
| `proof` | 1 種の全部のコマ・実寸・夜の色を画像にする |
| `sheet` | 複数の種を同じ倍率で並べる |
| `export-png` `import-png` | PNG に書き出す・PNG から読み込む |
| `fmt` `check` | JSON を整形する・検査する |
| `inspect` | 1 種の出現する条件と配置される場所 |
| `preview` | フィールドの HTML と画像 |
| `field` | 全部の種を配置する検査 |
| `report` | 場所・仲間・月ごとの種の数 |

## ルール

- 種を追加する pull request で変更するのは `species/` のみ。文書とコマンドの修正は別の pull request にする。
- `engine/` と `fauna/` は変更しない。エンジン・パレット・描き終えた種への要望は `notes.md` に書く。
- パレットの色を追加しない。
- 写真と、ほかの作者の絵をコミットしない。
- 観察した場所・日付・観察者の名前を書かない。出典の著者名と発行年は書いてよい。
- 見分ける特徴を描けない種を追加しない。

## 完了の条件

- `check` の誤りが 0。
- `field` の全部の項目が ok。R7 と R9 の例外は [docs/tasks.md](docs/tasks.md) にある。
- `inspect` の「この種のみを配置したとき」で、4 つの画面の全部に配置される。`docs/candidates.md` に表示されない画面を書いた種は、ほかの画面の全部に配置される。
- `notes.md` に出典・測った比・補完した部分が書いてある。
- 描いた担当とは別の担当が点検し、「必ず修正」の指摘が残っていない。
