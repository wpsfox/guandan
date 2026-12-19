/* =========================================================
   掼蛋 · 出牌提示
   只看自己手里的牌、打出过的牌、各家剩几张，不偷看别人的牌。
   思路：
   1. 先把手里的牌拆成最少的几手（见 hand.js），出牌尽量不拆散组合；
   2. 数一数没见过的牌里还有哪些能压住某一手，估出这一手守得住的把握；
   3. 残局牌少时，把没见过的牌按各种分法分给另外三家，各自模拟到本局结束，
      比较每种出法最后赢的机会。
   同一个局面每次给出的建议相同；连按提示可以在几个方案之间切换。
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
  };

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

  /** 这手牌最少要出几次。逢人配能并进对子、单张的，不单独算一次。 */
  function planHand(cards, level) {
    const split = HAND.decompose(cards, level);
    const units = [];
    let wilds = 0;
    let room = 0;
    for (const group of split.groups) {
      if (group.type === "wild") {
        wilds++;
        continue;
      }
      units.push(group);
      if (!SEQUENCE_TYPES.includes(group.type)) room += Math.max(0, 3 - group.cards.length);
    }
    return { units, wilds, hands: units.length + Math.max(0, wilds - room) };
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
      basePlan: planHand(hand, level),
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

  function unitSure(unit, ctx) {
    const play = E.parsePlay(unit.cards, ctx.level);
    if (!play) return false;
    const info = beatInfo(play, ctx);
    return !info.count && !info.bombs;
  }

  // ---------- 给每种出法打分 ----------

  /** 这个出法的底细。hold（守得住的把握）要另外算，见 startAdvise。 */
  function evaluate(candidate, ctx) {
    const ids = new Set(candidate.ids);
    const rest = ctx.hand.filter((c) => !ids.has(c.id));
    const restPlan = rest.length ? planHand(rest, ctx.level) : { units: [], wilds: 0, hands: 0 };
    const finish = rest.length === 0;
    // 手数没变也不等于没损失：拆掉一个炸弹去凑别的牌型，手数不变，威力没了
    let bombBreak = 0;
    for (const unit of ctx.basePlan.units) {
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
      delta: finish ? 0 : 1 + restPlan.hands - ctx.basePlan.hands,
      hold: 0.5,
      sure: false,
      wilds: candidate.wildsUsed.length,
      chain: false,
    };
  }

  function bombCost(play, ctx, mode) {
    if (!play.bomb) return 0;
    let cost = play.type === "jokerbomb" ? 70 : play.type === "straightflush" ? 26 : 16 + play.cards.length * 3;
    if (mode !== "lead" && ctx.oppMin <= 2) cost *= 0.3;
    else if (mode !== "lead" && ctx.oppMin <= 5) cost *= 0.65;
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
    return cost + bombCost(ev.play, ctx, mode);
  }

  /** 我领出。 */
  function scoreLead(ev, ctx) {
    const play = ev.play;
    if (ev.finish) return 1000;
    let score = play.cards.length * 2.4 + 10 * ev.hold - costOf(ev, ctx, "lead");
    if (COMBO_TYPES.includes(play.type)) score += 3;
    // 肯定守得住的大牌留到最后收尾
    if (ev.sure && !play.bomb && ctx.basePlan.hands > 1) score -= 5;
    // 对手快走完了：别送他接得上的牌
    for (const o of ctx.opponents) {
      if (o.count === 1 && play.type === "single" && !ev.sure) score -= 28;
      if (o.count === 2 && play.type === "pair" && !ev.sure) score -= 22;
      if (!ev.sure && o.count === play.cards.length && o.count <= 6) score -= 6;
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
    // 平时用小牌压就够；对手快走完时，压上去的牌还得守得住
    let score = 10 + play.cards.length * 1.2 + 4 * ev.hold - costOf(ev, ctx, "follow");
    if (!play.bomb) score -= play.key * 0.5;
    if (ctx.oppMin <= 3) score += 14 + 9 * ev.hold;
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
        const call = AI.chooseTurn(g, seat, "standard");
        if (call.action === "play" && call.cards && g.play(seat, call.cards).ok) continue;
        const fallback = AI.generateCandidates(g.players[seat].hand, g.level, g.trick.lastPlay)[0];
        if (fallback && g.play(seat, fallback.ids).ok) continue;
        if (!g.pass(seat).ok) return 0.5;
      }
      const result = g.roundResult;
      if (!result) return 0.5;
      return result.winnerTeam === ctx.myTeam ? 1 + 0.25 * (result.upgradeBy - 1) : 0;
    });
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
    if (ctx.partnerLeading) ctx.partnerHold = holdFor(ctx.lastPlay, ctx);
    const rank = ctx.leading
      ? (ev) => scoreLead(ev, ctx)
      : ctx.partnerLeading
        ? (ev) => scoreOverPartner(ev, ctx)
        : (ev) => scoreFollow(ev, ctx);

    // 第一步：先按“一半把握”粗略打分
    const rough = candidates.map((c) => {
      const ev = evaluate(c, ctx);
      ev.score = rank(ev);
      return ev;
    });
    rough.sort((a, b) => b.score - a.score);

    // 第二步：只给排在前面、有机会当选的出法细算守不守得住
    const shortlist = !rough.length
      ? []
      : rough[0].score >= 1000
        ? [rough[0]]
        : rough.filter((ev, i) => i < 3 || rough[0].score - ev.score <= 14).slice(0, 24);
    const options = [];
    for (const ev of shortlist) {
      ev.hold = holdFor(ev.play, ctx);
      ev.sure = ev.hold >= 1;
      ev.score = rank(ev);
      options.push(ev);
    }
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

    job.advance = () => {
      if (job.done) return;
      const world = worlds[index];
      const seed = hashSeed(`${key}|${index}`);
      pool.forEach((option, i) => {
        sums.set(option, sums.get(option) + rollout(base, ctx, world, option, seed + i * 104729));
      });
      index++;
      if (index >= worlds.length) {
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
    } else {
      const margin = simulated ? 150 : 18;
      list = options.filter((o) => best.score - o.score <= margin && (!simulated || o.simulated));
      list = list.slice(0, 3);
      const passOption = options.find((o) => o.action === "pass");
      if (ctx.canPass && passOption && !list.includes(passOption)) list.push(passOption);
    }
    list.forEach((option, index) => {
      if (option.action === "play" && !option.label) option.label = playName(option.play, ctx.level);
      if (!option.reason) option.reason = reasonFor(option, ctx, index === 0);
    });
    return { key, leading: ctx.leading, simulated, options: list };
  }

  /** 一次算完（测试和不方便分步的地方用）。 */
  function advise(game, seat, config = {}) {
    const job = startAdvise(game, seat, config);
    while (!job.done) job.advance();
    return job.result;
  }

  return { DEFAULTS, advise, startAdvise, buildContext, planHand, holdFor };
});
