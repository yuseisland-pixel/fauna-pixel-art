# カナヘビ Takydromus tachydromoides

和名は `docs/candidates.md` に合わせた。日本爬虫両棲類学会の標準和名はニホンカナヘビ。

## 出典

| 項目 | 内容 | 出典 |
| --- | --- | --- |
| 体のサイズ | 全長 16〜27 cm。頭胴長 6〜7 cm で、尾は頭胴長の 2〜3 倍で、全長の 3 分の 2 強から 7 割。測定された最大は、頭胴長 74 mm、尾 202 mm、全長 270 mm。体のサイズに雌雄の差はなく、尾は雄がやや長い | 東京都 2013 p. 383、東京都 2023 p. 511、竹中 2020、環境省 2018 |
| 見分ける特徴 | 背は褐色。体側に暗色の幅広い縦の帯があり、そのすぐ下を白く細い線が平行に通る。腹は白か淡い黄色。背の鱗に隆起があり、表面がざらついて光沢がない。写真では、暗い帯は鼻孔から始まり、目・こめかみ・首を通って尾の付け根まで続く。白い線は目の下から始まり、耳の下・首・前脚の上を通って後脚の付け根に届く。胴では途切れがちな個体もある（<https://www.inaturalist.org/observations/357119922>、<https://www.inaturalist.org/observations/402950836>）。背と暗い帯の境にも淡い線があり、頭のすぐ後ろから始まる（<https://www.inaturalist.org/observations/321018499>、<https://www.inaturalist.org/observations/357474045>） | 東京都 2023 p. 511、東京都 2013 p. 383、福岡県 |
| 似た種との違い | ヒガシニホントカゲは鱗が滑らかで光沢があり、体が太く、尾は頭胴長の 1.5〜2 倍。成体も背が褐色で、体側に暗い縦の帯がある。写真では、帯の上下に淡い線が残る成体と若い成体がいる（<https://www.inaturalist.org/observations/75146840>、<https://www.inaturalist.org/observations/60690270>、<https://www.inaturalist.org/observations/359774701>）ので、線だけでは区別できない。幼体は黒い体に淡い縦の線が 5 本あり、尾が青い。アオカナヘビは緑色か黄緑色で、体側に白い線がある。サキシマカナヘビは緑色で、鼻孔から耳まで黒い線がある。アムールカナヘビは体がずっしりし、背と体側の間の帯が菱形（楔形）の連なりになり、唇に黒い斑がある。コモチカナヘビは背が暗い褐色で、不明瞭な縦の線があり、四肢と尾が短い | 東京都 2023 p. 511、福岡県、竹中 2020・2021 |
| 出現する月 | 冬眠は 11 月下旬から 3 月上旬ごろまでで、地域によって違う。GBIF の月別の記録は、4〜10 月が各月 632〜1168 件、3 月が 229 件、11 月が 148 件、12〜2 月が 19〜28 件。3 月と 11 月は少ないので 0.3 にした。東京近郊の川岸では、10 月末から 4 月末か 5 月初めまで冬眠するとした古い資料もある | 竹中 2020、GBIF、Minobe 1927 |
| 冬の過ごし方 | やや湿った土の中で冬眠する。土に埋もれた倒木の下で、尾を何重にも巻いて体に乗せて冬眠していた例がある | 竹中 2020、福岡県、関 2024 |
| 活動する時間帯 | 昼行性で、日中を通して活動する。夜は落ち葉の間や葉の茂みで休む | Minobe 1927、東京都 2013 p. 383、福岡県 |
| 生息地 | 市街地から低山地までの、日当たりのよい草地ややぶ、人家の庭、公園、川岸。地上と草の上の両方を使う。枯れ枝や落ち葉が地面に積もった草むらは典型的な生息地 | 東京都 2013 p. 383、東京都 2023 p. 511、竹中 2020、福岡県、WEB両爬図鑑 |
| 天気・気温への反応 | 晴れた日に出てきて歩き回り、日の当たる所で休む。雨と曇りの日は石などの下にいる。活動中の体温は平均 30.8℃で、ほとんどが 27〜35℃。日光浴で体温を上げる。真夏（8 月初め）は、早朝と夕方の涼しい時間帯によく見られる | Minobe 1927、竹中（石原 1972 の紹介）、環境省 2018 |

- `field_habitats` は `meadow` と `log` にした。枯れ枝の積もった草むらにすみ（竹中 2020）、倒木の下で冬眠し（関 2024）、写真でも倒木や朽ちた木の上にいる（<https://www.inaturalist.org/observations/11816208>、<https://www.inaturalist.org/observations/324274724>）。`meadow` のみでは、幅 52 ドットの絵が狭い画面に配置されない。
- `habitats` の `shrub`（やぶ・低木）は、`field_habitats` に書かない。エンジンは絵の接地点の 1 点のみを低木の葉に合わせるので、横に長いこの絵では脚の下に葉がなく、宙に浮いて見える。
- 7 月と 8 月は、晴れた昼の重みを朝と夕方の半分にした（環境省 2018）。
- 雨と曇りの日は、Minobe 1927 に合わせて石と倒木の下に隠れる姿にした。雨の重みは、仲間のデフォルトと同じ数にした。

出典の一覧:

- 福岡県「福岡生きものステーション 身近な生きもの図鑑 ニホンカナヘビ」 <https://biodiversity.pref.fukuoka.lg.jp/futsushu/picturebook/kanahebi.html>
- 東京都 2013『レッドデータブック東京 2013』爬虫類（長坂拓也） <https://www.kankyo.metro.tokyo.lg.jp/documents/d/kankyo/008-2>
- 東京都 2023『東京都レッドデータブック 2023（本土部）』爬虫類（坂田修一） <https://www.kankyo.metro.tokyo.lg.jp/documents/d/kankyo/red_data_book-400100a20230424184941875-files-14_>
- 竹中践 2020「ニホンカナヘビ」 <https://grasslizard3.sakura.ne.jp/nihonkanahebi.html>、「アオカナヘビ」 <https://grasslizard3.sakura.ne.jp/aokanahebi.html>、「アムールカナヘビ」 <https://grasslizard3.sakura.ne.jp/amurkanahebi.html>、「コモチカナヘビ」 <https://grasslizard3.sakura.ne.jp/vivipara.html>
- 竹中践 2021「日本のカナヘビ類 解説」 <https://grasslizard3.sakura.ne.jp/japaneselacertidmemo.html>、「サキシマカナヘビ」 <https://grasslizard3.sakura.ne.jp/sakishimakanahebi.html>
- 竹中践「体温とバスキング」 <https://grasslizard3.sakura.ne.jp/kanahebibasking.html>
- 関慎太郎 2024「はっけん！ 日本の爬虫類・両生類【第 8 回】ニホンカナヘビ」 <https://midori-ikimono.com/2024/04/22/hakken-hatyurui-ryoseirui-8/>
- WEB両爬図鑑「ニホンカナヘビ」 <https://herpetology.raindrop.jp/takydromus-tachydromoides>、「サキシマカナヘビ」 <https://herpetology.raindrop.jp/takydromus_dorsalis>
- 環境省 2018「ニホンカナヘビ」皇居外苑ニュース <https://www.env.go.jp/garden/kokyogaien/news/2018/08/post_287.html>
- 日本爬虫両棲類学会「日本産爬虫両生類標準和名リスト」（2026 年 7 月 2 日版） <https://herpetology.jp/wamei/index_j.php>
- Minobe H 1927. Proceedings of the Imperial Academy 3: 547–549 <https://www.jstage.jst.go.jp/article/pjab1912/3/8/3_8_547/_pdf>
- GBIF の月別の記録 <https://api.gbif.org/v1/occurrence/search?taxonKey=2468588&limit=0&facet=month&facetLimit=12>

## 絵

- 測った写真の観察の URL:
  - 全身: <https://www.inaturalist.org/observations/11816208>、<https://www.inaturalist.org/observations/79499592>、<https://www.inaturalist.org/observations/230435628>、<https://www.inaturalist.org/observations/282609166>、<https://www.inaturalist.org/observations/249981204>、<https://www.inaturalist.org/observations/332010179>、<https://www.inaturalist.org/observations/81664321>
  - 頭: <https://www.inaturalist.org/observations/395141674>、<https://www.inaturalist.org/observations/357119922>、<https://www.inaturalist.org/observations/357476239>、<https://www.inaturalist.org/observations/81664321>、<https://www.inaturalist.org/observations/321018499>、<https://www.inaturalist.org/observations/320358160>、<https://www.inaturalist.org/observations/71123421>
- 測った比と、絵のドット数（頭胴長は吻の先から総排出口まで。長さは曲がった体に沿って測った）:

| 部位 | 写真で測った比 | 絵 |
| --- | --- | --- |
| 頭胴長 | 1 | 17 ドット |
| 尾 | 頭胴長の 2.0〜2.7 倍（平均 2.4 倍）、全長の 0.66〜0.73 倍（4 個体） | 待機 39 ドット（2.3 倍、0.69 倍）、走る姿 39〜40 ドット（2.3〜2.4 倍）、休む姿 38 ドット（2.4 倍） |
| 頭（吻の先から耳まで） | 頭胴長の 0.23〜0.28 倍 | 5 ドット（0.29 倍） |
| 頭の高さ（目の位置） | 頭の長さの 0.52〜0.55 倍 | 3 ドット（0.60 倍） |
| 目の中心 | 吻の先から頭の長さの 0.45〜0.58 倍（6 個体の平均 0.53 倍） | 0.50 倍 |
| 目の直径 | 頭の長さの 0.12〜0.19 倍 | 1 ドット（0.20 倍） |
| 胴の高さ | 頭胴長の 0.15〜0.23 倍 | 胴の中ほど 4 ドット（0.23 倍）、頭のすぐ後ろ 3 ドット（0.17 倍） |
| 前脚の付け根 | 吻の先から頭胴長の 0.36〜0.47 倍 | 0.46 倍 |
| 後脚の付け根 | 吻の先から頭胴長の 0.87〜0.93 倍 | 0.89 倍 |
| 前脚 | 上腕 0.09〜0.14・前腕 0.13〜0.14・手 0.11〜0.13 倍 | 合わせて 6 ドット |
| 後脚 | 腿 0.13〜0.19・脛 0.16・足 0.17〜0.20 倍 | 合わせて 8 ドット。足は 4 ドット |
| 尾の太さ | 付け根 0.13 倍、中ほど 0.06〜0.07 倍 | 付け根の 3 列は 3 ドット、続く 10 列は 2 ドット、その先は 1 ドット |

- 描いた特徴: 吻の先から目を通って尾の付け根まで続く暗褐色の帯、そのすぐ下を目の下から後脚の付け根まで通る白い線、頭胴長の 2 倍を超える細く長い尾、頭の後ろから胴の中ほどまでの背の縁の淡い線、光沢のない褐色の体、淡い上唇。
- 待機は、前脚で胸を上げて止まる姿（<https://www.inaturalist.org/observations/81664321>、<https://www.inaturalist.org/observations/321018499>）。尾は、写真と同じように先まで面に付け、ゆるくうねらせた（<https://www.inaturalist.org/observations/321568274>、<https://www.inaturalist.org/observations/133424218>）。うねりは、奥へ曲がった所を 1〜2 行上に描いて表した。
- 白い線の下の体側は帯より明るく、脚は体側より暗い（<https://www.inaturalist.org/observations/11816208>）ので、体側を `brown_4`、手前の脚を `brown_3`、奥の脚を `brown_2` にした。
- 尾の 1 ドットの部分は `brown_5` にした。日の当たった尾の色（<https://www.inaturalist.org/observations/11816208>）に近く、`brown_4` は倒木の上面の色に近くて見えにくい。
- 長辺は、全長 210 mm の目安の 48 ドットより 4 ドット長い 52 ドット。尾の長さが決め手なので、体に沿った尾の比と、目と帯を分けられる頭の大きさの両方を守るために広げた。全長の長いサキシマカナヘビ（49 ドット）より 3 ドット長い。
- 体の量は、描き終えたサキシマカナヘビよりわずかに多い（待機の頭・胴・脚が 73 ドットと 64 ドット）。頭胴長の最大は 74 mm と 72 mm でほぼ同じ（竹中 2020・2021）。カナヘビ属は、茶色で太めの種と、緑色で細い種に分かれる（竹中による Ota et al. 2002 の紹介 <https://grasslizard3.sakura.ne.jp/seitaichosabunken.html>）。
- 補完した部分:
  - 走る動きは写真に写っていない。対角の脚が同時に着き、うねりが腰から尾の先へ進む動きにした（`docs/style.md` の「アニメ」と、描き終えたサキシマカナヘビの動き）。
  - 休む姿は、腹とあごを地面に付けて目を閉じ、尾の先を奥へ折り返した姿にした。体の後ろで尾を折り返して止まる写真（<https://www.inaturalist.org/observations/230435628>、<https://www.inaturalist.org/observations/368278010>、<https://www.inaturalist.org/observations/282609166>、<https://www.inaturalist.org/observations/196270166>）を手本にした。冬眠では尾を何重にも巻いた例がある（関 2024）が、この大きさでは輪が体に重なり、尾の長さが分からなくなるので、折り返しは 1 回にした。
- 省略した特徴: 鱗の隆起、耳の穴、橙色の虹彩、白い線の下にある細い暗い線、暗い帯の縁の黒い点、腹の黄色は 1 ドットより小さいので描いていない。目のまわりの淡い瞼（<https://www.inaturalist.org/observations/357476239>、<https://www.inaturalist.org/observations/321018499>）は、目の後ろの 1 ドットを帯より明るくして表した。白い線は、実物では体の高さの約 1 割の細さなので、1 ドットの線は実物より太い。
- パレットとエンジンへの要望: 低木（`shrub`）に乗る絵を、接地点の 1 点だけでなく、脚のある幅の全体が葉に乗る位置に配置したい。
