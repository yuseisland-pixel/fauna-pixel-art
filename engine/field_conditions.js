/*
 * フィールドの条件を 1 つの形に統一する。循環のステップを生成し、生き物ごとに効果を求める。
 * ページの JS より前に読む。DOM にも通信にも触れないので、node からも require で読める。
 * 条件への反応の書き方は docs/format.md。使い方の field は、時刻 now・太陽の地点 sun・循環 cycle を含むデータ。
 * 条件の形は次のとおりで、normalize が返す。ほかのファイルはこの形のみを読み、書き換えない。
 *   { v: 1, season: '11', month: 11, time: 'midday', night: false, weather: 'clear', ground: 'bare',
 *     temp: 'mild', moon: 'full', moonlight: 'none', dryness: 'normal', dev: 'normal', clock: '2026-11-15T12:00',
 *     moonAge: 14.77, moonSky: { alt: -32.5, az: 351.2, lit: 0.998, limb: -88.1 } }
 *   - season は月を表す数の文字、month は同じ月の数。night は time から求める
 *   - ground・dryness・dev・temp・moon・moonlight がなければ、デフォルト値か、ほかの欄と東京の平年値と clock の時刻から補完する
 *   - moonSky は clock の時刻に VOCAB.moon.place から見た月。alt・az・limb は度、lit は 0〜1 で。
 *     moon を選択した固定の条件では、その満ち欠けの中央に当たる月にする。moonAge は月齢の日数で、normalize を 2 回通しても月を変えない
 *   - clock は乱数の種にする日本時間の日時で、画面には表示しない
 *
 *   var cond = FieldConditions.normalize({ season: '1', time: 'night' });
 *   var now = FieldConditions.clock(field);                  // 渡された時刻 field.now で、端末の時計がずれた分を補正する
 *   var real = FieldConditions.real(now(), null, field.sun); // 今の条件
 *   var cyc = FieldConditions.cycle(field.cycle, field.sun); // 循環の順番
 *   var i = cyc.start(now());                                // 今の月と時間帯に合うステップの番号
 *   cyc.steps[i]; i = cyc.next(i); i = cyc.prev(i);          // 隣のステップとは季節・時間帯・天気のどれか 1 つのみが違う
 *   FieldConditions.changed(a, b);                           // 値の違う要素の名前
 *   FieldConditions.effect(actor, cond);                     // 生き物の効果 {w, mode, habitats, shelter, anim, speed, pace}
 */
(function (root) {
    'use strict';

    var VERSION = 1;
    var JST_MS = 9 * 3600000;
    var DAY_MS = 86400000;

    // ───────── 語彙 ─────────
    // fauna/field_conditions.json から日本語名を除いた値。

    var VOCAB = {
        version: 1,
        place: { lat: 35.7, lon: 139.7 },
        moon: {
            place: { lat: 35.7, lon: 139.7 },
            horizon: -0.59,
            lux: 0.313,
            extinction: 0.28,
            covered: ['cloudy', 'rain', 'heavy_rain', 'snow', 'fog'],
        },
        factors: [
            {
                key: 'season',
                values: [
                    { key: '1' },
                    { key: '2' },
                    { key: '3' },
                    { key: '4' },
                    { key: '5' },
                    { key: '6' },
                    { key: '7' },
                    { key: '8' },
                    { key: '9' },
                    { key: '10' },
                    { key: '11' },
                    { key: '12' },
                ],
            },
            {
                key: 'time',
                values: [
                    { key: 'late_night', half: 'am', sun: [null, -12], hours: null, night: true },
                    { key: 'predawn', half: 'am', sun: [-12, -6], hours: null, night: true },
                    { key: 'dawn', half: 'am', sun: [-6, 6], hours: null, night: false },
                    { key: 'morning', half: null, sun: [6, null], hours: [null, 9], night: false },
                    { key: 'midday', half: null, sun: [6, null], hours: [9, 15], night: false },
                    { key: 'afternoon', half: null, sun: [6, null], hours: [15, null], night: false },
                    { key: 'sunset', half: 'pm', sun: [-6, 6], hours: null, night: false },
                    { key: 'dusk', half: 'pm', sun: [-12, -6], hours: null, night: true },
                    { key: 'night', half: 'pm', sun: [null, -12], hours: null, night: true },
                ],
            },
            {
                key: 'weather',
                values: [
                    { key: 'clear' },
                    { key: 'cloudy' },
                    { key: 'rain' },
                    { key: 'heavy_rain' },
                    { key: 'snow' },
                    { key: 'fog' },
                    { key: 'wind' },
                    { key: 'after_rain' },
                ],
            },
            { key: 'ground', values: [{ key: 'bare' }, { key: 'snow' }] },
            {
                key: 'temp',
                values: [
                    { key: 'freezing', max: 0 },
                    { key: 'cold', max: 10 },
                    { key: 'cool', max: 15 },
                    { key: 'mild', max: 25 },
                    { key: 'hot', max: 30 },
                    { key: 'very_hot', max: null },
                ],
            },
            {
                key: 'moon',
                values: [
                    { key: 'new' },
                    { key: 'waxing_crescent' },
                    { key: 'first_quarter' },
                    { key: 'waxing_gibbous' },
                    { key: 'full' },
                    { key: 'waning_gibbous' },
                    { key: 'last_quarter' },
                    { key: 'waning_crescent' },
                ],
            },
            { key: 'moonlight', values: [{ key: 'none' }, { key: 'dim', lux: 0.001 }, { key: 'bright', lux: 0.03 }] },
            { key: 'dryness', values: [{ key: 'normal' }, { key: 'dry' }] },
            { key: 'dev', values: [{ key: 'colder' }, { key: 'normal' }, { key: 'warmer' }] },
        ],
        defaults: { season: '4', time: 'midday', weather: 'clear', ground: 'bare', dryness: 'normal', dev: 'normal' },
        climate: {
            tmax: [9.8, 10.9, 14.2, 19.4, 23.6, 26.1, 29.9, 31.3, 27.5, 22.0, 16.7, 12.0],
            tmin: [1.2, 2.1, 5.0, 9.8, 14.6, 18.5, 22.4, 23.5, 20.3, 14.8, 8.8, 3.8],
            diurnal: {
                late_night: 0.15,
                predawn: 0.05,
                dawn: 0,
                morning: 0.3,
                midday: 0.95,
                afternoon: 0.8,
                sunset: 0.55,
                dusk: 0.4,
                night: 0.28,
            },
            snow_max: 2,
        },
        cycle: {
            patterns: {
                day: {
                    steps: ['time', 'time', 'season', 'w1', 'time', 'time', 'w2', 'time', 'time', 'time', 'time', 'time'],
                    times: ['dawn', 'morning', 'midday', 'afternoon', 'sunset', 'dusk', 'night', 'late_night', 'predawn'],
                },
                short: {
                    steps: ['time', 'time', 'season', 'w1', 'time', 'w2', 'time'],
                    times: ['dawn', 'midday', 'sunset', 'night'],
                    match: {
                        late_night: 'night',
                        predawn: 'night',
                        dawn: 'dawn',
                        morning: 'midday',
                        midday: 'midday',
                        afternoon: 'sunset',
                        sunset: 'sunset',
                        dusk: 'night',
                        night: 'night',
                    },
                },
                month_night: {
                    steps: ['time', 'season'],
                    times: ['midday', 'night'],
                    weather: 'clear',
                    match: {
                        late_night: 'night',
                        predawn: 'night',
                        dawn: 'midday',
                        morning: 'midday',
                        midday: 'midday',
                        afternoon: 'midday',
                        sunset: 'midday',
                        dusk: 'night',
                        night: 'night',
                    },
                },
            },
            first: 4,
            days: {
                1: ['clear', 'cloudy'],
                2: ['snow', 'clear'],
                3: ['wind', 'rain'],
                4: ['after_rain', 'cloudy'],
                5: ['fog', 'clear'],
                6: ['rain', 'cloudy'],
                7: ['heavy_rain', 'after_rain'],
                8: ['clear', 'cloudy'],
                9: ['wind', 'rain'],
                10: ['fog', 'clear'],
                11: ['cloudy', 'wind'],
                12: ['clear', 'snow'],
            },
            plausible: { snow: [12, 1, 2, 3], heavy_rain: [6, 7, 8, 9, 10] },
            after: { after_rain: ['rain', 'heavy_rain'] },
            clock: {
                year: 2026,
                day: 15,
                hours: {
                    late_night: '02:00',
                    predawn: '04:30',
                    dawn: '06:00',
                    morning: '07:30',
                    midday: '12:00',
                    afternoon: '16:00',
                    sunset: '17:30',
                    dusk: '18:30',
                    night: '21:00',
                },
            },
        },
        precedence: ['season', 'temp', 'dev', 'dryness', 'weather', 'ground', 'time', 'moon', 'moonlight'],
        activity: {
            day: { late_night: 0, predawn: 0, dawn: 0.5, morning: 1, midday: 1, afternoon: 1, sunset: 0.5, dusk: 0, night: 0 },
            night: { late_night: 1, predawn: 0.5, dawn: 0, morning: 0, midday: 0, afternoon: 0, sunset: 0.5, dusk: 1, night: 1 },
            both: { late_night: 1, predawn: 1, dawn: 1, morning: 1, midday: 1, afternoon: 1, sunset: 1, dusk: 1, night: 1 },
        },
        ladder: [0, 0.3, 1, 2],
        groups: [
            { key: 'web_spider', match: { scene: ['web'] }, conditions: { weather: { heavy_rain: 0 } } },
            { key: 'bird', match: { group: ['bird'] }, conditions: { weather: { heavy_rain: 0.5 } } },
            {
                key: 'night_flyer',
                match: { motion: ['flutter', 'dart', 'fly'], activity: ['night'] },
                conditions: { weather: { rain: 0.3, heavy_rain: 0, snow: 0, wind: 0.3 }, temp: { cold: 0, freezing: 0 } },
            },
            {
                key: 'flyer',
                match: { motion: ['flutter', 'dart', 'fly'] },
                conditions: { weather: { rain: 0.2, heavy_rain: 0, snow: 0, wind: 0.3 }, temp: { cold: 0, freezing: 0 } },
            },
            {
                key: 'land_snail',
                match: { group: ['snail'], habitats_none: ['sea', 'seabed', 'shore', 'sand'] },
                conditions: {
                    weather: {
                        rain: { w: 2, mode: 'active', override: 'time' },
                        after_rain: { w: 2, mode: 'active', override: 'time' },
                    },
                    temp: {
                        cold: { mode: 'hidden', shelter: ['litter', 'log', 'stone', 'root'] },
                        freezing: { mode: 'hidden', shelter: ['litter', 'log', 'stone', 'root'] },
                    },
                    dryness: { dry: { mode: 'hidden', shelter: ['litter', 'log', 'stone', 'root'] } },
                    rules: [{ when: { weather: ['clear'], time: ['morning', 'midday', 'afternoon'] }, then: { mode: 'rest' } }],
                },
            },
            {
                key: 'frog',
                match: { group: ['frog'] },
                conditions: {
                    weather: { rain: 2, after_rain: 2, snow: 0 },
                    temp: {
                        cold: { mode: 'hidden', shelter: ['soil', 'log', 'root', 'stone'] },
                        freezing: { mode: 'hidden', shelter: ['soil', 'log', 'root', 'stone'] },
                    },
                },
            },
            {
                key: 'snake_lizard',
                match: { group: ['snake_lizard'] },
                conditions: {
                    weather: { rain: 0.5, heavy_rain: 0.2, snow: 0 },
                    temp: {
                        cold: { mode: 'hidden', shelter: ['root', 'log', 'stone'] },
                        freezing: { mode: 'hidden', shelter: ['root', 'log', 'stone'] },
                    },
                },
            },
            {
                key: 'day_walker',
                match: { group: ['beetle', 'cicada_bug', 'grasshopper'], activity: ['day'] },
                conditions: { weather: { rain: 0, heavy_rain: 0, snow: 0, after_rain: 0.3, wind: 0.3, cloudy: 0.3 } },
            },
            {
                key: 'ground_walker',
                match: { group: ['myriapod', 'flatworm', 'crab'] },
                conditions: {
                    weather: {
                        rain: { w: 2, mode: 'active', override: 'time' },
                        after_rain: { w: 2, mode: 'active', override: 'time' },
                    },
                    time: {
                        morning: { mode: 'hidden', shelter: ['log', 'stone'] },
                        midday: { mode: 'hidden', shelter: ['log', 'stone'] },
                        afternoon: { mode: 'hidden', shelter: ['log', 'stone'] },
                    },
                },
            },
            { key: 'mushroom', match: { group: ['mushroom'] }, conditions: { weather: { rain: 1.5 } } },
        ],
    };

    // ───────── 値の一覧 ─────────

    function factor(key) {
        return VOCAB.factors.filter(function (f) {
            return f.key === key;
        })[0];
    }
    var KEYS = {};
    VOCAB.factors.forEach(function (f) {
        KEYS[f.key] = f.values.map(function (v) {
            return v.key;
        });
    });
    var TIMES = factor('time').values;
    var TEMPS = factor('temp').values;
    var MOONS = KEYS.moon;
    var MOONLIGHTS = KEYS.moonlight;
    var MOONLIGHT_STEPS = factor('moonlight').values;
    var MOON = VOCAB.moon;
    // 循環で 1 ステップに 1 つのみ変える要素。気温の区分と月の満ち欠けはこの 3 つと日付から求める
    var FACTORS = ['season', 'time', 'weather'];
    // 条件を構成する要素の key。tools/lib/conditions.py の FACTOR_KEYS と同じ順
    var FACTOR_KEYS = VOCAB.factors.map(function (f) {
        return f.key;
    });
    var DEFAULTS = VOCAB.defaults;
    var CYCLE = VOCAB.cycle;
    var CLIMATE = VOCAB.climate;
    // 効果の mode を低い順に並べる。重ねると低い方を採る
    var MODE_ORDER = ['hidden', 'rest', 'active'];
    // この要素の効果に override: 'time' があれば時間帯の効果を比べない。
    // このとき activity から求めた 0 は除外し、時間帯の表に書いた 0 は維持する
    var OVERRIDE_FACTORS = ['weather', 'dryness'];
    // 体の状態を表す要素。この効果が hidden なら applyRules は hidden 以外の mode にする規則を適用しない。
    // 気温と平年との差は STATE_VALUES にある寒さの値のみを数える。暑さで隠れるのは昼の行動なので、夜に活動させる規則は無効にしない
    var STATE_FACTORS = ['season', 'temp', 'dev', 'dryness'];
    var STATE_VALUES = { temp: ['cold', 'freezing'], dev: ['colder'] };
    // 規則で mode が active に変わっても維持する効果の絵。この 3 つは静止する時間・揺れの間・飛ぶ弧に効く。
    // ほかの名前は静止している間の絵になるので、rest と hidden の姿のために選択した絵は active では使用しない
    var RULE_KEPT_ANIMS = ['idle', 'move', 'glide'];
    // 朔望月の日数。moonAge は月と太陽の黄経差をこの日数に割り当てた値
    var SYNODIC = 29.530588853;
    // 満ち欠け 1 つの幅を度数で表す。月と太陽の黄経差を満ち欠けの数で等分し、主な相を幅の中央に配置する
    var PHASE_STEP = 360 / MOONS.length;

    var TIME_BY_KEY = {};
    TIMES.forEach(function (t) {
        TIME_BY_KEY[t.key] = t;
    });

    function has(list, v) {
        return typeof v === 'string' && list.indexOf(v) >= 0;
    }
    function mod(a, b) {
        var r = a % b;
        return r < 0 ? r + b : r;
    }
    function pad(n) {
        return (n < 10 ? '0' : '') + n;
    }
    function rad(d) {
        return (d * Math.PI) / 180;
    }
    function deg(r) {
        return (r * 180) / Math.PI;
    }
    function clone(v) {
        return v == null ? v : JSON.parse(JSON.stringify(v));
    }
    function deepFreeze(o) {
        if (o && typeof o === 'object' && !Object.isFrozen(o)) {
            Object.keys(o).forEach(function (k) {
                deepFreeze(o[k]);
            });
            Object.freeze(o);
        }
        return o;
    }

    // ───────── 日本時間と太陽 ─────────

    // 日本時間の年・月・日・時・分。hours はその日の 0 時から経った時間を小数で表す
    function jst(ms) {
        var d = new Date(ms + JST_MS);
        return {
            year: d.getUTCFullYear(),
            month: d.getUTCMonth() + 1,
            day: d.getUTCDate(),
            hour: d.getUTCHours(),
            minute: d.getUTCMinutes(),
            hours: mod(ms + JST_MS, DAY_MS) / 3600000,
        };
    }

    // 太陽高度を求める地点を返す。lat と lon が有限の数でなければ VOCAB.place にする
    function placeOf(place) {
        return place && typeof place === 'object' && isNum(place.lat) && isNum(place.lon) ? place : VOCAB.place;
    }

    // NOAA の式で太陽の位置を求める。T はユリウス世紀。平均黄経 L0・平均近点角 M・見かけの黄経 lam・黄道傾斜角 eps は度で表す。
    // Mr は M のラジアン、e は離心率、R は太陽までの距離を天文単位で表す
    function sunCore(T) {
        var L0 = mod(280.46646 + T * (36000.76983 + T * 0.0003032), 360);
        var M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
        var e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
        var Mr = rad(M);
        var C =
            Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
            Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) +
            Math.sin(3 * Mr) * 0.000289;
        var omega = 125.04 - 1934.136 * T;
        var lam = L0 + C - 0.00569 - 0.00478 * Math.sin(rad(omega));
        var eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
        var eps = eps0 + 0.00256 * Math.cos(rad(omega));
        var R = (1.000001018 * (1 - e * e)) / (1 + e * Math.cos(rad(M + C)));
        return { L0: L0, M: M, e: e, Mr: Mr, lam: lam, eps: eps, R: R };
    }

    // 地点 place での太陽高度を度で返す。NOAA の式で大気差は考慮しない。place を省くと VOCAB.place
    function sunAltitude(ms, place) {
        var at = placeOf(place);
        var T = (ms / DAY_MS + 2440587.5 - 2451545.0) / 36525.0;
        var sun = sunCore(T);
        var L0 = sun.L0;
        var e = sun.e;
        var Mr = sun.Mr;
        var lam = sun.lam;
        var eps = sun.eps;
        var dec = Math.asin(Math.sin(rad(eps)) * Math.sin(rad(lam)));
        var y = Math.tan(rad(eps / 2)) * Math.tan(rad(eps / 2));
        var L0r = rad(L0);
        var eot =
            4 *
            deg(
                y * Math.sin(2 * L0r) -
                    2 * e * Math.sin(Mr) +
                    4 * e * y * Math.sin(Mr) * Math.cos(2 * L0r) -
                    0.5 * y * y * Math.sin(4 * L0r) -
                    1.25 * e * e * Math.sin(2 * Mr),
            );
        var tst = mod(mod(ms, DAY_MS) / 60000 + eot + 4 * at.lon, 1440);
        var ha = rad(tst / 4 - 180);
        var lat = rad(at.lat);
        var cz = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
        return 90 - deg(Math.acos(Math.max(-1, Math.min(1, cz))));
    }

    // 時刻 ms と地点 place から時間帯の key を返す。午前と午後は日本時間で 12 時より前か後かで区別する
    function timeAt(ms, place) {
        var h = sunAltitude(ms, place);
        var j = jst(ms);
        var half = j.hours < 12 ? 'am' : 'pm';
        for (var i = 0; i < TIMES.length; i++) {
            var t = TIMES[i];
            if (t.half && t.half !== half) continue;
            if (t.sun[0] != null && h < t.sun[0]) continue;
            if (t.sun[1] != null && h >= t.sun[1]) continue;
            if (t.hours && t.hours[0] != null && j.hours < t.hours[0]) continue;
            if (t.hours && t.hours[1] != null && j.hours >= t.hours[1]) continue;
            return t.key;
        }
        return DEFAULTS.time;
    }

    // ───────── 月 ─────────

    // 小数 n 桁に丸め、0.5 は上へ丸める
    function roundTo(v, n) {
        var f = Math.pow(10, n);
        return Math.floor(v * f + 0.5) / f;
    }
    function dot(a, b) {
        return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    }
    // 黄経 lam と黄緯 beta の向きを、赤道座標の単位ベクトル [x, y, z] にする。角度は度で、eps は黄道傾斜角
    function equatorial(lam, beta, eps) {
        var cb = Math.cos(rad(beta));
        var sb = Math.sin(rad(beta));
        var sl = Math.sin(rad(lam));
        var ce = Math.cos(rad(eps));
        var se = Math.sin(rad(eps));
        return [cb * Math.cos(rad(lam)), ce * cb * sl - se * sb, se * cb * sl + ce * sb];
    }
    // 赤道座標のベクトル v を、地方恒星時 lst と緯度 lat での地平座標の単位ベクトル [東, 北, 上] にする。v の長さは問わない
    function horizontal(v, lst, lat) {
        var ra = Math.atan2(v[1], v[0]);
        var dec = Math.atan2(v[2], Math.sqrt(v[0] * v[0] + v[1] * v[1]));
        var h = rad(lst) - ra;
        var p = rad(lat);
        return [
            -Math.cos(dec) * Math.sin(h),
            Math.sin(dec) * Math.cos(p) - Math.cos(dec) * Math.cos(h) * Math.sin(p),
            Math.sin(dec) * Math.sin(p) + Math.cos(dec) * Math.cos(h) * Math.cos(p),
        ];
    }
    // 月の黄経 lam・黄緯 beta・地平視差 par を度で返す。式は The Astronomical Almanac にある低精度の式で、1950〜2050 年に
    // 黄経 0.3°・黄緯 0.2°・視差 0.003° ほどの誤差がある
    function moonEcliptic(T) {
        var s = function (a, b) {
            return Math.sin(rad(a + b * T));
        };
        var c = function (a, b) {
            return Math.cos(rad(a + b * T));
        };
        return {
            lam:
                218.32 +
                481267.881 * T +
                6.29 * s(135.0, 477198.87) -
                1.27 * s(259.3, -413335.36) +
                0.66 * s(235.7, 890534.22) +
                0.21 * s(269.9, 954397.74) -
                0.19 * s(357.5, 35999.05) -
                0.11 * s(186.5, 966404.03),
            beta: 5.13 * s(93.3, 483202.02) + 0.28 * s(228.2, 960400.89) - 0.28 * s(318.3, 6003.15) - 0.17 * s(217.6, -407332.21),
            par:
                0.9508 +
                0.0518 * c(135.0, 477198.87) +
                0.0095 * c(259.3, -413335.36) +
                0.0078 * c(235.7, 890534.22) +
                0.0028 * c(269.9, 954397.74),
        };
    }
    // UTC の時刻 ms に VOCAB.moon.place から見た月を moonSky の形で返し、月と太陽の黄経差 phase を 0 以上 360 未満の度で含める。
    // 固定の条件で phase を渡すと、その時刻の太陽から黄経を phase 度進めた黄道上の、平均距離にある月にする
    function moonAt(ms, phase) {
        var at = MOON.place;
        var jd = ms / DAY_MS + 2440587.5;
        var T = (jd - 2451545.0) / 36525.0;
        var sun = sunCore(T);
        var m = isNum(phase) ? { lam: sun.lam + phase, beta: 0, par: 0.9508 } : moonEcliptic(T);
        var lst = mod(280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T + at.lon, 360);
        // 地球の赤道半径を 1 とした、地心から月へのベクトルから観測地のベクトルを引き、地表から見た向きにする
        var r = 1 / Math.sin(rad(m.par));
        var g = equatorial(m.lam, m.beta, sun.eps);
        var u = Math.atan(0.99664719 * Math.tan(rad(at.lat)));
        var topo = [
            r * g[0] - Math.cos(u) * Math.cos(rad(lst)),
            r * g[1] - Math.cos(u) * Math.sin(rad(lst)),
            r * g[2] - 0.99664719 * Math.sin(u),
        ];
        var mv = horizontal(topo, lst, at.lat);
        var sg = equatorial(sun.lam, 0, sun.eps);
        var sv = horizontal(sg, lst, at.lat);
        // 位相角は、地心から見た太陽と月の離角と、太陽と月までの距離 km から求める
        var psi = Math.acos(Math.max(-1, Math.min(1, dot(g, sg))));
        var au = sun.R * 149597870.7;
        var i = Math.atan2(au * Math.sin(psi), 6378.14 * r - au * Math.cos(psi));
        // 明るい縁の向きは、太陽の向きを月の向きに直交する面に射影して求める。up は天頂の側、right は月の向きと up の外積
        var sm = dot(sv, mv);
        var d = [sv[0] - sm * mv[0], sv[1] - sm * mv[1], sv[2] - sm * mv[2]];
        var up = [-mv[2] * mv[0], -mv[2] * mv[1], 1 - mv[2] * mv[2]];
        var right = [mv[1] * up[2] - mv[2] * up[1], mv[2] * up[0] - mv[0] * up[2], mv[0] * up[1] - mv[1] * up[0]];
        return {
            alt: roundTo(deg(Math.asin(Math.max(-1, Math.min(1, mv[2])))), 2),
            az: mod(roundTo(mod(deg(Math.atan2(mv[0], mv[1])), 360), 2), 360),
            lit: roundTo((1 + Math.cos(i)) / 2, 3),
            limb: roundTo(deg(Math.atan2(dot(d, up), dot(d, right))), 1),
            phase: mod(roundTo(mod(m.lam - sun.lam, 360), 2), 360),
        };
    }
    function skyOf(v) {
        if (!v || typeof v !== 'object') return null;
        var ok = ['alt', 'az', 'lit', 'limb'].every(function (k) {
            return isNum(v[k]);
        });
        return ok ? { alt: v.alt, az: v.az, lit: v.lit, limb: v.limb } : null;
    }
    function phaseKey(phase) {
        return MOONS[Math.floor(phase / PHASE_STEP + 0.5) % MOONS.length];
    }
    // 日本時間の 'YYYY-MM-DDTHH:MM' を UTC の ms にする。読めなければ NaN
    function clockMs(clock) {
        var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(clock || '');
        return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - JST_MS : NaN;
    }
    // 地面に届く月光の照度を lux で返し、月の中心が地平線の下なら 0
    function moonLux(sky) {
        if (!(sky && sky.alt > 0)) return 0;
        var i = deg(Math.acos(Math.max(-1, Math.min(1, 2 * sky.lit - 1))));
        var sh = Math.sin(rad(sky.alt));
        var air = 1 / (sh + 0.025 * Math.exp(-11 * sh));
        return (
            MOON.lux *
            Math.pow(10, -0.4 * (0.026 * i + 4e-9 * i * i * i * i)) *
            Math.pow(10, -0.4 * MOON.extinction * air) *
            sh
        );
    }
    // 月明かりの key。夜の時間帯で月の中心が VOCAB.moon.horizon より上にあり、月を隠す天気でなければ、照度が下限に届くいちばん上の値
    function moonlightOf(sky, night, weather) {
        if (!night || !sky || MOON.covered.indexOf(weather) >= 0 || !(sky.alt > MOON.horizon)) return MOONLIGHTS[0];
        var lux = moonLux(sky);
        for (var j = MOONLIGHT_STEPS.length - 1; j > 0; j--) {
            if (lux >= MOONLIGHT_STEPS[j].lux) return MOONLIGHT_STEPS[j].key;
        }
        return MOONLIGHTS[0];
    }

    // ───────── 気温の区分と月の満ち欠け ─────────

    // 東京の平年値から算出した気温を °C で返す。便宜的な式で求める。
    // 天気が雪のときと積雪時は snow_max を上限にする
    function degreesOf(month, time, weather, ground) {
        var hi = CLIMATE.tmax[month - 1];
        var lo = CLIMATE.tmin[month - 1];
        var f = CLIMATE.diurnal[time];
        var t = weather === 'clear' ? lo - 1.5 + (hi - lo + 1.5) * f : (hi + lo) / 2 + (hi - lo) * 0.5 * (f - 0.5);
        return weather === 'snow' || ground === 'snow' ? Math.min(t, CLIMATE.snow_max) : t;
    }
    function tempOf(month, time, weather, ground) {
        var t = degreesOf(month, time, weather, ground);
        for (var i = 0; i < TEMPS.length; i++) {
            if (TEMPS[i].max == null || t < TEMPS[i].max) return TEMPS[i].key;
        }
        return TEMPS[TEMPS.length - 1].key;
    }
    // 満ち欠けの中央に当たる月齢を日数で返す
    function moonAgeOf(moon) {
        var i = MOONS.indexOf(moon);
        return ((i < 0 ? 0 : i) * SYNODIC) / MOONS.length;
    }

    // ───────── 条件の形 ─────────

    function toMonth(v) {
        if (typeof v === 'number' && v === Math.floor(v) && v >= 1 && v <= 12) return v;
        if (typeof v === 'string' && KEYS.season.indexOf(v) >= 0) return +v;
        return 0;
    }
    function stepClock(month, time) {
        var c = CYCLE.clock;
        return c.year + '-' + pad(month) + '-' + pad(c.day) + 'T' + (c.hours[time] || c.hours[DEFAULTS.time]);
    }

    // 条件を正規化する。足りない欄と一覧にない値は、デフォルト値かほかの欄から補完する。返す値は書き換えられない
    function normalize(raw) {
        var r = raw && typeof raw === 'object' ? raw : {};
        function pick(name) {
            return has(KEYS[name], r[name]) ? r[name] : DEFAULTS[name];
        }
        var month = toMonth(r.season) || toMonth(r.month) || +DEFAULTS.season;
        var time = TIME_BY_KEY[r.time] ? r.time : typeof r.night === 'boolean' ? (r.night ? 'night' : 'midday') : DEFAULTS.time;
        var weather = pick('weather');
        var clock = typeof r.clock === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(r.clock) ? r.clock : stepClock(month, time);
        var ground = pick('ground');
        // 固定の条件で満ち欠けを選択したときは、その満ち欠けの中央に当たる離角に月を配置する。ほかは clock が示す時刻の月にする。
        // normalize が返した条件は moonSky と moonAge を含むので、もう一度通しても月を変えない
        var chosen = has(MOONS, r.moon);
        var kept = chosen && isNum(r.moonAge) ? skyOf(r.moonSky) : null;
        var sky = kept || moonAt(clockMs(clock), chosen ? MOONS.indexOf(r.moon) * PHASE_STEP : null);
        var moon = chosen ? r.moon : phaseKey(sky.phase);
        var night = TIME_BY_KEY[time].night;
        return Object.freeze({
            v: VERSION,
            season: String(month),
            month: month,
            time: time,
            night: night,
            weather: weather,
            ground: ground,
            temp: has(KEYS.temp, r.temp) ? r.temp : tempOf(month, time, weather, ground),
            moon: moon,
            moonlight: has(MOONLIGHTS, r.moonlight) ? r.moonlight : moonlightOf(sky, night, weather),
            dryness: pick('dryness'),
            dev: pick('dev'),
            clock: clock,
            moonAge: kept ? r.moonAge : chosen ? moonAgeOf(moon) : roundTo((sky.phase / 360) * SYNODIC, 2),
            moonSky: Object.freeze({ alt: sky.alt, az: sky.az, lit: sky.lit, limb: sky.limb }),
        });
    }

    // 2 つの条件で値の違う要素の名前を、FACTORS の順に返す
    function changed(a, b) {
        return FACTORS.filter(function (k) {
            return (a && a[k]) !== (b && b[k]);
        });
    }

    // 循環で使用してよい組か。天気ごとに許す月と、前のステップからその天気に変われるかを見る。同じ天気が続くステップは通す
    function plausible(cond, prev) {
        var months = CYCLE.plausible[cond.weather];
        if (months && months.indexOf(cond.month) < 0) return false;
        var after = CYCLE.after[cond.weather];
        if (!after) return true;
        return !!prev && (prev.weather === cond.weather || after.indexOf(prev.weather) >= 0);
    }

    // 今の条件。季節は日本時間の月で、時間帯は地点 place の太陽高度で判定する。place を省くと VOCAB.place。天気は over の値で、なければ晴れ
    function real(ms, over, place) {
        var j = jst(ms);
        var raw = {
            season: String(j.month),
            time: timeAt(ms, place),
            clock: j.year + '-' + pad(j.month) + '-' + pad(j.day) + 'T' + pad(j.hour) + ':' + pad(j.minute),
        };
        Object.keys(over || {}).forEach(function (k) {
            if (k !== 'season' && k !== 'month' && k !== 'time' && k !== 'clock') raw[k] = over[k];
        });
        return normalize(raw);
    }

    // 渡された時刻 field.now で端末の時計がずれた分を補正し、今の時刻を UTC の ms で返す関数を返す。
    // field.now がなければ端末の時計を使用する
    function clock(field, nowFn) {
        var now = nowFn || Date.now;
        var server = field && typeof field.now === 'number' && isFinite(field.now) && field.now > 0 ? field.now : null;
        var offset = server == null ? 0 : server - now();
        return function () {
            return now() + offset;
        };
    }

    // ───────── 循環 ─────────

    // 循環のステップを生成する。前の月で最後の時間帯と夕方の天気から 1 日に 1 か月ずつ 12 日進め、first の月になったステップを先頭にする
    function stepsOf(p) {
        var month = mod(CYCLE.first - 2, 12) + 1;
        var ti = p.times.length - 1;
        var weather = p.weather || CYCLE.days[month][1];
        var raw = [];
        for (var d = 0; d < 12; d++) {
            p.steps.forEach(function (kind) {
                if (kind === 'time') ti = (ti + 1) % p.times.length;
                else if (kind === 'season') month = (month % 12) + 1;
                else if (kind === 'w1') weather = CYCLE.days[month][0];
                else if (kind === 'w2') weather = CYCLE.days[month][1];
                raw.push({ month: month, time: p.times[ti], weather: weather });
            });
        }
        var at = 0;
        while (raw[at].month !== CYCLE.first) at++;
        return raw.slice(at).concat(raw.slice(0, at)).map(function (s) {
            return normalize({ season: String(s.month), time: s.time, weather: s.weather });
        });
    }
    var PATTERNS = Object.keys(CYCLE.patterns);
    var DEFAULT_PATTERN = PATTERNS[0];

    // 循環の順番。def は埋め込みデータの field.cycle で、未知の pattern は PATTERNS の先頭にする。
    // place は始まりのステップを判定する太陽の地点
    function cycle(def, place) {
        var name = def && CYCLE.patterns[def.pattern] ? def.pattern : DEFAULT_PATTERN;
        var p = CYCLE.patterns[name];
        var steps = Object.freeze(stepsOf(p));
        var n = steps.length;
        return {
            pattern: name,
            steps: steps,
            length: n,
            // 今の月と時間帯に合う最初のステップ。時間帯は循環の順番が使用する時間帯に寄せる
            start: function (ms) {
                var now = real(ms, null, place);
                var time = p.match ? p.match[now.time] : now.time;
                for (var i = 0; i < n; i++) {
                    if (steps[i].month === now.month && steps[i].time === time) return i;
                }
                return 0;
            },
            next: function (i) {
                return mod(i + 1, n);
            },
            prev: function (i) {
                return mod(i - 1, n);
            },
        };
    }

    // ───────── 生き物の効果 ─────────

    // 生き物に当てるグループごとのデフォルト。groups のうち match が当たる最初のグループで、なければ null
    function groupOf(actor) {
        var a = actor || {};
        for (var i = 0; i < VOCAB.groups.length; i++) {
            var g = VOCAB.groups[i];
            var ok = Object.keys(g.match).every(function (name) {
                var values = g.match[name];
                if (name === 'habitats_none') {
                    return !(a.habitats || []).some(function (h) {
                        return values.indexOf(h) >= 0;
                    });
                }
                return values.indexOf(a[name]) >= 0;
            });
            if (ok) return g;
        }
        return null;
    }
    function isNum(v) {
        return typeof v === 'number' && isFinite(v);
    }
    function asEffect(raw) {
        if (isNum(raw)) return { w: raw };
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) return Object.assign({}, raw);
        return null;
    }
    function lookup(conds, factorKey, value) {
        var table = conds && typeof conds === 'object' ? conds[factorKey] : null;
        return table && typeof table === 'object' && !Array.isArray(table) ? asEffect(table[value]) : null;
    }
    // 書いてある効果。種の表を探し、なければグループの表を探す
    function written(own, shared, factorKey, value) {
        var e = lookup(own, factorKey, value);
        return e != null ? e : lookup(shared, factorKey, value);
    }
    // activity と時間帯に応じたデフォルトの重み。未知の activity は both として扱う
    function timeWeight(activity, time) {
        var table = VOCAB.activity[activity] || VOCAB.activity.both;
        return table[time];
    }
    function wOf(e) {
        return 'w' in e ? e.w : 1;
    }
    function modeOf(e) {
        return 'mode' in e ? e.mode : 'active';
    }
    // 重みを重ねる。1 未満の値があればその最小、なければ最大を返す
    function combine(ws, fallback) {
        var lows = ws.filter(function (v) {
            return v < 1;
        });
        if (lows.length) return Math.min.apply(null, lows);
        return ws.length ? Math.max.apply(null, ws) : fallback;
    }
    // 重みを VOCAB.ladder の 1 つ上の値にする。0 は上げない
    function stepUp(w) {
        if (w === 0) return 0;
        for (var i = 0; i < VOCAB.ladder.length; i++) {
            if (VOCAB.ladder[i] > w) return VOCAB.ladder[i];
        }
        return Math.max(w, VOCAB.ladder[VOCAB.ladder.length - 1]);
    }
    // 採った mode で、効果 e にある 1 未満の重みを数えるか。hidden のときは hidden の効果と季節のみを数えるので、隠れ場所で休む姿は
    // 時間帯と天気では消えない
    function counts(f, e, mode) {
        return mode !== 'hidden' || f === 'season' || modeOf(e) === mode;
    }
    // 上書きで下げた値 e の w を、重みのデフォルト値 base で割った比。1 を超える base は 1 と数える
    function thinOf(e) {
        var base = Math.min('base' in e ? e.base : 1, 1);
        return base > 0 ? e.w / base : 1;
    }
    // 要素ごとの効果 table から w を求める。counts が数える 1 未満の値があればその最小、なければ採った mode の効果で最大の w を返す
    function tableW(table, mode) {
        var keys = Object.keys(table);
        var lows = keys
            .filter(function (f) {
                return counts(f, table[f], mode);
            })
            .map(function (f) {
                return wOf(table[f]);
            })
            .filter(function (v) {
                return v < 1;
            });
        if (lows.length) return Math.min.apply(null, lows);
        return combine(
            keys
                .filter(function (f) {
                    return modeOf(table[f]) === mode;
                })
                .map(function (f) {
                    return wOf(table[f]);
                }),
            1,
        );
    }
    // 当たった規則を重ねて out を変え、規則が置き換えた後の表を返す。重ね方は
    // docs/format.md。w が 0 なら規則でも上げない。ただし set が 'when' の規則は when にある要素の 0 も置き換える。
    // stateHidden のときは hidden でない mode の規則を適用せず、mode のない規則は w と speed のみを適用する
    function applyRules(out, hits, found, stateHidden) {
        var before = out.w;
        var animMode = out.mode;
        var table = Object.assign({}, found);
        var replaced = {};
        var sets = [];
        var factor = 1;
        var ups = 0;
        hits.forEach(function (rule) {
            var then = asEffect(rule.then) || {};
            var keep = !stateHidden || then.mode === 'hidden';
            if (!keep && 'mode' in then) return;
            if ('w' in then) {
                if (then.set === 'when') {
                    Object.keys(rule.when).forEach(function (f) {
                        replaced[f] = (replaced[f] || []).concat([then.w]);
                        table[f] = Object.assign({}, table[f], { w: combine(replaced[f], 1) });
                        if ('mode' in then) table[f].mode = then.mode;
                    });
                } else if (then.set) sets.push(then.w);
                else factor *= then.w;
            }
            if (then.up) ups++;
            if ('speed' in then) out.speed *= then.speed;
            if (!keep) return;
            if ('mode' in then) {
                out.mode = then.mode;
                out.shelter = then.shelter ? clone(then.shelter) : null;
            }
            ['habitats', 'anim', 'pace'].forEach(function (name) {
                if (name in then) out[name] = clone(then[name]);
            });
            if ('anim' in then) animMode = out.mode;
        });
        if (out.mode === 'active' && animMode !== 'active' && RULE_KEPT_ANIMS.indexOf(out.anim) < 0) out.anim = null;
        if (Object.keys(replaced).length) before = tableW(table, out.mode);
        var w = combine(sets, before) * factor;
        for (var i = 0; i < ups; i++) w = stepUp(w);
        out.w = before === 0 ? 0 : w;
        return table;
    }

    // 生き物 1 種について、normalize した条件 cond での効果を返す。重ね方は
    // docs/format.md。w が 0 なら出現しない。hidden で shelter がなければ w を 0 にする。
    // w は規則でも下げた値を超えない。下げた値が当たると thinOf が返す比の最小を thin に、下げた行がないときの w を base に設定する
    function effect(actor, cond) {
        var a = actor || {};
        var c = cond || normalize();
        var own = a.conditions && typeof a.conditions === 'object' ? a.conditions : null;
        var group = groupOf(a);
        var shared = group ? group.conditions : null;
        var found = {};
        var activityTime = false;
        var twin = null;
        VOCAB.precedence.forEach(function (f) {
            var value = String(c[f]);
            var e = written(own, shared, f, value);
            if (e != null && e.stand_in && c.weather === 'snow') {
                // 雪の間は、天気が雪のときの効果を写した積雪の行から、写した欄を重ねない。e.base と同じか上の値と 1 以上の値は
                // 上限が設定されないので重ねず、下げた値は w と上限のみを重ねる。mode は数えるかを判定するために保持する
                if (!e.cap) return;
                var kept = {};
                ['w', 'mode', 'cap', 'base'].forEach(function (k) {
                    if (k in e) kept[k] = e[k];
                });
                e = kept;
                twin = f;
            }
            if (e == null) {
                if (f === 'season') {
                    var months = a.months || [];
                    e = { w: !months.length || months.indexOf(+value) >= 0 ? 1 : 0 };
                } else if (f === 'time') {
                    e = { w: timeWeight(a.activity, value) };
                    activityTime = true;
                } else if (f === 'ground' && value === 'snow' && c.weather !== 'snow') {
                    // 積雪時に積雪の効果を書いていなければ、天気が雪のときの効果を使用する。
                    // 雪の間に出現しない種は、止んだ後の白い地面にも出現しない
                    e = written(own, shared, 'weather', 'snow');
                    if (e == null) return;
                } else {
                    return;
                }
            }
            found[f] = e;
        });
        // 時間帯の値も効くように、上書きで下げた値は override が時間帯を除外する前に集める
        var capped = {};
        Object.keys(found).forEach(function (f) {
            if (found[f].cap) capped[f] = found[f];
        });
        var r = resolve(found, activityTime, own, shared, c);
        var out = r.out;
        var mode = r.mode;
        var table = r.table;
        var caps = Object.keys(capped)
            .filter(function (f) {
                return counts(f, table[f] || capped[f], out.mode);
            })
            .map(function (f) {
                return capped[f].w;
            });
        if (caps.length) out.w = Math.min.apply(null, caps.concat([out.w]));
        var lowered = Object.keys(capped).filter(function (f) {
            return counts(f, capped[f], mode) || counts(f, table[f] || capped[f], out.mode);
        });
        var base = null;
        if (lowered.length) {
            // 下げた行がないときの w。cap のある値をデフォルト値にした表で求める。
            // 積雪の写しは、行がなければ雪の間に重ならないので除外する。計画は当たった種をこの w の段と順に並べる
            var plain = {};
            Object.keys(found).forEach(function (f) {
                if (f === twin) return;
                plain[f] = capped[f] ? Object.assign({}, found[f], { w: 'base' in found[f] ? found[f].base : 1 }) : found[f];
            });
            var b = resolve(plain, activityTime, own, shared, c).out;
            base = b.mode === 'hidden' && !(b.shelter && b.shelter.length) ? 0 : b.w;
        }
        if (out.mode === 'hidden' && !(out.shelter && out.shelter.length)) out.w = 0;
        if (out.mode !== 'hidden') out.shelter = null;
        var result = {
            w: out.w,
            mode: out.mode,
            habitats: out.habitats,
            shelter: out.shelter,
            anim: out.anim,
            speed: out.speed,
            pace: out.pace,
        };
        if (lowered.length) {
            result.thin = Math.min.apply(
                null,
                lowered.map(function (f) {
                    return thinOf(capped[f]);
                }),
            );
            result.base = base;
        }
        return result;
    }
    // effect が集めた要素ごとの効果 found0 に、上限を掛ける前の override・mode・表の w・規則を重ねる。
    // found0 は変えない。activityTime は時間帯の効果が activity のデフォルトか。戻り値の mode は表の mode、table は規則が置き換えた後の表
    function resolve(found0, activityTime, own, shared, c) {
        var found = Object.assign({}, found0);
        var override = OVERRIDE_FACTORS.some(function (f) {
            return found[f] && found[f].override === 'time';
        });
        if (override && found.time && (activityTime || wOf(found.time) !== 0)) delete found.time;
        var order = VOCAB.precedence.filter(function (f) {
            return !!found[f];
        });
        var speed = 1;
        order.forEach(function (f) {
            speed *= 'speed' in found[f] ? found[f].speed : 1;
        });
        var modes = order
            .filter(function (f) {
                return 'mode' in found[f];
            })
            .map(function (f) {
                return found[f].mode;
            });
        var mode = modes.length
            ? modes.reduce(function (lo, m) {
                  return MODE_ORDER.indexOf(m) < MODE_ORDER.indexOf(lo) ? m : lo;
              })
            : 'active';
        var lead = order
            .map(function (f) {
                return found[f];
            })
            .filter(function (e) {
                return modeOf(e) === mode;
            });
        var out = { w: tableW(found, mode), mode: mode, speed: speed };
        ['habitats', 'shelter', 'anim', 'pace'].forEach(function (name) {
            var src = lead.filter(function (e) {
                return name in e;
            })[0];
            out[name] = src ? clone(src[name]) : null;
        });
        // 種に rules があればそれを使用し、空の配列なら規則なし。なければグループの rules を使用する
        var rules = own && 'rules' in own ? own.rules : shared ? shared.rules : null;
        var table = applyRules(
            out,
            (rules || []).filter(function (rule) {
                return Object.keys(rule.when).every(function (f) {
                    return rule.when[f].indexOf(String(c[f])) >= 0;
                });
            }),
            found,
            STATE_FACTORS.some(function (f) {
                return !!found[f] && modeOf(found[f]) === 'hidden' && (!STATE_VALUES[f] || STATE_VALUES[f].indexOf(String(c[f])) >= 0);
            }),
        );
        return { out: out, mode: mode, table: table };
    }

    var api = {
        VOCAB: deepFreeze(clone(VOCAB)),
        TIMES: KEYS.time.slice(),
        WEATHERS: KEYS.weather.slice(),
        GROUNDS: KEYS.ground.slice(),
        TEMPS: KEYS.temp.slice(),
        MOONS: KEYS.moon.slice(),
        FACTORS: FACTORS.slice(),
        FACTOR_KEYS: FACTOR_KEYS.slice(),
        PATTERNS: PATTERNS.slice(),
        normalize: normalize,
        changed: changed,
        plausible: plausible,
        real: real,
        clock: clock,
        cycle: cycle,
        timeAt: timeAt,
        tempOf: tempOf,
        moonAgeOf: moonAgeOf,
        moonAt: moonAt,
        moonLux: moonLux,
        moonlightOf: moonlightOf,
        lookup: lookup,
        // 生き物に書いてある効果。種の表を探し、なければグループの表を探す。なければ null
        writtenFor: function (actor, factorKey, value) {
            var a = actor || {};
            var group = groupOf(a);
            return written(a.conditions && typeof a.conditions === 'object' ? a.conditions : null, group ? group.conditions : null, factorKey, value);
        },
        thinOf: thinOf,
        groupOf: function (actor) {
            var g = groupOf(actor);
            return g ? g.key : null;
        },
        effect: effect,
    };
    root.FieldConditions = api;
    if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
