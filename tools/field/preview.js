// tools/lib/preview.py が生成する HTML の中で実行する。条件を選択する欄と、フィールドを組む。
//   config: { keys: 表示を確認する種, conditions: 最初の条件か null, fit, bands, zoom: 倍率, bar: 欄を表示するか,
//             size: 画像の [幅, 高さ]。HTML を開いて見るときはない }
(function () {
    'use strict';

    function parse(id) {
        return JSON.parse(document.getElementById(id).textContent);
    }
    var config = parse('config');
    var data = parse('data');
    var root = document.querySelector('.field');
    var view = document.querySelector('.view');
    var note = document.querySelector('.note');
    var form = document.querySelector('.bar');
    var field = null;

    function full(cond) {
        var month = Number(cond.season);
        return FieldConditions.normalize({
            season: String(month),
            time: cond.time,
            weather: cond.weather,
            clock: '2026-' + String(month).padStart(2, '0') + '-15T12:00',
        });
    }
    // 確認する種の出現の重みの合計が最も大きい条件
    function best() {
        var top = { sum: -1, cond: { season: '7', time: 'midday', weather: 'clear' } };
        FieldConditions.WEATHERS.forEach(function (weather) {
            for (var m = 1; m <= 12; m++) {
                FieldConditions.TIMES.forEach(function (time) {
                    var cond = { season: String(m), time: time, weather: weather };
                    var eff = FieldPlan.effects(data, full(cond));
                    var sum = config.keys.reduce(function (n, key) {
                        var e = eff[key];
                        return n + (e ? Math.min(e.w, 1) * (e.mode === 'active' ? 1 : 0.2) : 0);
                    }, 0);
                    if (sum > top.sum + 1e-9) top = { sum: sum, cond: cond };
                });
            }
        });
        return top.cond;
    }
    function draw(cond) {
        if (field) field.destroy();
        view.style.transform = '';
        field = Field.mount(root, {
            data: data,
            conditions: full(cond),
            fit: config.fit,
            bands: config.bands,
            motion: 'always',
            paused: false,
        });
        var on = {};
        (field ? field.actors() : []).forEach(function (a) {
            on[a.key] = a.resting ? '休む' : '活動';
        });
        var eff = FieldPlan.effects(data, full(cond));
        note.textContent = config.keys
            .map(function (key) {
                var e = eff[key];
                return (
                    key +
                    ': ' +
                    (on[key] ? on[key] : '出現しない') +
                    '（重み ' +
                    (e ? e.w : 0) +
                    '、' +
                    (e ? e.mode : '-') +
                    '）'
                );
            })
            .join('\n');
    }
    // 1 種目を中央にして拡大する
    function zoom() {
        var hit =
            field &&
            field.actors().filter(function (a) {
                return a.key === config.keys[0];
            })[0];
        if (!hit) return;
        var z = config.zoom;
        var box = hit.box();
        var limit = function (v, size, all) {
            return Math.round(Math.min(0, Math.max(v, size - all * z)));
        };
        var w = config.size ? config.size[0] : innerWidth;
        var h = config.size ? config.size[1] : innerHeight;
        var x = limit(w / 2 - (box.x + box.w / 2) * z, w, view.offsetWidth);
        var y = limit(h / 2 - (box.y + box.h / 2) * z, h, view.offsetHeight);
        view.style.transformOrigin = '0 0';
        view.style.transform = 'translate(' + x + 'px, ' + y + 'px) scale(' + z + ')';
    }

    var first = config.conditions || best();
    ['season', 'time', 'weather'].forEach(function (name) {
        form.elements[name].value = first[name];
    });
    if (config.size) view.style.width = config.size[0] + 'px';
    form.hidden = !config.bar;
    note.hidden = !config.bar;
    form.addEventListener('change', function () {
        draw({
            season: form.elements.season.value,
            time: form.elements.time.value,
            weather: form.elements.weather.value,
        });
    });
    draw(first);
    if (config.zoom > 1) setTimeout(zoom, 1500);
})();
