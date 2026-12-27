// フィールドの性質 R1〜R11 を、全部の種で検査する。python3 tools/fauna.py field が入力を生成して実行する。
//   node rules.js <engine/fauna.js> <入力のフォルダ> [項目,...] [--extra=N]
// 入力のフォルダにある payload_all.json は全種の payload。項目は plan・sim・weave・cycle で、渡すとその項目のみを実行する。
// --extra=N は、既存の種を N 種複製して追加する。種を追加しても検査を変更せずに通ることを確認するために使用する。
//
// このファイルに種の key と和名を書かない。期待値は payload と、計画の出力から導く。
//
// 計画の出力のうち、この検査が読む値:
//   sg.order                 配置した種の key
//   sg.homes[key]            { sites: [地形の区画の id, ...], owner: 番号 }。飛ぶ種は sites に空の区画と止まり場を含む
//   sg.owner                 世界と同じサイズの Uint16Array。画素を占有する生き物の番号で、0 は空き
//   sg.t.zones               地形の区画。id・base・flyBase・bottomBase・kind・view
//
//   R1 範囲が重ならない。飛んでいない生き物の描いた画素は、自分が占有する画素の中にある
//   R2 飛んでいない生き物どうしの描いた画素が重ならない
//   R3 移動する motion で休む効果でない個体は、60 秒の間に 1 ドット以上移動する。1 回の休みが 60 秒以上になりうる個体は 3 分の間
//   R4 配置された場所の生息地が、その種の出現場所に含まれる。kind と絵の向きも合う
//   R5 画面の外に出るのは、出現場所に空か海を含む飛ぶ種と、泳ぎ出る魚のみ
//   R6 止まり場が必要な種（出現場所に空も海も含まない飛ぶ種）は 60 秒の間に 1 回以上止まり、画面の外へ消えない
//   R7 どこかの条件で w が 0 を超える種は、どれかの幅で 1 回以上配置される
//   R8 同じ入力で同じ出力になる。入力を書き換えない
//   R9 条件の循環 1 周で、全部の種が 1 回以上配置される
//   R10 背面から描いた姿でひらひら飛ぶ種は、左右に蛇行して飛ぶ。計画は、蛇行に足りる高さの空の区画を渡す
//   R11 枝・低木・幹に立つ種の足は、足場の上にあって足場の画素に接し、幹にいる体は根元より下に出ない。底にいる種の足は水底の表面にある。
//       地面にいる体は、休む姿でも待機の姿より下に出ない。線にいる種は、隣の列との段差の途中で停止しない。枝と低木では背が上を向く。
//       線を歩く種と跳ぶ種の範囲は、どちらの向きの体でも、端が段差の途中にならない
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./harness.js');
const ARGS = process.argv.slice(2);
const ENGINE = ARGS[0];
const IN = ARGS[1];
if (!ENGINE || !IN) {
    console.error('使い方: node rules.js <engine/fauna.js> <入力のフォルダ> [項目,...] [--extra=N]');
    process.exit(2);
}
const ONLY = ARGS[2] && ARGS[2].indexOf('--') !== 0 ? new Set(ARGS[2].split(',')) : null;
const EXTRA = Number((ARGS.find((a) => a.indexOf('--extra=') === 0) || '').slice(8)) || 0;
const SRC = H.fieldSources(ENGINE, IN, { upTo: 'field.js' });
const data0 = JSON.parse(fs.readFileSync(path.join(IN, 'payload_all.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));

// 既存の種を等間隔に n 種選択し、key のみを変えた種を追加する。絵と条件は元の種と同じ
function addCopies(data, n) {
    const src = data.actors.slice();
    const step = Math.max(1, Math.floor(src.length / n));
    for (let i = 0; i < n; i++) {
        const base = src[(i * step) % src.length];
        const key = `copy_${i}_${base.key}`;
        data.actors.push(Object.assign(clone(base), { key, cast_name: key }));
        data.sprites[key] = data.sprites[base.key];
    }
}
if (EXTRA) addCopies(data0, EXTRA);
const byKey = {};
data0.actors.forEach((a) => (byKey[a.key] = a));

let fails = 0;
function check(name, ok, info) {
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '  ' + info : ''));
    if (!ok) fails++;
}
function section(name, fn) {
    if (!ONLY || ONLY.has(name)) fn();
}
// 違反を数え、最初の 8 件を保持する
function tally() {
    const t = { n: 0, first: [] };
    t.add = (text) => {
        t.n++;
        if (t.first.length < 8) t.first.push(text);
    };
    t.info = () => (t.n ? `${t.n} 件: ${t.first.join(' / ')}` : '');
    return t;
}
// 種を固定した乱数
function randOf(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function envOf(css, dpr) {
    const env = H.load(ENGINE, { dpr: dpr || 1, reduced: false, vw: css || 1280, vh: 900 });
    // field_terrain.js の toImage はページの document を使用する
    global.document = env.win.document;
    // eslint-disable-next-line no-new-func
    SRC.forEach((src) => new Function('window', src)(env.win));
    return env;
}
const base = envOf(1280, 1);
const FC = base.win.FieldConditions;
const T = base.win.FieldTerrain;
const P = base.win.FieldPlan;
const R = base.win.FieldReserve;
const F = base.win.Fauna;
const MOTIONS = F.MOTIONS;

// 検査する世界。段の構成が変わる幅（bandSpecs の結果が変わる最初の幅）と、代表の画面。2 段に積む幅は 1 段の候補と 2 段の両方
function worlds() {
    const out = [];
    const add = (css, dpr, bands) => {
        const s = R.scale(css, dpr);
        const W = Math.max(120, Math.floor((css * dpr) / s.dpx));
        if (!out.some((w) => w.W === W && w.bands === bands)) out.push({ W, css, dpr, bands, tail: R.tail(s.css) });
    };
    let prev = '';
    for (let W = 120; W <= 1000; W++) {
        const sig = JSON.stringify(T.bandSpecs(W).map((s) => [s.names, s.mode]));
        if (sig === prev) continue;
        prev = sig;
        // 画素比 1 では 1 ドットが 2 CSS px なので、世界の幅 W は画面の幅 2W になる
        if (T.bandSpecs(W).length > 1) add(2 * W, 1, 'one');
        add(2 * W, 1, 'auto');
    }
    [[360, 3], [390, 3], [768, 2], [1280, 1], [1920, 1]].forEach(([css, dpr]) => add(css, dpr, css <= 768 ? 'one' : 'auto'));
    return out;
}
const WORLDS = worlds();
const pad2 = (n) => String(n).padStart(2, '0');
// n 個の場面。世界は順に回し、月・時間帯・天気・日は乱数で選択する
function scenes(n, seed) {
    const rnd = randOf(seed);
    const pick = (list) => list[Math.floor(rnd() * list.length)];
    const out = [];
    for (let i = 0; i < n; i++) {
        const month = 1 + Math.floor(rnd() * 12);
        const raw = { season: String(month), time: pick(FC.TIMES), weather: pick(FC.WEATHERS), clock: `2026-${pad2(month)}-${pad2(1 + Math.floor(rnd() * 28))}T12:00` };
        out.push({ world: WORLDS[i % WORLDS.length], raw, cond: FC.normalize(raw) });
    }
    return out;
}
const tagOf = (sc) => `W=${sc.world.W}/${sc.world.bands} ${sc.raw.clock.slice(5, 10)} ${sc.raw.time} ${sc.raw.weather}`;
const planOf = (data, world, cond, extra) => P.plan(data, Object.assign({ W: world.W, conditions: cond, tail: () => world.tail, bands: world.bands }, extra || {}));
// 段に配置した生き物。休む姿の key は元の種の key に __rest が続く
const placed = (sg) => {
    const on = new Set(sg.order);
    return sg.data.actors.filter((a) => on.has(a.key));
};
const baseKey = (a) => a.base_key || a.key;

// この月の出現場所。field_habitats がなければ habitats で、habitat_months が月を含まない場所は除く
function fieldHabitats(d, month) {
    const hs = Array.isArray(d.field_habitats) && d.field_habitats.length ? d.field_habitats : d.habitats || [];
    const hm = d.habitat_months && typeof d.habitat_months === 'object' ? d.habitat_months : null;
    return hm ? hs.filter((h) => !Array.isArray(hm[h]) || hm[h].indexOf(month) >= 0) : hs;
}
const isTopView = (sp) => {
    const f = (sp.anims && sp.anims.idle && sp.anims.idle.facing) || sp.facing;
    return f === 'up' || f === 'down';
};
const motionOf = (d) => MOTIONS[d.motion] || MOTIONS.walk;
// この条件での出現場所。月ごとの出現場所に、効果が指定する場所を加える
const allowedOf = (d, cond) => {
    const eff = P.effects(data0, cond)[d.key] || {};
    return fieldHabitats(d, cond.month).concat(Array.isArray(eff.habitats) ? eff.habitats : []);
};
// 1 回の休みの最長の刻み数。pace が still の個体は 2 倍休む
const longestRest = (a) => ((a.motion && a.motion.rest) || [0, 0])[1] * (a.d.pace === 'still' ? 2 : 1);
const skyOrSea = (list) => list.some((h) => h === 'sky' || h === 'sea');
// 蛇行して飛ぶ種: ひらひら飛ぶ motion のうち、飛ぶ姿を背面から描いた種
const weaves = (d) => {
    const sp = data0.sprites[d.key];
    const f = (sp.anims && sp.anims.move && sp.anims.move.facing) || sp.facing;
    return motionOf(d).fly === 'wave' && (f === 'up' || f === 'down');
};
// 道 p で、間の点が両端を結ぶ線から 1.5 ドット未満にある所の、いちばん長い両端の間のドット数
function straightRun(p) {
    let best = 0;
    for (let i = 0; i < p.length; i++) {
        for (let j = p.length - 1; j > i; j--) {
            const dx = p[j][0] - p[i][0];
            const dy = p[j][1] - p[i][1];
            const len = Math.sqrt(dx * dx + dy * dy);
            if (len <= best) continue;
            if (p.slice(i + 1, j).some((q) => Math.abs((q[0] - p[i][0]) * dy - (q[1] - p[i][1]) * dx) / len >= 1.5)) continue;
            best = len;
            break;
        }
    }
    return best;
}
// 描いた体 b の不透明な画素を fn(x, y) に渡す
function eachPixel(b, fn) {
    for (let r = 0; r < b.m.h; r++) for (let c = 0; c < b.m.w; c++) if (b.m.m[r * b.m.w + c]) fn(b.x0 + c, b.y0 + r);
}
// 傾き tilt の線に立つ体 b の足の両端の中央。線に沿った座標で返す。足は、線に触れる画素のある列のうち、背の側の画素の数が体の高さの 3 割以上の所。
// belly があれば、体の中ほどのこの割合の所
function feetAt(b, tilt, belly) {
    const side = b.u[0] !== 0;
    const thick = {};
    const touch = {};
    let high = 0;
    eachPixel(b, (x, y) => {
        const at = side ? y : x;
        const up = side ? (x - b.x) * b.u[0] : b.y + Math.round(tilt * (x - b.x)) - y;
        if (up < 0) return;
        thick[at] = (thick[at] || 0) + 1;
        if (up === 0) touch[at] = true;
        high = Math.max(high, up + 1);
    });
    const all = Object.keys(belly ? thick : touch).map(Number);
    const feet = belly ? all : all.filter((k) => thick[k] >= Math.max(2, Math.round(high * 0.3)));
    const on = feet.length ? feet : all;
    return on.length ? (Math.min(...on) + Math.max(...on)) / 2 : null;
}
// 地形 t の区画 site に立つ体 b の、線に触れる画素のうち、足場の画素に接するものがあるか。木の足場は幹と枝の色で、ほかの足場は空でない色で
// 判定する。低木の線は、隣の列まででいちばん高い葉の 1 行上を通るので、2 行下まで見る
function touches(b, site, t) {
    const wood = site.base.some((h) => h === 'trunk' || h === 'canopy');
    const solid = (x, y) => {
        const key = t.grid.get(x, y) || 'sky';
        return wood ? /^(bark|moss|snow)/.test(key) : !/^(sky|star|sun|moon|cloud|glow|web)/.test(key);
    };
    let on = false;
    eachPixel(b, (x, y) => {
        if (on) return;
        if (b.u[0] !== 0) on = x === b.x && solid(x - b.u[0], y);
        else if (y === b.y + Math.round((site.tilt || 0) * (x - b.x))) on = solid(x, y + 1) || solid(x, y + 2);
    });
    return on;
}
// 止まり場が必要な種: 飛ぶ種のうち、この条件での出現場所に空も海も含まない種。ほかの飛ぶ種は止まり場がなくても飛び続け、
// 飛び疲れると画面の外へ移動して戻る
const needsPerch = (d, cond) => !!motionOf(d).fly && !skyOrSea(allowedOf(d, cond));

section('plan', () => {
    const list = scenes(600, 20261218);
    const r1 = tally();
    const r4 = tally();
    const r4b = tally();
    const r4c = tally();
    const r4d = tally();
    const r5 = tally();
    const r8 = tally();
    const r10 = tally();
    const r11 = tally();
    const seen = new Set();
    const before = JSON.stringify(data0);
    let stages = 0;
    let perches = 0;
    // 飛ぶ姿の体が接地点から左右に広がる範囲 [左, 右]。Fauna.reach が空の区画で返す体から求める
    const wings = {};
    const wingOf = (a, sp, W, H0) => {
        if (!(a.key in wings)) {
            const r = F.reach(a, sp, { id: 'wing', kind: 'air', x: 0, y: 0, w: W, h: H0 }, W, H0);
            wings[a.key] = r ? r.envs[0].reduce((m, row) => [Math.min(m[0], row[1]), Math.max(m[1], row[2])], [0, 0]) : [0, 0];
        }
        return wings[a.key];
    };
    // 接地点 a0〜a1 を範囲にしたときに、向き s の体が来る接地点の範囲。歩く種は、向きごとに範囲の端を除く。
    // 範囲が残らなければ真ん中の 1 点。Fauna.reach の注にある walk の規則
    const dirRange = (r, a0, a1, s) => {
        if (!r.walk) return [a0, a1];
        const k0 = Math.ceil(a0 + r.walk.lo[s]);
        const k1 = Math.floor(a1 - r.walk.hi[s]);
        const mid = Math.round((a0 + a1) / 2);
        return k0 > k1 ? [mid, mid] : [k0, k1];
    };
    // fauna.js に渡す区画の reach r で、体が描かれうる画素を行ごとに fn(y, x0, x1) で渡す。
    // a0 と a1 を渡すと、接地点 a0〜a1 を範囲にしたときの画素を渡す
    const eachRow = (r, fn, a0, a1) => {
        if (r.area) {
            for (let y = r.area.y0; y <= r.area.y1; y++) r.envs[0].forEach((e) => fn(y + e[0], r.area.x0 + e[1], r.area.x1 + e[2]));
            return;
        }
        if (a0 == null) [a0, a1] = [0, r.at.length - 1];
        for (let s = 0; s < (r.walk ? 2 : 1); s++) {
            const [k0, k1] = dirRange(r, a0, a1, s);
            for (let k = k0; k <= k1; k++) {
                const q = r.at[k];
                r.envs[q[3 + s]].forEach((e) => fn(q[1] + e[0], q[0] + e[1], q[0] + e[2]));
            }
        }
    };
    // 範囲の間に空ける余白
    const MARGIN = P.MARGIN;
    let ranges = 0;
    let turning = 0;
    let walking = 0;
    let lone = 0;
    let wide = 0;
    let held = 0;
    let avoids = 0;
    let airs = 0;
    let raised = 0;
    let grounded = 0;
    let lined = 0;
    list.forEach((sc, n) => {
        const p = planOf(data0, sc.world, sc.cond);
        p.stages.forEach((sg) => {
            stages++;
            const W = sg.t.W;
            const H0 = sg.t.H;
            const homes = sg.homes || {};
            const sites = {};
            sg.t.zones.forEach((z) => (sites[z.id] = z));
            // R1: 占有の格子があり、飛ばない生き物はどれも画素を占有する。番号は生き物ごとに違う
            if (!(sg.owner instanceof Uint16Array) || sg.owner.length !== W * H0) {
                r1.add(`${tagOf(sc)}: 占有の格子がない`);
            } else {
                const cells = {};
                for (let i = 0; i < sg.owner.length; i++) if (sg.owner[i]) cells[sg.owner[i]] = (cells[sg.owner[i]] || 0) + 1;
                const used = {};
                placed(sg).forEach((a) => {
                    const h = homes[a.key];
                    if (!h) return r1.add(`${tagOf(sc)}: ${a.key} の範囲がない`);
                    if (h.owner && used[h.owner]) r1.add(`${tagOf(sc)}: ${a.key} と ${used[h.owner]} が同じ番号`);
                    if (h.owner) used[h.owner] = a.key;
                    if (!motionOf(a).fly && !(cells[h.owner] > 0)) r1.add(`${tagOf(sc)}: ${a.key} が画素を占有していない`);
                    // fauna.js に渡す区画で体が描かれうる画素は、どれもその生き物が占有する。範囲が一部でも重なれば、ここで違反になる
                    sg.zones
                        .filter((z) => z.kind !== 'air' && a.habitats.indexOf(z.habitat) >= 0)
                        .forEach((z) => {
                            const sp = sg.data.sprites[a.key];
                            const r = F.reach(a, sp, z, W, H0);
                            if (!r) return r1.add(`${tagOf(sc)}: ${a.key} の区画 ${z.id} に接地点がない`);
                            ranges++;
                            let bad = null;
                            eachRow(r, (y, x0, x1) => {
                                if (bad || y < 0 || y >= H0) return;
                                for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1) && !bad; x++) if (sg.owner[y * W + x] !== h.owner) bad = [x, y, sg.owner[y * W + x]];
                            });
                            if (bad) r1.add(`${tagOf(sc)}: ${a.key} の区画 ${z.id} の画素 (${bad[0]}, ${bad[1]}) の番号が ${bad[2]}（自分は ${h.owner}）`);
                            // 向きごとの範囲のない種は、どの接地点にも両方の向きで来る。場所の fit が body か、場所に rows か hold があれば、
                            // 両方の向きの体が場所に収まる
                            const site = sites[z.site];
                            // R11: 地面にいる体は、どの絵でも待機の絵より下に描かれない。空洞と網は地面の中と上にあるので除く
                            if (site && site.kind === 'ground' && !site.keys && !site.web && !motionOf(a).fly) {
                                grounded++;
                                const over = Math.max(...r.envs.map((rows) => rows.low)) - P.extents(sp, ['idle']).D;
                                if (over > 0) r11.add(`${tagOf(sc)}: ${a.key} の体が、場所 ${site.id} で待機の姿より ${over} ドット下に出る`);
                            }
                            // R11: 線を歩く種と跳ぶ種の範囲は、どちらの向きの体でも、端が段差の途中にならない
                            if (r.step && r.walk && !a.rest) {
                                lined++;
                                const cut = [0, 1].flatMap((s) => dirRange(r, 0, r.at.length - 1, s)).filter((k) => r.step[r.at[k][2]]);
                                if (cut.length) r11.add(`${tagOf(sc)}: ${a.key} の範囲の端が、場所 ${z.site} で段差の途中にある（${r.at.length} 点のうち ${cut.join('・')} 番目）`);
                            }
                            // 枝と低木にいる、歩く種と跳ぶ種の体の幅は、足場の幅の 1.6 倍まで
                            if (site && site.hold && !motionOf(a).fly && !motionOf(a).still) {
                                const m = F.measure(sp);
                                const span = site.hold[1] - site.hold[0] + 1;
                                held++;
                                if (m.x1 - m.x0 + 1 > 1.6 * span) r4d.add(`${tagOf(sc)}: ${a.key} の体の幅 ${m.x1 - m.x0 + 1} が、場所 ${site.id} の足場の幅 ${span} の 1.6 倍を超える`);
                            }
                            if (!site || !(site.fit === 'body' || site.rows || site.hold) || !r.at) return null;
                            const all = F.reach(a, sp, Object.assign({}, site, { id: z.id, habitat: z.habitat }), W, H0);
                            if (!all || !all.fits) return null;
                            // 場所の線の k0 番目から、範囲の点が順に続く。低木の線は同じ点を 2 回通ることがあるので、1 点ではなく続きで探す
                            const k0 = all.at.findIndex((_, k) => r.at.every((q, j) => all.at[k + j] && all.at[k + j][0] === q[0] && all.at[k + j][1] === q[1]));
                            const k1 = k0 + r.at.length - 1;
                            if (k0 < 0) return r4b.add(`${tagOf(sc)}: ${a.key} の範囲が、場所 ${site.id} の線にない`);
                            if (!r.walk) {
                                turning++;
                                const off = r.at.find((_, j) => !(all.fits[0][k0 + j] && all.fits[1][k0 + j]));
                                if (off) r4b.add(`${tagOf(sc)}: ${a.key} の体が、接地点 (${off[0]}, ${off[1]}) で場所 ${site.id} からはみ出す向きがある`);
                                return null;
                            }
                            // 歩く種と跳ぶ種は、向きごとに体が来る接地点が違う。その向きの体が場所に収まればよい
                            const fitsIn = (a0, a1) =>
                                [0, 1].every((s) => {
                                    const g = dirRange(all, a0, a1, s);
                                    for (let k = g[0]; k <= g[1]; k++) if (!all.fits[s][k]) return false;
                                    return true;
                                });
                            walking++;
                            if (!fitsIn(k0, k1)) r4b.add(`${tagOf(sc)}: ${a.key} の体が、場所 ${site.id} からはみ出す向きがある`);
                            // 場所にほかの生き物がいない歩く種は、範囲を 1 点広げても体が場所に収まり、広げた所が空いているなら、
                            // 計画がそこまで広げている。体が来ない向きまで場所に収まることを求めると、範囲が狭くなる。
                            // 範囲の端は、どちらの向きの体でも段差の途中にならないので、端にできない点はその先の点まで広げる
                            const alone = placed(sg).every((b) => b === a || !sg.zones.some((q) => q.site === site.id && b.habitats.indexOf(q.habitat) >= 0));
                            if (!alone || a.rest) return null;
                            // 体が描かれうる行ごとの両端を、上下 MARGIN 行の両端と統合し、左右に MARGIN 広げた範囲が空いているか。
                            // 計画が接地点ごとに見る範囲を全部含む
                            const free = (a0, a1) => {
                                const rows = {};
                                eachRow(
                                    all,
                                    (y, x0, x1) => {
                                        const g = rows[y] || (rows[y] = [x0, x1]);
                                        if (x0 < g[0]) g[0] = x0;
                                        if (x1 > g[1]) g[1] = x1;
                                    },
                                    a0,
                                    a1,
                                );
                                const ys = Object.keys(rows).map(Number);
                                for (let y = Math.max(0, Math.min(...ys) - MARGIN); y <= Math.min(H0 - 1, Math.max(...ys) + MARGIN); y++) {
                                    let lo = Infinity;
                                    let hi = -Infinity;
                                    for (let k = -MARGIN; k <= MARGIN; k++) {
                                        const g = rows[y + k];
                                        if (!g) continue;
                                        lo = Math.min(lo, g[0]);
                                        hi = Math.max(hi, g[1]);
                                    }
                                    for (let x = Math.max(0, lo - MARGIN); x <= Math.min(W - 1, hi + MARGIN); x++) {
                                        const who = sg.owner[y * W + x];
                                        if (who && who !== h.owner) return false;
                                    }
                                }
                                return true;
                            };
                            const midStep = (k) => !!all.step && !!all.step[all.at[k][2]];
                            const beyond = (k, s) => {
                                const trims = [0].concat(s < 0 ? all.walk.lo : all.walk.hi);
                                do k += s;
                                while (all.at[k] && trims.some((n) => midStep(k - s * Math.ceil(n))));
                                return k;
                            };
                            lone++;
                            [
                                [beyond(k0, -1), k1],
                                [k0, beyond(k1, 1)],
                            ].forEach((g) => {
                                if (g[0] < 0 || g[1] > all.at.length - 1 || !fitsIn(g[0], g[1])) return;
                                wide++;
                                if (free(g[0], g[1])) r4c.add(`${tagOf(sc)}: ${a.key} の範囲を、場所 ${site.id} で接地点 ${g[0]}〜${g[1]} に広げられる`);
                            });
                            return null;
                        });
                    return null;
                });
            }
            // 空の区画の avoid は、範囲ごとに、占有する生き物の key を含む。空で静止する位置 spot のある生き物は、自分の矩形がある
            sg.zones
                .filter((z) => z.kind === 'air')
                .forEach((z) => {
                    // R10: 蛇行して飛ぶ種の空の区画には、接地点が両側へ weave の上限までずれる高さがある。足りない区画は、世界の上端まで
                    // 上へ広げてあり、ほかの空の区画は地形のまま
                    const fliers = placed(sg).filter((a) => a.habitats.indexOf(z.habitat) >= 0 && weaves(byKey[baseKey(a)]));
                    const site = sites[z.site];
                    airs += fliers.length;
                    if (z.y < site.y) raised++;
                    if (z.x !== site.x || z.w !== site.w || z.y + z.h !== site.y + site.h || (!fliers.length && z.y !== site.y)) r10.add(`${tagOf(sc)}: 空の区画 ${z.id} が地形と違う`);
                    fliers.forEach((a) => {
                        const r = F.reach(a, sg.data.sprites[a.key], z, W, H0);
                        if (z.y > P.EDGE_GAP && r.area.y1 - r.area.y0 < 2 * Math.max(...motionOf(a).weave)) r10.add(`${tagOf(sc)}: ${a.key} の空の区画 ${z.id} の高さが足りない`);
                    });
                    (z.avoid || []).forEach((q) => {
                        avoids++;
                        if (sg.order.indexOf(q.key) < 0) r1.add(`${tagOf(sc)}: 空の区画 ${z.id} の avoid に、配置した生き物の key がない（${q.key}）`);
                    });
                });
            placed(sg)
                .filter((a) => a.spot)
                .forEach((a) => {
                    const z = sg.zones.find((q) => q.id === a.spot.zone);
                    if (!z || !(z.avoid || []).some((q) => q.key === a.key)) r1.add(`${tagOf(sc)}: ${a.key} の spot の矩形が、空の区画 ${a.spot.zone} の avoid にない`);
                });
            // R4: 場所の生息地・kind・絵の向き。場面で決定した種（休む姿・網のクモ・幕のガ）は、地形がその種のために作成した区画に入る
            placed(sg).forEach((a) => {
                seen.add(baseKey(a));
                const d = byKey[baseKey(a)];
                const h = homes[a.key];
                if (!d || !h || !Array.isArray(h.sites) || !h.sites.length) return r4.add(`${tagOf(sc)}: ${a.key} の場所がない`);
                const M = motionOf(d);
                const allowed = allowedOf(d, sc.cond);
                if (needsPerch(d, sc.cond) && !h.sites.some((id) => sites[id] && sites[id].kind !== 'air')) r4.add(`${tagOf(sc)}: ${a.key} に止まり場がない`);
                h.sites.forEach((id) => {
                    const z = sites[id];
                    if (!z) return r4.add(`${tagOf(sc)}: ${a.key} の場所 ${id} が地形にない`);
                    if (z.keys || z.web || z.trap) return null;
                    const fly = !!M.fly;
                    const low = z.kind === 'water' && F.tempoOf(d) === 'bottom';
                    if (low && !z.bed) r4.add(`${tagOf(sc)}: 底にいる ${a.key} が、水底のない ${id} に入った`);
                    const bases = (fly && z.kind !== 'air' && z.flyBase) || (low && z.bottomBase) || z.base || [];
                    if (!bases.some((b) => allowed.indexOf(b) >= 0)) r4.add(`${tagOf(sc)}: ${a.key} が ${id}（${bases.join('・')}）に入った。出現場所は ${allowed.join('・')}`);
                    if (!a.resting && (fly ? z.kind === 'water' : M.kinds.indexOf(z.kind) < 0)) r4.add(`${tagOf(sc)}: ${a.key}（${d.motion}）が kind ${z.kind} の ${id} に入った`);
                    if (!a.resting && z.view && z.kind !== 'air' && (z.view === 'top') !== isTopView(data0.sprites[d.key])) r4.add(`${tagOf(sc)}: ${a.key} の絵の向きが ${id} の view ${z.view} に合わない`);
                    return null;
                });
                // R5: 止まり場の接地点から飛び立つ体と降りる体が、世界の横の範囲に収まる。画面の外へ移動する種は対象外
                if (needsPerch(d, sc.cond)) {
                    const wing = wingOf(a, sg.data.sprites[a.key], W, H0);
                    sg.zones
                        .filter((z) => z.kind !== 'air' && a.habitats.indexOf(z.habitat) >= 0)
                        .forEach((z) => {
                            perches++;
                            const xs = z.points ? z.points.map((q) => q[0]) : [z.x, z.x + (z.w || 1) - 1];
                            if (Math.min(...xs) + wing[0] < 0 || Math.max(...xs) + wing[1] > W - 1) r5.add(`${tagOf(sc)}: ${a.key} の止まり場 ${z.id} で、飛ぶ姿の体が世界の外に掛かる`);
                        });
                }
                return null;
            });
        });
        // R8: 20 場面に 1 回、同じ入力でもう一度計画して比べる
        if (n % 20 === 0) {
            const shape = (q) =>
                JSON.stringify(
                    q.stages.map((sg) => [
                        sg.order,
                        sg.homes,
                        sg.zones.map((z) => [z.id, z.kind, z.x, z.y, z.w, z.h, z.points || null, z.body || null, !!z.hard, z.avoid || null]),
                        sg.data.actors.map((a) => [a.key, a.habitats, a.spot || null]),
                    ]),
                );
            if (shape(p) !== shape(planOf(data0, sc.world, sc.cond))) r8.add(tagOf(sc));
        }
    });
    check(`R1 計画は生き物ごとに重ならない範囲を占有する（${list.length} 場面・${stages} 段・${ranges} 区画・avoid ${avoids} 件）`, stages > 0 && ranges > 0 && avoids > 0 && r1.n === 0, r1.info());
    check(`R4 体の収まる接地点が決まっている場所で、体が来る向きの体が収まる（向きごとの範囲のない種 ${turning} 区画・ある種 ${walking} 区画）`, turning > 0 && walking > 0 && r4b.n === 0, r4b.info());
    check(`R4 歩く種の範囲は、体が場所に収まり空いている所まで広い（場所にほかの生き物がいない ${lone} 区画・広げても収まる端 ${wide} か所）`, lone > 0 && r4c.n === 0, r4c.info());
    check(`R4 枝と低木にいる種の体の幅は、足場の幅の 1.6 倍まで（${held} 区画）`, held > 0 && r4d.n === 0, r4d.info());
    check('R4 配置された場所の生息地・kind・絵の向きが種に合う。止まり場が必要な種には止まり場がある', r4.n === 0, r4.info());
    check(`R5 止まり場から飛び立つ体と降りる体が、世界の横の範囲に収まる（止まり場 ${perches} か所）`, perches > 0 && r5.n === 0, r5.info());
    check(`R10 蛇行して飛ぶ種の空の区画に、蛇行に足りる高さがある（延べ ${airs} 区画・上へ広げた区画 ${raised}）`, airs > 0 && raised > 0 && r10.n === 0, r10.info());
    check(`R11 地面にいる体は、休む姿でも待機の姿より下に出ず、線を歩く範囲の端は段差の途中にない（地面 ${grounded} 区画・線 ${lined} 区画）`, grounded > 0 && lined > 0 && r11.n === 0, r11.info());
    check('R8 同じ入力で同じ計画になる', r8.n === 0, r8.info());
    check('R8 計画は入力を書き換えない', JSON.stringify(data0) === before);

    // R7: 600 場面で配置されなかった種は、w が 0 を超える条件を月 × 時間帯 × 天気から探し、広い世界から順に計画する
    const never = [];
    const zero = [];
    const left = data0.actors.filter((a) => !seen.has(a.key));
    if (left.length) {
        const conds = [];
        for (let m = 1; m <= 12; m++) FC.TIMES.forEach((time) => FC.WEATHERS.forEach((weather) => conds.push(FC.normalize({ season: String(m), time, weather }))));
        const wide = WORLDS.slice().sort((a, b) => b.W - a.W);
        left.forEach((d) => {
            const can = conds.map((c) => ({ c, w: (P.effects(data0, c)[d.key] || {}).w || 0 })).filter((x) => x.w > 0).sort((p, q) => q.w - p.w);
            if (!can.length) return zero.push(d.key);
            let tries = 0;
            const found = can.some(({ c }) => wide.some((world) => ++tries <= 400 && planOf(data0, world, c).stages.some((sg) => placed(sg).some((a) => baseKey(a) === d.key))));
            if (!found) never.push(d.key);
            return null;
        });
    }
    check(`R7 w が 0 を超える条件のある種は、どれかの世界で配置される（全 ${data0.actors.length} 種）`, never.length === 0, never.length ? `配置されない種: ${never.join(' ')}` : zero.length ? `どの条件でも w が 0 の種: ${zero.join(' ')}` : '');
});

section('sim', () => {
    const list = scenes(60, 20261219);
    const r0 = tally();
    const r1 = tally();
    const r2 = tally();
    const r3 = tally();
    const r5 = tally();
    const r6 = tally();
    const r11 = tally();
    const stood = { trunk: new Set(), hold: new Set(), bed: new Set() };
    let bodiesSeen = 0;
    let movers = 0;
    let perchers = 0;
    // 地形 t の区画 site にいる体 b の足が、足場の上にあるか。だめなら理由を返す
    const footing = (t, site, b, sp) => {
        const M = b.motion;
        const names = b.d.rest ? [b.anim] : ['idle', 'climb_idle'];
        const stands = b.frame === 0 && names.indexOf(b.anim) >= 0;
        const pts = site.points || (site.fit && site.fit.pts);
        if (pts && stands && !pts.some((p) => p[0] === b.x && p[1] === b.y)) return '段差の途中に停止している';
        if (site.hold && b.u[1] !== -1) return '背が上を向いていない';
        let low = -Infinity;
        eachPixel(b, (x, y) => (low = Math.max(low, y)));
        if (site.rows && low > site.rows[1]) return `体が根元より ${low - site.rows[1]} ドット下`;
        if (site.bed && M.bottom && stands) {
            stood.bed.add(b.key);
            // 足の列ごとに、足と水底の間にある行の数。水底は平らではないので、真ん中の値で見る。ずらして描く間は、足の列が変わるので見ない
            if (b.eased) return '';
            const gaps = [];
            eachPixel(b, (x, y) => {
                const bed = site.bed.y[x - site.bed.x];
                if (y === low && bed != null) gaps.push(bed - 1 - low);
            });
            const mid = gaps.sort((p, q) => p - q)[gaps.length >> 1];
            return mid ? `足が水底から ${mid} ドット離れている` : '';
        }
        if (!(site.rows || site.hold) || M.fly || M.still || M.stays || M.sideways || !stands || isTopView(sp)) return '';
        const at = feetAt(b, site.tilt || 0, M.belly);
        if (at == null) return '足がない';
        stood[site.rows ? 'trunk' : 'hold'].add(b.key);
        if (!touches(b, site, t)) return '足が足場から離れている';
        if (site.rows && b.u[0] !== 0) return at < site.rows[0] - 2 ? `足が見える幹より ${site.rows[0] - at} ドット上` : '';
        return site.hold && (at < site.hold[0] || at > site.hold[1]) ? `足の中央 ${at} が足場 ${site.hold.join('〜')} の外` : '';
    };
    list.forEach((sc) => {
        const env = envOf(sc.world.css, sc.world.dpr);
        const win = env.win;
        const plans = [];
        const plan = win.FieldPlan.plan;
        win.FieldPlan.plan = (d, o) => {
            const p = plan(d, o);
            plans.push(p);
            return p;
        };
        const root = new win._El('section');
        root.className = 'field';
        root._w = sc.world.css;
        root._h = 800;
        let f = null;
        const inner = H.stagesIn(env, () => {
            f = win.Field.mount(root, { data: data0, conditions: sc.cond, bands: sc.world.bands, paused: false });
        });
        if (!f) return;
        const sgs = plans[plans.length - 1].stages;
        // 計画した種は、すべて段にいる
        inner.forEach((S, si) => {
            const on = new Set(H.bodies(env, S).map((b) => b.key));
            (sgs[si] ? sgs[si].order : []).forEach((key) => {
                if (!on.has(key)) r0.add(`${tagOf(sc)}: ${key}`);
            });
        });
        // stamp は画素ごとに、最後に描いた回 gen と生き物の番号を保持する。値は gen × 1024 + 番号
        const state = inner.map((S, si) => ({ S, sg: sgs[si], sites: {}, stamp: new Uint32Array(S.W * S.H), who: [], first: {}, moved: {}, perched: {}, gone: {} }));
        state.forEach((st) => st.sg && st.sg.t.zones.forEach((z) => (st.sites[z.id] = z)));
        let gen = 0;
        env.run(null, 1800, (t) => {
            // 2 刻みに 1 回見る
            if (t % 2) return;
            gen++;
            state.forEach((st) => {
                const W = st.S.W;
                const H0 = st.S.H;
                const owner = st.sg && st.sg.owner;
                const homes = (st.sg && st.sg.homes) || {};
                st.who.length = 0;
                H.bodies(env, st.S).forEach((b) => {
                    bodiesSeen++;
                    const d = byKey[baseKey(b.d)] || b.d;
                    if (!(b.key in st.first)) st.first[b.key] = [b.x, b.y];
                    else if (st.first[b.key][0] !== b.x || st.first[b.key][1] !== b.y) st.moved[b.key] = true;
                    if (b.flying) st.moved[b.key] = true;
                    else if (b.flyer) st.perched[b.key] = true;
                    if (b.away || b.faded) {
                        st.gone[b.key] = true;
                        return;
                    }
                    const site = st.sites[b.zone.split('~')[0]];
                    const slip = t % 30 === 0 && site && !b.flying ? footing(st.sg.t, site, b, st.sg.data.sprites[b.key]) : '';
                    if (slip) r11.add(`${tagOf(sc)} ${t} 刻み: ${b.key} が ${site.id} で${slip}（${b.anim}）`);
                    const mine = homes[b.key] ? homes[b.key].owner : 0;
                    const exits = d.motion === 'swim' || (b.flyer && !needsPerch(d, sc.cond));
                    const id = st.who.push(b.key);
                    let out = false;
                    let foreign = false;
                    let hit = 0;
                    for (let r = 0; r < b.m.h; r++) {
                        for (let c = 0; c < b.m.w; c++) {
                            if (!b.m.m[r * b.m.w + c]) continue;
                            const x = b.x0 + c;
                            const y = b.y0 + r;
                            if (x < 0 || y < 0 || x >= W || y >= H0) {
                                out = true;
                                continue;
                            }
                            if (b.flying) continue;
                            const i = y * W + x;
                            if (owner && owner[i] !== mine) foreign = true;
                            const v = st.stamp[i];
                            if (v >>> 10 === gen && (v & 1023) !== id) hit = v & 1023;
                            st.stamp[i] = gen * 1024 + id;
                        }
                    }
                    if (out && !exits) r5.add(`${tagOf(sc)} ${t} 刻み: ${b.key}`);
                    if (!b.flying && (!owner || foreign)) r1.add(`${tagOf(sc)} ${t} 刻み: ${b.key}`);
                    if (hit) r2.add(`${tagOf(sc)} ${t} 刻み: ${b.key} × ${st.who[hit - 1]}`);
                });
            });
        });
        // 60 秒で移動していないが、1 回の休みが 60 秒以上になりうる個体
        const late = [];
        state.forEach((st) => {
            Object.keys(st.first).forEach((key) => {
                const a = st.S.actors.filter((q) => q.d.key === key)[0];
                if (!a) return;
                const d = byKey[baseKey(a.d)] || a.d;
                const M = motionOf(d);
                const rests = !!a.d.rest || !!a.d.resting || a.d.pace === 'hold';
                if (!M.still && !M.stays && !rests) {
                    movers++;
                    if (!st.moved[key]) {
                        if (longestRest(a) >= 1800) late.push({ a, key, from: st.first[key], moved: false });
                        else r3.add(`${tagOf(sc)}: ${key}`);
                    }
                }
                if (needsPerch(d, sc.cond) && !a.d.resting) {
                    perchers++;
                    if (!st.perched[key] || st.gone[key]) r6.add(`${tagOf(sc)}: ${key}${st.gone[key] ? '（消えた）' : '（止まらない）'}`);
                }
            });
        });
        if (late.length) {
            env.run(null, 3600, () => {
                late.forEach((q) => {
                    if (q.a.x !== q.from[0] || q.a.y !== q.from[1]) q.moved = true;
                });
            });
        }
        late.forEach((q) => {
            if (!q.moved) r3.add(`${tagOf(sc)}: ${q.key}`);
        });
        f.destroy();
    });
    check('R1 計画した種は、すべてフィールドに出現する', r0.n === 0, r0.info());
    check(`R1 飛んでいない生き物の描いた画素は、自分が占有する画素の中にある（${list.length} 場面・延べ ${bodiesSeen} 体）`, bodiesSeen > 0 && r1.n === 0, r1.info());
    check('R2 飛んでいない生き物どうしの描いた画素が重ならない', r2.n === 0, r2.info());
    check(`R3 移動する個体は 60 秒の間に 1 ドット以上移動する。1 回の休みが 60 秒以上になりうる個体は 3 分の間（${movers} 匹）`, movers > 0 && r3.n === 0, r3.info());
    check('R5 画面の外に出るのは、出現場所に空か海を含む飛ぶ種と、泳ぎ出る魚のみ', r5.n === 0, r5.info());
    check(`R6 止まり場が必要な種は 60 秒の間に 1 回以上止まり、画面の外へ消えない（${perchers} 匹）`, perchers > 0 && r6.n === 0, r6.info());
    const kinds = Object.keys(stood).map((k) => stood[k].size);
    check(`R11 足は足場と水底の上にあり、段差の途中で停止せず、幹にいる体は根元より下に出ない（幹 ${kinds[0]} 種・枝と低木 ${kinds[1]} 種・水底 ${kinds[2]} 種）`, kinds.every((n) => n > 0) && r11.n === 0, r11.info());
});

section('weave', () => {
    // 種ごとに、活動して配置される場面を 2 つまで選択する
    const left = {};
    data0.actors.filter(weaves).forEach((d) => (left[d.key] = 2));
    // 60 秒の間に、30 ドット以上離れた点へ飛んだ道。[種の key, まっすぐ進む長さ]
    const flights = [];
    scenes(1500, 20261225).forEach((sc) => {
        const eff = P.effects(data0, sc.cond);
        if (!Object.keys(left).some((key) => left[key] > 0 && eff[key].w > 0)) return;
        const on = planOf(data0, sc.world, sc.cond).stages.flatMap((sg) => placed(sg).filter((a) => left[a.key] > 0 && !a.rest && !a.resting));
        if (!on.length) return;
        on.forEach((a) => left[a.key]--);
        const env = envOf(sc.world.css, sc.world.dpr);
        const root = new env.win._El('section');
        root.className = 'field';
        root._w = sc.world.css;
        root._h = 800;
        let f = null;
        const inner = H.stagesIn(env, () => {
            f = env.win.Field.mount(root, { data: data0, conditions: sc.cond, bands: sc.world.bands, paused: false });
        });
        // 飛んでいる区間ごとの接地点
        const list = inner.flatMap((S) => S.actors.filter((a) => weaves(byKey[baseKey(a.d)]))).map((a) => ({ a, seg: null, legs: [] }));
        env.run(null, 1800, () =>
            list.forEach((w) => {
                const seg = !w.a.perched && !w.a.away && w.a.seg && w.a.seg.t === 'route' ? w.a.seg : null;
                if (seg && seg !== w.seg) w.legs.push([]);
                if (seg) w.legs[w.legs.length - 1].push([w.a.x, w.a.y]);
                w.seg = seg;
            }),
        );
        list.forEach((w) =>
            w.legs.forEach((p) => {
                const q = p[p.length - 1];
                if ((q[0] - p[0][0]) ** 2 + (q[1] - p[0][1]) ** 2 >= 900) flights.push([w.a.d.key, straightRun(p)]);
            }),
        );
        f.destroy();
    });
    // ほかの生き物の範囲に挟まれた所ではずらせないので、割合で見る
    const plain = flights.filter((q) => q[1] >= 30);
    const ok = flights.length > 0 && plain.length * 3 <= flights.length;
    check(`R10 蛇行して飛ぶ種の 30 ドット以上の道は、3 分の 2 以上が途中で曲がる（${new Set(flights.map((q) => q[0])).size} 種・${flights.length} 本のうち、まっすぐな道 ${plain.length} 本）`, ok, ok ? '' : [...new Set(plain.map((q) => q[0]))].join(' '));
});

section('cycle', () => {
    // 全画面の世界。fit 'screen' の世界の幅と空の行は field.js が決定するので、Field.mount が計画に渡した値を読む
    const screenWorld = (vw, vh) => {
        const env = H.load(ENGINE, { dpr: 1, reduced: false, vw, vh });
        global.document = env.win.document;
        // eslint-disable-next-line no-new-func
        SRC.forEach((src) => new Function('window', src)(env.win));
        let got = null;
        const plan = env.win.FieldPlan.plan;
        env.win.FieldPlan.plan = (d, o) => {
            got = got || o;
            return plan(d, o);
        };
        const root = new env.win._El('section');
        root.className = 'field';
        root._w = vw;
        root._h = vh;
        const f = env.win.Field.mount(root, { data: data0, conditions: FC.normalize({ season: '10', time: 'midday' }), fit: 'screen', keyboard: false, pointer: false, motion: 'always', paused: false });
        if (f) f.destroy();
        return got;
    };
    const steps = FC.cycle({ pattern: 'short' }).steps;
    // 循環が始まりうるステップ。月と時間帯ごとに、その組で最初のステップ
    const starts = [...new Set(steps.map((s) => steps.findIndex((q) => q.month === s.month && q.time === s.time)))].sort((a, b) => a - b);
    // from のステップから 1 周し、1 回も配置されなかった種を返す。計画には、それまでに配置された回 seen を渡す
    const missing = (o, from, data) => {
        const seen = {};
        const left = () => data.actors.filter((a) => !seen[a.key]).map((a) => a.key);
        for (const cond of steps.slice(from).concat(steps.slice(0, from))) {
            P.plan(data, { W: o.W, conditions: cond, tail: o.tail, frame: o.frame, sky: o.sky, bands: o.bands, seen }).stages.forEach((sg) => placed(sg).forEach((a) => (seen[baseKey(a)] = (seen[baseKey(a)] || 0) + 1)));
            if (!left().length) break;
        }
        return left();
    };
    // w が 0 を超えるステップがない種は、循環に出現しない
    const shown = data0.actors.filter((a) => steps.some((c) => ((P.effects(data0, c)[a.key] || {}).w || 0) > 0));
    const only = Object.assign({}, data0, { actors: shown });
    const bad = tally();
    const main = screenWorld(1920, 1080);
    starts.forEach((from) => {
        const miss = missing(main, from, only);
        if (miss.length) bad.add(`#${from}: ${miss.join(' ')}`);
    });
    check(`R9 全画面の 1920 × 1080（世界の幅 ${main.W}）は、どのステップから始めても循環の 1 周で全部の種が配置される（${shown.length} 種・始まり ${starts.length} 通り）`, starts.length > 1 && bad.n === 0, bad.info());
    const others = tally();
    const some = starts.filter((s, i) => i % Math.ceil(starts.length / 4) === 0);
    [[1366, 768], [1536, 864], [1280, 720], [2560, 1440]].forEach(([vw, vh]) => {
        const o = screenWorld(vw, vh);
        some.forEach((from) => {
            const miss = missing(o, from, only);
            if (miss.length) others.add(`${vw} × ${vh}（幅 ${o.W}）#${from}: ${miss.join(' ')}`);
        });
    });
    check('R9 ほかの 4 つの画面でも、循環の 1 周で全部の種が配置される', others.n === 0, others.info());
    // 種の順番を逆にしても成り立つ
    const flip = Object.assign({}, only, { actors: only.actors.slice().reverse() });
    const rev = tally();
    some.forEach((from) => {
        const miss = missing(main, from, flip);
        if (miss.length) rev.add(`#${from}: ${miss.join(' ')}`);
    });
    check('R9 種の順番を逆にしても、循環の 1 周で全部の種が配置される', rev.n === 0, rev.info());
});

console.log(fails ? `${fails} failed` : 'all ok');
process.exit(fails ? 1 : 0);
