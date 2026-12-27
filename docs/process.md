# 手順

1 種を描いて提出するまでの流れ。コマンドは `python3 tools/fauna.py` に続ける部分のみを書く。

## 1. 種を選択する

- [candidates.md](candidates.md) の担当する組の種を描く。`species/` にある種と、開いている pull request にある種は描かない。
- 見分ける特徴が 1〜2 ドットになり、似た種と区別できない種は描かない。

## 2. 調べる

次の項目を出典と一緒に調べ、`add`（手順 4）が作成する `notes.md` の表に書く。

- 描く姿のサイズ、見分ける特徴、似た種との違い
- 出現する月、活動する時間帯、生息地、冬の過ごし方
- 天気と気温への反応

出典は、種の論文・公的機関・博物館の資料を優先する。なければ、同じ属の複数種で一致した内容を使用する。出典が見つからない反応は書かない。学名が亜種の種は、その亜種の特徴を調べる。

出典は 1 つの項目に 1〜2 件でよい。見分ける特徴と `conditions` に使用しない内容は調べない。

## 3. 写真を見る

`refs --sci '学名'` で、iNaturalist にある CC ライセンスの写真を `refs/<key>/` に保存する。`sheet.jpg` は一覧、`sources.txt` は写真ごとの出典。`add` の後は `refs <key>` でもよい。

- 通信を制限した環境では、`api.inaturalist.org`・`inaturalist-open-data.s3.amazonaws.com`・`static.inaturalist.org` の許可が必要。
- 写真は形・色・比を見るためにのみ使用する。コミットしない。写真を縮小や減色で絵にしない。
- 写真を 1 枚も見られないときは描かない。必要なドメインをリポジトリの所有者に伝える。
- 写真には雌雄・成長段階・亜種が混ざる。描く姿を 1 つに決め、`features` に書く。
- 測るときに使用した写真の観察の URL を `notes.md` に書く。

## 4. 種の行を作成する

```sh
python3 tools/fauna.py add --sci 'Genus species' --name 和名 --group beetle \
  --habitats trunk,log --motion walk --activity night --months 5-9
```

`species/<key>/` に `cast.json` と `notes.md` を作成する。`features` と `conditions` は [format.md](format.md) に従って手で書く。

## 5. 測る

真横か背面から写った写真で、体長と体高・頭・目・吻・脚・尾・触角の長さを測り、体長に対する比を `notes.md` に書く。

`photo` は、写真に絵のドットの方眼を重ねて拡大する。`--dot` は 1 ドットに当たる写真の画素の数で、体の画素の長さを絵の長辺で割った値。

```sh
python3 tools/fauna.py photo refs/<key>/03.jpg --corner 120,340 --dot 25 --cells 0,0,32,16
```

負の値で始まるときは、`--corner=-10,340` のように `=` でつなぐ。

描いた後は `--sprite <key>` で、同じ方眼に絵を並べて比べる。`write_sprite` は枠の余白を切り詰めるので、表示された切り詰めの数に `--dot` を掛けて `--corner` に加える。

## 6. 描く

`out/<key>/draw.py` に `tools/lib/canvas.py` を使用するスクリプトを書き、`PYTHONPATH=tools python3 out/<key>/draw.py` で実行する。

1. 描く特徴を 3〜5 個に決める。似た種との違いを 1 つ以上含める。
2. 影絵、ベタ塗り、陰、輪郭、模様と目、光沢の順に描く。画風は [style.md](style.md)。
3. アニメは、接地した姿と最も伸びた姿を先に描き、間をつなぐ。
4. `proof <key>` の画像を見て修正する。4 回以上くり返し、毎回 style.md の点検表を確認する。
5. `sheet <key> <似た種の key>` で並べ、サイズの順と画風を比べる。

## 7. 確認する

```sh
python3 tools/fauna.py fmt <key>
python3 tools/fauna.py check <key>
python3 tools/fauna.py inspect <key>
python3 tools/fauna.py preview <key> --shot out/<key>/field.png --zoom 4
python3 tools/fauna.py field
```

`inspect` と `field` の読み方は [field.md](field.md) にある。`field` は 2〜5 分かかるので、コマンドの制限時間を 10 分にする。複数の種を描いたら最後に 1 回実行する。失敗した項目のみを検査し直すときは、`field plan`・`field sim`・`field weave`・`field cycle` のどれかを実行する。番号とコマンドの対応は [field.md](field.md) にある。

## 8. 点検を受ける

描いた担当とは別の担当が点検する。担当は 1 人の作者か 1 つのエージェント。1 つのセッションで描くときは、描いた経緯を渡さないサブエージェントに点検させる。

1. 名前を伏せた点検: `sheet <key> --plain --scale 8 --out out/blind-<番号>` の画像のみを見て、何の種かを答える。番号は種ごとに変える。担当に渡すパスと文、担当に表示されるタスクの一覧に、種の名前を含めない。セッションへの依頼の文に種の名前があると、それも担当に渡ることがある。種の名前を知っていたかも聞き、知っていた担当の答えは使用しない。属が違えば描き直す。
2. 生物の点検: 写真と比べ、比・模様の数と位置・姿勢・色・アニメを確認する。`features` と `conditions` の誤りも指摘する。
3. 絵の点検: 線・光・色・アニメ・夜の見え方と、ほかの種と並べたときの画風を確認する。

指摘は「必ず修正」と「修正するとよい」に区別し、待機の 1 枚目の座標（左上が 0,0）と色名で書く。「必ず修正」は、生き物に詳しいユーザーが種を誤るか、誤りに気付く点のみ。

点検は次の順にくり返す。

- 1 回目は、3 つの点検を全部行う。「必ず修正」の全部と、写真か出典で確認できた「修正するとよい」を修正する。
- 2 回目からは、変更した所のみを点検する。名前を伏せた点検は、形か模様を変えた種のみ、別の担当で行う。
- 「必ず修正」が 0 件の回で終える。「修正するとよい」のみを理由に次の回を行わない。
- 5 回目にも「必ず修正」が残る種は追加せず、`species/<key>/` を削除する。

## 9. 提出する

- 種ごとにコミットし、1 種が済むたびに push する。変更するのは `species/` のみ。
- pull request は組ごとに 1 つ。組の全部の種が済み、`field` に合格したら作成する。
- pull request の本文に、追加した種、描くのをやめた種と理由、パレットやエンジンへの要望を書く。
- 文書とコマンドの誤りは、別の pull request で修正するか、[tasks.md](tasks.md) に追加する。どちらも、種を追加する pull request には含めない。

## 並行して描く

- 1 つの担当が 1 種を描く。ほかの担当の `species/<key>/` を変更しない。
- `out/` に画像を保存するコマンドに `--out out/<key>` を指定し、保存先を種ごとに分割する。`--out` にはファイルの名前（`out/<key>/a.png`）も指定できる。名前を伏せた点検の画像のみ、手順 8 の `out/blind-<番号>` に保存する。`export-png` には `--out` がないので `--png out/<key>/edit.png` を指定する。`<key>.png` は `proof` が、`sheet.png` は `sheet` が上書きするので使用しない。`preview` の画像の保存先は `--shot` で指定する。
- 1 つのセッションの中では、サブエージェントが 1 種ずつ描く。同時に描くのは 4 種まで。
- `field` は、描いている種がないときに 1 つのみ実行する。
