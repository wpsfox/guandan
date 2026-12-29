/* =========================================================
   掼蛋 · 会盘算的出牌推算
   给三处用：玩家的“提示”按钮、标准和挑战档的电脑玩家、联机房间里的电脑。
   只看自己手里的牌、打出过的牌、各家剩几张，不偷看别人的牌。
   思路：
   1. 先把手里的牌拆成最少的几手（见 hand.js；逢人配能补上的连牌也算），出牌尽量不拆散组合；
   2. 数一数没见过的牌里还有哪些能压住某一手，估出这一手守得住的把握；
   3. 牌少时，把没见过的牌按各种分法分给另外三家，各自模拟到本局结束，
      比较每种出法最后赢的机会。
   同一个局面每次给出的建议相同；连按提示可以在几个方案之间切换。
   电脑玩家按难度给算力（见 LEVELS），并且限时：慢机器上少模拟几种，不卡住画面。
   ========================================================= */
(function (root, factory) {
  const hasRequire = typeof require === "function";
  const api = factory(
    root.GDEngine || (hasRequire ? require("./engine.js") : null),
    root.GDAI || (hasRequire ? require("./ai.js") : null),
    root.GDHand || (hasRequire ? require("./hand.js") : null)
  );
  if (typeof module === "object" && module.exports) module.exports = api;
  root.GDHint = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (E, AI, HAND) {
  "use strict";
  if (!E || !AI || !HAND) throw new Error("GDHint requires GDEngine, GDAI and GDHand");

  const COMBO_TYPES = ["straight", "pairseq", "steel", "fullhouse"];
  const BOMB_TYPES = ["bomb", "jokerbomb", "straightflush"];
  const SEQUENCE_TYPES = ["straight", "pairseq", "steel", "straightflush"];
  const DEFAULTS = {
    simulate: true, // 残局要不要做模拟
    simTotal: 34, // 四家剩牌加起来不超过这么多时做模拟
    simHand: 10, // 自己剩牌不超过这么多时做模拟
    worlds: 24, // 模拟多少种分牌
    options: 6, // 最多比较几个出法
    timeMs: 0, // 模拟最多花多少毫秒（0 = 不限）
    exactCards: 12, // 四家剩牌加起来不超过这么多时，每种分牌不算到底不算完
    exactMs: 8, // 一种分牌算到底最多花这么久，超了这种分牌改用模拟
  };

  // 电脑玩家各档的算力。标准少算一点，挑战算到底；休闲档不用这一套（见 ai.js）。
  const LEVELS = {
    standard: { simulate: true, simTotal: 30, simHand: 9, worlds: 16, options: 6, timeMs: 16, exactCards: 10, exactMs: 5 },
    challenge: { simulate: true, simTotal: 46, simHand: 16, worlds: 48, options: 7, timeMs: 45, exactCards: 12, exactMs: 8 },
  };

  const now =
    typeof performance !== "undefined" && performance.now
      ? () => performance.now()
      : () => Date.now();

  // ---------- 小工具 ----------

  function hashSeed(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** 模拟里电脑玩家会用到随机数：换成固定种子的，同样的局面每次算得一样。 */
  function withRandom(seed, fn) {
    const original = Math.random;
    Math.random = mulberry32(seed);
    try {
      return fn();
    } finally {
      Math.random = original;
    }
  }

  function combinations(n, k) {
    if (n < k) return 0;
    let r = 1;
    for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
    return r;
  }

  // ---------- 局面信息 ----------

  /** 这手牌最少要出几次。逢人配能并进对子、单张的，不单独算一次；deep 时连“逢人配补一手缺牌的连牌 / 三带二”也找出来（慢一些）。 */
  function planHand(cards, level, deep = false) {
    const split = HAND.decompose(cards, level);
    const units = [];
    const wilds = [];
    for (const group of split.groups) {
      if (group.type === "wild") wilds.push(group.cards[0]);
      else units.push(group);
    }
    let plan = simplePlan(units, wilds.length);
    if (deep && wilds.length) plan = withWildPlans(cards, level, wilds, plan);
    return plan;
  }

  function simplePlan(units, wildCount) {
    let room = 0;
    for (const unit of units) {
      if (!SEQUENCE_TYPES.includes(unit.type)) room += Math.max(0, 3 - unit.cards.length);
    }
    return { units, wilds: wildCount, hands: units.length + Math.max(0, wildCount - room) };
  }

  /**
   * 逢人配去补一手缺一两张的顺子、同花顺、连对、钢板或三带二，剩下的牌是不是更少手。
   * hand.js 拆牌时逢人配只并进对子和单张，看不出这种省手的补法。
   */
  function withWildPlans(cards, level, wilds, best) {
    const total = wilds.length;
    const naturals = cards.filter((c) => !E.isWild(c, level));
    const byRank = new Map();
    for (const c of naturals) {
      if (!byRank.has(c.rank)) byRank.set(c.rank, []);
      byRank.get(c.rank).push(c);
    }
    const ofRank = (rank) => byRank.get(rank) || [];
    const rankAt = (value) => (value === 1 ? 14 : value);
    const seen = new Set();

    // 用掉的真牌是 used、逢人配要 need 张：连这一手算上，剩下的最少几手
    const tryPlan = (used, need) => {
      const key = used.map((c) => c.id).sort().join("|") + "#" + need;
      if (seen.has(key)) return;
      seen.add(key);
      const usedIds = new Set(used.map((c) => c.id));
      const rest = cards.filter((c) => !usedIds.has(c.id));
      for (let i = 0; i < need; i++) {
        const index = rest.indexOf(wilds[i]);
        if (index >= 0) rest.splice(index, 1);
      }
      const sub = planHand(rest, level, false);
      const hands = 1 + sub.hands;
      if (hands < best.hands) {
        best = {
          units: [{ type: "combo", cards: [...used, ...wilds.slice(0, need)] }].concat(sub.units),
          wilds: sub.wilds,
          hands,
        };
      }
    };

    // 连着的 span 个点数、每个点数拿 size 张；一个点数都没有的窗口不算
    const windows = (span, size, take) => {
      for (let low = 1; low <= 15 - span; low++) {
        const picked = [];
        let missing = 0;
        let any = false;
        for (let i = 0; i < span; i++) {
          const got = take(rankAt(low + i));
          if (got.length) any = true;
          picked.push(...got);
          missing += size - got.length;
        }
        if (any && missing >= 1 && missing <= total) tryPlan(picked, missing);
      }
    };
    windows(5, 1, (rank) => ofRank(rank).slice(0, 1)); // 顺子
    for (const suit of ["S", "H", "C", "D"]) {
      windows(5, 1, (rank) => ofRank(rank).filter((c) => c.suit === suit).slice(0, 1)); // 同花顺
    }
    windows(3, 2, (rank) => ofRank(rank).slice(0, 2)); // 三连对
    windows(2, 3, (rank) => ofRank(rank).slice(0, 3)); // 钢板
    for (const [tRank, tArr] of byRank) {
      if (tRank >= 16) continue;
      for (const [pRank, pArr] of byRank) {
        if (pRank === tRank || pRank >= 16) continue;
        const need = 3 - Math.min(3, tArr.length) + 2 - Math.min(2, pArr.length);
        if (need >= 1 && need <= total) tryPlan([...tArr.slice(0, 3), ...pArr.slice(0, 2)], need);
      }
    }
    return best;
  }

  function buildContext(game, seat) {
    const level = game.level;
    const players = game.players;
    const hand = players[seat].hand;
    const partnerSeat = (seat + 2) % 4;
    const trick = game.trick;
    const lastPlay = trick && trick.lastPlay ? trick.lastPlay : null;
    const lastPlayer = lastPlay ? trick.lastPlayer : null;
    const played = new Set(game.playedCards.map((c) => c.id));
    const mine = new Set(hand.map((c) => c.id));
    const known = [new Set(), new Set(), new Set(), new Set()];

    // 进贡、还贡时亮过的牌，大家都知道在谁手里
    const tribute = game.tribute;
    if (tribute) {
      for (const item of [...(tribute.entries || []), ...(tribute.logs || [])]) {
        if (!item || !item.card || typeof item.to !== "number") continue;
        if (!played.has(item.card.id) && !mine.has(item.card.id)) known[item.to].add(item.card.id);
      }
    }

    const unseen = E.makeDeck().filter((c) => !played.has(c.id) && !mine.has(c.id));
    // 搭档不会来压我：已经知道在搭档手里的牌不算威胁
    const threatCards = unseen.filter((c) => !known[partnerSeat].has(c.id));
    const unseenRank = new Map();
    for (const card of threatCards) unseenRank.set(card.rank, (unseenRank.get(card.rank) || 0) + 1);

    const opponents = [];
    for (const p of players) {
      if (p.team !== players[seat].team && p.hand.length > 0) {
        opponents.push({ seat: p.seat, count: p.hand.length });
      }
    }

    return {
      game,
      seat,
      level,
      hand,
      myTeam: players[seat].team,
      partnerSeat,
      partnerCount: players[partnerSeat].hand.length,
      opponents,
      oppMin: opponents.length ? Math.min(...opponents.map((o) => o.count)) : 99,
      lastPlayerCount: lastPlayer === null ? 0 : players[lastPlayer].hand.length,
      total: players.reduce((sum, p) => sum + p.hand.length, 0),
      lastPlay,
      lastPlayer,
      leading: !lastPlay,
      partnerLeading: !!lastPlay && lastPlayer === partnerSeat,
      canPass: !!lastPlay && lastPlayer !== seat,
      // 我不出的话，搭档还有没有机会来压
      partnerYetToAct:
        !!lastPlay &&
        players[partnerSeat].hand.length > 0 &&
        lastPlayer !== partnerSeat &&
        !trick.passesBy.has(partnerSeat),
      unseen,
      threatCards,
      unseenRank,
      known,
      // 两种拆法：普通的快，算上逢人配补牌的准（见 planHand）
      fastPlan: planHand(hand, level, false),
      basePlan: planHand(hand, level, true),
      beats: new Map(),
    };
  }

  // ---------- 这手牌守不守得住 ----------

  /** 同样点数搭配的牌，在没见过的牌里有几种拿法。 */
  function multiplicity(cards, ctx) {
    const used = new Map();
    for (const card of cards) {
      if (E.isWild(card, ctx.level)) continue;
      used.set(card.rank, (used.get(card.rank) || 0) + 1);
    }
    let n = 1;
    for (const [rank, k] of used) n *= combinations(ctx.unseenRank.get(rank) || 0, k);
    return n;
  }

  /**
   * 用没见过的牌，一共能拼出多少手压得住这手牌。
   * 返回 { count, size, bombs, bombSize }。
   */
  function beatInfo(play, ctx) {
    const sig = `${play.type}|${play.key}|${play.cards.length}`;
    const cached = ctx.beats.get(sig);
    if (cached) return cached;
    const list = AI.generateCandidates(ctx.threatCards, ctx.level, play);
    let count = 0;
    let bombs = 0;
    let bombSize = 99;
    for (const item of list) {
      const n = multiplicity(item.cards, ctx);
      if (play.bomb || item.play.bomb) {
        bombSize = Math.min(bombSize, item.cards.length);
        if (play.bomb) count += n;
        else bombs += n;
      } else {
        count += n;
      }
    }
    const info = play.bomb ? { count, size: bombSize, bombs: 0, bombSize } : { count, size: play.cards.length, bombs, bombSize };
    ctx.beats.set(sig, info);
    return info;
  }

  /** 这手牌打出去，对手谁也压不住的把握（1 = 肯定没人压得住）。 */
  function holdFor(play, ctx) {
    const info = beatInfo(play, ctx);
    if (!info.count && !info.bombs) return 1;
    const pool = ctx.threatCards.length;
    if (!pool) return 1;
    let lambda = 0;
    for (const o of ctx.opponents) {
      const q = o.count / pool;
      if (o.count >= info.size) lambda += info.count * Math.pow(q, info.size);
      if (info.bombs && o.count >= info.bombSize) lambda += info.bombs * Math.pow(q, info.bombSize);
    }
    return Math.exp(-lambda);
  }

  /**
   * 只剩几张牌（不到 4 张，炸不了）的对手压不住这手牌的把握（1 = 他们肯定压不住）。
   * 判断“这手牌能不能拦住快走完的对手”“搭档的牌挡不挡得住”要看这个：
   * holdFor 把别家手里的炸弹也算成威胁，一张大王都会算成守不住。
   */
  function holdAgainstShort(play, ctx) {
    const info = beatInfo(play, ctx);
    const pool = ctx.threatCards.length;
    if (!pool || play.bomb) return 1;
    let lambda = 0;
    for (const o of ctx.opponents) {
      if (o.count >= 4 || o.count < info.size) continue;
      lambda += info.count * Math.pow(o.count / pool, info.size);
    }
    return lambda ? Math.exp(-lambda) : 1;
  }

  function unitSure(unit, ctx) {
    const play = E.parsePlay(unit.cards, ctx.level);
    if (!play) return false;
    const info = beatInfo(play, ctx);
    return !info.count && !info.bombs;
  }

  // ---------- 给每种出法打分 ----------

  /** 这个出法的底细。hold（守得住的把握）要另外算，见 startAdvise。 */
  function evaluate(candidate, ctx, deep = false) {
    const ids = new Set(candidate.ids);
    const rest = ctx.hand.filter((c) => !ids.has(c.id));
    const restPlan = rest.length ? planHand(rest, ctx.level, deep) : { units: [], wilds: 0, hands: 0 };
    const finish = rest.length === 0;
    const base = deep ? ctx.basePlan : ctx.fastPlan;
    // 手数没变也不等于没损失：拆掉一个炸弹去凑别的牌型，手数不变，威力没了
    let bombBreak = 0;
    for (const unit of base.units) {
      if (!BOMB_TYPES.includes(unit.type)) continue;
      const inside = unit.cards.filter((c) => ids.has(c.id)).length;
      if (inside > 0 && inside < unit.cards.length) bombBreak += unit.type === "straightflush" ? 16 : 30;
    }
    return {
      action: "play",
      cards: candidate.ids.slice(),
      play: candidate.play,
      rest,
      restPlan,
      finish,
      bombBreak,
      delta: finish ? 0 : 1 + restPlan.hands - base.hands,
      hold: 0.5,
      sure: false,
      wilds: candidate.wildsUsed.length,
      chain: false,
    };
  }

  function bombCost(play, ctx, mode, ev) {
    if (!play.bomb) return 0;
    let cost = play.type === "jokerbomb" ? 70 : play.type === "straightflush" ? 26 : 16 + play.cards.length * 3;
    // 压对手时“对手快走完了”的折扣，只在炸完以后我一手就能出完时才给。
    // 炸完还剩两手以上的散牌，炸了只是把出牌权换来一下，拦不住他：实测这种时候不炸反而赢面大得多。
    const finishes = !!ev && ev.restPlan && ev.restPlan.hands <= 1;
    if (mode !== "lead" && ctx.oppMin <= 2) cost *= finishes ? 0.3 : 0.85;
    else if (mode !== "lead" && ctx.oppMin <= 5) cost *= finishes ? 0.65 : 0.9;
    if (ctx.hand.length <= 6) cost *= 0.6;
    if (mode === "lead") cost = cost * 1.3 + 6;
    if (mode === "partner") cost *= 3;
    return cost;
  }

  /** 出这手牌要花掉的本钱：拆散的组合、逢人配、炸弹。 */
  function costOf(ev, ctx, mode) {
    let cost = ev.delta * 14 + ev.bombBreak;
    // 三带二的对子不参与比大小，优先带最小的对子，别把王或大牌当对子垫出去
    if (ev.play.type === "fullhouse" && ev.play.pairRank) cost += ev.play.pairRank * 2;
    if (ev.wilds) {
      cost += ev.play.bomb
        ? ev.wilds * 4
        : COMBO_TYPES.includes(ev.play.type)
          ? ev.wilds * 3
          : 16 + ev.wilds * 14;
    }
    return cost + bombCost(ev.play, ctx, mode, ev);
  }

  /** 我领出。 */
  function scoreLead(ev, ctx) {
    const play = ev.play;
    if (ev.finish) return 1000;
    let score = play.cards.length * 2.4 + 10 * ev.hold - costOf(ev, ctx, "lead");
    if (COMBO_TYPES.includes(play.type)) score += 3;
    // 肯定守得住的大牌留到最后收尾
    if (ev.sure && !play.bomb && ctx.basePlan.hands > 1) score -= 5;
    // 对手快走完了：别送他接得上的牌（他接不接得上只看他那几张牌，别家有没有炸弹不相干）
    const shortHold = ev.holdShort != null ? ev.holdShort : holdAgainstShort(play, ctx);
    // 扣多少看他接得住的把握：小牌他多半接得住，多扣；大牌他多半接不住，少扣
    for (const o of ctx.opponents) {
      if (o.count === 1 && play.type === "single") score -= 30 * (1 - shortHold);
      if (o.count === 2 && play.type === "pair") score -= 24 * (1 - shortHold);
      if (o.count >= 4 && o.count === play.cards.length && o.count <= 6 && !ev.sure) score -= 6;
    }
    // 搭档快走完了：出他接得上的牌
    if (ctx.partnerCount === 1) score += play.type === "single" ? 14 : -6;
    if (ctx.partnerCount === 2) score += play.type === "pair" ? 12 : play.type === "single" ? 0 : -4;
    return score;
  }

  /** 压对手的牌。对手领出时不能轻易放过，否则他的长组合就跑掉了。 */
  function scoreFollow(ev, ctx) {
    const play = ev.play;
    if (ev.finish) return 1000;
    // 平时用小牌压就够；对手快走完时，压上去的牌还得守得住。
    // 炸弹谁也压不住，可这不代表炸完以后剩下的牌守得住：炸弹本身不算“守得住”的加分。
    const hold = play.bomb ? 0 : ev.hold;
    let score = 10 + play.cards.length * 1.2 + 4 * hold - costOf(ev, ctx, "follow");
    if (!play.bomb) score -= play.key * 0.5;
    if (ctx.oppMin <= 3) score += 14 + 9 * hold;
    return score;
  }

  function passScore(evals, ctx) {
    let score = 3;
    if (!evals.some((ev) => !ev.play.bomb)) score += 20; // 只有炸弹压得住
    if (ctx.oppMin <= 3) score -= 24; // 对手快走完了，不拦不行
    if (ctx.lastPlay.cards.length >= 5 && ctx.lastPlayerCount <= 4) score -= 6; // 他一把出掉一大把
    if (ctx.partnerYetToAct) score += 3; // 搭档在我后面，他也许能压
    return score;
  }

  /** 搭档的牌在桌面上，我要不要接手。 */
  function scoreOverPartner(ev, ctx) {
    if (ev.finish) return 1000;
    let score = 10 + ev.play.cards.length * 1.2 + 9 * ev.hold - costOf(ev, ctx, "partner");
    if (ev.delta > 0 || ev.wilds) score -= 10;
    if (ctx.oppMin <= 3 && ctx.partnerHold < 1) score += 18;
    return score;
  }

  function partnerPassScore(ctx) {
    let score = 24 + 40 * ctx.partnerHold;
    if (ctx.partnerCount <= 3) score += 10; // 让搭档先走
    if (ctx.oppMin <= 3 && ctx.partnerHold < 1) score -= 20; // 搭档的牌挡不住快走完的对手
    return score;
  }

  // ---------- 残局模拟 ----------

  function cloneState(base) {
    const copy = E.Game.fromJSON(base);
    copy.log = [];
    return copy;
  }

  /** 把没见过的牌随机分给另外三家，返回 count 种分法。 */
  function buildWorlds(ctx, count, seed) {
    const others = [0, 1, 2, 3].filter((s) => s !== ctx.seat);
    const sizes = others.map((s) => ctx.game.players[s].hand.length);
    const worlds = [];
    for (let w = 0; w < count; w++) {
      const rng = mulberry32(seed + w * 7919);
      const pool = ctx.unseen.slice();
      E.shuffle(pool, rng);
      worlds.push(
        others.map((seat, i) => {
          const cards = [];
          // 进贡、还贡亮过的牌先放到该在的人手里
          for (const id of ctx.known[seat]) {
            const index = pool.findIndex((c) => c.id === id);
            if (index >= 0 && cards.length < sizes[i]) cards.push(pool.splice(index, 1)[0]);
          }
          while (cards.length < sizes[i]) cards.push(pool.pop());
          return cards;
        })
      );
    }
    return worlds;
  }

  /** 先走出要比较的这一步，之后大家都按电脑的打法打到本局结束，返回我这一队的结果。 */
  function rollout(base, ctx, world, option, seed) {
    return withRandom(seed, () => {
      const g = cloneState(base);
      const others = [0, 1, 2, 3].filter((s) => s !== ctx.seat);
      others.forEach((seat, i) => {
        g.players[seat].hand = world[i].slice();
      });
      if (option.action === "pass" || !g.play(ctx.seat, option.cards).ok) {
        if (!g.pass(ctx.seat).ok) return 0.5;
      }
      let guard = 0;
      while (g.phase === "playing" && guard++ < 400) {
        const seat = g.turn;
        if (seat === null) return 0.5;
        const call = AI.chooseTurnLegacy
          ? AI.chooseTurnLegacy(g, seat, "challenge")
          : AI.chooseTurn(g, seat, "standard");
        if (call.action === "play" && call.cards && g.play(seat, call.cards).ok) continue;
        const fallback = AI.generateCandidates(g.players[seat].hand, g.level, g.trick.lastPlay)[0];
        if (fallback && g.play(seat, fallback.ids).ok) continue;
        if (!g.pass(seat).ok) return 0.5;
      }
      const result = g.roundResult;
      if (!result) return 0;
      return utilityValue(result.upgradeBy, result.winnerTeam === ctx.myTeam);
    });
  }

  /**
   * 一种分牌下，把 pool 里每种出法都算到底（和 pool 无关的后续走法两家都走最好的）。
   * 几种出法共用一份记过的局面，算完的花销和只算一次差不多。算不完返回 null，调用方改用模拟。
   */
  function solveWorld(base, ctx, world, pool, cfg) {
    const g = cloneState(base);
    const others = [0, 1, 2, 3].filter((s) => s !== ctx.seat);
    others.forEach((seat, i) => {
      g.players[seat].hand = world[i].slice();
    });
    const st = solverState(g);
    const memo = new Map();
    const budget = { nodes: 0, max: SOLVE.nodes, until: now() + cfg.exactMs };
    try {
      return pool.map((option) => {
        if (option.action === "play" && !g.validateSelection(ctx.seat, option.cards).ok) return utilityValue(1, false);
        const applied =
          option.action === "play"
            ? applyPlay(st, ctx.seat, { ids: option.cards, play: option.play })
            : applyPass(st, ctx.seat);
        return applied.order
          ? terminalValue(applied.order, ctx.myTeam)
          : solveState(applied.st, ctx.myTeam, ctx.level, memo, budget, -Infinity, Infinity);
      });
    } catch (error) {
      if (error === OVER_BUDGET) return null;
      throw error;
    }
  }

  // ---------- 残局算到底 ----------

  // 牌很少的时候，一种分牌下后面的出法是有限的：两边都走最好的那一步，把结果直接算出来。
  // 模拟是“按电脑的打法走一遍”，会有走错的风险；算到底没有。
  const SOLVE = {
    maxCards: 16, // 四家剩牌加起来不超过这么多才试
    nodes: 25000, // 一种分牌最多看多少个局面，超了就退回模拟
  };
  const OVER_BUDGET = {};

  /** 一局的结果，换算成 team 这一队的得分：赢了是 1 ~ 1.5，输了是 -0.5 ~ -1（双下更惨）。模拟和算到底都用这个。 */
  function utilityValue(upgrade, won) {
    return won ? 1 + 0.25 * (upgrade - 1) : -(0.5 + 0.25 * (upgrade - 1));
  }

  function terminalValue(order, team) {
    const first = order[0];
    const place = order.indexOf((first + 2) % 4) + 1;
    const upgrade = place === 2 ? 3 : place === 3 ? 2 : 1;
    return utilityValue(upgrade, first % 2 === team);
  }

  function nextActive(hands, from) {
    for (let step = 1; step <= 4; step++) {
      const s = (from + step) % 4;
      if (hands[s].length) return s;
    }
    return null;
  }

  /** 把规则引擎里的局面抄成算到底用的样子（和 engine.js 的 play / pass / endTrick 一条一条对应）。 */
  function solverState(game) {
    const trick = game.trick;
    let passed = 0;
    if (trick) for (const s of trick.passesBy) passed |= 1 << s;
    return {
      hands: game.players.map((p) => p.hand.slice()),
      turn: game.turn,
      last: trick ? trick.lastPlay : null,
      lastPlayer: trick ? trick.lastPlayer : null,
      passed,
      order: game.finishOrder.slice(),
    };
  }

  // 返回 { st }（下一个局面）或 { order }（本局结束）
  function applyPlay(st, seat, move) {
    const ids = new Set(move.ids);
    const hands = st.hands.map((h, i) => (i === seat ? h.filter((c) => !ids.has(c.id)) : h));
    const order = st.order.slice();
    if (!hands[seat].length) {
      order.push(seat);
      if (order.includes((seat + 2) % 4) || order.length >= 3) return { order };
    }
    const next = nextActive(hands, seat);
    if (next === null) return { order };
    return { st: { hands, turn: next, last: move.play, lastPlayer: seat, passed: 0, order } };
  }

  function applyPass(st, seat) {
    const passed = st.passed | (1 << seat);
    const others = [0, 1, 2, 3].filter((s) => st.hands[s].length && s !== st.lastPlayer);
    if (others.every((s) => passed & (1 << s))) {
      // 这一圈结束：出最后一手的人领出；他已经出完的话搭档借风，再不然下家
      let leader = st.lastPlayer;
      if (!st.hands[leader].length) {
        const partner = (leader + 2) % 4;
        leader = st.hands[partner].length ? partner : nextActive(st.hands, leader);
      }
      if (leader === null) return { order: st.order };
      return { st: { hands: st.hands, turn: leader, last: null, lastPlayer: null, passed: 0, order: st.order } };
    }
    const next = nextActive(st.hands, seat);
    if (next === null) return { order: st.order };
    return { st: { hands: st.hands, turn: next, last: st.last, lastPlayer: st.lastPlayer, passed, order: st.order } };
  }

  function stateKey(st) {
    const last = st.last;
    return (
      st.hands.map((h) => h.map((c) => c.id).join(",")).join("/") +
      "|" + st.turn + "|" + st.passed + "|" + st.order.join("") +
      "|" + (last ? last.type + ":" + last.key + ":" + last.cards.length + ":" + (last.bomb ? last.bombTier : "-") : "-") +
      "|" + st.lastPlayer
    );
  }

  /** 轮到 seat：能走的走法。出牌多的、点数大的排前面，容易先剪枝。 */
  function solverMoves(st, seat, level) {
    const list = AI.generateCandidates(st.hands[seat], level, st.last);
    list.sort((a, b) => b.cards.length - a.cards.length || b.play.key - a.play.key);
    if (st.last) list.push(null); // 不出
    return list;
  }

  /**
   * 从 st 走到本局结束，两边都走最好的一步，算出 team 这一队的得分。
   * 看的局面超过上限就抛出 OVER_BUDGET（调用方退回模拟）。
   */
  function solveState(st, team, level, memo, budget, alpha, beta) {
    if (budget.nodes++ > budget.max) throw OVER_BUDGET;
    if ((budget.nodes & 255) === 0 && budget.until && now() > budget.until) throw OVER_BUDGET;
    const key = stateKey(st);
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const seat = st.turn;
    const maxing = seat % 2 === team;
    const moves = solverMoves(st, seat, level);
    let best = maxing ? -Infinity : Infinity;
    let cut = false;
    for (const move of moves) {
      const applied = move ? applyPlay(st, seat, move) : applyPass(st, seat);
      const value = applied.order ? terminalValue(applied.order, team) : solveState(applied.st, team, level, memo, budget, alpha, beta);
      if (maxing) {
        if (value > best) best = value;
        if (best > alpha) alpha = best;
      } else {
        if (value < best) best = value;
        if (best < beta) beta = best;
      }
      if (alpha >= beta) {
        cut = true;
        break;
      }
    }
    // 剪掉的范围不是准确值，不记
    if (!cut) memo.set(key, best);
    return best;
  }

  /** 这个局面算到底：返回 team 的得分，算不完返回 null。 */
  function solveEndgame(game, team, config = {}) {
    const st = solverState(game);
    const total = st.hands.reduce((n, h) => n + h.length, 0);
    if (total > (config.maxCards || SOLVE.maxCards)) return null;
    try {
      const budget = { nodes: 0, max: config.nodes || SOLVE.nodes, until: config.ms ? now() + config.ms : 0 };
      return solveState(st, team, game.level, new Map(), budget, -Infinity, Infinity);
    } catch (error) {
      if (error === OVER_BUDGET) return null;
      throw error;
    }
  }

  // ---------- 怎么说 ----------

  /** 首选方案说明为什么；排在后面的方案只说走法，留给玩家自己拿主意。 */
  function reasonFor(option, ctx, best) {
    if (!best) return alternativeReason(option, ctx);
    if (option.action === "pass") return passReason(option, ctx);
    const ev = option;
    const label = E.typeLabel(ev.play);
    if (ev.finish) return "这一手可以直接出完";
    if (ev.chain) {
      return ctx.leading
        ? `出完这手，剩下的 ${ev.restPlan.hands} 手都没人压得住`
        : `压住以后，剩下的 ${ev.restPlan.hands} 手都没人压得住`;
    }
    if (ctx.partnerLeading) {
      if (ctx.oppMin <= 3 && ctx.partnerHold < 1) return `对手只剩 ${ctx.oppMin} 张，搭档这手牌挡不住，接过来`;
      return ev.simulated ? "算过对手各种可能的牌，接过来赢面更大" : "搭档这手牌偏小，接过来自己出";
    }
    if (ev.play.bomb) {
      return ctx.oppMin <= 5 ? `对手只剩 ${ctx.oppMin} 张，用${label}拦住` : `用${label}拿回出牌权`;
    }
    if (ctx.leading) {
      if (ctx.partnerCount === 1 && ev.play.type === "single") return "搭档只剩 1 张，出张单牌让他接走";
      if (ctx.partnerCount === 2 && ev.play.type === "pair") return "搭档只剩 2 张，出对子让他接走";
      if (ev.simulated) return "算过对手各种可能的牌，这样出赢面最大";
      if (COMBO_TYPES.includes(ev.play.type) && ev.delta === 0) {
        return `${label}一次出 ${ev.play.cards.length} 张，又不拆手里的牌`;
      }
      if (ev.sure) return "这手没人压得住，出完还能接着出";
      if (ev.delta === 0) return "先出这手小的，大牌留着后面压人";
      return "手里的牌不好走，这样出损失最小";
    }
    if (ev.simulated) return "算过对手各种可能的牌，这样压赢面最大";
    if (ev.delta === 0 && !ev.wilds && !ev.bombBreak) {
      return ev.sure ? "正好压得住，出完还是自己出" : "正好压住，不拆手里的组合";
    }
    if (ctx.oppMin <= 3) return `对手只剩 ${ctx.oppMin} 张，拆开手里的${brokenName(ev, ctx)}也要拦`;
    return `要拆开手里的${brokenName(ev, ctx)}才能压`;
  }

  /** 这手牌叫什么。单张、对子、三张带上点数，几个方案才分得清。 */
  function playName(play, level) {
    if (!["single", "pair", "triple"].includes(play.type) || !play.mainRank) return E.typeLabel(play);
    if (play.cards.some((card) => E.isWild(card, level))) return play.type === "single" ? "逢人配" : E.typeLabel(play);
    const rank = E.rankLabel(play.mainRank);
    return play.type === "single" ? `单张${rank}` : play.type === "pair" ? `一对${rank}` : `三张${rank}`;
  }

  function alternativeReason(option, ctx) {
    if (option.action === "pass") {
      return ctx.partnerLeading ? "也可以不压搭档，不如第一个方案" : "也可以先不出，不如第一个方案";
    }
    let text = (ctx.leading ? "也可以先出" : "也可以用") + option.label + (ctx.leading ? "" : "压");
    if (option.delta > 0 || option.bombBreak > 0) text += `（要拆开手里的${brokenName(option, ctx)}）`;
    else if (option.wilds && !COMBO_TYPES.includes(option.play.type)) text += "（要用掉逢人配）";
    else if (option.play.bomb) text += "（要动用炸弹）";
    return text + "，不如第一个方案";
  }

  function passReason(option, ctx) {
    if (ctx.noCandidates) return "没有能管上的牌";
    const best = ctx.bestFollow;
    if (ctx.partnerLeading) {
      if (ctx.partnerHold >= 1) return "搭档这手牌没人压得住，不用管";
      if (ctx.partnerCount <= 3) return "搭档剩的牌不多，让他先走";
      if (best && (best.delta > 0 || best.wilds)) return `压搭档要拆开手里的${brokenName(best, ctx)}，不划算`;
      return "这是搭档出的牌，一般不压";
    }
    if (ctx.onlyBombs) return "只有炸弹压得住，先留着关键时刻用";
    if (ctx.oppMin > 5 && best && best.delta > 0) return `压它要拆开手里的${brokenName(best, ctx)}，不划算`;
    if (option.simulated) return "算过对手各种可能的牌，先不压赢面更大";
    if (ctx.partnerYetToAct && best && !best.play.bomb) return "搭档在我后面，先让他压，他不管我再出手";
    if (best && !best.play.bomb && best.hold < 0.5) return "压上去也守不住，先留着牌";
    return "压上去不划算，先留着牌";
  }

  /** 这手牌拆散了手里原本的哪一组。 */
  function brokenName(ev, ctx) {
    const ids = new Set(ev.cards);
    const names = {
      bomb: "炸弹",
      jokerbomb: "天王炸",
      straightflush: "同花顺",
      pair: "对子",
      triple: "三张",
      straight: "顺子",
      pairseq: "连对",
      steel: "钢板",
      fullhouse: "三带二",
    };
    for (const unit of ctx.basePlan.units) {
      const inside = unit.cards.filter((c) => ids.has(c.id)).length;
      if (inside > 0 && inside < unit.cards.length) return names[unit.type] || "组合";
    }
    return "组合";
  }

  // ---------- 主流程 ----------

  /**
   * 给 seat 出主意，返回可以分几步算的任务：
   *   { done, result, advance() }    advance() 每次做一小段计算
   * result = { key, leading, options: [{ action, cards, play, reason, score }] }
   * options 按推荐程度排好，第一个是首选。
   */
  function startAdvise(game, seat, config = {}) {
    const cfg = { ...DEFAULTS, ...config };
    const job = { done: false, result: null, advance: null };
    if (!game || game.phase !== "playing" || game.turn !== seat) {
      job.done = true;
      return job;
    }
    const ctx = buildContext(game, seat);
    const key = `${game.handNumber}:${game.actionSeq}:${seat}`;
    const candidates = AI.generateCandidates(ctx.hand, ctx.level, ctx.lastPlay);
    if (ctx.canPass && candidates.length === 0) {
      job.done = true;
      job.result = { ...finishOptions([], ctx, key, false), forcedPass: true };
      return job;
    }
    // 搭档的牌挡不挡得住快走完的对手：只看那几家压不压得住（他们炸不了）
    if (ctx.partnerLeading) ctx.partnerHold = ctx.oppMin <= 3 ? holdAgainstShort(ctx.lastPlay, ctx) : holdFor(ctx.lastPlay, ctx);
    const rank = ctx.leading
      ? (ev) => scoreLead(ev, ctx)
      : ctx.partnerLeading
        ? (ev) => scoreOverPartner(ev, ctx)
        : (ev) => scoreFollow(ev, ctx);

    // 第一步：先按“一半把握”粗略打分。这一步用普通拆法：算上逢人配补牌的那种慢，
    // 等筛出少数几个候选再算。
    const rough = candidates.map((c) => {
      const ev = evaluate(c, ctx, false);
      ev.c = c;
      ev.score = rank(ev);
      return ev;
    });
    rough.sort((a, b) => b.score - a.score);

    // 第二步：只给排在前面、有机会当选的出法细算（准确的拆法 + 守不守得住）
    const picked = !rough.length
      ? []
      : rough[0].score >= 1000
        ? [rough[0]]
        : rough.filter((ev, i) => i < 3 || rough[0].score - ev.score <= 14).slice(0, 24);
    const shortlist = picked.map((ev) => {
      const fine = ev.score >= 1000 ? ev : evaluate(ev.c, ctx, true);
      fine.hold = holdFor(fine.play, ctx);
      fine.holdShort = holdAgainstShort(fine.play, ctx);
      fine.sure = fine.hold >= 1;
      fine.score = rank(fine);
      return fine;
    });
    const options = shortlist;
    options.sort((a, b) => b.score - a.score);

    ctx.noCandidates = !ctx.leading && candidates.length === 0;
    ctx.onlyBombs = !ctx.leading && candidates.length > 0 && candidates.every((c) => c.play.bomb);
    // 最省事的压法，用来说明“不压”的理由
    ctx.bestFollow = options.length && options[0].action === "play" ? options[0] : null;
    let pass = null;
    if (!ctx.leading) {
      pass = {
        action: "pass",
        cards: [],
        play: null,
        score: ctx.partnerLeading ? partnerPassScore(ctx) : passScore(rough, ctx),
        simulated: false,
      };
      options.push(pass);
    }

    // 出完这手，后面每一手都肯定没人压得住：稳赢
    for (const ev of options.slice(0, cfg.options)) {
      if (ev.action !== "play" || ev.finish || ev.delta > 0 || ev.bombBreak > 0 || !ev.sure) continue;
      if (ev.restPlan.hands > 6) continue;
      if (ev.restPlan.hands === ev.restPlan.units.length && ev.restPlan.units.every((u) => unitSure(u, ctx))) {
        ev.chain = true;
        ev.score += 200;
      }
    }
    options.sort((a, b) => b.score - a.score);

    const simulated =
      cfg.simulate &&
      !ctx.noCandidates &&
      options[0].action === "play" &&
      !options[0].finish &&
      !options[0].chain &&
      ctx.total <= cfg.simTotal &&
      ctx.hand.length <= cfg.simHand;

    if (!simulated) {
      job.done = true;
      job.result = finishOptions(options, ctx, key, false);
      return job;
    }

    // 残局模拟：每种分法算一轮，一轮里把各个出法都比一遍
    const pool = options.filter((o, i) => i < cfg.options || o.action === "pass").slice(0, cfg.options + 1);
    const base = game.toJSON();
    base.log = [];
    const worlds = buildWorlds(ctx, cfg.worlds, hashSeed(`${key}|${ctx.hand.map((c) => c.id).join(",")}`));
    const sums = new Map(pool.map((o) => [o, 0]));
    let index = 0;
    let startedAt = 0;

    // 每算完一种分牌看一眼表：超过限时就停（慢机器上少算几种，也不卡住画面）
    const outOfTime = () => {
      if (!cfg.timeMs) return false;
      if (!startedAt) startedAt = now();
      return now() - startedAt > cfg.timeMs;
    };

    job.advance = () => {
      if (job.done) return;
      const world = worlds[index];
      const seed = hashSeed(`${key}|${index}`);
      // 剩牌很少：这一种分牌直接算到底；算不完（局面太多）就和剩牌多的时候一样模拟
      const exact = ctx.total <= cfg.exactCards ? solveWorld(base, ctx, world, pool, cfg) : null;
      pool.forEach((option, i) => {
        const value = exact
          ? exact[i]
          : rollout(base, ctx, world, option, seed + i * 104729);
        sums.set(option, sums.get(option) + value);
      });
      index++;
      if (index >= worlds.length || outOfTime()) {
        pool.forEach((option) => {
          option.simulated = true;
          option.win = sums.get(option) / worlds.length;
          option.score = option.win * 1000 + option.score;
        });
        job.done = true;
        job.result = finishOptions(options, ctx, key, true);
      }
    };
    return job;
  }

  function finishOptions(options, ctx, key, simulated) {
    options.sort((a, b) => b.score - a.score);
    const best = options[0];
    let list;
    if (!best) {
      list = [{ action: "pass", cards: [], play: null, score: 0, reason: "现在只能不出" }];
    } else if (best.action === "play" && (best.finish || best.chain)) {
      list = [best]; // 一步出完、稳赢：没有别的方案
    } else if (simulated) {
      // 做过模拟的出法之间才可比：模拟出来的赢面（乘 1000）加在原来的分数上，
      // 没轮到模拟的那几个分数不可比，不能混在一起排。
      const rated = options.filter((o) => o.simulated);
      list = rated.filter((o) => rated[0].score - o.score <= 150).slice(0, 3);
    } else {
      list = options.filter((o) => best.score - o.score <= 18).slice(0, 3);
      const passOption = options.find((o) => o.action === "pass");
      if (ctx.canPass && passOption && !list.includes(passOption)) list.push(passOption);
    }
    list.forEach((option, index) => {
      if (option.action === "play" && !option.label) option.label = playName(option.play, ctx.level);
      if (!option.reason) option.reason = reasonFor(option, ctx, index === 0);
    });
    return { key, leading: ctx.leading, simulated, options: list };
  }

  /** 推算结果变成和 ai.js 里一样的出牌决定；算不出来就返回 null（那边会退回简单打法）。 */
  function toDecision(result, game, seat) {
    if (!result || !result.options || !result.options.length) return null;
    const option = result.options[0];
    if (option.action === "pass") {
      // 领出的时候不能不出
      const trick = game.trick;
      if (!trick || !trick.lastPlay || trick.lastPlayer === seat) return null;
      return { action: "pass", reason: option.reason };
    }
    return { action: "play", cards: option.cards, play: option.play, reason: option.reason };
  }

  /**
   * 电脑玩家用：按难度给算力，一次算完。
   * 返回 { action, cards, play } 或 { action: "pass" }，和 ai.js 的 chooseTurn 同一种样子。
   */
  function decide(game, seat, difficulty = "standard") {
    const job = startDecide(game, seat, difficulty);
    while (!job.done) job.advance();
    return job.decision;
  }

  /**
   * 电脑玩家用：可以分几小段算。返回 { done, decision, advance }，
   * advance() 每次算几毫秒；done 为 true 时 decision 是最终决定（可能是 null）。
   */
  function startDecide(game, seat, difficulty = "standard") {
    // 难度名，或者直接给一份配置（调参、对比测试用）
    const cfg = typeof difficulty === "string" ? LEVELS[difficulty] || LEVELS.standard : { ...DEFAULTS, ...difficulty };
    const job = startAdvise(game, seat, cfg);
    const out = { done: false, decision: null, advance: null };
    const settle = () => {
      out.done = true;
      out.decision = toDecision(job.result, game, seat);
    };
    if (job.done) {
      settle();
      return out;
    }
    out.advance = () => {
      if (out.done) return;
      const since = now();
      do {
        job.advance();
      } while (!job.done && now() - since < 6);
      if (job.done) settle();
    };
    return out;
  }

  /** 一次算完（测试和不方便分步的地方用）。 */
  function advise(game, seat, config = {}) {
    const job = startAdvise(game, seat, config);
    while (!job.done) job.advance();
    return job.result;
  }

  return { DEFAULTS, LEVELS, advise, startAdvise, decide, startDecide, buildContext, planHand, holdFor, solveEndgame };
});
