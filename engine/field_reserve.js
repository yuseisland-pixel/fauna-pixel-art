/*
 * 読み込みの途中でフィールドより下の要素が移動しないように、組む前に組んだ後の高さを見込んで html の --field-reserve-h に設定する。
 * フィールドを画面の幅いっぱいに表示する前提で、html の幅をフィールドの幅にする。ページの CSS が overflow-y: scroll を当てた後に head で
 * 同期的に読むため、この幅にスクロールバーは入らない。
 * script の data-for にフィールドを組む要素の id があれば、その要素の幅で見込む。そのときはその要素の後で同期的に読む。
 * fit 'page' で使用する 1 ドットのサイズと断面の下に空ける余白、1 段にする画面の幅 ONE_BAND_MEDIA は、このファイルで定義する。
 * field.js とページの JS は FieldReserve から読む。
 */
(function (global) {
    'use strict';

    var STAGE_GAP = 12; // 段と段の間。field.css と同じ値
    var UNDER_H = 40; // 下の行が占める高さ。field.css で指定した、上の余白 12px とボタンの高さ 28px を合わせた値
    var PAGE_TAIL_CSS = 30; // fit 'page' で断面の下に空ける余白の CSS px。余白は 4 ドットの線より下に空ける
    var TWO_BANDS_BELOW = 370; // 世界の幅がこのドット数より狭いと 2 段、bands が 'one' なら 2 段の候補から選択した 1 段になる。field_terrain.js の bandSpecs と同じ値
    // 段の高さ。単位はドットで、field_terrain.js の bandSpecs と同じ値にする。2 段の候補から選択した 1 段 picked は高い方の値にする
    var BAND_H = { one: [160], two: [124, 132], picked: [132] };
    var ONE_BAND_MEDIA = '(max-width: 768px)'; // 画面の幅がこれに該当する間は 1 段
    // 下の行が 2 行のときに加える高さ。行の間 6px は field.css が .field-under に指定した gap、次の行は 18px
    var WRAP_H = 6 + 18;
    var STILL_MEDIA = '(prefers-reduced-motion: reduce)';
    var STILL_WRAP_MEDIA = '(max-width: 768px)'; // 下の行が 2 行になる画面の幅

    // 1 ドットのサイズ {dpx, css, dpr}。端末の画素で整数倍になる値のうち CSS px が dot に近い値を選択し、画素比が整数でなければ CSS px も
    // 整数になる値を少し優先する。min は 1 ドットを CSS px で表した値の下限で、スマホで生き物を縮小しすぎないようにする
    function scaleFor(dot, dpr, min) {
        min = min > 0 ? min : 0;
        var frac = Math.abs(dpr - Math.round(dpr)) > 1e-6;
        var best = null;
        var lo = Math.max(1, Math.floor(dot * dpr) - 1);
        var hi = Math.max(Math.ceil(dot * dpr) + 1, Math.ceil(min * dpr - 1e-6));
        for (var d = lo; d <= hi; d++) {
            var css = d / dpr;
            if (css < min - 1e-6) continue;
            var score = Math.abs(css - dot) + (frac && Math.abs(css - Math.round(css)) >= 1e-6 ? 0.35 : 0);
            if (!best || score < best.score - 1e-9) best = { dpx: d, css: css, score: score };
        }
        if (!best) {
            var dm = Math.max(1, Math.ceil(min * dpr - 1e-6));
            best = { dpx: dm, css: dm / dpr };
        }
        return { dpx: best.dpx, css: best.css, dpr: dpr };
    }
    function scale(width, dpr) {
        return width > 768 ? scaleFor(width >= 2400 ? 3 : 2, dpr, 0) : scaleFor(1.6, dpr, 1.5);
    }
    // fit 'page' で断面の下に空けるドット数。css は 1 ドットの CSS px
    function tail(css) {
        return 4 + Math.ceil(PAGE_TAIL_CSS / css);
    }

    // 組んだフィールドの高さを CSS px で返す。width は CSS px で表した画面の幅、bands は 'auto' か 'one'、rows は下の行が 1 行か 2 行か
    function reserve(width, dpr, bands, rows) {
        var s = scale(width, dpr);
        var W = Math.max(120, Math.floor((width * dpr) / s.dpx));
        var below = tail(s.css) * s.css;
        var h = 0;
        var heights = W >= TWO_BANDS_BELOW ? BAND_H.one : bands === 'one' ? BAND_H.picked : BAND_H.two;
        heights.forEach(function (band, i) {
            h += band * s.css + below + (i ? STAGE_GAP - below : 0);
        });
        // 下の行が tail より低いと、段は下へはみ出す。はみ出した分はフィールドの高さに含めない
        return h + UNDER_H + (rows === 2 ? WRAP_H : 0) - below;
    }
    function bandsNow() {
        return global.matchMedia && global.matchMedia(ONE_BAND_MEDIA).matches ? 'one' : 'auto';
    }
    // 今の画面で下の行が何行になるか。動きを減らす設定で STILL_WRAP_MEDIA に該当する画面では、note が真なら 2 行になる
    function rowsNow(note) {
        if (!note || !global.matchMedia) return 1;
        return global.matchMedia(STILL_MEDIA).matches && global.matchMedia(STILL_WRAP_MEDIA).matches ? 2 : 1;
    }

    var doc = global.document;
    try {
        var html = doc.documentElement;
        var me = doc.currentScript;
        var note = !!(me && me.hasAttribute && me.hasAttribute('data-note'));
        var id = me && me.getAttribute ? me.getAttribute('data-for') : null;
        var box = (id && doc.getElementById(id)) || html;
        var width = box.clientWidth || global.innerWidth || 1280;
        html.style.setProperty('--field-reserve-h', reserve(width, global.devicePixelRatio || 1, bandsNow(), rowsNow(note)) + 'px');
    } catch (e) {
        /* 見込みがなくても、組んだ後は正しい高さになる */
    }
    global.FieldReserve = {
        reserve: reserve,
        scale: scale,
        tail: tail,
        ONE_BAND_MEDIA: ONE_BAND_MEDIA,
        bands: bandsNow,
        rows: rowsNow,
    };
})(window);
