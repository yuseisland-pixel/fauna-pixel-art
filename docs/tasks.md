# 残りの作業

作業は 2 種類ある。文書とコマンドの修正を先に行い、次に種を追加する。

## 1. 文書とコマンドの修正

- 種の追加とは別の 1 つの pull request にする。変更するのは `README.md`・`docs/`・`tools/` のみ。
- 済んだ項目はこの表から削除する。
- 種を描いている間に見つけた誤りも、別の pull request で修正するか、この表に追加する。

| 場所 | 修正すること | 理由 |
| --- | --- | --- |
| `docs/style.md` の「接地点」 | 地面にいる種の `anchor` の x を、「体の中ほど」から「触角と尾を含む絵の幅の中央から 2 ドット以内」に変更する | 片側に寄ると `field` の R3 が失敗する。幅 42 の陸貝では、x が 14 と 17 のとき失敗し、20 と 22 のとき合格した |
| `docs/field.md` の R3 の行 | 確認することに「`anchor` の x が絵の幅の中央にあるか」を追加する | 同上 |
| `docs/format.md` の `anims_other` | 「`anims` と同じ幅と高さの枠に、頭を `facing` と逆の向きに描く」を追加する。`write_sprite` には `anchor_other` を必ず渡すことも書く | 向きと枠の説明がない。`write_sprite` は、`anchor_other` を省略すると `anchor` と同じ点にする |
| `docs/style.md` の「巻貝」 | 「`photo --flip` で反転した写真は、比を測るときにのみ使用する。巻く向きは反転していない写真で確認する」を追加する | 反転すると巻く向きも逆に見える |
| `docs/process.md` の手順 7 | `preview --shot` の保存先を `out/<key>-field.png` に変更する | 今の `out/<key>.png` は `export-png` の保存先と同じで、上書きされる |
| `docs/process.md` の手順 7 | 1 つの項目のみの再実行 `field plan`・`field sim`・`field cycle` を書く | 失敗した項目のみをもう一度検査できる |
| `docs/process.md` の手順 6、`docs/format.md` の最初の表 | `lib/canvas.py` を `tools/lib/canvas.py` に変更する | リポジトリの直下に `lib/` はない |
| `tools/fauna.py` の `NOTES` | 「測った写真の観察の URL」の行を追加する | `docs/process.md` の手順 3 が記録を求めている |
| `docs/candidates.md` のコハクオナジマイマイ | 出現する月 5-11 を論文で確認し、違えば修正する | Nyumura & Asami 2015（doi 10.2108/zs150020）の要約では、11〜3 月の調査で個体が見つかっていない |
| `docs/process.md`・`docs/style.md`・`docs/field.md`・`docs/candidates.md` | 数値・引数・場所の説明を、`tools/` と `engine/` の処理と照合する | 照合が済んだ文書は `docs/format.md` のみ |
| 全部のコマンド | Linux で実行し、失敗すれば修正する | Windows でのみ確認した |

## 2. 種の追加

- [candidates.md](candidates.md) の 98 種から、約 80 種を追加する。★ の種を先に描く。
- 済んだ種は `species/` と、開いている pull request で確認する。
- 手順は [process.md](process.md)。「必ず修正」の指摘が 0 件になるまで、修正と点検をくり返す。
- 描き終えた種を複製した検査では、合計 163 種まで、網を張るクモを除くほぼ全部の種が配置された。種を追加するたびに `field` で確認する。
