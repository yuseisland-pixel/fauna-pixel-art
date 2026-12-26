# 形式

1 種は `species/<key>/` の 3 つのファイルで表す。key は学名を英小文字と `_` にした名前。

| ファイル | 内容 | 書き方 |
| --- | --- | --- |
| `cast.json` | 種の行 | `add` で作成し、手で編集する |
| `sprite.json` | 絵 | `tools/lib/canvas.py` か `import-png` で書く |
| `notes.md` | 出典・測った比・補完した部分・要望 | `add` で作成し、手で書く |

編集した後に `python3 tools/fauna.py fmt` で形を整え、`check` で検査する。`check` の誤りは 0 にする。注意は修正するか、理由を `notes.md` に書く。

補完した部分は、その種の写真に写っていない所を、文献か同じ属の種の写真から描いた部分。根拠も書く。

## 種の行

`fauna/cast.json` の 83 種が例。短い例は `takydromus_dorsalis`・`pleurotus_ostreatus`・`episyrphus_balteatus`・`silurus_asotus`。

| 欄 | 内容 |
| --- | --- |
| `key` `sci_name` `name` | key・学名・和名。和名がない種の `name` は学名 |
| `group` | 仲間。値は `add --help` に表示される |
| `habitats` | 実際の生息地。先頭が主な場所 |
| `motion` | 移動の種類。[style.md](style.md) の「アニメ」の表 |
| `activity` | `day`・`night`・`both` |
| `months` | 出現する月。空なら一年中 |
| `size` | 待機の 1 枚目の幅と高さ。`fmt` が書く |
| `features` | 見分ける特徴。`特徴: … / 一般: … / 決め手: …` の形で、1000 字までで書く |
| `conditions` | 季節・時間帯・天気への反応 |

`features` の `特徴` は絵に描いた姿、`一般` は種の一般的な特徴と行動、`決め手` は似た種の名前と違い。写真の説明と、観察した場所・日付・観察者の名前を書かない。

次の欄は必要なときのみ書く。

| 欄 | 内容 |
| --- | --- |
| `tempo` | 移動と休みの長さ。`ambush` 待ち伏せ、`bottom` 水底で休む種、`perch` 止まって待つ鳥、`moth` 長く止まるガ、`percher` 同じ枝先に戻るトンボ、`burrow` 砂に潜る貝、`none` なし |
| `field_habitats` | フィールドで配置する場所。`habitats` の代わりに使用する。`forest_edge`（林縁）・`tree_root`（木の根元）・`sea_sand`（砂底）も書ける |
| `habitat_months` | 場所ごとの月。例は `{"shore": [6, 7, 8]}` |
| `cross` | `false` なら鳥と魚が画面の外へ移動しない。`true` なら鳥が画面を横切る。生息地に `sky` か `sea` がある鳥は、書かなくても横切る |
| `speed` | 移動の速さの倍率。0.2〜5 |
| `perch` | 飛ぶ種が止まる所を限定する。`ground`（地面）・`path`（幹・枝・倒木の線）の配列 |

`tempo` を書かないと、フィールドで配置する場所に空も海もない鳥は `perch`、`seabed` か `shore` がある泳ぐ種は `bottom` になる。`perch` の鳥は、地面を歩かず、画面も横切らない。地面を歩くか跳ねる鳥には `"tempo": "none"` を書く。

`scene`（網を張るクモの `web`、灯火に集まるガの `light_trap`）は、画面に 1 種ずつしか配置できないので新しい種に書かない。

## 絵

```json
{
  "key": "genus_species",
  "w": 32, "h": 14,
  "anchor": [16, 13],
  "facing": "right",
  "legend": { ".": null, "a": "brown_1", "b": "brown_3" },
  "anims": {
    "idle": { "fps": 4, "hold": [8, 3], "frames": [["…"], ["…"]] },
    "move": { "fps": 8, "dx": [1, 1, 1, 1], "frames": [["…"], ["…"], ["…"], ["…"]] }
  }
}
```

コマは高さと同じ数の文字列で、1 文字が 1 ドット。`legend` は文字と色名の対応で、`.` は透明。

| 項目 | 書く所 | 内容 |
| --- | --- | --- |
| `anchor` | 絵 | 接地点か体の中心の `[x, y]`。左上が `[0, 0]` |
| `facing` | 絵・アニメ | 頭の向き。`right`・`left`・`up`・`down` |
| `mirror` | 絵 | `false` なら左右に反転しない |
| `anims_other` `anchor_other` | 絵 | 逆の側から見た絵と接地点。`mirror: false` の種に書く。`anims` と同じ幅と高さの枠に、頭を `facing` と逆の向きに描く |
| `fps` | アニメ | 1 秒のコマの数。30 まで |
| `hold` | アニメ | コマごとの長さ。`1/fps` の何倍か |
| `dx` | アニメ | そのコマに変わるときに進むドット数。0 以上 |
| `dy` | アニメ | そのコマの地面からの高さ。上がマイナス。背面の絵では使用しない |

- 幅と高さは 64 まで。コマは `anims` と `anims_other` の合計で 64 枚まで。アニメは `anims` と `anims_other` のそれぞれで 8 つまで。
- `idle` と `move` の枚数は [style.md](style.md) の表の数以上。`anims_other` にも同じ名前のアニメを描き、`fps`・`hold`・`dx`・`dy` を `anims` と同じ値で書く。`anims_other` の `move` に `dx` がないと、逆の向きのときに足だけが動いて進まない。`check` はこの漏れを表示しない。
- `flutter` の `move` に `dy` を書くと、エンジンが加える上下の揺れがなくなる。背面の絵には `dy` を書かない。
- `hop` の跳躍は、`dx` の合計が 1 回に跳ぶ距離、`dy` の最小値が高さになる。コマは、かがむ・蹴る・空中・着地の段階で変わり、`fps` は使用しない。

任意のアニメ:

| 名前 | 使用する場面 |
| --- | --- |
| `rest` | 休む姿。活動する時間帯の 3 秒以上の休みと、隠れ場所での越冬にも使用する。地面でも表示するので、足と尾を `idle` より下に描かない |
| `sleep` | 眠る姿。`mode` が `rest` の条件で使用する。ないと `rest`、`rest` もないと `idle` を使用する。活動する時間帯の休みと隠れ場所では使用しない。昼と夜で色や姿勢が変わる種と、幹か枝につかまって眠る種に描く。足と尾が `idle` より下がる絵の種は、眠る間は地面・倒木・石に配置されない |
| `hover` | `dart` の種と `tempo: percher` の種が空中で止まる。ほかの飛ぶ種は、`conditions` の `anim` に `hover` を書いた条件のみ |
| `glide` | 鳥が翼を広げて滑空する |
| `walk` `hop` | 鳥が地面と枝で移動する。`tempo` が `perch` の鳥では使用しない |
| `jump` | 跳ぶ種の跳躍。ないと `move` を使用する |
| `land` | 跳ぶ種が着地した後の姿 |
| `climb` `climb_idle` | 幹を登る姿と待機。真横の向きで描き、エンジンが 90° 回す。`conditions` の `anim` に `idle` を書いた種も、幹では `climb_idle` になる |
| `burrow` | `tempo: burrow` の種が砂に潜る |

## 絵を書くスクリプト

`tools/lib/canvas.py` の `Canvas` に層ごとに描き、`write_sprite` で保存する。枠の切り詰めと `legend` は自動で行う。使用例はファイルの先頭にある。スクリプトは `out/<key>/` に保存し、コミットしない。

左右に反転しない種は、`write_sprite` に `mirror=False`、逆の側から見た絵 `other`、その接地点 `anchor_other` を渡す。`anchor_other` は必ず渡す。省略すると `anchor` と同じ点になり、逆の向きの絵の位置がずれる。

PNG で描くときは、`export-png` で書き出した画像を編集し、`import-png` で読み込む。シートは 1 行が 1 つのアニメ、1 列が 1 コマで、背景は透明。新しい絵には `--cell`・`--rows`・`--fps` を指定する。背面の絵には `--facing up`（頭が下なら `down`）も指定する。左右に反転しない種には `--no-mirror` と `--other` も指定し、`anims_other` の行を `anims` の行の下に同じ順に並べる。`--rows` と `--fps` には `anims` の行の分のみを書く。

読み込んだ後に `sprite.json` を直す。

- 左右に反転しない種には `anchor_other` を書く。書かないと、`anchor` を左右反転した点になる。
- `hold`・`dx`・`dy` とアニメごとの `facing` を書く。`anims_other` にも書く。

## 条件への反応

`conditions` は `{要素: {値: 効果}}` の表と `rules`。値の一覧は `fauna/field_conditions.json` にある。

| 要素 | 値 |
| --- | --- |
| `season` | `1`〜`12` |
| `time` | `late_night` 深夜・`predawn` 夜明け前・`dawn` 夜明け・`morning` 朝・`midday` 昼・`afternoon` 夕方・`sunset` 夕暮れ・`dusk` 宵・`night` 夜 |
| `weather` | `clear`・`cloudy`・`rain`・`heavy_rain`・`snow`・`fog`・`wind`・`after_rain` |
| `ground` | `bare`・`snow` |
| `temp` | `freezing`・`cold`・`cool`・`mild`・`hot`・`very_hot` |
| `dev` 平年との差 | `colder`・`normal`・`warmer` |
| `dryness` | `normal`・`dry` |
| `moonlight` | `none`・`dim`・`bright` |
| `moon` | 月の満ち欠け 8 つ |

効果は重みの数か、次の欄を含むオブジェクト。`w` を省略すると 1、`mode` を省略すると `active`。

| 欄 | 内容 |
| --- | --- |
| `w` | 出現の重み。0 は出現しない、0.3 はまれ、1 はふつう、2 は多い。5 まで |
| `mode` | `active` 活動する、`rest` 見える所で休む、`hidden` 隠れ場所で休む |
| `shelter` | `hidden` の隠れ場所。`hidden` には必ず書く。`log`・`stone`・`litter`・`root`・`soil`・`mud`（川の淵の底の泥）。`rest` の絵がない種は `log` と `stone` のみ |
| `habitats` | この条件のときの場所 |
| `anim` | 使用するアニメの名前。例は、飛ばずに止まる `idle` |
| `speed` | 速さの倍率 |
| `pace` | 待機の長さ。`still` は 2 倍、`active` は半分。`hold` は同じ場所で `move` を続ける（流れに逆らって泳ぐ魚） |
| `override` | `"time"` なら時間帯の効果を無視する。`time` の表に書いた 0 は無視しない。`weather` と `dryness` にのみ書ける |

`rules` は要素を組み合わせる反応。`when` の条件が全部合うときに `then` の効果を当てる。

```json
"conditions": {
  "season": { "4": 0.3, "11": 0.3, "12": { "w": 0.3, "mode": "hidden", "shelter": ["log", "litter"] } },
  "time": { "dusk": 2 },
  "rules": [
    { "when": { "season": ["6", "7"], "weather": ["rain", "after_rain"] }, "then": { "w": 2, "set": true } }
  ]
}
```

重ね方:

- 重みは、今の条件に当てはまる要素ごとの重みから求める。1 未満の重みがあればその最小、なければ、表の `mode` と同じ `mode` の効果の最大。休む姿の重みを 2 にするには `{"w": 2, "mode": "rest"}` と書く。
- `then` の `w` は、表で求めた重みに掛ける。`"set": true` なら置き換える。`"set": "when"` なら `when` に書いた要素の重みのみを置き換える。`"up": 1` は重みを 0.3・1・2 の 1 段上にする。
- 0 は規則でも上がらない。`"set": "when"` で置き換えた要素の 0 は上がる。
- 表の `mode` は `hidden`・`rest`・`active` の順に優先する。`then` の `mode` は表の `mode` を置き換える。季節・寒さ・乾燥で `hidden` のときは、`hidden` 以外の `mode` を含む規則を適用しない。
- `hidden` のときに数える 1 未満の重みは、`season` と、`hidden` の効果のもののみ。越冬の姿は、時間帯と天気の 0 では消えない。
- 書いていない値は、仲間のデフォルト、`months` と `activity` の順に決まる。要素の一部の値のみを書いてよい。
- 種に `rules` を書くと、仲間のデフォルトの規則を使用しない。規則があるのは陸貝のみで、`{"when": {"weather": ["clear"], "time": ["morning", "midday", "afternoon"]}, "then": {"mode": "rest"}}`。陸貝に `rules` を書くときは、この規則も書く。
- `ground` の `snow` を書かないと、積雪のときに `weather` の `snow` の効果を使用する。

`activity` のデフォルト:

| `activity` | 1 | 0.5 | 0 |
| --- | --- | --- | --- |
| `day` | 朝・昼・夕方 | 夜明け・夕暮れ | ほか |
| `night` | 宵・夜・深夜 | 夜明け前・夕暮れ | ほか |
| `both` | 全部 | - | - |

仲間のデフォルト:

| 仲間 | 反応 |
| --- | --- |
| 飛ぶ種（`flutter`・`dart`・`fly`） | 雨 0.2（夜の種は 0.3）、風 0.3、大雨・雪・`cold`・`freezing` は 0 |
| 鳥 | 大雨 0.5 のみ |
| 陸貝 | 雨と雨上がりは 2 で昼も活動。晴れた昼は休む。`cold`・`freezing`・乾燥では隠れる |
| カエル | 雨と雨上がりは 2。雪は 0。`cold`・`freezing` では隠れる |
| ヘビ・トカゲ | 雨 0.5、大雨 0.2、雪 0。`cold`・`freezing` では隠れる |
| 昼の甲虫・カメムシ・バッタ | 雨・大雨・雪は 0。曇り・風・雨上がりは 0.3 |
| ヤスデ・ムカデ・コウガイビル・カニ | 朝・昼・夕方は隠れる。雨と雨上がりは 2 で、朝・昼・夕方も活動 |
| キノコ | 雨 1.5 |

書き方:

- 出典のある反応のみを書く。種の論文・公的機関・博物館の資料を優先し、なければ同じ属の複数種で一致した行動を根拠にする。根拠がなければ仲間のデフォルトに任せる。
- `conditions` は空にできない。少なくとも、出現する季節の偏りか多い時間帯を出典から書く。
- 越冬は、`months` に含まない月に `{"w": 0.3, "mode": "hidden", "shelter": […]}` を書く。
- フィールドの季節と天気は東京の気候に合わせてある。`cold` は、12〜3 月のほぼ全部の時間帯に当たる。晴れた日は、4 月の深夜から夜明けと、11 月の夜から夜明けも `cold` になる。この時期にも活動する亜熱帯の種は、`temp` の `cold` と `freezing` を 1 にする。
- `python3 tools/fauna.py inspect <key>` で、条件ごとの重みと状態を表示する。
