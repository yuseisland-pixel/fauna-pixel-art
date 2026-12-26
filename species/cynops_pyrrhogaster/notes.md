# アカハライモリ Cynops pyrrhogaster

## 出典

| 項目 | 内容 | 出典 |
| --- | --- | --- |
| 体のサイズ | 全長 70〜140 mm（環境省 2026）。雄 80〜100 mm、雌 100〜130 mm（大隅河川国道事務所）、雄 99 mm、雌 113 mm ほど（京都府 2015）。全長と頭胴長の比は約 2:1（森脇 2017a） | 環境省 2026、大隅河川国道事務所、京都府 2015、森脇 2017a |
| 見分ける特徴 | 背は黒褐色、腹は赤に黒い斑。皮膚は顆粒状で、耳腺が目の後ろから伸びる。前足は 4 本指、後ろ足は 5 本指。尾は極度に側扁する。雄は尾が短く、上下に幅が広い。尾の先は急に細り、糸状になる。繁殖期の雄は、尾・頸・体側に青白色か薄紫の婚姻色が出る。総排出口の周りもふくらむ。雄は、背と腹にそれぞれ 1 対の線状の隆起がある。雌の尾は幅が狭く、先へ少しずつ細くなる | 環境省 2026、WEB両爬図鑑 |
| 腹の模様 | 黒い斑の形は個体で違う。写真では、赤い地に離れた丸い斑が並ぶ個体（<https://www.inaturalist.org/observations/236316298>）、赤と黒が入り組む個体（<https://www.inaturalist.org/observations/166237374>）、不規則な黒い斑が並ぶ個体（<https://www.inaturalist.org/observations/804568>）がいる | 東京都 2023 |
| 似た種との違い | シリケンイモリの尾は頭胴長より長く、アカハライモリより細い。腹は朱色から橙色か黄色。オキナワシリケンイモリは、ほぼ半数の背に黄白色の地衣類のような斑があり、雄に白い婚姻色が出ない。アマミシリケンイモリは、背の側部に朱色から黄色の途切れた線をもつことが多い。トウキョウサンショウウオは暗褐色で、体側と腹に青白い点が密にある個体が多い | 環境省 2026、WEB両爬図鑑、東京都 2023 |
| 出現する月 | 東京都の池では 3〜11 月に活動する。島根県の陸上では、3 月中旬・下旬に少数が現れ、11 月に減って下旬まで見つかる。水田では 5 月上旬〜6 月上旬が盛期 | Kusano & Nakagawa 2024、森脇 2019、森脇 2017a |
| 冬の過ごし方 | 冬眠は陸でも水中でもする（WEB両爬図鑑）。成体は、安定した池などでは年中水中で見られる（東京都 2023）。福島県のため池で標識した個体は、12〜3 月に水中で確認され、陸上では探知されなかった（三瓶・守山 2024） | WEB両爬図鑑、東京都 2023、三瓶・守山 2024 |
| 活動する時間帯 | 半自然の条件では、春から初夏は主に昼、夏から秋は主に夜に動く。5〜6 月の水田では、早朝・夕方・夜に多く、曇りと雨の日は昼も多い | Nagai & Oishi 1998、森脇 2016 |
| 生息地 | 低地から山地の水田・池・渓流・溝（環境省 2026）。小川や農業用水路など流れの緩い流水から、池沼・湿地・水田まで（埼玉県 2018） | 環境省 2026、埼玉県 2018 |
| 天気・気温への反応 | 晴れた日は、8〜17 時に見つかる数が早朝の 1〜2 割に減る。水草・木片・藁くずの下に入る、泥に潜る、畦へ上がる行動が見られた。曇りと雨の日は減らない（森脇 2016）。陸では、落ち葉・枯れ草・枯れ枝・庭石の下、石垣の隙間、草木の根元でよく見つかる（森脇 2017b）。水温が高い夜ほど多く活動する（Kusano & Nakagawa 2024） | 森脇 2016、森脇 2017b、Kusano & Nakagawa 2024 |
| 泳ぎ方 | 有尾類は、四肢を体に押し付けて、胴と尾を左右にうねらせて泳ぐ（Omura et al. 2015）。アカハライモリの写真でも、前脚と後ろ脚を体に沿わせ、尾を S 字に曲げている（<https://www.inaturalist.org/observations/304746398>、<https://www.inaturalist.org/observations/1821791>） | Omura et al. 2015 |

- `habitats` の主な場所は池。`pond` には泳ぐ種が配置されないので、フィールドでは `stream` に出る。流れの緩い川も実際の生息地なので、`field_habitats` は書いていない。
- 冬は、水中での越冬を個体ごとに確かめた記録があるので、隠れ場所に入る `hidden` ではなく、水中で見える `rest` にした。
- 7〜10 月の朝から夕方は、主に夜に動く時期なので `rest` にした。
- 晴れた昼と夕方に隠れる規則は 5〜11 月のみに書いた。根拠の森脇 2016 は 5 月上旬〜6 月中旬の調査で、3・4 月の値がない。春は主に昼に動き（Nagai & Oishi 1998）、4 月上旬は雄の夜の活動が急に減る（Kusano & Nakagawa 2024）ので、3・4 月は晴れた昼も活動にした。7 月からは、主に夜に動く夏と秋なので、同じ規則にした。隠れ場所は、森脇 2016 と森脇 2017b の場所に合わせて `litter`・`stone`・`log`・`root` にした。
- 写真の水中の個体は、多くが水底か水草に脚をつけている（<https://www.inaturalist.org/observations/376440553>、<https://www.inaturalist.org/observations/331411034>、<https://www.inaturalist.org/observations/374154987>、<https://www.inaturalist.org/observations/227387856>）。水の最下行で休むように、`tempo` を `bottom` にした。
- 水温 8℃ の早朝にも、前夜の 15℃ のときと同じ数が見つかっている（森脇 2016）。寒さで減る根拠がないので、`temp` への反応は書いていない。

出典の一覧:

- 環境省 2026『第 5 次レッドデータブック』アカハライモリ（富永篤・松井正文） <https://www.env.go.jp/nature/kisho/5th-rl-2026/AM0067_RDB5th.pdf>、オキナワシリケンイモリ（富永篤・松井正文） <https://www.env.go.jp/nature/kisho/5th-rl-2026/AM0030_RDB5th.pdf>、アマミシリケンイモリ（富永篤・松井正文） <https://www.env.go.jp/nature/kisho/5th-rl-2026/AM0066_RDB5th.pdf>
- 東京都環境局 2023『東京都レッドデータブック 2023（本土部）』両生類（福山欣司・草野保） <https://www.kankyo.metro.tokyo.lg.jp/documents/d/kankyo/red_data_book-400100a20230424184941875-files-15>
- 埼玉県 2018『埼玉県レッドデータブック 動物編』両生類 <https://www.pref.saitama.lg.jp/documents/129694/13reddatabook-ryouseirui.pdf>
- 京都府 2015『京都府レッドデータブック 2015』アカハライモリ（田辺真吾） <https://www.pref.kyoto.jp/kankyo/rdb/bio/db/amp0008.html>
- 国土交通省 大隅河川国道事務所「肝属川の両生類」 <https://www.qsr.mlit.go.jp/osumi/kimotsukigawa/amphibian.html>
- WEB両爬図鑑「アカハライモリ」 <https://herpetology.raindrop.jp/cynops_pyrrhogaster>、「オキナワシリケンイモリ」 <https://herpetology.raindrop.jp/cynops_ensicauda_popei>
- 森脇晋平 2016 島根県立三瓶自然館研究報告 14: 31–35 <https://www.nature-sanbe.jp/sahimel/wp-content/uploads/2020/04/2016_05.pdf>
- 森脇晋平 2017a 島根県立三瓶自然館研究報告 15: 67–69 <https://www.nature-sanbe.jp/sahimel/wp-content/uploads/2020/04/2017_09.pdf>
- 森脇晋平 2017b 島根県立三瓶自然館研究報告 15: 71–75 <https://www.nature-sanbe.jp/sahimel/wp-content/uploads/2020/04/2017_10.pdf>
- 森脇晋平 2019 島根県立三瓶自然館研究報告 17: 29–32 <https://www.nature-sanbe.jp/sahimel/wp-content/uploads/2020/04/2019_04.pdf>
- 三瓶大亮・守山拓弥 2024 農業農村工学会大会講演会講演要旨 3-42 <https://soil.en.a.u-tokyo.ac.jp/jsidre/search/PDFs/24/%5B3-42%5D.pdf>
- Akiyama S, Iwao Y, Miura I 2011. Zoological Science 28: 758–763（要旨） <https://doi.org/10.2108/zsj.28.758>
- Kusano T, Nakagawa T 2024. Current Herpetology 43: 55–67（要旨） <https://www.jstage.jst.go.jp/article/hsj/43/1/43_23-011/_article/-char/en>
- Nagai K, Oishi T 1998. International Journal of Biometeorology 41: 105–112（要旨） <https://cir.nii.ac.jp/crid/1360583948546536448>
- Omura A et al. 2015. Acta Zoologica 96: 225–235 <https://pmc.ncbi.nlm.nih.gov/articles/PMC4402012/>

## 絵

- 描いた姿: 水底に立つ成体の雄。シリケンイモリとの違いが尾に出るので、雄を選んだ。婚姻色は、求愛する 4〜7 月と秋（環境省 2026）、9〜10 月（Akiyama et al. 2011）に出る。求愛の記録がない 8 月にも同じ絵を使用するので、色を薄くした。
- 測った写真の観察の URL:
  - 真横の全身: 雄 <https://www.inaturalist.org/observations/78365188>、<https://www.inaturalist.org/observations/361065624>。雌と見られる個体 <https://www.inaturalist.org/observations/166237374>
  - 少し上から見た全身: 雄 <https://www.inaturalist.org/observations/351369377>、<https://www.inaturalist.org/observations/368495632>、<https://www.inaturalist.org/observations/227387856>、<https://www.inaturalist.org/observations/376440553>。性別が分からない個体 <https://www.inaturalist.org/observations/360844281>、<https://www.inaturalist.org/observations/331411034>
  - 泳ぐ姿と漂う姿: <https://www.inaturalist.org/observations/1821791>、<https://www.inaturalist.org/observations/304746398>、<https://www.inaturalist.org/observations/362283005>
  - 休む姿: <https://www.inaturalist.org/observations/376007079>、<https://www.inaturalist.org/observations/348264035>
  - 虹彩: <https://www.inaturalist.org/observations/416396468>、<https://www.inaturalist.org/observations/139707546>
  - 婚姻色: <https://www.inaturalist.org/observations/11462259>、<https://www.inaturalist.org/observations/227387856>、<https://www.inaturalist.org/observations/371595887>
- 測った比: 頭胴長（吻の先から、総排出口の後ろの切れ込みまで）に対する値。絵の頭胴長は 26 ドット。

  | 部位 | 写真 | 絵 |
  | --- | --- | --- |
  | 頭の長さ（吻の先から耳腺の後ろまで） | 0.26〜0.35 | 0.31 |
  | 目の所の頭の高さ | 0.10〜0.17 | 0.15 |
  | 吻の先から目の中心まで | 0.07〜0.13 | 0.12 |
  | 目の直径 | 0.04〜0.06 | 横 0.08・縦 0.04 |
  | 体高 | 0.18〜0.25 | 0.23 |
  | 耳腺のすぐ後ろの首の高さ。体高に対する値 | 0.73〜0.85 | 0.83 |
  | 立った姿の、腹の下の縁から足の下まで。真横の写真のみ | 0.07〜0.11 | 0.08 |
  | 尾の長さ（雄） | 0.57〜0.83 | 0.77 |
  | 尾の付け根の高さ・最大の高さ（雄） | 0.10〜0.14・0.13〜0.15 | 0.12・0.15 |
  | 後ろ脚の付け根から最も長い指先まで。絵は泳ぐ姿 | 0.28〜0.40 | 0.34 |

- 脚は横へ張り出すので、真横から見ると実際の長さより短く見える。斜め上から写した写真では、足が腹の下の縁より 4〜9 ドット分下に見える（<https://www.inaturalist.org/observations/227387856>、<https://www.inaturalist.org/observations/376440553>）が、真横の写真では 2〜3 ドット分なので、待機の絵は 2 ドットにした。
- 描いた特徴: 粒状の黒褐色の背と、背の横の隆起の下の暗い線。頭から胴へくびれない太い首、耳腺のふくらみとその後ろの切れ込み。赤い腹と不規則な黒い斑、のどと尾の下の縁の赤。胴からなだらかに続き、中ほどで幅が広く、先で急に細る雄の尾。尾と頸の薄紫の婚姻色。総排出口のふくらみ。長辺は、腹の斑と尾の婚姻色を描くために、目安の 42.5 ドットより 3.5 ドット長くした。体は、腹の赤が 2 行見えるように、わずかに傾けた。目は、瞳と虹彩を 1 ドットずつにしたので実物より大きい。奥の脚は、腹の下からのぞく足先のみを暗い色で描いた（奥の前足が見える真横の写真 <https://www.inaturalist.org/observations/166237374>）。
- 補完した部分: 泳ぐ姿の尾の波。真横から連続して写した写真がないので、尾を S 字に曲げた真上の写真と、うねりが体の後ろへ進む泳ぎ方（Omura et al. 2015）から描いた。左右の振れは、体を傾けて見た向きなので、上下のずれとして描いた。休む姿は、腹を地面や枝に付けて脚をたたんだ写真から、胴を水底まで下げた形にした。
- 省略した特徴: 足の指の数（真横から見ると重なり、1 本が 1 ドットより細い）、背の正中の隆起、体側の婚姻色、背の細かい粒。粒は、背の上の縁と体側の明るさの違うドットのみで表した。
- パレットとエンジンへの要望: 腹の赤は写真では `#b43e23` に近い。`red_3` は暗く `red_4` は橙色に近いので、間の鮮やかな赤があるとよい。`tempo` が `bottom` の種は、水の区画の最下行にいても、川底の凹凸の分だけ足の下が 1〜3 ドット空く。足を川底の表面に合わせられるとよい。
