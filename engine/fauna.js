/*
 * ドット絵の生き物を動かす。渡すデータは tools/lib/payload.py が生成する。
 * 要素は DOM の API で組み、HTML の文字列は生成しない。
 * 位置は整数のドットで、1 ドットはデバイスピクセルの整数倍 dpx にし、小数の位置では描かない。動きは 1 秒に 30 回の刻みで、
 * 刻みは requestAnimationFrame の回数で数える。経過時間から数えると、刻みが 1 回分ずれてちらつくため。
 */
(function (global) {
    'use strict';

    var doc = global.document;
    var TICK_HZ = 30; // 1 秒あたりの刻み数
    var DEFAULT_FPS = 4; // アニメに fps がないときの、1 秒あたりの枚数
    var PAD = 1; // 絵の周りに追加する透明な余白のドット数
    var GLIDE_MIN = 12; // 滑空の絵を表示する最短の刻み。これより短いと絵が一瞬変わってちらつく
    var FLAP_MIN = 8; // 滑空の前に羽ばたく最短の刻み
    var HOVER_MIN = 6; // 飛ぶ区間の間で空中に静止する最短の刻み
    var BEND_MIN = 16; // 線の中で向きの軸が横と縦の間で変わる区間に必要な点数。これより短い段差では体を回さない
    var EASE_MAX = 16; // 向きが反転した刻みで体の中心を保つずれは、このドット数まで。これを超えるずれは生き物の位置を変えたためなのでそのまま描く
    // 消える・現れる長さ。fauna.css で .fauna-slot に指定した transition 0.4s に合わせる。FADE_MS は消えきるのを待つので少し長い
    var FADE_TICKS = 12;
    var FADE_MS = 450;
    var EXIT_EDGE = 12; // 端が世界の端からこのドット数以内の区画は、その端から世界の外へ移動できる
    var BAD_PENALTY = 500; // 飛ぶ先の候補が区画の avoid に掛かるときに引く点数
    var PLACE_TRIES = 14; // 配置する位置を探すときに試す候補の数
    var PERCH_TRIES = 12; // 止まり場を選択するときに試す候補の数
    var FLY_MIN = 16; // 飛ぶ先を今の所からこのドット数以上離す。同じ所へ低く跳ねて見えないように
    var LONG_BODY = 40; // longBody が true の motion で、待機で描く 1 枚目の不透明な幅がこのドット数以上の種を体の長い種とする
    // 表に hide がない種が殻にこもる刻み数と陰で休む刻み数
    var WITHDRAW_HIDE = [240, 600];
    var COVER_HIDE = [150, 450];
    var REST_STILL = [240, 600]; // 見える所で休んでいる種が 1 回に休む刻み数
    // 隠れ場所になる生息地。区画に cover: true を指定しても隠れ場所になる
    var COVER = ['rock', 'under_stone', 'log'];
    // mount したフィールドの一覧
    var LIVE = [];
    // Fauna.setPaused はすべてのフィールドを一括で一時停止し、localStorage の PAUSE_KEY に保存する。次に開いたときも一時停止したまま始まる
    var PAUSE_KEY = 'fauna-paused';
    var globalPaused = readPaused();
    function readPaused() {
        try {
            return !!(global.localStorage && global.localStorage.getItem(PAUSE_KEY) === '1');
        } catch (e) {
            return false;
        }
    }
    // route の build が返す値。道を生成せずに、a.plan に追加した振り向く区切りと座る区切りを先に行わせる
    var DEFER = { defer: true };

    // このファイルでは使用しない。tools/lib/assets.py の HABITATS と同じ値
    var HABITATS = [
        'sky',
        'canopy',
        'trunk',
        'shrub',
        'meadow',
        'forest_floor',
        'rock',
        'under_stone',
        'log',
        'stream',
        'pond',
        'sea',
        'seabed',
        'shore',
        'sand',
    ];
    var KINDS = ['ground', 'air', 'water', 'surface', 'path'];
    var FACINGS = ['right', 'left', 'up', 'down'];

    // スプライトにないアニメの名前は、ここに書いた順に代わりを探す。名前は tools/lib/assets.py の MOTIONS と OPTIONAL_ANIMS
    var ALIASES = {
        idle: ['idle', 'rest', 'move'],
        move: ['move', 'walk', 'idle'],
        jump: ['jump', 'move', 'idle'],
        rest: ['rest', 'idle'],
        sleep: ['sleep', 'rest', 'idle'],
        land: ['land', 'idle'],
        hover: ['hover', 'move'],
        glide: ['glide', 'move'],
        // 地上と枝の鳥が少し移るとき。move は羽ばたきなので使用しない
        stroll: ['walk', 'hop', 'jump', 'idle'],
        skip: ['hop', 'jump', 'idle'],
    };
    // 止まった姿と飛ぶ姿を描く絵の名前。飛ぶものが見る向きと収まりは、止まる所では止まった姿のみ、空では飛ぶ姿のみで判定する
    var PERCH_ANIMS = ['idle', 'rest', 'sleep', 'walk', 'hop', 'jump', 'land'];
    var FLY_ANIMS = ['move', 'glide', 'hover'];

    // motion ごとの動き。時間は 1/30 秒の刻み、距離はドット。[a, b] は a 以上 b 以下の整数を乱数で選択する。
    // every は何刻みに 1 歩か、stride は 1 歩のドット数。速さは stride / every × 30 ドット毎秒で、アニメに dx があればそちらを使用する。
    // kinds は配置できる zone の kind。run は 1 回に進むドット数。rest は休む刻み。restChance は進む前に休む割合。turn は休んだ後に振り向く割合。
    // groups は cast の group ごとに上書きする値で、'*' はほかの group すべて。ほかの項目は motion ごとの注に書く。
    // fly は air の zone を飛び、ほかの zone に止まる。still は移動しない植物・菌。stays は止まり場から移動せず、飛ぶ道が避ける。
    // hopper は跳んで進む。dashes は走って停止する。tires は飛び続けると疲れる。perches は止まる区画のないフィールドには出現しない。
    // exits は端から外へ泳ぎ出る。longBody が true の motion では体の長い種がぶつかると引き返さずに停止して待つことが多い。
    // belly は足のない体で、枝などの細い足場に乗るときに支える、体の中ほどの割合
    var MOTIONS = {
        // 這う陸貝とナメクジ。move の 1 周を cycle 刻みまで延ばし、数秒に 1 ドット進む。withdraw の割合で殻にこもり、hide 刻み休む。
        // groups で、ヤスデとムカデは脚の波を描いた速さのまま、コウガイビルは一定の速さで進む
        crawl: {
            kinds: ['ground', 'path'],
            every: [45, 75],
            stride: 1,
            cycle: [60, 84],
            run: [3, 10],
            rest: [90, 300],
            restChance: 0.55,
            withdraw: 0.15,
            // night: false の昼に殻にこもる割合。晴れた昼の陸貝は殻にこもっていることが多い
            dayWithdraw: 0.4,
            hide: [240, 600],
            turn: 0.15,
            longBody: true,
            groups: {
                myriapod: { every: [3, 5], cycle: null, run: [10, 40], rest: [60, 240], restChance: 0.5, withdraw: 0, dayWithdraw: 0, turn: 0.25 },
                flatworm: { every: [8, 12], cycle: null, run: [10, 30], withdraw: 0, dayWithdraw: 0 },
            },
        },
        // 歩く甲虫・アリ・クモ・イモリ・哺乳類。歩いては停止し、幹と倒木の線も歩く。
        // grasshopper の group にいる樹上で鳴くコオロギは、待機の 2 枚目にある鳴く姿が見えるようにほとんど移動せず長く休む
        walk: {
            kinds: ['ground', 'path', 'surface'],
            every: [2, 4],
            stride: 1,
            run: [8, 40],
            rest: [30, 150],
            restChance: 0.6,
            turn: 0.3,
            longBody: true,
            groups: {
                grasshopper: { run: [4, 16], rest: [150, 600], restChance: 0.85 },
                // キンカメムシ科のカメムシは、葉の上でじっとしている時間が長い
                cicada_bug: { run: [4, 20], rest: [90, 360], restChance: 0.7 },
            },
        },
        // 横歩きするカニ。向きを変えずに左右へ小走りし、石・岩・倒木などの cover で長く休む
        sidestep: {
            kinds: ['ground', 'path'],
            every: [1, 2],
            stride: 1,
            run: [6, 28],
            rest: [60, 240],
            restChance: 0.9,
            sideways: true,
            cover: 0.75,
            hide: [150, 450],
        },
        // 跳ぶカエル。長く座って待ち、かがんで蹴り、放物線で跳んで着地するのを 1〜3 回くり返す。距離はアニメの dx を合計した値、高さは dy の最大で、
        // なければ len と height を使用する。speed は空中で 1 刻みに横へ進むドット数で、距離が long 以上なら 2 つ目。crouch はかがむ刻み、settle は着地の刻み。
        // min は縮めてよい跳躍の下限で、通常の距離に対する割合。足りなければ跳ばずに座る。turn は座った後に振り向く割合で、振り向いたらもう一度座る
        hop: {
            kinds: ['ground', 'path', 'surface'],
            rest: [120, 420],
            hops: [1, 3],
            gap: [8, 24],
            len: [10, 26],
            height: [4, 10],
            speed: [1, 2],
            long: 12,
            crouch: [4, 7],
            settle: [3, 5],
            min: 0.4,
            turn: 0.25,
            // 最後に跳んでから座った時間の合計がこれを超えたら、短く座って跳ぶ。360 刻みは 12 秒
            sitCap: 360,
            // 振り向いた後に座る刻み。1〜3 秒で、振り向いた直後は跳ばない
            turnSit: [30, 90],
            hopper: true,
        },
        // 速く走っては停止するトカゲ。停止中は idle で頭を上下させる。ease は走り出しと停止の直前に歩幅を 1 ずつ縮める段の数
        dash: { kinds: ['ground', 'path', 'surface'], every: 1, stride: 2, ease: 1, run: [8, 36], rest: [45, 180], again: 0.35, turn: 0.4, dashes: true },
        // うねって進むヘビ。ゆっくり長く進み、停止して舌を出す。水中も進む
        slither: {
            kinds: ['ground', 'path', 'surface', 'water'],
            every: [3, 4],
            stride: 1,
            run: [16, 60],
            rest: [60, 240],
            restChance: 0.5,
            turn: 0.2,
            longBody: true,
            belly: 0.6,
        },
        // ひらひら飛ぶチョウ・ガ・ホタル。wave の振れ幅と period の周期で上下に揺れながら、reach ドット以内を飛び回り、
        // shrub の花に止まって翅を開閉する。飛ぶ姿が背面の種は、bend ドットごとに左右へ weave ドットまで不規則に蛇行する
        flutter: {
            kinds: ['air', 'ground', 'path'],
            fly: 'wave',
            every: [1, 2],
            stride: 1,
            wave: [2, 3],
            period: [16, 26],
            weave: [4, 7],
            bend: [7, 14],
            reach: [24, 80],
            legs: [1, 3],
            rest: [90, 300],
            land: 0.7,
            prefer: { shrub: 6, canopy: 2, trunk: 2 },
            tires: true,
        },
        // 止まっては移るトンボ。hover で空中に静止し、ease の段で加速と減速をしてすっと移る。
        // トンボ以外のハチ・アブ・ハエなどは reach ドット以内へ短く何度も移り、空中で静止する時間も短い
        dart: {
            kinds: ['air', 'ground', 'path'],
            fly: 'line',
            every: 1,
            stride: [3, 4],
            ease: 2,
            hover: [30, 120],
            legs: [1, 3],
            rest: [90, 300],
            land: 0.4,
            prefer: { shrub: 4, pond: 2, stream: 2 },
            perches: true,
            groups: {
                dragonfly: {},
                '*': { stride: [1, 2], ease: 0, hover: [6, 24], legs: [3, 8], reach: [4, 16], rest: [60, 200], land: 0.6 },
            },
        },
        // 飛ぶ鳥。walk と hop の絵がある鳥は、枝と地面で少し歩くか跳ねてから、弧を描いて飛ぶ。
        // 生息地に空か海を含む鳥は cross の割合で空を横切って画面の外へ移動し、away 刻みの後に戻る。判定は Stage.crossWays
        fly: {
            kinds: ['air', 'ground', 'path', 'surface'],
            fly: 'arc',
            every: 1,
            stride: [1, 2],
            arc: [6, 18],
            legs: [1, 2],
            rest: [90, 300],
            land: 0.75,
            strolls: [0, 3],
            cross: 0.3,
            away: [150, 600],
            prefer: { canopy: 3, trunk: 2, log: 2, rock: 2 },
            perches: true,
        },
        perch: { kinds: ['path', 'ground', 'surface'], rest: [150, 600], every: 4, stride: 1, run: [1, 4], buzz: 0.4, shift: 0.3, stays: true },
        // 泳ぐ魚。横に泳ぎ、留まって turn で向きを変え、ときどき burst で急に進む。turnGap は向きを変えてから次に変えるまでの最短の刻み
        swim: {
            kinds: ['water', 'surface'],
            every: [2, 3],
            stride: 1,
            run: [10, 50],
            rest: [30, 120],
            restChance: 0.5,
            burst: 0.12,
            turn: 0.45,
            turnGap: 45,
            exits: true,
        },
        // 揺れる植物・菌。移動せず、ときどき左右どちらかから gust の風が渡り、届いた順に move を 1 周する
        sway: { kinds: ['ground', 'path', 'surface', 'water'], rest: [180, 480], gust: [450, 1200], still: true },
    };

    // 種ごとの行動周期。cast.json の tempo を渡し、group ごとに上書きした motion の値を、さらに上書きする。
    //   ambush: 待ち伏せするタイワンアオハブ。15〜60 秒静止し、移動する距離も短い
    //   bottom: 底にいるカサゴ・ナベカ。水の区画では最下行で 10〜40 秒休み、3〜10 ドットのみ移動する
    //   perch:  止まって待つカワセミ。止まり場で 10〜30 秒じっとして、near ドットより離れた次の止まり場へ低い弧で移る。横切らない。
    //           次の止まり場がなければ、空の区画で FLY_MIN ドット以上離れた点へ飛んで、同じ止まり場へ戻る。空の区画もなければ止まり続ける
    //   moth:   止まって休むヤママユ。一度止まると 20〜60 秒静止する。飛ぶのは 1〜2 区間で、止まる所があれば必ず止まる
    //   percher: 止まり型のトンボであるウチワヤンマ。杭や枝先に 5〜30 秒止まって待ち構え、reach の範囲へ飛び立ち、飛び立った所から home ドット以内へ戻る。
    //           空中の静止は 0.5 秒まで
    //   burrow: 砂に潜るツメタガイ。殻にこもるのは陸貝が乾燥を避ける行動なので昼にこもらない。burrow の絵がある種は、その割合で砂に潜る
    // tempo がないとき、生息地に空も海も含まない fly の鳥は perch、生息地に shore か seabed を含む swim の魚は bottom にする
    var TEMPOS = {
        ambush: { rest: [450, 1800], restChance: 0.9, run: [6, 24], turn: 0.1 },
        bottom: { rest: [300, 1200], restChance: 0.85, run: [3, 10], burst: 0.04, turn: 0.35, bottom: true },
        perch: { rest: [300, 900], legs: [0, 0], land: 1, arc: [2, 8], strolls: [0, 0], cross: 0, near: 24 },
        moth: { rest: [600, 1800], legs: [1, 2], land: 1 },
        percher: { rest: [150, 900], legs: [1, 1], hover: [0, 15], land: 1, reach: [16, 48], home: 40 },
        burrow: { withdraw: 0, dayWithdraw: 0, burrow: 0.3, hide: [240, 600] },
    };
    // 飛ぶ種の pose が hover のときの飛び方。pose には field_plan.js が条件の効果で使用する絵の名前が入る。
    // 空の区画を 1 区間ずつ移っては空中で 3〜10 秒静止し、飛び疲れた flutter のほかは止まり場へ降りず、画面の外へ横切らない
    var HOVERING = { hover: [90, 300], legs: [1, 1], land: 0, cross: 0 };
    // 止まり場で跳ねる鳥の跳び方。walk の絵がなく hop か jump の絵がある鳥に使用し、bodyRows が高さの上限を読む
    var PERCH_HOP = { len: [2, 6], height: [1, 3], speed: 1, crouch: [1, 2], settle: [1, 2] };
    // 生き物に当てる TEMPOS のキーか null を返す。cast の tempo を先に見て、'none' のように TEMPOS にない名前なら null を返す
    function tempoOf(d) {
        if (typeof d.tempo === 'string') return TEMPOS[d.tempo] ? d.tempo : null;
        var hs = Array.isArray(d.habitats) ? d.habitats : [];
        if (d.motion === 'fly' && hs.indexOf('sky') < 0 && hs.indexOf('sea') < 0) return 'perch';
        if (d.motion === 'swim' && (hs.indexOf('seabed') >= 0 || hs.indexOf('shore') >= 0)) return 'bottom';
        return null;
    }

    // ───────── 補助関数 ─────────

    function clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }
    function hashSeed(s) {
        var h = 2166136261;
        for (var i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }
    // 再現できる乱数 mulberry32。同じ日なら同じ顔ぶれと位置になる
    function makeRandom(seed) {
        var t = seed >>> 0;
        return function () {
            t = (t + 0x6d2b79f5) >>> 0;
            var r = Math.imul(t ^ (t >>> 15), 1 | t);
            r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
            return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
        };
    }
    function between(rand, v) {
        if (Array.isArray(v)) {
            var lo = Math.min(v[0], v[1]);
            var hi = Math.max(v[0], v[1]);
            return lo + Math.floor(rand() * (hi - lo + 1));
        }
        return v;
    }
    function todayKey() {
        var d = new Date();
        return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    }
    function media(q) {
        try {
            return global.matchMedia ? global.matchMedia(q) : null;
        } catch (e) {
            return null;
        }
    }
    function onMedia(mq, fn) {
        if (!mq) return function () {};
        if (mq.addEventListener) {
            mq.addEventListener('change', fn);
            return function () {
                mq.removeEventListener('change', fn);
            };
        }
        if (mq.addListener) {
            mq.addListener(fn);
            return function () {
                mq.removeListener(fn);
            };
        }
        return function () {};
    }
    // 要素がビューポートに入っているか。IntersectionObserver の isIntersecting と同じく、縁が接している場合も入っているとする。
    // display: none で箱がなければ入っていない。測れない環境では入っているとする
    function inView(el) {
        if (!el || typeof el.getBoundingClientRect !== 'function') return true;
        if (typeof el.getClientRects === 'function' && !el.getClientRects().length) return false;
        var r = el.getBoundingClientRect();
        var de = doc && doc.documentElement;
        var vw = global.innerWidth || (de && de.clientWidth) || 0;
        var vh = global.innerHeight || (de && de.clientHeight) || 0;
        if (!(vw > 0 && vh > 0)) return true;
        return r.bottom >= 0 && r.right >= 0 && r.top <= vh && r.left <= vw;
    }
    function px(v) {
        return v + 'px';
    }
    function setVar(el, name, value) {
        el.style.setProperty(name, value);
    }
    function parseHex(hex) {
        var s = String(hex || '').replace('#', '');
        if (s.length === 3) s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
        if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
        var n = parseInt(s, 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    // (x0, y0) から (x1, y1) までの整数の点。stride ごとに間引き、始点と終点は必ず含む
    function line(x0, y0, x1, y1, stride) {
        var pts = [[x0, y0, -1]];
        var dx = Math.abs(x1 - x0);
        var dy = -Math.abs(y1 - y0);
        var sx = x0 < x1 ? 1 : -1;
        var sy = y0 < y1 ? 1 : -1;
        var err = dx + dy;
        var x = x0;
        var y = y0;
        var guard = 0;
        while ((x !== x1 || y !== y1) && guard++ < 4096) {
            var e2 = 2 * err;
            if (e2 >= dy) {
                err += dy;
                x += sx;
            }
            if (e2 <= dx) {
                err += dx;
                y += sy;
            }
            pts.push([x, y, -1]);
        }
        return thin(pts, stride);
    }
    function thin(pts, stride) {
        stride = Math.max(1, stride | 0);
        if (stride === 1 || pts.length < 3) return pts;
        var out = [];
        for (var i = 0; i < pts.length; i += stride) out.push(pts[i]);
        if (out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1]);
        return out;
    }
    // 1 ドットずつの点の列を歩幅 stride で間引く。滑らかに加速して減速するように、始めと終わりの ease 段は歩幅を 1, 2, … と縮める。
    // 歩幅が途中で不ぞろいにならないように端数は終わりの減速に含める
    function ramp(pts, stride, ease) {
        stride = Math.max(1, stride | 0);
        var n = pts.length - 1;
        if (!ease || stride === 1 || n < 2) return thin(pts, stride);
        var head = [];
        for (var s = 1; s < stride && head.length < ease; s++) head.push(s);
        var tail = head.slice().reverse();
        while (head.length && sum(head) + sum(tail) > n) {
            head.pop();
            tail.shift();
        }
        var mid = n - sum(head) - sum(tail);
        var sizes = head.slice();
        for (var k = 0; k < Math.floor(mid / stride); k++) sizes.push(stride);
        var rest = mid % stride;
        if (rest) tail.push(rest);
        tail.sort(function (p, q) {
            return q - p;
        });
        sizes = sizes.concat(tail);
        var out = [pts[0]];
        var i = 0;
        sizes.forEach(function (d) {
            i = Math.min(n, i + d);
            out.push(pts[i]);
        });
        if (out[out.length - 1] !== pts[n]) out.push(pts[n]);
        return out;
    }
    function numList(v, n) {
        if (!Array.isArray(v) || v.length !== n) return null;
        var out = [];
        for (var i = 0; i < n; i++) {
            var x = Number(v[i]);
            if (!isFinite(x)) return null;
            out.push(Math.round(x));
        }
        return out;
    }

    // ───────── スプライト ─────────

    // check_sprite が検査したスプライトの JSON を、色番号の配列とフレームの長さに変換する。色番号 0 は透明
    function decodeSprite(key, json) {
        if (!json || typeof json !== 'object') return null;
        var w = json.w | 0;
        var h = json.h | 0;
        if (w < 1 || h < 1 || w > 256 || h > 256) return null;
        var legend = json.legend && typeof json.legend === 'object' ? json.legend : {};
        var colors = [null];
        var index = {};
        Object.keys(legend).forEach(function (ch) {
            var name = legend[ch];
            if (name === null || name === undefined || name === '') {
                index[ch] = 0;
                return;
            }
            var k = colors.indexOf(name);
            if (k < 0) {
                k = colors.length;
                colors.push(String(name));
            }
            index[ch] = k;
        });
        // 文字コードが 128 未満の legend の文字は、表 codes で引く。画素ごとに文字列を作成して index を引かない
        var codes = new Uint8Array(128);
        Object.keys(index).forEach(function (ch) {
            if (ch.length === 1 && ch.charCodeAt(0) < 128) codes[ch.charCodeAt(0)] = index[ch];
        });
        function decodeSet(anims) {
            if (!anims || typeof anims !== 'object') return null;
            var out = {};
            var count = 0;
            Object.keys(anims).forEach(function (name) {
                var an = anims[name];
                if (!an || !Array.isArray(an.frames) || !an.frames.length) return;
                var frames = [];
                an.frames.forEach(function (rows) {
                    if (!Array.isArray(rows)) return;
                    var pxs = new Uint8Array(w * h);
                    for (var r = 0; r < h; r++) {
                        var row = String(rows[r] || '');
                        for (var c = 0; c < w; c++) {
                            var code = row.charCodeAt(c);
                            pxs[r * w + c] = code < 128 ? codes[code] : index[row.charAt(c)] || 0;
                        }
                    }
                    frames.push(pxs);
                });
                if (!frames.length) return;
                var n = frames.length;
                var fps = Number(an.fps) > 0 ? Number(an.fps) : DEFAULT_FPS;
                var hold = numList(an.hold, n);
                var durs = frames.map(function (f, i) {
                    var k = hold ? Math.max(1, hold[i]) : 1;
                    return Math.max(1, Math.round((k * TICK_HZ) / fps));
                });
                var dx = numList(an.dx, n);
                var dy = numList(an.dy, n);
                out[name] = {
                    name: name,
                    fps: fps,
                    durs: durs,
                    cycle: durs.reduce(function (s, v) {
                        return s + v;
                    }, 0),
                    frames: frames,
                    // フレームに入るときに描いた向きへ体が進む量の累積と、そのフレームにいる間の高さ。高さは上がマイナス
                    dx:
                        dx &&
                        dx.some(function (v) {
                            return v > 0;
                        })
                            ? dx.map(function (v) {
                                  return Math.max(0, v);
                              })
                            : null,
                    dy:
                        dy &&
                        dy.some(function (v) {
                            return v !== 0;
                        })
                            ? dy
                            : null,
                    facing: FACINGS.indexOf(an.facing) >= 0 ? an.facing : null,
                };
                count++;
            });
            return count ? out : null;
        }
        var main = decodeSet(json.anims);
        if (!main) return null;
        var facing = FACINGS.indexOf(json.facing) >= 0 ? json.facing : 'right';
        var anchor = Array.isArray(json.anchor) ? json.anchor : [Math.floor(w / 2), h - 1];
        var ax = clamp(anchor[0] | 0, 0, w - 1);
        var ay = clamp(anchor[1] | 0, 0, h - 1);
        var oa = Array.isArray(json.anchor_other) ? json.anchor_other : [w - 1 - ax, ay];
        var facings = [facing];
        Object.keys(main).forEach(function (n) {
            var f = main[n].facing;
            if (f && facings.indexOf(f) < 0) facings.push(f);
        });
        // 止まった飛ぶものは anchor が体の中心なので、待機の 1 枚目で足にあたる最下行が、止まる所に乗るように持ち上げる
        var idle = main.idle || main[Object.keys(main)[0]];
        var low = opaqueRow(idle.frames[0], w, h, true);
        // 横から描いた止まった姿で、どのフレームでも透明になる下端からの行数。止まった飛ぶものは持ち上げて描くので、この行が止まり場より
        // 下にはみ出しても何も描かれず、世界の下端にある地面に止まれる。背面の止まった姿も同じく持ち上げるので、belowTop として数える
        var lowestOf = function (top) {
            var lowest = -1;
            PERCH_ANIMS.forEach(function (n) {
                var an = main[n];
                if (!an || isTop(an.facing || facing) !== top) return;
                an.frames.forEach(function (fr) {
                    lowest = Math.max(lowest, opaqueRow(fr, w, h, true));
                });
            });
            return lowest;
        };
        var lowest = lowestOf(false);
        var lowestTop = lowestOf(true);
        var opp = decodeSet(json.anims_other || json.anims_opposite);
        // どの姿のどの枚でも透明になる、上端からの行数。dy で上へ描く分は引く。縦の線を登る地上の生き物は背を線の外へ向けるので、
        // この行は背の側で世界の外にはみ出しても何も描かれない。Stage.pathRange が使用する
        var highest = h;
        [main, opp].forEach(function (set) {
            if (!set) return;
            Object.keys(set).forEach(function (n) {
                var an = set[n];
                an.frames.forEach(function (fr, i) {
                    var top = opaqueRow(fr, w, h, false);
                    if (top >= 0) highest = Math.min(highest, top + (an.dy ? Math.min(0, an.dy[i] || 0) : 0));
                });
            });
        });
        return {
            key: key,
            w: w,
            h: h,
            ax: ax,
            ay: ay,
            oax: clamp(oa[0] | 0, 0, w - 1),
            oay: clamp(oa[1] | 0, 0, h - 1),
            facing: facing,
            facings: facings,
            mirror: json.mirror !== false,
            sets: { main: main, opp: opp },
            colors: colors,
            lift: Math.max(0, low - ay),
            below: lowest >= 0 ? h - 1 - lowest : 0,
            belowTop: lowestTop >= 0 ? h - 1 - lowestTop : 0,
            above: highest < h ? Math.max(0, highest) : 0,
            // 止まってよい区画の kind。生き物の perch がスプライトの perch より先で、どちらもなければ Stage.perchKinds が決定する
            perch: Array.isArray(json.perch)
                ? json.perch.filter(function (k) {
                      return KINDS.indexOf(k) >= 0 && k !== 'air';
                  })
                : null,
            cache: {},
        };
    }
    // 枚 fr で不透明な画素がある行のうち、いちばん上にある行の番号。fromBottom なら、いちばん下にある行。なければ -1
    function opaqueRow(fr, w, h, fromBottom) {
        for (var k = 0; k < h; k++) {
            var r = fromBottom ? h - 1 - k : k;
            for (var c = 0; c < w; c++) if (fr[r * w + c]) return r;
        }
        return -1;
    }
    function hasAnim(sp, name) {
        return !!sp.sets.main[name];
    }
    function resolveAnim(sp, want) {
        var set = sp.sets.main;
        var list = ALIASES[want] || [want];
        for (var i = 0; i < list.length; i++) if (set[list[i]]) return list[i];
        return set[want] ? want : Object.keys(set)[0];
    }
    // 幹などの縦の線で、横から描いた絵の代わりに climb の絵を使用するか。u は背の向きで、飛ぶ種には使用しない
    function climbsOn(sp, M, u) {
        return !!sp.sets.main.climb && !M.fly && !!u && u[1] === 0 && u[0] !== 0;
    }
    // 名前 want で実際に描く絵の名前。背の向き u が縦の線なら、移動は climb、待機は climb_idle にし、climb の絵がなければ横から描いた姿にする。
    // どれも 90° 回して描くので、climb と climb_idle も横から描いた絵と同じ向きとサイズで描く。
    // 背の高い殻の陸貝は、横から描いた姿を回すと殻が幹から水平に突き出るので、climb の絵を用意する
    function drawnName(sp, d, M, u, want) {
        // 待機する間の絵は生き物の pose で、field_plan.js が条件の効果で活動するときの絵の名前を渡す。
        // 飛ぶ種の hover は motionOf で空中に静止する絵
        if (want === 'idle' && d.pose && hasAnim(sp, d.pose) && !(M.fly && d.pose === 'hover')) return d.pose;
        if ((want === 'idle' || want === 'move') && climbsOn(sp, M, u)) return want === 'idle' && hasAnim(sp, 'climb_idle') ? 'climb_idle' : 'climb';
        return resolveAnim(sp, want);
    }
    // 休む種が使用する絵の名前。生き物の rest が絵の名前ならその絵、なければ sleep・rest・待機の順にある絵。休まない種は待機の絵。
    // 活動する種が短く休む間の絵は rest で、sleep は使用しない
    function restName(sp, d) {
        if (!d.rest) return 'idle';
        return typeof d.rest === 'string' && hasAnim(sp, d.rest) ? d.rest : resolveAnim(sp, 'sleep');
    }
    // 区画 zone で背の向きが u のときに、生き物 d に描きうる絵の名前。plan と restSegs が使用する絵を drawnName で引く。
    // 飛ぶ種は、空では飛ぶ姿、ほかでは止まった姿
    function shownAnims(sp, d, M, zone, u) {
        var main = sp.sets.main;
        var names;
        if (M.fly && zone.kind === 'air') {
            names = FLY_ANIMS.filter(function (n) {
                return !!main[n];
            });
            return names.length ? names : Object.keys(main);
        }
        // 風に揺れる植物と菌は、休む種でも move を描く
        if (d.rest && !M.still) names = [restName(sp, d)];
        else {
            names = ['idle', M.fly ? 'stroll' : 'move', restName(sp, d)];
            if (M.fly) names.push('skip');
            if (hasAnim(sp, 'rest') && zone.kind !== 'water') names.push('rest');
            if (hasAnim(sp, 'burrow') && M.burrow) names.push('burrow');
            if (M.hopper) names.push('jump');
            if (M.hopper && hasAnim(sp, 'land')) names.push('land');
        }
        return names
            .map(function (n) {
                return drawnName(sp, d, M, u, n);
            })
            .filter(function (n, i, all) {
                return all.indexOf(n) === i;
            });
    }
    // 跳ぶ姿 want の絵が決定する高さ。絵に dy がなければ 0 で、高さは跳び方の表から引く
    function animHeight(sp, want) {
        var an = sp.sets.main[resolveAnim(sp, want)];
        return an && an.dy ? -Math.min.apply(null, an.dy) : 0;
    }
    function facingOf(sp, animName) {
        var an = sp.sets.main[animName];
        return (an && an.facing) || sp.facing;
    }
    function isTop(facing) {
        return facing === 'up' || facing === 'down';
    }
    // 止まった飛ぶものを、足が止まる所に乗るように背の向きへ持ち上げるドット数。top は背面から描いた姿か。背面の姿は、背が上で
    // view が 'top' でない地面と横の線でのみ持ち上げ、幹の正面・灯火の幕・縦の線では体の中心を線に合わせる
    function liftFor(sp, top, z, u) {
        if (!top) return sp.lift;
        if (!z || z.kind === 'air' || z.view === 'top') return 0;
        return !u || (u[0] === 0 && u[1] === -1) ? sp.lift : 0;
    }
    // 区画 z と背の向き u で、待機の止まった姿を持ち上げる量
    function perchLift(sp, z, u) {
        return liftFor(sp, isTop(facingOf(sp, resolveAnim(sp, 'idle'))), z, u);
    }
    // 歩いて移る motion か。飛ぶもの・揺れるもの・止まったまま休むもの・横歩きは除く
    function walksOn(M) {
        return !M.fly && !M.still && !M.stays && !M.sideways;
    }
    // 蛇行して飛ぶか。ひらひら飛ぶ motion のうち、飛ぶ姿を背面から描いた種
    function weavesOn(sp, M) {
        return M.fly === 'wave' && isTop(facingOf(sp, resolveAnim(sp, 'move')));
    }
    // 飛ぶものが止まらずに空中にいるか。perched は地上の生き物でも true なので、飛ぶものかも見る
    function airborne(a) {
        return !!a.motion.fly && !a.perched;
    }
    // 飛ぶものが今いる空の区画。空の区画にいなければ airZones[0]
    function airOf(a) {
        return a.zone && a.zone.kind === 'air' ? a.zone : a.airZones[0];
    }
    // 区画 z で見る facing の一覧。飛ぶものは空では move・glide・hover の飛ぶ姿、止まる所では止まった姿の向きのみを見る。
    // 飛ぶ姿を背面から描いたチョウも世界の下端にある地面に止まれるようにするため。ほかの生き物は全部の向きを見る
    function facingsFor(sp, fly, z) {
        if (!fly) return sp.facings;
        var names = z.kind === 'air' ? FLY_ANIMS : PERCH_ANIMS;
        var out = [];
        names.forEach(function (n) {
            if (!sp.sets.main[n]) return;
            var f = facingOf(sp, n);
            if (out.indexOf(f) < 0) out.push(f);
        });
        return out.length ? out : sp.facings;
    }
    // 絵の 1 枚目で不透明な画素の左端 x0・右端 x1・上端 y0・下端 y1 を返す。描いた向きの列と行で数え、なければ null
    function extentOf(sp, setName, animName) {
        var key = 'ext|' + setName + '|' + animName;
        if (key in sp.cache) return sp.cache[key];
        var set = sp.sets[setName] || sp.sets.main;
        var an = set[animName] || sp.sets.main[animName];
        var out = null;
        if (an) {
            var pxs = an.frames[0];
            var x0 = sp.w;
            var x1 = -1;
            var y0 = -1;
            var y1 = -1;
            for (var r = 0; r < sp.h; r++) {
                for (var c = 0; c < sp.w; c++) {
                    if (!pxs[r * sp.w + c]) continue;
                    if (c < x0) x0 = c;
                    if (c > x1) x1 = c;
                    if (y0 < 0) y0 = r;
                    y1 = r;
                }
            }
            if (x1 >= 0) out = { x0: x0, x1: x1, y0: y0, y1: y1 };
        }
        sp.cache[key] = out;
        return out;
    }
    // 背の向き u で待機する間の絵の名前。体の中心と振り向く余地は、この絵の 1 枚目で見る
    function standName(sp, M, u) {
        return drawnName(sp, {}, M, u, 'idle');
    }
    // 絵 name の 1 枚目で体を支える列の両端 {x0, x1}。接地点の行に不透明な画素がある列のうち、不透明な画素の数が体の高さの 3 割以上の列を
    // 足とし、細い尾と触角を除く。なければ接地点の行の全部の列。belly があれば、体の中ほどのこの割合の列。描いた向きの列で数え、なければ null
    function feetOf(sp, setName, name, belly) {
        var key = 'feet|' + setName + '|' + name + '|' + (belly || 0);
        if (key in sp.cache) return sp.cache[key];
        var e = extentOf(sp, setName, name);
        var out = null;
        if (e && belly) {
            var cut = ((e.x1 - e.x0 + 1) * (1 - belly)) / 2;
            out = { x0: Math.round(e.x0 + cut), x1: Math.round(e.x1 - cut) };
        } else if (e) {
            var pxs = ((sp.sets[setName] || sp.sets.main)[name] || sp.sets.main[name]).frames[0];
            var ay = setName === 'opp' ? sp.oay : sp.ay;
            var tall = Math.max(2, Math.round((ay - e.y0 + 1) * 0.3));
            var span = function (min) {
                var s = null;
                for (var c = e.x0; c <= e.x1; c++) {
                    if (!pxs[ay * sp.w + c]) continue;
                    var n = 0;
                    for (var r = e.y0; r <= ay; r++) if (pxs[r * sp.w + c]) n++;
                    if (n >= min) s = { x0: s ? s.x0 : c, x1: c };
                }
                return s;
            };
            out = span(tall) || span(1);
        }
        sp.cache[key] = out;
        return out;
    }
    // 細い足場 z.hold の上を歩く種の向き o に、接地点にする足の中央の列 ax・足の両端 feet・線の傾き tilt を加えて返す。
    // 尾の長い絵でも足が足場に乗り、振り向いても足が離れない。ほかの区画・背面の絵・歩かない種は o のまま
    function gripOn(sp, d, M, z, u, o) {
        if (!z || !z.hold || o.top || u[1] !== -1 || !walksOn(M)) return o;
        var ft = feetOf(sp, o.set, drawnName(sp, d, M, u, restName(sp, d)), M.belly);
        return ft ? { set: o.set, m: o.m, ok: o.ok, ax: (ft.x0 + ft.x1) >> 1, feet: ft, tilt: z.tilt } : o;
    }
    // 向き o で描いた絵 name の、いちばん下の行にある画素。接地点からの行 dy と列 dx の配列。画素がなければ null
    function soleOf(sp, o, name) {
        var key = 'sole|' + o.set + '|' + name + '|' + viewKey(o);
        if (key in sp.cache) return sp.cache[key];
        var mk = maskOf(sp, o, name);
        var out = null;
        for (var r = mk.h - 1; r >= 0 && !out; r--) {
            for (var c = 0; c < mk.w; c++) {
                if (!mk.m[r * mk.w + c]) continue;
                out = out || { dy: r - mk.ay, dx: [] };
                out.dx.push(c - mk.ax);
            }
        }
        sp.cache[key] = out;
        return out;
    }
    // 底にいる種の足が水底 z.bed の表面に乗るように、接地点 (x, y) の絵を下げるドット数。足は待機か休む絵のいちばん下の行で、
    // 足のある列の底の行の中央値に合わせる
    function bedFall(sp, d, M, z, o, x, y) {
        var sole = M.bottom && z && z.bed ? soleOf(sp, o, drawnName(sp, d, M, [0, -1], restName(sp, d))) : null;
        if (!sole) return 0;
        var rows = sole.dx
            .map(function (dx) {
                return z.bed.y[x + dx - z.bed.x];
            })
            .filter(function (r) {
                return r != null;
            })
            .sort(function (p, q) {
                return p - q;
            });
        return rows.length ? Math.max(0, rows[rows.length >> 1] - 1 - (y + sole.dy)) : 0;
    }
    // 向き o で、体の中心が接地点からずれる量の 2 倍を、整数のドットで返す。体の中心は、絵 name の 1 枚目で不透明な画素の左端と右端の中ほどで、
    // 細い足場の上では足の中央。背面の絵は接地点が体の中心なので 0。Stage.turnTo は振り向くときにこの点を軸にする
    function centerOff2(sp, o, name) {
        if (o.top) return [0, 0];
        var e = o.feet || extentOf(sp, o.set, name);
        if (!e) return [0, 0];
        var c2 = e.x0 + e.x1 - 2 * (o.feet ? o.ax : o.set === 'opp' ? sp.oax : sp.ax);
        return [o.m[0] * c2, o.m[2] * c2];
    }
    // 区画 z で進む向き fwd の線か地面を歩くときに、接地点の範囲の始めと終わりを狭めるドット数 [始め, 終わり] を、頭が fwd を向いた体と
    // 逆を向いた体の順に返す。横から描いた絵は、振り向いても体の中心が移動しないように狭める。背面の絵は、180° 回した体が、
    // 回さない体の来る範囲からはみ出さないように、どちらの向きも同じ分狭める
    function turnTrims(sp, d, M, z, fwd, up) {
        var idle = standName(sp, M, up);
        var os = [1, -1].map(function (s) {
            return gripOn(sp, d, M, z, up, orientation(sp, [fwd[0] * s, fwd[1] * s], up, facingOf(sp, idle), idle, walksOn(M)));
        });
        if (os[0].top) {
            var e = extentOf(sp, 'main', idle);
            var v2 = e && os[0].m !== os[1].m ? (2 * sp.ay - e.y0 - e.y1) * fwd[1] : 0;
            var t = [Math.max(0, -v2), Math.max(0, v2)];
            return [t, t];
        }
        var off = os.map(function (o) {
            var c = o.ok ? centerOff2(sp, o, idle) : [0, 0];
            return (c[0] * fwd[0] + c[1] * fwd[1]) / 2;
        });
        var mx = Math.max(off[0], off[1]);
        var mn = Math.min(off[0], off[1]);
        return off.map(function (v) {
            return [mx - v, v - mn];
        });
    }
    // 1 回に跳ぶドット数。跳ぶ姿の dx を合計した値で、なければ M.len の下限
    function hopLength(sp, M) {
        var an = sp.sets.main[resolveAnim(sp, 'jump')];
        if (an && an.dx) return sum(an.dx);
        var len = M && M.len;
        return Array.isArray(len) ? Math.min(len[0], len[1]) : len > 0 ? len : 10;
    }
    // 不透明な画素がいちばん多い 1 枚の番号で、翅をいちばん開いた姿。飛んでいる生き物をラベルの表示中に停止させるときに使用する
    function openFrame(sp, set, animName) {
        var key = 'open|' + set + '|' + animName;
        if (key in sp.cache) return sp.cache[key];
        var an = (sp.sets[set] || sp.sets.main)[animName] || sp.sets.main[animName];
        var best = 0;
        var most = -1;
        if (an) {
            an.frames.forEach(function (fr, i) {
                var n = 0;
                for (var k = 0; k < fr.length; k++) if (fr[k]) n++;
                if (n > most) {
                    most = n;
                    best = i;
                }
            });
        }
        sp.cache[key] = best;
        return best;
    }

    var IDENT = [1, 0, 0, 1];
    var HALF_TURN = [-1, 0, 0, -1];
    // 横から描いた絵を、頭の向き f と背の向き u へ変換する 2×2 の符号付きの置換行列 m を返す。f と u は (±1, 0) か (0, ±1)。
    // 鏡像になる向きは anims_other の絵を回して使用し、なければ mirror: false の種は ok: false。
    // facing が up か down の絵は、walks なら縦の線で頭が進む向きを向くように 180° 回し、ほかは回さない。walks は walksOn の値
    function orientation(sp, f, u, facing, animName, walks) {
        facing = facing || sp.facing;
        if (isTop(facing)) {
            var back = walks && f[1] === (facing === 'up' ? 1 : -1);
            return { set: 'main', m: back ? HALF_TURN : IDENT, ok: true, top: true };
        }
        var s = facing === 'left' ? -1 : 1;
        var m = [f[0] * s, -u[0], f[1] * s, -u[1]];
        if (m[0] * m[3] - m[1] * m[2] > 0) return { set: 'main', m: m, ok: true };
        var opp = sp.sets.opp;
        if (opp && (!animName || opp[animName])) {
            s = -s;
            return { set: 'opp', m: [f[0] * s, -u[0], f[1] * s, -u[1]], ok: true };
        }
        return { set: 'main', m: m, ok: sp.mirror };
    }
    function mapPx(c, r, w, h, m, ow, oh) {
        var vx = 2 * c + 1 - w;
        var vy = 2 * r + 1 - h;
        return [(m[0] * vx + m[1] * vy + ow - 1) / 2, (m[2] * vx + m[3] * vy + oh - 1) / 2];
    }
    // 向きを適用した絵のサイズと接地点。余白は含まない。o.tilt があれば、絵を線の傾きに沿わせるために列ごとに lean 行下へずらす。
    // rise はそのために増える行の数
    function oriented(sp, o) {
        var swap = o.m[0] === 0;
        var ow = swap ? sp.h : sp.w;
        var oh = swap ? sp.w : sp.h;
        var opp = o.set === 'opp';
        var p = mapPx(o.feet ? o.ax : opp ? sp.oax : sp.ax, opp ? sp.oay : sp.ay, sp.w, sp.h, o.m, ow, oh);
        var dm = { ow: ow, oh: oh, ax: p[0], ay: p[1], lean: null, rise: 0 };
        if (o.tilt) {
            var off = [];
            for (var x = 0; x < ow; x++) off.push(Math.round(o.tilt * (x - p[0])));
            var lo = Math.min(off[0], off[ow - 1]);
            dm.lean = off.map(function (v) {
                return v - lo;
            });
            dm.rise = Math.max(off[0], off[ow - 1]) - lo;
            dm.oh += dm.rise;
            dm.ay -= lo;
        }
        return dm;
    }
    // 描いた向きの画素 (c, r) が、向き o を適用した絵で来る所 [x, y]。dm は oriented の値
    function pxIn(sp, o, dm, c, r) {
        var p = mapPx(c, r, sp.w, sp.h, o.m, dm.ow, dm.oh - dm.rise);
        if (dm.lean) p[1] += dm.lean[p[0]];
        return p;
    }
    // 向き o の絵をキャッシュするときのキー
    function viewKey(o) {
        return o.m.join(',') + (o.feet ? '@' + o.ax + '/' + o.tilt : '');
    }
    function animIn(sp, o, name) {
        var set = (o && sp.sets[o.set]) || sp.sets.main;
        return set[name] || sp.sets.main[name] || null;
    }
    // 向き o でアニメ name の fi 枚目を描いたときの、不透明な画素のマスク。fi がなければ 1 枚目。ほかの生き物の絵に重なるかの判定に使用する
    function maskOf(sp, o, name, fi) {
        var key = 'mask|' + o.set + '|' + name + '|' + viewKey(o) + (fi ? '|' + fi : '');
        var c = sp.cache[key];
        if (c) return c;
        var an = animIn(sp, o, name);
        var dm = oriented(sp, o);
        var m = new Uint8Array(dm.ow * dm.oh);
        if (an) {
            var pxs = an.frames[(fi | 0) % an.frames.length];
            for (var r = 0; r < sp.h; r++) {
                for (var cc = 0; cc < sp.w; cc++) {
                    if (!pxs[r * sp.w + cc]) continue;
                    var p = pxIn(sp, o, dm, cc, r);
                    m[p[1] * dm.ow + p[0]] = 1;
                }
            }
        }
        c = { m: m, w: dm.ow, h: dm.oh, ax: dm.ax, ay: dm.ay };
        sp.cache[key] = c;
        return c;
    }
    // 向き o でアニメ name の fi 枚目を描いたときの、不透明な画素の外接矩形 {x0, y0, x1, y1}。向きを適用した絵の座標で、右と下は含まない。なければ null
    function opaqueBox(sp, o, name, fi) {
        var key = 'obox|' + o.set + '|' + name + '|' + (fi | 0) + '|' + viewKey(o);
        if (key in sp.cache) return sp.cache[key];
        var an = animIn(sp, o, name);
        var out = null;
        if (an) {
            var pxs = an.frames[(fi | 0) % an.frames.length];
            var dm = oriented(sp, o);
            var x0 = Infinity;
            var y0 = Infinity;
            var x1 = -1;
            var y1 = -1;
            for (var r = 0; r < sp.h; r++) {
                for (var c = 0; c < sp.w; c++) {
                    if (!pxs[r * sp.w + c]) continue;
                    var p = pxIn(sp, o, dm, c, r);
                    if (p[0] < x0) x0 = p[0];
                    if (p[0] > x1) x1 = p[0];
                    if (p[1] < y0) y0 = p[1];
                    if (p[1] > y1) y1 = p[1];
                }
            }
            if (x1 >= 0) out = { x0: x0, y0: y0, x1: x1 + 1, y1: y1 + 1 };
        }
        sp.cache[key] = out;
        return out;
    }

    // mount の tone は時間帯の光で色を寄せる。{night: 0〜1, mix: '#rrggbb', amount: 0〜1} で、昼の色を夜の色へ night の割合で寄せ、
    // mix の色を amount の割合で混ぜる。night: true のフィールドには効かない。効く値がなければ null。id は、絵をキャッシュするときのキー
    function toneOf(t) {
        if (!t || typeof t !== 'object') return null;
        var k = Number(t.night) > 0 ? Math.min(1, Number(t.night)) : 0;
        var mix = parseHex(t.mix);
        var a = mix && Number(t.amount) > 0 ? Math.min(1, Number(t.amount)) : 0;
        if (!k && !a) return null;
        return { id: k + '/' + (a ? mix.join(',') + '/' + a : ''), night: k, mix: mix, amount: a };
    }
    function toneRgb(day, night, tone) {
        var out = [];
        for (var i = 0; i < 3; i++) {
            var v = day[i] + ((night || day)[i] - day[i]) * tone.night;
            if (tone.amount) v += (tone.mix[i] - v) * tone.amount;
            out.push(Math.round(v));
        }
        return out;
    }

    // パレットごとの番号。描いた絵は絵 json ごとに保存し、段と組み直しの間で共有するので、キーにパレットの番号を含める
    var PALETTES = new WeakMap();
    var paletteCount = 0;
    function paletteId(palette) {
        var id = PALETTES.get(palette);
        if (!id) {
            id = ++paletteCount;
            PALETTES.set(palette, id);
        }
        return id;
    }
    // 色と、1 ドットを 1 画素で描いた絵のキャッシュ。昼と夜の色はパレットの day と night で、tone があれば昼の色を寄せる
    function Painter(palette, night, tone) {
        this.palette = palette && typeof palette === 'object' ? palette : {};
        this.pid = paletteId(this.palette);
        this.night = !!night;
        this.tone = toneOf(tone);
        this.rgbCache = {};
    }
    Painter.prototype.rgb = function (name, night) {
        var tone = night ? null : this.tone;
        var id = name + (night ? '|n' : '|d') + (tone ? '|' + tone.id : '');
        if (id in this.rgbCache) return this.rgbCache[id];
        var p = this.palette[name];
        var v = p ? parseHex(night ? p.night || p.day : p.day) : null;
        if (v && tone) v = toneRgb(v, parseHex(p.night), tone);
        this.rgbCache[id] = v;
        return v;
    };
    Painter.prototype.bitmap = function (sp, o, animName, fi) {
        var night = this.night;
        var tone = night || !this.tone ? '' : this.tone.id;
        var key = o.set + '|' + animName + '|' + fi + '|' + viewKey(o) + '|' + (night ? 1 : 0) + '|' + tone + '|' + this.pid;
        if (sp.cache[key]) return sp.cache[key];
        var an = animIn(sp, o, animName);
        if (!an || !doc) return null;
        var pxs = an.frames[fi % an.frames.length];
        var dims = oriented(sp, o);
        var bw = dims.ow + 2 * PAD;
        var bh = dims.oh + 2 * PAD;
        var cv = doc.createElement('canvas');
        cv.width = bw;
        cv.height = bh;
        var ctx = cv.getContext('2d');
        if (!ctx) return null;
        var img = ctx.createImageData(bw, bh);
        var d = img.data;
        var self = this;
        var rgbs = sp.colors.map(function (name) {
            return name ? self.rgb(name, night) : null;
        });
        for (var r = 0; r < sp.h; r++) {
            for (var c = 0; c < sp.w; c++) {
                var k = pxs[r * sp.w + c];
                if (!k || !rgbs[k]) continue;
                var p = pxIn(sp, o, dims, c, r);
                var i = (p[1] + PAD) * bw + p[0] + PAD;
                d[i * 4] = rgbs[k][0];
                d[i * 4 + 1] = rgbs[k][1];
                d[i * 4 + 2] = rgbs[k][2];
                d[i * 4 + 3] = 255;
            }
        }
        ctx.putImageData(img, 0, 0);
        sp.cache[key] = cv;
        return cv;
    };

    // ───────── 区画 ─────────

    // 支えのある側 side から、背の向きへの対応
    var SIDE_UP = { below: [0, -1], above: [0, 1], left: [1, 0], right: [-1, 0] };

    // 向きの軸が前後と違う BEND_MIN 点未満の短い区間をその前の長い区間の向きに合わせる。
    // 点ごとの向きのままだと、段差を通る数刻みの間に体が 90° 回ってちらつく
    function flattenBends(fwd, pts) {
        var n = fwd.length;
        if (!n) return;
        var runs = [];
        var start = 0;
        var firstLong = -1;
        for (var k = 1; k <= n; k++) {
            if (k < n && (fwd[k][0] !== 0) === (fwd[start][0] !== 0)) continue;
            if (firstLong < 0 && k - start >= BEND_MIN) firstLong = start;
            runs.push([start, k]);
            start = k;
        }
        var dx = pts[n - 1][0] - pts[0][0];
        var dy = pts[n - 1][1] - pts[0][1];
        var near = firstLong >= 0 ? fwd[firstLong] : Math.abs(dx) >= Math.abs(dy) ? [dx >= 0 ? 1 : -1, 0] : [0, dy > 0 ? 1 : -1];
        runs.forEach(function (r) {
            if (r[1] - r[0] >= BEND_MIN) {
                near = fwd[r[1] - 1];
                return;
            }
            for (var j = r[0]; j < r[1]; j++) fwd[j] = [near[0], near[1]];
        });
    }
    // 線 path を座標が整数である点の配列にする。
    // fwd は前後 4 点で見た各点の主な進む向きで、短い段差の向きは前の長い区間に合わせる。up は背の向き。
    // step が 1 の点は、隣の列にある点との段差をつなぐために加えた点。下に足場がないので、横を向く体を配置する所と道の終わりにしない。
    // level なら、段差が続く所でも縦の線にせず、全部の点を横に進む向きにする
    function buildLine(pts, upSide, level) {
        var out = [];
        var step = [];
        for (var i = 0; i < pts.length; i++) {
            var p = [Math.round(pts[i][0]), Math.round(pts[i][1])];
            if (!out.length) {
                out.push([p[0], p[1]]);
                step.push(0);
                continue;
            }
            var last = out[out.length - 1];
            var beside = Math.abs(p[0] - last[0]) === 1;
            line(last[0], last[1], p[0], p[1], 1)
                .slice(1)
                .forEach(function (q, j, added) {
                    out.push([q[0], q[1]]);
                    step.push(beside && j < added.length - 1 ? 1 : 0);
                });
        }
        var n = out.length;
        var fwd = [];
        var up = [];
        for (var k = 0; k < n; k++) {
            var a = out[Math.max(0, k - 4)];
            var b = out[Math.min(n - 1, k + 4)];
            var dx = b[0] - a[0];
            var dy = b[1] - a[1];
            fwd.push(Math.abs(dx) >= Math.abs(dy) ? [dx >= 0 ? 1 : -1, 0] : [0, dy > 0 ? 1 : -1]);
        }
        if (level) {
            fwd = fwd.map(function () {
                return [out[n - 1][0] >= out[0][0] ? 1 : -1, 0];
            });
        } else {
            flattenBends(fwd, out);
        }
        for (var u = 0; u < n; u++) {
            var f = fwd[u];
            // 画面の y は下向きなので、進む向きの左は (fy, -fx)、右は (-fy, fx)
            up.push(upSide === 'right' ? [-f[1], f[0]] : [f[1], -f[0]]);
            // 縦に進む所では、加えた点も足場の面にある
            if (f[0] === 0) step[u] = 0;
        }
        return { pts: out, fwd: fwd, up: up, step: step };
    }
    // lo〜hi の整数のうち、ok が真で k にいちばん近いもの。なければ k
    function nearest(k, lo, hi, ok) {
        for (var n = 0; k - n >= lo || k + n <= hi; n++) {
            if (k + n >= lo && k + n <= hi && ok(k + n)) return k + n;
            if (k - n >= lo && k - n <= hi && ok(k - n)) return k - n;
        }
        return k;
    }
    // 線 ln の点 lo〜hi のうち、段差の途中でなく k にいちばん近い点。なければ k
    function offStep(ln, k, lo, hi) {
        return nearest(k, lo, hi, function (i) {
            return !ln.step[i];
        });
    }

    function normZones(list) {
        var out = [];
        (Array.isArray(list) ? list : []).forEach(function (z, idx) {
            if (!z || KINDS.indexOf(z.kind) < 0) return;
            // 生息地は habitat の文字列か、habitats か habitat の配列。配列なら 1 つの区画に複数の生息地を設定でき、同じ辺に区画を重ねずに済む
            var habs = (Array.isArray(z.habitats) ? z.habitats : Array.isArray(z.habitat) ? z.habitat : [z.habitat])
                .filter(function (h) {
                    return h != null && h !== '';
                })
                .map(String);
            var zone = {
                id: z.id != null ? String(z.id) : (habs[0] || 'zone') + ':' + z.kind + ':' + idx,
                habitat: habs[0] || '',
                habitats: habs,
                kind: z.kind,
                x: Math.round(z.x || 0),
                y: Math.round(z.y || 0),
                w: Math.max(1, Math.round(z.w || 1)),
                h: Math.max(1, Math.round(z.h || 1)),
                z: Math.round(z.z || 0),
                // 'top' は幹の正面や幕のように画面に平行な面で、背面から描いた絵のみが止まる。'side' は横から描いた絵のみ
                view: z.view === 'top' || z.view === 'side' ? z.view : null,
                // 石・岩・倒木などの隠れ場所。habitat が rock・under_stone・log の区画は指定しなくても隠れ場所になる
                cover: !!z.cover,
                // fit: 'anchor' は水と空の区画で、絵の全体が収まらなくても体の中心にある接地点がこの矩形の中にあればよい。
                // 鉢形の潮だまりなどに使用する
                fitAnchor: z.fit === 'anchor',
                // perch: false の区画には飛ぶものが止まらない。地上のものは来てよい
                perch: z.perch !== false,
                // 空の区画で避ける所。絵が重なる点を行き先と配置する位置にしない。field_plan.js が、ほかの生き物の範囲について渡す
                avoid: normAvoid(z.avoid),
                // 止まった飛ぶものが向く側。'left' は -1、'right' は 1。川岸の杭に止まるカワセミが水の方を向くときに使用する
                face: z.face === 'left' ? -1 : z.face === 'right' ? 1 : 0,
                // 体を描きうる画素の外接矩形 [x0, y0, x1, y1]。右と下は含まない。field_plan.js が、この区画を範囲にする生き物について渡す。
                // 飛ぶものは、ほかの生き物の body の上を低く横切らない。hard は移動しない体の区画で、飛ぶ道はその body を回り込む
                body: z.body && z.body.w > 0 && z.body.h > 0 ? [Math.round(z.body.x || 0), Math.round(z.body.y || 0), Math.round(z.body.x || 0) + Math.round(z.body.w), Math.round(z.body.y || 0) + Math.round(z.body.h)] : null,
                hard: !!z.hard,
                // 枝や低木などの細い足場で、足を乗せてよい x の範囲 [左端, 右端]。tilt は足場の傾きで、x が 1 増えるときの y の変化。
                // 歩く種は、足の中央を接地点にして、絵を傾きに沿わせる。gripOn を見る
                hold: Array.isArray(z.hold) ? [Math.round(z.hold[0]), Math.round(z.hold[1])] : null,
                tilt: Number(z.tilt) || 0,
                // 水底の表面 {x, y}。y は、列 x から右へ 1 列ごとの行の配列。底にいる種を bedFall が下げる
                bed: z.bed && Array.isArray(z.bed.y) ? z.bed : null,
                line: null,
                fits: {},
            };
            if (zone.kind === 'path') zoneLine(z, zone);
            out.push(zone);
        });
        return out;
    }
    // 区画の avoid を矩形 [x0, y0, x1, y1] の一覧にする。入力は {x, y, w, h} の矩形か、[x0, x1] の横の範囲。
    // 横の範囲は両端を含み、高さを問わない。読めない項目は除き、配列でなければ null を返す
    function normAvoid(list) {
        if (!Array.isArray(list)) return null;
        return list
            .map(function (r) {
                if (Array.isArray(r) && r.length >= 2 && isFinite(r[0]) && isFinite(r[1])) {
                    var a0 = Math.round(Math.min(r[0], r[1]));
                    var a1 = Math.round(Math.max(r[0], r[1]));
                    return [a0, -1e9, a1 + 1, 1e9];
                }
                if (r && r.w > 0 && r.h > 0) {
                    var q = [Math.round(r.x || 0), Math.round(r.y || 0), Math.round(r.x || 0) + Math.round(r.w), Math.round(r.y || 0) + Math.round(r.h)];
                    // key は、その範囲を占有する生き物。airBad は自分の範囲を避けない
                    if (r.key != null) q.key = r.key;
                    return q;
                }
                return null;
            })
            .filter(function (r) {
                return !!r;
            });
    }
    // 区画の指定 z から線を組んで zone.line に設定し、外接矩形を線に合わせる。points があればその折れ線にし、
    // なければ矩形の長い向きに線を引いて幅か高さのドット数と同じ本数を並べる
    function zoneLine(z, zone) {
        var ln;
        if (Array.isArray(z.points) && z.points.length >= 1) {
            // 枝や低木などの細い足場では、上に立つ
            ln = buildLine(z.points, z.up === 'right' ? 'right' : 'left', !!zone.hold);
            ln.lanes = 1;
            ln.lane = [0, 0];
        } else {
            var vertical = z.dir ? z.dir === 'v' : zone.h > zone.w;
            var side = z.side || (vertical ? 'left' : 'below');
            if (vertical) {
                // 下から上へ引く。背の向きは、支えのある側 side の反対
                ln = buildLine(
                    [
                        [zone.x, zone.y + zone.h - 1],
                        [zone.x, zone.y],
                    ],
                    'left',
                );
                // 1 点の線からは進む向きが決まらないので、上とする
                if (ln.pts.length === 1) ln.fwd = [[0, -1]];
                ln.lanes = zone.w;
                ln.lane = [1, 0];
            } else {
                ln = buildLine(
                    [
                        [zone.x, zone.y],
                        [zone.x + zone.w - 1, zone.y],
                    ],
                    'left',
                );
                ln.lanes = zone.h;
                ln.lane = [0, 1];
            }
            var u = SIDE_UP[side] || SIDE_UP[vertical ? 'left' : 'below'];
            ln.up = ln.up.map(function () {
                return [u[0], u[1]];
            });
        }
        // maxSlope は曲線の道で許す傾きの上限。前後 4 点で見た主な向きからのずれ dy/dx がこれを超える点は配置と移動の範囲から除く。
        // 体は 90° ずつしか回らないので、傾いた所では平らな足の裏が浮くか沈む
        if (typeof z.maxSlope === 'number' && z.maxSlope >= 0) {
            var np = ln.pts.length;
            ln.flat = ln.pts.map(function (p, k) {
                var a0 = ln.pts[Math.max(0, k - 4)];
                var b0 = ln.pts[Math.min(np - 1, k + 4)];
                var ax = Math.abs(b0[0] - a0[0]);
                var ay = Math.abs(b0[1] - a0[1]);
                return Math.min(ax, ay) <= z.maxSlope * Math.max(ax, ay);
            });
        }
        zone.line = ln;
        // 配置する位置の計算に使用する外接矩形
        var xs = ln.pts.map(function (p) {
            return p[0];
        });
        var ys = ln.pts.map(function (p) {
            return p[1];
        });
        zone.x = Math.min.apply(null, xs);
        zone.y = Math.min.apply(null, ys);
        zone.w = Math.max.apply(null, xs) - zone.x + 1 + (ln.lane[0] ? ln.lanes - 1 : 0);
        zone.h = Math.max.apply(null, ys) - zone.y + 1 + (ln.lane[1] ? ln.lanes - 1 : 0);
    }
    // 区画の生息地が、生き物の habitats のどれかと合うか
    function habitatOk(z, habitats) {
        for (var i = 0; i < z.habitats.length; i++) if (habitats.indexOf(z.habitats[i]) >= 0) return true;
        return false;
    }
    // 容量を数える当たり。水と空は、絵の幅に 6 を加えた値と高さに 6 を加えた値の積。
    // 地面と線は、待機の 1 枚目で不透明な画素の幅に 8 を加えた値。跳ぶ余地は、zonesFor が跳躍の長さで判定し、hopRoom も見る
    function footprint(sp, z) {
        if (z.kind === 'air' || z.kind === 'water') return (sp.w + 6) * (sp.h + 6);
        var e = extentOf(sp, 'main', resolveAnim(sp, 'idle'));
        return (e ? e.x1 - e.x0 + 1 : sp.w) + 8;
    }
    // 2 つの矩形 [x0, y0, x1, y1] が重なる面積。右と下は含まない
    function overlap(p, q) {
        var w = Math.min(p[2], q[2]) - Math.max(p[0], q[0]);
        var h = Math.min(p[3], q[3]) - Math.max(p[1], q[1]);
        return w > 0 && h > 0 ? w * h : 0;
    }
    function sum(list) {
        var s = 0;
        for (var i = 0; i < list.length; i++) s += list[i];
        return s;
    }
    function pathPos(z, i, lane) {
        var p = z.line.pts[clamp(i, 0, z.line.pts.length - 1)];
        return [p[0] + z.line.lane[0] * lane, p[1] + z.line.lane[1] * lane];
    }
    // 線 z の点 i を向き dir へ進むときの、頭の向き f と背の向き u
    function lineFace(z, i, dir) {
        var fw = z.line.fwd[i];
        return { f: [fw[0] * dir, fw[1] * dir], u: z.line.up[i] };
    }
    // list から weight の割合で 1 つ選択する。端数で選択できなかったときは fallback
    function pickWeighted(rand, list, weight, fallback) {
        var total = 0;
        list.forEach(function (item) {
            total += weight(item);
        });
        var r = rand() * total;
        for (var k = 0; k < list.length; k++) {
            r -= weight(list[k]);
            if (r <= 0) return list[k];
        }
        return fallback;
    }
    // 区画 z の中心から (x, y) まで、縦と横の距離を合計した値
    function centerDist(z, x, y) {
        return Math.abs(z.x + z.w / 2 - x) + Math.abs(z.y + z.h / 2 - y);
    }

    // ───────── フィールド ─────────

    function Stage(root, opts) {
        this.root = root;
        this.opts = opts;
        this.data = opts.data && typeof opts.data === 'object' ? opts.data : {};
        this.painter = new Painter(this.data.palette, !!opts.night, opts.tone);
        this.night = !!opts.night;
        this.hitMin = opts.hitMin >= 0 ? Number(opts.hitMin) : 32;
        this.blurDelay = opts.blurDelay >= 0 ? Number(opts.blurDelay) : 120;
        this.rand = makeRandom(hashSeed(String(opts.seed != null ? opts.seed : todayKey())));
        this.sprites = {};
        this.actors = [];
        this.byLink = new Map();
        this.zones = [];
        this.active = null;
        this.activeVia = null;
        this.focusHeld = null;
        this.blurTimer = 0;
        this.lastPointer = 'mouse';
        this.downActive = false;
        // 一時停止した状態で始めるか。
        // mount の paused を先に見て、なければ Fauna.setPaused が localStorage の 'fauna-paused' に保存した状態。
        // フィールドごとの pause・resume で変えられるので、ページが同じキーを自分で読み書きしても食い違わない
        this.paused = opts.paused != null ? !!opts.paused : globalPaused;
        // 見えているか。IntersectionObserver の最初の通知は描いた後に来るので、それまではルートの矩形で判定する。見えているとして始めると、
        // 画面の外で始まるフィールドが最初の刻みを実行し、振り向き始めた生き物が消えている途中で停止するため
        this.visible = !('IntersectionObserver' in global) || inView(root);
        this.destroyed = false;
        this.raf = 0;
        this.lastNow = 0;
        this.fcount = 0;
        this.fpt = 2; // 1 刻みで画面を書き換える回数。60Hz なら 2
        this.frameMs = 1000 / 60;
        this.samples = [];
        this.sampled = 0;
        this.ticks = 0;
        this.cleanups = [];
        this.timers = [];
        this.lastSize = '';
        // ルートの左上を画素の境目に合わせるずれ。画素比 1.25・1.5 などで 1 ドットの段が不ぞろいになるのを防止する
        this.snapX = 0;
        this.snapY = 0;
        this.snapAt = 0;
        // sway の植物は、風が渡ってくる順に揺れる。最初の風は 3〜10 秒後
        this.gustAt = between(this.rand, [90, 300]);
        this.clip = opts.clip !== false;
        // flutter が止まらずに飛び続けてよい秒数の [下限, 上限]。検査は null にして上限をなくす
        this.flightCap = [20, 40];
        // 動きを減らす設定。mount の reduced が true か false なら設定を見ずにその値を使用する。常に動かす画面は false
        var fixedMotion = typeof opts.reduced === 'boolean';
        var rm = fixedMotion ? null : media('(prefers-reduced-motion: reduce)');
        this.reduced = fixedMotion ? opts.reduced : !!(rm && rm.matches);
        LIVE.push(this);

        this.addedClasses = [];
        if (global.getComputedStyle && global.getComputedStyle(root).position === 'static') this.addClass('fauna-root');
        if (this.clip) this.addClass('fauna-clip');

        this.layer = doc.createElement('ul');
        this.layer.className = 'fauna-layer';
        if (opts.label) this.layer.setAttribute('aria-label', String(opts.label));
        // roving のフィールドは ← → で移る APG の toolbar にし、読み上げに矢印キーで移ることを伝える。<li> は spawn が role="none" にする
        if (opts.roving) {
            this.layer.setAttribute('role', 'toolbar');
            this.layer.setAttribute('aria-orientation', 'horizontal');
        }
        root.appendChild(this.layer);

        this.applyLayout(this.resolveLayout());
        this.order = this.castOrder();
        this.fill();
        // 一時停止した状態で始めるときは空にいるものを止まり場へ移す。
        // fill は一時停止中に止まり場を先に選択するが、それでも空にいるものがいる
        if (this.paused && !this.reduced) this.park();
        this.bind();
        this.observe(rm);
        this.renderAll(true);
        this.updateRunning();
    }

    Stage.prototype.addClass = function (c) {
        if (!this.root.classList.contains(c)) {
            this.root.classList.add(c);
            this.addedClasses.push(c);
        }
    };
    Stage.prototype.on = function (target, type, fn, capture) {
        target.addEventListener(type, fn, !!capture);
        this.cleanups.push(function () {
            target.removeEventListener(type, fn, !!capture);
        });
    };
    Stage.prototype.later = function (fn, ms) {
        var self = this;
        var id = global.setTimeout(function () {
            self.timers = self.timers.filter(function (t) {
                return t !== id;
            });
            if (!self.destroyed) fn();
        }, ms);
        this.timers.push(id);
        return id;
    };

    // ---- サイズ ----

    Stage.prototype.resolveLayout = function () {
        var o = this.opts;
        var dpr = global.devicePixelRatio || 1;
        if (typeof o.layout === 'function') {
            var L = o.layout({ width: this.root.clientWidth, height: this.root.clientHeight, dpr: dpr, root: this.root }) || {};
            return { width: L.width, height: L.height, zones: L.zones || [], scale: L.scale != null ? L.scale : 'auto' };
        }
        return { width: o.width, height: o.height, zones: o.zones || [], scale: o.scale != null ? o.scale : 'auto' };
    };

    Stage.prototype.applyLayout = function (L) {
        var dpr = global.devicePixelRatio || 1;
        this.W = Math.max(1, Math.round(Number(L.width) || 1));
        this.H = Math.max(1, Math.round(Number(L.height) || 1));
        var s = L.scale;
        var dpx;
        if (s && typeof s === 'object' && s.dpx > 0) dpx = Math.round(s.dpx);
        else if (typeof s === 'number' && s > 0) dpx = Math.max(1, Math.round(s * dpr));
        else {
            // 'auto' は、世界の幅がルートの幅に収まる最大の整数倍
            dpx = Math.max(1, Math.floor((this.root.clientWidth * dpr) / this.W));
        }
        this.dpr = dpr;
        this.dpx = dpx;
        this.css = dpx / dpr;
        // 区画は、世界のサイズか区画の指定が変わったときのみ組み直す。生き物は自分の区画を参照し続ける
        var key = JSON.stringify([this.W, this.H, L.zones]);
        if (key !== this.layoutKey) {
            this.layoutKey = key;
            this.zones = normZones(L.zones);
        }
        setVar(this.layer, '--fauna-world-w', px((this.W * dpx) / dpr));
        setVar(this.layer, '--fauna-world-h', px((this.H * dpx) / dpr));
        setVar(this.root, '--fauna-dot', px(this.css));
        setVar(this.root, '--fauna-world-w', px((this.W * dpx) / dpr));
        setVar(this.root, '--fauna-world-h', px((this.H * dpx) / dpr));
        this.lastSize = this.sizeKey();
        this.snap(true);
    };
    // ルートの中身を画素の境目に合わせるように層を 1 画素未満ずらし、ずれを --fauna-snap-x・--fauna-snap-y に書く。
    // 画素比が 1.25・1.5 でルートの位置が CSS px の端数になると、1 ドットの段が不ぞろいになり、移動するとちらつくため
    Stage.prototype.snap = function (force) {
        if (!this.root.getBoundingClientRect) return;
        var dpr = global.devicePixelRatio || 1;
        var r = this.root.getBoundingClientRect();
        var sx = global.scrollX || global.pageXOffset || 0;
        var sy = global.scrollY || global.pageYOffset || 0;
        var ox = (r.left + (this.root.clientLeft || 0) + sx) * dpr;
        var oy = (r.top + (this.root.clientTop || 0) + sy) * dpr;
        var fx = Math.round(ox) - ox;
        var fy = Math.round(oy) - oy;
        if (Math.abs(fx) < 0.002) fx = 0;
        if (Math.abs(fy) < 0.002) fy = 0;
        if (!force && Math.abs(fx - this.snapX) < 0.002 && Math.abs(fy - this.snapY) < 0.002) return;
        this.snapX = fx;
        this.snapY = fy;
        setVar(this.root, '--fauna-snap-x', px(+(fx / dpr).toFixed(4)));
        setVar(this.root, '--fauna-snap-y', px(+(fy / dpr).toFixed(4)));
    };
    Stage.prototype.sizeKey = function () {
        return this.root.clientWidth + 'x' + (typeof this.opts.layout === 'function' ? this.root.clientHeight : 0) + '@' + (global.devicePixelRatio || 1);
    };

    // ---- 顔ぶれ ----

    Stage.prototype.sprite = function (key) {
        if (key in this.sprites) return this.sprites[key];
        // 絵 json ごとに 1 回のみ読む。field_plan.js が寸法を計るために読んだ絵と、描いた絵のキャッシュを、段と組み直しの間で共有する
        this.sprites[key] = decodedOf(this.data.sprites && this.data.sprites[key], key);
        return this.sprites[key];
    };
    // 配置する順。key・url・絵がある生き物を、opts.prefer にある key の順に並べる。prefer にない種は後ろで、渡された順
    Stage.prototype.castOrder = function () {
        var self = this;
        var prefer = Array.isArray(this.opts.prefer) ? this.opts.prefer : [];
        var rank = function (d) {
            var i = prefer.indexOf(d.key);
            return i < 0 ? 1e6 : i;
        };
        return (Array.isArray(this.data.actors) ? this.data.actors : [])
            .filter(function (d) {
                return d && d.key && d.url && self.sprite(d.key);
            })
            .map(function (d, i) {
                return [d, i];
            })
            .sort(function (p, q) {
                return rank(p[0]) - rank(q[0]) || p[1] - q[1];
            })
            .map(function (p) {
                return p[0];
            });
    };
    // motion の表の 1 行。groups があれば、その種の group の値で上書きし、なければ '*' の値で上書きする。
    // 生き物に TEMPOS の行動周期があれば、さらにその値で上書きする。飛ぶ種の pose が hover なら、最後に HOVERING で上書きする
    function motionOf(d) {
        var M = MOTIONS[d.motion] || MOTIONS.walk;
        var over = M.groups ? M.groups[d.group] || M.groups['*'] : null;
        var tn = tempoOf(d);
        var tempo = tn ? TEMPOS[tn] : null;
        var hovering = M.fly && d.pose === 'hover' ? HOVERING : null;
        if (!over && !tempo && !hovering) return M;
        var v = {};
        Object.keys(M).forEach(function (k) {
            if (k !== 'groups') v[k] = M[k];
        });
        [over, tempo, hovering].forEach(function (o) {
            if (!o) return;
            Object.keys(o).forEach(function (k) {
                v[k] = o[k];
            });
        });
        if (tn) v.tempo = tn;
        return v;
    }
    Stage.prototype.motionOf = motionOf;
    // 生き物 d が使用する区画。生息地 habitats が合い、motion の kinds にある kind で、絵が収まる区画。飛ぶ種は perch: false の
    // 区画に止まらない。どの区画に配置するかは field_plan.js が決定して habitats で渡すので、ここでは選択しない
    Stage.prototype.zonesFor = function (d) {
        var M = this.motionOf(d);
        var habitats = Array.isArray(d.habitats) ? d.habitats : [];
        var sp = this.sprite(d.key);
        if (!sp) return [];
        var self = this;
        return this.zones.filter(function (z) {
            if (!habitatOk(z, habitats) || M.kinds.indexOf(z.kind) < 0) return false;
            if (M.fly && z.kind !== 'air' && !z.perch) return false;
            return self.span(d, sp, z, M) > 0;
        });
    };

    // 生き物を castOrder の順に配置する。DOM の順番は左から右にする
    Stage.prototype.fill = function () {
        var self = this;
        var added = [];
        this.order.forEach(function (d) {
            var a = self.spawn(d);
            if (a) added.push(a);
        });
        added
            .slice()
            .sort(function (p, q) {
                return p.x - q.x || p.y - q.y;
            })
            .forEach(function (a) {
                self.layer.appendChild(a.slot);
            });
        added.forEach(function (a) {
            self.render(a, true);
        });
        this.rove(null);
        return added;
    };
    // 生まれる区画。地上と水の種は最初の区画。飛ぶ種は、止まる区画と空の区画のどちらかを乱数で選択する。動きを減らす設定のときと
    // 一時停止した状態で始まるフィールドでは、宙で静止して見えないように止まる区画にする
    Stage.prototype.firstZone = function (a, zs) {
        if (!a.motion.fly) return zs[0];
        var rest = a.restZones;
        var air = zs.filter(function (z) {
            return z.kind === 'air';
        });
        var onRest = rest.length > 0 && (this.reduced || this.paused || !air.length || this.rand() < 0.5);
        var from = onRest ? rest : air;
        return from[Math.floor(this.rand() * from.length)];
    };
    // opts.roving なら、Tab でフォーカスが移る生き物をフィールドごとに 1 匹にする。tabindex は 1 匹のみ 0 で、ほかは -1。
    // 中は ← → Home End で移る。tabindex が 0 の 1 匹は最後にフォーカスした生き物。
    // 消えるか画面の外へ移動したら、DOM の順番で最初の生き物にする
    Stage.prototype.rove = function (current) {
        if (!this.opts.roving) return;
        var live = this.actors.filter(function (a) {
            return !a.away;
        });
        var keep = current && live.indexOf(current) >= 0 ? current : this.roveAt && live.indexOf(this.roveAt) >= 0 ? this.roveAt : null;
        if (!keep) {
            var kids = this.layer.children;
            for (var i = 0; i < kids.length && !keep; i++) {
                var o = this.byLink.get(kids[i].firstChild);
                if (o && live.indexOf(o) >= 0) keep = o;
            }
        }
        this.roveAt = keep;
        this.actors.forEach(function (a) {
            var t = a === keep ? '0' : '-1';
            if (a.link.getAttribute('tabindex') !== t) a.link.setAttribute('tabindex', t);
        });
    };

    Stage.prototype.spawn = function (d) {
        var sp = this.sprite(d.key);
        if (!sp) return null;
        var M = this.motionOf(d);
        var zs = this.zonesFor(d);
        if (!zs.length) return null;
        var a = {
            // d は生き物、sp は絵、motion は motionOf の行。speedK は進む速さの倍率、longBody は体の長い種か
            d: d,
            sp: sp,
            motion: M,
            speedK: d.speed > 0 ? Number(d.speed) : 1,
            longBody: false,
            // 場所: 生まれた区画・今の区画・飛ぶものが使用する区画・位置・線上の番号と列と範囲・区画の中で移動できる範囲
            home: null,
            zone: null,
            airZones: [],
            restZones: [],
            x: 0,
            y: 0,
            i: 0,
            lane: 0,
            range: [0, 0],
            lim: null,
            // 向き: 進む向き・頭と背の向き・描く向きとそれを決定した値・向けた絵のサイズ・最後に進んだ横の向き
            dir: 1,
            f: [sp.facing === 'left' ? -1 : 1, 0],
            u: [0, -1],
            o: null,
            oc: null,
            dm: null,
            last: 0,
            // アニメ: 姿・枚・枚を描き始めてからの刻み・跳躍に使用したアニメ。climbHold は登る姿のままアニメを停止しているか
            anim: resolveAnim(sp, 'idle'),
            frame: 0,
            fc: 0,
            arcAnim: M.hopper ? resolveAnim(sp, 'jump') : null,
            climbHold: false,
            // 今の区切りと、続く区切りの計画。fresh は出現した直後の計画か
            seg: null,
            plan: [],
            fresh: true,
            // 状態: ラベルを開いて停止させた・空中にいない・跳んでいる・画面の外にいる・消えている
            held: false,
            perched: true,
            hopping: false,
            away: false,
            faded: false,
            // 飛ぶもの: 飛び始めた刻み・飛び続けてよい刻み数・飛び立った止まり場・行き先
            flyT: 0,
            flyCap: 0,
            perchFrom: null,
            dest: null,
            // 跳ぶもの: 最後に跳んだ刻み・反対の向きを調べている途中か
            sitT: null,
            turnProbe: false,
            // 泳ぐもの: 最後に向きを変えた刻み
            swimTurn: null,
            // 最後に描いた結果: canvas のサイズと位置、重なり順、描いたか。描いた向き・姿・枚・夜か。
            // 描く位置のずれと、そのときの位置と空中にいないか
            cw: 0,
            ch: 0,
            tx: null,
            ty: null,
            depth: null,
            drawn: '',
            dO: null,
            dAnim: null,
            dFrame: null,
            dNight: null,
            off: null,
            rx: null,
            ry: null,
            rp: null,
            // 向きが反転した刻みに体の中心を保つための値: 前の刻みの頭と背の向き、描く位置のずれ
            ef: null,
            eu: null,
            ease: null,
            // ページの要素と、公開する actor
            slot: null,
            link: null,
            canvas: null,
            ctx: null,
            pub: null,
        };
        a.o = orientation(sp, a.f, a.u, facingOf(sp, a.anim), a.anim);
        var ext = extentOf(sp, 'main', resolveAnim(sp, 'idle'));
        a.longBody = !!ext && ext.x1 - ext.x0 + 1 >= LONG_BODY && !!M.longBody;
        if (M.fly) this.flyZones(a);
        this.placeIn(a, this.firstZone(a, zs));
        // 刻みの進まないフィールドでは、空にいる飛ぶものを、ほかの生き物に重ならない位置へ移す
        if ((this.reduced || this.paused) && airborne(a)) this.hoverAt(a);
        a.home = a.zone.id;
        if (airborne(a)) a.flyT = this.ticks;

        var slot = doc.createElement('li');
        slot.className = 'fauna-slot';
        if (this.opts.roving) slot.setAttribute('role', 'none');
        var link = doc.createElement('a');
        link.className = 'fauna-actor';
        link.href = d.url;
        link.setAttribute('aria-label', d.name || d.cast_name || d.sci_name || d.key);
        link.setAttribute('data-fauna-key', d.key);
        link.draggable = false;
        var cv = doc.createElement('canvas');
        cv.setAttribute('aria-hidden', 'true');
        link.appendChild(cv);
        slot.appendChild(link);
        a.slot = slot;
        a.link = link;
        a.canvas = cv;
        a.ctx = cv.getContext ? cv.getContext('2d') : null;
        a.pub = publicActor(this, a);
        this.byLink.set(link, a);
        this.actors.push(a);

        // 同じ種類が一斉に動かないよう、アニメの位置をずらす
        this.setAnim(a, this.stillAnim(a));
        this.orient(a);
        var an = this.animOf(a);
        if (an && !this.reduced) {
            a.frame = between(this.rand, [0, an.frames.length - 1]);
            a.fc = between(this.rand, [0, an.durs[a.frame] - 1]);
        }
        return a;
    };

    // 飛ぶものの、飛ぶ air の区画と止まるほかの区画。air がなければ、止まる所より上の空間を飛ぶ。蛇行して飛ぶ種には、その左右も加える
    Stage.prototype.flyZones = function (a) {
        var cands = this.zonesFor(a.d);
        a.airZones = cands.filter(function (z) {
            return z.kind === 'air';
        });
        a.restZones = cands.filter(function (z) {
            return z.kind !== 'air';
        });
        if (!a.airZones.length && a.restZones.length) {
            var x0 = Infinity;
            var x1 = -Infinity;
            var top = Infinity;
            a.restZones.forEach(function (z) {
                x0 = Math.min(x0, z.x);
                x1 = Math.max(x1, z.x + z.w);
                top = Math.min(top, z.y);
            });
            var y0 = Math.max(0, top - 36);
            var side = weavesOn(a.sp, a.motion) ? a.motion.weave[1] : 0;
            a.airZones = [
                {
                    id: '_air:' + a.d.key,
                    synthetic: true,
                    habitat: '',
                    habitats: [],
                    kind: 'air',
                    x: x0 - side,
                    y: y0,
                    w: Math.max(1, x1 - x0) + 2 * side,
                    h: Math.max(8, top - y0 + 2),
                    z: 0,
                    line: null,
                    fits: {},
                    avoid: this.bodiesFor(a, false),
                },
            ];
        }
    };

    // 区画の中で接地点を配置できる範囲。air と water は絵ごと、ほかは接地点を区画に収め、絵は世界に収める。
    // 向きとアニメで絵の位置が変わるので、facingsFor が返すどの向きでも収まる範囲にする。ok は範囲が残ったか
    Stage.prototype.limits = function (a, z) {
        var sp = a.sp;
        var W = this.W;
        var H = this.H;
        var lim = { x0: -Infinity, x1: Infinity, y0: -Infinity, y1: Infinity };
        var fly = !!a.motion.fly;
        // 止まった飛ぶものは持ち上げて描くので、世界に収まるかはその高さで見る
        var perch = fly && z.kind !== 'air';
        facingsFor(sp, fly, z).forEach(function (facing) {
            [1, -1].forEach(function (dir) {
                var o = orientation(sp, [dir, 0], [0, -1], facing, null);
                if (!o.ok) return;
                var dm = oriented(sp, o);
                var lf = perch ? liftFor(sp, o.top, z, [0, -1]) : 0;
                var x0 = z.x;
                var x1 = z.x + z.w - 1;
                var y0 = z.y;
                var y1 = z.y + z.h - 1;
                if ((z.kind === 'air' || z.kind === 'water') && !z.fitAnchor) {
                    if (dm.ow <= z.w) {
                        x0 = z.x + dm.ax;
                        x1 = z.x + z.w - (dm.ow - dm.ax);
                    }
                    if (dm.oh <= z.h) {
                        y0 = z.y + dm.ay;
                        y1 = z.y + z.h - (dm.oh - dm.ay);
                    }
                }
                x0 = Math.max(x0, dm.ax);
                x1 = Math.min(x1, W - (dm.ow - dm.ax));
                y0 = Math.max(y0, dm.ay + lf);
                // 持ち上げて描く姿は、足より下の透明な行が世界の下にはみ出してよい。行数は sp.below で、背面の姿は sp.belowTop
                y1 = Math.min(y1, H - (dm.oh - dm.ay) + lf + (lf ? (o.top ? sp.belowTop : sp.below) : 0));
                lim.x0 = Math.max(lim.x0, x0);
                lim.x1 = Math.min(lim.x1, x1);
                lim.y0 = Math.max(lim.y0, y0);
                lim.y1 = Math.min(lim.y1, y1);
            });
        });
        if (!isFinite(lim.x0)) lim = { x0: z.x, x1: z.x + z.w - 1, y0: z.y, y1: z.y + z.h - 1 };
        lim.ok = lim.x1 >= lim.x0 && lim.y1 >= lim.y0;
        if (lim.x1 < lim.x0) lim.x0 = lim.x1 = Math.round((lim.x0 + lim.x1) / 2);
        if (lim.y1 < lim.y0) lim.y0 = lim.y1 = Math.round((lim.y0 + lim.y1) / 2);
        return lim;
    };
    // slack は背の向き u と反対にある足の側で、世界の外へはみ出してよいドット数。止まった姿で足より下にある透明な行の数。
    // back は背の向き u の側で、世界の外へはみ出してよいドット数。縦の線を登る地上の生き物で、絵の上端にある透明な行の数
    Stage.prototype.fitsWorld = function (a, x, y, o, slack, u, back) {
        var dm = oriented(a.sp, o);
        var left = x - dm.ax;
        var top = y - dm.ay;
        var s = slack > 0 && u ? slack : 0;
        var b = back > 0 && u ? back : 0;
        var sl = (s && u[0] > 0 ? s : 0) + (b && u[0] < 0 ? b : 0);
        var sr = (s && u[0] < 0 ? s : 0) + (b && u[0] > 0 ? b : 0);
        var st = (s && u[1] > 0 ? s : 0) + (b && u[1] < 0 ? b : 0);
        var sb = (s && u[1] < 0 ? s : 0) + (b && u[1] > 0 ? b : 0);
        return left >= -sl && top >= -st && left + dm.ow <= this.W + sr && top + dm.oh <= this.H + sb;
    };
    // 線の上で、使用できる向きとアニメごとに見る向きのどれでも絵が世界に収まる点の、いちばん長い連続した範囲。なければ null。
    // 両端は、段差の途中でない点にする
    Stage.prototype.pathRange = function (a, z, lane) {
        var sp = a.sp;
        var n = z.line.pts.length;
        var fly = !!a.motion.fly;
        var perch = fly && z.kind !== 'air';
        var facings = facingsFor(sp, fly, z);
        var best = null;
        var bestLen = 0;
        var start = -1;
        for (var i = 0; i <= n; i++) {
            var ok = false;
            if (i < n) {
                var p = pathPos(z, i, lane);
                var up = z.line.up[i];
                ok = !z.line.flat || z.line.flat[i];
                var any = false;
                for (var fi = 0; fi < facings.length; fi++) {
                    for (var s = -1; s <= 1; s += 2) {
                        var o = gripOn(sp, a.d, a.motion, z, up, orientation(sp, lineFace(z, i, s).f, up, facings[fi], null, walksOn(a.motion)));
                        if (!o.ok) continue;
                        any = true;
                        var lf = perch ? liftFor(sp, o.top, z, up) : 0;
                        // 縦の線になる幹の縁を登る地上の生き物は、絵の上端にある透明な行 sp.above が背の側で世界の外にはみ出してよい。
                        // 体は世界の中に収める。幹の縁が世界の左端に近いと、絵の枠ははみ出しても体は収まるので、
                        // 計画に載った種がフィールドに出現できる
                        var back = !fly && !o.top && up[1] === 0 ? sp.above : 0;
                        if (!this.fitsWorld(a, p[0] + up[0] * lf, p[1] + up[1] * lf, o, lf ? (o.top ? sp.belowTop : sp.below) : 0, up, back)) ok = false;
                    }
                }
                ok = ok && any;
            }
            if (ok && start < 0) start = i;
            if (!ok && start >= 0) {
                if (i - start > bestLen) {
                    bestLen = i - start;
                    best = [start, i - 1];
                }
                start = -1;
            }
        }
        return best && [offStep(z.line, best[0], best[0], best[1]), offStep(z.line, best[1], best[0], best[1])];
    };
    // 区画の中で、生き物 d の接地点が来られる長さ。線は収まる点のいちばん長い連続した範囲にある点の数で、ほかは 1 か 0。
    // 区画ごとにキャッシュする
    Stage.prototype.span = function (d, sp, z, M) {
        z.fits = z.fits || {};
        // 絵ごとの番号で保存する。sp.key は絵を最初に読んだときの key で、同じ絵をほかの key で使用する種がいる。
        // 歩く種は細い足場で足の中央を軸にするので、足の位置を決定する絵の名前もキーに含める
        var key = sp.uid + (M.fly ? '|fly' : walksOn(M) ? '|' + drawnName(sp, d, M, [0, -1], restName(sp, d)) : '|still');
        if (!(key in z.fits)) {
            var probe = { sp: sp, motion: M, d: d };
            var r = z.line ? this.pathRange(probe, z, 0) : null;
            z.fits[key] = z.line ? (r ? r[1] - r[0] + 1 : 0) : this.limits(probe, z).ok ? 1 : 0;
        }
        return z.fits[key];
    };
    // 移動するときの絵 move か、休む種なら休む絵で、その向きが描けるか
    Stage.prototype.canFace = function (a, f, u) {
        var name = resolveAnim(a.sp, a.d.rest && !a.motion.still ? restName(a.sp, a.d) : 'move');
        return orientation(a.sp, f, u, facingOf(a.sp, name), name).ok;
    };
    Stage.prototype.pathDirs = function (a) {
        var z = a.zone;
        var self = this;
        return [1, -1].filter(function (s) {
            var face = lineFace(z, a.i, s);
            return self.canFace(a, face.f, face.u);
        });
    };
    Stage.prototype.areaDirs = function (a) {
        var self = this;
        return [1, -1].filter(function (s) {
            return self.canFace(a, [s, 0], [0, -1]);
        });
    };
    // 描ける向きのうち、進んでよい向き。sideways は向きを変えずに左右へ進む横歩き
    Stage.prototype.moveDirs = function (a, sideways) {
        return sideways ? [1, -1] : a.zone.line ? this.pathDirs(a) : this.areaDirs(a);
    };
    // 頭の向き f と背の向き u の姿勢を設定する。描けない向きなら変えない
    Stage.prototype.facePath = function (a, dir) {
        var face = lineFace(a.zone, a.i, dir);
        if (!this.canFace(a, face.f, face.u)) return false;
        a.dir = dir;
        a.f = face.f;
        a.u = [face.u[0], face.u[1]];
        return true;
    };
    Stage.prototype.faceArea = function (a, dir) {
        if (!this.canFace(a, [dir, 0], [0, -1])) return false;
        a.dir = dir;
        a.f = [dir, 0];
        a.u = [0, -1];
        return true;
    };
    // 振り向いて頭の向きを dir にする。接地点を軸に反転すると体の端に寄った絵が飛ぶので、体の中心を軸にするように
    // 接地点をずらしてから反転する。描けない向きなら変えずに false を返す
    Stage.prototype.turnTo = function (a, dir) {
        var z = a.zone;
        if (!z) return false;
        var sp = a.sp;
        var nf;
        var nu;
        if (z.line) {
            var face = lineFace(z, a.i, dir);
            nf = face.f;
            nu = face.u;
        } else {
            nf = [dir, 0];
            nu = [0, -1];
        }
        if (!this.canFace(a, nf, nu)) return false;
        if (nf[0] === a.f[0] && nf[1] === a.f[1] && nu[0] === a.u[0] && nu[1] === a.u[1]) {
            a.dir = dir;
            return true;
        }
        var idle = standName(sp, a.motion, nu);
        var fc = facingOf(sp, idle);
        var c1 = centerOff2(sp, gripOn(sp, a.d, a.motion, z, a.u, orientation(sp, a.f, a.u, fc, idle)), idle);
        var c2 = centerOff2(sp, gripOn(sp, a.d, a.motion, z, nu, orientation(sp, nf, nu, fc, idle)), idle);
        // 背の向きが同じで、同じ面の上で向きを変えるときのみ位置をずらす
        var same = nu[0] === a.u[0] && nu[1] === a.u[1];
        var dx = same ? Math.round((c1[0] - c2[0]) / 2) : 0;
        var dy = same ? Math.round((c1[1] - c2[1]) / 2) : 0;
        // ずらした先は、新しい向きで歩く範囲 walkSpan の中に収める。端まで歩いて振り向いたときは、ちょうどその端になる
        var ws = this.walkSpan(a, dir);
        var ni = a.i;
        var nx = a.x;
        var ny = a.y;
        if (z.line) {
            var fw0 = z.line.fwd[a.i];
            ni = clamp(a.i + dx * fw0[0] + dy * fw0[1], ws[0], ws[1]);
            if (ni !== a.i) ni = offStep(z.line, ni, ws[0], ws[1]);
            var p = pathPos(z, ni, a.lane);
            nx = p[0];
            ny = p[1];
        } else {
            nx = clamp(a.x + dx, ws[0], ws[1]);
        }
        if (z.line) {
            if (ni !== a.i) {
                a.i = ni;
                a.x = nx;
                a.y = ny;
            }
            if (!this.facePath(a, dir)) this.facePath(a, -dir);
        } else {
            this.faceArea(a, dir);
            a.x = nx;
        }
        this.orient(a);
        return true;
    };
    // 向き dir に振り向いた後の所と姿で fn を呼び、その値を返す。終えたら元の所と姿に戻す。振り向けなければ null
    Stage.prototype.afterTurn = function (a, dir, fn) {
        var keep = { x: a.x, y: a.y, i: a.i, f: a.f, u: a.u, dir: a.dir, o: a.o, dm: a.dm, oc: a.oc, turnProbe: false };
        a.turnProbe = true;
        try {
            return this.turnTo(a, dir) ? fn() : null;
        } finally {
            Object.keys(keep).forEach(function (k) {
                a[k] = keep[k];
            });
        }
    };
    // 向き dir で進むときの接地点の範囲。どちらの向きでも収まる a.lim・a.range を turnTrims の分狭める。範囲が残らなければ真ん中の 1 点。
    // 線では、両端を段差の途中でない点にする
    Stage.prototype.walkSpan = function (a, dir) {
        var z = a.zone;
        var lo;
        var hi;
        var fw;
        var up;
        if (z.line) {
            var rg = a.range || [0, z.line.pts.length - 1];
            lo = rg[0];
            hi = rg[1];
            fw = z.line.fwd[clamp(a.i, 0, z.line.pts.length - 1)];
            up = z.line.up[clamp(a.i, 0, z.line.pts.length - 1)];
        } else {
            var lim = a.lim || this.limits(a, z);
            lo = lim.x0;
            hi = lim.x1;
            fw = [1, 0];
            up = [0, -1];
        }
        var t = turnTrims(a.sp, a.d, a.motion, z, fw, up)[dir > 0 ? 0 : 1];
        var a0 = Math.ceil(lo + t[0]);
        var a1 = Math.floor(hi - t[1]);
        if (a0 > a1) a0 = a1 = Math.round((lo + hi) / 2);
        return z.line ? [offStep(z.line, a0, a0, a1), offStep(z.line, a1, a0, a1)] : [a0, a1];
    };
    // 今の姿勢とアニメから描く向きを決定する。止まったガは背面、飛ぶガは横のように、アニメごとに見る向きが違う種がある
    Stage.prototype.orient = function (a) {
        // 毎刻み呼ぶので、姿勢とアニメと区画が前と同じなら計算し直さない
        var c = a.oc;
        if (c && a.o && c[0] === a.f[0] && c[1] === a.f[1] && c[2] === a.u[0] && c[3] === a.u[1] && c[4] === a.anim && c[5] === a.zone) return a.o;
        var o = gripOn(a.sp, a.d, a.motion, a.zone, a.u, orientation(a.sp, a.f, a.u, facingOf(a.sp, a.anim), a.anim, walksOn(a.motion)));
        if (o.ok || !a.o) {
            a.o = o;
            a.dm = oriented(a.sp, o);
        }
        a.oc = [a.f[0], a.f[1], a.u[0], a.u[1], a.anim, a.zone];
        return a.o;
    };
    // 接地点が (x, y) のときの絵の矩形 [x0, y0, x1, y1]。ドットで、右と下は含まない
    Stage.prototype.boxAt = function (a, x, y) {
        var dm = a.dm || oriented(a.sp, a.o || orientation(a.sp, a.f, a.u, null, null));
        var x0 = x - dm.ax;
        var y0 = y - dm.ay;
        return [x0, y0, x0 + dm.ow, y0 + dm.oh];
    };
    // 止まった飛ぶものを、区画の face が示す側へ向ける。face のない区画・縦の線・背面の絵では何もしない
    Stage.prototype.faceZone = function (a) {
        var z = a.zone;
        if (!z || !z.face || !a.motion.fly || !a.perched) return false;
        if (a.o && a.o.top) return false;
        if (z.line) {
            var fw = z.line.fwd[clamp(a.i, 0, z.line.pts.length - 1)];
            if (fw[0] === 0) return false;
            if (a.f[0] === z.face) return false;
            if (!this.facePath(a, fw[0] === z.face ? 1 : -1)) return false;
        } else {
            if (a.f[0] === z.face) return false;
            if (!this.faceArea(a, z.face)) return false;
        }
        this.orient(a);
        return true;
    };

    // 生き物の位置を変える前に、画面の外にいる状態と消えている途中の状態を解除し、今の区切りと計画を捨てる
    Stage.prototype.resetMotion = function (a) {
        if (a.away) this.setAway(a, false);
        if (a.faded) this.reveal(a);
        a.ease = null;
        a.seg = null;
        a.plan = [];
        a.hopping = false;
    };
    // 生き物を区画 z に配置する。線と地面と水では、乱数で接地点を選択する。空では avoid の矩形に絵が掛からない点を選択する
    Stage.prototype.placeIn = function (a, z) {
        this.resetMotion(a);
        a.zone = z;
        a.perched = !(a.motion.fly && z.kind === 'air');
        var rand = this.rand;
        if (z.line) {
            a.lane = between(rand, [0, z.line.lanes - 1]);
            a.range = this.pathRange(a, z, a.lane) || this.pathRange(a, z, 0) || [0, z.line.pts.length - 1];
            // 絵は向きで変わるので、向きを先に決定する
            a.i = Math.round((a.range[0] + a.range[1]) / 2);
            var dirs = this.moveDirs(a, false);
            if (!dirs.length) dirs = this.pathDirs(a);
            var fw = z.line.fwd[a.i];
            // 幹などの縦の線では頭を上に向けて止まるものが多いので、上向きを先に試す
            var upFirst = fw[1] !== 0 ? (fw[1] < 0 ? 1 : -1) : 0;
            var dir = upFirst && dirs.indexOf(upFirst) >= 0 && rand() < 0.7 ? upFirst : dirs[Math.floor(rand() * dirs.length)] || 1;
            if (!this.facePath(a, dir)) this.facePath(a, -dir);
            // 歩くものは最初に振り向いたときに体が飛ばないように、その向きで歩く範囲 walkSpan の中に配置する
            var rg = a.motion.fly ? a.range : this.walkSpan(a, a.dir);
            a.i = offStep(z.line, between(rand, rg), rg[0], rg[1]);
            var p = pathPos(z, a.i, a.lane);
            a.x = p[0];
            a.y = p[1];
            // 曲がった線は点ごとに向きが違うので、配置した点でもう一度向きを決定する
            if (!this.facePath(a, a.dir)) this.facePath(a, -a.dir);
        } else {
            var adirs = this.moveDirs(a, false);
            if (!adirs.length) adirs = this.areaDirs(a);
            this.faceArea(a, adirs[Math.floor(rand() * adirs.length)] || 1);
            a.lim = this.limits(a, z);
            if (z.kind === 'air') {
                // 空では avoid の矩形を避けて、区画の中ほどから選択する。PLACE_TRIES 回引いてもなければ最後の候補
                var c = this.airCand(a, z, a.lim);
                for (var k = 1; k < PLACE_TRIES && c.bad; k++) c = this.airCand(a, z, a.lim);
                a.x = c.x;
                a.y = c.y;
            } else {
                // 地面と水面を歩くものは、その向きで歩く範囲 walkSpan の中に配置する
                var xr = !a.motion.fly && z.kind !== 'water' ? this.walkSpan(a, a.dir) : [a.lim.x0, a.lim.x1];
                a.x = between(rand, xr);
                // tempo が bottom の底にいる魚は、水の区画では最下行に配置する
                a.y = a.motion.bottom && z.kind === 'water' ? a.lim.y1 : between(rand, [a.lim.y0, a.lim.y1]);
            }
        }
        this.orient(a);
        // 止まった姿で生まれる飛ぶものは、区画の face が示す側を向く
        if (a.motion.fly && a.perched) this.faceZone(a);
    };
    // 空の区画 z で、接地点の候補を返す。lim は limits(a, z) の値。区画の角に寄りすぎないように、縁から幅と高さの 15% を除いた中ほどから取り、
    // 範囲が狭いときは全体から取る。avoid の矩形に絵が重なる点は、bad として後回しにする
    Stage.prototype.airCand = function (a, z, lim) {
        var rand = this.rand;
        var w = lim.x1 - lim.x0;
        var h = lim.y1 - lim.y0;
        var ix = w >= 24 ? Math.round(w * 0.15) : 0;
        var iy = h >= 16 ? Math.round(h * 0.15) : 0;
        var x = between(rand, [lim.x0 + ix, lim.x1 - ix]);
        var y = between(rand, [lim.y0 + iy, lim.y1 - iy]);
        return { x: x, y: y, bad: this.airBad(a, z, x, y) };
    };
    // 空の点 (x, y) が行き先と配置する位置に向かないか。区画の avoid の矩形に絵が掛かるなら向かない。avoid は、field_plan.js が
    // 生き物の範囲ごとに渡す。空の区画は飛ぶ種が共有するので、矩形の key が自分の範囲は避けない
    Stage.prototype.airBad = function (a, z, x, y) {
        if (!z.avoid || !z.avoid.length) return false;
        var b = this.boxAt(a, x, y);
        for (var k = 0; k < z.avoid.length; k++) if (z.avoid[k].key !== a.d.key && overlap(b, z.avoid[k]) > 0) return true;
        return false;
    };
    // 飛ぶもの a のほかの生き物について、区画の body にある体の矩形 [x0, y0, x1, y1] を返す。a が止まる区画は除く。
    // hard なら、移動しない体の矩形のみを 2 ドット広げて返す。飛ぶ道は detour でこれを上か下へ回り込む
    Stage.prototype.bodiesFor = function (a, hard) {
        var out = [];
        this.zones.forEach(function (z) {
            if (!z.body || (hard && !z.hard) || a.restZones.indexOf(z) >= 0) return;
            out.push(hard ? [z.body[0] - 2, z.body[1] - 2, z.body[2] + 2, z.body[3] + 2] : z.body);
        });
        return out;
    };
    // 飛ぶ姿の体が接地点から広がるドット数 {l, t, r, b}。左右どちらの向きでも収まるサイズにする
    Stage.prototype.flyExt = function (a) {
        var sp = a.sp;
        if (sp.cache.flyExt) return sp.cache.flyExt;
        var name = resolveAnim(sp, 'move');
        var e = { l: 0, t: 0, r: 0, b: 0 };
        [1, -1].forEach(function (d) {
            var o = orientation(sp, [d, 0], [0, -1], facingOf(sp, name), name);
            if (!o.ok) return;
            var dm = oriented(sp, o);
            var ob = opaqueBox(sp, o, name, 0) || { x0: 0, y0: 0, x1: dm.ow, y1: dm.oh };
            e.l = Math.max(e.l, dm.ax - ob.x0);
            e.r = Math.max(e.r, ob.x1 - dm.ax);
            e.t = Math.max(e.t, dm.ay - ob.y0);
            e.b = Math.max(e.b, ob.y1 - dm.ay);
        });
        sp.cache.flyExt = e;
        return e;
    };
    // 飛ぶ道の曲がり角 [[x, y], ...] を返す。まっすぐ飛ぶと移動しない体に掛かるなら回り込む角を 2 個、high の道が
    // ほかの生き物の範囲を低く横切るなら、空の区画で上半分の高さへ上がる角を 2 個返す。なければ []
    Stage.prototype.detour = function (a, x0, y0, x1, y1, high) {
        var hard = this.bodiesFor(a, true);
        var low = high ? this.bodiesFor(a, false) : [];
        if (!hard.length && !low.length) return [];
        var e = this.flyExt(a);
        var hit = function (rects, xa, ya, xb, yb) {
            var n = Math.max(1, Math.ceil(Math.max(Math.abs(xb - xa), Math.abs(yb - ya)) / 2));
            for (var k = 1; k < n; k++) {
                var x = Math.round(xa + ((xb - xa) * k) / n);
                var y = Math.round(ya + ((yb - ya) * k) / n);
                var br = [x - e.l, y - e.t, x + e.r, y + e.b];
                for (var j = 0; j < rects.length; j++) if (overlap(br, rects[j]) > 0) return rects[j];
            }
            return null;
        };
        // 角の高さは、空の区画で接地点が移動できる範囲にする
        var za = airOf(a);
        if (!za) return [];
        var lim = this.limits(a, za);
        var dir = x1 >= x0 ? 1 : -1;
        var h = hard.length ? hit(hard, x0, y0, x1, y1) : null;
        if (h) {
            var xa = dir > 0 ? h[0] - e.r - 2 : h[2] + e.l + 2;
            var xb = dir > 0 ? h[2] + e.l + 2 : h[0] - e.r - 2;
            var ys = [h[1] - e.b - 1, h[3] + e.t + 1];
            for (var q = 0; q < ys.length; q++) {
                var yy = ys[q];
                if (yy < lim.y0 || yy > lim.y1) continue;
                var wp = [
                    [clamp(xa, lim.x0, lim.x1), yy],
                    [clamp(xb, lim.x0, lim.x1), yy],
                ];
                if (!hit(hard, x0, y0, wp[0][0], wp[0][1]) && !hit(hard, wp[0][0], wp[0][1], wp[1][0], wp[1][1]) && !hit(hard, wp[1][0], wp[1][1], x1, y1)) return wp;
            }
        }
        if (low.length && Math.abs(x1 - x0) >= 16 && hit(low, x0, y0, x1, y1)) {
            var top = lim.y0;
            var mid = Math.round((lim.y0 + lim.y1) / 2);
            var yh = between(this.rand, [top, Math.max(top, mid)]);
            if (yh < Math.min(y0, y1) - 3) {
                var dx = x1 - x0;
                return [
                    [Math.round(x0 + dx * 0.25), yh],
                    [Math.round(x0 + dx * 0.75), yh],
                ];
            }
        }
        return [];
    };


    // ---- 動きの組み立て ----
    // 1 匹は区切り segment の列を順にこなす。wait はその場で n 刻み待ち、route は点の列をたどる。
    // zone は区画を乗り換え、fade は消えるか現れる。warp は見えない間に移る。
    // route の mode のうち、clock は every 刻みに 1 点、anim はフレームが変わるたびに dx 点進む。
    // phase は 1 刻みに 1 点進み、dx のない跳躍に使用する

    function wait(n, anim) {
        return { t: 'wait', n: Math.max(1, n | 0), anim: anim || 'idle' };
    }
    function route(build) {
        return { t: 'route', build: build };
    }
    function instant(t, fn) {
        return { t: t, fn: fn };
    }
    // n 刻みで消える・現れる
    function fade(out, n) {
        return { t: 'fade', out: out, n: n };
    }
    // 接地点が世界の外にあるときのみ隠れ、span の刻み待ってから区切り back で戻る。世界の中にあれば、そのまま続ける
    function exitThenReturn(span, back) {
        return instant('zone', function (st, b) {
            if (b.x >= 0 && b.x < st.W) return;
            st.setAway(b, true);
            b.plan.unshift(wait(between(st.rand, span), 'idle'), back);
        });
    }

    Stage.prototype.gait = function (a, M) {
        var every = Math.max(1, between(this.rand, M.every || 2));
        var stride = Math.max(1, between(this.rand, M.stride || 1));
        var speed = a.speedK;
        if (speed !== 1) {
            var rate = (stride / every) * speed;
            if (rate >= 1) {
                stride = Math.min(4, Math.round(rate));
                every = 1;
            } else {
                every = Math.max(1, Math.round(1 / rate));
                stride = 1;
            }
        }
        return { every: every, stride: stride, ease: M.ease || 0 };
    };
    // 道の進み方。アニメに dx があれば、足が地面をすべらないように 1 点ずつの道をフレームに合わせて進み、なければ間引いた道を MOTIONS の速さで進む。
    // motion に cycle がある陸貝などの這うものは、move の 1 周がその刻み数になるまでフレームを延ばす
    Stage.prototype.routeOf = function (a, pts, animWant, g, face) {
        var name = this.animFor(a, animWant);
        var an = a.sp.sets.main[name];
        if (an && an.dx) {
            var r = { pts: pts, mode: 'anim', anim: animWant, face: face };
            var M = a.motion;
            if (M.cycle && name === this.animFor(a, 'move') && an.cycle < M.cycle[0]) r.tempo = between(this.rand, M.cycle) / an.cycle;
            return r;
        }
        return { pts: g.ease ? ramp(pts, g.stride, g.ease) : thin(pts, g.stride), mode: 'clock', every: g.every, anim: animWant, face: face };
    };

    // 次に進む向きを試す順 [先, 後]。今の向き base を先にし、turn の割合で逆を先にする
    Stage.prototype.dirOrder = function (a, base, turn) {
        var pref = base || 1;
        var keep = 1 - (turn == null ? 0.3 : turn);
        return this.rand() < keep ? [pref, -pref] : [-pref, pref];
    };
    // 地面や線の上を dist ドット歩く道。逆へ進むときは、先に turnTo で振り向いてから道を生成する。
    // to は、カニが石の陰へ寄るときなどの行き先の x
    Stage.prototype.walkRoute = function (a, dist, g, sideways, animWant, to) {
        var rand = this.rand;
        var order = this.dirOrder(a, sideways ? a.last : a.dir, a.motion.turn);
        var z = a.zone;
        var face = sideways ? 'keep' : 'travel';
        var k;
        var dirs = this.moveDirs(a, sideways);
        var self = this;
        // 逆へ進む前に振り向く。振り向けないときは false
        var turn = function (d) {
            return sideways || d === a.dir || self.turnTo(a, d);
        };
        if (to != null && !z.line) {
            var lim0 = a.lim || this.limits(a, z);
            var tx0 = clamp(Math.round(to), lim0.x0, lim0.x1);
            var td = tx0 > a.x ? 1 : -1;
            if (Math.abs(tx0 - a.x) >= 2 && dirs.indexOf(td) >= 0 && turn(td)) {
                tx0 = clamp(Math.round(to), lim0.x0, lim0.x1);
                if (Math.abs(tx0 - a.x) >= 2) return this.routeOf(a, line(a.x, a.y, tx0, a.y, 1), animWant || 'move', g, face);
            }
        }
        // 向き d で歩ける範囲。横歩きは向きが変わらないので、どちらの向きでも収まる範囲にする。ほかは体の中心で見た範囲 walkSpan
        var span = function (d) {
            if (!sideways) return self.walkSpan(a, d);
            if (z.line) return a.range;
            var lm = a.lim || self.limits(a, z);
            return [lm.x0, lm.x1];
        };
        // 向き d で進む先。線では段差の途中でない点にする。進めるのが 3 ドット未満なら null
        var goal = function (d) {
            var s = span(d);
            var at = z.line ? a.i : a.x;
            var near = Math.min(3, dist);
            var end = clamp(at + d * dist, s[0], s[1]);
            if (z.line) end = d > 0 ? offStep(z.line, end, Math.max(s[0], at + near), s[1]) : offStep(z.line, end, s[0], Math.min(s[1], at - near));
            return (end - at) * d < near ? null : end;
        };
        // 逆の向きは振り向いた後の所で見る。今の所で見ると、歩く範囲が狭いときに端から戻れない
        var open = function (d) {
            var end = sideways || d === a.dir ? goal(d) : self.afterTurn(a, d, goal.bind(null, d));
            return end != null;
        };
        if (z.line) {
            for (k = 0; k < 2; k++) {
                var dir = order[k];
                if (dirs.indexOf(dir) < 0 || !open(dir) || !turn(dir)) continue;
                var ti = goal(dir);
                var pts = [];
                for (var i = a.i; dir > 0 ? i <= ti : i >= ti; i += dir) {
                    var p = pathPos(z, i, a.lane);
                    pts.push([p[0], p[1], i]);
                }
                return this.routeOf(a, pts, animWant || 'move', g, face);
            }
            return null;
        }
        for (k = 0; k < 2; k++) {
            var d2 = order[k];
            if (dirs.indexOf(d2) < 0 || !open(d2) || !turn(d2)) continue;
            var lim = a.lim || this.limits(a, z);
            var tx = goal(d2);
            var ty = clamp(a.y, lim.y0, lim.y1);
            if (lim.y1 > lim.y0 && rand() < 0.35) ty = between(rand, [lim.y0, lim.y1]);
            return this.routeOf(a, line(a.x, a.y, tx, ty, 1), animWant || 'move', g, face);
        }
        return null;
    };
    // 進めなかったときは、少し待つ
    Stage.prototype.stuck = function (a) {
        a.plan = [wait(between(this.rand, [15, 45]), 'idle')].concat(a.plan);
        return null;
    };

    // 長さ L の跳躍 P で、1 刻みに横へ進むドット数
    function hopSpeed(P, L) {
        var speeds = Array.isArray(P.speed) ? P.speed : [P.speed || 1, P.speed || 1];
        return Math.max(1, L >= (P.long || 12) ? speeds[1] : speeds[0]);
    }
    // 向き dir へ L ドット跳ぶ先 {x, y, i, d}。d は実際の距離で、区画の端で縮む。1 刻みにちょうど v ドット進むように、3 * v 以上なら
    // v の倍数に切り捨てる。線では min 以上の距離で、段差の途中でない点にする。v の倍数になければ、ほかの距離から選択する
    Stage.prototype.hopTarget = function (a, dir, L, v, min) {
        var z = a.zone;
        // 跳ぶ先は、着いた所で振り向いても体の中心が移動しない、その向きで歩く範囲 walkSpan の中
        var ws = this.walkSpan(a, dir);
        var at = z.line ? a.i : a.x;
        var lo = dir > 0 ? ws[0] - at : at - ws[1];
        var hi = dir > 0 ? ws[1] - at : at - ws[0];
        var cut = function (d) {
            return d >= 3 * v ? d - (d % v) : d;
        };
        var d = cut(Math.max(0, clamp(L, lo, hi)));
        if (z.line) {
            lo = Math.max(lo, min);
            var foot = function (k) {
                return !z.line.step[at + dir * k];
            };
            d = nearest(d, lo, hi, function (k) {
                return cut(k) === k && foot(k);
            });
            if (!foot(d)) d = nearest(d, lo, hi, foot);
            var p = pathPos(z, at + dir * d, a.lane);
            return { x: p[0], y: p[1], i: at + dir * d, d: d };
        }
        var lim = a.lim || this.limits(a, z);
        var ty = clamp(a.y, lim.y0, lim.y1);
        if (lim.y1 > lim.y0 && this.rand() < 0.4) ty = between(this.rand, [lim.y0, lim.y1]);
        return { x: at + dir * d, y: ty, i: -1, d: d };
    };
    // 向き dir へ跳べる先。距離 L から min 倍まで縮めて、範囲の中に着地できる所を探し、なければ null
    Stage.prototype.hopRoom = function (a, dir, L, P) {
        if (this.moveDirs(a, false).indexOf(dir) < 0) return null;
        // 反対の向きは、振り向いた後の所と姿で見る
        if (dir !== (a.dir || 1) && !a.turnProbe) return this.afterTurn(a, dir, this.hopRoom.bind(this, a, dir, L, P));
        var minD = Math.max(2, Math.ceil(L * (P.min == null ? 0.4 : P.min)));
        var step = Math.max(1, Math.round(L / 4));
        for (var Lk = L; Lk >= minD; Lk -= step) {
            var t0 = this.hopTarget(a, dir, Lk, hopSpeed(P, L), minD);
            if (t0.d >= minD) return t0;
        }
        return null;
    };
    // カエルとウサギが跳ぶ先 {pick, dir}。向いている方へのみ跳ぶ。跳べなければ、座る区切りを a.plan に設定して DEFER を返す。
    // 反対に跳ぶ余地があれば、振り向いてから座る。振り向いた直後に跳ばないのは、両側をふさがれたカエルが同じ所を行き来しないため
    Stage.prototype.aheadTarget = function (a, P, L) {
        var dir = a.dir || 1;
        var pick = this.hopRoom(a, dir, L, P);
        if (!pick) {
            // 振り向けるなら turnSit、振り向けなければ rest の長さ座る。座り続けた時間の上限は planHop が見る
            var turnable = !!this.hopRoom(a, -dir, L, P);
            var left = P.sitCap > 0 && a.sitT != null ? P.sitCap * this.paceOf(a) - (this.ticks - a.sitT) : Infinity;
            var sit = wait(Math.min(this.dur(turnable ? P.turnSit || P.rest || [120, 420] : P.rest || [120, 420], a), Math.max(15, Math.round(left))), 'idle');
            a.plan = turnable
                ? [
                      instant('zone', function (st, b) {
                          st.turnTo(b, -dir);
                      }),
                      sit,
                  ]
                : [sit];
            return DEFER;
        }
        a.sitT = this.ticks;
        return { pick: pick, dir: dir };
    };
    // 鳥が短い距離を跳ねる先 {pick, dir}。どちらの向きでもよく、跳べなければ距離を縮める。なければ null
    Stage.prototype.skipTarget = function (a, P, L) {
        var order = this.dirOrder(a, a.dir, P.turn);
        var dirs = this.moveDirs(a, false);
        for (var k = 0; k < 2; k++) {
            if (dirs.indexOf(order[k]) < 0) continue;
            for (var Lk = L; Lk >= 2; Lk -= Math.max(1, Math.round(L / 4))) {
                var t0 = this.hopTarget(a, order[k], Lk, hopSpeed(P, L), Math.min(2, L));
                if (t0.d < Math.min(2, L)) continue;
                return { pick: t0, dir: order[k] };
            }
        }
        return null;
    };
    // 止まり場か地上にいる a を、接地点 (x, y) に向き o で姿 name の fi 枚目に描いた体が、世界に収まるか
    Stage.prototype.bodyIn = function (a, o, name, fi, x, y) {
        var s = spansOf(a.sp, o, name, fi);
        var h = a.motion.fly ? liftFor(a.sp, o.top, a.zone, a.u) : 0;
        var left = x + a.u[0] * h - s.ax;
        var top = y + a.u[1] * h - s.ay;
        return !s.box || (left + s.box[0] >= 0 && top + s.box[1] >= 0 && left + s.box[2] < this.W && top + s.box[3] < this.H);
    };
    // 放物線で跳ぶ道。1 刻みに 1 点進む。その場でかがんで蹴り、空中は横に等速で進み、着地の姿で終える。フレームは arcFrame が決定する。
    // 線の上では線に沿って進む。体が世界の外に出るなら、収まる高さまで低く跳ぶ
    Stage.prototype.hopRoute = function (a, P, animWant) {
        var rand = this.rand;
        var name = resolveAnim(a.sp, animWant);
        var an = a.sp.sets.main[name];
        var L = an && an.dx ? sum(an.dx) : between(rand, P.len || [6, 12]);
        var Hh = animHeight(a.sp, animWant);
        if (!(Hh > 0)) Hh = between(rand, P.height || [3, 6]);
        var v = hopSpeed(P, L);
        var z = a.zone;
        var target = a.motion.hopper ? this.aheadTarget(a, P, L) : this.skipTarget(a, P, L);
        if (!target || target === DEFER) return target;
        var pick = target.pick;
        var dir = target.dir;
        if (z.line) this.facePath(a, dir);
        else this.faceArea(a, dir);
        var D = pick.d;
        // 横は 1 刻みに v ドット進む
        var T = D >= 3 * v ? Math.ceil(D / v) : Math.max(3, Math.round(D / v));
        // 短い距離を跳ねるときに高く跳び上がらないように、高さは跳ぶ距離に合わせて低くする
        var H = Math.max(1, Math.min(Math.round((Hh * Math.min(D, L)) / Math.max(1, L)), Math.floor(D / 2) + 1));
        var C = between(rand, P.crouch || [2, 4]);
        var K = between(rand, P.settle || [2, 3]);
        var start = [a.x, a.y, z.line ? a.i : -1];
        var pts = [start];
        var c;
        for (c = 0; c < C + 2; c++) pts.push(start);
        var up = z.line ? z.line.up[a.i] : [0, -1];
        // 高さ h で跳ぶ間の点
        var arcOf = function (h) {
            var out = [];
            for (var t = 1; t <= T; t++) {
                var lift = Math.round(4 * h * (t / T) * (1 - t / T));
                if (z.line) {
                    var ii = Math.round(a.i + ((pick.i - a.i) * t) / T);
                    var q = pathPos(z, ii, a.lane);
                    out.push([q[0] + up[0] * lift, q[1] + up[1] * lift, ii]);
                } else {
                    out.push([Math.round(a.x + ((pick.x - a.x) * t) / T), Math.round(a.y + ((pick.y - a.y) * t) / T) - lift, -1]);
                }
            }
            return out;
        };
        var self = this;
        var way = { c: C, t: T, k: K };
        var o = gripOn(a.sp, a.d, a.motion, z, a.u, orientation(a.sp, a.f, a.u, facingOf(a.sp, name), name, walksOn(a.motion)));
        var n = animIn(a.sp, o, name).frames.length;
        var inside = function (p, j) {
            return self.bodyIn(a, o, name, arcFrame(way, pts.length + j, n), p[0], p[1]);
        };
        var arc = arcOf(H);
        while (H > 0 && !arc.every(inside)) arc = arcOf(--H);
        pts = pts.concat(arc);
        var end = pts[pts.length - 1];
        for (c = 0; c < K; c++) pts.push(end);
        return { pts: pts, mode: 'arc', anim: animWant, face: 'travel', arc: way };
    };

    // 空の区画で飛ぶ先の点。今の所から近すぎない点を選択し、motion に reach があれば reach ドット以内から選択する。
    // 区画の avoid に絵が掛かる点は後回しにする
    Stage.prototype.airPoint = function (a) {
        var zs = a.airZones;
        if (!zs.length) return null;
        var M = a.motion;
        if (M.reach) {
            var cur = zs.indexOf(a.zone) >= 0 ? a.zone : null;
            if (!cur) {
                var bd = Infinity;
                zs.forEach(function (z) {
                    var dd = centerDist(z, a.x, a.y);
                    if (dd < bd) {
                        bd = dd;
                        cur = z;
                    }
                });
            }
            var lim0 = this.limits(a, cur);
            var r = between(this.rand, M.reach);
            var near = null;
            var parts = weavesOn(a.sp, M) ? this.airParts(a, cur, r) : null;
            for (var m = 0; m < 6; m++) {
                var part = parts ? pickWeighted(this.rand, parts, partArea, parts[0]) : null;
                var zn = part ? part.zone : cur;
                var nx = part ? between(this.rand, [part.x0, part.x1]) : clamp(a.x + between(this.rand, [-r, r]), lim0.x0, lim0.x1);
                var ny = part ? between(this.rand, [part.y0, part.y1]) : clamp(a.y + between(this.rand, [-Math.ceil(r / 2), Math.ceil(r / 2)]), lim0.y0, lim0.y1);
                var nd = Math.abs(nx - a.x) + Math.abs(ny - a.y);
                var nb = this.airBad(a, zn, nx, ny);
                var ns = Math.min(nd, r) - (nb ? BAD_PENALTY : 0);
                if (!near || ns > near.sc) near = { zone: zn, x: nx, y: ny, dd: nd, sc: ns, bad: nb };
                if (!nb && nd >= Math.max(3, r / 2)) break;
            }
            // 蛇行して飛ぶ種と、reach の上限が FLY_MIN 以下の種は、reach 以内の点がどれも avoid に掛かるなら、区画の中ほどにある点からも選択する。
            // 飛び立った所の横にほかの生き物の範囲があると、reach 以内で移るのみでは離れられないため。
            // 近すぎる点は選択しない。狭い空で 1〜4 ドットを行き来し続けないように
            var rmax = Array.isArray(M.reach) ? Math.max(M.reach[0], M.reach[1]) : M.reach;
            for (var m2 = 0; m2 < 6 && near.bad && (parts || rmax <= FLY_MIN); m2++) {
                var c2 = this.airCand(a, cur, lim0);
                var d2 = Math.abs(c2.x - a.x) + Math.abs(c2.y - a.y);
                if (c2.bad || d2 < Math.max(3, r / 2)) continue;
                near = { zone: cur, x: c2.x, y: c2.y, dd: d2, sc: Math.min(d2, r), bad: false };
            }
            return near;
        }
        var z = pickWeighted(
            this.rand,
            zs,
            function (q) {
                return q.w * q.h;
            },
            zs[0],
        );
        var lim = this.limits(a, z);
        var best = null;
        // airCand が返す区画の中ほどの 6 つの候補のうち、今の所から FLY_MIN ドット以上離れた点。avoid に掛かる点は後回しにする
        for (var n = 0; n < 6; n++) {
            var c = this.airCand(a, z, lim);
            var dd = Math.abs(c.x - a.x) + Math.abs(c.y - a.y);
            var sc = (dd >= FLY_MIN ? 0 : dd - 40) - (c.bad ? BAD_PENALTY : 0) + this.rand() * 4;
            if (!best || sc > best.sc) best = { zone: z, x: c.x, y: c.y, dd: dd, sc: sc };
        }
        return best;
    };
    // 蛇行して飛ぶ a が、今の所から横に r ドット、縦にその半分までで届く範囲を、使用する空の区画ごとに返す。範囲の縁に沿って飛ぶと
    // 片側にしかずれないので、airPoint は縁に寄せずに範囲の中から選択する。どの区画にも届かなければ、いちばん近い区画 cur の全体
    Stage.prototype.airParts = function (a, cur, r) {
        var self = this;
        var h = Math.ceil(r / 2);
        var out = a.airZones
            .map(function (z) {
                var l = self.limits(a, z);
                return { zone: z, x0: Math.max(l.x0, a.x - r), x1: Math.min(l.x1, a.x + r), y0: Math.max(l.y0, a.y - h), y1: Math.min(l.y1, a.y + h) };
            })
            .filter(function (q) {
                return q.x1 >= q.x0 && q.y1 >= q.y0;
            });
        if (out.length) return out;
        var lim = this.limits(a, cur);
        return [{ zone: cur, x0: lim.x0, x1: lim.x1, y0: lim.y0, y1: lim.y1 }];
    };
    function partArea(q) {
        return (q.x1 - q.x0 + 1) * (q.y1 - q.y0 + 1);
    }
    // 止まる先の点。motion の prefer を重みにして区画を選択し、tries か所まで候補を引く。minDist より近い点は選択せず、
    // motion の home があれば飛び立った所の近くを先に探す。見つからなければ null で、止まらずに飛び続ける
    Stage.prototype.restPoint = function (a, tries, minDist, noHome) {
        var zs = a.restZones;
        if (!zs.length) return null;
        tries = tries > 0 ? tries : 6;
        var M = a.motion;
        var pref = M.prefer || {};
        var rand = this.rand;
        var home = !noHome && M.home > 0 && a.perchFrom && zs.indexOf(a.perchFrom.zone) >= 0 ? a.perchFrom : null;
        var weight = function (z) {
            var w = 0;
            z.habitats.forEach(function (h) {
                if (pref[h] > w) w = pref[h];
            });
            return w > 0 ? w : 1;
        };
        for (var n = 0; n < tries; n++) {
            var z = pickWeighted(rand, zs, weight, zs[zs.length - 1]);
            if (home) z = home.zone;
            var t;
            if (z.line) {
                var lane = between(rand, [0, z.line.lanes - 1]);
                var range = this.pathRange(a, z, lane) || this.pathRange(a, z, 0);
                if (!range) continue;
                var i = home ? clamp(home.i + between(rand, [-M.home, M.home]), range[0], range[1]) : between(rand, range);
                i = offStep(z.line, i, range[0], range[1]);
                var p = pathPos(z, i, lane);
                t = { zone: z, x: p[0], y: p[1], i: i, lane: lane, range: range };
            } else {
                var lim = this.limits(a, z);
                var tx = home ? clamp(home.x + between(rand, [-M.home, M.home]), lim.x0, lim.x1) : between(rand, [lim.x0, lim.x1]);
                t = { zone: z, x: tx, y: between(rand, [lim.y0, lim.y1]) };
            }
            // 止まって待つ鳥が同じ所へ低い弧で跳ねないように、今の所から minDist ドット以内の点には止まらない
            if (minDist > 0 && Math.abs(t.x - a.x) + Math.abs(t.y - a.y) < minDist) continue;
            // tempo percher の home で近くへ戻るときは、飛び立った所から home ドット以内を先に探す
            if (home && Math.abs(t.x - home.x) + Math.abs(t.y - home.y) > M.home) continue;
            return t;
        }
        return home ? this.restPoint(a, tries, minDist, true) : null;
    };
    // 止まる点 t から、線上の番号と列と範囲を受け取る。縦の線では頭を上に、横の線では今と同じ向きにして止まる
    Stage.prototype.perchOnLine = function (a, t) {
        a.i = t.i;
        a.lane = t.lane;
        a.range = t.range;
        var fw = t.zone.line.fwd[a.i];
        var dirs = this.moveDirs(a, false);
        if (!dirs.length) dirs = this.pathDirs(a);
        var want = fw[1] !== 0 ? (fw[1] < 0 ? 1 : -1) : fw[0] === a.f[0] ? 1 : -1;
        var dir = dirs.indexOf(want) >= 0 ? want : dirs[0] || 1;
        if (!this.facePath(a, dir)) this.facePath(a, -dir);
    };
    // 飛ぶものを restPoint が返した止まる所の点 t に、飛ばずにすぐ配置する。
    // 動きを減らす設定のときと、重なりを避けて生き物の位置を変えるときに使用する
    Stage.prototype.perchAt = function (a, t) {
        this.resetMotion(a);
        a.zone = t.zone;
        a.perched = true;
        a.x = t.x;
        a.y = t.y;
        if (t.zone.line) {
            this.perchOnLine(a, t);
        } else {
            if (a.f[0] === 0) this.faceArea(a, a.dir || 1) || this.faceArea(a, -(a.dir || 1));
            a.lim = this.limits(a, t.zone);
        }
        this.orient(a);
        this.faceZone(a);
    };
    // 飛ぶ道。free でなければ点を世界の中に収め、移動しない体を detour で回り込む。box は道の高さを収める範囲。
    // ends は背面の飛ぶ姿がある種で使用し、飛び立ってから head 歩と降りる前の tail 歩を止まった姿で描く。背面の飛ぶ姿は、
    // 止まり場の高さに入らないため。opt.high なら、detour で地上のものを低く横切らない
    Stage.prototype.flightRoute = function (a, tx, ty, free, box, ends, opt) {
        var M = a.motion;
        var g = this.gait(a, M);
        var sp = a.sp;
        var via = free ? [] : this.detour(a, a.x, a.y, tx, ty, !!(opt && opt.high));
        var top = isTop(facingOf(sp, resolveAnim(sp, 'move')));
        var weave = weavesOn(sp, M);
        // 止まった姿で描く歩。背面の飛ぶ姿で、止まった姿が横向きの種のみ
        var perchEnds = ends && top && !isTop(facingOf(sp, resolveAnim(sp, 'idle'))) ? ends : null;
        var head = perchEnds ? perchEnds.head || 0 : 0;
        var tail = perchEnds ? perchEnds.tail || 0 : 0;
        var pts = weave
            ? this.weavePath(a, tx, ty, via, head, tail)
            : M.fly === 'wave'
              ? this.wavePath(a, tx, ty, via)
              : M.fly === 'arc'
                ? this.arcPath(a, tx, ty, via)
                : polyPath(a.x, a.y, via, tx, ty);
        pts = this.clampPath(a, pts, free, box, head, tail);
        // 蛇行する道は左右へ行き来するので、行き先の側を向いたまま進む。止まった姿で描く歩の間に振り向かないようにするため
        if (weave && tx !== a.x) this.faceArea(a, tx > a.x ? 1 : -1);
        var glideFrom = M.fly === 'arc' && hasAnim(sp, 'glide') ? glideStart(pts, g) : -1;
        var r = this.routeOf(a, pts, 'move', g, weave ? 'keep' : 'travel');
        if (glideFrom >= 0) {
            r.anim2 = 'glide';
            r.from2 = r.mode === 'clock' ? Math.ceil(glideFrom / Math.max(1, g.stride)) : glideFrom;
        }
        if (head || tail) r.ends = { head: Math.min(head, r.pts.length - 1), tail: tail, anim: 'idle' };
        return r;
    };
    // 横から描いた姿でひらひら飛ぶ道: 曲がり角 via を通る折れ線を、wave の振れ幅と period の周期で上下に揺らす。両端では揺らさない
    Stage.prototype.wavePath = function (a, tx, ty, via) {
        var M = a.motion;
        var rand = this.rand;
        var mv = a.sp.sets.main[resolveAnim(a.sp, 'move')];
        var base = polyPath(a.x, a.y, via, tx, ty);
        // アニメの dy に上下の揺れがあるなら、二重にならないように道は揺らさない
        var amp = mv && mv.dy ? 0 : between(rand, M.wave);
        var period = Math.max(4, between(rand, M.period));
        var ph = rand() < 0.5 ? 0 : Math.PI;
        var n = base.length;
        // 1 歩で 2 ドット以上ずれると、ひらひらではなくがたついて見えるので、上下の揺れは 1 歩で 1 ドットまでにする
        var off = 0;
        return base.map(function (p, k) {
            var taper = Math.min(1, (n - 1 - k) / (period / 2), k / (period / 2));
            var want = Math.round(amp * Math.sin((2 * Math.PI * k) / period + ph) * taper);
            off += want > off ? 1 : want < off ? -1 : 0;
            if (k === n - 1) off = 0;
            return [p[0], p[1] + off, -1];
        });
    };
    // 背面から描いた姿で蛇行して飛ぶ道: 曲がり角 via を通る折れ線から、進む向きの左右へ交互にずらす。両端・曲がり角・止まった姿で
    // 描く head 歩と tail 歩ではずらさない
    Stage.prototype.weavePath = function (a, tx, ty, via, head, tail) {
        var wp = [[a.x, a.y]].concat(via, [[tx, ty]]);
        var pts = [];
        for (var w = 1; w < wp.length; w++) pts = pts.concat(this.weaveLeg(a, wp[w - 1], wp[w], w === 1 ? head : 0, w === wp.length - 1 ? tail : 0));
        // 点の間を 1 ドットずつの道で結び、直角に曲がる角を除く
        return polyPath(a.x, a.y, pts, tx, ty).reduce(function (out, p) {
            var q = out[out.length - 2];
            if (q && Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])) < 2) out.pop();
            out.push(p);
            return out;
        }, []);
    };
    // 点 p0 から p1 への蛇行する道を、まっすぐな道の 1 歩ごとの点で返す。左右が入れ替わる間隔は motion の bend、ずれの上限は weave。
    // p0 と p1 を角とする矩形の外では、使用する空の区画からはみ出す量をまっすぐな道より増やさない。まっすぐな道がほかの生き物の
    // 範囲に重ならない歩では、ずらしても重ねない
    Stage.prototype.weaveLeg = function (a, p0, p1, head, tail) {
        var M = a.motion;
        var rand = this.rand;
        var e = this.flyExt(a);
        var self = this;
        var lims = a.airZones.map(function (z) {
            return self.limits(a, z);
        });
        var rects = this.bodiesFor(a, true).concat(this.bodiesFor(a, false));
        var dx = p1[0] - p0[0];
        var dy = p1[1] - p0[1];
        var n = Math.max(Math.abs(dx), Math.abs(dy));
        var len = Math.sqrt(dx * dx + dy * dy) || 1;
        // まっすぐな道の k 歩目から、進む向きの右へ off ドットずらした点
        var at = function (k, off) {
            return [Math.round(p0[0] + (dx * k) / (n || 1) - (dy / len) * off), Math.round(p0[1] + (dy * k) / (n || 1) + (dx / len) * off)];
        };
        var hit = function (q) {
            var body = [q[0] - e.l, q[1] - e.t, q[0] + e.r, q[1] + e.b];
            return rects.reduce(function (s, r) {
                return s + overlap(body, r);
            }, 0);
        };
        var way = { x0: Math.min(p0[0], p1[0]), x1: Math.max(p0[0], p1[0]), y0: Math.min(p0[1], p1[1]), y1: Math.max(p0[1], p1[1]) };
        var out = function (q) {
            return lims.reduce(function (s, l) {
                return Math.min(s, pastRange(q, l));
            }, Infinity);
        };
        var most = between(rand, M.weave);
        // 左 (-1) と右 (1) へずらしてよいドット数を、歩ごとに求める。1 歩で 1 ドットまで変える
        var room = [-1, 1].map(function (s) {
            var row = [];
            var k;
            for (k = 0; k <= n; k++) {
                var b = at(k, 0);
                var h = hit(b);
                var m = 0;
                while (k > head && k < n - tail && m < most) {
                    var q = at(k, s * (m + 1));
                    if ((pastRange(q, way) && out(q) > out(b)) || hit(q) > h) break;
                    m++;
                }
                row.push(k ? Math.min(m, row[k - 1] + 1) : 0);
            }
            for (k = n - 1; k >= 0; k--) row[k] = Math.min(row[k], row[k + 1] + 1);
            return row;
        });
        var side = rand() < 0.5 ? 0 : 1;
        var off = 0;
        var from = 0;
        var to = 0;
        var k0 = 0;
        var k1 = 0;
        var pts = [];
        for (var k = 1; k <= n; k++) {
            if (k > k1) {
                k0 = k1;
                // 短い道でもまっすぐにならないように、初めは道の半分までに、余地の広い側へずらす
                k1 = Math.min(k0 + between(rand, M.bend), k0 ? n : Math.ceil(n / 2));
                if (k0 || room[side][k1] < room[1 - side][k1]) side = 1 - side;
                from = off;
                to = (side ? 1 : -1) * room[side][k1] * (0.4 + 0.6 * rand());
            }
            var want = from + ((to - from) * (1 - Math.cos((Math.PI * (k - k0)) / (k1 - k0)))) / 2;
            off = clamp(clamp(want, off - 1, off + 1), -room[0][k], room[1][k]);
            var p = pts[pts.length - 1] || p0;
            // 余地は 1 ドットごとに調べたので、その間の点のみがほかの生き物の範囲に重なるなら、調べた点にする
            var next = at(k, off);
            var whole = at(k, Math.round(off));
            if (hit(next) && !hit(whole)) next = whole;
            // 斜めの道では 1 歩で 2 ドット離れることがある。間の点は、ほかの生き物の範囲に重ならない側に加える
            if (Math.max(Math.abs(next[0] - p[0]), Math.abs(next[1] - p[1])) > 1) {
                var mids = [nextTo(p, next), nextTo(next, p)];
                pts.push(hit(mids[1]) < hit(mids[0]) ? mids[1] : mids[0]);
            }
            pts.push(next);
        }
        return pts;
    };
    // 点 q が、接地点の範囲 l からはみ出すドット数
    function pastRange(q, l) {
        return Math.max(l.x0 - q[0], 0, q[0] - l.x1) + Math.max(l.y0 - q[1], 0, q[1] - l.y1);
    }
    // 点 p から点 q へ、縦と横に 1 ドットまで進んだ点
    function nextTo(p, q) {
        return [clamp(q[0], p[0] - 1, p[0] + 1), clamp(q[1], p[1] - 1, p[1] + 1)];
    }
    // 弧を描いて飛ぶ道: 2 次の弧で、制御点を高い方の端より arc ドット上に配置する。回り込む角が弧より高ければ、さらに上げる
    Stage.prototype.arcPath = function (a, tx, ty, via) {
        var lift = between(this.rand, a.motion.arc);
        var mx = (a.x + tx) / 2;
        var my = Math.min(a.y, ty) - lift;
        // 回り込む角があれば弧の頂がいちばん高い角の高さに届くように制御点を上げる。2 次の弧なので、頂は約 (y0 + 2 my + y1) / 4
        if (via.length) {
            var vy = Math.min.apply(
                null,
                via.map(function (p) {
                    return p[1];
                }),
            );
            my = Math.min(my, Math.round((4 * vy - a.y - ty) / 2));
            lift = Math.max(lift, Math.min(a.y, ty) - my);
        }
        var len = Math.ceil(Math.abs(tx - a.x) + Math.abs(ty - a.y) + 2 * lift) + 1;
        var pts = [[a.x, a.y, -1]];
        for (var k = 1; k <= len; k++) {
            var t = k / len;
            var x = Math.round((1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * mx + t * t * tx);
            var y = Math.round((1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * my + t * t * ty);
            var last = pts[pts.length - 1];
            if (x !== last[0] || y !== last[1]) pts.push([x, y, -1]);
        }
        return pts;
    };
    // 飛ぶ道の点を、横向きの絵で世界の中に収める。free の道は収めない。止まった姿で描く初めの head 歩と終わりの tail 歩は、
    // 止まり場の近くなので収めない。box {y0, y1} があれば高さをその範囲に収める
    Stage.prototype.clampPath = function (a, pts, free, box, head, tail) {
        var sp = a.sp;
        var dm = oriented(sp, orientation(sp, [1, 0], [0, -1], facingOf(sp, resolveAnim(sp, 'move')), null));
        var x0 = Math.max(dm.ax, dm.ow - 1 - dm.ax);
        var x1 = this.W - 1 - x0;
        var y0 = dm.ay;
        var y1 = this.H - (dm.oh - dm.ay);
        if (!free) {
            var n0 = pts.length;
            pts = pts.map(function (p, idx) {
                if (idx <= head || idx >= n0 - 1 - tail) return p;
                return [clamp(p[0], x0, Math.max(x0, x1)), clamp(p[1], y0, Math.max(y0, y1)), -1];
            });
        }
        if (box) {
            pts = pts.map(function (p, idx) {
                if (idx === 0) return p;
                return [p[0], clamp(p[1], box.y0, Math.max(box.y0, box.y1)), -1];
            });
        }
        // 揺れと道の上下が相殺される所や世界の端に押し込んだ所で同じ点が続くと、その歩の間は静止して見えるので除く
        return pts.filter(function (p, idx) {
            return idx === 0 || p[0] !== pts[idx - 1][0] || p[1] !== pts[idx - 1][1];
        });
    };
    // (x0, y0) から曲がり角 via を通って (x1, y1) へ行く、1 ドットずつの折れ線
    function polyPath(x0, y0, via, x1, y1) {
        if (!via.length) return line(x0, y0, x1, y1, 1);
        var wp = [[x0, y0]].concat(via, [[x1, y1]]);
        var out = [[x0, y0, -1]];
        for (var w = 1; w < wp.length; w++) {
            line(wp[w - 1][0], wp[w - 1][1], wp[w][0], wp[w][1], 1)
                .slice(1)
                .forEach(function (p) {
                    out.push(p);
                });
        }
        return out;
    }
    // 鳥が滑空を始める点の番号。弧の頂から先を滑空し、頂が早い弧は FLAP_MIN 刻み羽ばたいてから滑空する。
    // 滑空が GLIDE_MIN 刻みに足りないなら羽ばたき続けるので -1。g は道の進み方 gait
    function glideStart(pts, g) {
        var top = 0;
        for (var j = 1; j < pts.length; j++) if (pts[j][1] < pts[top][1]) top = j;
        var tickEvery = Math.max(1, g.every);
        var tickStride = Math.max(1, g.stride);
        var tickOf = function (i) {
            return Math.ceil(i / tickStride) * tickEvery;
        };
        var glideAt = Math.max(top, Math.ceil(FLAP_MIN / tickEvery) * tickStride);
        return top > 0 && tickOf(pts.length - 1) - tickOf(glideAt) >= GLIDE_MIN ? glideAt : -1;
    }

    Stage.prototype.takeoff = function () {
        return instant('zone', function (st, a) {
            // tempo percher が近くへ戻るために、飛び立った止まり場を a.perchFrom に記録する
            if (a.perched && a.zone && a.zone.kind !== 'air') a.perchFrom = { zone: a.zone, x: a.x, y: a.y, i: a.i };
            // flutter の飛ぶ時間の上限は、飛び立つたびに数え直す
            a.flyCap = 0;
            // 止まっている間は持ち上げて描いていたので、飛び立つときは、持ち上げた体の中心と同じ高さから飛ぶ
            var lf = a.perched && a.zone && a.zone.kind !== 'air' && a.o ? liftFor(a.sp, a.o.top, a.zone, a.u) : 0;
            if (lf) {
                a.x += a.u[0] * lf;
                a.y += a.u[1] * lf;
            }
            a.perched = false;
            a.flyT = st.ticks;
            if (a.f[0] === 0 || (a.zone && a.zone.line)) {
                var dir = a.f[0] !== 0 ? a.f[0] : st.rand() < 0.5 ? 1 : -1;
                if (!st.faceArea(a, dir)) st.faceArea(a, -dir);
            }
        });
    };
    // 止まる先 box.target に降りる
    Stage.prototype.landing = function (box) {
        return instant('zone', function (st, a) {
            var t = box.target;
            if (!t) return;
            a.zone = t.zone;
            a.perched = true;
            a.dest = null;
            a.x = t.x;
            a.y = t.y;
            if (t.zone.line) st.perchOnLine(a, t);
            else a.lim = st.limits(a, t.zone);
            // 区画の face が示す側を向いて止まる。止まる刻みに向きを変えても、体の中心を保つずれ ease は使用しない。
            // 飛ぶ姿から止まった姿に変わる刻みで、ずれで描くと止まり場の隣にいる生き物に絵が掛かるため
            st.faceZone(a);
            a.ease = null;
            a.ef = a.f;
            a.eu = a.u;
        });
    };
    // 空の区画にある点へ飛ぶ 1 区間。perch なら止まり場から飛び立つ区間。awayX があればその x から FLY_MIN ドット以上
    // 離れた点が見つかるまで、6 回まで乱数で選択を繰り返す。high なら、地上のものを低く横切らないように空の上部へ上がってから横へ移る
    function airLeg(perch, awayX, high) {
        return route(function (st, b) {
            var p = st.airPoint(b);
            for (var k = 0; k < 6 && p && awayX != null && Math.abs(p.x - awayX) < FLY_MIN; k++) p = st.airPoint(b);
            if (!p) return null;
            // 6 回引いても近い点のみなら、awayX から FLY_MIN ドット離れた点にする。区画が狭くて離せなければそのまま
            if (awayX != null && Math.abs(p.x - awayX) < FLY_MIN) {
                var lim = st.limits(b, p.zone);
                var right = awayX + FLY_MIN <= lim.x1;
                var left = awayX - FLY_MIN >= lim.x0;
                if (right || left) p.x = right && (!left || p.x >= awayX) ? awayX + FLY_MIN : awayX - FLY_MIN;
            }
            b.zone = p.zone;
            b.dest = [p.x, p.y];
            return st.flightRoute(b, p.x, p.y, false, null, perch ? { head: 3, tail: 0 } : null, high ? { high: true } : null);
        });
    }
    // 飛ぶ区切りの列。空の区画を legs 回移り、land の割合で止まる所へ降りる。perch は止まり場から飛び立つとき。
    // pre は先に決定した止まる先で、force なら空を回らずに pre へ降りる
    Stage.prototype.flightLegs = function (a, perch, pre, force) {
        var M = a.motion;
        var self = this;
        var out = [];
        var legs = force ? 0 : between(this.rand, M.legs || 1);
        var land = a.restZones.length && (force || this.rand() < (M.land == null ? 0.5 : M.land));
        // tempo perch の止まって待つ鳥は、空を回らずに次の止まり場へ移る。止まる所がなければ 1 区間は飛ぶ
        if (!land && legs < 1) legs = 1;
        for (var k = 0; k < legs; k++) {
            out.push(airLeg(!!perch && k === 0));
            if (M.hover) {
                // 飛ぶ絵の間に静止の絵が一瞬混ざってちらつくので、HOVER_MIN 未満の短い静止は挟まない
                var hv = between(this.rand, M.hover);
                if (hv >= HOVER_MIN) out.push(wait(hv, 'hover'));
            }
        }
        if (land) {
            var box = {};
            var fromPerch = !!perch && legs < 1;
            out.push(
                route(function (st, b) {
                    // 空にいる tempo perch の鳥は、near ドットより離れた止まり場がなければ、近い止まり場に降りる
                    var near = b.motion.near || 0;
                    var t = pre || st.restPoint(b, 6, near) || (near > 0 ? st.restPoint(b, 6) : null);
                    if (!t) {
                        // 止まる先が見つからないとき、飛び疲れた flutter は tiredSegs に進む。
                        // 横切ってよい鳥は狭い空を行き来し続けないように画面の外へ移動し、しばらくして戻る。
                        // ほかの飛ぶものはもう 1 区間飛んでから、また止まる先を探す。残りの区切りは降りる先のない landing のみなので捨てる
                        if (st.overFlight(b)) b.plan = st.tiredSegs(b);
                        else if (st.crossWays(b).length) b.plan = st.crossSegs(b);
                        else b.plan = [airLeg(fromPerch)].concat(st.flightLegs(b, false));
                        return null;
                    }
                    box.target = t;
                    b.dest = [t.x, t.y];
                    // 着いた瞬間に跳ね上がらないように、止まり場へは止まったときに描く高さへ飛ぶ。足が止まり場に乗るように持ち上げた、体の中心と同じ高さ
                    var up = t.zone.line ? t.zone.line.up[t.i] : [0, -1];
                    var lf = perchLift(b.sp, t.zone, up);
                    // 止まり場への道が地上のものの上を低く横切るなら、high で空の上部へ上がってから横へ移る
                    return st.flightRoute(b, t.x + up[0] * lf, t.y + up[1] * lf, false, null, { head: fromPerch ? 3 : 0, tail: 3 }, { high: true });
                }),
            );
            out.push(self.landing(box));
        }
        return out;
    };
    // 横切ってよい鳥か。motion の cross があり、フィールドが横切りを許し、生息地に sky か sea を含む種なら横切る。
    // 生き物の cross で上書きする。
    // force なら motion と生息地を見ず、フィールドの許可と cross: false のみを見る
    Stage.prototype.crosser = function (a, force) {
        if (!this.clip || this.opts.cross === false || this.reduced) return false;
        var d = a.d;
        if (d.cross === false) return false;
        if (force) return true;
        if (!a.motion.cross) return false;
        if (d.cross === true) return true;
        var hs = Array.isArray(d.habitats) ? d.habitats : [];
        return hs.indexOf('sky') >= 0 || hs.indexOf('sea') >= 0;
    };
    // 世界の左端と右端が、それぞれビューポートの端から 8 CSS px 以内にあるか。ルートがページの中ほどにあるフィールドや、
    // 左右に余白のあるフィールドで、鳥が見えない縦の線で切れて消えないようにする
    Stage.prototype.rootEdges = function () {
        var r = this.root.getBoundingClientRect ? this.root.getBoundingClientRect() : null;
        var de = doc.documentElement;
        var vw = (de && de.clientWidth) || global.innerWidth || 0;
        if (!r || !vw) return { left: true, right: true };
        var left = r.left + (this.root.clientLeft || 0) + this.snapX / (this.dpr || 1);
        var right = left + (this.W * this.dpx) / this.dpr;
        return { left: left <= 8, right: right >= vw - 8 };
    };
    // 区画 z から外へ移動できる側の一覧。-1 は左、1 は右。
    // 世界の左端か右端から EXIT_EDGE ドット以内にあり、その側で世界の端がビューポートの端に近い側。
    // edge は rootEdges の結果
    Stage.prototype.edgeSides = function (z, edge) {
        var out = [];
        if (edge.left && z.x <= EXIT_EDGE) out.push(-1);
        if (edge.right && z.x + z.w >= this.W - EXIT_EDGE) out.push(1);
        return out;
    };
    // 鳥が画面の外へ移動できる道 [{zone, side}]。鳥が使用する空の区画のうち、外へ移動できる側があるもの。
    // ページが作成した区画のみを見る。なければ横切らない
    Stage.prototype.crossWays = function (a, force) {
        if (!this.crosser(a, force)) return [];
        var self = this;
        var edge = this.rootEdges();
        var out = [];
        a.airZones.forEach(function (z) {
            if (z.synthetic) return;
            self.edgeSides(z, edge).forEach(function (side) {
                out.push({ zone: z, side: side });
            });
        });
        return out;
    };
    // 体が世界の端 side を越えきる x。接地点は絵の向きで変わるので、戻るときは内向きの face を渡す。
    // face がなければ side を向いた絵で計算する
    Stage.prototype.outsideX = function (a, side, face) {
        var sp = a.sp;
        var dm = oriented(sp, orientation(sp, [face || side, 0], [0, -1], facingOf(sp, resolveAnim(sp, 'move')), null));
        return side > 0 ? this.W + dm.ax + PAD + 1 : dm.ax - dm.ow - PAD - 1;
    };
    // 世界の端 side より外に配置し、内向きにして、見える状態にする
    Stage.prototype.enterFrom = function (a, side) {
        a.x = this.outsideX(a, side, -side);
        this.faceArea(a, -side);
        this.setAway(a, false);
    };
    // 鳥が空を横切って画面の外へ移動し、away 刻みの後に戻る。行きも帰りも crossWays の区画と同じ高さを飛ぶので、
    // ウミネコが林の樹冠を横切らない。外にいる間は slot を hidden にする。force は飛び疲れた flutter で使用する
    Stage.prototype.crossSegs = function (a, force, awayT) {
        var ways = this.crossWays(a, force);
        if (!ways.length) return this.flightLegs(a);
        var M = a.motion;
        var ax = a.x;
        var ay = a.y;
        var far = function (w) {
            var ex = w.side > 0 ? w.zone.x + w.zone.w : w.zone.x;
            var oy = ay < w.zone.y ? w.zone.y - ay : ay > w.zone.y + w.zone.h ? ay - w.zone.y - w.zone.h : 0;
            return Math.abs(ex - ax) + 2 * oy;
        };
        ways.sort(function (p, q) {
            return far(p) - far(q);
        });
        var way = ways[0];
        // 区画の中で、端 side から 0〜24 ドットに寄った点
        var nearEdge = function (st, b, w) {
            var lim = st.limits(b, w.zone);
            var span = Math.min(24, Math.max(0, lim.x1 - lim.x0));
            var x = w.side > 0 ? lim.x1 - between(st.rand, [0, span]) : lim.x0 + between(st.rand, [0, span]);
            return { x: x, y: between(st.rand, [lim.y0, lim.y1]), lim: lim };
        };
        var reenter = instant('zone', function (st, b) {
            var ws = st.crossWays(b, force);
            var w = ws.length ? ws[Math.floor(st.rand() * ws.length)] : way;
            b.flyT = st.ticks;
            b.flyCap = 0;
            var p = nearEdge(st, b, w);
            b.zone = w.zone;
            b.y = p.y;
            st.enterFrom(b, w.side);
            b.dest = [p.x, p.y];
            b.plan.unshift(
                route(function (st2, c) {
                    return st2.flightRoute(c, p.x, p.y, true, { y0: p.lim.y0, y1: p.lim.y1 });
                }),
            );
        });
        return [
            route(function (st, b) {
                var p = nearEdge(st, b, way);
                b.zone = way.zone;
                b.dest = [p.x, p.y];
                return st.flightRoute(b, p.x, p.y);
            }),
            route(function (st, b) {
                var lim = st.limits(b, way.zone);
                st.faceArea(b, way.side);
                b.dest = null;
                return st.flightRoute(b, st.outsideX(b, way.side), clamp(b.y, lim.y0, lim.y1), true, { y0: lim.y0, y1: lim.y1 });
            }),
            exitThenReturn(awayT || M.away || [150, 600], reenter),
        ].concat(this.flightLegs(a));
    };
    // 止まらずに飛び続けた時間が上限を超えたか。対象は flutter のみで、上限は flightCap の秒数から飛び立つたびに決定する
    Stage.prototype.overFlight = function (a) {
        var cap = this.flightCap;
        if (!cap || !a.motion.tires || a.perched || this.reduced) return false;
        if (!a.flyCap) a.flyCap = Math.max(30, between(this.rand, [Math.round(cap[0] * TICK_HZ), Math.round(cap[1] * TICK_HZ)]));
        return this.ticks - (a.flyT || 0) > a.flyCap;
    };
    // 止まる先のない flutter が飛び疲れたとき。
    // フィールドが横切りを許し、空の区画が世界の端に届けば、crossSegs と同じく画面の外へ移動して 10〜30 秒で戻る。
    // ほかは区画の端で消えて、10〜30 秒後に反対の端に現れる
    Stage.prototype.awaySegs = function (a) {
        var AWAY = [300, 900];
        if (this.crossWays(a, true).length) return this.crossSegs(a, true, AWAY);
        var za = airOf(a);
        if (!za) return [wait(60, 'move')];
        var lim = this.limits(a, za);
        var side = a.x - lim.x0 < lim.x1 - a.x ? -1 : 1;
        var ex = side < 0 ? lim.x0 + between(this.rand, [0, 8]) : lim.x1 - between(this.rand, [0, 8]);
        var back = instant('warp', function (st, c) {
            var l2 = st.limits(c, za);
            c.zone = za;
            c.x = side < 0 ? l2.x1 - between(st.rand, [0, 8]) : l2.x0 + between(st.rand, [0, 8]);
            c.y = between(st.rand, [l2.y0, l2.y1]);
            st.faceArea(c, side);
            st.setAway(c, false);
            c.flyT = st.ticks;
            c.flyCap = 0;
            c.dest = null;
        });
        return [
            route(function (st, b) {
                var ty = clamp(b.y, lim.y0, lim.y1);
                b.dest = [ex, ty];
                return Math.abs(ex - b.x) + Math.abs(ty - b.y) >= 2 ? st.flightRoute(b, ex, ty) : null;
            }),
            fade(true, FADE_TICKS),
            instant('zone', function (st, b) {
                st.setAway(b, true);
                b.plan.unshift(wait(between(st.rand, AWAY), 'move'), back, fade(false, FADE_TICKS));
            }),
        ];
    };
    // 飛び疲れた flutter の区切り。ほかの生き物に重ならない止まり場を PERCH_TRIES か所で探して降り、なければ awaySegs に進む
    Stage.prototype.tiredSegs = function (a) {
        var rp = a.restZones.length ? this.restPoint(a, PERCH_TRIES) : null;
        return rp ? this.flightLegs(a, false, rp, true) : this.awaySegs(a);
    };
    Stage.prototype.setAway = function (a, on) {
        on = !!on;
        var was = a.away;
        a.away = on;
        if (on && this.active === a) this.deactivate(a, true);
        if (a.slot) a.slot.hidden = on;
        if (was !== on && a.pub) this.rove(null);
    };
    // 休む区切り。殻にこもる・翅を閉じて静止する・はさみを構えて縮むなどの rest の絵があれば、ときどき挟む。
    // 陸貝のように motion に withdraw があれば、その割合で hide 刻みこもる。なければ長く休むときに 4 割
    Stage.prototype.restSegs = function (a, n) {
        var M = a.motion;
        var rand = this.rand;
        var withRest = function (head, body, tail, anim) {
            return [wait(head, 'idle'), wait(body, anim), wait(tail, 'idle')];
        };
        // tempo burrow で burrow の絵がある種のみ砂に潜る
        if (M.burrow && hasAnim(a.sp, 'burrow') && rand() < M.burrow) {
            return withRest(Math.min(20, Math.round(n / 4)) + 1, this.dur(M.hide || WITHDRAW_HIDE, a), between(rand, [20, 45]), 'burrow');
        }
        if (!hasAnim(a.sp, 'rest')) return [wait(n, 'idle')];
        if (M.withdraw != null) {
            // night: false の昼は dayWithdraw の割合。晴れた昼の陸貝は殻にこもっていることが多い
            var wd = !this.night && M.dayWithdraw != null ? M.dayWithdraw : M.withdraw;
            if (wd > 0 && rand() < wd) {
                return withRest(Math.min(20, Math.round(n / 4)) + 1, this.dur(M.hide || WITHDRAW_HIDE, a), between(rand, [20, 45]), 'rest');
            }
            return [wait(n, 'idle')];
        }
        if (n >= 90 && rand() < 0.4) {
            var head = Math.min(20, Math.round(n / 4));
            return withRest(head, n - head - 15, 15, 'rest');
        }
        return [wait(n, 'idle')];
    };
    // 休む時間の倍率。生き物ごとの pace は、field_plan.js が条件の効果から渡す
    Stage.prototype.paceOf = function (a) {
        var p = a ? a.d.pace : null;
        return p === 'still' ? 2 : p === 'active' ? 0.5 : 1;
    };
    // 休む・座る刻み数を、範囲 r の乱数に a の倍率を掛けて返す
    Stage.prototype.dur = function (r, a) {
        return Math.max(1, Math.round(between(this.rand, r) * this.paceOf(a)));
    };

    // motion ごとの次の区切りの列
    Stage.prototype.plan = function (a) {
        var M = a.motion;
        var self = this;
        var z = a.zone;
        if (!z) return [wait(30, 'idle')];
        // 出現した直後の休みは短くし、開いたときから動いて見えるようにする。R は休む刻み数を返す
        var first = a.fresh;
        a.fresh = false;
        var R = function (r) {
            var n = self.dur(r, a);
            return first ? Math.max(1, Math.round(n * 0.2)) : n;
        };
        var sp = a.sp;
        // 生き物の rest は、条件の効果で mode が rest になる種に field_plan.js が設定する。文字列なら絵の名前。
        // 見える所で休んでいる種は restName の絵のまま移動しない。飛ぶものは止まっている間のみ休む。
        // field_plan.js は空の区画を渡さないので、止まった姿で出現する
        if (a.d.rest && !airborne(a)) {
            return [wait(R(REST_STILL), this.stillAnim(a))];
        }
        // pace が hold の生き物は、流れに逆らって泳ぐ魚のようにその場に留まり、移動の絵のまま位置を変えない
        if (a.d.pace === 'hold' && hasAnim(sp, 'move') && !M.fly) return [wait(R([150, 420]), 'move')];
        if (M.still) return this.planSway(a, R);
        if (M.stays) return this.planPerch(a, R);
        if (M.fly) return this.planFlight(a, R);
        if (z.kind === 'water') {
            a.fresh = first;
            return this.planSwim(a, M);
        }
        if (M.hopper) return this.planHop(a, R, first);
        if (M.dashes) return this.planDash(a, R);
        return this.planWalk(a, R);
    };
    // 植物・菌は、待機の後に揺れる
    Stage.prototype.planSway = function (a, R) {
        var M = a.motion;
        var sp = a.sp;
        var out = [wait(R(M.rest), 'idle')];
        // gust があればフィールドの blow が揺らす。pace active の植物は風で頻繁に揺れるので、待機の後にも揺らす
        if ((!M.gust || a.d.pace === 'active') && hasAnim(sp, 'move')) out.push(wait(sp.sets.main.move.cycle, 'move'));
        return out;
    };
    // 止まったまま移動しないものは、休んだ後にときどき翅をふるわせるか少し移る
    Stage.prototype.planPerch = function (a, R) {
        var M = a.motion;
        var rand = this.rand;
        var sp = a.sp;
        var out = this.restSegs(a, R(M.rest));
        var roll = rand();
        if (roll < M.buzz && hasAnim(sp, 'move')) {
            // その場で move を 1〜2 周して、翅をふるわせるか身じろぎする
            out.push(wait(sp.sets.main.move.cycle * between(rand, [1, 2]), 'move'));
        } else if (roll < M.buzz + M.shift) {
            var dist0 = between(rand, M.run);
            out.push(
                route(function (st, b) {
                    return st.walkRoute(b, dist0, { every: M.every, stride: 1 }, false, 'move') || null;
                }),
            );
        }
        return out;
    };
    // 飛ぶもの。止まっていれば、休んでから歩くか跳ねるか飛び立つ。飛んでいれば次の区間へ
    Stage.prototype.planFlight = function (a, R) {
        var M = a.motion;
        var rand = this.rand;
        var z = a.zone;
        var sp = a.sp;
        var out = [];
        if (a.perched) {
            // 区画の face が示す側を向いて休む。歩いた後と跳ねた後も向き直る
            if (z.face) {
                out.push(
                    instant('zone', function (st, b) {
                        st.faceZone(b);
                    }),
                );
            }
            out = out.concat(this.restSegs(a, R(M.rest)));
            // 地上と枝の鳥は、少し歩くか跳ねる。walk・hop・jump の絵がある鳥のみで、ないカワセミなどは止まり場で首と尾を動かすのみ
            var legsDrawn = hasAnim(sp, 'walk') || hasAnim(sp, 'hop') || hasAnim(sp, 'jump');
            var strolls = legsDrawn ? between(rand, M.strolls || 0) : 0;
            // 距離は引数で渡す。ループの var を build で読むと、どの散歩も最後に引いた距離になる
            var strollTo = function (dw) {
                return route(function (st, b) {
                    return st.walkRoute(b, dw, { every: 3, stride: 1 }, false, 'stroll') || null;
                });
            };
            for (var h = 0; h < strolls; h++) {
                if (hasAnim(sp, 'walk')) {
                    out.push(strollTo(between(rand, [3, 10])));
                } else {
                    out.push(
                        route(function (st, b) {
                            return st.hopRoute(b, PERCH_HOP, 'skip');
                        }),
                    );
                }
                out.push(wait(between(rand, [8, 30]), 'idle'));
            }
            if (!a.airZones.length) return out;
            // tempo perch の鳥は、飛び立つ前に near ドットより離れた次の止まり場を選択する。なければ空の区画で離れた点へ飛んで
            // 同じ止まり場へ戻り、空の区画もなければ止まり続ける
            if (M.near > 0) {
                out.push(
                    route(function (st, b) {
                        var t = st.restPoint(b, PERCH_TRIES, M.near);
                        if (!t) {
                            if (b.airZones.length) {
                                var home = { zone: b.zone, x: b.x, y: b.y, i: b.i, lane: b.lane, range: b.range };
                                b.plan = [st.takeoff(), airLeg(true, b.x)].concat(st.flightLegs(b, false, home, true), b.plan);
                                return DEFER;
                            }
                            if (!b.zone.face && st.rand() < 0.3) st.turnTo(b, -(b.dir || 1));
                            return null;
                        }
                        b.plan = [st.takeoff()].concat(st.flightLegs(b, true, t), b.plan);
                        return DEFER;
                    }),
                );
                return out;
            }
            out.push(this.takeoff());
            if (rand() < (M.cross || 0) && this.crossWays(a).length) return out.concat(this.crossSegs(a));
            return out.concat(this.flightLegs(a, true));
        }
        // flutter が止まらずに飛び続けた時間が mount の flightCap を超えたとき。ほかの生き物に重ならない止まり場があれば降り、
        // なければ鳥の away と同じく空の端から画面の外へ移動し、しばらくして戻る。画面の外へ移動できないフィールドでは端で消える。
        // 地上のものの上に重ねて降りない
        if (this.overFlight(a)) return this.tiredSegs(a);
        // 飛んでいる鳥が横切る割合は cross の半分。計画が loiter を渡した鳥は、止まり場がなければさらに半分にする
        var loiters = a.d.loiter === true && !a.restZones.length;
        if (rand() < (M.cross || 0) / (loiters ? 4 : 2) && this.crossWays(a).length) return this.crossSegs(a);
        return this.flightLegs(a);
    };
    // 跳ぶもの: 座ってから向いている方へ hops 回跳ぶ。first は出現した直後の計画か
    Stage.prototype.planHop = function (a, R, first) {
        var M = a.motion;
        var rand = this.rand;
        var sp = a.sp;
        // 最後に跳んでから座り続けた時間が sitCap を超えたら、短く座って跳ぶ。座る時間は、上限までの残りより長くしない
        if (a.sitT == null) a.sitT = this.ticks;
        var left = M.sitCap > 0 ? M.sitCap * this.paceOf(a) - (this.ticks - a.sitT) : Infinity;
        var tired = left <= 0;
        var out = this.restSegs(a, tired ? this.dur([15, 45]) : Math.min(R(M.rest), Math.max(15, Math.round(left))));
        // 座った後、反対に跳ぶ余地があるときのみ、ときどき向きを変える。振り向いたら跳ばずに turnSit の短い時間座る
        if (!first && !tired && rand() < (M.turn || 0)) {
            out.push(
                route(function (st, b) {
                    var L = hopLength(b.sp, M);
                    var back = -(b.dir || 1);
                    if (st.hopRoom(b, back, L, M)) {
                        b.plan = [
                            instant('zone', function (st2, c) {
                                st2.turnTo(c, back);
                            }),
                            wait(st.dur(M.turnSit || M.rest, b), 'idle'),
                        ];
                    }
                    return DEFER;
                }),
            );
            return out;
        }
        var n = between(rand, M.hops);
        for (var k = 0; k < n; k++) {
            out.push(
                route(function (st, b) {
                    return st.hopRoute(b, M, 'jump');
                }),
            );
            if (hasAnim(sp, 'land')) out.push(wait(sp.sets.main.land.cycle, 'land'));
            if (k < n - 1) out.push(wait(between(rand, M.gap), 'idle'));
        }
        return out;
    };
    // 走って停止するもの。休んでから走り、again の割合でもう一度短く走る
    Stage.prototype.planDash = function (a, R) {
        var M = a.motion;
        var rand = this.rand;
        var self = this;
        var out = this.restSegs(a, R(M.rest));
        var g = this.gait(a, M);
        var d1 = between(rand, M.run);
        out.push(
            route(function (st, b) {
                return st.walkRoute(b, d1, g, false) || self.stuck(b);
            }),
        );
        if (rand() < M.again) {
            out.push(wait(between(rand, [4, 10]), 'idle'));
            var d2 = Math.max(4, Math.round(between(rand, M.run) / 2));
            out.push(
                route(function (st, b) {
                    return st.walkRoute(b, d2, g, false) || self.stuck(b);
                }),
            );
        }
        return out;
    };
    // crawl・walk・sidestep・slither と、水面の swim。motion に cover があれば、その割合で石・岩・倒木の陰へ寄って長く休む
    Stage.prototype.planWalk = function (a, R) {
        var M = a.motion;
        var rand = this.rand;
        var self = this;
        var sp = a.sp;
        var out = [];
        if (rand() < (M.restChance == null ? 0.5 : M.restChance)) out = out.concat(this.restSegs(a, R(M.rest)));
        var gw = this.gait(a, M);
        var dist = between(rand, M.run);
        var cover = M.cover && rand() < M.cover ? this.coverSpot(a) : null;
        out.push(
            route(function (st, b) {
                return st.walkRoute(b, dist, gw, !!M.sideways, null, cover) || self.stuck(b);
            }),
        );
        if (cover != null) out.push(wait(this.dur(M.hide || COVER_HIDE, a), hasAnim(sp, 'rest') ? 'rest' : 'idle'));
        return out;
    };
    // 区画の中で隠れ場所の近くにある x を返す。隠れ場所の候補は cover: true の区画と、habitat が rock・under_stone・log の区画。
    // そのうち、下端が足の行より 24 ドット上から 8 ドット下までにあり、横に重なるか近い区画を隠れ場所とする。なければ null
    Stage.prototype.coverSpot = function (a) {
        var z = a.zone;
        if (!z || z.line) return null;
        var lim = a.lim || this.limits(a, z);
        var dm = a.dm || oriented(a.sp, a.o);
        var spots = [];
        this.zones.forEach(function (c) {
            if (c === z || c.kind === 'air' || c.kind === 'water') return;
            if (
                !c.cover &&
                !c.habitats.some(function (h) {
                    return COVER.indexOf(h) >= 0;
                })
            )
                return;
            if (c.y + c.h < z.y - 24 || c.y > z.y + z.h + 8) return;
            var lo = Math.max(c.x - dm.ow, lim.x0);
            var hi = Math.min(c.x + c.w + dm.ow, lim.x1);
            if (hi >= lo) spots.push([lo, hi]);
        });
        if (!spots.length) return null;
        return between(this.rand, spots[Math.floor(this.rand() * spots.length)]);
    };
    // 泳ぐ。留まって向きを決定してから横に泳ぎ、ときどき burst で急に進む。世界の端に接した水では、25% で外へ泳ぎ出て戻る
    Stage.prototype.planSwim = function (a, M) {
        var rand = this.rand;
        var self = this;
        var out = [];
        var first = a.fresh;
        a.fresh = false;
        if (rand() < (M.restChance == null ? 0.4 : M.restChance)) {
            var n0 = this.dur(M.rest, a);
            out.push(wait(first ? Math.max(1, Math.round(n0 * 0.2)) : n0, 'idle'));
        }
        var ways = first ? [] : this.swimWays(a);
        if (ways.length && rand() < 0.25) return out.concat(this.swimCrossSegs(a, ways));
        var burst = M.burst && rand() < M.burst;
        var g = burst ? { every: 1, stride: 2, ease: 1 } : this.gait(a, M);
        var dist = between(rand, M.run || [12, 60]);
        var lim = a.lim || this.limits(a, a.zone);
        var dirs = this.moveDirs(a, false);
        var order = this.dirOrder(a, a.dir, M.turn == null ? 0.35 : M.turn);
        var dir = 0;
        for (var k = 0; k < 2 && !dir; k++) {
            if (dirs.indexOf(order[k]) >= 0 && Math.abs(clamp(a.x + order[k] * dist, lim.x0, lim.x1) - a.x) >= 3) dir = order[k];
        }
        if (!dir) return out.concat([wait(between(rand, [15, 45]), 'idle')]);
        if (dir !== a.dir) {
            // 狭い水で短く泳いでは反転するのを繰り返すと、絵がちらついて見えるので、前に向きを変えてから turnGap 刻みたつまでは待ってから変える。同じ計画の休みも数える
            var queued = out.reduce(function (s, seg) {
                return s + (seg.t === 'wait' ? seg.n : 0);
            }, 0);
            var left = M.turnGap && a.swimTurn != null ? a.swimTurn + M.turnGap - (this.ticks + queued) : 0;
            if (left > 0) out.push(wait(left, 'idle'));
            // 体の中心を軸に向きを変え、向いてから少し待つ
            out.push(
                instant('zone', function (st, b) {
                    st.turnTo(b, dir);
                    b.swimTurn = st.ticks;
                }),
            );
            out.push(wait(between(rand, [4, 10]), 'idle'));
        }
        out.push(
            route(function (st, b) {
                var lm = b.lim || st.limits(b, b.zone);
                var tx = clamp(b.x + dir * dist, lm.x0, lm.x1);
                if (Math.abs(tx - b.x) < 3) return self.stuck(b);
                var spread = Math.max(1, Math.round(Math.abs(tx - b.x) / 4));
                // tempo bottom の底にいる魚は、底の行のまま
                var ty = M.bottom ? lm.y1 : clamp(b.y + between(rand, [-spread, spread]), lm.y0, lm.y1);
                return st.routeOf(b, line(b.x, b.y, tx, ty, 1), 'move', g, 'travel');
            }),
        );
        return out;
    };

    // 沖へ泳ぎ出られる側。-1 は左、1 は右。
    // 底にいる魚を除く泳ぐ種が世界の左端か右端から EXIT_EDGE ドット以内に接した水の区画にいて、
    // その側で世界の端がビューポートの端に近く、フィールドが横切りを許すとき。
    // 許すかは鳥の crossWays と同じく、clip・mount の cross・生き物の cross: false・動きを減らす設定で判定する
    Stage.prototype.swimWays = function (a) {
        var z = a.zone;
        if (!a.motion.exits || a.motion.bottom || !z || z.kind !== 'water' || !this.crosser(a, true)) return [];
        return this.edgeSides(z, this.rootEdges());
    };
    // 絵が世界の端を越えきるまで外へ泳ぎ出て、5〜20 秒の away 刻みの後に同じ端から戻る。鳥の crossSegs と同じく、外にいる間は away で <li hidden>
    Stage.prototype.swimCrossSegs = function (a, ways) {
        var side = ways.indexOf(a.dir) >= 0 ? a.dir : ways[0];
        var M = a.motion;
        var g = this.gait(a, M);
        var out = [];
        if (a.dir !== side) {
            out.push(
                instant('zone', function (st, b) {
                    st.turnTo(b, side);
                }),
            );
            out.push(wait(between(this.rand, [4, 10]), 'idle'));
        }
        out.push(
            route(function (st, b) {
                return st.routeOf(b, line(b.x, b.y, st.outsideX(b, side), b.y, 1), 'move', g, 'travel');
            }),
        );
        var back = instant('zone', function (st, c) {
            var lm = st.limits(c, c.zone);
            c.y = between(st.rand, [lm.y0, lm.y1]);
            st.enterFrom(c, side);
            var tx = clamp(side < 0 ? lm.x0 + between(st.rand, [8, 40]) : lm.x1 - between(st.rand, [8, 40]), lm.x0, lm.x1);
            c.plan.unshift(
                route(function (st2, d) {
                    return st2.routeOf(d, line(d.x, d.y, tx, d.y, 1), 'move', g, 'travel');
                }),
            );
        });
        out.push(exitThenReturn(M.away || [150, 600], back));
        return out;
    };

    // ---- 1 刻み ----

    Stage.prototype.setAnim = function (a, want) {
        var name = this.animFor(a, want);
        // climb_idle のない種は縦の線で待機する間、climb のアニメを今の枚で停止する
        a.climbHold = want === 'idle' && name === 'climb';
        if (a.anim !== name) {
            a.anim = name;
            a.frame = 0;
            a.fc = 0;
        }
    };
    // 今の姿勢で、名前 want で描く絵の名前
    Stage.prototype.animFor = function (a, want) {
        return drawnName(a.sp, a.d, a.motion, a.u, want);
    };
    // 停止している間に setAnim へ渡す絵の名前。刻みの進まないフィールドと、ラベルを表示して停止させた生き物も plan と同じ休む姿にする
    Stage.prototype.stillAnim = function (a) {
        if (airborne(a)) return 'move';
        return restName(a.sp, a.d);
    };
    Stage.prototype.animOf = function (a) {
        return animIn(a.sp, a.o, a.anim);
    };
    // arc の跳躍で何点目かから move のフレームを決定する。n 枚が 4 枚以上ならかがむ・蹴る・空中・着地、3 枚ならかがむ・空中・着地、
    // 2 枚なら地上・空中。点 0 は跳ぶ前、1〜c はかがむ姿、c+1〜c+2 は蹴る姿。続く t 点が空中で、最後の 1〜2 点と残りは着地の姿
    function arcFrame(arc, k, n) {
        if (n < 2) return 0;
        var landN = arc.t >= 6 ? 2 : 1;
        var air0 = arc.c + 3;
        var land0 = air0 + arc.t - landN;
        if (n === 2) return k >= air0 && k < air0 + arc.t ? 1 : 0;
        if (k <= arc.c) return 0;
        if (k >= land0) return n - 1;
        if (k < air0) return 1;
        if (n === 3) return 1;
        // 空中の姿が 2 枚以上あれば進み具合で順に表示する
        var nAir = n - 3;
        return 2 + Math.min(nAir - 1, Math.floor(((k - air0) * nAir) / Math.max(1, land0 - air0)));
    }
    // フレームを 1 刻み進め、フレームが変わったら true を返す。tempo のある這うものは、move の 1 フレームを tempo 倍の長さにする
    Stage.prototype.tickAnim = function (a) {
        if (a.seg && a.seg.mode === 'arc') return false;
        if (a.climbHold && a.anim === 'climb') return false;
        var an = this.animOf(a);
        if (!an || an.frames.length < 2) return false;
        a.fc++;
        var dur = an.durs[a.frame % an.frames.length];
        if (a.seg && a.seg.tempo && a.seg.t === 'route') dur = Math.max(1, Math.round(dur * a.seg.tempo));
        if (a.speedK !== 1) dur = Math.max(1, Math.round(dur / a.speedK));
        if (a.fc >= dur) {
            a.fc = 0;
            a.frame = (a.frame + 1) % an.frames.length;
            return true;
        }
        return false;
    };
    // 次の点へ移動する。横歩きは顔の向きが変わらないので、最後に進んだ向きを a.last に記録する
    Stage.prototype.moveTo = function (a, p, face) {
        if (p[2] >= 0 && a.zone && a.zone.line) {
            var di = p[2] - a.i;
            a.i = p[2];
            if (di !== 0) a.last = di > 0 ? 1 : -1;
            if (face !== 'keep') {
                if (di !== 0) this.facePath(a, di > 0 ? 1 : -1) || this.facePath(a, a.dir);
                else this.facePath(a, a.dir);
            }
        } else {
            var dx = p[0] - a.x;
            if (dx !== 0) a.last = dx > 0 ? 1 : -1;
            if (face !== 'keep') {
                if (dx !== 0) this.faceArea(a, dx > 0 ? 1 : -1);
                else if (a.f[0] === 0) this.faceArea(a, a.dir || 1) || this.faceArea(a, -(a.dir || 1));
            }
        }
        a.x = p[0];
        a.y = p[1];
    };
    Stage.prototype.startSeg = function (a, s) {
        if (s.t === 'route') {
            var r = s.build(this, a);
            if (!r || !r.pts || r.pts.length < 2) return false;
            s.pts = r.pts;
            s.mode = r.mode || 'clock';
            s.every = Math.max(1, r.every | 0);
            s.anim = r.anim;
            s.anim2 = r.anim2 || null;
            s.from2 = r.from2 == null ? -1 : r.from2;
            s.face = r.face;
            s.tempo = r.tempo > 0 ? r.tempo : 0;
            s.arc = r.arc || null;
            s.ends = r.ends || null;
            s.k = 0;
            s.c = 0;
            var first = s.ends && s.ends.head > 0 ? s.ends.anim : s.anim;
            this.setAnim(a, first);
            if (s.mode === 'arc') a.hopping = true;
            // 跳躍に使用したアニメの dy は、跳び終えた後も加えない。高さは道に含まれるので、着地した直後の 1 刻みで浮かないようにする
            if (s.mode === 'arc') a.arcAnim = a.anim;
        } else if (s.t === 'fade') {
            s.first = true;
        }
        return true;
    };
    Stage.prototype.endRoute = function (a, s) {
        a.seg = null;
        a.hopping = false;
        if (!a.zone.line && a.zone.kind !== 'air') a.lim = this.limits(a, a.zone);
    };
    // 停止させたときの姿。地上のものは stillAnim の姿にし、泳いでいるものと跳んでいる途中のものはそのまま。
    // 飛んでいるものは、眼状紋や翅先の色が見えるように翅をいちばん開いた 1 枚で停止させる。
    // その 1 枚は飛ぶ姿のうち不透明な画素がいちばん多い
    Stage.prototype.holdPose = function (a) {
        if (airborne(a)) {
            if (a.anim === resolveAnim(a.sp, 'move')) {
                this.orient(a);
                var of = openFrame(a.sp, a.o.set, a.anim);
                if (a.frame !== of) {
                    a.frame = of;
                    a.fc = 0;
                }
            }
        } else if (!(a.hopping || (a.zone && a.zone.kind === 'water'))) {
            this.setAnim(a, this.stillAnim(a));
        }
        this.orient(a);
    };
    Stage.prototype.step = function (a) {
        if (!a.zone) return;
        if (a.held) {
            this.holdPose(a);
            if (!airborne(a)) this.tickAnim(a);
            return;
        }
        if (a.ease) easeDown(a);
        for (var guard = 0; guard < 8; guard++) {
            if (!a.seg) {
                if (!a.plan.length) a.plan = this.plan(a);
                a.seg = a.plan.shift() || null;
                if (!a.seg) break;
                if (!this.startSeg(a, a.seg)) {
                    a.seg = null;
                    continue;
                }
            }
            if (a.seg.t === 'zone' || a.seg.t === 'warp') {
                a.seg.fn(this, a);
                a.seg = null;
                continue;
            }
            break;
        }
        var s = a.seg;
        var ticked = false;
        if (s) {
            if (s.t === 'wait') {
                this.setAnim(a, s.anim);
                if (--s.n <= 0) a.seg = null;
            } else if (s.t === 'route') {
                // anim と arc はアニメの枚を自分で進めるので、最後の tickAnim を呼ばない
                ticked = s.mode === 'anim' || s.mode === 'arc';
                if (s.mode === 'anim') this.stepRouteAnim(a, s);
                else if (s.mode === 'arc') this.stepRouteArc(a, s);
                else this.stepRouteClock(a, s);
            } else if (s.t === 'fade') {
                if (s.first) {
                    s.first = false;
                    a.slot.classList.toggle('is-out', s.out);
                    // 消えている途中のフラグ。停止させたときに park と settle が unfade でこの区切りを最後まで進めて見える姿にする
                    a.faded = !!s.out;
                }
                if (--s.n <= 0) a.seg = null;
            }
        }
        this.orient(a);
        if (!ticked) this.tickAnim(a);
        this.easeFlip(a);
    };
    // route の mode anim: フレームが変わるたびにアニメの dx 点進む
    Stage.prototype.stepRouteAnim = function (a, s) {
        this.setAnim(a, s.anim2 && s.from2 >= 0 && s.k >= s.from2 ? s.anim2 : s.anim);
        this.orient(a);
        if (this.tickAnim(a)) {
            var an = this.animOf(a);
            var adv = an && an.dx ? an.dx[a.frame] : 0;
            for (var q = 0; q < adv && s.k < s.pts.length - 1; q++) {
                s.k++;
                this.moveTo(a, s.pts[s.k], s.face);
            }
        }
        if (a.seg === s && s.k >= s.pts.length - 1) this.endRoute(a, s);
    };
    // route の mode arc は跳躍。1 刻みに 1 点進み、フレームはかがむ・蹴る・空中・着地の段階で決定する
    Stage.prototype.stepRouteArc = function (a, s) {
        s.k++;
        this.moveTo(a, s.pts[s.k], s.face);
        this.orient(a);
        var pa = this.animOf(a);
        if (pa) a.frame = arcFrame(s.arc, s.k, pa.frames.length);
        if (s.k >= s.pts.length - 1) this.endRoute(a, s);
    };
    // route の mode clock は every 刻みに 1 点進む。背面の飛ぶ姿の種は、飛び立ってすぐと降りる前を止まった姿で描く
    Stage.prototype.stepRouteClock = function (a, s) {
        var en = s.ends && (s.k < s.ends.head || s.k >= s.pts.length - 1 - s.ends.tail);
        this.setAnim(a, en ? s.ends.anim : s.anim2 && s.from2 >= 0 && s.k >= s.from2 ? s.anim2 : s.anim);
        if (++s.c >= s.every) {
            s.c = 0;
            s.k++;
            this.moveTo(a, s.pts[s.k], s.face);
        }
        if (a.seg === s && s.k >= s.pts.length - 1) this.endRoute(a, s);
    };
    // 体の跳びを相殺するずれ a.ease を、1 刻みに 1 ドットずつ 0 へ近づける
    function easeDown(a) {
        var e = a.ease;
        e[0] += e[0] > 0 ? -1 : e[0] < 0 ? 1 : 0;
        e[1] += e[1] > 0 ? -1 : e[1] < 0 ? 1 : 0;
        if (!e[0] && !e[1]) a.ease = null;
    }
    // 向きが反転した刻みに体の中心が飛ばないように、中心の差を a.ease に設定し、次の刻みから 1 ドットずつ 0 へ近づける。
    // 道と当たりは変えない。背面の絵と、足を軸に反転する細い足場の種と、EASE_MAX を超えるずれには何もしない。停止させたときと
    // 生き物の位置を変えたときは残りを捨てる
    Stage.prototype.easeFlip = function (a) {
        var f0 = a.ef;
        var u0 = a.eu;
        if (f0 === a.f && u0 === a.u) return;
        a.ef = a.f;
        a.eu = a.u;
        if (!f0 || f0[0] !== -a.f[0] || f0[1] !== -a.f[1] || u0[0] !== a.u[0] || u0[1] !== a.u[1]) return;
        var o = a.o;
        if (o.top || o.feet || !a.dO || a.dO.top || a.tx == null) return;
        var an = this.animOf(a);
        var b1 = opaqueBox(a.sp, o, a.anim, an ? a.frame % an.frames.length : 0);
        var b0 = opaqueBox(a.sp, a.dO, a.dAnim, a.dFrame);
        if (!b0 || !b1) return;
        var dm = a.dm || oriented(a.sp, o);
        var off = this.offsetOf(a);
        var horiz = a.f[0] !== 0;
        var d = horiz
            ? a.tx / this.dpx + (b0.x0 + b0.x1) / 2 - (a.x + off[0] - dm.ax - PAD + (b1.x0 + b1.x1) / 2)
            : a.ty / this.dpx + (b0.y0 + b0.y1) / 2 - (a.y + off[1] - dm.ay - PAD + (b1.y0 + b1.y1) / 2);
        d = Math.round(d);
        a.ease = d && Math.abs(d) <= EASE_MAX ? (horiz ? [d, 0] : [0, d]) : null;
    };

    // ---- 描く ----

    // 描く位置のずれのドット数。背の向きへのアニメの dy の高さ・止まった飛ぶものの持ち上げ・底にいる種を水底へ下げる量
    Stage.prototype.offsetOf = function (a) {
        var o = a.o;
        var h = 0;
        // arc の跳躍に使用するアニメは高さが道に含まれるので、アニメの dy は加えない。背面の絵は dy を使用しない
        if (!o.top && !this.reduced && a.anim !== a.arcAnim) {
            var an = this.animOf(a);
            if (an && an.dy) h -= an.dy[a.frame % an.frames.length];
        }
        // 止まった飛ぶものを持ち上げる。背面の止まった姿は横から見る地面と横の線でのみ持ち上げる
        if (a.motion.fly && a.perched && a.zone && a.zone.kind !== 'air') h += liftFor(a.sp, o.top, a.zone, a.u);
        var fall = bedFall(a.sp, a.d, a.motion, a.zone, o, a.x, a.y);
        if (!h && !fall) return [0, 0];
        return [a.u[0] * h, a.u[1] * h + fall];
    };
    Stage.prototype.render = function (a, force) {
        var sp = a.sp;
        var o = this.orient(a);
        var dm = a.dm || oriented(sp, o);
        var dpx = this.dpx;
        var bw = dm.ow + 2 * PAD;
        var bh = dm.oh + 2 * PAD;
        var cw = bw * dpx;
        var ch = bh * dpx;
        if (force || a.cw !== cw || a.ch !== ch) {
            a.canvas.width = cw;
            a.canvas.height = ch;
            a.cw = cw;
            a.ch = ch;
            a.drawn = '';
            var cssW = cw / this.dpr;
            var cssH = ch / this.dpr;
            setVar(a.link, '--fauna-w', px(cssW));
            setVar(a.link, '--fauna-h', px(cssH));
            setVar(a.link, '--fauna-hx', px(Math.max(0, (this.hitMin - cssW) / 2)));
            setVar(a.link, '--fauna-hy', px(Math.max(0, (this.hitMin - cssH) / 2)));
        }
        var an = this.animOf(a);
        var fi = an ? a.frame % an.frames.length : 0;
        if (this.reduced) fi = 0;
        // 絵が変わったときのみ描き直し、停止しているものと同じフレームの間は描かない
        if (a.ctx && (a.drawn !== true || a.dO !== o || a.dAnim !== a.anim || a.dFrame !== fi || a.dNight !== this.night)) {
            var bm = this.painter.bitmap(sp, o, a.anim, fi);
            a.ctx.imageSmoothingEnabled = false;
            a.ctx.clearRect(0, 0, cw, ch);
            if (bm) a.ctx.drawImage(bm, 0, 0, cw, ch);
            a.drawn = true;
            a.dO = o;
            a.dAnim = a.anim;
            a.dFrame = fi;
            a.dNight = this.night;
        }
        // 位置は dpx の倍数で、デバイスピクセルの整数。dpr が整数でないと CSS px では小数になるが、画素の格子には乗る
        var off = this.offsetOf(a);
        var ex = a.ease ? a.ease[0] : 0;
        var ey = a.ease ? a.ease[1] : 0;
        var tx = (a.x + off[0] + ex - dm.ax - PAD) * dpx;
        var ty = (a.y + off[1] + ey - dm.ay - PAD) * dpx;
        // 道を 1 歩進んだのにアニメの dy と相殺されて見た目の位置が変わらないときは、上下の変化を 1 刻み遅らせる。等間隔の刻みが崩れて
        // がたつくため。止まった刻みと飛び立った刻みは、接地点の移動と持ち上げが相殺されて描く位置が変わらないのが正しいので除く
        if (
            !force &&
            a.off &&
            a.perched === a.rp &&
            (a.x !== a.rx || a.y !== a.ry) &&
            tx === a.tx &&
            ty === a.ty &&
            (off[0] !== a.off[0] || off[1] !== a.off[1])
        ) {
            off = a.off;
            tx = (a.x + off[0] + ex - dm.ax - PAD) * dpx;
            ty = (a.y + off[1] + ey - dm.ay - PAD) * dpx;
        }
        a.off = off;
        a.rx = a.x;
        a.ry = a.y;
        a.rp = a.perched;
        if (force || tx !== a.tx || ty !== a.ty) {
            a.tx = tx;
            a.ty = ty;
            setVar(a.slot, '--fauna-x', px(tx / this.dpr));
            setVar(a.slot, '--fauna-y', px(ty / this.dpr));
        }
        var depth = 10 + (a.zone && a.zone.z ? a.zone.z : 0) + a.y + (a.held ? 100000 : 0);
        if (force || depth !== a.depth) {
            a.depth = depth;
            setVar(a.slot, '--fauna-depth', String(depth));
        }
    };
    Stage.prototype.renderAll = function (force) {
        for (var k = 0; k < this.actors.length; k++) this.render(this.actors[k], force);
    };

    // ---- 時計 ----

    Stage.prototype.shouldRun = function () {
        return !this.destroyed && !this.paused && !(doc && doc.hidden) && this.visible && !this.reduced && this.actors.length > 0;
    };
    Stage.prototype.updateRunning = function () {
        var self = this;
        if (this.shouldRun()) {
            if (!this.raf) {
                this.lastNow = 0;
                this.raf = global.requestAnimationFrame(function (t) {
                    self.loop(t);
                });
                // 刻みを始めたことを伝える。field.js は水面と天気を描き始める
                if (typeof this.opts.onRun === 'function') this.opts.onRun();
            }
        } else if (this.raf) {
            global.cancelAnimationFrame(this.raf);
            this.raf = 0;
        }
    };
    // 画面を書き換える間隔から画面の Hz を推定し、1 刻みあたりに書き換える回数 fpt を決定する
    var HZ = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240];
    Stage.prototype.sample = function (dt) {
        if (dt <= 2 || dt > 100) return;
        this.samples.push(dt);
        if (this.samples.length > 30) this.samples.shift();
        // 中央値は、8 回分がそろったときと、その後は 30 回ごとに求める。画面を書き換えるたびには並べ替えない
        this.sampled++;
        if (this.samples.length < 8 || (this.sampled !== 8 && this.sampled % 30)) return;
        var sorted = this.samples.slice().sort(function (p, q) {
            return p - q;
        });
        var hz = 1000 / sorted[Math.floor(sorted.length / 2)];
        var best = 60;
        for (var k = 0; k < HZ.length; k++) if (Math.abs(HZ[k] - hz) < Math.abs(best - hz)) best = HZ[k];
        this.frameMs = 1000 / best;
        this.fpt = Math.max(1, Math.round(best / TICK_HZ));
    };
    Stage.prototype.loop = function (now) {
        this.raf = 0;
        if (!this.shouldRun()) return;
        // 上にある要素の読み込みで位置が変わることがあるので、1 秒に 1 回、ルートの位置が画素の境目からずれていないか見る。
        // 書き換えの始めに読むので、余計な配置の計算は起きない。前の書き換えが済んで配置が確定しているため
        if (this.ticks >= this.snapAt) {
            this.snapAt = this.ticks + TICK_HZ;
            this.snap(false);
        }
        var frames = 1;
        if (this.lastNow) {
            var dt = now - this.lastNow;
            this.sample(dt);
            // 書き換えが抜けたときは、抜けた回数も数える。遅れを取り戻すのは 1 刻みまで
            if (dt > this.frameMs * 1.5) frames = Math.min(4, Math.round(dt / this.frameMs));
        }
        this.lastNow = now;
        this.fcount += frames;
        var n = 0;
        while (this.fcount >= this.fpt && n < 2) {
            this.fcount -= this.fpt;
            this.tick();
            n++;
        }
        if (this.fcount >= this.fpt) this.fcount = 0;
        if (n) this.renderAll(false);
        var self = this;
        if (this.shouldRun())
            this.raf = global.requestAnimationFrame(function (t) {
                self.loop(t);
            });
    };
    Stage.prototype.tick = function () {
        this.ticks++;
        if (this.ticks >= this.gustAt) this.blow();
        for (var k = 0; k < this.actors.length; k++) this.step(this.actors[k]);
    };
    // 風は左右どちらかから 1 刻みに 6 ドット進んで渡り、sway の植物・菌が届いた順に move を 1 周する。
    // 次の風は MOTIONS.sway.gust の刻みの後
    Stage.prototype.blow = function () {
        var dir = this.rand() < 0.5 ? 1 : -1;
        var W = this.W;
        this.actors.forEach(function (a) {
            if (a.held || a.faded || !a.motion.still || !hasAnim(a.sp, 'move')) return;
            var delay = 1 + Math.round((dir > 0 ? a.x : W - a.x) / 6);
            a.seg = null;
            a.plan = [wait(delay, 'idle'), wait(a.sp.sets.main.move.cycle, 'move')];
        });
        this.gustAt = this.ticks + between(this.rand, MOTIONS.sway.gust);
    };

    // ---- 触れる ----

    Stage.prototype.actorOf = function (node) {
        var el = node && node.closest ? node.closest('.fauna-actor') : null;
        if (!el) return null;
        var a = this.byLink.get(el);
        return a || null;
    };
    // 停止させてラベルを表示する。holdPose で停止中の姿をその場で選択し、canvas を描き直してから onFocus を呼ぶ。
    // 描かれた体を測るページのピント枠が、1 つ前の枚を測らないようにするため
    Stage.prototype.activate = function (a, via) {
        if (this.blurTimer) {
            global.clearTimeout(this.blurTimer);
            this.blurTimer = 0;
        }
        if (this.active === a) {
            if (via && this.activeVia !== 'pointer') this.activeVia = via;
            return;
        }
        if (this.active) this.deactivate(this.active, true);
        this.active = a;
        this.activeVia = via || 'api';
        this.stopFade(a);
        a.held = true;
        a.slot.classList.add('is-held');
        this.holdPose(a);
        this.render(a, false);
        if (typeof this.opts.onFocus === 'function') this.opts.onFocus(a.pub, this.activeVia);
    };
    Stage.prototype.deactivate = function (a, now) {
        var self = this;
        if (this.blurTimer) {
            global.clearTimeout(this.blurTimer);
            this.blurTimer = 0;
        }
        var go = function () {
            self.blurTimer = 0;
            if (self.active !== a) return;
            self.active = null;
            self.activeVia = null;
            // ページはピント枠をフォーカスの表示にするので、ラベルを閉じてもフォーカスが残る生き物はフォーカスが離れるまで停止させておく
            if (!self.destroyed && a.link === doc.activeElement) self.focusHeld = a;
            else self.release(a);
            if (typeof self.opts.onBlur === 'function') self.opts.onBlur(a.pub);
        };
        if (now || !this.blurDelay) go();
        else this.blurTimer = this.later(go, this.blurDelay);
    };
    Stage.prototype.release = function (a) {
        if (this.focusHeld === a) this.focusHeld = null;
        // もう一度触れた生き物は、後の deactivate が放す
        if (this.active === a) return;
        a.held = false;
        a.slot.classList.remove('is-held');
        if (!this.destroyed) this.render(a, false);
    };
    Stage.prototype.bind = function () {
        var self = this;
        var layer = this.layer;
        this.on(layer, 'pointerdown', function (e) {
            self.lastPointer = e.pointerType || 'mouse';
            var a = self.actorOf(e.target);
            self.downActive = !!a && self.active === a;
        });
        this.on(layer, 'pointerover', function (e) {
            if (e.pointerType === 'touch') return;
            self.lastPointer = e.pointerType || 'mouse';
            var a = self.actorOf(e.target);
            if (a) self.activate(a, 'pointer');
        });
        this.on(layer, 'pointerout', function (e) {
            if (e.pointerType === 'touch') return;
            var a = self.actorOf(e.target);
            if (!a || self.actorOf(e.relatedTarget) === a) return;
            if (self.active === a && self.activeVia === 'pointer') self.deactivate(a, false);
        });
        this.on(layer, 'focusin', function (e) {
            var a = self.actorOf(e.target);
            if (!a) return;
            self.rove(a);
            self.activate(a, self.lastPointer === 'touch' ? 'touch' : 'focus');
        });
        this.on(layer, 'focusout', function (e) {
            var a = self.actorOf(e.target);
            if (!a || self.actorOf(e.relatedTarget) === a) return;
            if (self.focusHeld === a) self.release(a);
            if (self.active === a && self.activeVia === 'focus') self.deactivate(a, false);
        });
        // タッチでは 1 回目のタップは停止させてラベルを表示するのみ。ラベルを表示している生き物をもう一度押すとリンク先へ移る
        this.on(layer, 'click', function (e) {
            var a = self.actorOf(e.target);
            if (!a) return;
            if (self.lastPointer === 'touch' && !self.downActive) {
                e.preventDefault();
                self.activate(a, 'touch');
            }
        });
        // タッチでラベルを表示しているとき、生き物の外を押したら放す。ラベルの中など、opts.keep(node) が true の所は除く
        this.on(
            doc,
            'pointerdown',
            function (e) {
                if (e.pointerType !== 'touch' || !self.active) return;
                if (self.actorOf(e.target)) return;
                if (typeof self.opts.keep === 'function' && self.opts.keep(e.target)) return;
                self.deactivate(self.active, true);
            },
            true,
        );
        this.on(
            doc,
            'keydown',
            function () {
                self.lastPointer = 'keyboard';
            },
            true,
        );
        // キーボードでは ← → で今いる位置から左右の生き物へ、Home・End で端へ移り、Esc でラベルを閉じる
        this.on(layer, 'keydown', function (e) {
            var a = self.actorOf(e.target);
            if (!a) return;
            if (e.key === 'Escape') {
                if (self.active) self.deactivate(self.active, true);
                return;
            }
            // Alt+← で前のページに戻る操作と、Ctrl+Home のスクロールはブラウザに任せる
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(e.key) < 0) return;
            var list = self.actors
                .filter(function (b) {
                    return !b.away;
                })
                .sort(function (p, q) {
                    return p.x - q.x || p.y - q.y;
                });
            var i = list.indexOf(a);
            var next =
                e.key === 'ArrowRight' ? list[i + 1] : e.key === 'ArrowLeft' ? list[i - 1] : e.key === 'Home' ? list[0] : list[list.length - 1];
            e.preventDefault();
            if (next && next !== a) next.link.focus();
        });
    };

    Stage.prototype.observe = function (rm) {
        var self = this;
        this.on(doc, 'visibilitychange', function () {
            self.updateRunning();
        });
        if ('IntersectionObserver' in global) {
            this.io = new global.IntersectionObserver(function (entries) {
                self.visible = entries[entries.length - 1].isIntersecting;
                self.updateRunning();
            });
            this.io.observe(this.root);
        }
        var schedule = function () {
            if (self.resizeTimer) global.clearTimeout(self.resizeTimer);
            self.resizeTimer = self.later(function () {
                self.resizeTimer = 0;
                if (self.sizeKey() !== self.lastSize) self.relayout();
                else self.snap(false);
            }, 120);
        };
        // 読み込みの完了・書体の読み込み・画面サイズの変化でルートの位置が変わりうるので、そのたびに画素の格子へもう一度合わせる
        var resnap = function () {
            if (!self.destroyed) self.snap(false);
        };
        this.on(global, 'load', resnap);
        this.on(global, 'resize', schedule);
        if (doc.fonts && doc.fonts.ready && doc.fonts.ready.then) doc.fonts.ready.then(resnap);
        if ('ResizeObserver' in global) {
            this.ro = new global.ResizeObserver(schedule);
            this.ro.observe(this.root);
        }
        // 拡大縮小や別の画面への移動で変わる画素比を見る
        var watchDpr = function () {
            if (self.offDpr) self.offDpr();
            var mq = media('(resolution: ' + (global.devicePixelRatio || 1) + 'dppx)');
            self.offDpr = onMedia(mq, function () {
                schedule();
                watchDpr();
            });
        };
        watchDpr();
        this.cleanups.push(function () {
            if (self.offDpr) self.offDpr();
        });
        this.cleanups.push(
            onMedia(rm, function (e) {
                self.reduced = !!e.matches;
                if (self.reduced) self.settle();
                self.renderAll(false);
                // ページはラベルとピント枠を onFocus のときにのみ配置するので、settle が生き物を移した後にもう一度送る
                if (self.reduced && self.active && typeof self.opts.onFocus === 'function') self.opts.onFocus(self.active.pub, self.activeVia);
                self.updateRunning();
            }),
        );
    };
    // 跳んでいる途中の生き物を、跳ぶ道の終わりにある着地点へ移す
    Stage.prototype.finishHop = function (a) {
        var p = a.seg.pts[a.seg.pts.length - 1];
        a.x = p[0];
        a.y = p[1];
        if (p[2] >= 0) a.i = p[2];
    };
    // 動きを減らす設定になったとき、画面の外にいる鳥は中へ移す。飛んでいるものと跳んでいる途中のものは、宙で停止させずに止まる所へ移す。
    // 線の段差の途中を歩いているものは、いちばん近い足場へ移す。反対の端から現れるときや飛び疲れて消えるときのように、
    // 消えている途中のものは unfade でその区切りを最後まで進めて見える姿にしてから移す
    Stage.prototype.settle = function () {
        var self = this;
        this.actors.forEach(function (a) {
            a.ease = null;
            self.unfade(a);
            if (a.away || airborne(a)) {
                // 止まる区画があればそこへ移す。なければ、空で静止させる位置へ移す
                var t = a.restZones.length ? self.restPoint(a, PERCH_TRIES) : null;
                if (t) self.perchAt(a, t);
                else self.hoverAt(a);
            } else if (!a.motion.fly && a.hopping && a.seg && a.seg.pts) {
                self.finishHop(a);
            } else if (a.zone && a.zone.line && a.zone.line.step[a.i]) {
                var rg = a.range || [0, a.zone.line.pts.length - 1];
                a.i = offStep(a.zone.line, a.i, rg[0], rg[1]);
                var p = pathPos(a.zone, a.i, a.lane);
                a.x = p[0];
                a.y = p[1];
            }
            a.hopping = false;
            a.seg = null;
            a.plan = [];
            // 空中で停止させたものは、止まった姿のまま宙に浮かせず、飛ぶ姿の 1 枚目にする
            self.setAnim(a, self.stillAnim(a));
            a.frame = 0;
            a.fc = 0;
        });
    };

    // 消えている途中の生き物をその区切りの最後まで進めて見える姿にし、残りは a.plan に保持する。
    // 画面の外へ移動したものは外のまま。済ませたら true。
    // is-out のまま停止すると、読み上げとキーボードでは届くのに見えないため
    Stage.prototype.unfade = function (a) {
        if (!a.faded || a.away) return false;
        // 今の区切りで消える fade は、済んだものとする
        a.seg = null;
        for (var guard = 0; guard < 16 && a.plan.length; guard++) {
            var n = a.plan.shift();
            if (n.t === 'warp' || n.t === 'zone') {
                n.fn(this, a);
                if (a.away) return false;
            } else if (n.t === 'fade') {
                if (!n.out) break;
            } else {
                // 消えている間に移動する区切りは生成していないが、あれば a.plan に保持して先に現れる
                a.plan.unshift(n);
                break;
            }
        }
        this.orient(a);
        this.reveal(a);
        return true;
    };
    // ラベルを表示するときかマウスが乗るときに消えている途中だった生き物は、消えるのをやめて今の所に見える姿で停止させる。
    // 反対の端へ移る区切りと画面の外へ移動する区切りは捨てて、放した後に計画し直す。
    // unfade のように進めると、ラベルを開いた生き物が反対の端へ移るか画面の外へ移動するため
    Stage.prototype.stopFade = function (a) {
        if (!a.faded || a.away) return;
        a.seg = null;
        a.plan = [];
        this.reveal(a);
    };
    // 消えている途中のフラグを解除して見える姿にする。unfade の最後と、a.plan を捨てて生き物の位置を変える resetMotion が使用する。
    // 捨てた a.plan にあった、現れる fade は来ないので、ここで解除する
    Stage.prototype.reveal = function (a) {
        a.faded = false;
        if (a.slot) a.slot.classList.remove('is-out');
    };

    // 一時停止したとき、飛んでいるものと外の鳥を重ならない止まり場へ移し、跳んでいる途中のものを着地点へ移す。
    // 消えている途中のものは unfade で見せる。止まり場がない飛ぶものは、翅をいちばん開いた姿で空中に停止させる。
    // ラベルを表示している生き物は移さない
    Stage.prototype.park = function () {
        var self = this;
        this.actors.forEach(function (a) {
            if (a.held || !a.zone) return;
            a.ease = null;
            self.unfade(a);
            if (a.away || airborne(a)) {
                var t = a.restZones.length ? self.restPoint(a, PERCH_TRIES) : null;
                if (t) {
                    self.perchAt(a, t);
                    a.dest = null;
                    self.faceZone(a);
                    self.setAnim(a, self.stillAnim(a));
                    a.frame = 0;
                    a.fc = 0;
                } else if (!a.away) {
                    a.anim = resolveAnim(a.sp, 'move');
                    self.orient(a);
                    a.frame = openFrame(a.sp, a.o.set, a.anim);
                    a.fc = 0;
                    self.hoverAt(a);
                } else return;
            } else if (a.hopping && a.seg && a.seg.pts) {
                self.finishHop(a);
                self.setAnim(a, self.stillAnim(a));
                a.frame = 0;
                a.fc = 0;
            } else return;
            a.hopping = false;
            a.seg = null;
            a.plan = [];
        });
        this.renderAll(false);
    };
    // 止まる区画のない飛ぶものを、空で静止させる位置へ移す。field_plan.js が d.spot で渡した位置があれば、そこへ移す。ほかの生き物の
    // 範囲に重ならない位置を計画が占有している。なければ、絵が世界の端で切れているものを、空の区画で今の所にいちばん近い点へ移す
    Stage.prototype.hoverAt = function (a) {
        var spot = a.d.spot;
        var z = null;
        var k;
        if (spot) for (k = 0; k < a.airZones.length; k++) if (a.airZones[k].id === String(spot.zone)) z = a.airZones[k];
        if (z) {
            if (a.away) this.setAway(a, false);
            // 消えている途中か外にいる間に移すときは、見える姿にする。呼ぶ側が計画を捨てるので、現れる fade は来ない
            if (a.faded) this.reveal(a);
            a.zone = z;
            a.lim = this.limits(a, z);
            a.x = spot.x;
            a.y = spot.y;
            a.dest = null;
            return;
        }
        if (a.away) {
            this.placeIn(a, a.airZones[0] || a.zone);
            return;
        }
        var dm = oriented(a.sp, a.o);
        var left = a.x - dm.ax;
        if (left >= 0 && left + dm.ow <= this.W) return;
        z = a.zone && a.zone.kind === 'air' && a.airZones.indexOf(a.zone) >= 0 ? a.zone : null;
        var bd = Infinity;
        if (!z) {
            a.airZones.forEach(function (q) {
                var d = centerDist(q, a.x, a.y);
                if (d < bd) {
                    bd = d;
                    z = q;
                }
            });
        }
        if (!z) return;
        a.zone = z;
        a.lim = this.limits(a, z);
        a.x = clamp(a.x, a.lim.x0, a.lim.x1);
        a.y = clamp(a.y, a.lim.y0, a.lim.y1);
        a.dest = null;
    };
    // 一時停止するか再開する。宙で羽を広げたまま停止しないように、一時停止する前に park で生き物の位置を変える
    Stage.prototype.setPaused = function (on) {
        var was = this.paused;
        this.paused = on;
        if (on && !was) this.park();
        this.updateRunning();
    };

    // ---- 変える ----

    // ルートのサイズか画素比が変わったときに、1 ドットのサイズを計算し直して描き直す
    Stage.prototype.relayout = function () {
        if (this.destroyed) return;
        this.applyLayout(this.resolveLayout());
        this.renderAll(true);
        this.updateRunning();
        if (typeof this.opts.onLayout === 'function') this.opts.onLayout(this.api);
    };
    Stage.prototype.destroy = function () {
        if (this.destroyed) return;
        this.destroyed = true;
        if (this.raf) global.cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.timers.forEach(function (t) {
            global.clearTimeout(t);
        });
        this.timers = [];
        if (this.io) this.io.disconnect();
        if (this.ro) this.ro.disconnect();
        this.cleanups.forEach(function (fn) {
            fn();
        });
        this.cleanups = [];
        if (this.layer.parentNode) this.layer.parentNode.removeChild(this.layer);
        var root = this.root;
        this.addedClasses.forEach(function (c) {
            root.classList.remove(c);
        });
        ['--fauna-dot', '--fauna-world-w', '--fauna-world-h', '--fauna-snap-x', '--fauna-snap-y'].forEach(function (v) {
            root.style.removeProperty(v);
        });
        this.actors = [];
        var self = this;
        LIVE = LIVE.filter(function (s) {
            return s !== self;
        });
    };
    Stage.prototype.find = function (t) {
        if (!t) return null;
        for (var k = 0; k < this.actors.length; k++) {
            var a = this.actors[k];
            if (a.pub === t || a.d.key === t || a.d.id === t || a.link === t) return a;
        }
        return null;
    };

    function publicActor(st, a) {
        var d = a.d;
        return {
            key: d.key,
            id: d.id,
            url: d.url,
            name: d.name,
            name_latin: !!d.name_latin,
            sci_name: d.sci_name,
            sci_parts: d.sci_parts || [],
            motion: d.motion,
            data: d,
            el: a.link,
            get x() {
                return a.x;
            },
            get y() {
                return a.y;
            },
            get zone() {
                return a.zone ? a.zone.id : null;
            },
            get habitat() {
                return a.zone ? a.zone.habitat : null;
            },
            // 鳥が空を横切った後に、画面の外へ飛んでいるか。戻るまで slot は hidden
            get away() {
                return !!a.away;
            },
            // ルートの左上を 0, 0 として、絵が見えている矩形を CSS px で返す。ラベルをルートの中に absolute で配置するときに使用する
            box: function () {
                return boxOf(st, a);
            },
            // 今描いている枚で、不透明な画素の矩形を box() と同じ座標で返す。
            // ピント枠のように、跳ぶ脚や翅を含む広い絵の枠でなく体に合わせたいときに使用する
            body: function () {
                return bodyOf(st, a);
            },
            // w × h CSS px のラベルを配置する位置。絵の上に配置し、入らなければ下・右・左の順にルートと画面の中に収まる所を選択する
            cardAt: function (w, h, opts) {
                return st.cardAt(a, w, h, opts);
            },
        };
    }
    // 描いている位置のずれ。offsetOf に体の跳びを相殺するずれ a.ease を加える。ラベルとピント枠は、描いている体に合わせる
    function drawOff(st, a) {
        var off = st.offsetOf(a);
        return a.ease ? [off[0] + a.ease[0], off[1] + a.ease[1]] : off;
    }
    function boxOf(st, a) {
        var o = st.orient(a);
        var dm = oriented(a.sp, o);
        var off = drawOff(st, a);
        return { x: (a.x + off[0] - dm.ax) * st.css, y: (a.y + off[1] - dm.ay) * st.css, w: dm.ow * st.css, h: dm.oh * st.css };
    }
    // 体の矩形。canvas に描いた枚で、不透明な画素がある範囲。描いた後なら、描いた向き・アニメ・枚で見る
    function bodyOf(st, a) {
        var o = st.orient(a);
        var name = a.anim;
        var an = st.animOf(a);
        var fi = an && !st.reduced ? a.frame % an.frames.length : 0;
        if (a.drawn === true && a.dO === o && a.dAnim) {
            name = a.dAnim;
            fi = a.dFrame | 0;
        }
        var dm = oriented(a.sp, o);
        var off = drawOff(st, a);
        var ob = opaqueBox(a.sp, o, name, fi) || { x0: 0, y0: 0, x1: dm.ow, y1: dm.oh };
        var x = a.x + off[0] - dm.ax;
        var y = a.y + off[1] - dm.ay;
        return { x: (x + ob.x0) * st.css, y: (y + ob.y0) * st.css, w: (ob.x1 - ob.x0) * st.css, h: (ob.y1 - ob.y0) * st.css };
    }
    // 要素の scroll-padding を CSS px で返す。auto と px でない値は 0。html の値は、画面に固定したヘッダーなどが覆う所の幅
    function scrollPadding(el) {
        var cs = el && global.getComputedStyle ? global.getComputedStyle(el) : null;
        var px = function (v) {
            return /px$/.test(String(v || '')) ? Math.max(0, parseFloat(v) || 0) : 0;
        };
        return {
            top: px(cs && cs.scrollPaddingTop),
            right: px(cs && cs.scrollPaddingRight),
            bottom: px(cs && cs.scrollPaddingBottom),
            left: px(cs && cs.scrollPaddingLeft),
        };
    }
    // ラベルを配置する位置。opts.gap は絵との間、margin は縁との間で、デフォルト値は 6 と 4。opts.within は 'both'・'root'・'viewport' で、
    // デフォルト値は 'both'。ビューポートは html の scroll-padding の内側で、画面に固定したヘッダーの下にラベルを隠さない。
    // opts.prefer は 'above' か 'below' で、デフォルト値は 'above'。{x, y} はルート、{left, top} はビューポートの左上から測る。
    // side は配置した側の 'above'・'below'・'right'・'left' で、どこにも入らなければ上に押し込む。
    // bounds はラベルを収める枠 {x0, y0, x1, y1} で、ルートの左上から測り、縁との間を除く
    Stage.prototype.cardAt = function (a, w, h, opts) {
        opts = opts || {};
        w = Math.max(0, Number(w) || 0);
        h = Math.max(0, Number(h) || 0);
        var gap = opts.gap >= 0 ? Number(opts.gap) : 6;
        var m = opts.margin >= 0 ? Number(opts.margin) : 4;
        var within = opts.within === 'root' || opts.within === 'viewport' ? opts.within : 'both';
        var b = boxOf(this, a);
        var rr = this.root.getBoundingClientRect();
        var ox = rr.left + (this.root.clientLeft || 0);
        var oy = rr.top + (this.root.clientTop || 0);
        var x0 = -Infinity;
        var y0 = -Infinity;
        var x1 = Infinity;
        var y1 = Infinity;
        if (within !== 'viewport') {
            x0 = 0;
            y0 = 0;
            x1 = this.root.clientWidth;
            y1 = this.root.clientHeight;
        }
        if (within !== 'root') {
            var de = doc.documentElement;
            var pad = scrollPadding(de);
            x0 = Math.max(x0, -ox + pad.left);
            y0 = Math.max(y0, -oy + pad.top);
            x1 = Math.min(x1, (de.clientWidth || global.innerWidth) - ox - pad.right);
            y1 = Math.min(y1, (de.clientHeight || global.innerHeight) - oy - pad.bottom);
        }
        x0 += m;
        y0 += m;
        x1 -= m;
        y1 -= m;
        var cx = b.x + b.w / 2 - w / 2;
        var cy = b.y + b.h / 2 - h / 2;
        var cands = [
            { side: 'above', x: cx, y: b.y - gap - h },
            { side: 'below', x: cx, y: b.y + b.h + gap },
            { side: 'right', x: b.x + b.w + gap, y: cy },
            { side: 'left', x: b.x - gap - w, y: cy },
        ];
        if (opts.prefer === 'below') cands = [cands[1], cands[0], cands[2], cands[3]];
        var pick = cands[0];
        for (var k = 0; k < cands.length; k++) {
            var c = cands[k];
            var ok = c.side === 'above' || c.side === 'below' ? c.y >= y0 && c.y + h <= y1 && w <= x1 - x0 : c.x >= x0 && c.x + w <= x1 && h <= y1 - y0;
            if (ok) {
                pick = c;
                break;
            }
        }
        var x = Math.round(clamp(pick.x, x0, Math.max(x0, x1 - w)));
        var y = Math.round(clamp(pick.y, y0, Math.max(y0, y1 - h)));
        var bounds = { x0: x0, y0: y0, x1: x1, y1: y1 };
        return { x: x, y: y, left: Math.round(x + ox), top: Math.round(y + oy), side: pick.side, bounds: bounds };
    };

    // ───────── 公開する関数 ─────────

    function mount(root, opts) {
        if (!root || !doc) return null;
        var st = new Stage(root, opts || {});
        var api = {
            get actors() {
                return st.actors.map(function (a) {
                    return a.pub;
                });
            },
            get running() {
                return !!st.raf;
            },
            metrics: function () {
                return {
                    dpx: st.dpx,
                    css: st.css,
                    dpr: st.dpr,
                    width: st.W,
                    height: st.H,
                    cssWidth: (st.W * st.dpx) / st.dpr,
                    cssHeight: (st.H * st.dpx) / st.dpr,
                };
            },
            pause: function () {
                st.setPaused(true);
            },
            resume: function () {
                st.setPaused(false);
            },
            focus: function (t) {
                var a = st.find(t);
                if (a) st.activate(a, 'api');
            },
            blur: function (now) {
                if (st.active) st.deactivate(st.active, !!now);
            },
            find: function (t) {
                var a = st.find(t);
                return a ? a.pub : null;
            },
            destroy: function () {
                st.destroy();
            },
        };
        st.api = api;
        if (typeof st.opts.onLayout === 'function') st.opts.onLayout(api);
        return api;
    }

    // data に埋めない絵とパレットを data.bundle_url から読み、data に追加して Promise で返す。
    // ページは Fauna.load(data).then(function (d) { Fauna.mount(root, {data: d, ...}); }) の形で、読み終えてから mount する。
    // 同じ URL は 1 ページで 1 回のみ fetch し、読めなかったときは次の load で読み直す。先にある種と色は変えず、
    // バンドルの絵と色はほかの data と共有するので書き換えない
    var bundleJobs = Object.create(null); // 絵のデータを URL ごとに読む Promise。バンドルを返し、読めなければ null
    function isObj(v) {
        return !!v && typeof v === 'object' && !Array.isArray(v);
    }
    function fetchBundle(url) {
        var P = global.Promise;
        if (bundleJobs[url]) return bundleJobs[url];
        if (typeof global.fetch !== 'function') return P.resolve(null);
        var job = P.resolve()
            .then(function () {
                return global.fetch(url, { credentials: 'same-origin' });
            })
            .then(function (r) {
                return r && r.ok ? r.json() : null;
            })
            .then(
                function (j) {
                    return isObj(j) && isObj(j.sprites) ? j : null;
                },
                function () {
                    return null;
                },
            )
            .then(function (j) {
                // 読めなかった URL はキャッシュせず、次の load で読み直す
                if (!j && bundleJobs[url] === job) delete bundleJobs[url];
                return j;
            });
        bundleJobs[url] = job;
        return job;
    }
    function actorKeys(data) {
        return (Array.isArray(data.actors) ? data.actors : []).map(function (d) {
            return d && d.key;
        });
    }
    // バンドルの絵のうち keys の種を、バンドルの順番で data.sprites に追加する。先にある種と、anims のない絵は追加しない
    function takeSprites(data, sprites, keys) {
        var want = Object.create(null);
        keys.forEach(function (k) {
            if (typeof k === 'string') want[k] = true;
        });
        Object.keys(sprites).forEach(function (k) {
            var sp = sprites[k];
            if (want[k] && !data.sprites[k] && isObj(sp) && sp.anims) data.sprites[k] = sp;
        });
    }
    // data.sprites の絵が使用する色を、バンドルのパレットからバンドルの順番で data.palette に追加する。先にある色は変えない
    function takeColors(data, palette) {
        if (!isObj(palette)) return;
        if (!isObj(data.palette)) data.palette = {};
        var used = Object.create(null);
        Object.keys(data.sprites).forEach(function (k) {
            var legend = data.sprites[k] && data.sprites[k].legend;
            if (!isObj(legend)) return;
            Object.keys(legend).forEach(function (ch) {
                if (legend[ch]) used[legend[ch]] = true;
            });
        });
        Object.keys(palette).forEach(function (name) {
            if (used[name] && !data.palette[name] && isObj(palette[name])) data.palette[name] = palette[name];
        });
    }
    function load(data) {
        var P = global.Promise;
        if (!data || typeof data !== 'object') return P.resolve(data);
        data.sprites = data.sprites && typeof data.sprites === 'object' ? data.sprites : {};
        var url = typeof data.bundle_url === 'string' ? data.bundle_url : '';
        if (!url) return P.resolve(data);
        return fetchBundle(url).then(function (b) {
            if (b) {
                takeSprites(data, b.sprites, actorKeys(data));
                takeColors(data, b.palette);
            }
            return data;
        });
    }

    function read(el) {
        try {
            return el ? JSON.parse(el.textContent || 'null') : null;
        } catch (e) {
            return null;
        }
    }

    // 1 匹の静止した絵を canvas に描き、CSS px のサイズを返す
    function paint(canvas, data, key, o) {
        o = o || {};
        if (!canvas || !data || !data.sprites) return null;
        var sp = decodeSprite(key, data.sprites[key]);
        if (!sp) return null;
        var dpr = global.devicePixelRatio || 1;
        var dpx = Math.max(1, Math.round((o.scale > 0 ? o.scale : 3) * dpr));
        var orient = o.opposite && sp.sets.opp ? { set: 'opp', m: IDENT } : { set: 'main', m: IDENT };
        var anim = resolveAnim(sp, o.anim || 'idle');
        var an = animIn(sp, orient, anim);
        var fi = an ? (o.frame | 0) % an.frames.length : 0;
        var painter = new Painter(data.palette, !!o.night);
        var bm = painter.bitmap(sp, orient, anim, fi);
        var dm = oriented(sp, orient);
        var pad = o.pad >= 0 ? Math.min(PAD, o.pad | 0) : 0;
        var bw = dm.ow + 2 * pad;
        var bh = dm.oh + 2 * pad;
        canvas.width = bw * dpx;
        canvas.height = bh * dpx;
        var ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (bm) ctx.drawImage(bm, PAD - pad, PAD - pad, bw, bh, 0, 0, canvas.width, canvas.height);
        if (o.anchor && pad > 0) {
            // 接地点の目印として、下の余白と左の余白に 1 ドットずつ描く
            ctx.fillStyle = o.anchorColor || '#c0392b';
            ctx.fillRect((dm.ax + pad) * dpx, (bh - 1) * dpx, dpx, dpx);
            ctx.fillRect(0, (dm.ay + pad) * dpx, dpx, dpx);
        }
        canvas.classList.add('fauna-glyph');
        setVar(canvas, '--fauna-w', px(canvas.width / dpr));
        setVar(canvas, '--fauna-h', px(canvas.height / dpr));
        return { w: canvas.width / dpr, h: canvas.height / dpr, frames: an ? an.frames.length : 0, anim: anim };
    }

    // 学名の sci_parts は、[文字列, 斜体か] の配列。これを斜体の語のみ <i> に包んだ断片にする
    function sciNodes(parts) {
        var frag = doc.createDocumentFragment();
        (parts || []).forEach(function (p) {
            if (!p || !p[0]) return;
            if (p[1]) {
                var i = doc.createElement('i');
                i.textContent = p[0];
                frag.appendChild(i);
            } else {
                frag.appendChild(doc.createTextNode(p[0]));
            }
        });
        return frag;
    }

    // Stage・measure・reach が読んだ絵。絵 json ごとに、decodeSprite の結果をキャッシュする
    var DECODED = new WeakMap();
    var decodedCount = 0;
    // 絵 json を decodeSprite で読んだ結果。読めなければ null
    function decodedOf(json, key) {
        if (!json || typeof json !== 'object') return null;
        var sp = DECODED.get(json);
        if (!sp) {
            sp = decodeSprite(String(key || ''), json);
            if (!sp) return null;
            sp.uid = ++decodedCount;
            DECODED.set(json, sp);
        }
        return sp;
    }
    // 向き o でアニメ name の fi 枚目を描いたときの、不透明な画素を {rows, box, ax, ay} で返す。rows は行ごとの両端 [行, 左, 右]、
    // box は外接矩形 [左, 上, 右, 下] で画素がなければ null、ax と ay は接地点。どれも向きを適用した絵の座標で、両端を含む。
    // 面を作成せずに 1 回の走査で求め、絵ごとに保存する
    function spansOf(sp, o, name, fi) {
        var key = 'spans|' + o.set + '|' + name + '|' + (fi | 0) + '|' + viewKey(o);
        var out = sp.cache[key];
        if (out) return out;
        var an = animIn(sp, o, name);
        var dm = oriented(sp, o);
        var ow = dm.ow;
        var oh = dm.oh;
        var lo = [];
        var hi = [];
        var y;
        for (y = 0; y < oh; y++) {
            lo.push(ow);
            hi.push(-1);
        }
        if (an) {
            var pxs = an.frames[(fi | 0) % an.frames.length];
            var m = o.m;
            var w = sp.w;
            var h = sp.h;
            var oh0 = oh - dm.rise;
            for (var r = 0; r < h; r++) {
                var vy = 2 * r + 1 - h;
                for (var c = 0; c < w; c++) {
                    if (!pxs[r * w + c]) continue;
                    // pxIn と同じ計算
                    var vx = 2 * c + 1 - w;
                    var x = (m[0] * vx + m[1] * vy + ow - 1) / 2;
                    y = (m[2] * vx + m[3] * vy + oh0 - 1) / 2 + (dm.lean ? dm.lean[x] : 0);
                    if (x < lo[y]) lo[y] = x;
                    if (x > hi[y]) hi[y] = x;
                }
            }
        }
        var rows = [];
        var box = null;
        for (y = 0; y < oh; y++) {
            if (hi[y] < 0) continue;
            rows.push([y, lo[y], hi[y]]);
            if (!box) box = [lo[y], y, hi[y], y];
            if (lo[y] < box[0]) box[0] = lo[y];
            if (hi[y] > box[2]) box[2] = hi[y];
            box[3] = y;
        }
        out = { rows: rows, box: box, ax: dm.ax, ay: dm.ay };
        sp.cache[key] = out;
        return out;
    }
    // 接地点から体が広がる範囲を、行ごとの [dy, lo, hi] の配列で返す。生き物 d が、区画 zone で進む向き fwd・背の向き u の
    // ときに描きうる、全部の姿と枚を合わせた範囲。姿は shownAnims で決定する。dir が 1 か -1 ならその頭の向きのみ、0 なら両方の向きを合わせる。
    // 姿の位置は Stage.offsetOf と同じく、アニメの dy と、止まった飛ぶ種の持ち上げを加える。水底へ下げる量は reach が area に加える。
    // 跳ぶ種は跳ぶ高さの分を背の向きへ広げる。
    // 配列の low は、easeFlip がずらす分を含まない体の、いちばん下の行
    function bodyRows(sp, d, M, zone, fwd, u, dir) {
        var fly = !!M.fly;
        var perch = fly && zone.kind !== 'air';
        var walks = walksOn(M);
        var names = shownAnims(sp, d, M, zone, u);
        // 休む種は跳ばない
        var hops = !d.rest;
        var key = 'rows|' + names.join(',') + '|' + (fly ? (perch ? 'p' : 'a') : walks ? 'w' : 'g') + '|' + (M.hopper && hops ? 'h' : '') + '|' + fwd.join(',') + '|' + u.join(',') + '|' + (dir || 0) + '|' + (perch ? zone.kind + '/' + zone.view + '/' + hops : '') + (zone.hold ? '|' + zone.tilt : '');
        if (sp.cache[key]) return sp.cache[key];
        var rows = {};
        var low = -Infinity;
        var add = function (y, lo, hi) {
            var r = rows[y];
            if (!r) rows[y] = [lo, hi];
            else {
                if (lo < r[0]) r[0] = lo;
                if (hi > r[1]) r[1] = hi;
            }
        };
        // 絵の行 list を、接地点から (ox, oy) ずらした所に加える。x0〜x1 と y0〜y1 は、そこからさらにずらして描く範囲
        var stamp = function (list, ox, oy, x0, x1, y0, y1) {
            for (var i = 0; i < list.length; i++) {
                for (var dy = y0; dy <= y1; dy++) add(oy + list[i][0] + dy, ox + list[i][1] + x0, ox + list[i][2] + x1);
            }
        };
        // 進む向きに沿って、不透明な画素の矩形の中心が接地点からずれる量
        var centerOf = function (o, name, fi) {
            var sn = spansOf(sp, o, name, fi);
            if (!sn.box) return null;
            return fwd[0] !== 0 ? (sn.box[0] + sn.box[2]) / 2 - sn.ax : (sn.box[1] + sn.box[3]) / 2 - sn.ay;
        };
        var horizontal = fwd[0] !== 0;
        var arcs = [resolveAnim(sp, 'jump'), resolveAnim(sp, 'skip')];
        (dir ? [dir] : [1, -1]).forEach(function (s) {
            names.forEach(function (name) {
                var o = gripOn(sp, d, M, zone, u, orientation(sp, [fwd[0] * s, fwd[1] * s], u, facingOf(sp, name), name, walks));
                if (!o.ok) return;
                var an = animIn(sp, o, name);
                if (!an) return;
                var back = orientation(sp, [-fwd[0] * s, -fwd[1] * s], u, facingOf(sp, name), name);
                for (var fi = 0; fi < an.frames.length; fi++) {
                    var sn = spansOf(sp, o, name, fi);
                    var mk = sn.rows;
                    var h = 0;
                    if (!o.top && an.dy) h -= an.dy[fi];
                    if (perch) h += liftFor(sp, o.top, zone, u);
                    var ox = u[0] * h - sn.ax;
                    var oy = u[1] * h - sn.ay;
                    stamp(mk, ox, oy, 0, 0, 0, 0);
                    if (mk.length) low = Math.max(low, oy + mk[mk.length - 1][0]);
                    // 跳躍に使用する姿は、Stage.offsetOf が dy を加えずに描く。高さは道に含まれるため
                    if (an.dy && arcs.indexOf(name) >= 0) stamp(mk, ox - u[0] * -an.dy[fi], oy - u[1] * -an.dy[fi], 0, 0, 0, 0);
                    // 振り向いた刻みは、easeFlip が体の中心を前の向きの中心に保つようにずらして描き、1 刻みに 1 ドットずつ戻す。
                    // ずれは EASE_MAX までで、その間に描く所も加える。枚が変わる分として、前後に 2 ドット広く取る
                    if (o.top || o.feet || !back.ok || back.top) continue;
                    var c1 = centerOf(o, name, fi);
                    var c2 = centerOf(back, name, fi);
                    if (c1 == null || c2 == null) continue;
                    var ext = Math.min(EASE_MAX, Math.ceil(Math.abs(c2 - c1)) + 2);
                    // ずれは進む向きに -2〜ext。逆向きなら符号が反対になる
                    var lo = c2 > c1 ? -2 : -ext;
                    var hi = c2 > c1 ? ext : 2;
                    if (horizontal) stamp(mk, ox, oy, lo, hi, 0, 0);
                    else stamp(mk, ox, oy, 0, 0, lo, hi);
                }
            });
        });
        // 跳ぶ高さの上限。hopRoute と同じく、跳ぶ姿の絵に dy があればその高さ、なければ跳び方の表の値。
        // 跳ぶ種は jump の絵と motion の表、止まり場で跳ねる鳥は skip の絵と PERCH_HOP
        var hopH = 0;
        if (hops && M.hopper) {
            hopH = animHeight(sp, 'jump');
            if (!(hopH > 0)) hopH = Math.max.apply(null, [].concat(M.height || [3, 6]));
        } else if (hops && perch && !hasAnim(sp, 'walk') && (hasAnim(sp, 'hop') || hasAnim(sp, 'jump'))) {
            hopH = animHeight(sp, 'skip');
            if (!(hopH > 0)) hopH = Math.max.apply(null, PERCH_HOP.height);
        }
        if (hopH > 0) {
            var base = Object.keys(rows).map(function (y) {
                return [Number(y), rows[y][0], rows[y][1]];
            });
            for (var k2 = 1; k2 <= hopH; k2++) {
                base.forEach(function (b) {
                    add(b[0] + u[1] * k2, b[1] + u[0] * k2, b[2] + u[0] * k2);
                });
            }
        }
        var out = Object.keys(rows)
            .map(function (y) {
                return [Number(y), rows[y][0], rows[y][1]];
            })
            .sort(function (p, q) {
                return p[0] - q[0];
            });
        out.low = low;
        sp.cache[key] = out;
        return out;
    }
    // field_plan.js が生き物の範囲を占有するときに使用する。生き物 d を絵 json で区画 z に配置したときに、接地点が来る所と、
    // そこで体を描きうる画素を返す。配置できなければ null。接地点の範囲は Stage の limits と pathRange で求めるので、フィールドと同じになる。
    //   at:   線と地面は、接地点 [x, y, i, e1, e2] を端から順に並べた配列。i は線の点の番号で、線でなければ -1。
    //         e1 は頭が点の順（地面は右）を向いた体、e2 は逆を向いた体の envs の番号。walk がなければ e1 と e2 は同じで、両方の向きを合わせた体
    //   walk: 歩く種と跳ぶ種は、Stage.walkSpan が turnTrims の分、向きごとの範囲を狭める。接地点の番号 k0〜k1 を
    //         範囲にすると、頭が点の順を向いた体は k0 + lo[0]〜k1 - hi[0]、逆を向いた体は k0 + lo[1]〜k1 - hi[1] に来る。
    //         どちらの範囲も残らなければ、真ん中の 1 点に両方の向きで来る。横歩き・飛ぶ種・移動しない種は null で、どの接地点にも両方の向きで来る
    //   fits: 向きごとに、体が場所に合う接地点を 1 にした配列 [順, 逆]。見る値のない区画は null。区画の fit が body なら、待機か休む姿の体が
    //         区画の中に収まる所。線の rows は [上端の行, 下端の行] で、歩く種の足の中央が上端より下、体の全体が下端より上にある所。
    //         細い足場の hold は、歩く種の足が乗る所。接地点の両端を一律に除かず、この配列で見る。渡す区画から fit と rows を除けば、
    //         フィールドも同じ範囲を使用する
    //   area: 水と空は、接地点の範囲 {x0, x1, y0, y1, span, lack}。span は沖へ泳ぎ出る分を含まない横の長さ。lack は、蛇行して飛ぶ種が
    //         両側へ weave の上限までずれるのに足りない縦のドット数。at は null で、envs は 1 つ
    //   envs: bodyRows の値。接地点から体が広がる範囲を、行ごとの [dy, lo, hi] で表す
    //   pts:  線の点 [x, y] の配列。線でなければ null
    //   step: 線の点ごとに、段差の途中なら 1。buildLine の値で、線でなければ null
    function reach(d, json, z, W, H) {
        if (!d) return null;
        var sp = decodedOf(json, d.key);
        if (!sp) return null;
        var fit = !!z && z.fit === 'body';
        var bare = z;
        if (fit) {
            bare = {};
            Object.keys(z).forEach(function (k) {
                if (k !== 'fit') bare[k] = z[k];
            });
        }
        var zone = normZones([bare])[0];
        if (!zone) return null;
        var M = motionOf(d);
        var probe = Object.create(Stage.prototype);
        probe.W = W;
        probe.H = H;
        var a = { sp: sp, motion: M, d: d };
        var envs = [];
        var seen = {};
        var envOf = function (fwd, u, dir) {
            var k = fwd.join(',') + '|' + u.join(',') + '|' + dir;
            if (!(k in seen)) {
                seen[k] = envs.length;
                envs.push(bodyRows(sp, d, M, zone, fwd, u, dir));
            }
            return seen[k];
        };
        if (!zone.line && (zone.kind === 'water' || zone.kind === 'air')) {
            var lim0 = probe.limits(a, zone);
            if (!lim0.ok) return null;
            envOf([1, 0], [0, -1], 0);
            var area = { x0: lim0.x0, x1: lim0.x1, y0: lim0.y0, y1: lim0.y1, span: lim0.x1 - lim0.x0 + 1, lack: 0 };
            if (zone.kind === 'air' && weavesOn(sp, M)) area.lack = Math.max(0, 2 * M.weave[1] - (lim0.y1 - lim0.y0));
            // 沖へ泳ぎ出る種は、世界の端に接した水から端まで泳ぐ。Stage.swimWays と同じ条件で、画面の端に近いかは見ない
            if (zone.kind === 'water' && M.exits && !M.bottom && d.cross !== false) {
                if (zone.x <= EXIT_EDGE) area.x0 = -sp.w;
                if (zone.x + zone.w >= W - EXIT_EDGE) area.x1 = W + sp.w;
            }
            // 底にいる種は、bedFall が下げる分も使用する
            var still = drawnName(sp, d, M, [0, -1], restName(sp, d));
            [1, -1].forEach(function (s) {
                var o = orientation(sp, [s, 0], [0, -1], facingOf(sp, still), still);
                for (var bx = lim0.x0; o.ok && zone.bed && bx <= lim0.x1; bx++) area.y1 = Math.max(area.y1, lim0.y1 + bedFall(sp, d, M, zone, o, bx, lim0.y1));
            });
            return { at: null, walk: null, fits: null, area: area, envs: envs, pts: null, step: null };
        }
        // 接地点と、そこでの進む向き・背の向き
        var spots = [];
        if (zone.line) {
            var rg = probe.pathRange(a, zone, 0);
            if (!rg) return null;
            for (var i = rg[0]; i <= rg[1]; i++) {
                var p = pathPos(zone, i, 0);
                spots.push([p[0], p[1], i, zone.line.fwd[i], zone.line.up[i]]);
            }
        } else {
            var lim = probe.limits(a, zone);
            if (!lim.ok) return null;
            for (var y = lim.y0; y <= lim.y1; y++) for (var x = lim.x0; x <= lim.x1; x++) spots.push([x, y, -1, [1, 0], [0, -1]]);
        }
        if (!spots.length) return null;
        // 歩く種と跳ぶ種は向きごとに体を見る。休む種も、Stage.placeIn が向きごとの範囲の中に配置する
        var walks = walksOn(M) && zone.kind !== 'water';
        var stand = drawnName(sp, d, M, [0, -1], restName(sp, d));
        var fc = facingOf(sp, stand);
        var walk = null;
        if (walks) {
            // 向きは範囲の中ほどにある接地点で見る
            var mid = spots[spots.length >> 1];
            var trims = turnTrims(sp, d, M, zone, mid[3], mid[4]);
            walk = { lo: [trims[0][0], trims[1][0]], hi: [trims[0][1], trims[1][1]] };
        }
        // fit が body の区画は、待機か休む姿の 1 枚目の体が区画の中に収まるかを向きごとに見る
        var fits = null;
        if (fit && !zone.line) {
            fits = [1, -1].map(function (s) {
                var o = orientation(sp, [s, 0], [0, -1], fc, stand);
                var e = o.ok ? extentOf(sp, o.set, stand) : null;
                var out = new Uint8Array(spots.length);
                // 描けない向きの体は来ないので、どの接地点もよい
                if (!e) return out.fill(1);
                var ax = o.set === 'opp' ? sp.oax : sp.ax;
                // 描いた向きから見て、後ろへ ax - e.x0、前へ e.x1 - ax 広がる。o.m[0] が負なら左右が逆になる
                var left = o.m[0] < 0 ? e.x1 - ax : ax - e.x0;
                var right = o.m[0] < 0 ? ax - e.x0 : e.x1 - ax;
                for (var k = 0; k < spots.length; k++) out[k] = spots[k][0] - left >= zone.x && spots[k][0] + right <= zone.x + zone.w - 1 ? 1 : 0;
                return out;
            });
        } else if (zone.line && (z.rows || zone.hold)) {
            fits = [1, -1].map(function (s) {
                return Uint8Array.from(spots, function (q) {
                    if (z.rows && q[1] + envs[envOf(q[3], q[4], walks ? s : 0)].low > z.rows[1]) return 0;
                    var name = drawnName(sp, d, M, q[4], restName(sp, d));
                    var o = gripOn(sp, d, M, zone, q[4], orientation(sp, [q[3][0] * s, q[3][1] * s], q[4], facingOf(sp, name), name));
                    var ft = walks && o.ok && !o.top ? feetOf(sp, o.set, name, M.belly) : null;
                    if (!ft) return 1;
                    // 描いた向きの列 c が、線の上で来る所
                    var ax = o.feet ? o.ax : o.set === 'opp' ? sp.oax : sp.ax;
                    var on = function (c) {
                        return o.m[2] ? q[1] + o.m[2] * (c - ax) : q[0] + o.m[0] * (c - ax);
                    };
                    if (z.rows && on((ft.x0 + ft.x1) / 2) < z.rows[0]) return 0;
                    if (!zone.hold) return 1;
                    // 足は、幅の 5 分の 1 と 2 ドットの長い方まで足場の外に出てよい
                    var over = Math.max(2, Math.floor((ft.x1 - ft.x0 + 1) / 5));
                    var ends = [on(ft.x0), on(ft.x1)];
                    return Math.min(ends[0], ends[1]) >= zone.hold[0] - over && Math.max(ends[0], ends[1]) <= zone.hold[1] + over ? 1 : 0;
                });
            });
        }
        var at = spots.map(function (q) {
            if (!walks) {
                var e0 = envOf(q[3], q[4], 0);
                return [q[0], q[1], q[2], e0, e0];
            }
            return [q[0], q[1], q[2], envOf(q[3], q[4], 1), envOf(q[3], q[4], -1)];
        });
        return { at: at, walk: walk, fits: fits, area: null, envs: envs, pts: zone.line ? zone.line.pts : null, step: zone.line ? zone.line.step : null };
    }
    // field_plan.js が計画に使用する絵の寸法。絵 json を decodedOf で読み、結果をキャッシュする。読めなければ null
    //   x0・x1: 待機の 1 枚目で、不透明な画素がある左右の端。不透明な画素がなければ絵の両端。ax: 接地点の列
    //   lift: 止まった飛ぶものを持ち上げる量
    //   fp: 地面と線で 1 匹が占める当たり。fpArea: 水と空で 1 匹が占める当たり。perched: 止まった姿の名前。rest: 休む姿の名前
    function measure(json) {
        var sp = decodedOf(json, json && json.key);
        if (!sp) return null;
        if (!sp.cache.measure) {
            var e = extentOf(sp, 'main', resolveAnim(sp, 'idle'));
            sp.cache.measure = {
                x0: e ? e.x0 : 0,
                x1: e ? e.x1 : sp.w - 1,
                ax: sp.ax,
                lift: sp.lift,
                hop: hopLength(sp, MOTIONS.hop),
                fp: footprint(sp, { kind: 'ground' }),
                fpArea: footprint(sp, { kind: 'air' }),
                perched: PERCH_ANIMS.slice(),
                rest: restName(sp, { rest: true }),
            };
        }
        return sp.cache.measure;
    }

    // すべてのフィールドを一括で一時停止するか再開する。WCAG 2.2.2 の一時停止に当たり、後で mount するフィールドもその状態で始める。
    // 一時停止している間も、触れる操作とラベルは使用できる。opts.remember が false でなければ localStorage の 'fauna-paused' に保存し、
    // 次に開いたときも一時停止したまま始まる。ページにあるボタンの表示を合わせるため、'fauna:pause' のイベントを送る
    function setPaused(on, opts) {
        on = !!on;
        globalPaused = on;
        if (!opts || opts.remember !== false) {
            try {
                if (on) global.localStorage.setItem(PAUSE_KEY, '1');
                else global.localStorage.removeItem(PAUSE_KEY);
            } catch (e) {
                /* プライベートモードなど保存できない環境では、このページを開いている間のみ一時停止する */
            }
        }
        LIVE.slice().forEach(function (st) {
            st.setPaused(on);
        });
        try {
            if (doc && typeof global.CustomEvent === 'function') doc.dispatchEvent(new global.CustomEvent('fauna:pause', { detail: { paused: on } }));
        } catch (e) {
            /* イベントを送れない環境では送らない */
        }
    }

    global.Fauna = {
        mount: mount,
        read: read,
        load: load,
        paint: paint,
        sciNodes: sciNodes,
        setPaused: setPaused,
        isPaused: function () {
            return globalPaused;
        },
        // mount の tone と同じ寄せ方を、[r, g, b] の 1 色に掛ける。地形の色を生き物と同じに寄せるため。寄せ方がなければ昼の色のまま
        tone: function (day, night, t) {
            var d = parseHex(day);
            var tone = toneOf(t);
            return d && tone ? toneRgb(d, parseHex(night), tone) : d;
        },
        // field_plan.js が絵の寸法を読む
        measure: measure,
        // field_plan.js が範囲を占有するときに使用する。説明は reach の注
        reach: reach,
        tempoOf: tempoOf,
        DEFAULT_FPS: DEFAULT_FPS,
        MOTIONS: MOTIONS,
        TEMPOS: TEMPOS,
        // 静止した絵のプレビューを同じ長さで回すために読む
        TICK_HZ: TICK_HZ,
    };
})(window);
