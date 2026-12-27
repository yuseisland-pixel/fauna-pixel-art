/*
 * フィールドでどの種をどの区画に配置するかを決定する。field_terrain.js の後、field.js の前に読む。
 * 表示するかと表示の仕方は FieldConditions.effect の効果で決定する。w が 0 の種は表示せず、w の高い種から先に区画を選択する。
 * 同じ場所を分け合う種の順は日替わりにする。
 * 配置はこのファイルのみが決定する。1 匹ごとに、ほかの生き物と重ならない範囲を占有の格子で割り当て、fauna.js には範囲を 1 匹に 1 つの区画で渡す。
 * 特定の種・画面の幅・区画に合わせた条件を書かない。手順は layout の注に書いた。
 *
 *   var p = FieldPlan.plan(data, { W, conditions: cond, tail: function (band) { return 19; } });
 *   p.stages: [{ band, t, data, zones, order, max, movers, homes, owner }]   // 段ごと。order は fauna.js が配置する順。
 *                                                                          // homes は key ごとの {sites, owner}、owner は占有の格子
 *   p.choice: { band, movers: [上の段, 下の段] }               // bands が 'one' で 2 つの候補から選択したときのみ
 *   FieldPlan.effects(data, cond);                              // 生き物ごとの効果
 *
 * - tail は段ごとに下の余白を返す関数で、frame と sky は field_terrain.js の build へそのまま渡す。bands が 'one' なら 2 段に積む幅でも 1 段にする。
 * - seen に key ごとのラベルを表示した回数を渡すと、まだ表示されていない種を先に配置する。上書きで除外された種は seen があっても表示しない
 * - 生き物は、favor が真なら w が 1 を超える種と同じく先に配置する。favor は候補に含めるかを変えないので、
 *   w が 0 になる条件では表示しない。隠れ場所で休む種の扱いも変えない
 */
(function (root) {
    'use strict';
    var T = root.FieldTerrain;
    var F = root.Fauna;
    // 隠れ場所で休む姿を月ごとに何匹まで表示するか。ほかの月は HIDE_CAP_OTHER
    var HIDE_CAP = { 11: 2, 12: 3, 1: 3, 2: 3, 3: 2 };
    var HIDE_CAP_OTHER = 2;
    // 隠れ場所の名前。field_terrain.js が空洞を掘れる所と同じ
    var SHELTERS = { log: 1, litter: 1, stone: 1, root: 1, soil: 1, mud: 1 };
    // rest の絵がない種が入る隠れ場所。根のあいだと土と泥の中は体と同じサイズの箱になり、起きた姿のままでは休む姿に見えないので除外する
    var SLEEP_SITES_AWAKE = ['log', 'stone'];
    // w を出現の割合に使用しない場面。網のクモと走光性のあるガは w が 0 を超える最初の 1 種を表示する
    var BY_PRESENCE = { web: 1, light_trap: 1 };

    // 表にない motion は、fauna.js の Stage.motionOf と同じく walk として扱う
    function motionOf(d) {
        return F.MOTIONS[d.motion] || F.MOTIONS.walk;
    }
    function kindsOf(d) {
        return motionOf(d).kinds;
    }
    function isFlyer(d) {
        return !!motionOf(d).fly;
    }
    function has(d, h) {
        return (d.habitats || []).indexOf(h) >= 0;
    }
    // 飛ぶ種が止まってよい区画の kind。cast の perch、絵の perch の順に見て、なければ地面と線。水面は、浮いた姿の絵がある種のみ
    function perchKinds(d, sp) {
        if (Array.isArray(d.perch)) return d.perch;
        if (sp && Array.isArray(sp.perch)) return sp.perch;
        var out = ['ground', 'path'];
        if (sp && sp.anims && (sp.anims.swim || sp.anims.float)) out.push('surface');
        return out;
    }
    // 生き物 d に書いてある、要素 factor が値 value のときの効果を返す。種の表を探し、なければグループの表を探す。
    // なければ null
    function ownEffect(d, factor, value) {
        return root.FieldConditions.writtenFor(d, factor, value);
    }
    // 今の月に隠れ場所で越冬する種なら、入る隠れ場所の配列を返す。ほかは null
    function hiddenSites(d, month) {
        var e = ownEffect(d, 'season', month);
        if (!e || e.mode !== 'hidden' || !Array.isArray(e.shelter)) return null;
        var sites = e.shelter.filter(function (s) {
            return SHELTERS[s] === 1;
        });
        return sites.length ? sites : null;
    }
    // 生き物ごとの効果を key で引く表。FieldConditions は呼ばれたときに読む
    function effectsOf(acts, cond) {
        var FC = root.FieldConditions;
        var ec = FC.normalize(cond || {});
        var out = {};
        acts.forEach(function (d) {
            out[d.key] = FC.effect(d, ec);
        });
        return out;
    }
    // 計画が使用する効果。上書きで下げた値の抽選を日と種ごとの乱数で 1 回のみ行い、当たれば base、外れれば w を 0 にする。活動している
    // 種と見える所で休んでいる種のうち、base が 1 未満の種は layout が決定する。越冬は時間帯と天気に
    // よらないので、越冬中の姿は季節の行で下げた値の比のみで決定する
    function plannedEffects(acts, cond) {
        var eff = effectsOf(acts, cond);
        var month = monthOf(cond);
        acts.forEach(function (d) {
            var e = eff[d.key];
            var winter = hiddenSites(d, month);
            var season = winter ? ownEffect(d, 'season', month) : null;
            var cut = season && season.cap ? season : null;
            if (e.thin == null && !cut) return;
            var presence = winter || e.mode === 'hidden' || BY_PRESENCE[d.scene] === 1;
            if (!presence && orderW(e) < 1) return;
            var rate = winter ? (cut ? root.FieldConditions.thinOf(cut) : 1) : presence ? e.thin : e.w;
            var seed = dayOf(cond) + '|' + d.key;
            eff[d.key] = copy(e, { w: orderW(e) > 0 && dayRand(seed)() < rate ? orderW(e) : 0 });
        });
        return eff;
    }
    // tier と順に使用する w。plannedEffects で当たった種は下げた行がないときの w
    function orderW(e) {
        return e.base != null ? e.base : e.w;
    }
    // mode が active の効果が指定する絵のうち、fauna.js の pose へ渡す名前。idle と move は計画が pace にし、glide は fauna.js がいつも弧に描くので渡さない
    function activeAnim(e, sp) {
        var name = e && e.mode === 'active' ? e.anim : null;
        if (!name || name === 'idle' || name === 'move' || name === 'glide') return null;
        return sp && sp.anims && sp.anims[name] ? name : null;
    }
    function shelterOf(e) {
        return (e.shelter || []).filter(function (s) {
            return SHELTERS[s] === 1;
        });
    }
    // フィールドでの出現場所。field_habitats がなければ habitats を使用し、habitat_months が month を含まない場所は除外する
    function fieldHabitats(d, month) {
        var hs = Array.isArray(d.field_habitats) && d.field_habitats.length ? d.field_habitats : d.habitats || [];
        var hm = d.habitat_months && typeof d.habitat_months === 'object' ? d.habitat_months : null;
        if (!hm) return hs;
        return hs.filter(function (h) {
            return !Array.isArray(hm[h]) || hm[h].indexOf(month) >= 0;
        });
    }
    function dayOf(cond) {
        return String((cond && cond.clock) || '').slice(0, 10);
    }
    function monthOf(cond) {
        var m = Number(cond && cond.month);
        return m >= 1 && m <= 12 ? m | 0 : new Date().getMonth() + 1;
    }
    function stepSeed(cond) {
        return dayOf(cond) + '|' + cond.time + '|' + (cond.weather || 'clear');
    }
    function dayRand(seedText) {
        var h = 2166136261;
        for (var i = 0; i < seedText.length; i++) {
            h ^= seedText.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return function () {
            h = Math.imul(h ^ (h >>> 15), 2246822507);
            h = Math.imul(h ^ (h >>> 13), 3266489909);
            h ^= h >>> 16;
            return (h >>> 0) / 4294967296;
        };
    }
    function shuffle(list, rand) {
        var out = list.slice();
        for (var i = out.length - 1; i > 0; i--) {
            var j = Math.floor(rand() * (i + 1));
            var t = out[i];
            out[i] = out[j];
            out[j] = t;
        }
        return out;
    }
    function byWeight(list, eff) {
        return list
            .map(function (d, i) {
                return { d: d, i: i };
            })
            .sort(function (p, q) {
                return orderW(eff[q.d.key]) - orderW(eff[p.d.key]) || p.i - q.i;
            })
            .map(function (o) {
                return o.d;
            });
    }
    function copy(o, extra) {
        var c = {};
        Object.keys(o).forEach(function (k) {
            c[k] = o[k];
        });
        Object.keys(extra || {}).forEach(function (k) {
            c[k] = extra[k];
        });
        return c;
    }

    // 絵の接地点 [x, y]。絵には必ず anchor がある。tools/lib/assets.py の check_sprite が検査する
    function anchorOf(sp) {
        return sp.anchor;
    }
    function eachOpaque(sp, rows, fn) {
        rows.forEach(function (row, y) {
            for (var x = 0; x < row.length; x++) {
                if (sp.legend[row.charAt(x)] != null) fn(x, y);
            }
        });
    }
    // 見えている体が接地点から広がる範囲をドットで返す。names に挙げたアニメの全フレームを合わせる
    function extents(sp, names) {
        var ax = anchorOf(sp)[0];
        var ay = anchorOf(sp)[1];
        var e = { L: 0, R: 0, U: 0, D: 0 };
        var any = false;
        (names || ['idle', 'move']).forEach(function (n) {
            var an = sp.anims && sp.anims[n];
            if (!an) return;
            an.frames.forEach(function (rows) {
                eachOpaque(sp, rows, function (x, y) {
                    any = true;
                    e.L = Math.max(e.L, ax - x);
                    e.R = Math.max(e.R, x - ax);
                    e.U = Math.max(e.U, ay - y);
                    e.D = Math.max(e.D, y - ay);
                });
            });
        });
        return any ? e : { L: ax, R: sp.w - 1 - ax, U: ay, D: sp.h - 1 - ay };
    }
    function idleFacing(sp) {
        var an = sp.anims && sp.anims.idle;
        return (an && an.facing) || sp.facing;
    }
    function isTopView(sp) {
        var f = idleFacing(sp);
        return f === 'up' || f === 'down';
    }
    // 休む姿の絵を生成する。1 枚を待機と移動の両方に使用し、見えている矩形に切り詰めて接地点をいちばん下の行にする
    function restSprite(sp, key, animName) {
        var an = (sp.anims && sp.anims[animName]) || sp.anims.idle;
        var rows = an.frames[0];
        var x0 = sp.w;
        var x1 = -1;
        var y0 = sp.h;
        var y1 = -1;
        eachOpaque(sp, rows, function (x, y) {
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
        });
        if (x1 < 0) return null;
        var cut = rows.slice(y0, y1 + 1).map(function (row) {
            return row.slice(x0, x1 + 1);
        });
        var ax = clampN(anchorOf(sp)[0] - x0, 0, x1 - x0);
        var frame = { fps: 1, frames: [cut] };
        if (an.facing) frame.facing = an.facing;
        return {
            key: key,
            w: x1 - x0 + 1,
            h: y1 - y0 + 1,
            anchor: [ax, y1 - y0],
            facing: an.facing || sp.facing,
            mirror: false,
            legend: sp.legend,
            anims: { idle: frame, move: frame },
        };
    }
    function clampN(v, a, b) {
        return v < a ? a : v > b ? b : v;
    }

    // ───────── 地形を組む前に場面を決定する ─────────
    // 走光性のあるガは夜のみ表示し、止まった姿を背面から描いた活動している種から最初の 1 種を選択する
    function pickMoth(acts, eff, sprites, night) {
        if (!night) return null;
        return (
            acts.filter(function (d) {
                return eff[d.key].w > 0 && eff[d.key].mode === 'active' && d.scene === 'light_trap' && isTopView(sprites[d.key]);
            })[0] || null
        );
    }
    // 網のクモから最初の 1 種を選択する。網の中心から移動しないので、見える所で休んでいる種も網を張る
    function pickSpider(acts, eff, sprites) {
        return acts.filter(function (d) {
            return eff[d.key].w > 0 && eff[d.key].mode !== 'hidden' && d.scene === 'web' && isTopView(sprites[d.key]);
        })[0];
    }
    function hasRest(sp) {
        return !!(sp.anims && sp.anims.rest);
    }
    function sitesFor(sp, shelter) {
        if (hasRest(sp)) return shelter;
        return shelter.filter(function (s) {
            return SLEEP_SITES_AWAKE.indexOf(s) >= 0;
        });
    }
    // 隠れ場所で休む種を選択する。越冬する種はほかと別の乱数で先に選択し、同じ月の昼と夜で同じ顔ぶれにする。ほかは w の降順で、
    // 同じ w の中は日替わり。fits(list) は、掘る順に並べた list の種がどれも空洞に入るか。seen は循環でラベルを表示した回数。
    // seen があればまだ表示していない種を先に選択するので、同じ月の昼と夜でも顔ぶれが変わる
    function pickSleepers(acts, eff, sprites, month, day, fits, seen) {
        var hiders = acts.filter(function (d) {
            var e = eff[d.key];
            return e.w > 0 && e.mode === 'hidden' && sitesFor(sprites[d.key], hiddenSites(d, month) || shelterOf(e)).length > 0;
        });
        var winter = shuffle(
            hiders.filter(function (d) {
                return !!hiddenSites(d, month);
            }),
            dayRand(day + 'winter'),
        );
        var sleepers = winter.concat(
            byWeight(
                shuffle(
                    hiders.filter(function (d) {
                        return !hiddenSites(d, month);
                    }),
                    dayRand(day + 'rest'),
                ),
                eff,
            ),
        );
        var cap = HIDE_CAP[month] || HIDE_CAP_OTHER;
        var groupOf = function (d) {
            return d.group;
        };
        // rest の絵がなく倒木と石の下にのみ入る種を先に掘る
        var carveOrder = function (list) {
            return list.slice().sort(function (p, q) {
                return (hasRest(sprites[p.key]) ? 1 : 0) - (hasRest(sprites[q.key]) ? 1 : 0);
            });
        };
        // group が偏らないように 1 匹ずつ回し、越冬する種で先に枠を埋める。時間帯や天気で隠れる種が先に枠を埋めると、同じ日の中で
        // 越冬中の姿が変わるため。空洞に入らない種は飛ばす
        var picked = [];
        var take = function (d) {
            if (picked.length < cap && picked.indexOf(d) < 0 && fits(carveOrder(picked.concat([d])))) picked.push(d);
        };
        // 循環では活動している種と同じく、まだラベルを表示していない種を先に回す。越冬する種が枠より多いと、1 周で表示されない種が生じるため
        var turns = function (list) {
            if (!seen) return roundRobin(list, groupOf);
            var fresh = function (d) {
                return !seen[d.key];
            };
            return roundRobin(list.filter(fresh), groupOf).concat(
                roundRobin(
                    list.filter(function (d) {
                        return !fresh(d);
                    }),
                    groupOf,
                ),
            );
        };
        turns(winter).forEach(take);
        turns(sleepers).forEach(take);
        return carveOrder(picked);
    }
    function scene(data, o) {
        var specs = T.bandSpecs(o.W);
        var two = specs.length > 1;
        var cond = o.conditions || {};
        var month = monthOf(cond);
        var sprites = data.sprites || {};
        var acts = (data.actors || []).filter(function (d) {
            return d && d.key && sprites[d.key];
        });
        var eff = o.effects;
        var meadowBand = null;
        var forestBand = null;
        specs.forEach(function (sp, i) {
            if (sp.names.indexOf('meadow') >= 0) meadowBand = two ? i : null;
            if (sp.names.indexOf('forest') >= 0) forestBand = two ? i : null;
        });
        var moth = pickMoth(acts, eff, sprites, !!cond.night);
        var spider = pickSpider(acts, eff, sprites);
        var ids = two ? [0, 1] : [null];
        var out = {};
        var mothExt = moth ? extents(sprites[moth.key], ['idle']) : null;
        ids.forEach(function (bi) {
            var meadowHere = bi === meadowBand;
            out[bi == null ? 'one' : bi] = { trap: meadowHere && !!moth, mothExt: mothExt, web: meadowHere && !!spider, rests: [] };
        });
        // 段 ids[n] で地形が空洞を掘れる所。layout と同じ引数で休む生き物を含めずに組む。bands が 'one' の候補は、
        // どちらも layout が最初に組む段として組む。必要になった段のみを組む
        var sites = {};
        var sitesOf = function (n) {
            var bi = ids[n];
            if (!sites[n]) sites[n] = preparedOf(o, terrainArgs(o, bi, bi !== 1 || o.bands === 'one', copy(out[bi == null ? 'one' : bi], { rests: [] }))).restSites;
            return sites[n];
        };
        // 隠れる種 d を地形に渡す値。番号 i は並べた後に付与し、休む姿の絵を生成できなければ null
        var made = {};
        var restOf = function (d) {
            if (made[d.key] !== undefined) return made[d.key];
            var e = eff[d.key];
            var anims = sprites[d.key].anims;
            var anim = e.anim && anims && anims[e.anim] ? e.anim : hasRest(sprites[d.key]) ? 'rest' : 'idle';
            // 越冬する種の隠れ場所は季節の行で決定する。時間帯と天気の行で変えると、同じ日の中で越冬中の姿が入る空洞が変わるため
            var where = sitesFor(sprites[d.key], hiddenSites(d, month) || shelterOf(e));
            var sp = restSprite(sprites[d.key], d.key + '__rest', anim);
            // 土の中で越冬する種は草地の段、ほかは川と林の段に配置する
            made[d.key] = sp ? { key: sp.key, base: d, sprite: sp, ext: extents(sp, ['idle']), sites: where, band: where[0] === 'soil' ? meadowBand : forestBand, why: hiddenSites(d, month) ? 'winter' : 'hide' } : null;
            return made[d.key];
        };
        var restsOf = function (list) {
            var rs = [];
            list.forEach(function (d) {
                var r = restOf(d);
                if (r) rs.push(copy({ i: rs.length }, r));
            });
            return rs;
        };
        // 掘る順に並べた list の種がどれも空洞に入るかを、地形の carveRests と同じ方法で段ごとに掘って判定する
        var fits = function (list) {
            var rs = restsOf(list);
            if (rs.length < list.length) return false;
            return ids.every(function (bi, n) {
                var mine = rs.filter(function (r) {
                    return bi == null || r.band === bi;
                });
                if (!mine.length) return true;
                var done = T.carvedRests(sitesOf(n), mine);
                return mine.every(function (r) {
                    return done[r.i];
                });
            });
        };
        var rests = restsOf(pickSleepers(acts, eff, sprites, month, dayOf(cond), fits, o.seen));
        ids.forEach(function (bi) {
            out[bi == null ? 'one' : bi].rests = rests.filter(function (r) {
                return bi == null || r.band === bi;
            });
        });
        return { bands: out, moth: moth, spider: spider, rests: rests };
    }
    // ───────── 場所に種を合わせる ─────────

    // 場所 z にこの種が来てよいかを、生息地・動き方・絵の向きで見る。体が入るかと、ほかの種がいるかは別に見る
    function matches(d, sp, z) {
        var fly = isFlyer(d);
        if (z.keys) return z.keys.indexOf(d.key) >= 0;
        if (z.web || z.trap) return false; // 網と幕には場面で決定した種のみを配置する
        if (fly && z.groundOnly) return false;
        if (!fly && z.flyOnly) return false;
        // fit のない地面は大木の根元で、根際から生えるキノコを配置する場所。移動する種は配置しない
        if (!fly && z.kind === 'ground' && !z.fit && d.motion !== 'sway') return false;
        // 飛ぶ種は止まってよい kind の場所にのみ止まる
        if (fly && z.kind !== 'air' && (z.perch === false || perchKinds(d, sp).indexOf(z.kind) < 0)) return false;
        var low = z.kind === 'water' && isBottomFish(d);
        // 底にいる種は、水底 bed のある水にのみ配置する
        if (low && !z.bed) return false;
        var base = (fly && z.flyBase) || (low && z.bottomBase) || z.base || [];
        var ok = base.some(function (h) {
            return has(d, h);
        });
        if (!ok) return false;
        if (kindsOf(d).indexOf(z.kind) < 0) return false;
        if (z.view && z.kind !== 'air') {
            if ((z.view === 'top') !== isTopView(sp)) return false;
        }
        // 生息地に海を含む鳥は海の上のみを飛ぶ
        if (fly && z.kind === 'air' && has(d, 'sea') && (z.base || []).indexOf('sea') < 0) return false;
        return true;
    }
    var WALKERS = { walk: 1, crawl: 1, sidestep: 1, dash: 1, slither: 1 };
    // 歩く・這う種が接地点を移動できる範囲はこのドット数より狭くしない
    var MIN_RUN = 16;
    // 移動できる範囲の下限。fauna.js は 3 ドット未満の先へ歩かず、泳がない。範囲のどこにいても 3 ドット先がある長さにする
    var MOVE_RUN = 6;
    // 枝や低木などの細い足場 hold に配置する、歩く種と跳ぶ種の体の幅の上限。足場の幅に対する比
    var HOLD_SPAN = 1.6;
    // 範囲と範囲の間に空けるドット数
    var MARGIN = 4;
    // 飛ぶ種 1 匹に予約する止まり場の数の上限
    var PERCHES = 3;
    // 飛ぶ種が止まる所で、止まった体と世界の端の間に空けるドット数
    var EDGE_GAP = 3;
    // 生息地に空か海を含む鳥か。止まり場がなくても飛び続けられる
    function seaOrSkyBird(d) {
        return has(d, 'sky') || has(d, 'sea');
    }
    function isBottomFish(d) {
        return d.motion === 'swim' && F.tempoOf(d) === 'bottom';
    }
    // 区画は z: の後に区画の id を続けた生息地の名前で fauna.js に渡す
    function zoneHabitat(id) {
        return 'z:' + id;
    }
    // 場所 z から fauna.js に渡す区画へ写す欄
    var ZONE_KEYS = ['x', 'y', 'w', 'h', 'points', 'up', 'side', 'dir', 'view', 'cover', 'z', 'perch', 'maxSlope', 'face', 'hold', 'tilt', 'rows', 'bed'];
    function zoneFor(z, shape) {
        var out = { kind: z.kind };
        ZONE_KEYS.forEach(function (k) {
            if (z[k] != null) out[k] = z[k];
        });
        if (typeof z.fit === 'string') out.fit = z.fit;
        Object.keys(shape || {}).forEach(function (k) {
            out[k] = shape[k];
        });
        return out;
    }
    // 移動しない植物とキノコの絵は、鏡に写さず描いた向きのまま fauna.js に渡す
    var DRAWN = new WeakMap();
    function drawnOnly(sp) {
        var c = DRAWN.get(sp);
        if (!c) {
            c = copy(sp, { mirror: false, anims_other: undefined });
            DRAWN.set(sp, c);
        }
        return c;
    }
    // 場所 z を種 d が使用するときの形を、fauna.js に渡す区画の {x, y, w, h} か {points} で返す。体が入らなければ null。
    // ほかの種がいるかは見ない。e は待機か休む姿で体が接地点から広がる範囲
    function shapeFor(t, z, d, sp, e) {
        var f = z.fit && typeof z.fit === 'object' ? z.fit : null;
        var fly = isFlyer(d);
        // 飛ぶ種は、止まった体と EDGE_GAP の余白が世界の中に収まる所にのみ配置し、画面の縁で嘴や翅が切れないようにする。
        // ここでは場所の両端を見て、接地点ごとの判定は fitIn が行う
        if (fly && z.kind !== 'air') {
            var reachF = Math.max(e.L, e.R) + EDGE_GAP;
            var zx0 = z.points ? Math.min.apply(null, z.points.map(function (p) { return p[0]; })) : z.x;
            var zx1 = z.points ? Math.max.apply(null, z.points.map(function (p) { return p[0]; })) : z.x + (z.w || 1) - 1;
            if (zx1 - reachF < 0 || zx0 + reachF > t.W - 1) return null;
            // bodyIn があれば止まった体がその x の範囲に収まる点のみを使用し、磯の棚より右の崖に体がかからないようにする
            if (z.bodyIn && z.points) {
                var Eb = Math.max(e.L, e.R);
                var kept = z.points.filter(function (p) {
                    return p[0] - Eb >= z.bodyIn[0] && p[0] + Eb <= z.bodyIn[1];
                });
                if (!kept.length) return null;
                if (kept.length < z.points.length) return { points: kept, up: z.up || 'left' };
            }
        }
        if (!f) {
            if (z.kind === 'water' && !fly && (sp.w > z.w || sp.h > z.h)) return null;
            if (z.hold && (WALKERS[d.motion] || d.motion === 'hop')) {
                var m = F.measure(sp);
                if (m.x1 - m.x0 + 1 > HOLD_SPAN * (z.hold[1] - z.hold[0] + 1)) return null;
            }
            return {};
        }
        var E = Math.max(e.L, e.R);
        if (f.type === 'support') {
            // 体が支えの上に収まる接地点の範囲。はみ出しは 2 ドットまで許し、向きを変えない植物とキノコは描いた向きで計る
            var still = d.motion === 'sway';
            var cutL = (still ? e.L : E) - 2;
            var cutR = (still ? e.R : E) - 2;
            if (f.pts) {
                var pts = f.pts.slice(Math.max(0, cutL), f.pts.length - Math.max(0, cutR));
                return pts.length >= 2 ? { points: pts, up: 'left' } : null;
            }
            var a = f.x0 + cutL;
            var b2 = f.x1 - cutR;
            return b2 >= a ? { x: a, y: f.y, w: b2 - a + 1, h: 1 } : null;
        }
        if (f.type === 'water') {
            var r = T.fitWater(t, f.region, e, f.prefer, f.rows, f.climb);
            if (!r || (f.region.floor && r.w < 6)) return null;
            return { x: r.x, y: r.y, w: r.w, h: r.h, fit: 'anchor' };
        }
        if (f.type === 'sheet') {
            var xa = f.x0 + E;
            var xb = f.x1 - E;
            var lo2 = f.y0 + e.U;
            var hi2 = f.y1 - e.D;
            if (xb < xa - 4 || hi2 < lo2) return null;
            if (xb <= xa) {
                xa = Math.round((xa + xb) / 2);
                xb = xa + 1;
            }
            // ガは灯りのすぐ下にある f.top に、なければ布の真ん中に配置する
            var y = f.top ? lo2 : Math.round((lo2 + hi2) / 2);
            return { points: [[xa, y], [xb, y]], up: 'left' };
        }
        return {};
    }

    // ───────── 占有の格子 ─────────
    // 段ごとに、世界と同じサイズの格子で画素を占有する生き物の番号を保持する。0 は空き。生き物の範囲は、fauna.js の Fauna.reach が
    // 返す接地点と体の広がりから求める。pre と preU は行ごとの累積で、横の範囲に占有された画素があるかを引き算 1 回で判定する。
    // 空洞で休む生き物の画素は under にも書き、preU で数える。空洞は地面の中にあり、地表の種とは土で隔てられているので、
    // 地表の種は空洞の画素に重ならなければよく、間に MARGIN を空けなくてよい

    function newGrid(W, H) {
        return { W: W, H: H, owner: new Uint16Array(W * H), under: new Uint8Array(W * H), pre: new Int32Array((W + 1) * H), preU: new Int32Array((W + 1) * H), next: 1 };
    }
    // 行 y の x0〜x1 に、pre（地表の種。under が真なら空洞の種）が数える画素があるか。世界の外は空きとする
    function rowBusy(g, y, x0, x1, under) {
        if (y < 0 || y >= g.H) return false;
        if (x0 < 0) x0 = 0;
        if (x1 > g.W - 1) x1 = g.W - 1;
        if (x1 < x0) return false;
        var b = y * (g.W + 1);
        var pre = under ? g.preU : g.pre;
        return pre[b + x1 + 1] - pre[b + x0] > 0;
    }
    // 行 y の x0〜x1 で空いている画素を id にする。書いた行を rows に記録する。under は空洞で休む生き物か
    function fillRow(g, y, x0, x1, id, rows, under) {
        if (y < 0 || y >= g.H) return;
        if (x0 < 0) x0 = 0;
        if (x1 > g.W - 1) x1 = g.W - 1;
        var b = y * g.W;
        for (var x = x0; x <= x1; x++) {
            if (g.owner[b + x]) continue;
            g.owner[b + x] = id;
            g.under[b + x] = under ? 1 : 0;
        }
        if (x1 >= x0) rows[y] = true;
    }
    function reprefix(g, rows) {
        Object.keys(rows).forEach(function (k) {
            var y = Number(k);
            var b = y * (g.W + 1);
            var o = y * g.W;
            var n = 0;
            var u = 0;
            g.pre[b] = 0;
            g.preU[b] = 0;
            for (var x = 0; x < g.W; x++) {
                if (g.owner[o + x]) {
                    if (g.under[o + x]) u++;
                    else n++;
                }
                g.pre[b + x + 1] = n;
                g.preU[b + x + 1] = u;
            }
        });
    }
    // 体の広がり rows を上下左右に MARGIN ドット広げた範囲。絵ごとに保存した rows に結果を保存する
    function widen(rows) {
        if (rows.wide) return rows.wide;
        if (!rows.length) return rows;
        var by = {};
        rows.forEach(function (r) {
            by[r[0]] = r;
        });
        var out = [];
        for (var y = rows[0][0] - MARGIN; y <= rows[rows.length - 1][0] + MARGIN; y++) {
            var lo = Infinity;
            var hi = -Infinity;
            for (var k = -MARGIN; k <= MARGIN; k++) {
                var r = by[y + k];
                if (!r) continue;
                if (r[1] < lo) lo = r[1];
                if (r[2] > hi) hi = r[2];
            }
            if (lo <= hi) out.push([y, lo - MARGIN, hi + MARGIN]);
        }
        rows.wide = out;
        return out;
    }
    // 範囲 k0〜k1 で、向き s の体が来る接地点の範囲 [a0, a1]。s は 0 が点の順、1 が逆。Fauna.reach の walk がなければ範囲の全体。
    // fauna.js の walkSpan と同じく、範囲が残らなければ真ん中の 1 点
    function dirRange(r, k0, k1, s) {
        if (!r.walk) return [k0, k1];
        var a0 = Math.ceil(k0 + r.walk.lo[s]);
        var a1 = Math.floor(k1 - r.walk.hi[s]);
        if (a0 > a1) {
            var m = Math.round((k0 + k1) / 2);
            return [m, m];
        }
        return [a0, a1];
    }
    // 接地点 k に向き s の体を配置できるか。区画の fit に収まり、MARGIN を含めてほかの生き物の画素に掛からないこと。
    // walk のない種はどの接地点にも両方の向きで来るので、両方の向きが fit に収まる点のみを使用する
    function spotFree(g, r, k, s) {
        if (r.fits && !(r.fits[s][k] && (r.walk || r.fits[1 - s][k]))) return false;
        var p = r.at[k];
        var body = r.envs[p[3 + s]];
        var rows = widen(body);
        var i;
        for (i = 0; i < rows.length; i++) {
            if (rowBusy(g, p[1] + rows[i][0], p[0] + rows[i][1], p[0] + rows[i][2])) return false;
        }
        for (i = 0; i < body.length; i++) {
            if (rowBusy(g, p[1] + body[i][0], p[0] + body[i][1], p[0] + body[i][2], true)) return false;
        }
        return true;
    }
    // reach の結果 r のうち、接地点 k0〜k1（水と空は範囲の全体）を範囲にしたときに体が描かれうる画素ごとに fn(y, x0, x1) を呼ぶ。
    // wide なら MARGIN を含める
    function eachSpan(r, k0, k1, wide, fn) {
        if (r.area) {
            var rows = wide ? widen(r.envs[0]) : r.envs[0];
            for (var y = r.area.y0; y <= r.area.y1; y++) {
                for (var i = 0; i < rows.length; i++) fn(y + rows[i][0], r.area.x0 + rows[i][1], r.area.x1 + rows[i][2]);
            }
            return;
        }
        for (var s = 0; s < (r.walk ? 2 : 1); s++) {
            var rg = dirRange(r, k0, k1, s);
            for (var k = rg[0]; k <= rg[1]; k++) {
                var p = r.at[k];
                var rs = wide ? widen(r.envs[p[3 + s]]) : r.envs[p[3 + s]];
                for (var j = 0; j < rs.length; j++) fn(p[1] + rs[j][0], p[0] + rs[j][1], p[0] + rs[j][2]);
            }
        }
    }
    function spansFree(g, r, k0, k1) {
        var ok = true;
        eachSpan(r, k0, k1, true, function (y, x0, x1) {
            if (ok && rowBusy(g, y, x0, x1)) ok = false;
        });
        eachSpan(r, k0, k1, false, function (y, x0, x1) {
            if (ok && rowBusy(g, y, x0, x1, true)) ok = false;
        });
        return ok;
    }
    // fit が占有する画素を番号 id にする。under は空洞で休む生き物か
    function claim(g, fit, id, under) {
        var rows = {};
        eachSpan(fit.r2, 0, fit.r2.at ? fit.r2.at.length - 1 : 0, false, function (y, x0, x1) {
            fillRow(g, y, x0, x1, id, rows, under);
        });
        reprefix(g, rows);
        fit.rows = rows;
        fit.id = id;
    }
    // claim が占有した画素を空きに戻す
    function unclaim(g, fit) {
        Object.keys(fit.rows || {}).forEach(function (k) {
            var o = Number(k) * g.W;
            for (var x = 0; x < g.W; x++) if (g.owner[o + x] === fit.id) g.owner[o + x] = 0;
        });
        reprefix(g, fit.rows || {});
    }

    // 接地点 k が、線の段差の途中にあるか。fauna.js は、段差の途中を、生き物を配置する所と道の終わりにしない
    function onStep(r, k) {
        return !!r.step && !!r.step[r.at[k][2]];
    }
    // 接地点 k を範囲の端にできるか。way は範囲の内側への向き。段差の途中は端にしない。移動する歩く種と跳ぶ種は、fauna.js の walkSpan が
    // 向きごとに trims 狭めた端も見る。片方の向きの端のみが段差の途中だと、振り向いた後に進める長さが足りなくなる
    function isEnd(r, k, way, trims) {
        return (
            !onStep(r, k) &&
            trims.every(function (n) {
                return !onStep(r, k + way * Math.ceil(n));
            })
        );
    }
    // 範囲 k0〜k1 の両端を、範囲の端にできる接地点まで狭める
    function footed(q, k0, k1) {
        while (k0 < k1 && !isEnd(q.r, k0, 1, q.trims.lo)) k0++;
        while (k1 > k0 && !isEnd(q.r, k1, -1, q.trims.hi)) k1--;
        return [k0, k1];
    }
    // 接地点の範囲 k0〜k1 を fauna.js に渡す区画にする。spec は場所の全体を表す区画、r はその reach。場所の fit と rows は
    // 接地点の範囲に反映済みなので渡さない。段差の途中の点は、fauna.js が同じ点を加えるので渡さない
    function sliceZone(spec, r, k0, k1) {
        var out = copy(spec);
        delete out.fit;
        delete out.rows;
        var a = r.at[k0];
        var b = r.at[k1];
        if (r.pts && spec.points) {
            out.points = r.pts.slice(a[2], b[2] + 1).filter(function (p, k) {
                return !r.step[a[2] + k];
            });
        } else if (r.pts) {
            // 矩形から引いた線。縦の線は下から上へ並ぶ。1 点でも向きが変わらないように dir を指定する
            var vertical = a[0] === b[0] && a[1] !== b[1] ? true : a[1] === b[1] && a[0] !== b[0] ? false : spec.dir ? spec.dir === 'v' : (spec.h || 1) > (spec.w || 1);
            out.dir = vertical ? 'v' : 'h';
            out.x = Math.min(a[0], b[0]);
            out.y = Math.min(a[1], b[1]);
            out.w = vertical ? 1 : Math.abs(b[0] - a[0]) + 1;
            out.h = vertical ? Math.abs(b[1] - a[1]) + 1 : 1;
        } else {
            out.x = a[0];
            out.y = a[1];
            out.w = b[0] - a[0] + 1;
            out.h = 1;
        }
        return out;
    }
    // 範囲を決定した後の確認。fauna.js が渡す区画から求める接地点が need 以上あり、体が空いた画素に収まることを見る。
    // 占有はしない。戻り値は claim に渡す値で、だめなら null
    function settle(st, q, k0, k1) {
        var zone = q.r.area ? q.spec : sliceZone(q.spec, q.r, k0, k1);
        var r2 = q.r.area ? q.r : F.reach(q.d, q.sp, zone, st.t.W, st.t.H);
        if (!r2) return null;
        if (r2.at && r2.at.length < q.need) return null;
        if (!spansFree(st.grid, r2, 0, r2.at ? r2.at.length - 1 : 0)) return null;
        return { st: st, z: q.z, q: q, k0: k0, k1: k1, zone: zone, r2: r2 };
    }
    // 場所の接地点ごとに、向き s の体を配置できるかを調べる関数を返す。結果は保存し、占有の格子が変わったら reset() で捨てる。
    // avoid は区画の横の範囲で、移動しない種はここに配置しない
    function spotsOf(g, r, avoid) {
        var memo = [{}, {}];
        var test = function (k, s) {
            if (k < 0 || k >= r.at.length) return false;
            if (!(k in memo[s])) {
                var p = r.at[k];
                var off =
                    avoid &&
                    avoid.some(function (av) {
                        return p[0] >= av[0] && p[0] <= av[1];
                    });
                memo[s][k] = !off && spotFree(g, r, k, s);
            }
            return memo[s][k];
        };
        // 範囲 k0〜k1 に配置できるか。向きごとに、体が来る接地点を全部見る
        test.range = function (k0, k1) {
            if (k0 < 0 || k1 >= r.at.length || k1 < k0) return false;
            for (var s = 0; s < (r.walk ? 2 : 1); s++) {
                var rg = dirRange(r, k0, k1, s);
                for (var k = rg[0]; k <= rg[1]; k++) if (!test(k, s)) return false;
            }
            return true;
        };
        test.reset = function () {
            memo = [{}, {}];
        };
        return test;
    }
    // 飛ぶ姿の体が、接地点から左右に広がるドット数の長い方。Fauna.reach が空の区画で返す体から求め、計画の間保存する
    function wingOf(S, st, d, sp) {
        var key = d.key + '|' + d.motion;
        if (!(key in S.wing)) {
            var r = F.reach(d, sp, { id: 'wing', kind: 'air', x: 0, y: 0, w: st.t.W, h: st.t.H }, st.t.W, st.t.H);
            var n = 0;
            if (r) {
                r.envs[0].forEach(function (row) {
                    n = Math.max(n, -row[1], row[2]);
                });
            }
            S.wing[key] = n;
        }
        return S.wing[key];
    }
    // 場所の全体の reach を保存するキー。plain は、絵を変えずに渡すか。fauna.js は habitats から tempo を決定し、泳ぐ種は tempo で
    // 泳ぎ出る範囲が変わるので、条件の効果で habitats を置き換えた種は別に保存する。描く絵が変わる rest と pose も同じ
    function reachKey(band, zoneId, d, plain) {
        return [band, zoneId, d.key, d.motion, d.rest || '', d.pose || '', plain ? 0 : 1, (d.habitats || []).join(',')].join('|');
    }
    // 種を場所 z に配置する範囲を探す。占有はしない。o は {d, sp: fauna.js に渡す値, need: 接地点の数の下限で、なければ needOf の値,
    // still: 移動しないか, want: 取る数, at: 寄せる位置 0〜1, end: 端から探すときの向き, dry: 範囲が取れるかのみを知りたいか}。
    // 戻り値は claim に渡す値で、配置できなければ null。dry なら、範囲が取れたときに true を返す。値の tight は、移動できる長さがないか
    function fitIn(S, st, z, d, sp, e, o) {
        var fit = rangeIn(S, st, z, d, sp, e, o);
        // 1 回跳べる長さのない枝と低木には、待機の姿のまま移動しない種として配置する
        if (fit || o.still || d.motion !== 'hop' || !z.hold) return fit;
        fit = rangeIn(S, st, z, d, sp, e, copy(o, { d: copy(o.d, { rest: 'idle' }), still: true }));
        if (fit && !o.dry) fit.tight = true;
        return fit;
    }
    function rangeIn(S, st, z, d, sp, e, o) {
        // 休む姿が待機の姿より下がる種は、休む間は地面に配置しない。幹か枝につかまって休む姿は、地面では足と尾が土に重なる
        if (z.kind === 'ground' && d.rest && !isFlyer(d) && e.D > bodyExt(S, d.key).D) return null;
        var shape = shapeFor(st.t, z, d, sp, e);
        if (!shape) return null;
        var spec = copy({ id: z.id + '~' + d.key, habitat: zoneHabitat(z.id + '~' + d.key), site: z.id }, zoneFor(z, shape));
        // 場所の全体の reach は占有によらないので、計画の間保存する
        var rkey = reachKey(st.band, z.id, o.d, o.sp === sp);
        var r = rkey in S.reach ? S.reach[rkey] : (S.reach[rkey] = F.reach(o.d, o.sp, spec, st.t.W, st.t.H));
        if (!r) return null;
        var need = o.need || needOf(d, sp, z, o.still, r);
        var q = { z: z, spec: spec, r: r, d: o.d, sp: o.sp, need: need, trims: (!o.still && r.walk) || { lo: [], hi: [] } };
        if (r.area) {
            if (o.dry) return true;
            // 水の中で泳ぐ範囲が need に足りなくても、体が入れば配置する
            var held = settle(st, q, 0, 0);
            if (held) held.tight = r.area.span < need;
            return held;
        }
        var n = r.at.length;
        if (n < need) return null;
        // 移動しない種は、場所の avoid に配置しない。飛ぶ種は、止まった体と余白が世界に収まり、飛び立つ体と降りる体も世界に収まる
        // 接地点にのみ止まる。shapeFor は場所の両端のみを見るので、接地点ごとにここで見る
        var off = need === 1 && Array.isArray(z.avoid) ? z.avoid.slice() : [];
        if (isFlyer(d) && z.kind !== 'air') {
            var edge = Math.max(Math.max(e.L, e.R) + EDGE_GAP, wingOf(S, st, o.d, o.sp));
            off.push([-Infinity, edge - 1], [st.t.W - edge, Infinity]);
        }
        q.free = spotsOf(st.grid, r, off.length ? off : null);
        // need の長さを配置できる始まり k0 を探す。at があればその位置に近い順、なければ end の端から順。終わり k1 は、need の長さから先で、
        // 範囲の端にできる最初の接地点
        var k0 = -1;
        var k1 = -1;
        var starts = function (c) {
            k1 = c + need - 1;
            while (k1 < n && !isEnd(r, k1, -1, q.trims.hi)) k1++;
            return k1 < n && isEnd(r, c, 1, q.trims.lo) && q.free.range(c, k1);
        };
        var last = n - need;
        if (o.at != null) {
            var want0 = clampN(Math.round(o.at * (n - 1) - (need - 1) / 2), 0, last);
            for (var dk = 0; dk <= last && k0 < 0; dk++) {
                if (want0 - dk >= 0 && starts(want0 - dk)) k0 = want0 - dk;
                else if (dk && want0 + dk <= last && starts(want0 + dk)) k0 = want0 + dk;
            }
        } else {
            for (var j = 0; j <= last && k0 < 0; j++) {
                var c = o.end > 0 ? last - j : j;
                if (starts(c)) k0 = c;
            }
        }
        if (k0 < 0) return null;
        if (o.dry) return true;
        // want まで、両側へ 1 点ずつ広げる
        var more = true;
        while (more && k1 - k0 + 1 < (o.want || 0)) {
            more = false;
            if (k1 - k0 + 1 < o.want && q.free.range(k0, k1 + 1)) {
                k1++;
                more = true;
            }
            if (k1 - k0 + 1 < o.want && q.free.range(k0 - 1, k1)) {
                k0--;
                more = true;
            }
        }
        var ends = footed(q, k0, k1);
        return settle(st, q, ends[0], ends[1]);
    }
    // 接地点の数の下限。r は場所の全体の reach。歩く種は MIN_RUN か場所の run で、跳ぶ種は 1 回跳べる長さ。fauna.js の walkSpan は、
    // 振り向く体に合わせて範囲を turn 狭める。狭めた後にも MOVE_RUN が残る長さにする。泳ぐ種は MOVE_RUN。移動しない種は 1 点。
    // 線の上では、体を支えられるように、当たりの 2.25 分の 1 より長くする。hold か rows がある線では、足が乗る接地点を reach が
    // 決定するので、歩く種と跳ぶ種には長さを加えない。横歩きの種の足は reach が見ないので、長さを加える
    function needOf(d, sp, z, still, r) {
        if (isFlyer(d)) return 1;
        var m = F.measure(sp);
        var hops = d.motion === 'hop';
        var turn = r.walk ? Math.ceil(r.walk.lo[0] + r.walk.hi[0]) : 0;
        var n = 1;
        if (!still && hops) n = m.hop + turn + 1;
        else if (!still && WALKERS[d.motion] && z.kind !== 'water') n = Math.max(z.run || MIN_RUN, turn + MOVE_RUN);
        else if (!still && z.kind === 'water') n = MOVE_RUN;
        if (z.kind === 'path' && !((z.hold || z.rows) && r.walk)) n = Math.max(n, Math.floor(m.fp / 2.25) + 1);
        return n;
    }

    // ───────── 計画 ─────────
    // bands が 'one' で移動する生き物の数が同じとき、川と林がある下の段を選択する時間帯。この時間帯は日替わりにしない
    var LATE = { sunset: 1, dusk: 1, night: 1, late_night: 1, predawn: 1 };

    // bands が 'one' のときに表示する段を返す。0 は海辺がある上の段、1 は川と林がある下の段で、移動する生き物の数 movers が多い方を表示する
    function chooseBand(movers, cond) {
        var late = LATE[T.look(cond).key] === 1;
        // 夜明けから夕方は、どちらの候補にも移動する生き物がいて、少ない方が多い方の半分以上なら日替わりにする。数の比は毎日ほぼ同じなので、
        // 日替わりにしないと同じ段ばかり表示される
        var few = Math.min(movers[0], movers[1]);
        if (!late && few >= 1 && 2 * few >= Math.max(movers[0], movers[1])) return dayRand(dayOf(cond) + '|band')() < 0.5 ? 0 : 1;
        if (movers[0] !== movers[1]) return movers[1] > movers[0] ? 1 : 0;
        return late ? 1 : 0;
    }

    function plan(data, o) {
        var specs = T.bandSpecs(o.W);
        var cond = o.conditions || {};
        var sprites = data.sprites || {};
        var eff = plannedEffects(
            (data.actors || []).filter(function (d) {
                return d && d.key && sprites[d.key];
            }),
            cond,
        );
        // built は builtOf が組んだ地形を保存する表で、この計画の間のみ使用する
        o = copy(o, { built: {} });
        var sc = scene(data, copy(o, { effects: eff }));
        // bands が 'one' なら、2 段に積む幅でも 2 つの段をそれぞれ 1 段として計画して chooseBand で選択し、場面は 2 段のときと同じにする
        if (o.bands === 'one' && specs.length > 1) {
            var tries = T.bandSpecs(o.W, 'one').map(function (sp) {
                return layout(data, o, eff, sc, [sp.band], true);
            });
            var movers = tries.map(function (p) {
                return p.stages[0].movers;
            });
            var pick = chooseBand(movers, cond);
            var out = tries[pick];
            out.choice = { band: pick, movers: movers };
            return out;
        }
        return layout(data, o, eff, sc, specs.length > 1 ? [0, 1] : [null], specs.length > 1);
    }

    // ───────── 計画中の状態 ─────────
    // layout の各手順は startLayout が作成する状態 S を読み書きする。段 st の grid は占有の格子、zones は fauna.js に渡す区画、
    // homes は種の key ごとの {sites, owner}、fits は占有した範囲

    // 引数 a で地物までを組んだ地形を返す。1 回の計画の中で同じ引数なら 1 回のみ組む。scene が空洞を掘れる所を調べるために組んだ地形を、
    // builtOf が仕上げて layout に渡す。地物は scene の rests によらない
    function preparedOf(o, a) {
        var key = [a.width, a.tail, a.band, a.bands, a.frame, a.sky, a.scene.trap, a.scene.web, JSON.stringify(a.scene.mothExt || null)].join('|');
        var memo = o.built || (o.built = {});
        return memo[key] || (memo[key] = T.prepare(a));
    }
    // 引数 a の地形を返す。地物までを組んだ地形に、scene の rests の空洞を掘って仕上げる。1 回の計画の中で、段ごとの rests は 1 通り
    function builtOf(o, a) {
        return T.finish(preparedOf(o, a), a.scene);
    }
    // 段 bi の地形を組む引数。first は layout が最初に組む段か、s は場面が段ごとに決定した値。scene も同じ引数で組む
    function terrainArgs(o, bi, first, s) {
        return {
            width: o.W,
            conditions: o.conditions || {},
            tail: o.tail ? o.tail(bi) : 19,
            band: bi,
            // bands が 'one' の候補は高さを統一した候補の形で組む
            bands: o.bands,
            scene: { trap: s.trap, web: s.web, rests: s.rests, mothExt: s.mothExt },
            // field.js の fit 'screen' では枠の線を描かず、いちばん上の段より上に空の行を加える
            frame: o.frame,
            sky: first ? o.sky : 0,
        };
    }

    // bandIds の段ごとに世界を組んだ状態。1 段に収まる幅では bandIds は [null]。narrow は 2 段に積む幅の段で、bands が 'one' の候補も含む
    function startLayout(data, o, eff, sc, bandIds, narrow) {
        var cond = o.conditions || {};
        var night = !!cond.night;
        var stages = bandIds.map(function (bi, si) {
            var s = sc.bands[bi == null ? 'one' : bi];
            var t = builtOf(o, terrainArgs(o, bi, si === 0, s));
            // bare は何も占有していない格子で、ほかの種がいなければ配置できるかを見るために使用する
            return { band: bi, t: t, scene: s, actors: [], zones: {}, order: [], homes: {}, fits: [], air: {}, perchers: [], hoverers: [], grid: newGrid(t.W, t.H), bare: { band: bi, t: t, grid: newGrid(t.W, t.H) } };
        });
        var big = !narrow; // PC と、1 段に収まる幅
        var secs = {};
        // 顔ぶれと場所の乱数の種。日と昼夜ごとに変える
        var day = dayOf(cond) + (night ? 'night' : 'day');
        stages.forEach(function (st, si) {
            st.t.bands.forEach(function (b) {
                b.secs.forEach(function (sec) {
                    var w = sec.x1 - sec.x0;
                    // 区画 sec に配置する数は幅 36 ドットに 1 匹まで。泳ぐ種と植物とキノコを除き、待機か休む姿で体の幅が 40 ドット以上ある種は
                    // 1 区画 2 匹、幅 180 ドット以上の区画では 3 匹まで
                    secs[sec.id] = { id: sec.id, name: sec.name, w: w, stage: si, cap: Math.max(1, Math.round(w / 36)), n: 0, big: 0, bigCap: w >= 180 ? 3 : 2 };
                });
            });
            st.fly = 0;
            st.flyCap = big ? (o.W >= 600 ? 4 : 3) : 2;
        });
        return {
            data: data,
            o: o,
            eff: eff,
            sc: sc,
            sprites: data.sprites || {},
            cond: cond,
            month: monthOf(cond),
            night: night,
            narrow: narrow,
            two: bandIds.length > 1,
            stages: stages,
            secs: secs,
            day: day,
            rand: dayRand(day),
            picked: {},
            ext: {},
            drawn: {},
            room: {},
            reach: {},
            wing: {},
        };
    }
    // 体の広がりは待機の姿か休む姿で計り、跳ぶ姿の脚と羽ばたきは含めない。rest は fauna.js に渡す値で、休まない種は渡さない
    function bodyExt(S, key, rest) {
        var name = typeof rest === 'string' ? rest : rest ? F.measure(S.sprites[key]).rest : 'idle';
        var memo = key + '|' + name;
        return S.ext[memo] || (S.ext[memo] = extents(S.sprites[key], [name]));
    }
    function zonesOf(st) {
        return st.t.zones;
    }
    // fit の範囲を占有し、fauna.js に渡す区画を段に追加する。種の番号は 1 匹に 1 つで、飛ぶ種は止まり場ごとに同じ番号を使用する。
    // under は空洞で休む生き物か。戻り値は区画の id
    function take(st, key, fit, under) {
        var home = st.homes[key] || (st.homes[key] = { sites: [], owner: st.grid.next++ });
        claim(st.grid, fit, home.owner, under);
        st.zones[fit.zone.id] = fit.zone;
        st.fits.push(fit);
        fit.key = key;
        if (home.sites.indexOf(fit.z.id) < 0) home.sites.push(fit.z.id);
        return fit.zone.id;
    }
    // 空の場所 z は占有せず、飛ぶ種どうしで共有する。蛇行して飛ぶ種 d に縦の余地が足りなければ、区画を上へ広げる。戻り値は区画の id
    function share(st, d, sp, z) {
        var key = d.key;
        var air = st.zones[z.id] || (st.zones[z.id] = copy({ id: z.id, habitat: zoneHabitat(z.id), site: z.id }, zoneFor(z, {})));
        var r = F.reach(d, sp, air, st.t.W, st.t.H);
        var rise = r && r.area ? Math.max(0, Math.min(r.area.lack, air.y - EDGE_GAP)) : 0;
        air.y -= rise;
        air.h += rise;
        var home = st.homes[key] || (st.homes[key] = { sites: [], owner: st.grid.next++ });
        if (home.sites.indexOf(z.id) < 0) home.sites.push(z.id);
        return z.id;
    }
    function put(S, st, d, zoneIds, extra) {
        S.picked[d.key] = true;
        var a = copy(d, copy(extra || {}, { habitats: zoneIds.map(zoneHabitat) }));
        // tempo のない種は、fauna.js が habitats から tempo を決定する。habitats を区画の id にすると結果が変わるので、元の habitats で
        // 決定した値を渡す。'none' は TEMPOS にない名前なので、tempo なしになる
        if (typeof d.tempo !== 'string' && (d.motion === 'fly' || d.motion === 'swim')) a.tempo = F.tempoOf(d) || 'none';
        // 空と海の鳥と、生息地に空か海を含む dart の種には sky を加え、止まり場がなくても飛び続けられるようにする
        if ((d.motion === 'fly' || d.motion === 'dart') && seaOrSkyBird(d)) a.habitats = a.habitats.concat(['sky']);
        // 生息地に空を含まない海の鳥は、止まり場のない段で画面の外へ移動する回を減らす。fauna.js が loiter を見る
        if (d.motion === 'fly' && has(d, 'sea') && !has(d, 'sky')) a.loiter = true;
        var pose = activeAnim(S.eff[d.key], S.sprites[d.key]);
        if (pose) a.pose = pose;
        st.actors.push(a);
        st.order.push(a.key);
        // 植物・菌・休む姿・底でじっとする魚のほかを移動する生き物として数える。飛ぶ種の段と bands の候補を選択するときに使用する
        if (a.motion !== 'sway' && !a.resting && !a.rest && !isBottomFish(a)) st.movers = (st.movers || 0) + 1;
    }
    // 休む効果か、mode が active で絵が idle の効果なら、飛ぶ種を止まり場で休ませる {rest, cross} を返す。ほかは null
    function stillOf(S, d, sp) {
        var ef = S.eff[d.key];
        if (ef.mode === 'rest') return { rest: ef.anim && sp.anims && sp.anims[ef.anim] ? ef.anim : true, cross: false };
        return ef.anim === 'idle' ? { rest: 'idle', cross: false } : null;
    }
    // 場所 z に、ほかの種がいなければ種 d を配置できるか。何も占有していない格子で fitIn を呼び、結果を計画の間保存する。
    // still は移動しないか
    function roomIn(S, st, z, d, sp, e, still) {
        var key = st.band + '|' + z.id + '|' + d.key + '|' + (still ? 1 : 0);
        if (!(key in S.room)) {
            var plant = d.motion === 'sway';
            if (isFlyer(d) && z.kind === 'air') S.room[key] = !!F.reach(d, sp, copy({ id: z.id, habitat: zoneHabitat(z.id) }, zoneFor(z, {})), st.t.W, st.t.H);
            else S.room[key] = !!fitIn(S, st.bare, z, d, sp, e, { d: d, sp: plant ? drawnOnly(sp) : sp, still: still || plant, end: 1, dry: true });
        }
        return S.room[key];
    }
    // この世界に、生息地・動き方・形の合う場所があるか。ほかの種が使用しているかは見ず、休む飛ぶ種は止まり場のみを見る
    function fitsSomewhere(S, d, sp, e, resting) {
        return S.stages.some(function (st) {
            return zonesOf(st).some(function (z) {
                if (resting && isFlyer(d) && z.kind === 'air') return false;
                return matches(d, sp, z) && roomIn(S, st, z, d, sp, e, resting);
            });
        });
    }
    // list を keyOf が返す値ごとに組に分類し、組から 1 つずつ順に取り出した配列を返す。組の順番は list に最初に現れた順で、組の中は list の順番
    function roundRobin(list, keyOf) {
        var byKey = {};
        var keys = [];
        list.forEach(function (d) {
            var k = keyOf(d);
            if (!byKey[k]) {
                byKey[k] = [];
                keys.push(k);
            }
            byKey[k].push(d);
        });
        var out = [];
        for (var r = 0, more = true; more; r++) {
            more = false;
            keys.forEach(function (k) {
                if (byKey[k][r]) {
                    out.push(byKey[k][r]);
                    more = true;
                }
            });
        }
        return out;
    }

    // ───────── 計画の手順 ─────────
    // 1) 空洞を掘れた休む生き物。空洞の中の 1 点を占有する
    function placeRests(S) {
        S.stages.forEach(function (st) {
            st.t.rests.forEach(function (r) {
                var rr = S.sc.rests[r.i];
                if (!rr) return;
                var z = zonesOf(st).filter(function (q) {
                    return q.id === r.zone;
                })[0];
                if (!z) return;
                var d = copy(rr.base, { key: rr.key, motion: 'sway' });
                var fit = fitIn(S, st, z, d, rr.sprite, rr.ext, { d: d, sp: rr.sprite, need: 1 });
                if (!fit) return;
                st.restSprites = st.restSprites || {};
                st.restSprites[rr.key] = rr.sprite;
                fit.hard = true;
                put(S, st, copy(rr.base, { key: rr.key }), [take(st, rr.key, fit, true)], { motion: 'sway', resting: rr.why, base_key: rr.base.key });
            });
        });
    }

    // 2) 場面で決定したガとクモ。ほかの種より先に占有する
    function placeScene(S) {
        var sc = S.sc;
        S.stages.forEach(function (st) {
            var md = sc.moth;
            if (md && !S.picked[md.key]) {
                var msp = S.sprites[md.key];
                var still = stillOf(S, md, msp);
                var me = bodyExt(S, md.key, still && still.rest);
                var sheet = null;
                var air = null;
                zonesOf(st).forEach(function (z) {
                    if (z.trap && z.kind === 'path') sheet = z;
                    if (z.trap && z.kind === 'air') air = z;
                });
                // 幕を立てない夜のガは、林にある木の幹へ正面から止まる
                var front =
                    !st.t.trapDrawn &&
                    !S.stages.some(function (s2) {
                        return s2.t.trapDrawn;
                    })
                        ? zonesOf(st).filter(function (z) {
                              return z.role === 'trunk-front' && matches(md, msp, z);
                          })[0]
                        : null;
                var site = st.t.trapDrawn ? sheet : front;
                var fit = site ? fitIn(S, st, site, md, msp, me, { d: still ? copy(md, still) : md, sp: msp, need: 1, want: 2, at: site.at != null ? site.at : 0.5 }) : null;
                if (fit) {
                    var ids = [take(st, md.key, fit)];
                    // 休む効果か絵が idle の効果なら、幕に止まったまま灯りのまわりを飛ばない
                    if (site === sheet && air && !still) ids.push(share(st, md, msp, air));
                    put(S, st, md, ids, still);
                    st.fly++;
                    S.secs[site.sec].n++;
                }
            }
            if (sc.spider && st.t.webs.length && !S.picked[sc.spider.key]) {
                var web = zonesOf(st).filter(function (z) {
                    return z.web;
                })[0];
                // 網の中心から移動しないので、motion を sway にして渡す
                var sd = copy(sc.spider, { motion: 'sway' });
                var ssp = S.sprites[sc.spider.key];
                var wf = web ? fitIn(S, st, web, sd, ssp, bodyExt(S, sc.spider.key), { d: sd, sp: ssp, need: 1 }) : null;
                if (wf) {
                    wf.hard = true;
                    put(S, st, sc.spider, [take(st, sc.spider.key, wf)], { motion: 'sway' });
                    S.secs[web.sec].n++;
                }
            }
        });
    }

    // 3) 残りの種から候補を選択する。w が 0 の種は表示せず、隠れ場所で休む種は候補に含めない。w が 1 未満の種は、条件ごとに固定した
    // 乱数を使用してその割合で表示する。o.seen でまだ表示されていない種は w が 1 未満でも表示するが、乱数は常に同じ順にするために
    // 引く。表示する種を S.drawn に書き、候補を日替わりの順で返す
    function drawCandidates(S) {
        var o = S.o;
        var eff = S.eff;
        var wr = dayRand(stepSeed(S.cond));
        var was = {};
        (S.data.actors || []).forEach(function (d) {
            if (!d || !d.key || !eff[d.key]) return;
            // 乱数は下げた行がないときと同じ種で引き、下げた行の種は下げた w で比べる。cut の種と plannedEffects で w が 0 になった種には
            // fair が効かない。was は下げた行がなければ表示されたかで、除外された種がいてもほかの種の順を変えないために使用する
            var e = eff[d.key];
            var b = orderW(e);
            var r = b > 0 && b < 1 ? wr() : null;
            var fair = !!o.seen && !o.seen[d.key];
            var cut = e.thin != null && e.w < b;
            S.drawn[d.key] = (r != null ? r < e.w : e.w >= 1) || (e.w > 0 && !cut && fair);
            was[d.key] = (r != null ? r < b : b >= 1) || (b > 0 && fair);
        });
        // 候補には was の種も含め、下げた行で除外された種は場所に配置するときに飛ばす。ほかの種の順は下げた行がないときのままになる
        return shuffle(
            (S.data.actors || []).filter(function (d) {
                return d && d.key && S.sprites[d.key] && !S.picked[d.key] && (was[d.key] || S.drawn[d.key]) && eff[d.key].mode !== 'hidden';
            }),
            S.rand,
        );
    }

    // 合う場所の組が同じ種が場所の数より多いときに、その種どうしの順を日替わりの抽選で変える。重みの順のままでは、重みの低い種がどの日にも配置されない。
    // 先になる見込みは重みの 2 乗に比例し、1 未満の重みは 1 と数える。favor が真の種は、ほかの種より先にする。乱数は種ごとに引き、
    // ほかの種がいるかで変えない。spots は key ごとの合う場所で、空の種の順は変えない。この世界に合う場所のない種と、止まり場のない飛ぶ種が当たる
    function takeTurns(S, ordered, spots) {
        var rivals = {};
        ordered.forEach(function (d, i) {
            var at = spots[d.key].join(' ');
            (rivals[at] = rivals[at] || []).push(i);
        });
        var out = ordered.slice();
        Object.keys(rivals).forEach(function (at) {
            var turns = rivals[at];
            if (!at || turns.length <= spots[ordered[turns[0]].key].length) return;
            turns
                .map(function (i) {
                    var d = ordered[i];
                    var w = Math.max(1, orderW(S.eff[d.key]));
                    return { d: d, after: d.favor === true ? 0 : 1, wait: -Math.log(1 - dayRand(S.day + '|turn|' + d.key)()) / (w * w) };
                })
                .sort(function (p, q) {
                    return p.after - q.after || p.wait - q.wait;
                })
                .forEach(function (x, k) {
                    out[turns[k]] = x.d;
                });
        });
        return out;
    }

    // 候補を配置する順にする。重み → ラベルを表示した回数 → 合う場所の少ない種 → 日替わりの順で、同じ重みの中は group ごとに 1 種ずつ回す。
    // 合う場所の組が同じ種どうしは takeTurns が順を変える。循環では順を変えず、まだ表示されていない種を重みより先にする
    function orderCandidates(S, cands) {
        var o = S.o;
        var eff = S.eff;
        var want = S.night ? 'night' : 'day';
        // tier の順は orderW が 1 を超える種・1 の種・1 未満の種で、その中の順は昼夜の合う種・出現期の短い種・ほかの種。出現期が短いのは出現月が 4 か月以下の種。
        // favor が真の種は、候補に含まれた回のみ orderW が 1 を超える種と同じ tier にする。候補に含まれるかは変えない
        var tier = function (d) {
            var w = orderW(eff[d.key]);
            var t = d.activity === want ? 0 : (d.months || []).length && d.months.length <= 4 ? 1 : 2;
            return (w > 1 || (d.favor === true && w > 0) ? 0 : w >= 1 ? 3 : 6) + t;
        };
        // この世界で種に合う場所。出現場所は、配置するときと同じく moodFor が決定する
        var spots = {};
        cands.forEach(function (d) {
            var a = moodFor(S, d);
            var at = (spots[d.key] = []);
            S.stages.forEach(function (st, si) {
                zonesOf(st).forEach(function (z) {
                    if (isFlyer(d) && z.kind === 'air') return;
                    if (matches(a.d, a.sp, z) && roomIn(S, st, z, a.d, a.sp, a.e, a.resting)) at.push(si + z.id);
                });
            });
        });
        var seenOf = function (d) {
            return (o.seen && o.seen[d.key]) || 0;
        };
        cands = cands
            .map(function (d, i) {
                return { d: d, i: i };
            })
            .sort(function (p, q) {
                return seenOf(p.d) - seenOf(q.d) || spots[p.d.key].length - spots[q.d.key].length || p.i - q.i;
            })
            .map(function (x) {
                return x.d;
            });
        var groupOf = function (d) {
            return d.group;
        };
        var ordered = [];
        [0, 1, 2, 3, 4, 5, 6, 7, 8].forEach(function (tv) {
            ordered = ordered.concat(
                roundRobin(
                    cands.filter(function (d) {
                        return tier(d) === tv;
                    }),
                    groupOf,
                ),
            );
        });
        // 循環ではまだ表示されていない種を tier より先に、合う場所の少ない順に配置する
        if (o.seen) {
            var isNew = function (d) {
                return o.seen[d.key] ? 0 : 1;
            };
            ordered = ordered
                .filter(isNew)
                .sort(function (p, q) {
                    return spots[p.key].length - spots[q.key].length;
                })
                .concat(
                    ordered.filter(function (d) {
                        return !isNew(d);
                    }),
                );
        } else ordered = takeTurns(S, ordered, spots);
        // 飛ぶ種も地上と水の種も、この順のまま配置する。止まり場は 1 匹ごとに占有するので、飛ぶ種を後に回すと止まり場がなくなる
        return ordered;
    }

    // 場所に配置する種の、この条件での出現場所と fauna.js へ渡す mood。戻り値は {d, sp, e, mood, resting}。
    // d は、出現場所の habitats と、描く絵を決定する rest と pose を設定した値で、Fauna.reach が体の範囲を求めるときにも使用する
    function moodFor(S, d0) {
        var ef = S.eff[d0.key];
        var sp = S.sprites[d0.key];
        var fly = isFlyer(d0);
        // mode が rest なら、fauna.js は休む姿のまま移動させない。飛ぶ種は、mode が active で絵が idle の効果のときも止まり場で休み、空を飛び続けない
        var perchIdle = fly && ef.mode !== 'rest' && ef.anim === 'idle';
        var resting = ef.mode === 'rest' || perchIdle;
        var pose = activeAnim(ef, sp);
        var shown = {};
        if (resting) shown.rest = perchIdle ? 'idle' : ef.anim && sp.anims && sp.anims[ef.anim] ? ef.anim : true;
        if (pose) shown.pose = pose;
        var e = bodyExt(S, d0.key, shown.rest);
        // 出現場所は効果の habitats で決定する。効果に habitats がないときと、habitats に合う場所がこの世界にないときは fieldHabitats で決定する
        var fh = fieldHabitats(d0, S.month);
        if (Array.isArray(ef.habitats) && ef.habitats.length && fitsSomewhere(S, copy(d0, copy(shown, { habitats: ef.habitats.slice() })), sp, e, resting)) fh = ef.habitats;
        var d = copy(d0, copy(shown, { habitats: (fh || []).slice() }));
        var mood = {};
        if (ef.pace && ef.pace !== 'normal') mood.pace = ef.pace;
        // mode が active で絵が idle の効果なら、pace を still にして休む時間を長くする
        else if (!resting && ef.anim === 'idle') mood.pace = 'still';
        // 植物の効果で絵が move なら、pace を active にして揺れの間を短くする。glide は fauna.js がいつも弧に描くので渡さない
        else if (!resting && ef.anim === 'move' && d.motion === 'sway' && sp.anims && sp.anims.move) mood.pace = 'active';
        if (ef.speed > 0 && ef.speed !== 1) mood.speed = ef.speed;
        return { d: d, sp: sp, e: e, mood: mood, resting: resting };
    }

    // 空の区画 z に、止まり場のない飛ぶ種をもう 1 匹配置できるか。先に計画した飛ぶ種の当たりの和が、区画の面積の半分を超えない範囲にする。
    // 先に計画した飛ぶ種は、どの空の区画にもいるものとして数える
    function airFree(st, z, sp) {
        var use = st.air[z.id];
        return !use || !use.n || (z.w || 1) * (z.h || 1) * 0.5 - use.load >= F.measure(sp).fpArea;
    }
    // 止まり場のない飛ぶ種が、空で静止するときにいる位置 {z, x, y, r2} を返す。一時停止と動きを減らす設定で、ほかの生き物に重ならない
    // 位置にする。空の場所 airs を順に見て、飛ぶ姿の体と MARGIN がどの範囲にも掛からない接地点を、場所の中ほどに近い順に探す。なければ null
    function airSpot(S, st, d, sp, airs) {
        var g = st.grid;
        for (var k = 0; k < airs.length; k++) {
            var z = airs[k];
            var r = F.reach(d, sp, copy({ id: z.id, habitat: zoneHabitat(z.id) }, zoneFor(z, {})), st.t.W, st.t.H);
            if (!r || !r.area) continue;
            var rows = widen(r.envs[0]);
            var cx = (r.area.x0 + r.area.x1) / 2;
            var cy = (r.area.y0 + r.area.y1) / 2;
            var best = null;
            for (var y = r.area.y0; y <= r.area.y1; y += 2) {
                for (var x = Math.max(r.area.x0, 0); x <= Math.min(r.area.x1, st.t.W - 1); x += 2) {
                    var far = Math.abs(x - cx) + Math.abs(y - cy);
                    if (best && far >= best.far) continue;
                    var free = true;
                    for (var i = 0; i < rows.length && free; i++) {
                        if (rowBusy(g, y + rows[i][0], x + rows[i][1], x + rows[i][2]) || rowBusy(g, y + rows[i][0], x + rows[i][1], x + rows[i][2], true)) free = false;
                    }
                    if (free) best = { z: z, x: x, y: y, far: far, r2: { area: { x0: x, x1: x, y0: y, y1: y, span: 1 }, envs: r.envs } };
                }
            }
            if (best) return best;
        }
        return null;
    }
    // 4) 飛ぶ種。空いている止まり場を 1 か所占有し、合う空の場所をほかの飛ぶ種と共有する。止まり場は、全部の種を配置した後に
    // morePerches が PERCHES か所まで追加する。先に配置した種が何か所も取ると、後の種の止まり場がなくなるため
    function placeFlyer(S, a) {
        var d = a.d;
        var sp = a.sp;
        var e = a.e;
        var mood = a.mood;
        var resting = a.resting;
        // 生息地に空も海も含まない種は止まり場が必要。止まり場がないと、飛び疲れて画面の外へ消えては現れるため
        var needsPerch = !seaOrSkyBird(d);
        // 止まり場で歩くか跳ねる絵がある種は、止まり場を長く取る
        var legs = !!(sp.anims && (sp.anims.walk || sp.anims.hop || sp.anims.jump));
        var perchesIn = function (st) {
            return perchFits(S, st, d, sp, e, legs, {});
        };
        var airsIn = function (st) {
            if (resting) return [];
            return zonesOf(st).filter(function (z) {
                return z.kind === 'air' && matches(d, sp, z) && !!F.reach(d, sp, copy({ id: z.id, habitat: zoneHabitat(z.id) }, zoneFor(z, {})), st.t.W, st.t.H);
            });
        };
        // 合う空か止まり場のある段のうち、飛ぶ種の少ない段を選択する
        var best = null;
        S.stages.forEach(function (st) {
            if (st.fly >= st.flyCap) return;
            var perches = perchesIn(st);
            var airs = airsIn(st);
            if (!perches.length && (resting || needsPerch || !airs.length)) return;
            // 止まり場のない種は、空の区画に空きがある段にのみ配置する
            if (
                !perches.length &&
                !airs.some(function (z) {
                    return airFree(st, z, sp);
                })
            )
                return;
            // 狭い段ではチョウとガは止まる所のある段にのみ配置する。止まれないと吸蜜して翅を閉じた姿が見られないため
            if (d.motion === 'flutter' && !perches.length && S.narrow) return;
            // 冬の狭い画面で片方の段が静止した絵のみにならないように、移動する生き物のいない段を先にする
            var score = st.fly / st.flyCap - perches.length * 0.01 - (S.two && !st.movers ? 1 : 0);
            if (!best || score < best.score) best = { st: st, perches: perches, airs: airs, score: score };
        });
        if (!best) return;
        var st = best.st;
        // 止まり場は motion の prefer が高い生息地の場所から取る。休む種は 1 か所
        var pref = motionOf(d).prefer || {};
        var weight = function (fit) {
            var w = 0;
            (fit.z.base || []).forEach(function (h) {
                if (pref[h] > w) w = pref[h];
            });
            return w;
        };
        var sites = best.perches
            .map(function (fit, i) {
                return { fit: fit, i: i, w: weight(fit) };
            })
            .sort(function (p, q) {
                return q.w - p.w || p.i - q.i;
            });
        var ids = [];
        if (sites.length) ids.push(take(st, d.key, sites[0].fit));
        if (!ids.length && (resting || needsPerch)) return;
        // 止まり場のない種は、空で静止するときにいる位置を、全部の種を配置した後に claimSpots が占有する
        if (!ids.length) st.hoverers.push({ d: d, sp: sp, airs: best.airs });
        // 休まない種には、morePerches が止まり場を追加する
        if (ids.length && !resting) st.perchers.push({ d: d, sp: sp, e: e, legs: legs, weight: weight });
        best.airs.forEach(function (z) {
            ids.push(share(st, d, sp, z));
            var use = st.air[z.id] || (st.air[z.id] = { n: 0, load: 0 });
            use.n++;
            use.load += F.measure(sp).fpArea;
        });
        // 空と海の鳥は画面の外へ横切って戻る。habitats を区画の名前に変えたので明示し、cross の値があればそのままにする。休む鳥は横切らない
        if (!resting && typeof d.cross !== 'boolean' && d.motion === 'fly' && seaOrSkyBird(d)) mood.cross = true;
        if (resting) mood.cross = false;
        put(S, st, d, ids, mood);
        st.fly++;
    }

    // 種 d が段 st で止まれる場所ごとに、占有できる範囲を返す。skip は場所の id の表で、真の場所は見ない
    function perchFits(S, st, d, sp, e, legs, skip) {
        var out = [];
        zonesOf(st).forEach(function (z) {
            if (z.kind === 'air' || skip[z.id] || !matches(d, sp, z)) return;
            var fit = fitIn(S, st, z, d, sp, e, { d: d, sp: sp, need: 1, want: legs ? 12 : 4, at: z.restAt != null ? z.restAt : z.at != null ? z.at : 0.5 });
            if (fit) out.push(fit);
        });
        return out;
    }
    // 配置した飛ぶ種に、空いている止まり場を 1 か所ずつ、PERCHES か所になるまで順に追加する。motion の prefer が高い生息地の場所から取る
    function morePerches(S) {
        S.stages.forEach(function (st) {
            for (var round = 1; round < PERCHES; round++) {
                st.perchers.forEach(function (f) {
                    var home = st.homes[f.d.key];
                    var actor = st.actors.filter(function (q) {
                        return q.key === f.d.key;
                    })[0];
                    if (!home || !actor) return;
                    var skip = {};
                    home.sites.forEach(function (id) {
                        skip[id] = true;
                    });
                    var best = null;
                    perchFits(S, st, f.d, f.sp, f.e, f.legs, skip).forEach(function (fit) {
                        var w = f.weight(fit);
                        if (!best || w > best.w) best = { fit: fit, w: w };
                    });
                    if (best) actor.habitats.push(zoneHabitat(take(st, f.d.key, best.fit)));
                });
            }
        });
    }

    // 5) 地上と水の種。合う場所のうち、数の少ない区画にある場所へ配置する。a は moodFor の戻り値
    function placeGrounded(S, a) {
        var d = a.d;
        var sp = a.sp;
        var e = a.e;
        var still = d.motion === 'sway';
        var isBig = e.L + e.R + 1 >= 40 && d.motion !== 'swim' && !still;
        // 移動しない植物とキノコは、歩く生き物が通り抜けないように体があるものとし、描いた向きのまま配置する
        var spE = still ? drawnOnly(sp) : sp;
        var choice = null;
        S.stages.forEach(function (st) {
            zonesOf(st).forEach(function (z) {
                if (!z.sec || !matches(d, sp, z)) return;
                var s = S.secs[z.sec];
                if (s.n >= s.cap || (isBig && s.big >= s.bigCap)) return;
                var here = st.fits.filter(function (f) {
                    return f.z === z;
                }).length;
                // 1 匹目は場所の右端から、2 匹目は左端から探す。plantAt が left の場所は逆
                var end = (here + (z.plantAt === 'left' ? 1 : 0)) % 2 ? 0 : 1;
                var fit = fitIn(S, st, z, d, sp, e, { d: d, sp: spE, still: still || a.resting, at: z.at, end: end });
                if (!fit) return;
                // 移動できる長さのない水・枝・低木は、ほかに場所がないときのみ使用する。乱数は種と場所ごとに引き、ほかの種がいるかで変えない
                var luck = dayRand(S.day + '|' + d.key + '|' + z.id)();
                var score = (s.n + 0.5) / s.cap + here * 0.3 + luck * 0.2 + (fit.tight ? 10 : 0);
                if (!choice || score < choice.score) choice = { st: st, fit: fit, score: score, s: s };
            });
        });
        if (!choice) return;
        var extra = copy(a.mood);
        if (still) {
            choice.st.still = choice.st.still || {};
            choice.st.still[d.key] = true;
        }
        // 植物・菌と、止まったまま移動しない motion の種は、飛ぶ種が回り込む体にする
        choice.fit.hard = still || !!motionOf(d).stays;
        // 泳ぐ範囲が足りない水では、流れに向かって定位する魚のように、移動の絵のままその場に留まる。跳ぶ種は待機の姿で留まる
        if (choice.fit.tight && !still && !a.resting) {
            if (d.motion === 'hop') extra.rest = 'idle';
            else extra.pace = 'hold';
        }
        // 歩く種と跳ぶ種の範囲は、全部の種を配置した後に grow が広げる
        choice.fit.grows = !still && !a.resting && !extra.rest && !choice.fit.q.r.area;
        put(S, choice.st, d, [take(choice.st, d.key, choice.fit)], extra);
        choice.s.n++;
        if (isBig) choice.s.big++;
    }

    // 6) 歩く種と跳ぶ種の範囲を、隣の範囲か場所の端に当たるまで広げる。同じ場所に 2 匹以上いれば、間を半分ずつにする
    function grow(S) {
        S.stages.forEach(function (st) {
            var bySite = {};
            st.fits.forEach(function (f) {
                if (f.grows) (bySite[f.z.id] = bySite[f.z.id] || []).push(f);
            });
            Object.keys(bySite).forEach(function (id) {
                // 接地点の番号が増える向きに並べる。番号は種ごとに違うので、場所の端から端への向きに沿った位置で比べる
                var a0 = bySite[id][0].q.r.at;
                var dx = a0[a0.length - 1][0] - a0[0][0];
                var dy = a0[a0.length - 1][1] - a0[0][1];
                var along = function (f) {
                    var p = f.q.r.at[f.k0];
                    return p[0] * dx + p[1] * dy;
                };
                var list = bySite[id].sort(function (p, q) {
                    return along(p) - along(q);
                });
                list.forEach(function (f, j) {
                    var q = f.q;
                    var at = q.r.at;
                    // 隣の種との間は、接地点の x と y の中ほどまで
                    var mid = function (g) {
                        var p1 = at[g === list[j - 1] ? f.k0 : f.k1];
                        var p2 = g.q.r.at[g === list[j - 1] ? g.k1 : g.k0];
                        return [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
                    };
                    var prev = j ? mid(list[j - 1]) : null;
                    var next = j < list.length - 1 ? mid(list[j + 1]) : null;
                    var inside = function (k) {
                        var p = at[k];
                        var c0 = at[f.k0];
                        if (prev && (p[0] - prev[0]) * (c0[0] - prev[0]) + (p[1] - prev[1]) * (c0[1] - prev[1]) <= 0) return false;
                        if (next && (p[0] - next[0]) * (c0[0] - next[0]) + (p[1] - next[1]) * (c0[1] - next[1]) <= 0) return false;
                        return true;
                    };
                    unclaim(st.grid, f);
                    q.free.reset();
                    var k0 = f.k0;
                    var k1 = f.k1;
                    var more = true;
                    while (more) {
                        more = false;
                        if (k0 > 0 && inside(k0 - 1) && q.free.range(k0 - 1, k1)) {
                            k0--;
                            more = true;
                        }
                        if (k1 < at.length - 1 && inside(k1 + 1) && q.free.range(k0, k1 + 1)) {
                            k1++;
                            more = true;
                        }
                    }
                    var ends = footed(q, k0, k1);
                    k0 = ends[0];
                    k1 = ends[1];
                    var wider = k0 !== f.k0 || k1 !== f.k1 ? settle(st, q, k0, k1) : null;
                    if (wider) {
                        f.k0 = k0;
                        f.k1 = k1;
                        f.zone = wider.zone;
                        f.r2 = wider.r2;
                        st.zones[f.zone.id] = f.zone;
                    }
                    claim(st.grid, f, f.id);
                });
            });
        });
    }

    // 7) 止まり場のない飛ぶ種が、空で静止するときにいる位置を占有し、生き物の spot で渡す。fauna.js は、一時停止と動きを減らす設定で
    // そこへ移す。歩く種の範囲を広げた後に行い、範囲を狭めない。占有できる位置がなければ、その種を段から除く
    function claimSpots(S) {
        S.stages.forEach(function (st) {
            st.hoverers.forEach(function (h) {
                var key = h.d.key;
                var actor = st.actors.filter(function (q) {
                    return q.key === key;
                })[0];
                if (!actor) return;
                var spot = airSpot(S, st, h.d, h.sp, h.airs);
                if (spot) {
                    var sf = { st: st, z: spot.z, r2: spot.r2, key: key, spot: true };
                    claim(st.grid, sf, st.homes[key].owner);
                    st.fits.push(sf);
                    actor.spot = { zone: spot.z.id, x: spot.x, y: spot.y };
                    return;
                }
                st.actors = st.actors.filter(function (q) {
                    return q !== actor;
                });
                st.order = st.order.filter(function (k) {
                    return k !== key;
                });
                delete st.homes[key];
                st.fly--;
                if (!actor.resting && !actor.rest) st.movers = Math.max(0, (st.movers || 0) - 1);
            });
        });
    }

    // 8) 空の区画に、占有された画素を避ける矩形 avoid を設定する。fauna.js は、絵が avoid に掛かる点を飛ぶ先にしない。
    // 矩形の key は範囲を占有する生き物で、fauna.js はその生き物には適用しない。
    // 矩形は占有した範囲ごとに作成する。止まり場が 2 か所以上ある飛ぶ種も止まり場ごとの矩形にし、間の空を避ける範囲にしない。
    // 範囲ごとの区画には、体を描きうる画素の外接矩形 body を設定する。fauna.js は、飛ぶ種がほかの生き物の body の上を低く横切らないように
    // 道を上げ、移動しない体 hard は回り込む
    function avoidTaken(S) {
        S.stages.forEach(function (st) {
            var g = st.grid;
            st.fits.forEach(function (f) {
                if (!f.zone) return;
                var b = null;
                eachSpan(f.r2, 0, f.r2.at ? f.r2.at.length - 1 : 0, false, function (y, x0, x1) {
                    if (!b) b = [x0, y, x1, y];
                    if (x0 < b[0]) b[0] = x0;
                    if (x1 > b[2]) b[2] = x1;
                    if (y < b[1]) b[1] = y;
                    if (y > b[3]) b[3] = y;
                });
                if (b) f.zone.body = { x: b[0], y: b[1], w: b[2] - b[0] + 1, h: b[3] - b[1] + 1 };
                if (f.hard) f.zone.hard = true;
            });
            Object.keys(st.zones).forEach(function (id) {
                var z = st.zones[id];
                if (z.kind !== 'air') return;
                var zx0 = Math.max(0, z.x);
                var zy0 = Math.max(0, z.y);
                var zx1 = Math.min(g.W, z.x + z.w) - 1;
                var zy1 = Math.min(g.H, z.y + z.h) - 1;
                var rects = [];
                st.fits.forEach(function (f) {
                    var b = null;
                    eachSpan(f.r2, 0, f.r2.at ? f.r2.at.length - 1 : 0, false, function (y, x0, x1) {
                        if (y < zy0 || y > zy1) return;
                        if (x0 < zx0) x0 = zx0;
                        if (x1 > zx1) x1 = zx1;
                        if (x1 < x0) return;
                        if (!b) b = [x0, y, x1, y];
                        if (x0 < b[0]) b[0] = x0;
                        if (x1 > b[2]) b[2] = x1;
                        if (y < b[1]) b[1] = y;
                        if (y > b[3]) b[3] = y;
                    });
                    if (b) rects.push({ x: b[0], y: b[1], w: b[2] - b[0] + 1, h: b[3] - b[1] + 1, key: f.key });
                });
                if (rects.length) z.avoid = rects;
            });
        });
    }

    // 9) 段ごとに fauna.js へ渡すデータ。homes と owner は、種ごとの場所と、画素を占有する種の番号
    function stagePayload(S) {
        var sprites = S.sprites;
        return {
            scene: S.sc,
            stages: S.stages.map(function (st) {
                var spr = copy(sprites, st.restSprites || {});
                Object.keys(st.still || {}).forEach(function (k) {
                    spr[k] = drawnOnly(sprites[k]);
                });
                return {
                    band: st.band,
                    t: st.t,
                    data: copy(S.data, { sprites: spr, actors: st.actors }),
                    zones: Object.keys(st.zones).map(function (k) {
                        return st.zones[k];
                    }),
                    order: st.order.slice(),
                    max: Math.max(1, st.actors.length),
                    movers: st.movers || 0,
                    homes: st.homes,
                    owner: st.grid.owner,
                };
            }),
            secs: S.secs,
        };
    }

    // 段ごとに世界を組み、種を場所に割り当てる。各手順の注には 1) から 9) の番号がある
    function layout(data, o, eff, sc, bandIds, narrow) {
        var S = startLayout(data, o, eff, sc, bandIds, narrow);
        placeRests(S);
        placeScene(S);
        orderCandidates(S, drawCandidates(S)).forEach(function (d0) {
            if (!S.drawn[d0.key]) return;
            var a = moodFor(S, d0);
            if (isFlyer(d0)) placeFlyer(S, a);
            else placeGrounded(S, a);
        });
        morePerches(S);
        grow(S);
        claimSpots(S);
        avoidTaken(S);
        return stagePayload(S);
    }

    // 生き物ごとの効果を key で引く表。thin で決定する前の値で、tools/field/ が使用する
    function effects(data, cond) {
        var sprites = (data && data.sprites) || {};
        return effectsOf(
            ((data && data.actors) || []).filter(function (d) {
                return d && d.key && sprites[d.key];
            }),
            cond || {},
        );
    }

    root.FieldPlan = { plan: plan, effects: effects, extents: extents, reachKey: reachKey, MARGIN: MARGIN, EDGE_GAP: EDGE_GAP };
})(window);
