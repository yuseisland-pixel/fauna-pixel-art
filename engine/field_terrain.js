/*
 * フィールドの地形。横から見た生態断面図を生き物と同じ 1 ドットで描き、生き物を配置する区画の雛形も生成する。
 * 読む順は tools/lib/payload.py の FIELD_SCRIPTS。使い方は field.js の先頭に書いた。
 *
 * - 区画は左から海・浜・磯・草地・池・林縁・川・林。幅が足りないときの組み方は LAYOUTS。
 * - 地形はタイルを使用せず、列ごとに地表・水面・地層の境を算出して 1 ドットずつ塗る。
 * - 条件から読むのは month・night・time・weather・ground・moonSky。moonSky がなければ月を描かない。
 * - time・weather・ground は地物と区画を変えない。地物を描いた後に、画素に塗った色の名前のみを変える。
 *
 *   var t = FieldTerrain.build({ width: W, conditions: cond, tail: 19, band: null, scene: {...}, frame: true, sky: 0 });
 *   FieldTerrain.paint(canvas, t, dpx); FieldTerrain.paintFg(canvas, t, dpx); FieldTerrain.animate(canvas, t, dpx, tick);
 *   FieldTerrain.particles(canvas, t, dpx, tick);   // t.look.fx.drops がなければ canvas を空にする
 *   FieldTerrain.moonTo(t, moonSky);                 // 月のみを移動する。画素が変われば true を返し、呼ぶ側が paint し直す
 */
(function (root) {
    'use strict';

    // ───────── 補助関数 ─────────

    function hash(a, b) {
        var h = (a * 374761393 + b * 668265263) | 0;
        h = (h ^ (h >>> 13)) * 1274126177;
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }
    function cell(x, y, seed) {
        return hash(x, y * 131 + seed);
    }
    function vnoise(seed, x, period) {
        var t = x / period;
        var i = Math.floor(t);
        var f = t - i;
        var u = f * f * (3 - 2 * f);
        var a = hash(i, seed * 7919);
        var b = hash(i + 1, seed * 7919);
        return a + (b - a) * u;
    }
    function noise2(seed, x, y, period) {
        var tx = x / period;
        var ty = y / period;
        var ix = Math.floor(tx);
        var iy = Math.floor(ty);
        var fx = tx - ix;
        var fy = ty - iy;
        fx = fx * fx * (3 - 2 * fx);
        fy = fy * fy * (3 - 2 * fy);
        var h = function (i, j) {
            return hash(i * 92821 + seed, j * 68917 + seed * 31);
        };
        var a = h(ix, iy) + (h(ix + 1, iy) - h(ix, iy)) * fx;
        var b = h(ix, iy + 1) + (h(ix + 1, iy + 1) - h(ix, iy + 1)) * fx;
        return a + (b - a) * fy;
    }
    function clamp(v, a, b) {
        return v < a ? a : v > b ? b : v;
    }
    function lerp(a, b, t) {
        return a + (b - a) * t;
    }
    function smooth(t) {
        return t * t * (3 - 2 * t);
    }
    function pick(list, r) {
        return list[Math.min(list.length - 1, Math.floor(r * list.length))];
    }
    // v を n で割った余り。v が負でも 0 以上 n 未満にする
    function wrap(v, n) {
        return ((v % n) + n) % n;
    }

    // ───────── 色と光 ─────────
    var Colors = root.FieldColors;
    var lookOf = Colors.look;
    var colorOf = Colors.colorOf;
    var rgb = Colors.rgb;
    function skyish(k) {
        return k === 'sky' || /^glow_/.test(k || '');
    }
    // 月を描いてよい画素
    function moonOpen(k) {
        return k === 'sky' || k === 'star' || k === 'star_d' || /^glow_/.test(k || '');
    }
    var SKY_LAYER = /^(sky|cloud|deck|star|moon|glow_|sun)/;
    function isSkyLayer(k) {
        return !k || SKY_LAYER.test(k);
    }

    // ───────── 季節 ─────────
    function seasonOf(month) {
        if (month >= 3 && month <= 4) return 'spring';
        if (month >= 5 && month <= 9) return 'summer';
        if (month === 10 || month === 11) return 'autumn';
        return 'winter';
    }
    // 月ごとの見た目。気象庁が東京で観測した植物季節の平年日に合わせた
    // leaf が turn なら葉のうち turn の割合が色づき、fall なら色づいた葉が turn の割合で残る。dry は枯れ色にする草の割合、
    // litter は林床に積もる落ち葉の厚さで単位はドット。herb の dry は枯れた株。gust は風の日に舞う色で、ない月は舞わない
    var MONTHS = {
        1: { leaf: 'bare', dry: 0.7, litter: 7, flowers: [], herb: 'dry', susuki: true },
        2: { leaf: 'buds', dry: 0.6, litter: 7, flowers: [], herb: 'dry', susuki: true },
        3: { leaf: 'sprout', shrubFl: 'fl_p', dry: 0.3, fresh: true, litter: 5, flowers: ['fl_w', 'fl_p'], herb: ['fl_w', 'fl_p'], gust: ['fl_p', 'fl_w'] },
        4: { leaf: 'young', dry: 0, litter: 4, flowers: ['fl_w', 'fl_p'], herb: ['fl_w', 'fl_p'], gust: ['fl_p', 'fl_w', 'leaf_1'] },
        5: { leaf: 'green', dry: 0, litter: 4, flowers: ['fl_y', 'fl_v'], herb: ['fl_y', 'fl_v'], gust: ['cano_1', 'cano_0'] },
        6: { leaf: 'green', shrubFl: 'fl_w', dry: 0, litter: 3, flowers: ['fl_y', 'fl_v'], herb: ['fl_y', 'fl_v'], gust: ['cano_1', 'cano_0'] },
        7: { leaf: 'green', dry: 0, litter: 3, flowers: ['fl_y', 'fl_v'], herb: ['fl_y', 'fl_v'], gust: ['cano_1', 'cano_2'] },
        8: { leaf: 'green', dry: 0, litter: 3, flowers: ['fl_y', 'fl_v'], herb: ['fl_y', 'fl_v'], gust: ['cano_1', 'cano_2'] },
        9: { leaf: 'green', dry: 0, litter: 3, flowers: ['fl_v'], herb: ['fl_v'], susuki: true, gust: ['cano_1', 'dry_0'] },
        10: { leaf: 'turn', turn: 0.15, dry: 0.2, litter: 4, flowers: [], herb: ['fl_v'], susuki: true, gust: ['leaf_3', 'leaf_5', 'cano_1'] },
        11: { leaf: 'turn', turn: 0.6, dry: 0.5, litter: 6, flowers: [], herb: 'dry', susuki: true, gust: ['leaf_4', 'leaf_5', 'leaf_3'] },
        12: { leaf: 'fall', turn: 0.3, dry: 0.7, litter: 8, flowers: [], herb: 'dry', susuki: true, gust: ['leaf_4', 'leaf_2', 'leaf_5'] },
    };
    function monthLook(t) {
        return MONTHS[t.month] || MONTHS[1];
    }
    // 落葉樹に茂った葉がない月。枝は bareCrown と bareShrub が描き、sprout と fall はその上に葉を少し重ねる
    function leafless(t) {
        var l = monthLook(t).leaf;
        return l === 'bare' || l === 'buds' || l === 'sprout' || l === 'fall';
    }
    var LEAVES = {
        spring: ['leaf_1', 'leaf_2', 'leaf_0', 'leaf_1', 'leaf_3', 'leaf_2'],
        summer: ['leaf_1', 'leaf_2', 'leaf_0', 'leaf_1', 'leaf_2', 'grass_2'],
        autumn: ['leaf_3', 'leaf_4', 'leaf_5', 'leaf_1', 'leaf_4', 'leaf_0', 'leaf_2', 'leaf_3'],
        winter: ['leaf_1', 'leaf_2', 'leaf_0', 'leaf_0', 'leaf_2', 'leaf_1', 'leaf_3'],
    };
    var YOUNG = { cano_4: 'cano_3', cano_3: 'cano_2', cano_2: 'cano_1', cano_1: 'cano_0', cano_0: 'cano_0' };
    var TURNED = { cano_4: 'leaf_2', cano_3: 'leaf_4', cano_2: 'leaf_3', cano_1: 'leaf_5', cano_0: 'dry_0' };
    // noise2 が返す値の十分位。分布が真ん中に寄るので表で保持する。share(p) は割合 p の画素が下に入る閾値を返す
    var NOISE_Q = [0, 0.21, 0.3, 0.37, 0.435, 0.5, 0.565, 0.63, 0.7, 0.785, 1];
    function share(p) {
        var i = clamp(p, 0, 1) * 10;
        var k = Math.min(9, Math.floor(i));
        return lerp(NOISE_Q[k], NOISE_Q[k + 1], i - k);
    }
    // 落葉樹の葉を塗る色の名前。null ならその画素に葉はない。色づきは粗い斑、若葉と残った葉は細かい房にする
    function decidKey(t, k, x, y) {
        var ml = monthLook(t);
        switch (ml.leaf) {
            case 'green':
                return k;
            case 'young':
                return YOUNG[k] || k;
            case 'sprout':
                return noise2(75, x, y, 3) < share(0.3) ? YOUNG[k] || k : null;
            case 'turn':
                return noise2(71, x, y, 7) < share(ml.turn) ? TURNED[k] || k : k;
            case 'fall':
                return noise2(75, x, y, 3) < share(ml.turn) ? TURNED[k] || k : null;
            default:
                return null;
        }
    }
    // スダジイやタブノキの照葉樹林は冬も緑。4〜5 月は新しい葉が明るい黄緑の斑になる
    function everKey(t, k, x, y) {
        if (t.month === 4 || t.month === 5) {
            if (noise2(73, x, y, 6) > 0.6) return { cano_4: 'cano_3', cano_3: 'cano_1', cano_2: 'cano_0', cano_1: 'grass_0', cano_0: 'grass_0' }[k] || k;
        }
        return k;
    }
    // 草の色。列のうち dry の割合を枯れ色にし、fresh の月は 1 段明るい緑にする
    function grassKey(t, k, x) {
        var ml = monthLook(t);
        var dry = { grass_0: 'dry_0', grass_1: 'dry_1', grass_2: 'dry_2', grass_3: 'dry_2' };
        if (hash(x, 977) < ml.dry) return dry[k] || k;
        if (ml.fresh) return { grass_3: 'grass_2', grass_2: 'grass_1', grass_1: 'grass_0' }[k] || k;
        return k;
    }

    // ───────── 格子: 1 マスが 1 ドットで、中身は色の名前 ─────────
    function Grid(w, h) {
        this.w = w;
        this.h = h;
        this.k = new Array(w * h);
    }
    Grid.prototype.set = function (x, y, key) {
        x = Math.round(x);
        y = Math.round(y);
        if (x < 0 || y < 0 || x >= this.w || y >= this.h || !key) return;
        this.k[y * this.w + x] = key;
    };
    Grid.prototype.get = function (x, y) {
        if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
        return this.k[y * this.w + x] || null;
    };

    // ───────── 区画の幅を割り振る: 好みの幅から始め、足りなければ縮め、余れば広げる ─────────
    function allocate(total, segs) {
        // build は最小幅の和より狭い世界も組む。区画が右端からはみ出さないように、最小幅の比で縮める
        var least = segs.reduce(function (a, s) {
            return a + s.min;
        }, 0);
        if (least > total) {
            var left = total;
            return segs.map(function (s, k) {
                var v = k === segs.length - 1 ? left : Math.floor((s.min * total) / least);
                left -= v;
                return v;
            });
        }
        var sizes = segs.map(function (s) {
            return s.pref;
        });
        var sum = function () {
            return sizes.reduce(function (a, v) {
                return a + v;
            }, 0);
        };
        var guard = 6000;
        var at = 0;
        while (sum() > total && guard--) {
            var can = [];
            segs.forEach(function (s, k) {
                if (sizes[k] > s.min) can.push(k);
            });
            if (!can.length) break;
            can.sort(function (a, b) {
                return sizes[b] / segs[b].pref - sizes[a] / segs[a].pref;
            });
            sizes[can[at % Math.min(2, can.length)]]--;
            at++;
        }
        guard = 6000;
        var turn = 0;
        while (sum() < total && guard--) {
            var grow = [];
            segs.forEach(function (s, k) {
                if (sizes[k] < s.max) grow.push(k);
            });
            if (!grow.length) {
                sizes[sizes.length - 1]++;
                continue;
            }
            grow.sort(function (a, b) {
                return sizes[a] / segs[a].pref - sizes[b] / segs[b].pref;
            });
            sizes[grow[turn % Math.min(2, grow.length)]]++;
            turn++;
        }
        return sizes;
    }

    // 区画の幅で、単位はドット。海は中層の魚と海底の魚が互いに重ならずに泳げ、体長 48 ドットのヨスジフエダイが体長の半分を超えて
    // 移動できる幅。浜はツメタガイが濡れた砂を這える幅。磯は潮だまりと棚が入る幅。草地は低木と、その左でカエルが跳べる地面が入る幅。
    // 川は淵にサケが入る幅。min・pref・max は PC の段で使用する幅で、ほかの mode も max を使用する。least は mode ごとの最小幅。
    // narrowPref はスマホの段で使用する好みの幅
    var SEG = {
        sea: { min: 72, pref: 90, max: 220, least: { tight: 59, narrow1: 58, narrow: 58 } },
        beach: { min: 48, pref: 58, max: 76, least: { narrow: 30 } },
        iso: { min: 72, pref: 96, max: 140, least: { tight: 76, narrow1: 44, narrow: 44 }, narrowPref: 50 },
        meadow: { min: 92, pref: 104, max: 240, least: { tight: 82, narrow1: 76, narrow: 72 }, narrowPref: 86 },
        pond: { min: 44, pref: 46, max: 100, least: { tight: 44, narrow: 42 } },
        edge: { min: 40, pref: 60, max: 110, least: { narrow: 30 } },
        stream: { min: 94, pref: 97, max: 150, least: { tight: 91, narrow1: 88, narrow: 88 } },
        forest: { min: 168, pref: 207, max: 560, least: { tight: 127, narrow1: 102, narrow: 96 } },
    };
    // mode ごとに SEG の pref に掛けて好みの幅を算出する倍率。表にない mode '' は PC の段で、SEG の幅をそのまま使用する
    var PREF_SCALE = { tight: 0.85, narrow1: 0.75, narrow: 0.7 };
    // 下のコメントに書いた種の絵に合わせて設定した数。単位はドット。大型の種を追加したら、ここの値を見直す
    var ROOM = {
        // 磯の潮だまり: ナベカ 38×11 が底の上を移れる幅 minW〜maxW と深さ d。幅 shelf 以上の棚にのみ掘る
        tidePool: { shelf: 61, minW: 54, maxW: 60, d: 16 },
        // 川の淵: サケ 58×19 が体ごと入る幅 w と深さ d。dNarrow は 2 段に積む世界での深さ
        streamPool: { w: 64, d: 24, dNarrow: 22 },
        // 草地で低木の左に確保する地面: ニホンアマガエルが跳べる長さ
        meadowHop: 46,
        // 花の株より右に確保する地面: トウキョウダルマガエルが跳べる長さ
        herbHop: 63,
        // 草の先にある止まり場どうしの間隔: 翅を開いたチョウ 2 匹が、隣り合う草の先で重ならない
        perchGap: 22,
        // 林床で大型の種が移動できる長さ。林床にこの長さが取れなければ倒木を配置しない
        floorRun: 80,
        // 川岸の岩にある止まり場から幹まで: 右を向いたカワセミの嘴が幹に届かない。嘴は接地点から 20。tight の段は rockToTrunkTight
        rockToTrunk: 24,
        rockToTrunkTight: 14,
        // 岩に止まった鳥の体と、幹の左縁を登る生き物の体が届く近さ。どちらも横に 20 前後
        trunkEdgeNear: 44,
        // 大木の枝が最短でとる長さ。leftNarrow は 2 段の世界で左に描く枝で、タイワンアオハブの体が乗る長さ。low は 1 段の世界にのみ描く 3 本目
        branch: { left: 40, leftNarrow: 44, right: 42, low: 30 },
        // 海の空 sea-air: 両向きに収まる幅が 59 のウミネコと 55 のソリハシセイタカシギが、横へ 28 列以上移動できる幅
        seaAir: 86,
        // 幹と低木で、歩く種が移動できる長さ。体が場所に収まる接地点のみを数えるので、field_plan.js の MIN_RUN より短くする
        run: 8,
    };

    // 段の組み方。世界の幅が from 以上の最初の行を使用し、names が 2 つあれば 2 段に積む。mode は segFor が幅を算出する方式。
    // 幅が足りなければ林縁・浜・池の順に除外し、それでも足りなければ上が海辺から池、下が川と林の 2 段に積む。
    // PC で使用する幅 640 ドットでは浜を含めず、海・潮だまり・草地・林を広げる
    var LAYOUTS = [
        { from: 760, mode: '', names: [['sea', 'beach', 'iso', 'meadow', 'pond', 'edge', 'stream', 'forest']] },
        { from: 700, mode: '', names: [['sea', 'beach', 'iso', 'meadow', 'pond', 'stream', 'forest']] },
        { from: 600, mode: '', names: [['sea', 'iso', 'meadow', 'pond', 'stream', 'forest']] },
        { from: 480, mode: 'tight', names: [['sea', 'iso', 'meadow', 'pond', 'stream', 'forest']] },
        { from: 370, mode: 'narrow1', names: [['sea', 'iso', 'meadow', 'stream', 'forest']] },
        { from: 330, mode: 'narrow', names: [['sea', 'beach', 'iso', 'meadow', 'pond'], ['edge', 'stream', 'forest']] },
        { from: 300, mode: 'narrow', names: [['sea', 'beach', 'iso', 'meadow', 'pond'], ['stream', 'forest']] },
        { from: 220, mode: 'narrow', names: [['sea', 'iso', 'meadow', 'pond'], ['stream', 'forest']] },
        { from: 0, mode: 'narrow', names: [['sea', 'iso', 'meadow'], ['stream', 'forest']] },
    ];
    // h は段の高さ、G は段の上端から陸の地表までの行数。1 段の 160 は地下の何もない土を詰めた高さ
    var ONE_BAND = { h: 160, G: 100 };
    var TWO_BANDS = [
        { h: 124, G: 66 },
        { h: 132, G: 80 },
    ];

    // 世界の幅 W に合う段ごとの { names, h, G, big, mode } を返す。big は 1 段の世界。bands が 'one' なら、2 段に積む幅でも積まずに
    // 上と下の段を 1 段の候補として返し、band に build へ渡す段の番号を設定する。どちらを表示するかは field_plan.js が選択する。候補の高さは
    // 同じにし、低い段は上に空の行を追加する。条件で候補が変わっても、フィールドとその下にある要素の高さが変わらないようにするため
    function bandSpecs(W, bands) {
        var L = LAYOUTS[LAYOUTS.length - 1];
        for (var i = 0; i < LAYOUTS.length; i++) {
            if (W >= LAYOUTS[i].from) {
                L = LAYOUTS[i];
                break;
            }
        }
        if (L.names.length === 1) return [{ names: L.names[0].slice(), h: ONE_BAND.h, G: ONE_BAND.G, big: true, mode: L.mode }];
        var two = L.names.map(function (names, k) {
            return { names: names.slice(), h: TWO_BANDS[k].h, G: TWO_BANDS[k].G, big: false, mode: L.mode };
        });
        if (bands === 'one') {
            var hMax = Math.max(two[0].h, two[1].h);
            two.forEach(function (sp, i) {
                sp.band = i;
                sp.G += hMax - sp.h;
                sp.h = hMax;
            });
        }
        return two;
    }
    function segFor(name, mode) {
        var s = SEG[name];
        if (!PREF_SCALE[mode]) return { min: s.min, pref: s.pref, max: s.max };
        var min = s.least[mode];
        // スマホの段は余った幅を草地へ先に回し、低木の左にカエルが跳べる地面を確保する
        var pref = (mode === 'narrow' && s.narrowPref) || Math.max(min, Math.round(s.pref * PREF_SCALE[mode]));
        return { min: min, pref: pref, max: s.max };
    }

    // ───────── 組み立て ─────────

    function Band(o) {
        this.index = o.index;
        this.y = o.y; // 上の枠線を引く行
        this.h = o.h;
        this.big = o.big;
        this.names = o.names; // 区画の名前。左から順
        this.mode = o.mode; // segFor が区画の幅を算出する方式
        this.bottom = o.y + o.h - 1; // 下の枠線を引く行
        // 空を塗る最初の行。枠線を描かない世界では枠線の行か、上に追加した空の行があればその先頭
        this.skyTop = o.skyTop != null ? o.skyTop : o.y + 1;
        this.framed = o.framed !== false;
        this.G = o.y + o.G; // 陸の地表にする基準の行
        this.WL = this.G + 12; // 海の水面。草地はその上の段丘で、あいだは崖
        this.PL = this.G + 6; // 池の水面
        this.SL = this.G + 9; // 川の水面
        this.secs = [];
        this.top = []; // 列ごとの地表。いちばん上の固い行
        this.wat = []; // 列ごとの水面。なければ -1
        this.kind = []; // 列ごとの区画の名前
        this.skyX0 = null; // 空の区画を始める列。網のある日は FEAT.meadow が網の右端を書く
    }

    function monthOf(cond) {
        var m = Number(cond && cond.month);
        return m >= 1 && m <= 12 ? m | 0 : new Date().getMonth() + 1;
    }

    // 世界を組む。prepare が地物までを描き、finish が空洞・枠・光・天気・月を描く
    function build(opts) {
        return finish(prepare(opts), opts.scene);
    }
    // 地物までを描いた世界を返す。空洞を掘れる場所 restSites は、ここで決定する。field_plan.js は、これを読んで隠れ場所で休む種を選択し、
    // 同じ世界を finish に渡して仕上げる。空洞は scene.rests によるので、ここでは掘らない
    function prepare(opts) {
        var W = Math.max(120, opts.width | 0);
        var cond = opts.conditions || {};
        var month = monthOf(cond);
        // 下の枠線より下にある余白のドット数。ラベルを表示できる所で、field.js は 2 段に積んだときの下の段と下の行をここへ重ねる。
        // 変えると世界のサイズと、生き物とラベルの位置が変わる
        var tail = Math.max(12, opts.tail | 0);
        var cand = opts.bands === 'one' && opts.band != null;
        var specs = bandSpecs(W, cand ? 'one' : null);
        // frame が false なら枠線を描かず、その行と下の余白に岩盤を続ける。全画面で表示するときに使用する。
        // sky は最初の段より上に追加する空の行数で、画面の上端まで空を描く。区画は段の中のまま
        var framed = opts.frame !== false;
        var skyRows = framed ? 0 : Math.max(0, opts.sky | 0);
        // band は 2 段に積む幅のとき、その段のみを 1 つの世界として組む
        var only = opts.band != null && specs.length > 1 ? opts.band : null;
        var bands = [];
        var y = skyRows;
        specs.forEach(function (sp, i) {
            if (only != null && i !== only) return;
            if (bands.length) y += tail;
            var b = new Band({ index: i, y: y, h: sp.h, G: sp.G, big: sp.big, names: sp.names, mode: sp.mode, framed: framed, skyTop: framed ? null : bands.length ? y : 0 });
            bands.push(b);
            y += sp.h;
        });
        var H = y + tail;
        var scene = opts.scene || {};
        var t = {
            W: W,
            H: H,
            month: month,
            season: seasonOf(month),
            night: !!cond.night,
            look: lookOf(cond),
            // 空の月と、描いた月の画素 [x, y, 前の色]。moonTo が画素を前の色に復元してから描き直す
            moonSky: skyOf(cond.moonSky),
            moonPx: [],
            scene: scene,
            grid: new Grid(W, H),
            fg: new Grid(W, H), // 生き物より手前に描く画素
            bands: bands,
            // 2 段に積む幅で段を 1 つのみ組んだ世界なら true。field_plan.js はこのとき線の区画に配置する種を絞る
            one: cand && specs.length > 1,
            zones: [],
            layers: [],
            glints: [], // 水面のきらめきの候補 {x, y, w, set}
            drift: [], // 風に流れる雲の画素 [x, y, 色の名前]。animate が位置をずらして描く
            sway: [], // 風に揺れる画素 [x, y, 色, 後ろの空の色, 後ろの月の色]。どれも色の名前で、animate が揺らして描く
            flows: [], // 川を流れる筋 {x0, x1, y}
            rests: [], // 休んでいる生き物の空洞 {i, zone}
            webs: [], // コガタコガネグモの網 {cx, cy, r}
            trapDrawn: false, // 灯火採集の幕を描いたか。lightTrap が書く
            cavities: [], // 掘った空洞 [x, 天井の行, 幅, 高さ]。digRests が書く
            restDone: {}, // 空洞を掘った休む生き物の番号 i。digRests が書く
            restSites: [], // carveRests が受けた場所 {band, sites} を受けた順に保持する。field_plan.js が掘れる種の選択に使用する
            digs: [], // finish が掘る場所 {b, z, sites}。carveRests が受けた順
            labels: [], // finish が地層の名前を配置する区画 {b, z}
            done: false, // finish で仕上げたか
        };
        bands.forEach(function (b) {
            var sizes = allocate(
                W,
                b.names.map(function (n) {
                    return segFor(n, b.mode);
                }),
            );
            var x = 0;
            b.names.forEach(function (n, i) {
                b.secs.push({ name: n, x0: x, x1: x + sizes[i], band: b, id: n + ':' + b.index });
                x += sizes[i];
            });
            surfaces(t, b);
            b.secs.forEach(function (sec) {
                for (var cx = sec.x0; cx < sec.x1; cx++) paintColumn(t, b, sec, cx);
            });
            paintSky(t, b);
            b.secs.forEach(function (sec) {
                if (FEAT[sec.name]) FEAT[sec.name](t, b, sec);
            });
        });
        return t;
    }
    // prepare が返した世界 t を仕上げる。scene.rests の休む生き物の空洞を掘り、地層の名前・枠・光・天気・月・空の区画を加える。
    // t を書き換えて返す。仕上げた世界に同じ rests をもう一度渡しても、何もしない。別の rests を渡すと例外にする。空洞は掘り直せない
    function finish(t, scene) {
        // 空洞を掘る所は、rests の i・band・sites・ext で決まる
        var rests = JSON.stringify(
            ((scene ? scene.rests : t.scene && t.scene.rests) || []).map(function (r) {
                return [r.i, r.band, r.sites, r.ext];
            }),
        );
        if (t.done) {
            if (rests !== t.restsKey) throw new Error('FieldTerrain.finish: rests differ from the finished terrain');
            return t;
        }
        t.done = true;
        t.restsKey = rests;
        if (scene) t.scene = scene;
        var W = t.W;
        var H = t.H;
        var bands = t.bands;
        bands.forEach(function (b) {
            t.digs.forEach(function (j) {
                if (j.b === b) digRests(t, j.b, j.z, j.sites);
            });
            t.labels.forEach(function (j) {
                if (j.b === b) layerLabels(t, j.b, j.z);
            });
            if (b.framed) frame(t, b);
            else bedrock(t, b, b === bands[bands.length - 1] ? H - 1 : b.bottom);
            // 時間帯の空と天気の地面と水は地物を描いた後に色の名前のみを変える
            paintLight(t, b);
            paintWeather(t, b);
            // 月は地物と星の後に描く。先に描くと、moonTo が月を移動するときに、後から描いた画素を前の色で上書きしてしまう
            if (b === moonBand(t)) paintMoon(t, b);
            // 空の区画は海・浜・磯の右から林の手前まで。林の上は樹冠に覆われる
            var landX = 4;
            var skyX1 = W - 4;
            for (var si = 0; si < b.secs.length; si++) {
                var nm = b.secs[si].name;
                if (landX === 4 && nm !== 'sea' && nm !== 'beach' && nm !== 'iso') landX = b.secs[si].x0;
                if (nm === 'forest') skyX1 = Math.max(landX + 60, b.secs[si].x0);
            }
            // コガタコガネグモの網がある日は網の右から始め、チョウが網の上を飛ばないようにする
            if (b.skyX0 && b.skyX0 > landX) landX = Math.min(b.skyX0, skyX1 - 60);
            zone(t, { id: 'sky-' + b.index, sec: null, band: b.index, base: ['sky'], kind: 'air', x: landX, y: b.y + 8, w: Math.max(40, skyX1 - landX), h: Math.round((b.G - b.y) * 0.46) });
        });
        return t;
    }

    // ───────── 地表の形 ─────────
    function surfaces(t, b) {
        b.secs.forEach(function (sec) {
            for (var x = sec.x0; x < sec.x1; x++) b.kind[x] = sec.name;
        });
        b.secs.forEach(function (sec, i) {
            sec.prev = i > 0 ? b.secs[i - 1].name : null;
            sec.next = i < b.secs.length - 1 ? b.secs[i + 1].name : null;
            if (SURF[sec.name]) SURF[sec.name](t, b, sec);
        });
        // 陸の区画が接する所で段差をならす
        for (var x = 1; x < t.W; x++) {
            if (b.wat[x] >= 0 || b.wat[x - 1] >= 0) continue;
            if (b.kind[x] === 'iso' || b.kind[x - 1] === 'iso' || b.kind[x] === 'beach' || b.kind[x - 1] === 'beach') continue;
            var d = b.top[x] - b.top[x - 1];
            if (Math.abs(d) > 2 && b.kind[x] !== b.kind[x - 1]) b.top[x] = b.top[x - 1] + (d > 0 ? 2 : -2);
        }
    }

    var SURF = {
        sea: function (t, b, z) {
            // 左の沖は深い海底。右の岸側は、浜なら砂の斜面で水際へ、磯なら縁の下へ上がる
            var w = z.x1 - z.x0;
            var deep = b.bottom - 4;
            var toBeach = z.next === 'beach';
            var rise = toBeach ? 0.76 : w < 72 ? 0.88 : 0.82; // ここから岸へ上がる。狭い海は平らな砂底を長くする
            var shore = toBeach ? b.WL + 3 : b.WL + Math.round((deep - b.WL) * 0.5);
            for (var x = z.x0; x < z.x1; x++) {
                var tt = (x - z.x0 + 0.5) / w;
                var s = smooth(clamp((tt - rise) / (1 - rise), 0, 1));
                var yy = lerp(deep, shore, s) + (vnoise(5, x, 17) - 0.5) * 3 * (1 - s) + (vnoise(6, x, 5) - 0.5) * 1.5;
                // 岸へ上がる手前までは平らな砂底。ツメタガイが這い、海底の魚が底に沿って泳ぐ
                b.top[x] = tt < rise ? deep - 1 : Math.round(clamp(yy, b.WL + 2, deep));
                b.wat[x] = b.WL;
            }
            z.deep = deep;
            z.sandY = deep - 1;
            z.riseX = z.x0 + Math.round(w * rise);
        },
        beach: function (t, b, z) {
            // 浜は海の側から、2 列ごとに 1 ドット下がる斜面・潮の引いた濡れた砂・乾いた高い砂の順に磯の棚まで続く
            var w = z.x1 - z.x0;
            var slope = 8; // 水中の斜面。2 列ずつ 4 段で WL+3 から WL へ上がる
            z.wetY = b.WL - 1; // 濡れた砂の上面
            z.wetX0 = z.x0 + slope;
            z.wetX1 = z.x1 - Math.max(12, Math.round(w * 0.2)); // ここから乾いた砂で、棚の高さへ上がる
            z.puddles = [];
            var shelf = b.WL - 4;
            for (var x = z.x0; x < z.x1; x++) {
                var i = x - z.x0;
                var yy;
                if (i < slope) yy = b.WL + 3 - Math.floor(i / 2);
                else if (x < z.wetX1) yy = z.wetY;
                else yy = lerp(z.wetY, shelf + 1, smooth((x - z.wetX1 + 1) / (z.x1 - z.wetX1)));
                b.top[x] = Math.round(yy);
                b.wat[x] = b.top[x] > b.WL ? b.WL : -1;
            }
            // 濡れた砂に幅 2〜4 列の水たまりを 2 つまで生成する。ツメタガイが通る砂の真ん中と、鳥の降りる所は避ける
            for (var px = z.wetX0 + 5; px < z.wetX1 - 6 && z.puddles.length < 2; px += 9 + Math.floor(hash(px, 811) * 8)) {
                var pw = 2 + Math.floor(hash(px, 813) * 3);
                z.puddles.push([px, px + pw - 1]);
                for (var q = px; q < px + pw; q++) b.top[q] = z.wetY + 1;
            }
        },
        iso: function (t, b, z) {
            // 波食棚は水面のすぐ上にある岩の棚。海に面するときは海側の縁が崩れた斜面で海底へ下り、右端は段丘の崖
            var w = z.x1 - z.x0;
            var shelf = b.WL - 4;
            var fromSea = z.prev === 'sea';
            var lip = fromSea ? Math.max(6, Math.round(w * 0.1)) : 2;
            var from = b.top[z.x0 - 1] != null ? b.top[z.x0 - 1] : b.WL + 20;
            z.shelf = shelf;
            z.lip = lip;
            z.cliffX = z.x1 - 4;
            for (var x = z.x0; x < z.x1; x++) {
                var i = x - z.x0;
                var yy;
                if (x >= z.cliffX) {
                    var k = x - z.cliffX;
                    yy = k === 0 ? b.G + 4 : k === 1 ? b.G + 2 : b.G + (k === 2 ? 1 : 0);
                } else if (i < lip && fromSea) {
                    yy = lerp(from, shelf, Math.pow((i + 1) / (lip + 1), 0.45)) + (vnoise(31, x, 3) - 0.5) * 3;
                    if (yy < shelf) yy = shelf;
                } else if (i < lip) {
                    yy = shelf + 1;
                } else {
                    var n = vnoise(401, x, 6);
                    yy = shelf + (n > 0.74 ? -1 : n < 0.16 ? 1 : 0) + (cell(x, 0, 403) < 0.05 ? 1 : 0);
                }
                b.top[x] = Math.round(yy);
                b.wat[x] = b.top[x] > b.WL ? b.WL : -1;
            }
            // 潮だまりは PC の段で、幅 ROOM.tidePool.shelf 以上の棚に掘る丸い鉢。広い棚は 12 ドット以上、狭い棚は 8 ドットほど
            // ナベカが移動できる
            var shelfW = z.cliffX - (z.x0 + lip);
            if (b.big && shelfW >= ROOM.tidePool.shelf) {
                var pw = clamp(Math.round(shelfW * 0.72), ROOM.tidePool.minW, ROOM.tidePool.maxW);
                var pd = ROOM.tidePool.d;
                // 左の棚は鳥の降りる所なので、縁の 3 列のほかに 8 列を確保する。狭い棚では潮だまりを崖の側へ寄せ、崖の手前までにする。
                // 崖の列まで掘ると、岩の崖を挟まずに水が草地の土に当たる。幅 60 の棚では潮だまりが 49 になり、ナベカが 4 ドットしか
                // 移動できないので掘らない
                var px0 = z.x0 + lip + Math.max(11, Math.round((shelfW - pw) * 0.5));
                pw = Math.min(pw, z.cliffX - px0);
                z.pool = { x0: px0, x1: px0 + pw, y: shelf + 1, d: pd };
                for (var px = 0; px < pw; px++) {
                    var u = (px + 0.5) / pw;
                    var e = 1 - Math.pow(Math.abs(2 * u - 1), 14);
                    var d = pd * Math.sqrt(Math.max(0, e)) + (vnoise(23, px0 + px, 5) - 0.5) * 1.6;
                    var xx = px0 + px;
                    b.top[xx] = Math.round(shelf + 1 + Math.max(2, d));
                    b.wat[xx] = b.top[xx] > shelf + 2 ? shelf + 2 : -1;
                }
            }
        },
        meadow: function (t, b, z) {
            // 地表は平らにする。1 ドットでも下がると、生き物の足元に空の色が見える。凹凸は草の束で表現する
            for (var x = z.x0; x < z.x1; x++) {
                b.top[x] = b.G;
                b.wat[x] = -1;
            }
            // 磯の右にある草地は、段丘の崖上から始まる
            if (z.prev === 'iso') z.cliffLeft = true;
        },
        pond: function (t, b, z) {
            // 池は底の平らなすり鉢にして水面を広く見せ、V 字の溝に見えないようにする
            var w = z.x1 - z.x0;
            var flat = 4;
            var bank = Math.max(5, Math.round(w * 0.1));
            var maxD = b.big ? 15 : 12;
            z.wx0 = z.x0 + flat + bank;
            z.wx1 = z.x1 - flat - bank;
            for (var x = z.x0; x < z.x1; x++) {
                if (x < z.wx0 || x >= z.wx1) {
                    var tt = x < z.wx0 ? (x - z.x0 - flat) / bank : (z.x1 - 1 - flat - x) / bank;
                    tt = clamp(tt, 0, 1);
                    b.top[x] = Math.round(lerp(b.G, b.PL + 1, tt * tt * 0.5 + tt * 0.5));
                    b.wat[x] = b.top[x] > b.PL ? b.PL : -1;
                } else {
                    var u = (x - z.wx0 + 0.5) / (z.wx1 - z.wx0);
                    var e = 1 - Math.pow(Math.abs(2 * u - 1), 4);
                    var depth = maxD * Math.sqrt(Math.max(0, e));
                    b.top[x] = Math.round(b.PL + 2 + depth + (vnoise(19, x, 7) - 0.5) * 2);
                    b.wat[x] = b.PL;
                }
            }
        },
        edge: function (t, b, z) {
            // 林床は G か 1 ドット高い行にして、足を落ち葉に埋める。G より下げると足元に空の色が見える
            for (var x = z.x0; x < z.x1; x++) {
                b.top[x] = b.G - (vnoise(13, x, 23) > 0.78 ? 1 : 0);
                b.wat[x] = -1;
            }
        },
        stream: function (t, b, z) {
            // 渓流は左岸から礫の浅い瀬が続き、右岸は岩壁で、その下に深い淵がある。淵の幅と深さは ROOM.streamPool
            var w = z.x1 - z.x0;
            var D = b.big ? ROOM.streamPool.d : ROOM.streamPool.dNarrow;
            var poolW = Math.min(w - 24, ROOM.streamPool.w);
            z.bankL = z.x0 + 7; // 左岸の水際
            z.poolX1 = z.x1 - 3; // 淵の右壁
            z.poolX0 = z.poolX1 - poolW; // 淵の平らな底が始まる列
            z.slopeX0 = z.poolX0 - 9; // 瀬から淵へ下がり始める所
            z.D = D;
            var riffle = 3;
            for (var x = z.x0; x < z.x1; x++) {
                var yy;
                if (x < z.bankL) {
                    var tt = clamp((x - z.x0 - 2) / 5, 0, 1);
                    yy = lerp(b.G, b.SL + riffle, tt);
                } else if (x < z.slopeX0) {
                    yy = b.SL + riffle + (vnoise(29, x, 4) > 0.7 ? 1 : 0);
                } else if (x < z.poolX0) {
                    yy = lerp(b.SL + riffle, b.SL + D, smooth((x - z.slopeX0 + 1) / (z.poolX0 - z.slopeX0 + 1)));
                } else if (x < z.poolX1) {
                    var u = (x - z.poolX0 + 0.5) / (z.poolX1 - z.poolX0);
                    yy = b.SL + D - (u < 0.15 ? 0 : (vnoise(37, x, 6) - 0.5) * 2) - (u > 0.9 ? (u - 0.9) * 20 : 0);
                } else {
                    // 右岸はほぼ垂直な岩壁
                    yy = x === z.x1 - 1 ? b.G : lerp(b.SL + D - 4, b.G, (x - z.poolX1 + 1) / 3);
                }
                b.top[x] = Math.round(yy);
                b.wat[x] = b.top[x] > b.SL ? b.SL : -1;
            }
        },
        forest: function (t, b, z) {
            // 林床は G か 1 ドット高い落ち葉の吹きだまり。G より下げない
            for (var x = z.x0; x < z.x1; x++) {
                b.top[x] = b.G - (vnoise(17, x, 41) > 0.8 ? 1 : 0);
                b.wat[x] = -1;
            }
        },
    };

    // ───────── 地層を 1 列ずつ塗る ─────────

    // 磯の崖から草地の下へ続く段丘の岩について、上面の行を返す。埋もれた古い崖なので奥へ急に下がる。なければ -1
    function terraceRock(b, x) {
        var cliffX = -1;
        b.secs.forEach(function (s2) {
            if (s2.name === 'iso') cliffX = s2.cliffX;
        });
        if (cliffX < 0 || x < cliffX) return -1;
        var k = x - cliffX;
        if (k > 22) return -1;
        return Math.round(b.G + 6 + Math.max(0, k - 5) * 3 + (vnoise(61, x, 5) - 0.5) * 2);
    }
    function paintColumn(t, b, sec, x) {
        var g = t.grid;
        var top = b.top[x];
        var wl = b.wat[x];
        var name = sec.name;
        var bottom = b.bottom - 1;
        if (wl >= 0) {
            for (var y = wl; y < top; y++) g.set(x, y, waterKey(b, name, x, y, wl));
        }
        var gravelY = Math.round(bottom - 14 + (vnoise(41, x, 19) - 0.5) * 6 + (cell(x, 0, 43) < 0.2 ? 1 : 0));
        var bedY = Math.round(bottom - 5 + (vnoise(47, x, 13) - 0.5) * 4);
        var rt = terraceRock(b, x);
        for (var yy = top; yy <= bottom; yy++) {
            var key;
            var d = yy - top;
            if (name === 'iso') key = rockKey(b, x, yy);
            else if (name === 'sea') key = d < 3 + Math.round(vnoise(53, x, 9) * 3) ? sandKey(x, yy) : rockKey(b, x, yy);
            else if (name === 'beach') key = d < 12 + Math.round(vnoise(59, x, 8) * 4) ? beachSand(sec, x, yy, d) : rockKey(b, x, yy);
            else if (rt >= 0 && yy >= rt) key = rockKey(b, x, yy);
            else if (name === 'pond' && wl >= 0 && d < 4) key = cell(x, yy, 61) < 0.25 ? 'mud_l' : 'mud';
            else if (name === 'stream' && wl >= 0 && d < 5) key = gravelKey(x, yy);
            else if (yy >= bedY) key = bedKey(x, yy);
            else if (yy >= gravelY) key = gravelKey(x, yy);
            else key = landKey(t, sec, x, yy, d);
            g.set(x, yy, key);
        }
    }
    function waterKey(b, name, x, y, wl) {
        var d = y - wl;
        if (name === 'pond') {
            if (d === 0) return 'pond_0';
            var pd = d + (noise2(83, x, y, 9) - 0.5) * 6;
            return pd < 6 ? 'pond_1' : pd < 16 ? 'pond_2' : 'pond_3';
        }
        if (name === 'iso' && wl < b.WL - 1) return d === 0 ? 'sea_0' : d < 5 ? 'sea_1' : 'sea_2';
        if (name === 'stream') {
            if (d === 0) return 'st_0';
            var sd = d + (noise2(89, x, y, 7) - 0.5) * 5;
            return sd < 5 ? 'st_1' : sd < 15 ? 'st_2' : 'st_3';
        }
        if (d === 0) return 'sea_0';
        var dd = d + (noise2(97, x, y, 11) - 0.5) * 8;
        if (name === 'iso' || name === 'beach') return dd < 6 ? 'sea_1' : 'sea_2';
        return dd < 5 ? 'sea_1' : dd < 16 ? 'sea_2' : dd < 28 ? 'sea_3' : dd < 40 ? 'sea_4' : 'sea_5';
    }
    function landKey(t, sec, x, y, d) {
        var name = sec.name;
        var forest = name === 'forest' || name === 'edge' || name === 'stream';
        if (forest) {
            var lit = Math.round(monthLook(t).litter * (name === 'edge' ? 0.7 : 1) + (vnoise(67, x, 7) - 0.5) * 2);
            if (d < lit) return pick(LEAVES[t.season], cell(x, y, 71));
        } else if (d < 2) {
            return grassKey(t, d === 0 ? (cell(x, y, 73) < 0.3 ? 'grass_0' : 'grass_1') : 'grass_2', x);
        }
        var humus = (forest ? 8 : 5) + Math.round((vnoise(79, x, 11) - 0.5) * 4);
        var lit2 = forest ? monthLook(t).litter : 2;
        if (d < lit2 + humus) return cell(x, y, 81) < 0.18 ? 'humus_l' : 'humus';
        var r = cell(x, y, 87);
        var m = noise2(89, x, y * 2, 9);
        if (m > 0.72 && r < 0.6) return 'soil_l';
        if (m < 0.22 && r < 0.6) return 'soil_d';
        return r < 0.05 ? 'soil_d' : r < 0.09 ? 'soil_l' : 'soil';
    }
    function sandKey(x, y) {
        var r = cell(x, y, 101);
        return r < 0.04 ? 'shell' : r < 0.22 ? 'sand_2' : r < 0.3 ? 'sand_3' : 'sand_1';
    }
    // 浜の砂。濡れた砂は上の 1 行を中間の 1 色にし、中は乾いた砂と同じ。磯に近い高い所は明るい乾いた砂
    function beachSand(sec, x, y, d) {
        var r = cell(x, y, 105);
        var wet = x < sec.wetX1 + 1;
        if (d === 0) return wet ? (r < 0.04 ? 'shell' : r < 0.2 ? 'sand_v' : 'sand_w') : r < 0.12 ? 'shell' : r < 0.55 ? 'sand_0' : 'sand_1';
        if (wet && d === 1) return r < 0.5 ? 'sand_w' : 'sand_2';
        return r < 0.25 ? 'sand_1' : r < 0.7 ? 'sand_2' : 'sand_3';
    }
    function gravelKey(x, y) {
        for (var dy = -1; dy <= 0; dy++) {
            for (var dx = -1; dx <= 0; dx++) {
                var cx = Math.floor(x / 5) + dx;
                var cy = Math.floor(y / 4) + dy;
                if (hash(cx * 7 + 3, cy * 131 + 109) > 0.72) continue;
                var px = cx * 5 + Math.floor(hash(cx, cy * 131 + 113) * 4);
                var py = cy * 4 + Math.floor(hash(cx * 3, cy * 131 + 117) * 3);
                var pw = 2 + Math.floor(hash(cx, cy * 131 + 119) * 3);
                var ph = 1 + Math.floor(hash(cx * 5, cy * 131 + 121) * 2.4);
                var lx = x - px;
                var ly = y - py;
                if (lx < 0 || ly < 0 || lx >= pw || ly >= ph) continue;
                if ((lx === 0 || lx === pw - 1) && (ly === 0 || ly === ph - 1) && pw > 2 && ph > 1) continue;
                var tone = hash(cx * 11, cy * 131 + 127);
                if (ly === 0) return tone < 0.5 ? 'peb_0' : 'peb_1';
                return tone < 0.35 ? 'peb_1' : 'peb_2';
            }
        }
        return cell(x, y, 127) < 0.2 ? 'soil_l' : 'soil_d';
    }
    function bedKey(x, y) {
        if (cell(Math.floor(x / 4), y, 131) < 0.1 && x % 4 !== 3) return 'bed_d';
        return 'bed';
    }
    // 磯と崖の泥岩。20° に傾いた地層の筋を、暗い線とその上の明るい線で描く。筋は途切れ、厚さが揺れる。いちばん下の数行は岩盤
    function rockKey(b, x, y) {
        var d = y - b.top[x];
        if (d < 1) return 'rock_1';
        if (y >= b.bottom - 4) return bedKey(x, y);
        var u = y * 2.75 + x + (vnoise(233, y, 13) - 0.5) * 6;
        var band = Math.floor(u / 17);
        var phase = u - band * 17;
        var gapOn = hash(band, 211) < 0.3 && vnoise(band + 3, x, 9) < 0.45;
        if (phase < 2.4 && !gapOn) return hash(band, 215) < 0.3 ? 'rock_3' : 'rock_4';
        if (phase < 4.8 && !gapOn) return 'rock_1';
        if (phase > 9 && phase < 11 && hash(band, 213) < 0.5) return 'rock_3';
        return cell(x, y, 223) < 0.03 ? 'rock_3' : 'rock_2';
    }

    // ───────── 空 ─────────
    // 夜は星を、昼は雲を描く。空を覆う天気では deck の雲を描き、霧では雲を描かず、風では流れる細長い雲にする
    function paintSky(t, b) {
        var g = t.grid;
        var fx = t.look.fx;
        var sk = t.look.sky;
        for (var x = 0; x < t.W; x++) {
            for (var y = b.skyTop; y < b.top[x] && y < b.bottom; y++) {
                if (b.wat[x] >= 0 && y >= b.wat[x]) break;
                if (!g.get(x, y)) g.set(x, y, 'sky');
            }
        }
        // 段の上に追加した空の行にも星と雲を同じ割合で配置する
        var above = b.y + 1 - b.skyTop;
        if (t.night) {
            if (sk.stars) {
                // 星を配置する高さ。追加した空の行数を加えて上へ伸ばし、数も同じ割合で増やす
                var band0 = Math.max(4, b.G - b.y - 30);
                var span = band0 + above;
                for (var i = 0; i < Math.round(((t.W / 7) * span) / band0); i++) {
                    var sx = Math.floor(hash(i, 307 + b.index) * t.W);
                    var sy = b.skyTop + 1 + Math.floor(hash(i, 311 + b.index) * span);
                    if (g.get(sx, sy) === 'sky') g.set(sx, sy, hash(i, 313) < 0.3 ? 'star' : 'star_d');
                }
            }
            if (fx.deck) deck(t, b, fx);
        } else if (fx.deck) {
            deck(t, b, fx);
        } else if (fx.clouds === 'streak') {
            // 風に流れる細長い雲は地形に描かない。animate が位置をずらしながら水の canvas に描く
            var ns = Math.max(3, Math.round(t.W / 110));
            for (var s = 0; s < ns; s++) {
                var scx = Math.round((s + 0.2 + hash(s + b.index * 5, 421) * 0.6) * (t.W / ns));
                var scy = b.y + 6 + Math.round(hash(s, 423 + b.index) * 26);
                t.drift = t.drift.concat(streak(scx, scy, 26 + Math.round(hash(s, 427) * 30), s));
            }
            // 上に追加した空の行にも流れる雲を配置する。数は晴れの雲と同じ式で算出し、段の雲と重ならない高さにする
            var ms = above > 30 ? Math.round((ns * (above - 12)) / 40) : 0;
            for (var s2 = 0; s2 < ms; s2++) {
                var scx2 = Math.round(hash(s2, 447 + b.index) * t.W);
                var scy2 = b.skyTop + 8 + Math.round(hash(s2, 449 + b.index) * Math.max(1, above - 20));
                t.drift = t.drift.concat(streak(scx2, scy2, 22 + Math.round(hash(s2, 451) * 26), s2 + 7));
            }
        } else if (!fx.fog) {
            var n = Math.max(2, Math.round(t.W / 260));
            for (var c = 0; c < n; c++) {
                var cx = Math.round((c + 0.3 + hash(c + b.index * 5, 401) * 0.4) * (t.W / n));
                var cy = b.y + 9 + Math.round(hash(c, 409 + b.index) * 16);
                cloud(g, cx, cy, 22 + Math.round(hash(c, 419) * 18), c);
            }
            // 追加した空の行にも同じ密度で雲を配置し、段の雲と重ならない高さにする
            var m = above > 30 ? Math.round((n * (above - 12)) / 40) : 0;
            for (var c2 = 0; c2 < m; c2++) {
                var cx2 = Math.round(hash(c2, 437 + b.index) * t.W);
                var cy2 = b.skyTop + 10 + Math.round(hash(c2, 439 + b.index) * Math.max(1, above - 24));
                cloud(g, cx2, cy2, 18 + Math.round(hash(c2, 443) * 18), c2 + 7);
            }
        }
    }
    // 空を覆う雲は段の上端から、でこぼこの下縁まで描き、下の 2 行を縁の色にする。gaps の切れ間は 3 割の厚さまで薄くなる
    function deck(t, b, fx) {
        var g = t.grid;
        var depth = Math.round((b.G - b.y) * fx.deck);
        for (var x = 0; x < t.W; x++) {
            var d = depth + (vnoise(451, x, 11) - 0.5) * 8 + (vnoise(457, x, 4) - 0.5) * 3;
            if (fx.gaps) d *= 1 - 0.7 * smooth(clamp((vnoise(463, x, 31) - 0.42) / 0.22, 0, 1));
            var bottom = b.y + 1 + Math.round(d);
            // 上に追加した空の行も雲で覆う
            for (var y = b.skyTop; y < bottom; y++) {
                var k = g.get(x, y);
                if (k !== 'sky' && k !== 'star' && k !== 'star_d') continue;
                g.set(x, y, y >= bottom - 2 ? 'deck_s' : 'deck');
            }
        }
    }
    // 風に流れた雲の画素 [x, y, 色の名前]。上の縁を右ほど短くして、風下の左へ伸びた形にする
    function streak(cx, cy, w, seed) {
        var out = [];
        for (var x = -w; x <= w; x++) {
            var e = 1 - Math.pow(Math.abs(x) / w, 2.2);
            var hgt = Math.round(e * (1.5 + vnoise(seed + 433, x + 100, 9) * 2.5));
            for (var y = 0; y < hgt; y++) {
                if (y > 0 && x > w * 0.6) continue;
                out.push([cx + x, cy - y, y === 0 ? 'cloud_s' : 'cloud']);
            }
        }
        return out;
    }
    // ───────── 月 ─────────
    // MOON_R は月を描く円盤の半径で、単位はドット。輝面比が MOON_FAINT 未満の細い月は描かない。新月の前後およそ 2 日は、
    // 月が太陽に近く見えない
    var MOON_R = 6;
    var MOON_FAINT = 0.045;
    // 地平線は海の水面にあたる行。月の高度 0〜90 度を、水面の行から段で空を描くいちばん上の行までに割り当てる。方位角は北東の 45 度
    // から北西の 315 度までを、世界の左端から林の手前までに割り当て、海の側が東になる。林の上に割り当てると高い月まで樹冠に隠れる。
    // 地物の画素には描かないので、低い月は崖や木の陰に隠れる
    var MOON_AZ0 = 45;
    var MOON_AZ1 = 315;
    // 月が出ているとみなす高度の下限。FieldConditions の VOCAB.moon.horizon を使用し、読めなければ -0.59 度にする。国立天文台が
    // 月の出入りに使用する値
    function moonHorizon() {
        var FC = root.FieldConditions;
        var h = FC && FC.VOCAB && FC.VOCAB.moon ? FC.VOCAB.moon.horizon : null;
        return typeof h === 'number' && isFinite(h) ? h : -0.59;
    }
    function skyOf(v) {
        if (!v || typeof v !== 'object') return null;
        var ok = ['alt', 'az', 'lit', 'limb'].every(function (k) {
            return typeof v[k] === 'number' && isFinite(v[k]);
        });
        return ok ? { alt: v.alt, az: v.az, lit: v.lit, limb: v.limb } : null;
    }
    // 空の月 sky を描く円盤の画素 [x, y, 色の名前]。limb は明るい縁の向きで、右から上へ回る度。輝面比 lit の割合が明るい。
    // 明暗の境は、明るい向きの半径が r × (1 - 2 lit) の楕円。欠けていく側の縁と円盤の外縁は 1 段暗くする
    function moonDisk(t, b, sky) {
        var out = [];
        if (!sky || !(sky.lit >= MOON_FAINT)) return out;
        var r = MOON_R;
        var h0 = moonHorizon();
        var yH = b.WL;
        var scale = (yH - b.skyTop - 1) / (90 - h0);
        var cy = Math.round(yH + r - (sky.alt - h0) * scale);
        if (cy - r >= yH) return out;
        var forest = secNamed(b, 'forest');
        var xEnd = forest ? forest.x0 - 1 : t.W - 1;
        var cx = Math.round(((sky.az - MOON_AZ0) / (MOON_AZ1 - MOON_AZ0)) * xEnd);
        var th = (sky.limb * Math.PI) / 180;
        var bx = Math.cos(th);
        var by = -Math.sin(th);
        var c = 1 - 2 * sky.lit;
        for (var y = -r; y <= r; y++) {
            for (var x = -r; x <= r; x++) {
                if (x * x + y * y > r * r + r * 0.6) continue;
                var u = x * bx + y * by;
                var v = -x * by + y * bx;
                var xt = r * c * Math.sqrt(Math.max(0, 1 - (v * v) / (r * r)));
                if (u + 0.5 < xt) continue;
                var edge = u - 1 < xt || x * x + y * y > (r - 1) * (r - 1) + 1;
                out.push([cx + x, cy + y, edge ? 'moon_s' : 'moon']);
            }
        }
        return out;
    }
    // 月を描く空なら、月を描く段を返す。世界で最も上の段で、2 段に積む幅では上の段にのみ描き、1 段の候補なら川と林の段にも
    // 描く。なければ null
    function moonBand(t) {
        var b = t.bands[0];
        return b && t.look.sky.moon && (b.index === 0 || t.one) ? b : null;
    }
    // その段で月が来る画素を "x,y" のキーで集める。一番星を月の来る所に描かないために使用する
    function moonSpots(t, b) {
        var out = {};
        if (b !== moonBand(t)) return out;
        moonDisk(t, b, t.moonSky).forEach(function (p) {
            if (moonOpen(t.grid.get(p[0], p[1]))) out[p[0] + ',' + p[1]] = true;
        });
        return out;
    }
    // 月を描き、描いた画素ごとに前の色を保存する
    function paintMoon(t, b) {
        var g = t.grid;
        t.moonPx = [];
        var px = moonDisk(t, b, t.moonSky);
        var disk = {};
        px.forEach(function (p) {
            disk[p[0] + ',' + p[1]] = p[2];
            var k = g.get(p[0], p[1]);
            if (!moonOpen(k)) return;
            t.moonPx.push([p[0], p[1], k]);
            g.set(p[0], p[1], p[2]);
        });
        // 草の先が揺れて退いた所には、後ろの月が見える
        t.sway.forEach(function (s) {
            s[4] = disk[s[0] + ',' + s[1]];
        });
    }
    // 開いたままのページで時刻が進んだときに月のみを移動する。描いた月の画素を前の色に復元し、空の月 sky で描き直す。
    // 月を描かない空や段がなければ何もしない。画素が変われば true を返す
    function moonTo(t, sky) {
        var b = moonBand(t);
        if (!b) return false;
        var before = t.moonPx.map(function (p) {
            return p[0] + ',' + p[1] + ',' + t.grid.get(p[0], p[1]);
        });
        t.moonPx.forEach(function (p) {
            t.grid.set(p[0], p[1], p[2]);
        });
        t.moonSky = skyOf(sky);
        paintMoon(t, b);
        var after = t.moonPx.map(function (p) {
            return p[0] + ',' + p[1] + ',' + t.grid.get(p[0], p[1]);
        });
        return before.join('|') !== after.join('|');
    }
    function cloud(g, cx, cy, w, seed) {
        for (var x = -w; x <= w; x++) {
            var e = 1 - Math.pow(Math.abs(x) / w, 1.6);
            var hgt = Math.round(e * (4 + vnoise(seed + 431, x + 100, 7) * 5));
            for (var y = 0; y < hgt; y++) {
                if (g.get(cx + x, cy - y) !== 'sky') continue;
                g.set(cx + x, cy - y, y === 0 ? 'cloud_s' : 'cloud');
            }
        }
    }
    function secNamed(b, name) {
        for (var i = 0; i < b.secs.length; i++) if (b.secs[i].name === name) return b.secs[i];
        return null;
    }
    // 時間帯の空。地物を描いた後に星の数・地平の明るさ・低い日を空の画素にのみ塗る
    function paintLight(t, b) {
        var g = t.grid;
        var sk = t.look.sky;
        var x;
        var y;
        if (sk.stars === 'bright' || sk.stars === 'first') {
            for (y = b.skyTop; y < b.bottom; y++) {
                for (x = 0; x < t.W; x++) {
                    var k = g.get(x, y);
                    if (k === 'star_d' || (sk.stars === 'first' && k === 'star')) g.set(x, y, 'sky');
                }
            }
        }
        var glow = sk.glow;
        var sea = !!glow && glow.side === 'sea';
        // 地平の区画。海の側は海、林の側は林より手前の川で、川がなければ林の地表を地平にする
        var sec = !glow ? null : sea ? secNamed(b, 'sea') : secNamed(b, 'forest') && (secNamed(b, 'stream') || secNamed(b, 'forest'));
        if (sec) {
            var y0 = (sea ? b.WL : sec.name === 'stream' ? b.SL : b.G) - 1;
            // rows の届く幅は、世界の端から地平の区画を含む所までを 1 とした割合。上の行ほど短い
            var span = sea ? sec.x1 : t.W - sec.x0;
            var row = 0;
            glow.rows.forEach(function (r, i) {
                var reach = Math.round(span * r[2]);
                for (var n = 0; n < r[1]; n++, row++) {
                    var yy = y0 - row;
                    if (yy <= b.y) return;
                    for (var d = 0; d < reach; d++) {
                        var xx = sea ? d : t.W - 1 - d;
                        if (g.get(xx, yy) === 'sky') g.set(xx, yy, 'glow_' + i);
                    }
                }
            });
            // 低い日は地平に半分沈んだ円。海の側は海の上、林の側は川の上に描く
            if (sk.sun) {
                var cx = Math.round(sec.x0 + (sec.x1 - sec.x0) * (sea ? 0.4 : 0.7));
                for (y = -3; y <= 3; y++) {
                    for (x = -3; x <= 3; x++) {
                        if (x * x + y * y <= 11 && skyish(g.get(cx + x, y0 + y))) g.set(cx + x, y0 + y, 'sun');
                    }
                }
            }
        }
        // 一番星は、西にあたる林より手前の空に十字の 5 ドットで描き、地物と雲から離す
        var fs = sk.stars === 'first' ? secNamed(b, 'forest') : null;
        // 月はこの後に描くので、月の来る画素も月として避ける
        var spots = fs ? moonSpots(t, b) : {};
        if (fs) {
            var sy = b.y + Math.round((b.G - b.y) * 0.35);
            var clear = function (px) {
                for (var yy2 = b.skyTop; yy2 <= sy + 4; yy2++) {
                    for (var xx2 = px - 6; xx2 <= px + 6; xx2++) {
                        var k3 = g.get(xx2, yy2);
                        if (spots[xx2 + ',' + yy2]) k3 = 'moon';
                        if (k3 !== 'sky' && (yy2 >= sy - 4 || !/^(star|moon|deck)/.test(k3 || ''))) return false;
                    }
                }
                return true;
            };
            for (x = Math.min(t.W - 8, fs.x0); x > 8; x--) {
                if (!clear(x)) continue;
                g.set(x, sy, 'star');
                g.set(x - 1, sy, 'star_d');
                g.set(x + 1, sy, 'star_d');
                g.set(x, sy - 1, 'star_d');
                g.set(x, sy + 1, 'star_d');
                break;
            }
        }
    }

    // ───────── 天気の地面と水 ─────────
    // 列 x の地表か水面。降る雨と雪はここから下には描かない
    function surfaceAt(b, x) {
        return b.wat[x] >= 0 ? Math.min(b.top[x], b.wat[x]) : b.top[x];
    }
    function paintWeather(t, b) {
        var fx = t.look.fx;
        if (fx.puddles) puddles(t, b, fx.puddles);
        if (fx.caps) whitecaps(t, b);
        if (fx.snow) snowLayer(t, b);
        else if (t.look.ground === 'snow') snowLayer(t, b, true);
        if (fx.fog) fogVeil(t, b);
        if (fx.sway) swaySites(t, b);
    }
    // 風に揺れる画素。草・樹冠・葉・花の画素のうち、上と風下の左が空の所。地形には描かず、animate が風の吹く間のみ左へ
    // 1 ドットずらして描き、元の所を後ろの空か月の色で埋める
    var SWAYS = /^(grass_|dry_|reed_|cano_|leaf_|fl_)/;
    function swaySites(t, b) {
        var g = t.grid;
        for (var x = 1; x < t.W; x++) {
            var lim = surfaceAt(b, x);
            for (var y = b.y + 2; y < lim && y < b.bottom - 1; y++) {
                var k = g.get(x, y);
                if (!SWAYS.test(k || '')) continue;
                var above = g.get(x, y - 1);
                if (!skyish(above) || !skyish(g.get(x - 1, y))) continue;
                t.sway.push([x, y, k, above]);
            }
        }
    }
    // 雪が止んだ後も地表を白く描く区画。波の届く磯と浜は含めない
    var GROUND_SNOW = { meadow: 1, pond: 1, edge: 1, stream: 1, forest: 1 };
    // 積もった雪は上が開いて下も固い画素に描き、細い枝と草の先は白くしない。陸の地表は 2 行目を陰の色にする。onlyGround は
    // 雪が止んだ後の白い地面。枝の雪は先に落ちるので、GROUND_SNOW にある区画の地表とその下にある陰の行のみを白くする
    function snowLayer(t, b, onlyGround) {
        var g = t.grid;
        for (var x = 0; x < t.W; x++) {
            var lim = surfaceAt(b, x);
            for (var y = b.y + 2; y <= lim && y < b.bottom - 1; y++) {
                if (onlyGround && (y !== b.top[x] || !GROUND_SNOW[b.kind[x]])) continue;
                var k = g.get(x, y);
                if (isSkyLayer(k) || /^(sea_|pond_|st_|foam|glint|frame|web|sheet|lamp|pole|rope)/.test(k)) continue;
                if (!isSkyLayer(g.get(x, y - 1)) || isSkyLayer(g.get(x, y + 1))) continue;
                g.set(x, y, 'snow');
                if (y === b.top[x] && b.wat[x] < 0 && !isSkyLayer(g.get(x, y + 1))) g.set(x, y + 1, 'snow_s');
            }
        }
    }
    // 水たまりは陸の平らな地表に幅 5〜9 列で描き、両端を暗い縁にする
    function puddles(t, b, n) {
        var g = t.grid;
        var count = Math.max(1, Math.round((n * t.W) / 480));
        var made = 0;
        var LAND = { meadow: 1, edge: 1, forest: 1, stream: 1, beach: 1 };
        for (var i = 0; i < 60 && made < count; i++) {
            var x0 = 6 + Math.floor(hash(i, 1501 + b.index) * Math.max(1, t.W - 20));
            var len = 5 + Math.floor(hash(i, 1503) * 5);
            var kind = b.kind[x0];
            var y = b.top[x0];
            if (!LAND[kind]) continue;
            var ok = true;
            for (var x = x0 - 1; x <= x0 + len && ok; x++) {
                if (b.kind[x] !== kind || b.wat[x] >= 0 || b.top[x] !== y || !isSkyLayer(g.get(x, y - 1)) || /^puddle/.test(g.get(x, y) || '')) ok = false;
            }
            if (!ok) continue;
            for (var px = x0; px < x0 + len; px++) g.set(px, y, px === x0 || px === x0 + len - 1 ? 'puddle_d' : 'puddle');
            made++;
        }
    }
    function whitecaps(t, b) {
        var g = t.grid;
        var sec = secNamed(b, 'sea');
        if (!sec) return;
        for (var x = sec.x0 + 3 + Math.floor(hash(b.index, 1511) * 6); x < sec.x1 - 4; x += 9 + Math.floor(hash(x, 1513) * 7)) {
            var y = b.wat[x];
            if (y < 0 || b.wat[x + 1] !== y) continue;
            g.set(x, y, 'foam');
            g.set(x + 1, y, 'foam');
            if (isSkyLayer(g.get(x + 1, y - 1))) g.set(x + 1, y - 1, 'foam');
        }
    }
    // 霧は、地表と水面より上の地物に 1 ドットおきの市松で空の色を重ねる
    function fogVeil(t, b) {
        var g = t.grid;
        for (var x = 0; x < t.W; x++) {
            var lim = surfaceAt(b, x);
            for (var y = b.y + 1; y < lim && y < b.bottom; y++) {
                if ((x + y) % 2 || isSkyLayer(g.get(x, y)) || g.get(x, y) === 'frame') continue;
                g.set(x, y, 'fog');
            }
        }
    }

    // ───────── 枠の線 ─────────
    function frame(t, b) {
        var g = t.grid;
        for (var x = 0; x < t.W; x++) {
            g.set(x, b.y, 'frame');
            g.set(x, b.bottom, 'frame');
        }
    }
    // 枠線を描かない世界では、b.bottom の行から y1 の行まで岩盤を続ける
    function bedrock(t, b, y1) {
        var g = t.grid;
        for (var y = b.bottom; y <= y1; y++) {
            for (var x = 0; x < t.W; x++) g.set(x, y, bedKey(x, y));
        }
    }

    // ───────── 地物の補助関数 ─────────

    // 区画の雛形。生き物が来られる場所を、形と生息地で表す。field_plan.js が種ごとに重ならない範囲を割り当てるので、ほかの種との
    // 同居を防止する欄は書かない。sec は区画の名前と段、base は区画が表す生息地で cast.json の habitats に書く値。flyBase と bottomBase は、
    // 飛ぶ種と、水底にいる種に base の代わりに使用する値。flyOnly は飛ぶ種のみ、groundOnly は地上の種のみ。
    // fit は住人ごとに形を算出する区画で、water は体が水の中に、support は体が支えの上に収まる範囲
    function zone(t, z) {
        t.zones.push(z);
        return z;
    }
    function zoneIn(t, sec, z) {
        z.sec = sec.id;
        z.band = sec.band.index;
        return zone(t, z);
    }
    // x0〜x1−1 のうち ok(x) が min 列以上続く所を [始め, 終わり] の配列で返す
    function runsOf(x0, x1, ok, min) {
        var out = [];
        var start = -1;
        for (var x = x0; x <= x1; x++) {
            var on = x < x1 && ok(x);
            if (on && start < 0) start = x;
            if (!on && start >= 0) {
                if (x - start >= (min || 1)) out.push([start, x - 1]);
                start = -1;
            }
        }
        return out;
    }
    // 点の列 pts の x の両端 [左端, 右端]
    function ends(pts) {
        var a = pts[0][0];
        var b = pts[pts.length - 1][0];
        return a < b ? [a, b] : [b, a];
    }
    // 水の範囲 reg の列ごとに、底の表面の行。up は、地表の上に描いた砂と小石の行数
    function bedOf(b, reg, up) {
        var y = [];
        for (var x = reg.x0; x <= reg.x1; x++) y.push(b.top[x] - up);
        return { x: reg.x0, y: y };
    }
    // 続き r の列で、地表のすぐ上にある足の行をなぞる点
    function surfacePts(b, r) {
        var pts = [];
        for (var x = r[0]; x <= r[1]; x++) pts.push([x, b.top[x] - 1]);
        return pts;
    }

    // 光が左上から当たる丸い岩を描き、列ごとに上面の行を返す。flat は上面の平たさで、0 に近いほど平ら。デフォルト値は 0.55
    function boulder(t, x0, base, w, h, seed, flat) {
        var g = t.grid;
        var tops = [];
        for (var i = 0; i < w; i++) {
            var u = (i + 0.5) / w;
            var e = Math.pow(Math.sin(Math.PI * u), flat || 0.55);
            var asym = 1 - 0.18 * u;
            var hh = Math.max(1, Math.round(h * e * asym + (vnoise(seed, i, 5) - 0.5) * 2));
            tops.push(base - hh);
            for (var y = base - hh; y < base; y++) {
                var dy = y - (base - hh);
                var key;
                if (dy === 0) key = u < 0.55 ? 'rock_0' : 'rock_1';
                else if (u > 0.78 || y > base - 3) key = u > 0.9 ? 'rock_4' : 'rock_3';
                else if (u < 0.35 && dy < hh * 0.4) key = 'rock_1';
                else key = cell(x0 + i, y, seed) < 0.1 ? 'rock_3' : 'rock_2';
                if (i === 0 || i === w - 1) key = 'rock_4';
                g.set(x0 + i, y, key);
            }
        }
        var cx = x0 + Math.round(w * (0.45 + hash(seed, 3) * 0.2));
        for (var k = 0; k < Math.round(h * 0.5); k++) {
            var yy = base - Math.round(h * 0.3) - k;
            if (yy > tops[cx - x0]) g.set(cx + (k % 3 === 2 ? 1 : 0), yy, 'rock_4');
        }
        return tops;
    }

    // 草の束を描き、葉先の [x, y] を配列で返す
    function tuft(t, x, base, h, seed, fg, keys) {
        var g = fg ? t.fg : t.grid;
        keys = keys || ['grass_2', 'grass_1', 'grass_0'];
        var blades = 2 + Math.floor(hash(seed, 7) * 3);
        var tips = [];
        for (var i = 0; i < blades; i++) {
            var bx = x + i * 2 - blades + 1;
            var bh = Math.max(2, Math.round(h * (0.6 + hash(seed, i + 11) * 0.5)));
            var lean = hash(seed, i + 17) < 0.5 ? -1 : 1;
            for (var k = 0; k < bh; k++) {
                var off = k > bh * 0.6 ? lean : 0;
                var key = grassKey(t, k < bh * 0.4 ? keys[0] : k < bh * 0.8 ? keys[1] : keys[2], bx);
                g.set(bx + off, base - 1 - k, key);
                if (k === bh - 1) tips.push([bx + off, base - 1 - k]);
            }
        }
        return tips;
    }

    // 楕円をノイズで崩した葉の塊を描く。光は左上から当たり、上は枠で切れる。color は季節の色を返し、null なら描かない
    function clump(t, b, ccx, ccy, rx, ry, seed, color) {
        var g = t.grid;
        for (var yy = Math.floor(ccy - ry); yy <= ccy + ry; yy++) {
            for (var xx = Math.floor(ccx - rx); xx <= ccx + rx; xx++) {
                var u = (xx + 0.5 - ccx) / rx;
                var v = (yy + 0.5 - ccy) / ry;
                var r = u * u + v * v + (noise2(seed, xx, yy, 4) - 0.5) * 0.55;
                if (r > 1 || yy <= b.y) continue;
                var light = -u * 0.35 - v * 0.75 + (noise2(1337, xx, yy, 3) - 0.5) * 0.8;
                var key = light > 0.6 ? 'cano_0' : light > 0.2 ? 'cano_1' : light > -0.3 ? 'cano_2' : light > -0.75 ? 'cano_3' : 'cano_4';
                key = color(t, key, xx, yy);
                if (key) g.set(xx, yy, key);
            }
        }
    }

    // 林の上を覆う照葉樹の樹冠。下の縁は不規則
    function canopyBand(t, b, x0, x1, bottom, seed) {
        var k = 0;
        for (var cx = x0 + 8; cx < x1 + 16; k++) {
            var rx = 15 + hash(k, seed) * 12;
            var ry = rx * (0.55 + hash(k, seed + 1) * 0.15);
            var cy = bottom - ry * 0.75 - hash(k, seed + 2) * 8;
            clump(t, b, cx, cy, rx, ry, seed + k, everKey);
            clump(t, b, cx + rx * 0.4, cy - ry * 1.1, rx * 0.9, ry * 0.9, seed + k + 50, everKey);
            cx += 18 + hash(k, seed + 3) * 14;
        }
    }

    function burrows(t, b, x0, x1, n, seed) {
        var g = t.grid;
        for (var i = 0; i < n; i++) {
            var x = x0 + Math.floor(hash(i, seed) * (x1 - x0));
            var y = b.G + 14 + Math.floor(hash(i, seed + 1) * Math.max(4, b.bottom - b.G - 30));
            var dir = hash(i, seed + 2) < 0.5 ? -1 : 1;
            var len = 12 + Math.floor(hash(i, seed + 3) * 18);
            for (var k = 0; k < len; k++) {
                var cur = g.get(x, y);
                if (cur === 'soil' || cur === 'soil_l' || cur === 'soil_d' || cur === 'humus' || cur === 'humus_l') g.set(x, y, 'void_1');
                x += dir;
                var r = hash(i * 97 + k, seed + 4);
                if (r < 0.22) y += 1;
                else if (r < 0.44) y -= 1;
                if (y < b.G + 11) y = b.G + 11;
            }
        }
    }

    // 色の名前が水か。fitWater が調べた名前を保存する
    var WET = {};

    // 体が水の中に収まる接地点の範囲 {x, y, w, h} を返し、なければ null。region は体が入ってよい範囲、ext は接地点から体の端までの
    // ドット数で、左右は向きを変えても入るように長い方を両側に取る。prefer は 'top' か 'bottom' で取る深さの側、rows は行数の
    // 上限、climb は好む側から離れてよい行数
    function fitWater(t, region, ext, prefer, rows, climb) {
        var g = t.grid;
        var E = Math.max(ext.L, ext.R);
        // region.floor は列ごとの地表の行。体が地表より上なら水とみなし、海底の岩や海藻と重なっても泳げるようにする
        var isWater = function (x, y) {
            if (region.floor) return y < region.floor[x];
            var k = g.get(x, y);
            if (!k) return false;
            var wet = WET[k];
            return wet === undefined ? (WET[k] = /^(sea_|st_|pond_)/.test(k)) : wet;
        };
        var yLo = region.y0 + ext.U;
        var yHi = region.y1 - ext.D;
        if (yHi < yLo) return null;
        // above は列ごとに、region の上端からその行の手前までにある水の行数。体の高さの行がすべて水かを引き算で判定する
        var cols = region.x1 - region.x0 + 1;
        var deep = region.y1 - region.y0 + 2;
        var tall = ext.U + ext.D + 1;
        var above = new Int32Array(Math.max(0, cols) * deep);
        for (var cx = 0; cx < cols; cx++) {
            for (var ry = 0; ry + 1 < deep; ry++) above[cx * deep + ry + 1] = above[cx * deep + ry] + (isWater(region.x0 + cx, region.y0 + ry) ? 1 : 0);
        }
        var runAt = function (y) {
            var okCol = [];
            var top = y - ext.U - region.y0;
            for (var x = 0; x < cols; x++) okCol.push(above[x * deep + top + tall] - above[x * deep + top] === tall);
            // 体の幅 2E+1 の列がすべて水になる接地点の、いちばん長い続き
            var best = null;
            var start = -1;
            var run = 0;
            for (var i = 0; i <= okCol.length; i++) {
                var c = i < okCol.length && okCol[i];
                run = c ? run + 1 : 0;
                // 列 i-2E から i がすべて水なら、接地点は region.x0 + i - E
                var ax = region.x0 + i - E;
                var good = c && run >= 2 * E + 1;
                if (good && start < 0) start = ax;
                if (!good && start >= 0) {
                    var end = region.x0 + i - 1 - E;
                    if (!best || end - start > best[1] - best[0]) best = [start, end];
                    start = -1;
                }
            }
            return best;
        };
        var order = [];
        for (var y = yLo; y <= yHi; y++) order.push(y);
        if (prefer === 'bottom') order.reverse();
        // 好む側の端にある行は範囲が狭く、そこから取ると魚がほとんど移動できない。範囲が need に届く最初の行から、need を割る行の
        // 手前までを取る。need は 8 ドットで、どの行も届かなければいちばん広い行の幅。climb があれば最初に体が入る行から climb 行の
        // 中のみで探し、そこに 8 ドットの行がなければ底の行から取る
        var runs = order.map(runAt);
        var first = -1;
        var widest = 0;
        runs.forEach(function (r, i) {
            if (!r) return;
            if (first < 0) first = i;
            if (climb != null && i > first + climb) return;
            if (r[1] - r[0] + 1 > widest) widest = r[1] - r[0] + 1;
        });
        var need = climb != null && widest < 8 ? 0 : Math.min(widest, 8);
        var got = null;
        var y0 = -1;
        var y1 = -1;
        for (var k = 0; k < order.length; k++) {
            var r = runs[k];
            if (!r || (!got && r[1] - r[0] + 1 < need)) {
                if (got) break;
                continue;
            }
            var nx = got ? [Math.max(got[0], r[0]), Math.min(got[1], r[1])] : r;
            if (nx[1] - nx[0] + 1 < need || nx[1] < nx[0]) break;
            got = nx;
            if (y0 < 0) y0 = y1 = order[k];
            else {
                y0 = Math.min(y0, order[k]);
                y1 = Math.max(y1, order[k]);
            }
            if (y1 - y0 + 1 >= (rows || 3)) break;
        }
        if (!got) return null;
        return { x: got[0], y: y0, w: got[1] - got[0] + 1, h: y1 - y0 + 1 };
    }

    // ───────── 区画ごとの地物 ─────────
    var FEAT = {
        sea: function (t, b, z) {
            var g = t.grid;
            var w = z.x1 - z.x0;
            // 沖寄りの岩礁と転石
            var rx = z.x0;
            var rw = clamp(Math.round(w * 0.17), 12, 18);
            boulder(t, rx, b.top[rx + 2] + 2, rw, 6, 601);
            var sx = z.riseX + 2;
            boulder(t, sx, b.top[sx] + 1, 8, 4, 607);
            // ホンダワラのような細い海藻は岩礁の上と岸寄りにのみ描き、海底の魚が通る所を空ける
            [
                [rx + 4, 0.9],
                [rx + Math.round(rw * 0.7), 1],
                [Math.min(z.x1 - 3, z.riseX + 6), 0.7],
            ].forEach(function (p, i) {
                var x0 = p[0];
                var yb = b.top[x0] - 1;
                while (yb > b.WL + 6 && /^rock_/.test(g.get(x0, yb) || '')) yb--;
                var hh = Math.round((b.top[x0] - b.WL) * 0.28 * p[1]);
                for (var k = 0; k < hh && yb - k > b.WL + 3; k++) {
                    var wob = Math.round(Math.sin((k + i * 3) / 4) * 1.2);
                    var key = i % 2 ? 'weed_1' : 'weed_3';
                    if (k % 5 === 2) {
                        g.set(x0 + wob - 1, yb - k, key);
                        g.set(x0 + wob + 1, yb - k, 'weed_2');
                    }
                    g.set(x0 + wob, yb - k, k < 2 ? 'weed_2' : key);
                }
            });
            // 中層の魚と海底の魚を配置する区画。体が水の中に収まる範囲は field_plan.js が住人ごとに算出する
            var reg = { x0: z.x0, x1: z.x1 - 1, y0: b.WL + 1, y1: z.deep - 1 };
            zoneIn(t, z, { id: 'sea-mid-' + b.index, base: ['sea'], kind: 'water', fit: { type: 'water', region: reg, prefer: 'top', rows: 3 } });
            var bedReg = { x0: reg.x0, x1: reg.x1, y0: reg.y0, y1: reg.y1, floor: b.top };
            zoneIn(t, z, { id: 'sea-bed-' + b.index, base: ['seabed'], bottomBase: ['seabed', 'sea'], kind: 'water', bed: bedOf(b, reg, 0), fit: { type: 'water', region: bedReg, prefer: 'bottom', rows: 1, climb: 4 } });
            // 浜のない幅と浜の狭い幅には、浅い海の砂を這う貝を配置する区画を作成する。生息地を砂浜の sand と区別し、
            // 砂浜の種が水の中を歩かないようにする。支えは riseX より左の平らな砂底のみ
            if (z.next !== 'beach' || b.mode === 'narrow') {
                zoneIn(t, z, { id: 'sea-sand-' + b.index, base: ['sea_sand'], kind: 'ground', groundOnly: true, run: 8, fit: { type: 'support', x0: z.x0 + 1, x1: z.riseX - 1, y: z.sandY - 1 } });
            }
            // 海が狭い幅では、海の空を、右にある浜と磯の上へ ROOM.seaAir まで広げる。磯の崖とその手前 2 列には掛けない
            var airW = w - 4;
            for (var ci = b.secs.indexOf(z) + 1; airW < ROOM.seaAir && ci < b.secs.length && /^(beach|iso)$/.test(b.secs[ci].name); ci++) {
                var cs = b.secs[ci];
                airW = Math.min(ROOM.seaAir, (cs.name === 'iso' ? cs.cliffX - 2 : cs.x1) - (z.x0 + 2));
            }
            zoneIn(t, z, { id: 'sea-air-' + b.index, base: ['sea'], kind: 'air', x: z.x0 + 2, y: b.y + 12, w: Math.max(w - 4, airW), h: Math.max(20, b.WL - b.y - 24) });
            // 水面の 1〜2 行下のきらめきを 2 組にして、交互に光らせる
            for (var gx = z.x0 + 3, n = 0; gx < z.x1 - 4; gx += 7, n++) t.glints.push({ x: gx + Math.floor(hash(gx, 503) * 3), y: b.WL + 1 + (n % 2), w: 3, set: n % 2 });
        },
        beach: function (t, b, z) {
            var g = t.grid;
            // 波打ち際は、濡れた砂の端に水の線を 1 ドット引く。水たまりの凹みには水を描く
            for (var sx = z.wetX0; sx < z.wetX0 + 4; sx++) g.set(sx, z.wetY, sx < z.wetX0 + 2 ? 'sea_0' : 'foam');
            z.puddles.forEach(function (p) {
                for (var x = p[0]; x <= p[1]; x++) g.set(x, z.wetY, 'sea_0');
            });
            // 乾いた高い砂に、満潮の線に打ち上げられた海藻と貝殻を描く
            for (var x2 = z.wetX1; x2 < z.x1 - 1; x2++) {
                var drift = x2 - z.wetX1 < 8;
                if (drift ? cell(x2, 0, 803) < 0.62 : cell(x2, 0, 803) < 0.1) g.set(x2, b.top[x2] - 1, cell(x2, 1, 805) < 0.55 ? 'weed_3' : 'weed_2');
                if (cell(x2, 0, 807) < 0.12) g.set(x2, b.top[x2], 'shell');
            }
            // 濡れた砂を這う貝と、鳥が降りる線の区画
            zoneIn(t, z, { id: 'beach-sand-' + b.index, base: ['sand'], kind: 'ground', groundOnly: true, run: 8, fit: { type: 'support', x0: z.wetX0, x1: z.wetX1 + 2, y: z.wetY - 1 } });
            var wet = function (x) {
                if (x < z.wetX0 + 4) return false;
                return !z.puddles.some(function (p) {
                    return x >= p[0] - 1 && x <= p[1] + 1;
                });
            };
            runsOf(z.wetX0 + 4, z.x1 - 3, function (x) {
                return wet(x) && b.top[x] - 1 <= z.wetY && b.top[x] >= z.wetY - 1;
            }, 8).forEach(function (r, i) {
                zoneIn(t, z, { id: 'beach-perch-' + i + '-' + b.index, base: ['sand', 'shore'], kind: 'path', flyOnly: true, points: surfacePts(b, r), up: 'left', maxSlope: 0.25 });
            });
            for (var gx = z.x0 + 1; gx < z.wetX0 - 2; gx += 5) t.glints.push({ x: gx, y: b.WL + 1, w: 2, set: (gx >> 2) % 2 });
        },
        iso: function (t, b, z) {
            var g = t.grid;
            var top0 = z.x0 + z.lip;
            // 棚の上に、海側に多いフジツボの白い点・海側の縁に生える海藻・カキ殻のような凸を描く
            for (var x = top0; x < z.cliffX; x++) {
                if (b.wat[x] >= 0) continue;
                var ty = b.top[x];
                var seaward = 1 - (x - top0) / Math.max(1, z.cliffX - top0);
                if (cell(x, ty, 701) < 0.05 + seaward * 0.16) g.set(x, ty, 'barn');
                if (cell(x, 0, 709) < 0.04) g.set(x, ty - 1, 'rock_1');
                if (seaward > 0.72 && cell(x, 0, 713) < 0.35) {
                    var hh = 1 + Math.floor(cell(x, 1, 715) * 3);
                    for (var k = 1; k <= hh; k++) g.set(x, ty - k, k === hh ? 'weed_1' : 'weed_2');
                }
            }
            for (var cx = z.cliffX + 1; cx < z.x1; cx += 3) tuft(t, cx, b.top[cx], 4, cx);
            var p = z.pool;
            if (p) {
                // 左の縁で岩を水の上へ 3 ドット張り出させ、えぐれた壁にする
                for (var ox = 0; ox < 4; ox++) {
                    g.set(p.x0 + ox, p.y + 1, ox < 3 ? 'rock_2' : 'rock_3');
                    if (ox < 2) g.set(p.x0 + ox, p.y + 2, 'rock_3');
                }
                for (var px = p.x0; px < p.x1; px++) {
                    var by = b.top[px];
                    if (b.wat[px] >= 0 && by - b.wat[px] > 3) {
                        g.set(px, by - 1, cell(px, by, 713) < 0.3 ? 'peb_1' : 'sand_2');
                    }
                }
                for (var gx = p.x0 + 5, n = 0; gx < p.x1 - 4; gx += 6, n++) t.glints.push({ x: gx, y: p.y + 3, w: 2, set: n % 2 });
                // 底の表面は、上の砂と小石の行
                var poolReg = { x0: p.x0, x1: p.x1 - 1, y0: p.y + 2, y1: p.y + p.d + 2 };
                zoneIn(t, z, { id: 'pool-' + b.index, base: ['shore'], kind: 'water', bed: bedOf(b, poolReg, 1), fit: { type: 'water', region: poolReg, prefer: 'bottom', rows: 1, climb: 4 } });
            }
            // 棚の上面が ±1 の高さで続く所ごとに、鳥が降りる線と地上の種が歩く棚の区画を作成する。潮だまりとその縁・海側の縁・崖は除く
            runsOf(top0 + 1, z.cliffX - 1, function (x) {
                if (b.wat[x] >= 0 || Math.abs(b.top[x] - z.shelf) > 1) return false;
                return !(p && x >= p.x0 - 2 && x <= p.x1 + 1);
            }, 8).forEach(function (r, i) {
                var pts = surfacePts(b, r);
                zoneIn(t, z, { id: 'iso-perch-' + i + '-' + b.index, base: ['shore'], kind: 'path', flyOnly: true, points: pts, up: 'left', maxSlope: 0.25, bodyIn: [0, z.cliffX - 1] });
                if (r[1] - r[0] >= 10) zoneIn(t, z, { id: 'iso-' + i + '-' + b.index, base: ['shore'], kind: 'path', groundOnly: true, cover: true, maxSlope: 0.25, fit: { type: 'support', pts: pts } });
            });
        },
        meadow: function (t, b, z) {
            var L = meadowLayout(t, b, z);
            if (L.web) b.skyX0 = L.webR;
            L.topY = L.noShrub ? b.G - 1 : shrub(t, L.bx, b.G, L.bw, L.bh, 811);
            L.herbTop = L.herb ? herbClump(t, L.herb.x, b.G, L.herb.w, 811) : 0;
            meadowPlantZones(t, b, z, L);
            var perches = meadowGrass(t, b, z, L);
            meadowPerchZones(t, b, z, L, perches);
            burrows(t, b, z.x0 + 4, z.x1 - 4, Math.max(1, Math.round(L.w / 60)), 1461);
            meadowZones(t, b, z, L);
            if (L.web) orbWeb(t, b, z, L.web, L.noShrub ? null : [L.bx + 2, shrubCrest(t, b, L.topY, L.bx + 2)]);
            // 土の中で越冬するカエルの空洞
            carveRests(t, b, z, [{ name: 'soil', x0: z.x0 + Math.round(L.w * 0.3), x1: z.x1 - 3, ceil: b.G + 6 }]);
        },
        pond: function (t, b, z) {
            var g = t.grid;
            // ガマは右側の水際に寄せて水面を広く見せる。いちばん外の穂先にトンボとカワセミが止まる
            [z.wx1 - 5, z.wx1 - 2, z.wx1 + 1].forEach(function (x, i) {
                var h = (b.big ? 32 : 26) + Math.round(hash(x, 901) * 8) - (i === 1 ? 6 : 0);
                reed(t, x, b.top[x], h, i, t.season);
                if (i === 2) zoneIn(t, z, { id: 'reed-' + i + '-' + b.index, base: ['pond'], kind: 'path', flyOnly: true, x: x, y: b.top[x] - h - 1, w: 2, h: 1 });
            });
            // 水面の左寄りに立てた杭にカワセミとトンボが止まる
            var sx = z.wx0 + Math.round((z.wx1 - z.wx0) * 0.32);
            var stakeTop = b.PL - (b.big ? 13 : 10);
            for (var y = stakeTop; y < b.top[sx]; y++) {
                g.set(sx, y, y === stakeTop ? 'wood_1' : 'bark_2');
                g.set(sx + 1, y, y === stakeTop ? 'wood_0' : 'bark_3');
            }
            for (var gx = z.wx0 + 3, n = 0; gx < z.wx1 - 3; gx += 6, n++) t.glints.push({ x: gx + Math.floor(hash(gx, 907) * 3), y: b.PL + 1, w: 2, set: n % 2 });
            // 岸と空中と杭の上に区画を作成する。岸は地上の種のみにし、草地にある低木の前にかからないように池の区画に収める
            zoneIn(t, z, { id: 'pond-bank-' + b.index, base: ['pond'], kind: 'ground', groundOnly: true, fit: 'body', x: z.x0, y: b.G - 1, w: Math.max(6, z.wx0 - z.x0 - 2), h: 1 });
            zoneIn(t, z, { id: 'pond-air-' + b.index, base: ['pond'], kind: 'air', x: z.x0 + 2, y: b.G - 54, w: z.x1 - z.x0 - 4, h: 34 });
            zoneIn(t, z, { id: 'pond-stake-' + b.index, base: ['pond'], kind: 'path', flyOnly: true, x: sx, y: stakeTop - 1, w: 2, h: 1 });
        },
        edge: function (t, b, z) {
            var w = z.x1 - z.x0;
            var tx = z.x0 + Math.round(w * 0.45);
            tree(t, b, z, { x0: tx, w: 7, crownBottom: b.y + Math.round((b.G - b.y) * 0.38), crownW: Math.round(w * 0.9), id: 'edge-' + b.index, small: true, evergreen: false, leftEdge: z.prev !== 'pond' });
            for (var x = z.x0 + 2; x < z.x1 - 2; x += 5) if (Math.abs(x - tx) > 6) fern(t, x, b.top[x], 5 + Math.floor(hash(x, 951) * 4));
            // 林床は若い木の幹をはさんで広い方のみにする
            var ex0 = z.x0 + 1;
            var ex1 = z.x1 - 3;
            var leftW = tx - 6 - ex0;
            var rightW = ex1 - (tx + 7 + 6);
            var ef = leftW >= rightW && z.prev !== 'pond' ? [ex0, tx - 6] : [tx + 13, ex1];
            if (ef[1] - ef[0] >= 20) zoneIn(t, z, { id: 'edge-floor-' + b.index, base: ['forest_floor', 'forest_edge'], kind: 'ground', fit: 'body', x: ef[0], y: b.G - 1, w: ef[1] - ef[0], h: 1 });
        },
        stream: function (t, b, z) {
            var g = t.grid;
            // 瀬にある岩の上に鳥とホタルが止まる
            var riffle = z.slopeX0 - z.bankL;
            var rocks = riffle >= 34 ? [0.3, 0.75] : riffle >= 14 ? [0.5] : [];
            rocks.forEach(function (f, i) {
                var rw = i ? 9 : 11;
                var rx = Math.round(z.bankL + riffle * f - rw / 2);
                var tops = boulder(t, rx, b.SL + 4, rw, b.big ? 8 : 7, 1003 + i);
                var top = Math.min.apply(null, tops);
                zoneIn(t, z, { id: 'stream-rock-' + i + '-' + b.index, base: ['stream'], kind: 'path', flyOnly: true, x: rx + Math.round(rw / 2) - 1, y: top - 1, w: 3, h: 1 });
                for (var k = 0; k < 4; k++) if (cell(rx + rw + k, 0, 1019) < 0.6) g.set(rx + rw + k, b.SL, 'foam');
            });
            for (var x = z.bankL + 2; x < z.poolX1 - 3; x += 7 + Math.floor(hash(x, 1013) * 6)) {
                var ty = b.top[x];
                if (ty <= b.SL + 1) continue;
                g.set(x, ty - 1, 'peb_2');
                g.set(x + 1, ty - 1, 'peb_1');
                g.set(x + 2, ty - 1, 'peb_2');
            }
            for (var wx = z.poolX1; wx < z.x1; wx++) {
                for (var wy = b.G; wy < b.top[wx]; wy++) g.set(wx, wy, wx === z.poolX1 ? 'rock_4' : 'rock_3');
            }
            // 川に架かる倒木は左岸から右岸の岩まで。上面は倒木に乗る種の区画
            var slx = z.x0 - 2;
            var sll = z.x1 + 4 - slx;
            var slh = b.big ? 11 : 9;
            var sltop = fallenLog(t, b, slx, sll, slh);
            zoneIn(t, z, { id: 'slog-' + b.index, base: ['log'], kind: 'ground', groundOnly: true, cover: true, fit: { type: 'support', x0: slx + 12, x1: z.x1 - 4, y: sltop - 1 } });
            t.flows.push({ x0: z.poolX0 + 2, x1: z.poolX1 - 2, y: b.SL, band: b.index });
            t.flows.push({ x0: z.bankL + 1, x1: z.slopeX0, y: b.SL, band: b.index, riffle: true });
            var poolReg = { x0: z.slopeX0, x1: z.poolX1 - 1, y0: b.SL + 1, y1: b.SL + z.D + 2 };
            zoneIn(t, z, { id: 'stream-pool-' + b.index, base: ['stream'], kind: 'water', bed: bedOf(b, poolReg, 0), fit: { type: 'water', region: poolReg, prefer: 'bottom', rows: 3 } });
            zoneIn(t, z, { id: 'stream-air-' + b.index, base: ['stream'], kind: 'air', x: z.x0 + 2, y: b.G - 54, w: z.x1 - z.x0 - 4, h: 40 });
            // 淵の泥の中で越冬するカメの空洞
            carveRests(t, b, z, [{ name: 'mud', x0: z.poolX0, x1: z.poolX1 - 1, ceil: b.SL + z.D + 2 }]);
        },
        forest: function (t, b, z) {
            var g = t.grid;
            var L = forestLayout(t, b, z);
            var bandX0 = Math.max(0, z.x0 - (L.fromStream ? 44 : 10));
            canopyBand(t, b, bandX0, z.x1, L.crownBottom + 2, 1401 + b.index * 7);
            // 生き物の止まる枝が葉に埋もれないように、樹冠を描いた後に枝を描き直す
            L.trees.forEach(function (tr) {
                tr.paintBranches();
            });
            burrows(t, b, z.x0 + 4, z.x1 - 4, Math.round(L.w / 50), 1451);
            for (var x = z.x0 + L.rw + 2; x < (L.log ? L.lx - 2 : z.x1 - 2); x += 6 + Math.floor(hash(x, 1117) * 6)) {
                if (g.get(x, b.top[x] - 1) !== 'sky') continue;
                if (hash(x, 1119) < 0.5) fern(t, x, b.top[x], 5 + Math.floor(hash(x, 1121) * 5));
                else tuft(t, x, b.top[x], 3, x, true, ['grass_3', 'grass_2', 'grass_1']);
            }
            forestRests(t, b, z, L);
            forestZones(t, b, z, L);
            // 地層の名前は空洞を避けるので、finish が空洞を掘った後に配置する
            t.labels.push({ b: b, z: z });
        },
    };

    // FEAT.meadow と FEAT.forest の手順。休む生き物の空洞の区画と空の区画 sky は、finish が地物の区画の後に追加する

    // 草地で低木・灯火採集の幕・網・花の株を配置する位置と、地面の区画が占める範囲を決定する。ここでは描かない
    function meadowLayout(t, b, z) {
        var w = z.x1 - z.x0;
        var sc = t.scene || {};
        var left = z.x0 + (z.cliffLeft ? 6 : 3);
        // 落葉樹の低木は草地の右端に配置する。岸の区画に入る種がいないので、池の岸まで張り出す。緑のカエルが低木の前に座ると輪郭が
        // 見分けにくいので、地面の区画は低木の左のみにする。低木より左の地面が ROOM.meadowHop に足りなければ低木を狭め、
        // 16 ドット未満なら配置しない
        var over = z.next === 'pond' ? 6 : 0;
        var bw = clamp(Math.round(w * 0.26), 30, 34);
        var room = z.x1 - 3 - 3 + over - left;
        if (room - bw < ROOM.meadowHop) bw = room - ROOM.meadowHop;
        var noShrub = bw < 16;
        if (noShrub) bw = 0;
        var bx = z.x1 - 3 + over - bw;
        var gx1 = noShrub ? z.x1 - 2 : bx - 3; // 地面の区画はこの列の手前まで
        // 灯火採集の幕は走光性のあるガが出現する夜のみ地面の左寄りに立てる。幕の前はガが止まる所より背の低い種のみにする
        var trapW = b.big ? 54 : 46;
        // スマホの段は幕を立てない。立てると草地の地面がなくなり、夜のカエルが出現しないため。ガは幹の正面に止まる
        var trap = t.night && sc.trap && b.big && gx1 - left >= trapW + 6;
        // コガタコガネグモの円網は 6〜9 月で幕のない日に、草地の左寄りで高い所に張る。網の右にはチョウが網に重ならずに飛べる空を確保し、
        // 飛ぶ種の空と止まり場は網の右のみにする
        var wr = b.big ? 21 : 18;
        var web = !trap && sc.web && !noShrub && z.x1 - 2 - (left + 2 * wr + 9) >= (z.next === 'pond' ? 20 : 44) ? { cx: left + wr + 6, cy: b.G - (b.big ? 44 : 38), r: wr } : null;
        // 幕と網のない日は草地の左端に花の株を配置し、チョウとカメムシが止まる所を低木とは別に設ける。
        // 株の右に ROOM.herbHop の地面が残るときのみ
        var herb = !trap && !web && gx1 - over - left - 16 >= ROOM.herbHop ? { x: left + 1, w: 13 } : null;
        return {
            w: w,
            left: left,
            noShrub: noShrub,
            bx: bx,
            bw: bw,
            bh: clamp(Math.round(bw * 0.8), 14, 30),
            gx0: herb ? herb.x + herb.w + 3 : left,
            gx1: gx1,
            trap: trap,
            trapW: trapW,
            web: web,
            webR: web ? web.cx + web.r + 4 : null,
            herb: herb,
            topY: null, // 低木の上面がある行。低木を描いた後に書く
            herbTop: 0, // herbClump が返す上面の行。花の株を描いた後に書く
        };
    }
    // 低木の列 x で、葉・枝・花がある最も上の行。topY は低木の上面
    function shrubCrest(t, b, topY, x) {
        for (var yy = Math.max(b.y + 1, topY - 8); yy < b.G; yy++) {
            if (/^(cano|leaf|bark|fl_|dry)/.test(t.grid.get(x, yy) || '')) return yy;
        }
        return b.G;
    }
    // 低木と花の株に止まる線の区画を、描いた葉と花の画素から作成する
    function meadowPlantZones(t, b, z, L) {
        var g = t.grid;
        var noShrub = L.noShrub;
        var bx = L.bx;
        var bw = L.bw;
        var herb = L.herb;
        var herbTop = L.herbTop;
        var crest = function (x) {
            return shrubCrest(t, b, L.topY, x);
        };
        var spts = [];
        for (var sx2 = bx + Math.round(bw * 0.1); !noShrub && sx2 < bx + Math.round(bw * 0.9); sx2++) {
            spts.push([sx2, Math.min(crest(sx2 - 1), crest(sx2), crest(sx2 + 1)) - 1]);
        }
        if (!noShrub && spts.length >= 8) zoneIn(t, z, { id: 'shrub-' + b.index, base: ['shrub'], kind: 'path', points: spts, up: 'left', view: 'side', hold: ends(spts), run: ROOM.run });
        if (herb) {
            // 止まった種が浮かないように、3 列でいちばん高い画素の上を点にする
            var herbAt = function (x) {
                for (var yy = herbTop; yy < b.G; yy++) if (/^(grass|dry|fl_)/.test(g.get(x, yy) || '')) return yy;
                return b.G;
            };
            var hp = [];
            for (var hx = herb.x + 2; hx < herb.x + herb.w - 2; hx++) hp.push([hx, Math.min(herbAt(hx - 1), herbAt(hx), herbAt(hx + 1)) - 1]);
            zoneIn(t, z, { id: 'herb-' + b.index, base: ['shrub'], kind: 'path', points: hp, up: 'left', view: 'side', restAt: 0.5, hold: ends(hp) });
        }
    }
    // 草の束と草地の花を描き、止まり場の候補 [x, y] を返す
    function meadowGrass(t, b, z, L) {
        var g = t.grid;
        var noShrub = L.noShrub;
        var bx = L.bx;
        var bw = L.bw;
        var trap = L.trap;
        var left = L.left;
        var trapW = L.trapW;
        var web = L.web;
        var webR = L.webR;
        var herb = L.herb;
        var busy = function (x, tall) {
            if (!noShrub && x > bx - 3 && x < bx + bw + 2) return true;
            if (trap && x >= left - 2 && x <= left + trapW + 2) return true;
            if (web && tall && Math.abs(x - web.cx) < web.r + 2) return true;
            if (web && Math.abs(x - (web.cx - web.r - 5)) < 3) return true;
            if (herb && x > herb.x - 3 && x < herb.x + herb.w + 2) return true;
            return false;
        };
        // 草の束を描き、9〜2 月はススキの穂も描く。背の高い草・ススキ・花の先を止まり場の候補にする。網のある日は網の右のみで、
        // 世界の端から 6 ドット以内は除く
        var perches = [];
        var perchOk = function (x) {
            return x - 1 >= 6 && x + 1 <= t.W - 7 && (!web || x - 1 >= webR);
        };
        for (var x = z.x0 + 2; x < z.x1 - 1; x += 3 + Math.floor(hash(x, 821) * 4)) {
            var tall = hash(x, 823) < 0.3;
            if (busy(x, tall)) continue;
            var tips = tuft(t, x, b.top[x], tall ? 13 : 6, x * 3 + 1, hash(x, 827) < 0.5);
            if (tall && monthLook(t).susuki && hash(x, 829) < 0.6) {
                susuki(t, x, b.top[x]);
                if (perchOk(x + 1)) perches.push([x + 1, b.top[x] - 14 - Math.floor(hash(x, 1201) * 5)]);
            } else if (tall && perchOk(x)) {
                // 止まった種は区画の行に足が乗るので、3 列でいちばん高い葉先の上を止まり場にする
                var tip = null;
                tips.forEach(function (p) {
                    if (Math.abs(p[0] - x) <= 1 && (tip == null || p[1] < tip)) tip = p[1];
                });
                if (tip != null) perches.push([x, tip]);
            }
        }
        var fls = monthLook(t).flowers;
        if (fls.length) {
            for (var fx = z.x0 + 5; fx < z.x1 - 3; fx += 9 + Math.floor(hash(fx, 831) * 9)) {
                if (busy(fx, true)) continue;
                var fk = fls[hash(fx, 833) < 0.5 ? 0 : fls.length - 1];
                var fh = 4 + Math.floor(hash(fx, 837) * 5);
                for (var k = 0; k < fh; k++) g.set(fx, b.top[fx] - 1 - k, 'grass_2');
                g.set(fx, b.top[fx] - 1 - fh, fk);
                g.set(fx - 1, b.top[fx] - 1 - fh, fk);
                g.set(fx + 1, b.top[fx] - 1 - fh, fk);
                g.set(fx, b.top[fx] - 2 - fh, fk);
                if (perchOk(fx)) perches.push([fx, b.top[fx] - 2 - fh]);
            }
        }
        return perches;
    }
    // 止まり場の候補から 3 つまでを選択し、区画にする
    function meadowPerchZones(t, b, z, L, perches) {
        var used = [];
        perches
            .sort(function (p, q) {
                return hash(p[0], 1207) - hash(q[0], 1207);
            })
            .forEach(function (p) {
                if (used.length >= 3) return;
                for (var u = 0; u < used.length; u++) if (Math.abs(used[u][0] - p[0]) < ROOM.perchGap) return;
                used.push(p);
                zoneIn(t, z, { id: 'perch-' + used.length + '-' + b.index, base: ['shrub', 'meadow'], kind: 'path', flyOnly: true, x: p[0] - 1, y: p[1] - 1, w: 3, h: 1 });
            });
    }
    // 灯火採集の幕を描き、草地に地面と空中の区画を作成する。lightTrap が幕を描き、幕のまわりを飛ぶ空中の区画を作成する
    function meadowZones(t, b, z, L) {
        var noShrub = L.noShrub;
        var bx = L.bx;
        var bw = L.bw;
        var topY = L.topY;
        var trap = L.trap;
        var left = L.left;
        var trapW = L.trapW;
        var web = L.web;
        var webR = L.webR;
        var gx0 = L.gx0;
        var gx1 = L.gx1;
        // 地面の区画は低木と花の株より左。背面から描いたクモが地面に立たないように side にする。
        // 飛ぶ種は地面に降りずに草の先・花・低木に止まる
        var trapInfo = trap ? lightTrap(t, b, z, left, left + trapW) : null;
        if (trapInfo) {
            // 幕の前に広げた布の上はガが止まる所より背の低い種のみ
            var tx1 = Math.min(left + trapW + 4, gx1 - 1);
            zoneIn(t, z, { id: 'trap-g-' + b.index, base: ['meadow'], kind: 'ground', view: 'side', fit: 'body', x: left + 1, y: b.G - 2, w: tx1 - left, h: 1 });
            gx0 = left + trapW + 7;
        }
        if (gx1 - gx0 >= 30) {
            zoneIn(t, z, { id: 'meadow-g-' + b.index, base: ['meadow'], kind: 'ground', view: 'side', fit: 'body', x: gx0, y: b.G - 1, w: gx1 - gx0, h: 1, perch: false, plantAt: 'left' });
        }
        var ax0 = web ? webR : z.x0 + 2;
        zoneIn(t, z, { id: 'meadow-air-' + b.index, base: ['meadow'], kind: 'air', x: ax0, y: b.G - 58, w: Math.max(web && z.next === 'pond' ? 46 : 20, z.x1 - 2 - ax0), h: 40 });
        if (!noShrub) {
            var saY = Math.max(b.y + 4, topY - 44);
            var saX = Math.max(web ? webR : z.x0, bx - 10);
            zoneIn(t, z, { id: 'shrub-air-' + b.index, base: ['shrub'], kind: 'air', x: saX, y: saY, w: Math.min(bx + bw + 10, t.W - 2) - saX, h: Math.max(20, topY - 12 - saY) });
        }
    }

    // 林の配置を決定し、岩・木・倒木・石を描く。木の位置は描いた岩の上面に依存するので、描画と同時に決定する。
    // 岩と木の区画もこの順に作成する
    function forestLayout(t, b, z) {
        var g = t.grid;
        var w = z.x1 - z.x0;
        var big = b.big;
        // 左から川岸の苔むした岩・大木・林床・倒木の順に配置し、広ければ石と 2 本目の木も配置する。
        // 右端の 20〜24 ドットには地層の名前を表示する
        var labelX = z.x1 - (big ? 24 : 20);
        var fromStream = z.prev === 'stream';
        var rw = fromStream ? (big ? 20 : 16) : 0;
        var perchX1 = z.x0;
        if (rw) {
            var rt = boulder(t, z.x0, b.G + 1, rw, big ? 13 : 11, 1109, 0.3);
            var rtop = Math.min.apply(null, rt);
            for (var i = 0; i < rw; i++) {
                if (cell(z.x0 + i, 0, 1113) < 0.55) g.set(z.x0 + i, rt[i], cell(z.x0 + i, 1, 1117) < 0.5 ? 'moss_0' : 'moss_1');
            }
            // 止まる所は岩の上面で川に近い側にし、凹凸をなぞる
            var bp = [];
            for (var i2 = 2; i2 < Math.round(rw * 0.55); i2++) if (rt[i2] <= rtop + 2) bp.push([z.x0 + i2, rt[i2] - 1]);
            if (bp.length >= 3) {
                zoneIn(t, z, { id: 'bank-rock-' + b.index, base: ['stream'], kind: 'path', flyOnly: true, points: bp, up: 'left', maxSlope: 0.5, face: 'left' });
                perchX1 = bp[bp.length - 1][0];
            }
        }
        var trunkW = big ? 14 : 12;
        // 幹は、岩に止まった鳥が右を向いても嘴が幹に届かない所に
        var tx = rw ? Math.max(z.x0 + rw + 4, perchX1 + (b.mode === 'tight' ? ROOM.rockToTrunkTight : ROOM.rockToTrunk)) : z.x0 + 4;
        var crownBottom = b.y + Math.round((b.G - b.y) * (big ? 0.4 : 0.36));
        // 岩に止まった鳥の体と、幹の左縁を登る生き物の体が届く近さなら、幹の左縁に区画を作成しない
        var leftEdge = !(rw && tx - perchX1 < ROOM.trunkEdgeNear);
        var trees = [];
        trees.push(tree(t, b, z, { x0: tx, w: trunkW, crownBottom: crownBottom, crownW: Math.round(Math.min(w * 0.7, big ? 130 : 100)), id: 'forest-' + b.index, small: false, evergreen: true, leftEdge: leftEdge }));
        // 大木の根元に配置する区画。根際から生えるキノコの柄を幹の前に、傘を右へ配置する
        zoneIn(t, z, { id: 'root-' + b.index, base: ['tree_root'], kind: 'ground', groundOnly: true, x: tx - 7, y: b.G - 1, w: 38, h: 1 });
        // 林床は大木の右から始め、大型の種が移動できる ROOM.floorRun を先に取る。残りが足りれば右端に倒木を、さらに広ければ石と
        // 2 本目の木を配置する。地層の名前は地下にあるので、倒木を上に重ねてよい
        var fx0 = tx + trunkW + 6;
        var lw = clamp(Math.round(w * 0.2), 40, 70);
        var lx = z.x1 - 2 - lw;
        var log = lx - 3 - fx0 >= ROOM.floorRun ? fallenLog(t, b, lx, lw, big ? 13 : 11) : null;
        // 倒木のない狭い林では、林床を幹の側へ 4 ドット広げる。林床が世界の右端にあり、絵がどちらを向いても世界に収まる範囲が
        // 狭いので、オットンガエルとアマミイシカワガエルが跳べる 26〜27 ドットを取る
        if (!log && big) fx0 -= 4;
        // 倒木のない狭い林では、林床を右端から 4 ドット手前まで広げる。地層の名前は地下なので重ならない。右端の 20〜24 ドットを
        // 空けると林床が 60 ドットになり、幅 60〜64 ドットのカエルとアマミノクロウサギが跳べない
        var floorX1 = log ? lx - 3 : big ? z.x1 - 4 : labelX;
        var stone = null;
        var sw = big ? 34 : 30;
        if (log && lx - 3 - fx0 >= 72 + sw + 30) {
            stone = { x: lx - 14 - sw, w: sw, h: big ? 8 : 7 };
            stone.tops = boulder(t, stone.x, b.G + 2, stone.w, stone.h, 1103);
        }
        var t2w = big ? 10 : 8;
        var t2x = fx0 + Math.round((floorX1 - fx0) * 0.55);
        var tree2 = w >= 260 && floorX1 - fx0 >= 140;
        if (tree2) trees.push(tree(t, b, z, { x0: t2x, w: t2w, crownBottom: crownBottom + 4, crownW: 70, id: 'forest2-' + b.index, small: true, evergreen: false, leftEdge: true }));
        return {
            w: w,
            fromStream: fromStream,
            rw: rw,
            tx: tx,
            trunkW: trunkW,
            crownBottom: crownBottom,
            trees: trees,
            fx0: fx0,
            lx: lx,
            lw: lw,
            log: log,
            floorX1: floorX1,
            stone: stone,
            tree2: tree2,
            t2x: t2x,
            t2w: t2w,
        };
    }
    // 休んでいる生き物の空洞を、倒木と石の下・根のあいだ・落ち葉の下に掘る。いなければ石と倒木の下に細いすき間を掘る。
    // 倒木の下は下面に沿って細長く掘り、体の長い種が伸びた姿で収まるようにする。根のあいだは根を空洞の手前に描き、
    // 片側に落ち葉の下へ抜ける口を開ける
    function forestRests(t, b, z, L) {
        var big = b.big;
        var tx = L.tx;
        var trunkW = L.trunkW;
        var fx0 = L.fx0;
        var lx = L.lx;
        var lw = L.lw;
        var floorX1 = L.floorX1;
        var stone = L.stone;
        var lit = monthLook(t).litter;
        var sites = [];
        if (L.log) sites.push({ name: 'log', x0: lx - 12, x1: Math.min(z.x1 - 3, lx + lw + 2), ceil: b.G + 2, roofed: true });
        if (stone) sites.push({ name: 'stone', x0: stone.x - 6, x1: stone.x + stone.w + 5, ceil: b.G + 2, roofed: true });
        sites.push({ name: 'root', x0: tx - 18, x1: tx + trunkW + 17, ceil: b.G + lit + (big ? 3 : 2), roots: true, rootFrom: [tx + 2, tx + trunkW - 3, b.G + 2], mouth: b.G + Math.max(2, lit - 2) });
        sites.push({ name: 'litter', x0: fx0 + 4, x1: (stone ? stone.x - 8 : floorX1) - 2, ceil: b.G + 1 });
        carveRests(t, b, z, sites);
    }
    // 林に林床・倒木・石・空中の区画を作成する
    function forestZones(t, b, z, L) {
        var w = L.w;
        var fromStream = L.fromStream;
        var fx0 = L.fx0;
        var floorX1 = L.floorX1;
        var tree2 = L.tree2;
        var t2x = L.t2x;
        var t2w = L.t2w;
        var log = L.log;
        var lx = L.lx;
        var lw = L.lw;
        var stone = L.stone;
        // 林床の区画は大木の右から倒木までで、倒木がなければ地層名の手前まで。川沿いでは渓流のカエルとカニも入る。
        // avoid は 2 本目の木の幹の前で、移動しない種をここに配置しない
        var avoid = tree2 ? [[t2x - 8, t2x + t2w + 8]] : null;
        zoneIn(t, z, { id: 'floor-' + b.index, base: fromStream ? ['forest_floor', 'stream'] : ['forest_floor'], flyBase: ['forest_floor'], kind: 'ground', fit: 'body', x: fx0, y: b.G - 1, w: Math.max(8, floorX1 - fx0), h: 1, avoid: avoid });
        if (log) zoneIn(t, z, { id: 'log-' + b.index, base: ['log'], kind: 'ground', groundOnly: true, cover: true, fit: { type: 'support', x0: lx + 12, x1: lx + lw - 2, y: log - 1 } });
        if (stone) {
            var stTop = Math.min.apply(null, stone.tops);
            var flat = [];
            stone.tops.forEach(function (ty, i3) {
                if (ty <= stTop + 1) flat.push(stone.x + i3);
            });
            if (flat.length >= 8) zoneIn(t, z, { id: 'stone-' + b.index, base: ['rock'], kind: 'ground', groundOnly: true, cover: true, fit: { type: 'support', x0: flat[0] - 2, x1: flat[flat.length - 1] + 2, y: stTop - 1 } });
        }
        zoneIn(t, z, { id: 'forest-air-' + b.index, base: ['forest_floor'], kind: 'air', x: z.x0 + 4, y: b.G - 50, w: w - 8, h: 32 });
    }
    // 地層の名前は林の右端に表示する。空洞に重なる名前は表示せず、黒い空洞や休む生き物の上に字が乗らないようにする
    function layerLabels(t, b, z) {
        var lit = monthLook(t).litter;
        var ex = z.x1 - 2;
        [
            { key: 'humus', x: ex, y: b.top[ex] + lit + 4 },
            { key: 'soil', x: ex, y: Math.round((b.top[ex] + lit + 10 + b.bottom - 14) / 2) },
            { key: 'gravel', x: ex, y: b.bottom - 9 },
        ].forEach(function (l) {
            var hit = t.cavities.some(function (c) {
                return c[0] + c[2] > l.x - 18 && c[0] < l.x + 1 && c[1] + c[3] > l.y - 4 && c[1] < l.y + 4;
            });
            if (!hit) t.layers.push(l);
        });
    }

    // 休む生き物 r を掘る場所を sites から選択する。cavities は掘った空洞。戻り値は {s: 所, x0, bw, bh}、掘れなければ null
    function restSpot(cavities, sites, r) {
        for (var k = 0; k < r.sites.length; k++) {
            var s = null;
            sites.forEach(function (c) {
                if (c.name === r.sites[k]) s = c;
            });
            if (!s) continue;
            // 体を囲む余白は左右 1、上 1〜2 ドット。床は土の 1 行
            var bw = r.ext.L + r.ext.R + 1 + 2;
            var bh = r.ext.U + r.ext.D + 1 + 3;
            // 段の下の枠線に掛かる所には掘らない
            if (s.x1 - s.x0 + 1 < bw || s.ceil + bh > s.end) continue;
            // 1 つ目は所の真ん中、2 つ目からは空いている側
            var x0 = Math.round((s.x0 + s.x1 + 1) / 2 - bw / 2);
            var clashAt = function (xx) {
                return cavities.some(function (c) {
                    return xx < c[0] + c[2] + 2 && c[0] < xx + bw + 2 && s.ceil < c[1] + c[3] + 1 && c[1] < s.ceil + bh + 1;
                });
            };
            if (clashAt(x0)) {
                var alt = [s.x0, s.x1 + 1 - bw].filter(function (xx) {
                    return !clashAt(xx);
                });
                if (!alt.length) continue;
                x0 = alt[0];
            }
            return { s: s, x0: x0, bw: bw, bh: bh };
        }
        return null;
    }
    // 段 band の sites に、休む生き物 rests を順に掘る場所を決定する。決定した分を cavities と done に追加し、
    // 掘る順の [{r, s, x0, bw, bh}] で返す
    function placeRests(cavities, done, band, sites, rests) {
        var out = [];
        rests.forEach(function (r) {
            if (done[r.i] || (r.band != null && r.band !== band)) return;
            var p = restSpot(cavities, sites, r);
            if (!p) return;
            cavities.push([p.x0, p.s.ceil, p.bw, p.bh]);
            done[r.i] = true;
            p.r = r;
            out.push(p);
        });
        return out;
    }
    // 休む生き物 rests を t.restSites の順に掘ったとき、掘れる r.i を true にした表を返す。carveRests と同じ手順で判定する
    function carvedRests(restSites, rests) {
        var cavities = [];
        var done = {};
        restSites.forEach(function (c) {
            placeRests(cavities, done, c.band, c.sites, rests);
        });
        return done;
    }
    // 空洞を掘れる場所 sites を記録する。掘るのは finish の digRests
    function carveRests(t, b, z, sites) {
        sites.forEach(function (s) {
            s.end = b.bottom;
        });
        t.restSites.push({ band: b.index, sites: sites });
        t.digs.push({ b: b, z: z, sites: sites });
    }
    // 空洞を掘る。t.scene.rests は field_plan.js が渡す [{i, sites, ext}] で、sites は隠れ場所の名前。
    // 配置できた住人ごとに 1 点の区画を作成し、住人はそこから移動しない。ぶつからなければ 1 つの所に 2 つ以上掘ってよい。
    // 住人のいない石と倒木の下は細いすき間のみ
    function digRests(t, b, z, sites) {
        var g = t.grid;
        var used = {};
        placeRests(t.cavities, t.restDone, b.index, sites, (t.scene && t.scene.rests) || []).forEach(function (p) {
            var r = p.r;
            var s = p.s;
            var x0 = p.x0;
            var bw = p.bw;
            var bh = p.bh;
            var keep = null;
            if (s.roots) {
                // 空洞を横切る根は掘らず、生き物より手前の fg にも描く
                keep = function (xx, yy) {
                    var key = g.get(xx, yy);
                    if (yy > b.G && /^bark_/.test(key || '')) {
                        t.fg.set(xx, yy, key);
                        return true;
                    }
                    return false;
                };
            }
            cavity(t, x0, s.ceil, bw, bh, { roofed: s.roofed, keep: keep });
            if (s.rootFrom) {
                // 幹の根元から空洞の両端より手前へ斜めに下りる根を 2 本、生き物より手前に描く
                [
                    [s.rootFrom[0], x0 + 3],
                    [s.rootFrom[1], x0 + bw - 4],
                ].forEach(function (rt) {
                    var y0r = s.rootFrom[2];
                    var y1r = s.ceil + bh - 2;
                    var n = Math.max(Math.abs(rt[1] - rt[0]), y1r - y0r);
                    for (var k = 0; k <= n; k++) {
                        var rx = Math.round(rt[0] + ((rt[1] - rt[0]) * k) / n);
                        var ry = Math.round(y0r + ((y1r - y0r) * k) / n);
                        var thick = k < n * 0.5 ? 2 : 1;
                        for (var th = 0; th < thick; th++) {
                            var key = th ? 'bark_2' : 'bark_1';
                            g.set(rx, ry + th, key);
                            if (ry + th >= s.ceil) t.fg.set(rx, ry + th, key);
                        }
                    }
                });
            }
            if (s.mouth != null) {
                // 空洞のうち木から遠い端から、落ち葉の下へ斜めに抜ける 2 ドットの口
                var mx = x0 + bw - 3;
                for (var my = s.ceil; my >= s.mouth; my--) {
                    var off = Math.floor((s.ceil - my) / 2);
                    g.set(mx + off, my, 'void_0');
                    g.set(mx + off + 1, my, 'void_1');
                }
            }
            used[s.name] = true;
            var floor = s.ceil + bh - 1;
            var ax = x0 + 1 + r.ext.L;
            var zn = zoneIn(t, z, { id: 'rest-' + r.i + '-' + b.index, base: [], keys: [r.key], rest: r.i, kind: 'ground', x: ax, y: floor - 1 - r.ext.D, w: 1, h: 1 });
            t.rests.push({ i: r.i, zone: zn.id });
        });
        // 住人のいない石と倒木の下は、下面に沿った 1 ドットのすき間
        sites.forEach(function (s) {
            if (used[s.name] || (s.name !== 'log' && s.name !== 'stone')) return;
            for (var x = s.x0 + 3; x < s.x1 - 2; x++) {
                if (cell(x, 0, 1505) < 0.82) g.set(x, s.ceil, 'void_0');
            }
        });
    }
    // 空洞は不定形で横長の穴。両端を楕円に丸め、天井は 0〜2 ドットうねる。石と倒木の下は下面に接して平ら。天井が土なら上の縁を
    // 明るい土にし、床は暗い土の 1 行にする。opts.keep(x, y) が true を返す根は掘らない
    function cavity(t, x0, ceil, w, h, opts) {
        var g = t.grid;
        opts = opts || {};
        var endW = Math.min(5, Math.floor(w / 4));
        for (var x = x0; x < x0 + w; x++) {
            var i = x - x0;
            var edge = Math.min(i, w - 1 - i);
            // 端から edge 列目の、楕円で上下が欠ける量
            var cut = 0;
            if (edge < endW) {
                var u = (endW - edge - 0.5) / endW;
                cut = Math.round((1 - Math.sqrt(Math.max(0, 1 - u * u))) * (h / 2));
            }
            var und = opts.roofed ? 0 : Math.round(vnoise(1509 + x0, i, 6) * 2.4 - 0.4);
            if (und < 0) und = 0;
            var y0 = ceil + Math.max(cut, und);
            var y1 = ceil + h - 1 - Math.max(0, cut - 1) - (edge >= endW && vnoise(1513 + x0, i, 4) > 0.72 ? 1 : 0);
            for (var y = y0; y <= y1; y++) {
                if (opts.keep && opts.keep(x, y)) continue;
                g.set(x, y, y === y1 ? 'soil_d' : cell(x, y, 1503) < 0.08 ? 'void_1' : 'void_0');
            }
            if (!opts.roofed) {
                var k = g.get(x, y0 - 1);
                if (k && /^(soil|humus)/.test(k)) g.set(x, y0 - 1, 'soil_l');
            }
        }
    }

    // 落葉樹の丸い低木を描き、上面の行を返す。茂った葉がない月は bareShrub の枝に、若葉か残った葉を少し重ねる
    function shrub(t, x0, base, w, h, seed) {
        var g = t.grid;
        var cx = x0 + w / 2;
        var top = base;
        var ml = monthLook(t);
        var bare = leafless(t);
        if (bare) {
            top = bareShrub(t, x0, base, w, h, seed) + 1;
            if (ml.leaf !== 'sprout' && ml.leaf !== 'fall') return top - 1;
        } else {
            for (var y = base - Math.round(h * 0.35); y < base; y++) {
                g.set(Math.round(cx), y, 'bark_2');
                g.set(Math.round(cx) - 1, y, 'bark_3');
            }
        }
        for (var yy = base - h; yy < base - 3; yy++) {
            for (var x = x0; x < x0 + w; x++) {
                var u = (x + 0.5 - cx) / (w / 2);
                var v = (yy + 0.5 - (base - h * 0.55)) / (h * 0.5);
                var r = u * u + v * v + (noise2(seed, x, yy, 4) - 0.5) * 0.5;
                if (r > 1) continue;
                if (r > 0.86 && cell(x, yy, seed) < 0.4) continue;
                var light = -u * 0.4 - v * 0.8 + (noise2(seed + 1, x, yy, 3) - 0.5) * 0.7;
                var key = light > 0.55 ? 'cano_0' : light > 0.15 ? 'cano_1' : light > -0.35 ? 'cano_2' : 'cano_3';
                key = decidKey(t, key, x, yy);
                if (!key) continue;
                g.set(x, yy, key);
                if (yy < top) top = yy;
            }
        }
        // 3 月の淡紅と 6 月の白い小花を葉の上に描く。若葉の少ない 3 月は数を増やす
        if (ml.shrubFl) {
            for (var k = 0; k < Math.round(w / (bare ? 2 : 4)); k++) {
                var fx = x0 + 3 + Math.floor(hash(k, seed + 5) * (w - 6));
                var fy = base - h + 2 + Math.floor(hash(k, seed + 7) * h * 0.6);
                if (/^cano_/.test(g.get(fx, fy) || '')) g.set(fx, fy, ml.shrubFl);
            }
        }
        if (bare) return top - 1;
        var mid = Math.round(cx);
        for (var ty = base - h - 2; ty < base; ty++) {
            var k2 = g.get(mid, ty);
            if (k2 && !isSkyLayer(k2)) return ty - 1;
        }
        return top - 1;
    }
    // 葉のない低木の枝。根元から扇形に伸び、先で 1〜2 回分岐する。冬は枝先に枯れ葉を、2 月は枝先と小枝の先に芽を描く
    function bareShrub(t, x0, base, w, h, seed) {
        var g = t.grid;
        var cx = Math.round(x0 + w / 2);
        var top = base;
        var n = 7;
        var leaf = monthLook(t).leaf;
        var buds = leaf === 'buds';
        for (var i = 0; i < n; i++) {
            var ang = Math.PI * (0.18 + (0.64 * i) / (n - 1)) + (hash(i, seed) - 0.5) * 0.15;
            var len = h * (0.75 + hash(i, seed + 1) * 0.3);
            var dx = (-Math.cos(ang) * (w / 2)) / h;
            var dy = -Math.sin(ang);
            for (var k = 0; k < len; k++) {
                var x = Math.round(cx + dx * k);
                var y = Math.round(base - 1 + dy * k);
                g.set(x, y, k < len * 0.4 ? 'bark_2' : 'bark_1');
                if (y < top) top = y;
                if (k === Math.round(len * 0.6)) {
                    for (var j = 1; j < 5; j++) g.set(x + (dx > 0 ? j : -j), y - j, 'bark_1');
                    if (buds) g.set(x + (dx > 0 ? 5 : -5), y - 5, 'bud');
                }
            }
            var ex = Math.round(cx + dx * len);
            var ey = Math.round(base - 1 + dy * len) - 1;
            if (buds) g.set(ex, ey, 'bud');
            else if (leaf !== 'sprout' && hash(i, seed + 2) < 0.5) g.set(ex, ey, 'leaf_1');
        }
        return top - 1;
    }
    // ノコンギクのような低い花の株を描き、上面の行を返す。色は MONTHS の herb で、herb が dry の月は枯れた茎のみ
    function herbClump(t, x0, base, w, seed) {
        var g = t.grid;
        var hl = monthLook(t).herb;
        var winter = hl === 'dry';
        var fls = winter ? [] : hl;
        var top = base;
        var cx = x0 + w / 2;
        var hh = 11;
        for (var i = 0; i < w; i++) {
            var x = x0 + i;
            var u = (x + 0.5 - cx) / (w / 2);
            var colH = Math.round(hh * Math.sqrt(Math.max(0, 1 - u * u * 0.8)) + (hash(i, seed + 21) - 0.5) * 2);
            for (var k = 0; k < colH; k++) {
                var y = base - 1 - k;
                var v = k / Math.max(1, colH);
                var key;
                if (winter) {
                    if (i % 2 || cell(x, y, seed) > 0.6) continue;
                    key = k % 3 ? 'dry_2' : 'dry_1';
                } else {
                    var light = -u * 0.4 + v * 0.9 + (cell(x, y, seed) - 0.5) * 0.6;
                    key = light > 0.7 ? 'grass_0' : light > 0.25 ? 'grass_1' : 'grass_2';
                    if (k < 2) key = 'grass_3';
                }
                g.set(x, y, key);
            }
            var ty = base - colH;
            if (!winter && hash(i, seed + 23) < 0.55) {
                var flower = fls[hash(i, seed + 27) < 0.5 ? 0 : fls.length - 1];
                g.set(x, ty, flower);
                if (hash(i, seed + 25) < 0.5) g.set(x, ty - 1, flower);
            }
            if (ty - 1 < top) top = ty - 1;
        }
        return top;
    }

    function susuki(t, x, base) {
        var g = t.grid;
        var h = 14 + Math.floor(hash(x, 1201) * 5);
        for (var k = 0; k < h; k++) g.set(x + (k > h - 4 ? 1 : 0), base - 1 - k, k < h - 5 ? 'dry_2' : 'dry_1');
        for (var j = 0; j < 5; j++) {
            g.set(x + 1 + Math.floor(j / 2), base - h + j, 'dry_0');
            g.set(x + 2 + Math.floor(j / 2), base - h + j + 1, j % 2 ? 'dry_0' : 'dry_1');
        }
    }

    function reed(t, x, base, h, i, season) {
        var g = t.grid;
        var stem = season === 'winter' ? 'dry_1' : 'reed_1';
        for (var k = 0; k < h; k++) g.set(x, base - 1 - k, k < h * 0.3 ? 'reed_2' : stem);
        var dir = i % 2 ? 1 : -1;
        for (var k2 = 0; k2 < Math.round(h * 0.8); k2++) {
            var off = k2 > h * 0.45 ? Math.round((k2 - h * 0.45) / 3) : 0;
            var key = season === 'winter' ? 'dry_2' : k2 > h * 0.6 ? 'reed_0' : 'reed_1';
            (k2 < h * 0.3 ? t.fg : g).set(x + dir * (1 + off), base - 1 - k2, key);
        }
        if (season !== 'spring') {
            for (var c = 0; c < 6; c++) {
                g.set(x, base - h + 2 + c, c < 1 ? 'cat_0' : 'cat_1');
                g.set(x + 1, base - h + 2 + c, c < 1 || c > 4 ? 'cat_1' : 'cat_0');
            }
        }
    }

    function fern(t, x, base, h) {
        var g = t.grid;
        var keys = t.season === 'winter' ? ['grass_3', 'dry_2'] : ['grass_3', 'grass_2'];
        for (var k = 0; k < h; k++) {
            var off = Math.round((k / h) * (k / h) * 3);
            g.set(x + off, base - 1 - k, keys[0]);
            if (k > 1 && k % 2 === 0) {
                g.set(x + off - 1, base - 1 - k, keys[1]);
                g.set(x + off + 1, base - k, keys[1]);
            }
        }
    }

    // 木を描き、枝・幹の縁・幹の正面に区画を作成する。戻り値の paintBranches() で、樹冠を描いた後に枝を描き直す。x0 と w は幹の左端と幅。
    // small は若い木と 2 本目の木。evergreen は true なら照葉樹、false なら落葉樹。leftEdge が false なら幹の左縁に区画を作成しない
    function tree(t, b, sec, opts) {
        var x0 = opts.x0;
        var tw = opts.w;
        var crownBottom = opts.crownBottom;
        var crownW = opts.crownW;
        var id = opts.id;
        var small = opts.small;
        var evergreen = opts.evergreen;
        var g = t.grid;
        var base = b.G + 1;
        var bare = !evergreen && leafless(t);
        var leafy = !bare || monthLook(t).leaf === 'sprout' || monthLook(t).leaf === 'fall';
        for (var y = crownBottom - 6; y < base; y++) {
            var flare = y > base - 6 ? Math.round((y - (base - 6)) * 0.7) : 0;
            for (var x = x0 - flare; x < x0 + tw + flare; x++) {
                var u = (x - x0 + 0.5) / tw;
                var ridge = (x - x0 + Math.floor(vnoise(x, y, 5) * 2)) % 4 === 0;
                var key = u < 0.2 ? 'bark_1' : u > 0.8 ? 'bark_3' : ridge ? 'bark_3' : cell(x, y, 1301) < 0.15 ? 'bark_1' : 'bark_2';
                if (x === x0 - flare || x === x0 + tw + flare - 1) key = 'bark_4';
                g.set(x, y, key);
            }
        }
        if (!small) {
            [
                [-1, 0.6],
                [1, 0.7],
                [-1, 1.2],
                [1, 1.0],
            ].forEach(function (r, i) {
                var rx = r[0] < 0 ? x0 + 2 : x0 + tw - 3;
                var len = Math.round(tw * 1.5 * r[1]);
                for (var k = 0; k < len; k++) {
                    var xx = rx + r[0] * Math.round(k * (0.9 + i * 0.1));
                    var yy = base + 2 + Math.round(k * 0.4) + Math.round(vnoise(i + 1311, k, 4));
                    if (yy >= b.bottom - 10) break;
                    var thick = k < len * 0.4 ? 2 : 1;
                    for (var th = 0; th < thick; th++) g.set(xx, yy + th, th ? 'bark_4' : 'bark_3');
                }
            });
        }
        // 樹冠の下に見える 2〜3 本の枝。上面が止まる線になる。大木の枝が最短でとる長さは ROOM.branch
        var specs = small
            ? [
                  [-1, crownBottom + 6, Math.round(crownW * 0.3)],
                  [1, crownBottom + 11, Math.round(crownW * 0.32)],
              ]
            : [
                  [-1, crownBottom + 6, Math.max(b.big ? ROOM.branch.left : ROOM.branch.leftNarrow, Math.round(crownW * 0.36))],
                  [1, crownBottom + 11, Math.max(ROOM.branch.right, Math.round(crownW * 0.38))],
              ];
        // 3 本目の低い枝は PC の段にのみ描き、夜のアオマツムシとタイワンアオハブがいる所を増やす
        if (!small && b.big) specs.push([1, crownBottom + 22, Math.max(ROOM.branch.low, Math.round(crownW * 0.26))]);
        var branches = [];
        specs.forEach(function (br, i) {
            var dir = br[0];
            var sx = dir < 0 ? x0 : x0 + tw - 1;
            var len = br[2];
            var px = [];
            var pts = [];
            var slope = i === 2 ? 0.12 : 0.22;
            for (var k = 0; k < len; k++) {
                var xx = sx + dir * k;
                var yy = br[1] - Math.round(k * slope);
                if (xx < sec.x0 - 40 || xx >= t.W) break;
                var th = k < len * 0.5 ? 3 : 2;
                for (var j = 0; j < th; j++) px.push([xx, yy + j, j === 0 ? 'bark_1' : j === th - 1 ? 'bark_3' : 'bark_2']);
                if (k > 4 && k < len - 3) pts.push([xx, yy - 1]);
                // 1 ドットの小枝
                if (k > 6 && k % 9 === 4) for (var tw2 = 1; tw2 < 4; tw2++) px.push([xx + dir * tw2, yy - tw2, 'bark_1']);
            }
            px.forEach(function (p) {
                g.set(p[0], p[1], p[2]);
            });
            // 足は、幹の付け根から線の端までに乗る。傾き tilt は、x が 1 増えるときの y の変化
            if (pts.length > 10) branches.push({ pts: dir < 0 ? pts.slice().reverse() : pts, i: i, px: px, hold: ends([[sx, 0], pts[pts.length - 1]]), tilt: -dir * slope });
        });
        // 樹冠
        var cx = x0 + tw / 2;
        // 茂った葉がない月は bareCrown の枝にし、若葉の 3 月と色づいた葉の残る 12 月は、その上に葉を少し重ねる
        if (bare) bareCrown(t, b, cx, crownBottom, crownW, 1333);
        if (leafy) {
            var clumps = small ? 4 : 7;
            for (var c = 0; c < clumps; c++) {
                var ox = (hash(c, 1321) - 0.5) * crownW * 0.8;
                var oy = -hash(c, 1327) * (crownBottom - b.y) * 0.7;
                var rx2 = crownW * (0.18 + hash(c, 1331) * 0.12);
                var ry2 = rx2 * 0.62;
                clump(t, b, cx + ox, crownBottom - ry2 * 0.6 + oy, rx2, ry2, 1333 + c, evergreen ? everKey : decidKey);
            }
        }
        // 幹の両縁・幹の正面・枝の上に区画を作成し、昼は樹冠より下の空中にも作成する。幹の正面には背面から描いたガが止まり、夜は幕が
        // ないときのみ作成する。登る生き物は at で線の上の方に配置し、根元の林床にいる生き物と重ならないようにする。rows は、足の中央を
        // 樹冠より下、体の全体を根元の土より上にする
        var trunkTop = crownBottom + 8;
        var trunkLen = base - 8 - trunkTop;
        var rows = [crownBottom, b.G - 1];
        if (trunkLen > 18) {
            if (opts.leftEdge) zoneIn(t, sec, { id: id + '-trunk-l', base: ['trunk'], kind: 'path', x: x0 - 1, y: trunkTop, w: 1, h: trunkLen, side: 'right', view: 'side', at: 0.75, rows: rows, run: ROOM.run });
            zoneIn(t, sec, { id: id + '-trunk-r', base: ['trunk'], kind: 'path', x: x0 + tw, y: trunkTop, w: 1, h: trunkLen, side: 'left', view: 'side', at: 0.75, rows: rows, run: ROOM.run });
            if (!t.night || !t.trapDrawn) zoneIn(t, sec, { id: id + '-trunk-f', role: 'trunk-front', base: ['trunk'], kind: 'path', x: x0 + Math.floor(tw / 2), y: trunkTop + 4, w: 1, h: trunkLen - 8, view: 'top', at: 0.6, rows: rows, run: ROOM.run });
        }
        branches.forEach(function (br) {
            zoneIn(t, sec, { id: id + '-branch-' + br.i, base: ['canopy'], kind: 'path', points: br.pts, up: 'left', view: 'side', hold: br.hold, tilt: br.tilt });
        });
        if (!small && !t.night) zoneIn(t, sec, { id: id + '-canopy-air', base: ['canopy'], kind: 'air', x: Math.round(cx - crownW / 2), y: crownBottom + 2, w: crownW, h: 28 });
        return {
            paintBranches: function () {
                branches.forEach(function (br) {
                    br.px.forEach(function (p) {
                        g.set(p[0], p[1], p[2]);
                    });
                });
            },
        };
    }
    // 葉のない落葉樹の樹冠。太枝 4 本と 1 ドットの小枝に、枯れ葉を数か所のみ描く。2 月は枯れ葉の代わりに芽を描き、3 月は枯れ葉なし
    function bareCrown(t, b, cx, crownBottom, crownW, seed) {
        var g = t.grid;
        var n = 4;
        var leaf = monthLook(t).leaf;
        var buds = leaf === 'buds';
        for (var i = 0; i < n; i++) {
            var ang = Math.PI * (0.22 + (0.56 * i) / (n - 1)) + (hash(i, seed) - 0.5) * 0.2;
            var len = (crownW * 0.5) * (0.7 + hash(i, seed + 1) * 0.3);
            var dx = -Math.cos(ang);
            var dy = -Math.sin(ang) * 0.75;
            var x = cx;
            var y = crownBottom - 4;
            for (var k = 0; k < len; k++) {
                var xx = Math.round(cx + dx * k);
                var yy = Math.round(crownBottom - 4 + dy * k);
                if (yy <= b.y) break;
                g.set(xx, yy, k < len * 0.45 ? 'bark_2' : 'bark_1');
                if (k < len * 0.3) g.set(xx, yy + 1, 'bark_3');
                if (k > 5 && k % 7 === 3) {
                    var s = hash(k, seed + i) < 0.5 ? -1 : 1;
                    for (var j = 1; j < 5; j++) g.set(xx + Math.round(dx * j) + s * Math.round(j / 2), yy - j, 'bark_1');
                    if (buds) g.set(xx + Math.round(dx * 5) + s * 3, yy - 5, 'bud');
                }
                x = xx;
                y = yy;
            }
            if (buds) {
                g.set(x, y - 1, 'bud');
                continue;
            }
            if (leaf === 'sprout') continue;
            if (hash(i, seed + 3) < 0.6) g.set(x, y - 1, 'leaf_1');
            if (hash(i, seed + 4) < 0.4) g.set(x - 2, y + 1, 'leaf_2');
        }
    }

    // 倒木を描き、上面の行を返す。左端は折れた形、右端は切り口の年輪で、上面に苔と枝の切り株を描く
    function fallenLog(t, b, x0, w, h) {
        var g = t.grid;
        var base = b.G + 2;
        var top = base - h;
        // 左の折れ口は列ごとに上下を欠き、裂けた繊維の形にする
        var brokeTop = [4, 2, 3, 1, 0, 1];
        var brokeBot = [3, 1, 2, 0, 0, 0];
        for (var x = x0; x < x0 + w; x++) {
            var i = x - x0;
            var end = x >= x0 + w - 3;
            var yTop = top + (i < brokeTop.length ? brokeTop[i] : 0) + (x === x0 + w - 4 ? 1 : 0);
            var yBot = base - (i < brokeBot.length ? brokeBot[i] : 0);
            for (var y = yTop; y < yBot; y++) {
                var v = (y - top + 0.5) / h;
                var key;
                if (end) {
                    var rr = Math.abs(y + 0.5 - (top + h / 2)) / (h / 2);
                    key = rr > 0.9 ? 'bark_3' : Math.floor(rr * 4) % 2 ? 'wood_1' : 'wood_0';
                    if (x === x0 + w - 1 && (y <= top || y >= base - 1)) continue;
                } else if (i < brokeTop.length && y === yTop) key = 'wood_1'; // 折れ口の明るい繊維
                else if (i < 2) key = cell(x, y, 1411) < 0.5 ? 'wood_1' : 'bark_2';
                else if (v < 0.12) key = noise2(1401, x, y, 5) < 0.45 ? 'moss_0' : 'bark_1';
                else if (v < 0.25) key = noise2(1403, x, y, 6) < 0.35 ? 'moss_1' : 'bark_1';
                else if (v > 0.82) key = 'bark_3';
                else key = 'bark_2';
                g.set(x, y, key);
            }
        }
        // 樹皮に 1 ドット幅の縦の割れを描く
        for (var cx = x0 + 8; cx < x0 + w - 5; cx += 5 + Math.floor(hash(cx, 1413) * 4)) {
            var len = 3 + Math.floor(hash(cx, 1415) * (h - 6));
            var cy = top + 3 + Math.floor(hash(cx, 1417) * 2);
            for (var k = 0; k < len && cy + k < base - 2; k++) g.set(cx + (k > len / 2 && hash(cx, 1419) < 0.5 ? 1 : 0), cy + k, 'bark_4');
        }
        // 折れ口の近くに、上へ 3 ドット伸びた枝の切り株
        var sx = x0 + 9;
        for (var s = 1; s <= 3; s++) {
            g.set(sx, top - s, s === 3 ? 'wood_1' : 'bark_2');
            g.set(sx + 1, top - s, s === 3 ? 'wood_0' : 'bark_3');
        }
        return top;
    }

    // 灯火採集の幕を描く。2 本の竿に張った綱から布を垂らし、灯りを幕の前に吊る。ガは灯りの下に止まり、field_plan.js が体の
    // 収まる範囲で最も上に配置する。描いたら true を返す
    function lightTrap(t, b, sec, x0, x1) {
        var g = t.grid;
        t.trapDrawn = true;
        var top = b.G - (b.big ? 61 : 50);
        var w = x1 - x0;
        var lx = Math.round(x0 + w * 0.5);
        for (var y = top - 4; y < b.G; y++) {
            g.set(x0, y, 'pole');
            g.set(x1, y, 'pole');
        }
        var ropeAt = function (x) {
            return top + Math.round(Math.sin((Math.PI * (x - x0)) / w) * 2) - 1;
        };
        for (var x = x0; x <= x1; x++) {
            var sag = ropeAt(x) + 1 - top;
            g.set(x, top + sag - 1, 'rope');
            if (x === x0 || x === x1) continue;
            for (var y2 = top + sag; y2 < b.G - 1; y2++) {
                // 灯りは上の真ん中にあり、近いほど明るい
                var dist = Math.sqrt((x - lx) * (x - lx) + (y2 - top - 4) * (y2 - top - 4) * 0.45);
                var key = dist < w * 0.45 ? 'sheet_0' : dist < w * 0.75 ? 'sheet_1' : 'sheet_2';
                if ((x - x0) % 9 === 4 && y2 > top + 3) key = key === 'sheet_0' ? 'sheet_1' : 'sheet_2';
                g.set(x, y2, key);
            }
        }
        for (var x2 = x0 - 2; x2 <= x1 + 5; x2++) g.set(x2, b.G - 1, x2 > x1 ? 'sheet_2' : 'sheet_1');
        for (var x3 = x1 + 6; x3 <= x1 + 14; x3++) if (cell(x3, 0, 1601) < 0.5) g.set(x3, b.G, 'sheet_2');
        // 灯りは綱から紐で吊り、生き物より手前の fg に描く。白い幕の上で灯りと分かるように、電球の上に暗い笠を描く
        var ly = ropeAt(lx) + 2;
        var fg = t.fg;
        fg.set(lx, ly - 1, 'rope');
        fg.set(lx - 2, ly, 'pole');
        fg.set(lx - 1, ly, 'pole');
        fg.set(lx, ly, 'pole');
        fg.set(lx + 1, ly, 'pole');
        fg.set(lx + 2, ly, 'pole');
        fg.set(lx - 1, ly + 1, 'lamp_d');
        fg.set(lx, ly + 1, 'lamp');
        fg.set(lx + 1, ly + 1, 'lamp_d');
        fg.set(lx - 1, ly + 2, 'lamp_d');
        fg.set(lx, ly + 2, 'lamp');
        fg.set(lx + 1, ly + 2, 'lamp_d');
        var mothTop = ly + 5;
        zoneIn(t, sec, { id: 'sheet-' + b.index, base: ['trunk', 'canopy'], kind: 'path', view: 'top', flyOnly: true, trap: true, fit: { type: 'sheet', x0: x0 + 2, x1: x1 - 2, y0: mothTop, y1: b.G - 4, top: true } });
        // 幕を囲む空中。灯りに寄ったガが飛ぶ
        zoneIn(t, sec, { id: 'trap-air-' + b.index, base: ['trunk', 'canopy'], kind: 'air', trap: true, x: Math.max(0, x0 - 10), y: Math.max(b.y + 4, top - 26), w: x1 - x0 + 20, h: 30 });
        return true;
    }

    // コガタコガネグモの円網を 1 ドットの糸で描く。左は背の高い草の茎、右は張り糸で低木の anchor へ張る。隠れ帯は描かない。
    // 網の中心に、背面から描いたクモの区画を 1 点で作成する
    function orbWeb(t, b, sec, w, anchor) {
        var gr = t.grid;
        var cx = w.cx;
        var cy = w.cy;
        var r = w.r;
        // 左の支えにする背の高い草の茎
        var sx = cx - r - 5;
        var stemH = b.G - (cy - r) + 6;
        for (var k = 0; k < stemH; k++) {
            var y = b.G - 1 - k;
            gr.set(sx + (k > stemH * 0.8 ? 1 : 0), y, k < 6 ? 'grass_2' : 'grass_1');
            if (k > 8 && k % 7 === 3) gr.set(sx + (k % 2 ? -1 : 1), y, 'grass_2');
        }
        var stemTop = b.G - stemH;
        var put = function (x, y, key) {
            if (isSkyLayer(gr.get(x, y))) gr.set(x, y, key);
        };
        var line = function (x0, y0, x1, y1, key) {
            var n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
            for (var i = 0; i <= n; i++) put(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), key);
        };
        // 張り糸は茎の先から網の上へ、網の右から低木へ張る。網の下から地面の草へ、茎から網の左へも張る
        line(sx + 1, stemTop + 2, cx - 3, cy - r, 'web_d');
        if (anchor) line(cx + r - 2, cy - 4, anchor[0], anchor[1], 'web_d');
        else line(cx + r - 2, cy - 4, cx + r + 8, b.G - 8, 'web_d');
        line(cx + 2, cy + r, cx + 8, b.G - 6, 'web_d');
        line(sx + 1, cy + 6, cx - r, cy + 4, 'web_d');
        // 縦糸
        var spokes = 9;
        for (var i = 0; i < spokes; i++) {
            var a = (Math.PI * 2 * i) / spokes + 0.2;
            line(cx, cy, Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * 0.95), 'web');
        }
        // 横糸の渦は外から内へ描き、中心の近くは開ける
        for (var s = 0; s < 360 * 5; s += 4) {
            var ang = (s * Math.PI) / 180;
            var rr = r - (s / 360) * 3.4;
            if (rr < 6) break;
            put(Math.round(cx + Math.cos(ang) * rr), Math.round(cy + Math.sin(ang) * rr * 0.95), 'web_d');
        }
        t.webs.push({ cx: cx, cy: cy, r: r });
        zoneIn(t, sec, { id: 'web-' + b.index, base: ['shrub', 'meadow'], web: true, kind: 'ground', view: 'top', x: cx, y: cy, w: 1, h: 1 });
    }

    // ───────── 描く ─────────

    function toImage(grid, look, doc) {
        var cv = doc.createElement('canvas');
        cv.width = grid.w;
        cv.height = grid.h;
        var ctx = cv.getContext('2d');
        var img = ctx.createImageData(grid.w, grid.h);
        var d = img.data;
        // 色の名前ごとの [r, g, b]。色のない名前は null。マスごとに色を求め直さない
        var seen = {};
        for (var i = 0; i < grid.k.length; i++) {
            var key = grid.k[i];
            if (!key) continue;
            var c = seen[key];
            if (c === undefined) {
                var hex = colorOf(key, look);
                c = seen[key] = hex ? rgb(hex) : null;
            }
            if (!c) continue;
            d[i * 4] = c[0];
            d[i * 4 + 1] = c[1];
            d[i * 4 + 2] = c[2];
            d[i * 4 + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        return cv;
    }
    function blit(canvas, src, dpx) {
        canvas.width = src.width * dpx;
        canvas.height = src.height * dpx;
        var ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(src, 0, 0, src.width * dpx, src.height * dpx);
    }
    function paint(canvas, t, dpx) {
        blit(canvas, toImage(t.grid, t.look, canvas.ownerDocument || document), dpx);
    }
    // いちばん上と下の行で最も多い色を {top, bottom} の '#rrggbb' で返す。ページの地を絵に続けるため
    function edges(t) {
        var most = function (y) {
            var n = {};
            var best = null;
            for (var x = 0; x < t.W; x++) {
                var k = t.grid.get(x, y);
                if (!k) continue;
                n[k] = (n[k] || 0) + 1;
                if (!best || n[k] > n[best]) best = k;
            }
            return best ? colorOf(best, t.look) : null;
        };
        return { top: most(0), bottom: most(t.H - 1) };
    }
    function paintFg(canvas, t, dpx) {
        blit(canvas, toImage(t.fg, t.look, canvas.ownerDocument || document), dpx);
    }

    // 重ねる canvas に水面のきらめきと川の流れを描く。tick は 0.25 秒ごとに 1 進み、きらめきは 2 組を 1 秒ごとに入れ替え、川の筋は
    // tick ごとに 1 ドット流れる。描き直すのは前に描いた所と今描く所のみ。canvas ごとの記録は、canvas に項目を追加せずに WeakMap に保持する
    var drawnOn = typeof WeakMap === 'function' ? new WeakMap() : null;
    var WATER = /^(sea_|pond_|st_)/;
    function animate(canvas, t, dpx, tick) {
        var ctx = canvas.getContext('2d');
        if (!ctx) return;
        var memo = drawnOn ? drawnOn.get(canvas) : null;
        var fresh = canvas.width !== t.W * dpx || canvas.height !== t.H * dpx || !memo || memo.t !== t;
        if (fresh) {
            canvas.width = t.W * dpx;
            canvas.height = t.H * dpx;
            memo = { t: t, last: [] };
            if (drawnOn) drawnOn.set(canvas, memo);
        }
        memo.last.forEach(function (r) {
            ctx.clearRect(r[0], r[1], r[2], r[3]);
        });
        var drawn = [];
        var rect = function (x, y, w, h) {
            ctx.fillRect(x * dpx, y * dpx, w * dpx, h * dpx);
            drawn.push([x * dpx, y * dpx, w * dpx, h * dpx]);
        };
        // 水の canvas は地形より手前に重なるので、水に立つ岩・杭・ガマには描かない
        var wetRect = function (x, y, w) {
            for (var i = 0; i < w; i++) if (WATER.test(t.grid.get(x + i, y) || '')) rect(x + i, y, 1, 1);
        };
        var set = Math.floor(tick / 4) % 2;
        var fx = t.look.fx || {};
        // 風の日は、昼に雲が 0.25 秒に 1 ドット左へ流れる。空の画素と月の上にのみ描き、木の向こうと月の手前を流れるようにする
        if (t.drift && t.drift.length) {
            var loop = t.W + 120;
            var off = tick % loop;
            ['cloud', 'cloud_s'].forEach(function (key) {
                ctx.fillStyle = colorOf(key, t.look);
                t.drift.forEach(function (c) {
                    if (c[2] !== key) return;
                    var cx = wrap(c[0] - off + 60, loop) - 60;
                    if (cx < 0 || cx >= t.W) return;
                    var under = t.grid.get(cx, c[1]);
                    if (!(skyish(under) || under === 'moon' || under === 'moon_s')) return;
                    rect(cx, c[1], 1, 1);
                });
            });
        }
        // 風の日は 0.5 秒ごとに、草の先と樹冠の縁を風下の左へ 1 ドットずらした形と元の形を入れ替える
        if (t.sway && t.sway.length && Math.floor(tick / 2) % 2 === 1) {
            t.sway.forEach(function (s) {
                ctx.fillStyle = colorOf(s[2], t.look);
                rect(s[0] - 1, s[1], 1, 1);
                ctx.fillStyle = colorOf(s[4] || s[3], t.look);
                rect(s[0], s[1], 1, 1);
            });
        }
        // きらめきは日の当たる天気のみ
        if (fx.glint !== false) {
            ctx.fillStyle = colorOf('glint', t.look);
            t.glints.forEach(function (gl) {
                if (gl.set === set) wetRect(gl.x, gl.y, gl.w);
            });
        }
        ctx.fillStyle = colorOf('st_0', t.look);
        t.flows.forEach(function (f, n) {
            var span = f.x1 - f.x0;
            if (span < 8) return;
            var count = f.riffle ? 2 : 3;
            for (var k = 0; k < count; k++) {
                // 流れは海のある左へ
                var pos = wrap(k * Math.round(span / count) - tick + n * 5, span);
                wetRect(f.x0 + pos, f.y + 1 + (k % 2) + (f.riffle ? 0 : 1), f.riffle ? 2 : 3);
            }
        });
        // 雨の輪は 6 刻みの周期で、跳ねた 1 ドット・両側へ広がる 2 ドット・さらに外の 2 ドットの順に描く
        if (fx.rings) {
            if (!memo.spots) memo.spots = waterSpots(t);
            if (memo.spots.length) {
                ctx.fillStyle = colorOf('foam', t.look);
                for (var j = 0; j < fx.rings * Math.max(1, Math.round(t.W / 240)); j++) {
                    var at = tick + j * 2;
                    var age = at % 6;
                    if (age > 2) continue;
                    var sp = memo.spots[Math.floor(hash(j, Math.floor(at / 6) * 7 + 1) * memo.spots.length)];
                    if (age === 0) rect(sp[0], sp[1] - 1, 1, 1);
                    else {
                        rect(sp[0] - age, sp[1], 1, 1);
                        rect(sp[0] + age, sp[1], 1, 1);
                    }
                }
            }
        }
        memo.last = drawn;
    }
    // 雨の輪を描ける水面の点 [x, y]。両側 3 ドットまで同じ高さの水面が続く所
    function waterSpots(t) {
        var out = [];
        t.bands.forEach(function (b) {
            for (var x = 3; x < t.W - 3; x++) {
                var y = b.wat[x];
                if (y < 0 || b.top[x] <= y || !isSkyLayer(t.grid.get(x, y - 1))) continue;
                var flat = true;
                for (var d = -3; d <= 3 && flat; d++) flat = b.wat[x + d] === y && b.top[x + d] > y && WATER.test(t.grid.get(x + d, y) || '');
                if (flat) out.push([x, y]);
            }
        });
        return out;
    }

    // ───────── 降るものと風の落ち葉: 生き物より手前にある天気の canvas に描く ─────────
    // drops の種類ごとの値。per は粒 1 つに割り当てる段のドット数、speed は 0.1 秒に落ちるドット数、len は粒の長さ
    var DROPS = {
        rain: { per: 520, speed: 6, len: 3 },
        heavy: { per: 210, speed: 8, len: 5 },
        snow: { per: 520, speed: 0.55, len: 1 },
        leaves: { per: 2400, speed: 2.6, len: 1 },
    };
    // tick は 0.1 秒ごとに 1 進み、粒の位置は tick と粒の番号のみから算出する。停止したときは最後の絵が残る。
    // 段の中で地表と水面より上にのみ描く
    function particles(canvas, t, dpx, tick) {
        var kind = t.look.fx && t.look.fx.drops;
        var colors = kind === 'leaves' ? monthLook(t).gust : null;
        if (!kind || (kind === 'leaves' && !colors)) {
            if (canvas.width || canvas.height) {
                canvas.width = 0;
                canvas.height = 0;
            }
            return false;
        }
        var ctx = canvas.getContext('2d');
        if (!ctx) return false;
        if (canvas.width !== t.W * dpx || canvas.height !== t.H * dpx) {
            canvas.width = t.W * dpx;
            canvas.height = t.H * dpx;
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        var D = DROPS[kind];
        var lk = t.look;
        // 段ごとに、空を塗り始める行より 1 つ上から降らせる
        var dot = function (x, y, b) {
            x = Math.round(x);
            y = Math.round(y);
            if (x < 0 || x >= t.W || y < b.skyTop || y >= b.bottom || y >= surfaceAt(b, x)) return;
            ctx.fillRect(x * dpx, y * dpx, dpx, dpx);
        };
        t.bands.forEach(function (b) {
            var top = b.skyTop - 1;
            var h = b.bottom - top;
            var n = Math.max(4, Math.round((t.W * h) / D.per));
            var span = h + 12;
            for (var i = 0; i < n; i++) {
                var x0 = hash(i, 1601 + b.index) * (t.W + 40);
                var y0 = hash(i, 1607 + b.index) * span;
                if (kind === 'snow') {
                    // ゆっくり落ち、左右に揺れる。4 粒に 1 粒は 2 × 2
                    var sp = D.speed * (0.7 + hash(i, 1613) * 0.6);
                    var fy = top + wrap(y0 + tick * sp, span);
                    var fxp = wrap(x0 - tick * 0.12 + Math.sin(tick * 0.06 + i) * 1.6, t.W + 40) - 20;
                    ctx.fillStyle = colorOf('flake', lk);
                    dot(fxp, fy, b);
                    if (hash(i, 1619) < 0.25) {
                        dot(fxp + 1, fy, b);
                        dot(fxp, fy + 1, b);
                        dot(fxp + 1, fy + 1, b);
                    }
                } else if (kind === 'leaves') {
                    // 林のある右から左へ流れ、上下に波打ちながら少しずつ下がる
                    var lx = wrap(x0 - tick * D.speed * (0.8 + hash(i, 1621) * 0.5), t.W + 40) - 20;
                    var base = b.y + 10 + hash(i, 1627) * (b.G - b.y - 24);
                    var ly = base + Math.sin(tick * 0.35 + i * 1.7) * 3 + (((t.W + 40 - lx) / (t.W + 40)) * 8);
                    ctx.fillStyle = colorOf(colors[i % colors.length], lk);
                    dot(lx, ly, b);
                    if (Math.floor(tick / 3 + i) % 2) dot(lx + 1, ly, b);
                    else dot(lx, ly + 1, b);
                } else {
                    // 雨は少し左へ傾いた線にし、下端の 1 ドットを明るい色にする
                    var ry = top + wrap(y0 + tick * D.speed, span);
                    var rx = wrap(x0 - (ry - top) / 3, t.W + 40) - 20;
                    for (var k = 0; k < D.len; k++) {
                        ctx.fillStyle = colorOf(k ? 'rain_1' : 'rain_0', lk);
                        dot(rx + k / 3, ry - k, b);
                    }
                }
            }
        });
        return true;
    }

    root.FieldTerrain = {
        build: build,
        prepare: prepare,
        finish: finish,
        bands: function (W) {
            return bandSpecs(Math.max(120, W | 0)).length;
        },
        bandSpecs: bandSpecs,
        paint: paint,
        paintFg: paintFg,
        edges: edges,
        animate: animate,
        particles: particles,
        fitWater: fitWater,
        carvedRests: carvedRests,
        moonTo: moonTo,
        // 色と光は FieldColors と同じ。呼ぶ所を変えないため、ここでも公開する
        look: lookOf,
        colorOf: colorOf,
        TIMES: Colors.TIMES,
        WEATHERS: Colors.WEATHERS,
        COL: Colors.COL,
    };
})(window);
