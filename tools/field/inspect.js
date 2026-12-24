// 1 種の出現の条件と、フィールドで配置される場所を表示する。python3 tools/fauna.py inspect が入力を生成して実行する。
//   node inspect.js <engine/fauna.js> <入力のフォルダ> <key>
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./harness.js');

const [ENGINE, IN, KEY] = process.argv.slice(2);
const data = JSON.parse(fs.readFileSync(path.join(IN, 'payload_all.json'), 'utf8'));
const actor = data.actors.find((a) => a.key === KEY);
if (!actor) {
    console.error(`${KEY} がない`);
    process.exit(2);
}
const env = H.load(ENGINE, { dpr: 1, reduced: false, vw: 1280, vh: 900 });
global.document = env.win.document;
// eslint-disable-next-line no-new-func
H.fieldSources(ENGINE, IN, { upTo: 'field.js' }).forEach((src) => new Function('window', src)(env.win));
const { FieldConditions: FC, FieldPlan: P, FieldReserve: R } = env.win;

const pad2 = (n) => String(n).padStart(2, '0');
const condOf = (month, time, weather) =>
    FC.normalize({ season: String(month), time, weather, clock: `2026-${pad2(month)}-15T12:00` });
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

// 効果を 4 字で書く。- は出現しない、z は隠れ場所で休む、r は見える所で休む。活動するときは重みのみ
const MARK = { hidden: 'z', rest: 'r', active: '' };
function cell(e) {
    if (!(e.w > 0)) return '-';
    return MARK[e.mode] + (Math.round(e.w * 100) / 100 || e.w);
}
function table(title, head, rows) {
    console.log(`\n${title}`);
    const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
    [head, ...rows].forEach((r) =>
        console.log(
            r
                .map((v, i) => String(v).padEnd(widths[i]))
                .join('  ')
                .trimEnd(),
        ),
    );
}
const effect = (cond) => P.effects({ actors: [actor], sprites: data.sprites }, cond)[KEY];

console.log(`${KEY}（${actor.name}）`);
console.log('数字は出現の重み。- は出現しない、z は隠れ場所で休む、r は見える所で休む');
table(
    '月と時間帯（晴れ）',
    ['month', ...FC.TIMES],
    MONTHS.map((m) => [m, ...FC.TIMES.map((t) => cell(effect(condOf(m, t, 'clear'))))]),
);
// 天気の表に使用する月。活動の重みの合計が最も大きい月
const total = (m) =>
    FC.TIMES.reduce((n, t) => {
        const e = effect(condOf(m, t, 'clear'));
        return n + (e.mode === 'active' ? e.w : 0);
    }, 0);
const month = MONTHS.reduce((a, b) => (total(b) > total(a) ? b : a), 1);
table(
    `天気と時間帯（${month} 月）`,
    ['weather', ...FC.TIMES],
    FC.WEATHERS.map((w) => [w, ...FC.TIMES.map((t) => cell(effect(condOf(month, t, w))))]),
);

// 画面の幅ごとに計画を組み、配置された区画を数える
const SCREENS = [
    [1920, 1, 'auto'],
    [1280, 1, 'auto'],
    [768, 2, 'one'],
    [390, 3, 'one'],
];
function places(source, screens) {
    const rows = [];
    screens.forEach(([css, dpr, bands]) => {
        const s = R.scale(css, dpr);
        const W = Math.max(120, Math.floor((css * dpr) / s.dpx));
        const sites = {};
        let shown = 0;
        let able = 0;
        MONTHS.forEach((m) =>
            FC.TIMES.forEach((t) => {
                const cond = condOf(m, t, 'clear');
                if (!(effect(cond).w > 0)) return;
                able++;
                const plan = P.plan(source, { W, conditions: cond, tail: () => R.tail(s.css), bands });
                const hit = plan.stages
                    .map((sg) => [
                        sg,
                        sg.data.actors.find((a) => (a.base_key || a.key) === KEY && sg.order.indexOf(a.key) >= 0),
                    ])
                    .find((v) => v[1]);
                if (!hit) return;
                shown++;
                hit[0].homes[hit[1].key].sites.forEach((id) => {
                    const zone = hit[0].t.zones.find((z) => z.id === id);
                    const name =
                        (zone && zone.base && zone.base.length ? zone.base.join('+') : 'rest') +
                        (hit[1].resting ? '（休む）' : '');
                    sites[name] = (sites[name] || 0) + 1;
                });
            }),
        );
        const list = Object.keys(sites).sort((a, b) => sites[b] - sites[a]);
        rows.push([css, W, `${shown}/${able}`, list.map((n) => `${n} ${sites[n]}`).join(', ') || '-']);
    });
    return rows;
}
const alone = { ...data, actors: [actor] };
const HEAD = ['screen', 'dots', 'placed', 'places'];
table(
    'この種のみを配置したとき。placed は、出現する条件（月 × 時間帯、晴れ）のうち配置された数',
    HEAD,
    places(alone, SCREENS),
);
table('全部の種と一緒に配置したとき', HEAD, places(data, [SCREENS[1], SCREENS[3]]));
