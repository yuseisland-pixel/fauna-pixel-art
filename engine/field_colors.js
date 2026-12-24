/*
 * フィールドの色と光。時間帯と天気から色の算出方法 look を決定し、色の名前ごとに今の色を返す。
 * 読む順は tools/lib/payload.py の FIELD_SCRIPTS で、field_terrain.js より前に読む。
 *
 *   var look = FieldColors.look(cond);       // cond は FieldConditions.normalize の形
 *   FieldColors.colorOf('soil', look);       // '#rrggbb'
 */
(function (root) {
    'use strict';

    function clamp(v, a, b) {
        return v < a ? a : v > b ? b : v;
    }

    // ───────── 色: [昼, 夜] ─────────
    var COL = {
        sky: ['#d2d9cb', '#232234'],
        cloud: ['#e3e7dd', '#2b2b3e'],
        cloud_s: ['#c9d1c3', '#27273a'],
        star: ['#d2d9cb', '#e3e0cb'],
        star_d: ['#d2d9cb', '#8e8ba1'],
        moon: ['#d2d9cb', '#efe3a8'],
        moon_s: ['#d2d9cb', '#cbbf87'],
        frame: ['#4f4957', '#a9a5b6'],
        // 海
        sea_0: ['#9cbcaf', '#3a5260'],
        sea_1: ['#7a9f98', '#2d4350'],
        sea_2: ['#5e8682', '#253945'],
        sea_3: ['#4a7270', '#1f303b'],
        sea_4: ['#3a5f60', '#1a2832'],
        sea_5: ['#2c4b4e', '#15212a'],
        foam: ['#e6ece3', '#7b8c96'],
        glint: ['#c3d6cd', '#5d7684'],
        weed_1: ['#6d7c3e', '#2c3326'],
        weed_2: ['#525f2e', '#232a20'],
        weed_3: ['#8b5a32', '#33282a'],
        // 池
        pond_0: ['#a3b8a0', '#3a4c4e'],
        pond_1: ['#6f8f7a', '#2a3c3c'],
        pond_2: ['#587a67', '#223233'],
        pond_3: ['#46654f', '#1c292a'],
        mud: ['#4a3d30', '#1a1619'],
        mud_l: ['#5f4f3c', '#221d20'],
        // 川
        st_0: ['#b9cfc6', '#47606a'],
        st_1: ['#8db0a8', '#304854'],
        st_2: ['#6f9690', '#283d48'],
        st_3: ['#5a807b', '#21333e'],
        // 岩
        rock_0: ['#b4b1a5', '#55545e'],
        rock_1: ['#9d9a8e', '#494851'],
        rock_2: ['#838075', '#3e3d46'],
        rock_3: ['#69665e', '#33323a'],
        rock_4: ['#504d48', '#28272e'],
        barn: ['#d9d3c2', '#64626a'],
        // 砂・礫
        sand_0: ['#e6dcc2', '#5e594f'],
        sand_1: ['#d5c6a8', '#524d45'],
        sand_2: ['#bfac8a', '#47423c'],
        sand_3: ['#a08b6b', '#3b3733'],
        // 濡れた砂とその斑。sand_2 と sand_3 の間の色で、土の茶と区別する
        sand_w: ['#b09b7b', '#423d38'],
        sand_v: ['#a69171', '#3e3934'],
        shell: ['#f3efe4', '#77736b'],
        peb_0: ['#c1b49d', '#5a5049'],
        peb_1: ['#9d8d74', '#4a3e3d'],
        peb_2: ['#76664f', '#3b3132'],
        // 土
        humus: ['#3b2d25', '#17141a'],
        humus_l: ['#4c3a2d', '#1d191f'],
        soil: ['#5f4634', '#2d2529'],
        soil_d: ['#4f3a2b', '#262024'],
        soil_l: ['#715540', '#352c2f'],
        bed: ['#55504a', '#2a272c'],
        bed_d: ['#45413c', '#222025'],
        void_0: ['#241a15', '#0b090d'],
        void_1: ['#30231b', '#100d12'],
        // 草
        grass_0: ['#b6bf7d', '#46503c'],
        grass_1: ['#879a59', '#36422f'],
        grass_2: ['#5d7343', '#2b3628'],
        grass_3: ['#3a5236', '#202a22'],
        dry_0: ['#d3c08a', '#4f4a3c'],
        dry_1: ['#b59c63', '#443e33'],
        dry_2: ['#8d7447', '#39332c'],
        // 落ち葉。夜の値は 1 段明るくし、クロイロコウガイビルのような体の暗い生き物を夜の林床でも落ち葉と見分けられるようにする
        leaf_0: ['#b89d79', '#4d433d'],
        leaf_1: ['#8b6b4b', '#423835'],
        leaf_2: ['#6c5039', '#382f2f'],
        leaf_3: ['#98792f', '#463d30'],
        leaf_4: ['#8f4a35', '#432f31'],
        leaf_5: ['#c47f49', '#4f3b33'],
        // 樹冠
        cano_0: ['#b6bf7d', '#3d4838'],
        cano_1: ['#879a59', '#33402f'],
        cano_2: ['#5d7343', '#2a3528'],
        cano_3: ['#3a5236', '#212b22'],
        cano_4: ['#243428', '#19211b'],
        // 幹・枝・倒木
        bark_1: ['#7b6450', '#383031'],
        bark_2: ['#5e4a3b', '#2e2729'],
        bark_3: ['#45362c', '#252022'],
        bark_4: ['#33271f', '#1d191b'],
        wood_0: ['#d8c39a', '#5b5245'],
        wood_1: ['#bb9f72', '#4d453b'],
        moss_0: ['#a0ae5c', '#3b4433'],
        moss_1: ['#748a3c', '#2f3829'],
        // 落葉樹の冬芽
        bud: ['#9c5e48', '#4a3436'],
        // 花
        fl_w: ['#efeadb', '#6f6d68'],
        fl_p: ['#dcb1a6', '#64545a'],
        fl_y: ['#e3c766', '#635a3e'],
        fl_v: ['#a690b8', '#4c4558'],
        // ガマ
        reed_0: ['#a3ad6a', '#3d4535'],
        reed_1: ['#7d8c48', '#323a2c'],
        reed_2: ['#5a6834', '#283024'],
        cat_0: ['#8a6440', '#33292a'],
        cat_1: ['#6a4a2e', '#2a2224'],
        // 灯りに照らされた灯火採集の幕。夜のみ使用する
        sheet_0: ['#f2efe0', '#ece8d2'],
        sheet_1: ['#dcd8c4', '#c9c4ac'],
        sheet_2: ['#bdb8a2', '#9f9a84'],
        pole: ['#4f4957', '#4a4656'],
        lamp: ['#efe3a8', '#fbf3c6'],
        lamp_d: ['#cfc38a', '#d9ce98'],
        rope: ['#8d8a7b', '#6e6b78'],
        // クモの網。夜は懐中電灯に光る
        web: ['#f3f4ec', '#a7a4b8'],
        web_d: ['#e4e8de', '#6c6a7e'],
        // 天気: 積もった雪とその陰、雨粒の先と筋、雪の粒
        snow: ['#eef0ea', '#a5a8ba'],
        snow_s: ['#d3d9db', '#80849a'],
        rain_0: ['#e8eff0', '#a3a9bf'],
        rain_1: ['#8796a0', '#5f6680'],
        flake: ['#fafbf8', '#dcdfea'],
    };

    // ───────── 時間帯の光 ─────────
    // SKY には時間帯ごとに色の算出方法と空の値がある。色の表は書かずに COL の昼と夜の値から算出する。night は夜の値を使用するか、
    // toward は昼の値を夜の値へ寄せる割合、warm は暖かい色 WARM を混ぜる割合。creatures が true なら生き物の色も同じように寄せる
    var WARM = '#e0985e';
    // sky は空の色。stars は all・bright・first で、夜の星・明るい星のみ・一番星のみ。
    // moon は月を描くかで、昼は空に近い淡い色にする。glow は地平の明るさで、side は日の出の sea か日の入りの forest、rows は
    // 地平から上へ [色, 行の数, 届く幅の割合]。sun は低い日の色
    var NAVY = [
        ['#3a4466', 2, 1.2],
        ['#30364f', 3, 0.85],
    ];
    var SKY = {
        late_night: { night: true, sky: '#232234', stars: 'all', moon: true },
        predawn: { night: true, sky: '#2a2a3f', stars: 'bright', moon: true, glow: { side: 'sea', rows: NAVY } },
        dawn: {
            toward: 0.3,
            warm: 0.08,
            creatures: true,
            sky: '#bcbccf',
            glow: {
                side: 'sea',
                rows: [
                    ['#eed8a3', 2, 1.3],
                    ['#e4b39b', 3, 1.1],
                    ['#d2bcc2', 3, 0.85],
                ],
            },
            sun: '#f6e6b2',
            moon: true,
        },
        morning: { sky: '#c6d3d1', moon: true },
        midday: { sky: '#d2d9cb', moon: true },
        afternoon: { warm: 0.05, sky: '#d8d8bd', moon: true },
        sunset: {
            toward: 0.3,
            warm: 0.08,
            creatures: true,
            sky: '#bcaec4',
            glow: {
                side: 'forest',
                rows: [
                    ['#dc8c68', 3, 1.0],
                    ['#d6a596', 4, 0.85],
                    ['#c9adbb', 4, 0.65],
                ],
            },
            sun: '#f1c98c',
            moon: true,
        },
        dusk: { night: true, sky: '#232234', stars: 'first', moon: true, glow: { side: 'forest', rows: NAVY } },
        night: { night: true, sky: '#232234', stars: 'all', moon: true },
    };
    // 昼の月を寄せる白
    var DAY_MOON = '#f6f6ee';
    // 空の色から算出する色の名前。空と雲
    var SKY_KEYS = ['sky', 'cloud', 'cloud_s'];
    function hexOf(c) {
        return (
            '#' +
            c
                .map(function (v) {
                    var s = clamp(Math.round(v), 0, 255).toString(16);
                    return s.length < 2 ? '0' + s : s;
                })
                .join('')
        );
    }
    function mixHex(a, b, k) {
        var p = rgb(a);
        var q = rgb(b);
        return hexOf(
            p.map(function (v, i) {
                return v + (q[i] - v) * k;
            }),
        );
    }
    function scaleHex(a, k) {
        return hexOf(
            rgb(a).map(function (v) {
                return v * k;
            }),
        );
    }

    // ───────── 天気 ─────────
    // gray は空を灰色へ寄せる割合。灰色の明るさは、空の明るさに昼は day、夜は night を掛けた値。night は街の明かりで雲が明るく
    // 見えるので 1 を超える。deck は空を覆う雲の厚さで、段の上端から地表までを 1 とした割合。glow は地平の明るさを空の色へ寄せる
    // 割合で、1 なら描かない。dim は昼の地形を夜の色へ、wet は濡れた色へ、muddy は川を濁った色へ寄せる割合。puddles は幅 480 ドット
    // あたりに描く水たまりの数、rings は雨の輪を描く数の目安、caps は白波
    var WEATHER = {
        clear: {},
        cloudy: { gray: 0.7, day: 0.93, night: 1.25, deck: 0.45, sun: false, stars: false, glow: 0.55, glint: false, dim: 0.06 },
        rain: { gray: 0.82, day: 0.82, night: 1.18, deck: 0.52, sun: false, stars: false, glow: 0.8, glint: false, dim: 0.12, wet: 0.08, puddles: 4, drops: 'rain', rings: 3 },
        heavy_rain: { gray: 0.88, day: 0.7, night: 1.1, deck: 0.6, sun: false, stars: false, glow: 1, glint: false, dim: 0.2, wet: 0.08, muddy: 0.6, puddles: 7, drops: 'heavy', rings: 6 },
        snow: { gray: 0.85, day: 0.8, night: 1.4, deck: 0.45, sun: false, stars: false, glow: 0.8, glint: false, dim: 0.05, snow: true, drops: 'snow' },
        fog: { gray: 0.75, day: 1.05, night: 1.6, sun: false, stars: false, glow: 1, glint: false, fog: true },
        wind: { clouds: 'streak', caps: true, drops: 'leaves', sway: true },
        after_rain: { gray: 0.35, day: 0.97, night: 1.1, deck: 0.3, gaps: true, stars: 'bright', glow: 0.3, dim: 0.03, wet: 0.1, puddles: 4 },
    };
    // 濡れた色にする色の名前と、濁った川の色 [昼, 夜]
    var WET = /^(soil|humus|sand|peb|leaf|grass|dry|rock|bark|wood|moss|mud|bed)/;
    var MUD = ['#8f7b58', '#38322f'];
    // 時間帯に応じた空の色 hex から天気に合わせた空の色を算出する
    function weatherSky(hex, wx, base) {
        if (!wx.gray) return hex;
        var c = rgb(hex);
        var g = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) * (base ? wx.night : wx.day);
        return hexOf(
            c.map(function (v, i) {
                return v + (g + (i === 2 ? 3 : 0) - v) * wx.gray;
            }),
        );
    }
    // 条件の time と weather から地形の色と空の算出方法を決定する。time がないか night と合わなければ夜は night、昼は midday にし、
    // WEATHER にない天気は晴れにする
    function lookOf(cond) {
        var night = !!(cond && cond.night);
        var key = cond && SKY[cond.time] && !!SKY[cond.time].night === night ? cond.time : night ? 'night' : 'midday';
        var wkey = cond && WEATHER.hasOwnProperty(cond.weather) ? cond.weather : 'clear';
        var wx = WEATHER[wkey];
        var tn = SKY[key];
        var base = tn.night ? 1 : 0;
        // 生き物の色は時間帯のみで寄せる。地形は昼に天気の暗さを加え、日を隠す天気では朝と夕の暖かい色を半分にする
        var timeTone = tn.toward || tn.warm ? { night: tn.toward || 0, mix: WARM, amount: tn.warm || 0 } : null;
        var toward = Math.min(1, (tn.toward || 0) + (base ? 0 : wx.dim || 0));
        var warm = (tn.warm || 0) * (wx.sun === false ? 0.5 : 1);
        var tone = toward || warm ? { night: toward, mix: WARM, amount: warm } : null;
        var skyHex = weatherSky(tn.sky, wx, base);
        var glow = tn.glow && !(wx.glow >= 1) ? tn.glow : null;
        var sk = {
            sky: skyHex,
            stars: wx.stars === false ? null : wx.stars === 'bright' && tn.stars === 'all' ? 'bright' : tn.stars || null,
            moon: wx.stars === false ? false : !!tn.moon,
            glow: glow,
            sun: wx.sun === false ? null : tn.sun || null,
        };
        // 雲の色は空の色に COL の空と雲の差を加えて算出する
        var colors = {};
        var skyRgb = rgb(skyHex);
        var baseSky = rgb(COL.sky[base]);
        SKY_KEYS.forEach(function (k) {
            var c = rgb(COL[k][base]);
            colors[k] = hexOf(
                [0, 1, 2].map(function (i) {
                    return skyRgb[i] + c[i] - baseSky[i];
                }),
            );
        });
        // 空を覆う雲と下の縁。昼は空より暗く、夜は街の明かりで明るい
        if (wx.deck) {
            colors.deck = scaleHex(skyHex, base ? 1.16 : 0.93);
            colors.deck_s = scaleHex(skyHex, base ? 1.26 : 0.87);
        }
        // 空を映す水たまりと霧
        colors.puddle = mixHex(skyHex, base ? '#56677a' : '#6f8a93', base ? 0.35 : 0.3);
        // 昼の月は空の色を白へ寄せた淡い色と縁にする。夜は COL の夜の色
        if (!base) {
            colors.moon = mixHex(skyHex, DAY_MOON, 0.55);
            colors.moon_s = mixHex(skyHex, DAY_MOON, 0.3);
        }
        colors.puddle_d = mixHex(skyHex, base ? '#1c2129' : '#4e626b', 0.5);
        if (wx.fog) colors.fog = skyHex;
        (glow ? glow.rows : []).forEach(function (r, i) {
            colors['glow_' + i] = wx.glow ? mixHex(r[0], skyHex, wx.glow) : r[0];
        });
        if (sk.sun) colors.sun = sk.sun;
        return {
            key: key,
            night: !!tn.night,
            base: base,
            tone: tone,
            wet: base ? 0 : wx.wet || 0,
            // 生き物の色を寄せる値。fauna.js の tone に渡し、なければ null
            creatures: tn.creatures ? timeTone : null,
            sky: sk,
            colors: colors,
            weather: wkey,
            fx: wx,
            // 雪が止んだ後も地面に残る白。色は変えないので id に含めない
            ground: cond && cond.ground === 'snow' ? 'snow' : 'bare',
            id: key + '/' + wkey,
        };
    }

    // ───────── 今の色 ─────────

    var rgbCache = {};
    function rgb(hex) {
        if (rgbCache[hex]) return rgbCache[hex];
        var v = parseInt(hex.slice(1), 16);
        rgbCache[hex] = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
        return rgbCache[hex];
    }
    // 色の名前から今の色を '#rrggbb' で返す。空・雲・日などは look の色を使用し、ほかは COL の値に、昼のみ時間帯と天気の寄せ方と
    // 濡れた色を掛ける。濁った川は泥の色へ寄せる。look がなければ昼の晴れ
    var toned = {};
    function colorOf(key, look) {
        var lk = look || lookOf(null);
        if (lk.colors[key]) return lk.colors[key];
        var c = COL[key];
        if (!c) return null;
        var wet = !lk.base && lk.wet && WET.test(key);
        var muddy = lk.fx && lk.fx.muddy && /^st_/.test(key) ? lk.fx.muddy : 0;
        if (!muddy && (lk.base || (!lk.tone && !wet))) return c[lk.base];
        var id = key + '|' + lk.id;
        if (!(id in toned)) {
            var hex = c[lk.base];
            if (!lk.base) {
                var tn = lk.tone || { night: 0, mix: WARM, amount: 0 };
                if (wet) tn = { night: Math.min(1, tn.night + lk.wet), mix: tn.mix, amount: tn.amount };
                var F = root.Fauna;
                var v = F && F.tone ? F.tone(c[0], c[1], tn) : null;
                if (v) hex = hexOf(v);
            }
            toned[id] = muddy ? mixHex(hex, MUD[lk.base], muddy) : hex;
        }
        return toned[id];
    }

    root.FieldColors = {
        COL: COL,
        // 時間帯と天気の光 {key, night, weather, fx, sky, colors, tone, wet, creatures}。fx は WEATHER の値
        look: lookOf,
        colorOf: colorOf,
        rgb: rgb,
        TIMES: Object.keys(SKY),
        WEATHERS: Object.keys(WEATHER),
    };
})(window);
