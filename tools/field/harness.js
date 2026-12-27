// engine/fauna.js を偽の DOM で実行する。ブラウザを使用せずに生き物の位置・数・重なりを調べる。
//   const H = require('./harness.js');
//   const env = H.load('<fauna.js のパス>', { dpr: 1, reduced: false });
//   const st = env.mount({ data, width, height, zones, scale: {dpx: 2}, ... });   // Fauna.mount と同じ
//   env.run(st, 300);   // 300 刻み（1/30 秒）進める
//   const SRC = H.fieldSources('<fauna.js のパス>', '<入力のフォルダ>', { upTo: 'field.js' });
// 描画は行わない（canvas は空の stub）。時間は偽の時計（rAF 60Hz・setTimeout）で進める。
'use strict';
const fs = require('fs');
const path = require('path');

function makeWindow(opt) {
    const dpr = opt.dpr || 1;
    let now = 1000;
    let rafSeq = 0;
    let raf = new Map();
    let timerSeq = 0;
    const timers = new Map();
    const ctxStub = {
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
        drawImage() {},
        clearRect() {},
        fillRect() {},
        imageSmoothingEnabled: false,
    };
    class ClassList {
        constructor() {
            this.set = new Set();
        }
        add(c) {
            this.set.add(c);
        }
        remove(c) {
            this.set.delete(c);
        }
        contains(c) {
            return this.set.has(c);
        }
        toggle(c, on) {
            if (on === undefined) on = !this.set.has(c);
            if (on) this.set.add(c);
            else this.set.delete(c);
            return on;
        }
    }
    class Style {
        constructor() {
            this.props = {};
        }
        setProperty(n, v) {
            this.props[n] = v;
        }
        removeProperty(n) {
            delete this.props[n];
        }
        getPropertyValue(n) {
            return this.props[n] || '';
        }
    }
    class El {
        constructor(tag) {
            this.tagName = String(tag).toUpperCase();
            this.children = [];
            this.parentNode = null;
            this.style = new Style();
            this.classList = new ClassList();
            this.attrs = {};
            this.listeners = {};
            this.hidden = false;
            this._w = 0;
            this._h = 0;
            this.width = 0;
            this.height = 0;
        }
        get className() {
            return [...this.classList.set].join(' ');
        }
        set className(v) {
            this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean));
        }
        get firstChild() {
            return this.children[0] || null;
        }
        appendChild(c) {
            if (c.parentNode) c.parentNode.removeChild(c);
            c.parentNode = this;
            this.children.push(c);
            return c;
        }
        insertBefore(c, ref) {
            if (c.parentNode) c.parentNode.removeChild(c);
            const i = this.children.indexOf(ref);
            c.parentNode = this;
            if (i < 0) this.children.push(c);
            else this.children.splice(i, 0, c);
            return c;
        }
        removeChild(c) {
            const i = this.children.indexOf(c);
            if (i >= 0) this.children.splice(i, 1);
            c.parentNode = null;
            return c;
        }
        setAttribute(n, v) {
            this.attrs[n] = String(v);
        }
        getAttribute(n) {
            return n in this.attrs ? this.attrs[n] : null;
        }
        removeAttribute(n) {
            delete this.attrs[n];
        }
        hasAttribute(n) {
            return n in this.attrs;
        }
        addEventListener(t, fn) {
            (this.listeners[t] = this.listeners[t] || []).push(fn);
        }
        removeEventListener(t, fn) {
            const l = this.listeners[t];
            if (!l) return;
            const i = l.indexOf(fn);
            if (i >= 0) l.splice(i, 1);
        }
        dispatch(type, ev) {
            ev = ev || {};
            ev.type = type;
            ev.target = ev.target || this;
            ev.preventDefault = ev.preventDefault || (() => (ev.defaultPrevented = true));
            let e = this;
            while (e) {
                (e.listeners[type] || []).slice().forEach((fn) => fn(ev));
                e = e.parentNode;
            }
            (docListeners[type] || []).slice().forEach((fn) => fn(ev));
        }
        get clientWidth() {
            return this._w;
        }
        get clientHeight() {
            return this._h;
        }
        get clientLeft() {
            return 0;
        }
        get clientTop() {
            return 0;
        }
        getBoundingClientRect() {
            return { left: 0, top: 0, right: this._w, bottom: this._h, width: this._w, height: this._h };
        }
        closest(sel) {
            let e = this;
            const cls = sel.split('.').filter(Boolean).pop();
            while (e) {
                if (e.classList && e.classList.contains(cls)) return e;
                e = e.parentNode;
            }
            return null;
        }
        contains(n) {
            let e = n;
            while (e) {
                if (e === this) return true;
                e = e.parentNode;
            }
            return false;
        }
        querySelectorAll(sel) {
            const cls = sel.split('.').filter(Boolean).pop();
            const out = [];
            const walk = (e) => {
                e.children.forEach((c) => {
                    if (c.classList.contains(cls)) out.push(c);
                    walk(c);
                });
            };
            walk(this);
            return out;
        }
        focus() {
            if (win.document.activeElement === this) return;
            const prev = win.document.activeElement;
            win.document.activeElement = this;
            if (prev && prev.dispatch) prev.dispatch('focusout', { target: prev, relatedTarget: this });
            this.dispatch('focusin', { target: this, relatedTarget: prev });
        }
        get tabIndex() {
            return this.attrs.tabindex != null ? Number(this.attrs.tabindex) : this.tagName === 'A' ? 0 : -1;
        }
        set tabIndex(v) {
            this.attrs.tabindex = String(v);
        }
        getContext() {
            return ctxStub;
        }
    }
    const docListeners = {};
    const document = {
        hidden: false,
        activeElement: null,
        createElement: (t) => new El(t),
        createDocumentFragment: () => new El('#frag'),
        createTextNode: (s) => ({ textContent: s }),
        documentElement: { clientWidth: opt.vw || 1280, clientHeight: opt.vh || 900 },
        addEventListener(t, fn) {
            (docListeners[t] = docListeners[t] || []).push(fn);
        },
        removeEventListener(t, fn) {
            const l = docListeners[t];
            if (!l) return;
            const i = l.indexOf(fn);
            if (i >= 0) l.splice(i, 1);
        },
        getElementById: () => null,
    };
    // 動きを減らす設定。win._setReduced(真偽) で設定を変え、change を受ける関数を呼ぶ
    let reduced = !!opt.reduced;
    const reducedFns = [];
    const mq = (q) => {
        const rm = /reduced-motion/.test(q);
        return {
            get matches() {
                return rm && reduced;
            },
            media: q,
            addEventListener(t, fn) {
                if (rm && t === 'change') reducedFns.push(fn);
            },
            removeEventListener(t, fn) {
                const i = rm ? reducedFns.indexOf(fn) : -1;
                if (i >= 0) reducedFns.splice(i, 1);
            },
        };
    };
    const win = {
        document,
        devicePixelRatio: dpr,
        innerWidth: opt.vw || 1280,
        innerHeight: opt.vh || 900,
        scrollX: 0,
        scrollY: 0,
        matchMedia: mq,
        getComputedStyle: () => ({ position: 'relative' }),
        addEventListener() {},
        removeEventListener() {},
        requestAnimationFrame(fn) {
            const id = ++rafSeq;
            raf.set(id, fn);
            return id;
        },
        cancelAnimationFrame(id) {
            raf.delete(id);
        },
        setTimeout(fn, ms) {
            const id = ++timerSeq;
            timers.set(id, { fn, at: now + (ms || 0) });
            return id;
        },
        clearTimeout(id) {
            timers.delete(id);
        },
        // 偽の時計を画面の書き換え 1 回分進める
        _frame() {
            now += 1000 / 60;
            for (const [id, t] of [...timers]) {
                if (t.at <= now) {
                    timers.delete(id);
                    t.fn();
                }
            }
            const q = raf;
            raf = new Map();
            for (const fn of q.values()) fn(now);
        },
        _setReduced(on) {
            reduced = !!on;
            reducedFns.slice().forEach((fn) => fn({ matches: reduced, media: '(prefers-reduced-motion: reduce)' }));
        },
        _El: El,
        _docListeners: docListeners,
    };
    return win;
}

function load(faunaPath, opt) {
    opt = opt || {};
    const win = makeWindow(opt);
    // 中を調べられるように Stage と内部の関数を window.__fauna に公開する。読み込んだ文字列を置き換えるので元のファイルは変えない
    const src = fs.readFileSync(faunaPath, 'utf8').replace(
        'global.Fauna = {',
        'global.__fauna = { Stage: Stage, normZones: normZones, maskOf: maskOf, opaqueBox: opaqueBox };\n    global.Fauna = {',
    );
    // eslint-disable-next-line no-new-func
    new Function('window', src)(win);
    const F = win.Fauna;
    return {
        win,
        F,
        mount(o) {
            const root = new win._El('div');
            root._w = o.cssW || Math.round(((o.width || 100) * (o.scale && o.scale.dpx ? o.scale.dpx : 2)) / (win.devicePixelRatio || 1));
            root._h = o.cssH || Math.round(((o.height || 100) * (o.scale && o.scale.dpx ? o.scale.dpx : 2)) / (win.devicePixelRatio || 1));
            // mount の中で生成する Stage を捕まえる
            const S = win.__fauna.Stage;
            let inner = null;
            const proto = S.prototype.fill;
            S.prototype.fill = function (initial) {
                inner = inner || this;
                return proto.call(this, initial);
            };
            const st = F.mount(root, o);
            S.prototype.fill = proto;
            st._root = root;
            st._inner = inner;
            return st;
        },
        // n 刻み（1/30 秒）進める。each(t) があれば刻みごとに呼ぶ
        run(st, n, each) {
            for (let t = 0; t < n; t++) {
                win._frame();
                win._frame();
                if (each) each(t);
            }
        },
    };
}

// 重なり: 2 匹の絵を囲む矩形（ドット）が重なる面積。st.actors（公開の actor）と、box() は CSS px なのでドットに変換する
function boxes(st) {
    const css = st.metrics().css;
    return st.actors
        .filter((a) => !a.away)
        .map((a) => {
            const b = a.box();
            return { a, x0: Math.round(b.x / css), y0: Math.round(b.y / css), x1: Math.round((b.x + b.w) / css), y1: Math.round((b.y + b.h) / css) };
        });
}
function overlapArea(p, q) {
    const w = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0);
    const h = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
    return w > 0 && h > 0 ? w * h : 0;
}

// 2 つの面 p・q で、不透明な画素が重なる数。面は m・w・h で、左上は px0・py0 と qx0・qy0（世界のドット）
function pixCount(p, px0, py0, q, qx0, qy0) {
    const x0 = Math.max(px0, qx0);
    const y0 = Math.max(py0, qy0);
    const x1 = Math.min(px0 + p.w, qx0 + q.w);
    const y1 = Math.min(py0 + p.h, qy0 + q.h);
    let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (p.m[(y - py0) * p.w + (x - px0)] && q.m[(y - qy0) * q.w + (x - qx0)]) n++;
    return n;
}
// 生き物 a の今の向きとアニメの 1 枚目で、不透明な画素の外接矩形 [x0, y0, x1, y1]。世界のドットで、右と下は含まない
function bodyRect(env, S, a) {
    const m = env.win.__fauna.maskOf(a.sp, a.o, a.anim);
    let x0 = 1e9;
    let y0 = 1e9;
    let x1 = -1;
    let y1 = -1;
    for (let r = 0; r < m.h; r++) {
        for (let c = 0; c < m.w; c++) {
            if (!m.m[r * m.w + c]) continue;
            x0 = Math.min(x0, c);
            x1 = Math.max(x1, c);
            y0 = Math.min(y0, r);
            y1 = Math.max(y1, r);
        }
    }
    const off = S.offsetOf(a);
    const L = a.x + off[0] - m.ax;
    const T = a.y + off[1] - m.ay;
    return [L + x0, T + y0, L + x1 + 1, T + y1 + 1];
}
// 生き物 a を最後に描いた枚の面 m と、その左上 x0・y0（世界のドット）。render が保存した向き dO・絵 dAnim・枚 dFrame と、
// 体の中心を保つずれ ease を含む位置 tx・ty から求める。fauna.js の余白 PAD は 1 ドット。描いていなければ、今の向きとアニメの 1 枚目
function drawnAt(env, S, a) {
    if (!a.dO || a.tx == null) {
        const m0 = env.win.__fauna.maskOf(a.sp, a.o, a.anim);
        const off = S.offsetOf(a);
        return { m: m0, x0: a.x + off[0] - m0.ax, y0: a.y + off[1] - m0.ay };
    }
    const m = env.win.__fauna.maskOf(a.sp, a.dO, a.dAnim, a.dFrame);
    return { m, x0: Math.round(a.tx / S.dpx) + 1, y0: Math.round(a.ty / S.dpx) + 1 };
}
// fn() の中で生成された段の中身を、生成された順に返す。Field.mount が段ごとに呼ぶ Fauna.mount の中を調べるために使用する
function stagesIn(env, fn) {
    const S = env.win.__fauna.Stage;
    const made = [];
    const proto = S.prototype.fill;
    S.prototype.fill = function (initial) {
        if (made.indexOf(this) < 0) made.push(this);
        return proto.call(this, initial);
    };
    try {
        fn();
    } finally {
        S.prototype.fill = proto;
    }
    return made;
}
// 段の中身 S にいる生き物ごとに、最後に描いた体を返す。d は渡した生き物のデータ、x・y は接地点、m は不透明な画素の面（m・w・h）、
// x0・y0 は面の左上（世界のドット）。flying は飛ぶ種が止まらずに空中にいるか、away は画面の外にいるか、faded は消えている途中か。
// motion は tempo を反映した motion、zone は区画の id、u は背の向き、anim と frame は描いた絵の名前と枚の番号。
// eased は、振り向いた後に体の中心を保つためにずらして描いているか
function bodies(env, S) {
    return S.actors.map((a) => {
            const at = drawnAt(env, S, a);
            return { key: a.d.key, d: a.d, motion: a.motion, flyer: !!a.motion.fly, flying: !!a.motion.fly && !a.perched, away: !!a.away, faded: !!a.faded, x: a.x, y: a.y, m: at.m, x0: at.x0, y0: at.y0, zone: a.zone ? a.zone.id : '', u: a.u, anim: a.dAnim || a.anim, frame: a.dFrame || 0, eased: !!a.ease };
        });
}
// 跳ぶ種が蹴ってから着地するまでの間か。跳び越えるのはよいので、重なりの検査は、この間に描く枚を数えない。着地した後の枚は数える
function midJump(a) {
    const s = a.seg;
    return !!(a.hopping && s && s.arc && s.k > s.arc.c && s.k < s.arc.c + 2 + s.arc.t);
}

// フィールドのページが fauna.js の後に読むスクリプトの中身を、読む順に返す。順は、入力のフォルダに書いた
// field_scripts.json で、tools/lib/payload.py の FIELD_SCRIPTS と同じ。opt.upTo のファイルまでを読み、opt.skip のファイルは
// 読まず、opt.last のファイルは最後に回す。ファイルは fauna.js と同じフォルダから読む
function fieldSources(faunaPath, inputs, opt) {
    const names = JSON.parse(fs.readFileSync(path.join(inputs, 'field_scripts.json'), 'utf8')).map((n) => path.basename(n));
    const end = names.indexOf(opt.upTo);
    if (end < 0) throw new Error(`field_scripts.json に ${opt.upTo} がない`);
    if (opt.skip && names.indexOf(opt.skip) < 0) throw new Error(`field_scripts.json に ${opt.skip} がない`);
    // fauna.js は load が読む
    const picked = names.slice(0, end + 1).filter((n) => n !== path.basename(faunaPath) && n !== opt.skip);
    if (opt.last && picked.indexOf(opt.last) < 0) throw new Error(`${opt.upTo} までに ${opt.last} がない`);
    const order = opt.last ? picked.filter((n) => n !== opt.last).concat(opt.last) : picked;
    return order.map((n) => fs.readFileSync(path.join(path.dirname(faunaPath), n), 'utf8'));
}

module.exports = { load, boxes, overlapArea, fieldSources, drawnAt, midJump, stagesIn, bodies, pixCount, bodyRect };
