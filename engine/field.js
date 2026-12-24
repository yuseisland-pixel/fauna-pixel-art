/*
 * 横から見た生態断面図に、動くドット絵の生き物を載せたフィールドを組む。
 * 読む順は tools/lib/payload.py の FIELD_SCRIPTS で、どのファイルも window に名前を 1 つ公開する。opts と api は mount の注に書いた。
 *
 *   var f = Field.mount(root, { data: data, conditions: cond, fit: 'page' });   // 組めなければ null
 *   f.setConditions(cond); f.setMoon(cond); f.actors(); f.focus(key); f.blur(); f.busy(); f.pause(); f.resume(); f.sky(); f.edges(); f.metrics(); f.destroy();
 *
 * - root は tools/lib/preview.py が出力する <section class="field">。段・canvas・ラベル・ピント枠・引き出し線はここで組む。
 * - 条件は FieldConditions.normalize の形にしてから使用する。空の月のみが移動した条件では組み直さず、地形の月のみを描き直す。
 * - 条件の名前は DOM に書かず、夜で変わる色は root の CSS 変数で渡す。
 */
(function (global) {
    'use strict';

    var doc = global.document;
    var SCREEN_W = 480; // fit 'screen' で世界の幅をこのドット数より狭くしない。海・磯・草地・池・川・林の 6 区画が入る幅
    var SCREEN_H = 179; // fit 'screen' で 1 段に使用する高さ。断面 160 と余白 19 の和
    var SCREEN_SHARE = 0.68; // fit 'screen' で画面の高さのうち世界に使用する割合
    var SCREEN_TAIL = 19; // fit 'screen' で断面の下に空けるドット数
    var GAP = 14; // 絵とラベルの間に空ける CSS px。ラベルの倍率が 1 のときの値で、引き出し線をこの長さで引く
    // 夜で変わる色 [昼, 夜]。ピント枠と引き出し線は、どの地の上でも見えるように芯と縁の 2 色にする
    var INK = {
        core: ['#1f1b20', '#ebe7d6'],
        halo: ['#ebe7d6', '#1f1b20'],
        layer: ['#d2bfa3', '#8f8494'],
        fg: ['#1f1b20', '#e3e0cb'],
    };

    function setVar(el, name, v) {
        el.style.setProperty(name, v);
    }
    // 地形・水面・天気の canvas で、1 ドットを描く画素数。拡大しても画素の境がぼけないブラウザでは 1 にし、field.css の
    // image-rendering で拡大する。canvas の画素数が、1 ドットの画素数の 2 乗分の 1 になる。ほかのブラウザでは、1 ドットの画素数 dpx で描く
    function dotPx(dpx) {
        var css = global.CSS;
        var crisp = !!css && typeof css.supports === 'function' && (css.supports('image-rendering', 'pixelated') || css.supports('image-rendering', 'crisp-edges'));
        return crisp ? 1 : dpx;
    }
    function make(tag, cls) {
        var el = doc.createElement(tag);
        if (cls) el.className = cls;
        return el;
    }
    function ariaHidden(el) {
        el.setAttribute('aria-hidden', 'true');
        return el;
    }
    function childOf(root, cls) {
        var list = root.children || [];
        for (var i = 0; i < list.length; i++) {
            if (list[i].classList && list[i].classList.contains(cls)) return list[i];
        }
        return null;
    }
    function parse(el) {
        if (!el) return null;
        try {
            return JSON.parse(el.textContent || 'null');
        } catch (e) {
            return null;
        }
    }
    function raf2(fn) {
        global.requestAnimationFrame(function () {
            global.requestAnimationFrame(fn);
        });
    }

    function read(root) {
        return { data: root ? parse(childOf(root, 'field-data')) : null, conf: (root ? parse(childOf(root, 'field-conf')) : null) || {} };
    }

    function dayOf(c) {
        return c.clock.slice(0, 10);
    }
    // 組み直すかを判定する文字列。季節は月と同じことを表すので含めない。空の月 moonSky も含めず、sameMoon で比べて月のみを描き直す。
    // 要素の一覧は呼ばれたときに読む
    function sceneKey(c) {
        var keys = ['month', 'night'].concat(
            global.FieldConditions.FACTOR_KEYS.filter(function (k) {
                return k !== 'season';
            }),
        );
        return keys
            .map(function (k) {
                return String(c[k]);
            })
            .concat([dayOf(c)])
            .join('|');
    }
    function sameConditions(a, b) {
        return sceneKey(a) === sceneKey(b);
    }
    function sameMoon(a, b) {
        var p = a.moonSky;
        var q = b.moonSky;
        return p.alt === q.alt && p.az === q.az && p.lit === q.lit && p.limb === q.limb;
    }
    // els の name・sci に、ページに渡した生き物 d のラベルに表示する文字を設定する。
    function fillCardText(els, d) {
        var F = global.Fauna;
        // 和名のない種は学名を和名の位置に表示し、属名と種小名のみを斜体にする
        els.name.textContent = '';
        if (d.name_latin && d.sci_parts && d.sci_parts.length) els.name.appendChild(F.sciNodes(d.sci_parts));
        else els.name.textContent = d.name || '';
        els.name.classList.toggle('is-latin', !!d.name_latin);
        if (d.name_latin) els.name.setAttribute('lang', 'la');
        else els.name.removeAttribute('lang');
        els.sci.textContent = '';
        if (d.sci_parts && d.sci_parts.length && !d.name_latin) els.sci.appendChild(F.sciNodes(d.sci_parts));
        els.sci.hidden = !d.sci_name || !!d.name_latin;
    }

    var ROOT_VARS = ['--field-sky', '--field-core', '--field-halo', '--field-layer-ink', '--field-fg', '--field-tail', '--field-card-scale'];

    // ───────── 1 ドットと世界 ─────────
    function scaleOf(fit, width, height, dpr) {
        if (fit === 'screen') {
            var byH = Math.floor((height * dpr * SCREEN_SHARE) / SCREEN_H);
            var byW = Math.floor((width * dpr) / SCREEN_W);
            var dpx = Math.max(Math.max(1, Math.ceil(2 * dpr - 1e-6)), Math.min(byH, byW));
            return { dpx: dpx, css: dpx / dpr, dpr: dpr };
        }
        return global.FieldReserve.scale(width, dpr);
    }
    function measure(root, fit) {
        var dpr = global.devicePixelRatio || 1;
        var width = root.clientWidth || global.innerWidth || 1280;
        var height = global.innerHeight || (doc.documentElement && doc.documentElement.clientHeight) || 900;
        var s = scaleOf(fit, width, height, dpr);
        var W = Math.max(120, Math.floor((width * dpr) / s.dpx));
        // fit 'screen' は枠の線を描かない。画面で余った高さを空の行として段の上に加え、空を画面の上端まで、地面を下端まで描く
        var sky = fit === 'screen' ? Math.max(0, Math.floor((height * dpr) / s.dpx) - SCREEN_H) : 0;
        return { s: s, W: W, tail: fit === 'screen' ? SCREEN_TAIL : global.FieldReserve.tail(s.css), sky: sky };
    }
    function sameWorld(a, b) {
        return !!a && !!b && a.W === b.W && a.s.dpx === b.s.dpx && a.tail === b.tail && a.s.dpr === b.s.dpr && a.sky === b.sky;
    }

    // ms ごとに step を呼ぶ。keepGoing が偽になると停止し、start でもう一度始める。step が偽を返す間は、描く段がないので
    // IDLE_MS ごとに確認する。その間に start を呼ぶと、ms 後に確認する
    var IDLE_MS = 1000;
    function makeLoop(ms, step, keepGoing) {
        var timer = 0;
        var idle = false;
        var next = function () {
            timer = 0;
            if (!keepGoing()) return;
            idle = !step();
            timer = global.setTimeout(next, idle ? Math.max(ms, IDLE_MS) : ms);
        };
        return {
            start: function () {
                if (timer && idle) {
                    global.clearTimeout(timer);
                    timer = 0;
                }
                idle = false;
                if (timer || !keepGoing()) return;
                timer = global.setTimeout(next, ms);
            },
            stop: function () {
                if (timer) global.clearTimeout(timer);
                timer = 0;
            },
        };
    }

    // ───────── ラベル・ピント枠・引き出し線 ─────────
    // 見えている体の矩形。段の左上からの CSS px で、actor.body() が空なら絵の枠を使用する
    function bodyBox(actor) {
        var r0 = actor.body();
        if (r0 && r0.w > 0 && r0.h > 0) return r0;
        return actor.box();
    }
    // 段 c で w × h のラベルを配置する位置。keepOutOf が返す箱に重なるなら下・左・右も試し、重なる面積が最小の側にする
    function cardSpot(c, actor, w, h, gap, keepOutOf) {
        var p = actor.cardAt(w, h, { gap: gap, margin: 6 });
        var keepOut = keepOutOf();
        if (!keepOut.length) return p;
        var ox = c.el.offsetLeft || 0;
        var oy = c.el.offsetTop || 0;
        var hits = function (q) {
            var n = 0;
            keepOut.forEach(function (bx) {
                var x0 = Math.max(q.x, bx.x - ox);
                var y0 = Math.max(q.y, bx.y - oy);
                var x1 = Math.min(q.x + w, bx.x - ox + bx.w);
                var y1 = Math.min(q.y + h, bx.y - oy + bx.h);
                if (x1 > x0 && y1 > y0) n += (x1 - x0) * (y1 - y0);
            });
            return n;
        };
        var best = { p: p, n: hits(p) };
        if (best.n > 0) {
            var bd = p.bounds;
            var ab = actor.box();
            var cyMid = Math.round(Math.min(Math.max(ab.y + ab.h / 2 - h / 2, bd.y0), Math.max(bd.y0, bd.y1 - h)));
            var more = [actor.cardAt(w, h, { gap: gap, margin: 6, prefer: 'below' })].filter(function (q) {
                return q.side === 'below';
            });
            [
                { side: 'left', x: Math.round(ab.x - gap - w), y: cyMid },
                { side: 'right', x: Math.round(ab.x + ab.w + gap), y: cyMid },
            ].forEach(function (q) {
                if (q.x >= bd.x0 && q.x + w <= bd.x1) more.push(q);
            });
            more.forEach(function (q) {
                var n = hits(q);
                if (n < best.n) best = { p: q, n: n };
            });
        }
        return best.p;
    }
    // ピント枠 fb からラベル p の辺まで引く線の矩形 {x, y, w, h, horizontal}。枠の側は辺の中ほどを起点にし、引けない長さなら null
    function leadLine(fb, p, w, h, gap, th) {
        var cx = fb.x + fb.w / 2;
        var cy = fb.y + fb.h / 2;
        var lx;
        var ly;
        var lw;
        var lh;
        var vertical = p.side === 'above' || p.side === 'below';
        if (vertical) {
            lx = Math.round(Math.min(Math.max(cx, p.x + 8), p.x + w - 8));
            ly = p.side === 'above' ? p.y + h : fb.y + fb.h;
            lh = p.side === 'above' ? fb.y - (p.y + h) : p.y - (fb.y + fb.h);
            lw = th;
        } else {
            ly = Math.round(Math.min(Math.max(cy, p.y + 8), p.y + h - 8));
            lx = p.side === 'left' ? p.x + w : fb.x + fb.w;
            lw = p.side === 'left' ? fb.x - (p.x + w) : p.x - (fb.x + fb.w);
            lh = th;
        }
        if (lw > 0 && lh > 0 && lw < gap * 6 && lh < gap * 6) return { x: lx, y: ly, w: lw, h: lh, horizontal: !vertical };
        return null;
    }
    // ラベル・ピント枠・引き出し線を 1 組生成し、触れた生き物の段へ移動して使用する。o.pointer が true ならラベルをリンクにする。
    // o.avoid は mount の opts.avoid、o.scaleVar はラベルの倍率を root に書いて返す関数、o.on は後始末と一緒に listener を登録する関数
    function makeCard(o) {
        var focusEl = ariaHidden(make('span', 'field-focus'));
        for (var k = 0; k < 4; k++) focusEl.appendChild(make('i'));
        focusEl.hidden = true;
        var leadEl = ariaHidden(make('span', 'field-lead'));
        leadEl.hidden = true;
        var card = ariaHidden(make(o.pointer ? 'a' : 'span', 'field-card'));
        card.hidden = true;
        if (o.pointer) {
            card.setAttribute('href', '#');
            card.setAttribute('tabindex', '-1');
        }
        var cardText = make('span', 'field-card-text');
        var cardName = make('span', 'field-card-name');
        var cardSci = make('span', 'field-card-sci');
        cardSci.setAttribute('lang', 'la');
        [cardName, cardSci].forEach(function (el) {
            cardText.appendChild(el);
        });
        var texts = { name: cardName, sci: cardSci };
        card.appendChild(cardText);
        var els = [focusEl, leadEl, card];
        var self = {
            el: card,
            shown: null, // ラベルを表示している生き物
            ctx: null, // その生き物の段
            bare: false, // focus の how.card が false のときはピント枠のみを表示する
            avoid: [], // focus の how.avoid。ラベルで覆いたくない箱
            moveTo: moveTo,
            remove: remove,
            show: show,
            layout: layout,
            close: close,
            hide: hide,
        };
        // 覆いたくない箱。focus の how.avoid がなければ、mount の opts.avoid が返す箱
        function avoidBoxes() {
            if (self.avoid.length) return self.avoid;
            var got = typeof o.avoid === 'function' ? o.avoid() : null;
            return Array.isArray(got) ? got : [];
        }
        function moveTo(parent) {
            els.forEach(function (el) {
                if (el.parentNode !== parent) parent.appendChild(el);
            });
        }
        function remove() {
            els.forEach(function (el) {
                if (el.parentNode) el.parentNode.removeChild(el);
            });
        }
        function showBrackets(c, actor) {
            var b = bodyBox(actor);
            var css = c.stage.metrics().css;
            var pad = Math.max(2, Math.round(css * 3));
            var r = { x: Math.round(b.x - pad), y: Math.round(b.y - pad), w: Math.round(b.w + pad * 2), h: Math.round(b.h + pad * 2) };
            setVar(focusEl, '--fx', r.x + 'px');
            setVar(focusEl, '--fy', r.y + 'px');
            setVar(focusEl, '--fw', r.w + 'px');
            setVar(focusEl, '--fh', r.h + 'px');
            focusEl.hidden = false;
            return r;
        }
        function fillCard(actor) {
            if (o.pointer) card.setAttribute('href', actor.url || '#');
            fillCardText(texts, actor.data);
        }
        function show(c, actor) {
            self.shown = actor;
            self.ctx = c;
            moveTo(c.el);
            if (!self.bare) fillCard(actor);
            layout(c, actor);
            // fauna.js は停止した姿を次の刻みで描くので 2 フレーム後に枠と線を測り直す
            raf2(function () {
                if (self.shown === actor && self.ctx === c && !focusEl.hidden) layout(c, actor);
            });
        }
        function layout(c, actor) {
            var fb = showBrackets(c, actor);
            if (self.bare) {
                card.hidden = true;
                leadEl.hidden = true;
                return;
            }
            card.hidden = false;
            var w = card.offsetWidth || 0;
            var h = card.offsetHeight || 0;
            var sc = o.scaleVar(c.stage.metrics().css);
            var gap = Math.round(GAP * sc);
            var p = cardSpot(c, actor, w, h, gap, avoidBoxes);
            setVar(card, '--cx', p.x + 'px');
            setVar(card, '--cy', p.y + 'px');
            var line = leadLine(fb, p, w, h, gap, Math.max(1, Math.round(c.stage.metrics().css)));
            if (line) {
                setVar(leadEl, '--lx', line.x + 'px');
                setVar(leadEl, '--ly', line.y + 'px');
                setVar(leadEl, '--lw', line.w + 'px');
                setVar(leadEl, '--lh', line.h + 'px');
                leadEl.classList.toggle('is-h', line.horizontal);
                leadEl.hidden = false;
            } else leadEl.hidden = true;
        }
        // ラベルと引き出し線のみを閉じる。ピント枠は Esc の後もフォーカスを示すために表示したままにする
        function close() {
            self.bare = false;
            card.hidden = true;
            leadEl.hidden = true;
        }
        function hide() {
            self.shown = null;
            self.ctx = null;
            self.bare = false;
            self.avoid = [];
            card.hidden = true;
            focusEl.hidden = true;
            leadEl.hidden = true;
        }
        if (o.pointer) {
            o.on(card, 'pointerenter', function (e) {
                if (self.shown && self.ctx && e.pointerType !== 'touch') self.ctx.stage.focus(self.shown);
            });
            o.on(card, 'pointerleave', function (e) {
                if (self.shown && self.ctx && e.pointerType !== 'touch') self.ctx.stage.blur();
            });
        }
        return self;
    }

    // ───────── 組む ─────────
    // opts: data・conditions・fit 'page' | 'screen'・bands 'auto' | 'one'・card {scale: 数 | 'dot'}・keyboard・pointer・
    // motion 'auto' | 'always'・paused・fair・avoid・onReady(api)・onFocus(actor)・onBlur(actor)。avoid はラベルで覆いたくない箱の
    // 配列を返す関数で、箱の座標は root の左上を原点とする CSS px。戻り値の api は下の注に書いた
    function mount(root, opts) {
        var F = global.Fauna;
        var T = global.FieldTerrain;
        var P = global.FieldPlan;
        var FC = global.FieldConditions;
        if (!root || !doc || !F || !T || !P || !FC) return null;
        opts = opts || {};
        var island = read(root);
        var data = opts.data || island.data;
        if (!data || !Array.isArray(data.actors)) return null;
        var labels = (island.conf && island.conf.labels) || {};
        var fit = opts.fit === 'screen' ? 'screen' : 'page';
        // bands が 'auto' なら世界の幅が 370 ドット未満で 2 段、'one' ならどの幅でも 1 段
        var bands = opts.bands === 'one' ? 'one' : 'auto';
        // fair が true なら、ラベルを表示した回を key ごとに数えて計画に渡し、まだラベルを表示していない種を先に配置する。
        // 段に出現しても、順が来る前に左か画面の外へ移動してラベルを飛ばされた種も、次のステップで先に配置する
        var seen = opts.fair === true ? {} : null;
        var keyboard = opts.keyboard !== false;
        var pointer = opts.pointer !== false;
        var always = opts.motion === 'always';
        var cardScale = opts.card && opts.card.scale != null ? opts.card.scale : 1;
        var rm = always || !global.matchMedia ? null : global.matchMedia('(prefers-reduced-motion: reduce)');
        var given = opts.conditions || null;
        var cond = FC.normalize(given);
        var look = T.look(cond);
        var paused = typeof opts.paused === 'boolean' ? opts.paused : F.isPaused();
        var under = childOf(root, 'field-under');
        var playBtn = under ? findPlay(under) : null;
        // マウスとタッチでラベルを表示しない画面では field.css が生き物を押せなくする
        root.classList.toggle('field--still', !pointer);

        var ctxs = []; // { el, sg, t, stage, cv: {terrain, water, fore, weather}, notes, focusout }
        var current = null; // 今の世界 { s, W, tail, sky }
        var destroyed = false;
        var cleanups = [];
        var on = function (target, type, fn) {
            target.addEventListener(type, fn);
            cleanups.push(function () {
                target.removeEventListener(type, fn);
            });
        };
        var card = makeCard({ pointer: pointer, avoid: opts.avoid, scaleVar: scaleVar, on: on });

        function paintVars() {
            var n = cond.night ? 1 : 0;
            setVar(root, '--field-sky', look.colors.sky);
            setVar(root, '--field-core', INK.core[n]);
            setVar(root, '--field-halo', INK.halo[n]);
            setVar(root, '--field-layer-ink', INK.layer[n]);
            setVar(root, '--field-fg', INK.fg[n]);
        }
        function scaleVar(css) {
            var sc = cardScale === 'dot' ? css / 2 : Number(cardScale);
            if (!(sc > 0)) sc = 1;
            setVar(root, '--field-card-scale', String(+sc.toFixed(4)));
            return sc;
        }

        function makeStage() {
            var el = make('div', 'field-stage');
            var cv = {};
            ['terrain', 'water', 'fore', 'weather'].forEach(function (name) {
                cv[name] = ariaHidden(make('canvas', 'field-' + name));
                el.appendChild(cv[name]);
            });
            var notes = ariaHidden(make('div', 'field-notes'));
            el.appendChild(notes);
            return { el: el, cv: cv, notes: notes };
        }

        function mountOne(sg) {
            var parts = makeStage();
            var c = { el: parts.el, sg: sg, t: sg.t, stage: null, cv: parts.cv, notes: parts.notes };
            if (under) root.insertBefore(c.el, under);
            else root.appendChild(c.el);
            var mo = {
                data: sg.data,
                night: cond.night,
                seed: dayOf(cond),
                prefer: sg.order,
                label: labels.actors || null,
                hitMin: 36,
                roving: keyboard,
                paused: paused,
                layout: function () {
                    // 世界が変わったら組み直しを予約し、今回は今の組み方のまま返す
                    if (!sameWorld(measure(root, fit), current)) scheduleRemount();
                    return { width: current.W, height: sg.t.H, zones: sg.zones, scale: current.s };
                },
                onLayout: function (st) {
                    draw(c, st);
                    placeLayers(c, st);
                    card.hide();
                },
                onRun: function () {
                    // 最初の段を組む間は、水面と天気のタイマーがまだない
                    if (waterLoop) startLoops();
                },
                onFocus: function (actor) {
                    card.show(c, actor);
                    if (typeof opts.onFocus === 'function') opts.onFocus(entry(c, actor));
                },
                onBlur: function (actor) {
                    // Esc でラベルを閉じたときはフォーカスが残るので、ピント枠は表示したままにする。ほかの段のラベルは閉じない。
                    // 2 段で段をまたいでフォーカスを移すと、前の段で起きた onBlur が移った先のラベルを表示した後に届くため
                    if (!card.ctx || card.ctx === c) {
                        if (actor && actor.el && doc.activeElement === actor.el && !card.bare) card.close();
                        else card.hide();
                    }
                    if (typeof opts.onBlur === 'function') opts.onBlur(entry(c, actor));
                },
                keep: function (node) {
                    // マウスとタッチを受けない画面では、ラベルの外に触れても閉じない
                    return !pointer || card.el.contains(node);
                },
            };
            if (always) mo.reduced = false;
            // 夜明けと日没は、生き物にも地形と同じ光の色を当てる
            if (look.creatures) mo.tone = look.creatures;
            c.stage = F.mount(c.el, mo);
            if (!c.stage) {
                root.removeChild(c.el);
                return null;
            }
            var layer = childOf(c.el, 'fauna-layer');
            // キーボードもマウスとタッチも受けない画面では、生き物の層を inert にする
            if (layer && !keyboard && !pointer) layer.setAttribute('inert', '');
            // フォーカスが生き物から離れたら、表示したままのピント枠も隠す
            c.focusout = function (e) {
                if (!card.shown || card.ctx !== c || card.el.contains(e.relatedTarget)) return;
                if (!e.relatedTarget || !card.shown.el || e.relatedTarget !== card.shown.el) {
                    global.setTimeout(function () {
                        if (card.shown && card.shown.el && doc.activeElement !== card.shown.el && card.el.hidden) card.hide();
                    }, 0);
                }
            };
            c.el.addEventListener('focusout', c.focusout);
            return c;
        }

        function clearStages() {
            ctxs.forEach(function (c) {
                c.stage.destroy();
                c.el.removeEventListener('focusout', c.focusout);
                if (c.el.parentNode) c.el.parentNode.removeChild(c.el);
            });
            ctxs = [];
        }

        // 計画を先に作成してから前の段を削除する。計画で例外が起きたら前の段をそのままにして例外を投げる
        function mountAll() {
            var world = measure(root, fit);
            var tail = world.tail;
            var nextLook = T.look(cond);
            var plan = P.plan(data, {
                W: world.W,
                conditions: cond,
                tail: function () {
                    return tail;
                },
                frame: fit !== 'screen',
                sky: world.sky,
                bands: bands,
                seen: seen,
            });
            clearStages();
            card.hide();
            current = world;
            look = nextLook;
            paintVars();
            setVar(root, '--field-tail', tail * current.s.css + 'px');
            scaleVar(current.s.css);
            plan.stages.forEach(function (sg) {
                var c = mountOne(sg);
                if (c) ctxs.push(c);
            });
            if (ctxs.length) card.moveTo(ctxs[0].el);
            ctxs.forEach(function (c) {
                T.animate(c.cv.water, c.t, dotPx(c.stage.metrics().dpx), tick);
            });
            startLoops();
            if (typeof opts.onReady === 'function') opts.onReady(api);
        }
        var remountTimer = 0;
        function scheduleRemount() {
            if (remountTimer || destroyed) return;
            remountTimer = global.setTimeout(function () {
                remountTimer = 0;
                if (destroyed) return;
                try {
                    mountAll();
                } catch (e) {
                    // 組めなければ前の段のまま。次に画面のサイズか条件が変わったときに組み直す
                }
            }, 120);
        }

        // ───────── 描く ─────────
        var tick = 0;
        var wtick = 0;
        function draw(c, st) {
            var m = st.metrics();
            var px = dotPx(m.dpx);
            T.paint(c.cv.terrain, c.t, px);
            T.paintFg(c.cv.fore, c.t, px);
            [c.cv.terrain, c.cv.fore, c.cv.water, c.cv.weather].forEach(function (cv) {
                setVar(cv, '--field-cw', (c.t.W * m.dpx) / m.dpr + 'px');
                setVar(cv, '--field-ch', (c.t.H * m.dpx) / m.dpr + 'px');
            });
            T.animate(c.cv.water, c.t, px, tick);
            T.particles(c.cv.weather, c.t, px, wtick);
        }
        // 一時停止したときと、motion が 'always' でなく動きを減らす設定のときは、水面も天気も動かさない
        function motionStopped() {
            return paused || (!!rm && !!rm.matches);
        }
        // 見えている段にのみ次の 1 枚を描く。描いた段があれば true
        function stepRunning(paint) {
            var any = false;
            ctxs.forEach(function (c) {
                if (!c.stage.running) return;
                any = true;
                paint(c);
            });
            return any;
        }
        function falling() {
            return ctxs.some(function (c) {
                return !!(c.t.look.fx && c.t.look.fx.drops);
            });
        }
        var waterLoop = makeLoop(
            250,
            function () {
                var drawn = stepRunning(function (c) {
                    T.animate(c.cv.water, c.t, dotPx(c.stage.metrics().dpx), tick + 1);
                });
                if (drawn) tick++;
                return drawn;
            },
            function () {
                return !destroyed && !motionStopped();
            },
        );
        // 降る雨・雪と風の落ち葉。降るものがない天気では回さない
        var weatherLoop = makeLoop(
            100,
            function () {
                var drawn = stepRunning(function (c) {
                    T.particles(c.cv.weather, c.t, dotPx(c.stage.metrics().dpx), wtick + 1);
                });
                if (drawn) wtick++;
                return drawn;
            },
            function () {
                return !destroyed && !motionStopped() && falling();
            },
        );
        // 一時停止と動きを減らす設定の間は、水面と天気のタイマーを停止する。再開したときと設定が変わったときに始める。
        // 段が刻みを始めたときにも呼び、IDLE_MS を待たずに描く。タブが表示されたときと、段が画面に入ったときである
        function startLoops() {
            waterLoop.start();
            weatherLoop.start();
        }
        if (rm) {
            if (rm.addEventListener) on(rm, 'change', startLoops);
            else if (rm.addListener) {
                rm.addListener(startLoops);
                cleanups.push(function () {
                    rm.removeListener(startLoops);
                });
            }
        }

        // 地層の名前を林の右端に配置する。名前は conf の labels.layers に含め、なければ表示しない
        function placeLayers(c, st) {
            if (!c.notes || !c.t) return;
            var m = st.metrics();
            c.notes.textContent = '';
            var names = labels.layers || {};
            c.t.layers.forEach(function (l) {
                if (!names[l.key]) return;
                var el = make('span', 'field-layer');
                el.textContent = names[l.key];
                setVar(el, '--ny', l.y * m.css + 'px');
                setVar(el, '--nr', Math.max(0, m.cssWidth - l.x * m.css) + 'px');
                c.notes.appendChild(el);
            });
        }

        // ───────── 今いる生き物 ─────────
        function entry(c, actor) {
            if (!actor) return null;
            var d = actor.data || {};
            var ox = c.el.offsetLeft || 0;
            var oy = c.el.offsetTop || 0;
            return {
                key: d.base_key || actor.key,
                name: actor.name,
                get x() {
                    var b = bodyBox(actor);
                    return ox + b.x + b.w / 2;
                },
                box: function () {
                    var b = bodyBox(actor);
                    return { x: ox + b.x, y: oy + b.y, w: b.w, h: b.h };
                },
                get away() {
                    return !!actor.away;
                },
                resting: d.resting || false,
                stage: ctxs.indexOf(c),
                _c: c,
                _a: actor,
            };
        }
        function actors() {
            var out = [];
            ctxs.forEach(function (c) {
                c.stage.actors.forEach(function (a) {
                    out.push(entry(c, a));
                });
            });
            return out.sort(function (p, q) {
                return p.x - q.x;
            });
        }
        function locate(t) {
            if (!t) return null;
            if (t._c && t._a && ctxs.indexOf(t._c) >= 0) return { c: t._c, a: t._c.stage.find(t._a) };
            for (var i = 0; i < ctxs.length; i++) {
                var a = ctxs[i].stage.find(t) || (typeof t === 'string' ? ctxs[i].stage.find(t + '__rest') : null);
                if (a) return { c: ctxs[i], a: a };
            }
            return null;
        }

        // ───────── 一時停止 ─────────
        function syncPlay() {
            if (!playBtn) return;
            playBtn.btn.setAttribute('aria-label', paused ? labels.play || '' : labels.pause || '');
            if (playBtn.bars) playBtn.bars.hidden = paused;
            if (playBtn.tri) playBtn.tri.hidden = !paused;
        }
        on(doc, 'fauna:pause', function (e) {
            paused = !!(e && e.detail ? e.detail.paused : F.isPaused());
            syncPlay();
            startLoops();
        });
        if (playBtn) {
            playBtn.btn.hidden = false;
            on(playBtn.btn, 'click', function () {
                // 次に開いたときも一時停止したままにする
                F.setPaused(!paused);
            });
            syncPlay();
        }
        on(global, 'resize', function () {
            if (!sameWorld(measure(root, fit), current)) scheduleRemount();
        });

        // 組み直さない条件 c に変え、空の月が移動していれば地形の月のみを描き直す。月が移動したら true
        function moveMoon(next, c) {
            var moved = !sameMoon(c, cond);
            given = next || null;
            cond = c;
            if (!moved) return false;
            ctxs.forEach(function (x) {
                if (T.moonTo(x.t, c.moonSky)) T.paint(x.cv.terrain, x.t, dotPx(x.stage.metrics().dpx));
            });
            return true;
        }

        var api = {
            // 組めなかったときは、前の条件と段のまま例外を投げる
            setConditions: function (next) {
                if (destroyed) return;
                var c = FC.normalize(next);
                if (sameConditions(c, cond)) {
                    moveMoon(next, c);
                    if (typeof opts.onReady === 'function') opts.onReady(api);
                    return;
                }
                var before = { given: given, cond: cond, ctxs: ctxs };
                given = next || null;
                cond = c;
                try {
                    mountAll();
                } catch (e) {
                    // 前の段を削除する前の例外なら、前の条件を復元する
                    if (ctxs === before.ctxs) {
                        given = before.given;
                        cond = before.cond;
                    }
                    throw e;
                }
            },
            // 組み直さない条件で空の月のみが移動したなら地形の月のみを描き直して true。
            // 組み直す条件なら false で、呼ぶ側が setConditions を呼ぶ
            setMoon: function (next) {
                if (destroyed) return false;
                var c = FC.normalize(next);
                return sameConditions(c, cond) ? moveMoon(next, c) : false;
            },
            actors: actors,
            // how.avoid はラベルで覆いたくない箱の配列で、actors() の box() と同じ形。how.card が false ならピント枠のみを表示する
            focus: function (t, how) {
                var hit = locate(t);
                if (!hit || !hit.a) return false;
                var bare = !!how && how.card === false;
                ctxs.forEach(function (c) {
                    // ピント枠のみのときは同じ段で前に選択した生き物も先に放す。放すときに card.bare が false に戻るため
                    if (c !== hit.c || bare) c.stage.blur(true);
                });
                card.bare = bare;
                var want = how && Array.isArray(how.avoid) ? how.avoid.slice() : [];
                hit.c.stage.focus(hit.a);
                // 前のラベルを閉じる card.hide が avoid を空にするので、stage.focus の後に avoid を設定してラベルを再配置する
                card.avoid = want;
                if (want.length && card.shown && card.ctx === hit.c && !card.el.hidden) card.layout(hit.c, card.shown);
                // fair のときはラベルを表示した回を数える。ピント枠のみのときは数えず、休む姿の生き物は元になった種の key で数える
                if (seen && !bare) {
                    var k = (hit.a.data && hit.a.data.base_key) || hit.a.key;
                    seen[k] = (seen[k] || 0) + 1;
                }
                return true;
            },
            blur: function () {
                ctxs.forEach(function (c) {
                    c.stage.blur(true);
                });
                card.hide();
            },
            // 組み直すと失うものがあるか。開いているラベルと、段の中にあるフォーカスを見る
            busy: function () {
                var active = doc.activeElement;
                return !card.el.hidden || !!(active && active.closest && active.closest('.field-stage'));
            },
            pause: function () {
                F.setPaused(true, { remember: false });
            },
            resume: function () {
                F.setPaused(false, { remember: false });
            },
            sky: function () {
                return look.colors.sky;
            },
            // 絵のいちばん上の行といちばん下の行で多い色 {top, bottom}。ページの地を絵に続けるために使用する
            edges: function () {
                var top = ctxs.length ? T.edges(ctxs[0].t).top : null;
                var bottom = ctxs.length ? T.edges(ctxs[ctxs.length - 1].t).bottom : null;
                return { top: top || look.colors.sky, bottom: bottom || look.colors.sky };
            },
            metrics: function () {
                var m = ctxs.length ? ctxs[0].stage.metrics() : { dpx: current.s.dpx, css: current.s.css, dpr: current.s.dpr, width: current.W, height: 0 };
                return {
                    dpx: m.dpx,
                    css: m.css,
                    dpr: m.dpr,
                    width: m.width,
                    height: m.height,
                    cssWidth: (m.width * m.dpx) / m.dpr,
                    cssHeight: (m.height * m.dpx) / m.dpr,
                    bands: ctxs.length,
                };
            },
            conditions: function () {
                return given;
            },
            destroy: function () {
                if (destroyed) return;
                clearStages();
                destroyed = true;
                if (remountTimer) global.clearTimeout(remountTimer);
                remountTimer = 0;
                waterLoop.stop();
                weatherLoop.stop();
                cleanups.forEach(function (fn) {
                    fn();
                });
                cleanups = [];
                card.remove();
                ROOT_VARS.forEach(function (v) {
                    root.style.removeProperty(v);
                });
                root.classList.remove('field--still');
                if (playBtn) playBtn.btn.hidden = true;
            },
        };

        try {
            mountAll();
        } catch (e) {
            // listener とタイマーが残らないように後始末をしてから例外を投げる
            api.destroy();
            throw e;
        }
        if (!ctxs.length) {
            api.destroy();
            return null;
        }
        return api;
    }

    function findPlay(under) {
        var stack = [under];
        while (stack.length) {
            var el = stack.shift();
            if (el.classList && el.classList.contains('field-play')) {
                return { btn: el, bars: childOf(el, 'field-play-bars'), tri: childOf(el, 'field-play-tri') };
            }
            Array.prototype.forEach.call(el.children || [], function (ch) {
                stack.push(ch);
            });
        }
        return null;
    }

    global.Field = { mount: mount, read: read, fillCardText: fillCardText, sceneKey: sceneKey };
})(window);
