# 追加する種の候補

描く種をこの表から選択する。表にない種は、描く前にリポジトリの所有者に確認する。

- ★ は、今の 83 種に少ない場所・時間帯・仲間の種。
- 表の値は一般的な生態から作成した案。`add` の前に出典で確認し、違えば修正する。
- 長さは、[style.md](style.md) の「サイズ」で使用する長さの目安。カニは甲の幅。
- 欄にある `field_habitats` と `tempo` は `cast.json` に書く任意の欄。
- 「写真が少ない」は、`refs` で見つかる写真が 5 枚に満たない種。ほかの資料で形を確認できるときのみ描く。

## 両生類・爬虫類・鳥

|  | 和名 | 学名 | group | habitats | motion | activity | 月 | 長さ mm | 欄・メモ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ★ | イワサキセダカヘビ | Pareas iwasakii | snake_lizard | canopy shrub | slither | night | 3-11 | 600 |  |
| ★ | ヒャン | Sinomicrurus japonicus | snake_lizard | forest_floor under_stone | slither | both | 4-10 | 400 |  |
| ★ | アマミヤマシギ | Scolopax mira | bird | forest_floor meadow | walk | night | 一年中 | 360 |  |
| ★ | スッポン | Pelodiscus japonicus | turtle | stream pond | swim | both | 4-10 | 300 | 高さは 18 ドットまで |
|  | タカチホヘビ | Achalinus spinalis | snake_lizard | forest_floor under_stone | slither | night | 4-10 | 400 |  |
|  | イワサキワモンベニヘビ | Sinomicrurus iwasakii | snake_lizard | forest_floor under_stone | slither | both | 3-11 | 500 |  |
|  | タイワンアオヘビ | Ptyas major | snake_lizard | forest_floor meadow | slither | day | 3-11 | 900 |  |
|  | （なし） | Dopasia formosensis | snake_lizard | forest_floor meadow | slither | day | 3-11 | 500 |  |
|  | コグシカロテス | Bronchocela cristatella | snake_lizard | canopy trunk shrub | dash | day | 一年中 | 450 |  |
|  | イロカエカロテス | Calotes versicolor | snake_lizard | shrub trunk meadow | dash | day | 一年中 | 350 |  |
|  | バカエカロテス | Calotes bachae | snake_lizard | trunk canopy shrub | dash | day | 一年中 | 300 |  |
|  | カジカガエル | Buergeria buergeri | frog | stream rock | hop | both | 4-10 | 50 |  |
|  | リュウキュウカジカガエル | Buergeria japonica | frog | stream meadow | hop | night | 2-11 | 30 |  |
|  | アマミハナサキガエル | Odorrana amamiensis | frog | stream forest_floor | hop | night | 一年中 | 80 |  |
|  | オオヒキガエル | Rhinella marina | frog | meadow forest_floor | hop | night | 3-11 | 120 |  |
|  | アオサギ（基亜種） | Ardea cinerea cinerea | bird | stream shore | fly | both | 一年中 | 930 | `field_habitats: stream shore meadow` |
|  | ワシミミズク | Bubo bubo | bird | canopy forest_floor | fly | night | 一年中 | 660 |  |
|  | ヨーロッパコマドリ | Erithacus rubecula | bird | shrub forest_floor | fly | day | 一年中 | 140 |  |

## 水の中と水辺

|  | 和名 | 学名 | group | habitats | motion | activity | 月 | 長さ mm | 欄・メモ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ★ | サワガニ | Geothelphusa dehaani | crab | stream forest_floor | sidestep | both | 3-11 | 25 |  |
| ★ | ワカウツボ | Gymnothorax meleagris | fish | seabed | swim | both | 一年中 | 700 | iNaturalist の学名は `Gymnothorax eurostus`。`Gymnothorax meleagris` の写真は別種のハナビラウツボ |
| ★ | モヨウモンガラドオシ | Myrichthys maculosus | fish | seabed | swim | night | 一年中 | 500 | `tempo: none`。書かないと、幅 412 px 以下の画面に表示されない |
|  | カンモンハタ | Epinephelus merra | fish | seabed | swim | both | 一年中 | 250 |  |
|  | カムルチー | Channa argus | fish | stream pond | swim | both | 4-11 | 600 |  |
|  | タマギンポ | Praealticus bilineatus | fish | shore | swim | day | 一年中 | 90 | `field_habitats: shore seabed` |
|  | コノハミドリガイ | Elysia marginata | snail | seabed | crawl | day | 一年中 | 30 | `field_habitats: sea_sand`、幅 1440 px 以上の画面に表示されない |
|  | スベスベマンジュウガニ | Atergatis floridus | crab | seabed shore | sidestep | night | 一年中 | 50 | `field_habitats: sea_sand shore`。`conditions` の `time` に `morning`・`midday`・`afternoon` を 0 と書く（書かないと、昼に林の倒木の下で休む）。幅 1440 px 以上の画面に表示されない |
|  | トゲアシガニ | Percnon planissimum | crab | shore seabed | sidestep | both | 一年中 | 30 | `field_habitats: shore sea_sand`。`conditions` の `time` に `morning`・`midday`・`afternoon` を 1 と書く（書かないと、昼に林の倒木の下で休む）。幅 1440 px 以上の画面に表示されない |
|  | （なし） | Geothelphusa albogilva | crab | forest_floor stream | sidestep | night | 3-11 | 28 |  |

## 甲虫

|  | 和名 | 学名 | group | habitats | motion | activity | 月 | 長さ mm | 欄・メモ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ★ | キノコゴミムシ | Lioptera erotyloides | beetle | log trunk | walk | night | 5-9 | 13 |  |
| ★ | オオシロカミキリ | Olenecamptus cretaceus | beetle | trunk log | walk | night | 6-9 | 20 |  |
|  | ニセノコギリカミキリ | Prionus sejunctus | beetle | trunk forest_floor | walk | night | 7-9 | 35 |  |
|  | センチコガネ | Phelotrupes laevistriatus | beetle | forest_floor meadow | walk | day | 4-11 | 17 |  |
|  | オオシロオビゾウムシ | Cryptoderma fortunei | beetle | trunk shrub | walk | day | 6-9 | 13 |  |
|  | クヌギシギゾウムシ | Curculio robustus | beetle | canopy shrub | walk | day | 8-10 | 8 |  |
|  | ハギキノコゴミムシ | Coptodera subapicalis | beetle | log trunk | walk | night | 5-9 | 7 |  |
|  | アマミシロホシテントウ | Calvia parvinotata | beetle | shrub canopy | walk | day | 4-10 | 5 | 写真が少ない |

## チョウとガ

|  | 和名 | 学名 | group | habitats | motion | activity | 月 | 長さ mm | 欄・メモ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
|  | イシガケチョウ | Cyrestis thyodamas | butterfly | stream shrub sky | flutter | day | 3-11 | 50 |  |
|  | リュウキュウムラサキ | Hypolimnas bolina | butterfly | meadow shrub | flutter | day | 6-11 | 80 |  |
|  | ホリシャルリマダラ | Euploea tulliolus koxinga | butterfly | shrub sky | flutter | day | 4-11 | 65 |  |
|  | ホソバセセリ（台湾亜種） | Isoteinon lamprospilus formosanus | butterfly | meadow shrub | dart | day | 5-9 | 32 |  |
|  | モンクロシャチホコ | Phalera flavescens | butterfly | trunk canopy | flutter | night | 7-9 | 50 | `tempo: moth` |
|  | ツマキシャチホコ | Phalera assimilis | butterfly | trunk canopy | flutter | night | 6-8 | 60 | `tempo: moth`、ムクツマキシャチホコとどちらか 1 種 |
|  | ムクツマキシャチホコ | Phalera angustipennis | butterfly | trunk canopy | flutter | night | 6-8 | 60 | `tempo: moth`、ツマキシャチホコとどちらか 1 種 |
|  | ヨツボシホソバ | Lithosia quadra | butterfly | trunk forest_floor | flutter | night | 6-9 | 45 | `tempo: moth` |
|  | アオカレハ（台湾亜種） | Trabala vishnou guttata | butterfly | trunk canopy | flutter | night | 4-10 | 65 | `tempo: moth` |
|  | ツガカレハ | Dendrolimus superans | butterfly | trunk canopy | flutter | night | 7-9 | 70 | `tempo: moth` |
|  | （なし） | Arctioblepsis rubida | butterfly | trunk forest_floor | flutter | night | 4-10 | 50 | `tempo: moth` |
|  | （なし） | Paralebeda femorata mirabilis | butterfly | trunk canopy | flutter | night | 4-10 | 80 | `tempo: moth`、写真が少ない |

## ほかの昆虫

|  | 和名 | 学名 | group | habitats | motion | activity | 月 | 長さ mm | 欄・メモ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ★ | キマダラカメムシ | Erthesina fullo | cicada_bug | trunk | walk | day | 4-10 | 21 |  |
| ★ | タイワンオオコオロギ | Tarbinskiellus portentosus | grasshopper | meadow forest_floor | walk | night | 6-11 | 40 | `tempo: burrow` |
| ★ | オオユスリカ | Chironomus plumosus | fly | pond meadow | dart | both | 3-5,10,11 | 11 | 写真が少ない |
| ★ | ツマグロキンバエ | Rhinia obsoleta | fly | meadow shrub | dart | day | 5-12 | 7 | `refs` は `--sci 'Stomorhina obsoleta'` |
|  | エサキモンキツノカメムシ | Sastragala esakii | cicada_bug | shrub canopy | walk | day | 5-10 | 12 |  |
|  | セアカツノカメムシ | Acanthosoma denticaudum | cicada_bug | shrub canopy | walk | day | 5-10 | 16 |  |
|  | ヘリチャハゴロモ | Salurnis marginella | cicada_bug | shrub canopy | walk | day | 7-10 | 9 |  |
|  | マダラハネナガウンカ | Pamendanga matsumurae | cicada_bug | shrub | perch | day | 6-10 | 8 | 写真が少ない |
|  | シロズオオヨコバイ | Oniella honesta | cicada_bug | shrub | walk | day | 6-9 | 7 |  |
|  | オサヨコバイ | Tartessus ferrugineus | cicada_bug | shrub canopy | walk | day | 5-10 | 15 |  |
|  | リュウキュウアブラゼミ | Graptopsaltria bimaculata | cicada_bug | trunk | perch | day | 6-10 | 60 |  |
|  | クサヒバリ | Svistella bifasciata | grasshopper | shrub | walk | both | 8-11 | 8 |  |
|  | アマミモリバッタ | Traulia ornata amamiensis | grasshopper | shrub forest_floor | hop | day | 5-11 | 30 |  |
|  | （なし） | Phyllothelys werneri | mantis | canopy shrub | walk | night | 4-10 | 55 | `tempo: ambush` |
|  | ムモンホソアシナガバチ | Parapolybia crocea | bee | shrub canopy sky | dart | day | 4-10 | 15 |  |
|  | クロトゲアリ | Polyrhachis dives | bee | shrub canopy | walk | both | 一年中 | 6 |  |
|  | シオヤアブ | Promachus yesonicus | fly | meadow shrub | dart | day | 6-9 | 27 | `tempo: percher` |
|  | コウカアブ | Ptecticus japonicus | fly | meadow shrub | dart | day | 5-10 | 18 |  |
|  | （なし） | Teleopsis quadriguttata | fly | stream shrub | dart | day | 3-11 | 6 |  |

## 陸の貝・クモ・ヤスデなど

|  | 和名 | 学名 | group | habitats | motion | activity | 月 | 長さ mm | 欄・メモ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ★ | ヒラコウラベッコウガイ | Parmarion martensi | snail | meadow forest_floor | crawl | night | 3-11 | 40 |  |
| ★ | ノハラナメクジ | Deroceras reticulatum | snail | meadow forest_floor | crawl | night | 10-6 | 35 |  |
| ★ | クロヒメヤスデ | Karteroiulus niger | myriapod | forest_floor log | walk | night | 3-11 | 30 |  |
| ★ | ヤガタアリグモ | Myrmarachne elongata | spider | trunk shrub | walk | day | 5-10 | 7 |  |
| ★ | ギンボシザトウムシ | Pseudogagrella amamiana | spider | trunk log | walk | night | 5-11 | 5 |  |
| ★ | オオアカザトウムシ | Epedanellus tuberculatus | spider | trunk forest_floor | walk | night | 5-10 | 5 | 写真が少ない |
|  | トラマイマイ | Euhadra peliomphala nimbosa | snail | forest_floor shrub trunk | crawl | both | 4-11 | 45 | `refs` の写真は全部の亜種 |
|  | コハクオナジマイマイ | Bradybaena pellucida | snail | meadow shrub | crawl | both | 4-10 | 25 | 成貝は 7〜10 月。4〜6 月は幼貝（Nyumura & Asami 2015） |
|  | ベッコウマイマイ | Bekkochlamys perfragilis | snail | forest_floor shrub | crawl | night | 4-11 | 25 |  |
|  | チリメンマイマイ | Satsuma rugosa | snail | forest_floor | crawl | night | 4-11 | 30 | 写真が少ない |
|  | オオシマケマイマイ | Plectotropis kiusiuensis oshimana | snail | forest_floor rock | crawl | night | 4-11 | 25 | 写真が少ない |
|  | ヤマタニシ | Cyclophorus herklotsi | snail | forest_floor | crawl | night | 4-11 | 25 |  |
|  | オオシマヤマタニシ | Cyclophorus oshimanus | snail | forest_floor | crawl | night | 4-11 | 25 | 写真が少ない |
|  | ミナミヤスデ | Trigoniulus corallinus | myriapod | forest_floor log | walk | night | 4-11 | 50 |  |
|  | （なし） | Sinopoda exspectata | spider | trunk forest_floor | walk | night | 3-11 | 18 | `tempo: ambush`、写真が少ない |
|  | （なし） | Nesodillo arcangelii | other | forest_floor log | walk | night | 3-11 | 10 | 写真が少ない |

## 植物と菌

|  | 和名 | 学名 | group | habitats | motion | activity | 月 | 長さ mm | 欄・メモ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ★ | シロオニタケ | Amanita virgineoides | mushroom | forest_floor | sway | both | 7-10 | 150 | `field_habitats: forest_floor tree_root` |
| ★ | ノウタケ | Calvatia craniiformis | mushroom | forest_floor meadow | sway | both | 6-10 | 100 |  |
| ★ | ツノマタタケ | Dacrymyces spathularius | mushroom | log | sway | both | 5-10 | 15 | `refs` は `--sci 'Dacryopinax spathularia'` |
| ★ | オジギソウ | Mimosa pudica | flower | meadow | sway | both | 7-10 | 250 |  |
| ★ | ユウスゲ | Hemerocallis citrina var. vespertina | flower | meadow | sway | night | 7-9 | 1000 | 幅 412 px 以下の画面に表示されない |
| ★ | マイヅルソウ | Maianthemum dilatatum | flower | forest_floor | sway | both | 5-10 | 150 |  |
| ★ | ヒメゴショウ | Peperomia tetraphylla | flower | canopy rock | sway | both | 一年中 | 60 | 高さは 32 ドットまで |
| ★ | ツノギリソウ | Hemiboea bicornuta | flower | forest_floor rock | sway | both | 8-10 | 300 |  |
|  | ツルラン | Calanthe triplicata | flower | forest_floor | sway | both | 7-9 | 600 |  |
|  | ヤマジノホトトギス | Tricyrtis affinis | flower | forest_floor | sway | both | 8-10 | 400 |  |
|  | オオシロカラカサタケ | Chlorophyllum molybdites | mushroom | meadow | sway | both | 6-10 | 200 |  |
|  | フサヒメホウキタケ | Artomyces pyxidatus | mushroom | log | sway | both | 6-10 | 80 |  |
|  | ナラタケモドキ | Desarmillaria tabescens | mushroom | forest_floor log | sway | both | 7-10 | 80 | `field_habitats: tree_root forest_floor` |

## 配置できる画面が少ない種

|  | 和名 | 学名 | group | habitats | motion | activity | 月 | 長さ mm | 欄・メモ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
|  | コウボウムギ | Carex kobomugi | flower | sand | sway | both | 4-7 | 150 | `field_habitats: sand meadow`。`sand` のみでは、幅 1440 px 以上の画面のみに表示され、`field` の R9 が失敗する |
|  | ハマゴウ | Vitex rotundifolia | flower | sand | sway | both | 7-9 | 300 | `field_habitats: sand meadow`。`sand` のみでは、幅 1440 px 以上の画面のみに表示され、`field` の R9 が失敗する |
