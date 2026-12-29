/* =========================================================
   掼蛋 · 电脑牌手
   三档难度：休闲 / 标准 / 挑战
   只使用自己的手牌、公开牌和公开张数，不偷看别人的手牌。
   休闲档用本文件里“走一步看一步”的简单打法（chooseTurnLegacy）；
   标准和挑战交给 hint.js 那套会盘算的（拆手数、守不守得住、残局模拟）。
   ========================================================= */
(function (root, factory) {
  const api = factory(root.GDEngine || (typeof require === "function" ? require("./engine.js") : null), root);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.GDAI = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (E, root) {
  "use strict";
  if (!E) throw new Error("GDAI requires GDEngine");

  const T = E.TYPES;
  const DIFFICULTY = {
    easy: {
      key: "easy",
      name: "休闲",
      noise: 3.2,
      passChance: 0.18,
      bombCaution: 0.65,
      partnerPass: true,
      delay: [850, 1400],
    },
    standard: {
      key: "standard",
      name: "标准",
      noise: 0.9,
      passChance: 0.06,
      bombCaution: 1.0,
      partnerPass: true,
      delay: [950, 1600],
    },
    challenge: {
      key: "challenge",
      name: "挑战",
      noise: 0,
      passChance: 0.01,
      bombCaution: 1.15,
      partnerPass: true,
      delay: [1000, 1700],
    },
  };

  // 同一张牌桌上的三个电脑不是同一种性格：
  // 东家抢攻、北家配合、西家控场。玩家看座位标签就能预判打法。
  const SEAT_STYLES = {
    1: {
      key: "raider",
      name: "快攻型",
      desc: "更积极抢出、压牌，愿意用炸弹拦住快走完的对手",
      bombCost: 0.82,
      leadLength: 1.25,
      passBias: -0.08,
    },
    2: {
      key: "support",
      name: "配合型",
      desc: "优先给搭档让路，搭档快走完时主动送小牌",
      bombCost: 1.05,
      leadLength: 0.95,
      passBias: 0,
    },
    3: {
      key: "controller",
      name: "控场型",
      desc: "保留炸弹和控牌，后手收束，不轻易浪费大牌",
      bombCost: 1.22,
      leadLength: 0.88,
      passBias: 0.07,
    },
  };

  function seatStyle(seat) {
    return SEAT_STYLES[seat] || { key: "standard", name: "牌手", desc: "", bombCost: 1, leadLength: 1, passBias: 0 };
  }

  function splitHand(hand, level) {
    const wilds = [];
    const naturals = [];
    const byRank = new Map();
    for (const card of hand) {
      if (E.isWild(card, level)) {
        wilds.push(card);
        continue;
      }
      naturals.push(card);
      if (!byRank.has(card.rank)) byRank.set(card.rank, []);
      byRank.get(card.rank).push(card);
    }
    for (const arr of byRank.values()) {
      arr.sort((a, b) => {
        const so = { S: 0, H: 1, C: 2, D: 3, J: 4 };
        return (so[a.suit] ?? 8) - (so[b.suit] ?? 8) || a.deck - b.deck;
      });
    }
    const bySuit = new Map();
    for (const card of naturals) {
      if (!bySuit.has(card.suit)) bySuit.set(card.suit, new Map());
      const m = bySuit.get(card.suit);
      if (!m.has(card.rank)) m.set(card.rank, []);
      m.get(card.rank).push(card);
    }
    return { wilds, naturals, byRank, bySuit };
  }

  function sortedCounts(hand, level) {
    const m = new Map();
    for (const c of hand) {
      if (E.isWild(c, level)) continue;
      m.set(c.rank, (m.get(c.rank) || 0) + 1);
    }
    return m;
  }

  function rankGroups(totalCounts) {
    const bombs = new Set();
    const triples = new Set();
    const pairs = new Set();
    for (const [r, n] of totalCounts) {
      if (r >= 16) continue;
      if (n >= 4) bombs.add(r);
      else if (n === 3) triples.add(r);
      else if (n === 2) pairs.add(r);
    }
    return { bombs, triples, pairs };
  }

  /**
   * 生成候选牌组。lastPlay 非空时，parsePlay 会过滤成能压过桌面的解。
   */
  function generateCandidates(hand, level, lastPlay = null) {
    const { wilds, byRank, bySuit } = splitHand(hand, level);
    const wildCount = wilds.length;
    const seen = new Set();
    const result = [];

    function tryAdd(cards) {
      if (!cards || !cards.length || cards.length > 10) return;
      const ids = cards.map((c) => c.id);
      if (new Set(ids).size !== ids.length) return;
      const key = ids.slice().sort().join("|");
      if (seen.has(key)) return;
      seen.add(key);
      const play = E.parsePlay(cards, level, lastPlay);
      if (!play) return;
      result.push({
        cards,
        play,
        ids,
        wildsUsed: cards.filter((c) => E.isWild(c, level)),
      });
    }

    // 单张
    const singleRanks = [];
    for (const [rank, arr] of byRank.entries()) {
      if (arr.length) {
        singleRanks.push(rank);
        tryAdd([arr[0]]);
      }
    }
    if (wilds.length) tryAdd([wilds[0]]);

    // 对子
    for (const [rank, arr] of byRank.entries()) {
      if (arr.length >= 2) tryAdd(arr.slice(0, 2));
      if (rank < 16 && arr.length >= 1 && wildCount >= 1) tryAdd([arr[0], wilds[0]]);
    }
    if (wildCount >= 2) tryAdd([wilds[0], wilds[1]]);

    // 三张
    for (const [rank, arr] of byRank.entries()) {
      if (rank >= 16) continue;
      if (arr.length >= 3) tryAdd(arr.slice(0, 3));
      else if (arr.length === 2 && wildCount >= 1) tryAdd([...arr.slice(0, 2), wilds[0]]);
      else if (arr.length === 1 && wildCount >= 2) tryAdd([...arr.slice(0, 1), wilds[0], wilds[1]]);
    }

    // 三带二
    const tripleRanks = [];
    for (let r = 2; r <= 14; r++) {
      const arr = byRank.get(r) || [];
      if (arr.length) tripleRanks.push(r);
    }
    for (const tRank of tripleRanks) {
      const tArr = byRank.get(tRank) || [];
      const tUse = Math.min(3, tArr.length);
      const needWildT = 3 - tUse;
      for (const pRank of [...Array(13).keys()].map((i) => i + 2).concat([16, 17])) {
        if (pRank === tRank) continue;
        const pArr = byRank.get(pRank) || [];
        if (pRank >= 16 && pArr.length < 2) continue;
        const pUse = Math.min(2, pArr.length);
        let needWildP = 2 - pUse;
        if (pRank < 16 && pArr.length === 0 && pRank !== level) continue;
        if (pRank >= 16) needWildP = 0;
        if (needWildT + needWildP > wildCount) continue;
        const cards = [
          ...tArr.slice(0, tUse),
          ...pArr.slice(0, pUse),
          ...wilds.slice(0, needWildT + needWildP),
        ];
        if (cards.length === 5) tryAdd(cards);
      }
    }

    // 顺子
    for (let high = 5; high <= 14; high++) {
      const values = [];
      for (let i = 4; i >= 0; i--) values.push(high - i);
      const cards = [];
      let missing = 0;
      for (const v of values) {
        const rank = v === 1 ? 14 : v;
        const arr = byRank.get(rank) || [];
        if (arr.length) cards.push(arr[0]);
        else missing++;
      }
      if (missing <= wildCount) {
        tryAdd([...cards, ...wilds.slice(0, missing)]);
      }
    }

    // 同花顺
    for (const suit of ["S", "H", "C", "D"]) {
      for (let high = 5; high <= 14; high++) {
        const values = [];
        for (let i = 4; i >= 0; i--) values.push(high - i);
        const cards = [];
        let missing = 0;
        for (const v of values) {
          const rank = v === 1 ? 14 : v;
          const arr = bySuit.get(suit)?.get(rank) || [];
          if (arr.length) cards.push(arr[0]);
          else missing++;
        }
        if (missing <= wildCount) {
          tryAdd([...cards, ...wilds.slice(0, missing)]);
        }
      }
    }

    // 三连对
    for (let start = 1; start <= 12; start++) {
      const values = [start, start + 1, start + 2];
      const cards = [];
      let missing = 0;
      for (const v of values) {
        const rank = v === 1 ? 14 : v;
        const arr = byRank.get(rank) || [];
        const take = Math.min(2, arr.length);
        cards.push(...arr.slice(0, take));
        missing += 2 - take;
      }
      if (missing <= wildCount) tryAdd([...cards, ...wilds.slice(0, missing)]);
    }

    // 钢板
    for (let start = 1; start <= 13; start++) {
      const values = [start, start + 1];
      const cards = [];
      let missing = 0;
      for (const v of values) {
        const rank = v === 1 ? 14 : v;
        const arr = byRank.get(rank) || [];
        const take = Math.min(3, arr.length);
        cards.push(...arr.slice(0, take));
        missing += 3 - take;
      }
      if (missing <= wildCount) tryAdd([...cards, ...wilds.slice(0, missing)]);
    }

    // 炸弹
    for (let rank = 2; rank <= 14; rank++) {
      const arr = byRank.get(rank) || [];
      const n = arr.length;
      if (n === 0) continue;
      const naturalMax = Math.min(8, n);
      for (let s = 4; s <= naturalMax; s++) {
        tryAdd(arr.slice(0, s));
      }
      const minWithWild = Math.max(4, n + 1);
      const maxWithWild = Math.min(10, n + wildCount);
      for (let s = minWithWild; s <= maxWithWild; s++) {
        const need = s - n;
        if (need <= wildCount) {
          tryAdd([...arr.slice(0, n), ...wilds.slice(0, need)]);
        }
      }
    }

    // 天王炸
    const bigJokers = byRank.get(17) || [];
    const smallJokers = byRank.get(16) || [];
    if (bigJokers.length >= 2 && smallJokers.length >= 2) {
      tryAdd([bigJokers[0], bigJokers[1], smallJokers[0], smallJokers[1]]);
    }

    // 去重、按强度粗略排序，避免 UI/提示时顺序混乱
    result.sort((a, b) => E.comparePlays(a.play, b.play));
    return result;
  }

  function groupProifle(hand, level) {
    const counts = sortedCounts(hand, level);
    const groups = rankGroups(counts);
    return {
      counts,
      groups,
      wilds: hand.filter((c) => E.isWild(c, level)).length,
      jokers: hand.filter((c) => c.rank >= 16).length,
      length: hand.length,
    };
  }

  function usedCounts(cards) {
    const m = new Map();
    for (const c of cards) m.set(c.rank, (m.get(c.rank) || 0) + 1);
    return m;
  }

  function breakPenalty(candidate, hand, level, profile) {
    if (candidate.play.bomb) return 0;
    const used = usedCounts(candidate.cards);
    let penalty = 0;
    for (const [rank, n] of used) {
      if (rank >= 16) continue;
      const total = profile.counts.get(rank) || 0;
      if (profile.groups.bombs.has(rank)) {
        penalty += n * 18 + 12;
      } else if (profile.groups.triples.has(rank) && n < 3) {
        penalty += n * 5;
      } else if (profile.groups.pairs.has(rank) && n < 2) {
        penalty += n * 1.5;
      }
    }
    // 顺子、连对本身会自然拆对子；轻微惩罚，避免破坏稀有组合
    if (["straight", "pairseq", "steel"].includes(candidate.play.type)) {
      penalty *= 0.35;
    }
    return penalty;
  }

  function wildPenaltyFor(play, wildCount) {
    if (!wildCount) return 0;
    if (play.bomb) return wildCount * 6;
    const base = {
      single: 20,
      pair: 16,
      triple: 12,
      fullhouse: 9,
      straight: 6,
      pairseq: 6,
      steel: 6,
    }[play.type] || 8;
    return wildCount * base;
  }

  function bombCostFor(play, context) {
    if (!play.bomb) return 0;
    const oppMin = context.opponentMin;
    const aiLen = context.handLength;
    let cost;
    if (play.type === T.JOKERBOMB) cost = 100;
    else if (play.type === T.STRAIGHTFLUSH) cost = 40;
    else {
      const n = play.cards.length;
      cost = n <= 4 ? 34 : n === 5 ? 44 : n === 6 ? 56 : 66 + (n - 6) * 8;
    }
    // 对手快走完、自己快出完时，炸弹更有价值
    if (oppMin <= 4) cost *= 0.35;
    else if (oppMin <= 7) cost *= 0.65;
    if (aiLen <= 6) cost *= 0.55;
    if (context.leading) cost *= 1.25;
    if (context.difficulty === "easy") cost *= 0.65;
    if (context.difficulty === "challenge") cost *= 0.9;
    if (context.style) cost *= context.style.bombCost;
    return cost;
  }

  function playKeyCost(play) {
    if (play.bomb) return play.key * 0.2;
    return play.key * (play.type === "straight" || play.type === "pairseq" || play.type === "steel" ? 0.45 : 0.75);
  }

  function baseContext(game, seat, difficulty, leading) {
    const hand = game.players[seat].hand;
    const opponents = game.players.filter((p) => p.team !== game.players[seat].team && p.hand.length > 0);
    const partner = game.players[(seat + 2) % 4];
    return {
      game,
      seat,
      hand,
      level: game.level,
      difficulty,
      leading,
      opponentMin: Math.min(...opponents.map((p) => p.hand.length)),
      opponentCounts: opponents.map((p) => ({ seat: p.seat, count: p.hand.length })),
      partnerCount: partner.hand.length,
      handLength: hand.length,
      profile: groupProifle(hand, game.level),
      style: seatStyle(seat),
    };
  }

  function scoreCandidate(candidate, context) {
    const { play } = candidate;
    const profile = context.profile;
    let score = 0;

    if (context.leading) {
      score += candidate.cards.length * 4.6 * (context.style?.leadLength || 1);
      if (["straight", "pairseq", "steel", "fullhouse"].includes(play.type)) score += 5;
      if (play.type === "single") score -= 1.5;
      if (play.type === "pair") score += 0.5;
      score -= playKeyCost(play) * 0.6;
      if (context.style?.key === "controller" && play.type === "single" && play.key <= 10) {
        score += 2.5;
      }
    } else {
      score += 8;
      score += candidate.cards.length * 1.2;
      score -= playKeyCost(play) * 1.25;
      if (context.style?.key === "raider" && context.opponentMin <= 4) {
        score += play.bomb ? 9 : 3.5;
      }
    }

    // 三带二的对子不影响牌力，优先用小的对子，别把大王/小王当对子垫出去
    if (play.type === T.FULLHOUSE && play.pairRank) score -= play.pairRank * 0.6;
    score -= wildPenaltyFor(play, candidate.wildsUsed.length);
    score -= breakPenalty(candidate, context.hand, context.level, profile);
    score -= bombCostFor(play, context) * (context.difficulty === "easy" ? 0.7 : 1);
    score += Math.min(play.key, 14) * 0.015;

    // 对手只剩一张牌：尽量不让对手用单张跑掉
    if (context.opponentMin === 1) {
      if (play.type === "single") score -= play.bomb ? 0 : 17;
      else score += 8;
      if (play.type === "single" && play.key >= 16) score += 20;
      if (play.bomb) score += 8;
    } else if (context.opponentMin === 2) {
      if (play.type === "pair" && play.key < 13) score -= 8;
      if (play.type !== "single" && play.type !== "pair") score += 4;
    }

    // 队友只剩一张，领出低单张助攻
    if (context.leading && context.partnerCount === 1) {
      if (play.type === "single") score += play.key <= 9 ? 16 : 4;
      if (play.type === "single" && play.key >= 15) score -= 20;
      if (context.style?.key === "support" && play.type === "single" && play.key <= 10) score += 6;
    }
    if (context.leading && context.partnerCount === 2) {
      if (play.type === "pair" && play.key <= 9) score += 5;
      if (context.style?.key === "support" && play.type === "pair" && play.key <= 10) score += 4;
    }

    // 残局：尽量把最后一两手打出去
    if (context.handLength <= 6) {
      score += (context.handLength - candidate.cards.length) * 0.6;
      if (play.bomb) score += 3;
    }
    if (candidate.cards.length === context.handLength) score += 1000;

    // 挑战档：利用公开牌张信息，保留控牌
    if (context.difficulty === "challenge") {
      const unseenHigh = countUnseenHigh(context.game, context.seat, context.level);
      if (context.leading) {
        const isControl = play.key >= 14 && !play.bomb;
        if (isControl && unseenHigh < 2) score += 4;
        if (play.type === "single" && play.key >= 15 && context.opponentMin > 3) score -= 5;
      } else if (context.opponentMin <= 5 && play.bomb) {
        score += 10;
      }
    }

    return score;
  }

  function countUnseenHigh(game, seat, level) {
    // 大牌/王/级牌中，除了自己手牌和已经打出的牌，还有多少未知
    const own = new Set(game.players[seat].hand.map((c) => c.id));
    const played = new Set((game.playedCards || []).map((c) => c.id));
    let n = 0;
    for (const card of E.makeDeck()) {
      if (own.has(card.id) || played.has(card.id)) continue;
      if (card.rank >= 16 || card.rank === level || card.rank === 14) n++;
    }
    return n;
  }

  function finishingCandidates(candidates, handLength) {
    return candidates.filter((c) => c.cards.length === handLength);
  }

  function chooseFinisher(candidates) {
    if (!candidates.length) return null;
    // 优先普通牌型，避免为了跑完而浪费炸弹；同类里选点数小的
    const sorted = candidates.slice().sort((a, b) => {
      const ab = a.play.bomb ? 1 : 0;
      const bb = b.play.bomb ? 1 : 0;
      if (ab !== bb) return ab - bb;
      return a.play.key - b.play.key;
    });
    return sorted[0];
  }

  function decidePass(candidate, context, allCandidates) {
    const d = DIFFICULTY[context.difficulty] || DIFFICULTY.standard;
    const oppMin = context.opponentMin;
    const style = context.style || seatStyle(context.seat);
    if (oppMin <= 3) return false;
    if (context.partnerCount <= 1 && context.handLength > 3) {
      // 队友快走完，自己没必要硬抢
      if (candidate.play.bomb) return true;
    }
    if (candidate.play.bomb) {
      if (context.handLength <= 5) return false;
      if (oppMin <= 4 && style.key === "raider") return false;
      if (oppMin <= 5) return false;
      if (context.difficulty === "easy") return Math.random() < 0.5;
      if (context.difficulty === "standard") return oppMin > 7 || context.handLength > 12;
      return oppMin > 8 && context.handLength > 9;
    }
    if (style.key === "controller" && oppMin > 5 && candidate.play.key >= 14) {
      return Math.random() < 0.2;
    }
    if (style.passBias > 0 && oppMin > 4 && Math.random() < style.passBias) {
      return true;
    }
    // 用两张配牌去管一手普通牌，且对手并不着急：偶尔放过
    if (candidate.wildsUsed.length >= 2 && context.opponentMin > 6) {
      if (context.difficulty === "standard") return Math.random() < 0.35;
      if (context.difficulty === "challenge") return Math.random() < 0.18;
      if (context.difficulty === "easy") return Math.random() < 0.5;
    }
    if (context.difficulty === "easy" && allCandidates.length > 1) {
      return Math.random() < (d.passChance || 0) * 0.4;
    }
    return false;
  }

  function chooseCandidate(candidates, context) {
    if (!candidates.length) return null;
    if (context.leading) {
      const scored = candidates.map((c) => ({
        c,
        score: scoreCandidate(c, context) + (Math.random() * 2 - 1) * DIFFICULTY[context.difficulty].noise,
      }));
      scored.sort((a, b) => b.score - a.score);
      if (context.difficulty === "easy" && scored.length > 2 && Math.random() < 0.26) {
        const pick = scored[1 + Math.floor(Math.random() * Math.min(2, scored.length - 1))];
        return pick.c;
      }
      return scored[0].c;
    }

    const scored = candidates.map((c) => ({
      c,
      score: scoreCandidate(c, context) + (Math.random() * 2 - 1) * DIFFICULTY[context.difficulty].noise,
    }));
    scored.sort((a, b) => b.score - a.score);
    const best = scored[0].c;

    if (decidePass(best, context, candidates)) return null;

    if (context.difficulty === "easy" && scored.length > 1 && Math.random() < 0.2) {
      return scored[1].c;
    }
    return best;
  }

  /** 休闲档的打法，也是模拟残局时各家用的打法：一步贪心打分，快（约 0.1 毫秒）。 */
  function chooseTurnLegacy(game, seat, difficulty = "standard") {
    if (!game || game.phase !== "playing" || game.turn !== seat) return { action: "wait" };
    const level = game.level;
    const hand = game.players[seat].hand;
    if (!hand.length) return { action: "pass" };
    const lastPlay = game.trick?.lastPlay || null;
    const lastPlayer = game.trick?.lastPlayer;
    const partner = (seat + 2) % 4;

    let candidates = generateCandidates(hand, level, lastPlay);
    const partnerLeading = !!lastPlay && lastPlayer === partner;
    if (partnerLeading) candidates = candidates.filter((candidate) => !candidate.play.bomb);

    // 普通牌能一把出完时可以接队友；炸弹留着压对手。
    if (candidates.length) {
      const finishers = finishingCandidates(candidates, hand.length);
      if (finishers.length) {
        const choice = chooseFinisher(finishers);
        return {
          action: "play",
          cards: choice.ids,
          play: choice.play,
          thinkMs: thinkingDelay(difficulty),
        };
      }
    }

    // 队友正在这一圈领先：一般不压队友
    if (partnerLeading) {
      return { action: "pass", reason: "不压队友", thinkMs: thinkingDelay(difficulty) };
    }

    // 炸完只剩两张分开的单牌时，留炸弹接回出牌权。
    const largestBomb = candidates.reduce((largest, candidate) =>
      candidate.play.bomb && (!largest || candidate.cards.length > largest.cards.length) ? candidate : largest, null);
    if (largestBomb && hand.length - largestBomb.cards.length === 2) {
      const looseCards = hand.filter((card) => !largestBomb.ids.includes(card.id));
      if (!E.parsePlay(looseCards, level)) {
        const singles = generateCandidates(looseCards, level, lastPlay);
        if (!lastPlay || singles.length) {
          candidates = singles;
        } else if (game.players[lastPlayer].hand.length > 2) {
          return { action: "pass", reason: "留炸弹收回出牌权", thinkMs: thinkingDelay(difficulty) };
        }
      }
    }

    let next = E.nextSeat(seat);
    while (next !== seat && !game.players[next].hand.length) next = E.nextSeat(next);
    const nextOpponentHasOne = next !== seat && next !== partner && game.players[next].hand.length === 1;
    if (nextOpponentHasOne && (!lastPlay || lastPlay.type === "single")) {
      const combinations = lastPlay ? [] : candidates.filter((c) => c.play.type !== "single" && !c.play.bomb);
      if (combinations.length) {
        candidates = combinations;
      } else {
        const highest = candidates.reduce((best, candidate) =>
          candidate.play.type === "single" && (!best || candidate.play.key > best.play.key) ? candidate : best, null);
        if (highest) return { action: "play", cards: highest.ids, play: highest.play, thinkMs: thinkingDelay(difficulty) };
      }
    }

    if (!lastPlay) {
      if (!candidates.length) return { action: "pass" };
      const context = baseContext(game, seat, difficulty, true);
      const choice = chooseCandidate(candidates, context);
      return {
        action: choice ? "play" : "pass",
        cards: choice ? choice.ids : undefined,
        play: choice ? choice.play : undefined,
        thinkMs: thinkingDelay(difficulty),
      };
    }

    if (!candidates.length) {
      return { action: "pass", thinkMs: thinkingDelay(difficulty) };
    }

    const context = baseContext(game, seat, difficulty, false);
    const choice = chooseCandidate(candidates, context);
    return {
      action: choice ? "play" : "pass",
      cards: choice ? choice.ids : undefined,
      play: choice ? choice.play : undefined,
      thinkMs: thinkingDelay(difficulty),
    };
  }

  // ---------- 对外：按难度选打法 ----------

  // 会盘算的那套在 hint.js 里，排在本文件后面加载。用到时再去找，两个文件就不用互相引用；
  // 联机服务器、桌面版、网页版都一样，不会漏掉哪一边还在用旧打法。
  let brain = null;
  function getBrain() {
    if (brain) return brain;
    let mod = root.GDHint || null;
    if (!mod && typeof require === "function") {
      try {
        mod = require("./hint.js");
      } catch (e) {
        mod = null;
      }
    }
    brain = mod && typeof mod.decide === "function" ? mod : null;
    return brain;
  }

  function finishDecision(game, seat, decision, difficulty) {
    if (!decision) return null;
    if (decision.action === "play") {
      // 算出来的牌万一出不了（不应该发生），退回简单打法，别让牌局卡住
      if (!decision.cards || !game.validateSelection(seat, decision.cards).ok) return null;
    } else if (decision.action !== "pass") return null;
    decision.thinkMs = thinkingDelay(difficulty);
    return decision;
  }

  function chooseTurn(game, seat, difficulty = "standard") {
    if (difficulty === "easy") return chooseTurnLegacy(game, seat, difficulty);
    const mod = getBrain();
    if (mod) {
      const decision = finishDecision(game, seat, mod.decide(game, seat, difficulty), difficulty);
      if (decision) return decision;
    }
    return chooseTurnLegacy(game, seat, difficulty);
  }

  /**
   * 和 chooseTurn 一样，但可以分几小段算：返回 { done, decision, advance }。
   * advance() 每次算一小会儿；done 为 true 时 decision 可用（普通打法一上来就 done）。
   * 界面用它一边等“思考时间”一边算，不卡住动画。
   */
  function startTurn(game, seat, difficulty = "standard") {
    const plain = () => ({ done: true, decision: chooseTurnLegacy(game, seat, difficulty), advance: null });
    if (difficulty === "easy") return plain();
    const mod = getBrain();
    if (!mod || typeof mod.startDecide !== "function") return plain();
    const job = mod.startDecide(game, seat, difficulty);
    if (!job) return plain();
    const out = { done: false, decision: null, advance: null };
    const settle = () => {
      out.done = true;
      // 算不出来、或者算出的牌出不了（不应该发生）：退回简单打法，别让牌局卡住
      out.decision = finishDecision(game, seat, job.decision, difficulty) || chooseTurnLegacy(game, seat, difficulty);
    };
    if (job.done) settle();
    else {
      out.advance = () => {
        if (out.done) return;
        job.advance();
        if (job.done) settle();
      };
    }
    return out;
  }

  function applyTurn(game, seat, decision) {
    if (decision?.action === "play" && decision.cards?.length) {
      const result = game.play(seat, decision.cards);
      if (result.ok) return result;
    }
    const passed = game.pass(seat);
    if (passed.ok || game.trick?.lastPlay) return passed;
    // 领出无法过牌。候选失效时以一张现有手牌继续。
    const first = game.players[seat]?.hand[0];
    return first ? game.play(seat, [first.id]) : passed;
  }

  function thinkingDelay(difficulty) {
    const d = DIFFICULTY[difficulty] || DIFFICULTY.standard;
    return d.delay[0] + Math.random() * (d.delay[1] - d.delay[0]);
  }

  function suggestForHuman(game, seat, difficulty = "standard") {
    if (!game || game.phase !== "playing" || game.turn !== seat) return null;
    const hand = game.players[seat].hand;
    const level = game.level;
    const lastPlay = game.trick?.lastPlay || null;
    let candidates = generateCandidates(hand, level, lastPlay);
    if (!candidates.length) return { action: "pass", reason: "没有能管上的牌" };
    const finishers = finishingCandidates(candidates, hand.length);
    if (finishers.length) {
      const c = chooseFinisher(finishers);
      return { action: "play", cards: c.ids, play: c.play, reason: "这一手可以直接出完" };
    }
    const context = baseContext(game, seat, "standard", !lastPlay);
    const choice = chooseCandidate(candidates, context);
    if (!choice) {
      return { action: "pass", reason: "建议保留实力，过牌" };
    }
    return {
      action: "play",
      cards: choice.ids,
      play: choice.play,
      reason: !lastPlay ? "领出这手牌比较顺手" : "这手牌可以压住桌面",
    };
  }

  function getPlayableCandidates(game, seat) {
    if (!game || game.phase !== "playing" || game.turn !== seat) return [];
    return generateCandidates(
      game.players[seat].hand,
      game.level,
      game.trick?.lastPlay || null
    );
  }

  return {
    DIFFICULTY,
    SEAT_STYLES,
    seatStyle,
    generateCandidates,
    chooseTurn,
    chooseTurnLegacy,
    startTurn,
    thinkingDelay,
    applyTurn,
    suggestForHuman,
    getPlayableCandidates,
    splitHand,
    sortedCounts,
    rankGroups,
  };
});
