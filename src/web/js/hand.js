/* =========================================================
   掼蛋 · 拆牌
   把一手牌拆成最合适的几组（炸弹、同花顺、顺子、钢板、三连对、三带二……），
   让剩下的手数最少。智能理牌和提示共用这一套。
   只处理自己看得到的牌，不涉及牌桌上的信息。
   ========================================================= */
(function (root, factory) {
  const api = factory(root.GDEngine || (typeof require === "function" ? require("./engine.js") : null));
  if (typeof module === "object" && module.exports) module.exports = api;
  root.GDHand = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (E) {
  "use strict";
  if (!E) throw new Error("GDHand requires GDEngine");

  // 显示类别，从小到大：炸弹靠左，组合在中间，对子、单张靠右
  const CATEGORY = { BOMB: 0, COMBO: 1, PAIR: 2, SINGLE: 3 };
  // 同为“组合”时的先后：三带二、钢板、三连对、顺子、三张
  const TYPE_RANK = { fullhouse: 7, steel: 6, pairseq: 5, straight: 4, triple: 3 };
  const SEQUENCE_TYPES = ["straight", "pairseq", "steel", "straightflush"];
  const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3, J: 4 };

  /** 每一组算一“手”。单张、对子越小越吃亏，用来在手数相同时取舍。 */
  const HAND_COST = 100;
  const SEARCH_LIMIT = 120000; // 拆牌搜索的步数上限，超过就退回简单拆法

  function isJoker(card) {
    return card.rank >= 16;
  }

  function power(rank, level) {
    return E.rankPower(rank, level);
  }

  /** 一组之内的先后：大的在前，逢人配和级牌最前。 */
  function sortCardsDesc(cards, level) {
    return cards.slice().sort((a, b) => {
      const ja = isJoker(a);
      const jb = isJoker(b);
      if (ja !== jb) return ja ? -1 : 1;
      const pa = power(a.rank, level);
      const pb = power(b.rank, level);
      if (pa !== pb) return pb - pa;
      if (a.suit !== b.suit) return (SUIT_ORDER[a.suit] ?? 9) - (SUIT_ORDER[b.suit] ?? 9);
      return a.deck - b.deck;
    });
  }

  /** 顺子、三连对、钢板的窗口值里的 A：1 当小。 */
  function rankOfValue(value) {
    return value === 1 ? 14 : value;
  }

  /** 连牌的点数从大到小排；A 当 1 用的那次排在最后。 */
  function sequenceOrder(ranks, lowA) {
    return ranks.slice().sort((a, b) => {
      const va = a === 14 && lowA ? 1 : a;
      const vb = b === 14 && lowA ? 1 : b;
      return vb - va;
    });
  }

  /**
   * 只看“每个点数各有几张”，找出总代价最小的拆法。
   * 规则：每次处理剩下最小的那个点数，它要么单独成组，要么当一个连牌的开头。
   * 这样同一种拆法只会被枚举一次，结果可以按牌面缓存。
   */
  function solveCounts(startCounts, level) {
    const counts = startCounts.slice();
    const memo = new Map();
    let steps = 0;
    let truncated = false;

    const unitCost = (unit) => {
      let cost = HAND_COST;
      if (unit.type === "single") cost += Math.max(0, 15 - power(unit.ranks[0], level)) * 1.6;
      else if (unit.type === "pair") cost += Math.max(0, 14 - unit.ranks[0]) * 0.25;
      else if (unit.type === "fullhouse") cost += Math.max(0, 11 - unit.pairRank) * 0.15;
      return cost;
    };

    const rec = () => {
      let low = 0;
      for (let r = 2; r <= 14; r++) {
        if (counts[r] > 0) {
          low = r;
          break;
        }
      }
      if (!low) return { cost: 0, units: [] };
      const key = counts.join("");
      const hit = memo.get(key);
      if (hit) return hit;
      steps++;
      if (steps > SEARCH_LIMIT) truncated = true;

      let best = null;
      // consider: 按.take 把牌拿走，递归求剩下的拆法，再把牌放回去
      const consider = (unit, take) => {
        for (const [rank, n] of take) counts[rank] -= n;
        const sub = rec();
        for (const [rank, n] of take) counts[rank] += n;
        const cost = unitCost(unit) + sub.cost;
        if (!best || cost < best.cost) best = { cost, units: [unit, ...sub.units] };
      };
      const have = (r, n) => counts[r] >= n;

      if (!truncated) {
        // 顺子（含 A-2-3-4-5）
        if (low <= 10 && have(low, 1) && have(low + 1, 1) && have(low + 2, 1) && have(low + 3, 1) && have(low + 4, 1)) {
          consider(
            { type: "straight", ranks: [low, low + 1, low + 2, low + 3, low + 4] },
            [[low, 1], [low + 1, 1], [low + 2, 1], [low + 3, 1], [low + 4, 1]]
          );
        }
        if (low === 2 && have(2, 1) && have(3, 1) && have(4, 1) && have(5, 1) && have(14, 1)) {
          consider({ type: "straight", ranks: [14, 2, 3, 4, 5], lowA: true }, [[2, 1], [3, 1], [4, 1], [5, 1], [14, 1]]);
        }
        // 三连对（含 AA-22-33）
        if (low <= 12 && have(low, 2) && have(low + 1, 2) && have(low + 2, 2)) {
          consider({ type: "pairseq", ranks: [low, low + 1, low + 2] }, [[low, 2], [low + 1, 2], [low + 2, 2]]);
        }
        if (low === 2 && have(2, 2) && have(3, 2) && have(14, 2)) {
          consider({ type: "pairseq", ranks: [14, 2, 3], lowA: true }, [[2, 2], [3, 2], [14, 2]]);
        }
        // 钢板（含 AAA-222）
        if (low <= 13 && have(low, 3) && have(low + 1, 3)) {
          consider({ type: "steel", ranks: [low, low + 1] }, [[low, 3], [low + 1, 3]]);
        }
        if (low === 2 && have(2, 3) && have(14, 3)) {
          consider({ type: "steel", ranks: [14, 2], lowA: true }, [[2, 3], [14, 3]]);
        }
        // 三带二：对子不一定要比三张大。先把手里最小的对子留住，
        // 去配一个更大的三张（888 带 22，而不是 888 带 99、把 22 剩下来）。
        if (have(low, 2)) {
          for (let r = low + 1; r <= 14; r++) {
            if (have(r, 3)) consider({ type: "fullhouse", ranks: [r], pairRank: low }, [[low, 2], [r, 3]]);
          }
        }
        // 三带二：三张是当前最小的点数时，对子从更大的点数里挑
        if (have(low, 3)) {
          for (let r = low + 1; r <= 14; r++) {
            if (have(r, 2)) consider({ type: "fullhouse", ranks: [low], pairRank: r }, [[low, 3], [r, 2]]);
          }
        }
        if (have(low, 3)) consider({ type: "triple", ranks: [low] }, [[low, 3]]);
        if (have(low, 2)) consider({ type: "pair", ranks: [low] }, [[low, 2]]);
      }

      // 单独出一张也是正式的选项：有时先拆走一张，剩下的反而能凑成更好的组合
      if (!truncated) consider({ type: "single", ranks: [low] }, [[low, 1]]);
      if (best) {
        memo.set(key, best);
        return best;
      }
      // 搜索步数超了：剩下的对半分成对子和单张，不再细找（只读牌面，不改它）
      const units = [];
      let cost = 0;
      for (let r = low; r <= 14; r++) {
        const n = counts[r];
        for (let k = 0; k + 1 < n; k += 2) {
          const unit = { type: "pair", ranks: [r] };
          units.push(unit);
          cost += unitCost(unit);
        }
        if (n % 2) {
          const unit = { type: "single", ranks: [r] };
          units.push(unit);
          cost += unitCost(unit);
        }
      }
      const result = { cost, units };
      memo.set(key, result);
      return result;
      memo.set(key, result);
      return result;
    };

    const solution = rec();
    return { units: solution.units, cost: solution.cost, truncated, steps };
  }

  /**
   * 把一手牌拆成几组。
   * 返回 { groups, hands, truncated }：groups 每项 { type, category, cards, key }；
   * hands 是打出这手牌要用的组数。逢人配不参与拆分（它能顶任何牌），单独成组。
   */
  function decompose(cards, level) {
    const wilds = cards.filter((card) => E.isWild(card, level));
    let rest = cards.filter((card) => !E.isWild(card, level));
    const groups = [];

    const take = (list) => {
      const ids = new Set(list.map((card) => card.id));
      rest = rest.filter((card) => !ids.has(card.id));
    };
    // 组内顺序由调用方定：普通组按牌力，连牌按连牌的高低
    const add = (type, category, list, key) => {
      take(list);
      groups.push({ type, category, cards: list, key });
    };

    const byRank = new Map();
    for (const card of rest) {
      if (!byRank.has(card.rank)) byRank.set(card.rank, []);
      byRank.get(card.rank).push(card);
    }

    // 1) 四张王 = 天王炸
    const bigJokers = byRank.get(17) || [];
    const smallJokers = byRank.get(16) || [];
    if (bigJokers.length >= 2 && smallJokers.length >= 2) {
      add(
        "jokerbomb",
        CATEGORY.BOMB,
        sortCardsDesc([...bigJokers.slice(0, 2), ...smallJokers.slice(0, 2)], level),
        999
      );
    }

    // 2) 自然炸弹：四张以上的同点牌整组留着，不拆
    for (const [rank, list] of byRank) {
      if (rank < 16 && list.length >= 4) {
        add("bomb", CATEGORY.BOMB, sortCardsDesc(list, level), 500 + list.length * 10 + rank);
      }
    }

    // 3) 同花顺：五张同花色的顺子（A 可以当 1）
    for (const suit of ["S", "H", "C", "D"]) {
      const inSuit = rest.filter((card) => card.suit === suit);
      const used = new Set();
      for (let high = 14; high >= 5; high--) {
        const picked = [];
        for (let i = 4; i >= 0; i--) {
          const rank = rankOfValue(high - i);
          const card = inSuit.find((item) => item.rank === rank && !used.has(item.id));
          if (!card) break;
          picked.push(card);
        }
        if (picked.length !== 5) continue;
        picked.forEach((card) => used.add(card.id));
        add("straightflush", CATEGORY.BOMB, picked.reverse(), 400 + high);
      }
    }

    // 4) 王对子、单张王
    for (const rank of [17, 16]) {
      let jokers = rest.filter((card) => card.rank === rank);
      while (jokers.length >= 2) {
        add("pair", CATEGORY.PAIR, jokers.slice(0, 2), rank);
        jokers = jokers.slice(2);
      }
      // 单张的王在下面单独成组
      jokers.forEach((card) => add("single", CATEGORY.SINGLE, [card], rank));
    }

    // 5) 其余的牌：按点数计数，找代价最小的拆法
    const counts = new Array(15).fill(0);
    for (const card of rest) counts[card.rank]++;
    const { units, truncated } = solveCounts(counts, level);
    const pool = new Map();
    for (const card of rest) {
      if (!pool.has(card.rank)) pool.set(card.rank, []);
      pool.get(card.rank).push(card);
    }
    const draw = (rank, n) => sortCardsDesc((pool.get(rank) || []).splice(0, n), level);
    for (const unit of units) {
      const sequence = unit.type === "straight" || unit.type === "pairseq" || unit.type === "steel";
      let cards;
      if (unit.type === "straight") cards = sequenceOrder(unit.ranks, unit.lowA).map((rank) => draw(rank, 1)[0]);
      else if (unit.type === "pairseq") cards = sequenceOrder(unit.ranks, unit.lowA).flatMap((rank) => draw(rank, 2));
      else if (unit.type === "steel") cards = sequenceOrder(unit.ranks, unit.lowA).flatMap((rank) => draw(rank, 3));
      else if (unit.type === "fullhouse") cards = [...draw(unit.ranks[0], 3), ...draw(unit.pairRank, 2)];
      else cards = draw(unit.ranks[0], unit.type === "triple" ? 3 : unit.type === "pair" ? 2 : 1);
      // 连牌按连牌的高低排先后，其余按牌力（级牌比 A 大）
      const key = sequence
        ? unit.lowA
          ? Math.max(...unit.ranks.filter((rank) => rank !== 14))
          : Math.max(...unit.ranks)
        : power(unit.ranks[0], level);
      const category = unit.type === "pair" ? CATEGORY.PAIR : unit.type === "single" ? CATEGORY.SINGLE : CATEGORY.COMBO;
      groups.push({ type: unit.type, category, cards, key });
    }

    // 6) 逢人配
    wilds.forEach((card) => groups.push({ type: "wild", category: CATEGORY.SINGLE, cards: [card], key: 0 }));

    return { groups, hands: groups.length, truncated };
  }

  function groupOrder(a, b) {
    if (a.category !== b.category) return a.category - b.category;
    if (a.category === CATEGORY.BOMB) {
      if (a.key !== b.key) return b.key - a.key;
    } else if (a.category === CATEGORY.COMBO) {
      const ta = TYPE_RANK[a.type] || 0;
      const tb = TYPE_RANK[b.type] || 0;
      if (ta !== tb) return tb - ta;
    }
    if (a.key !== b.key) return b.key - a.key;
    return a.cards[0].id < b.cards[0].id ? -1 : 1;
  }

  /** 主要点数是级牌、又不是连牌的那一组（级牌的炸弹、三张、对子、三带二、单张）。 */
  function levelGroup(groups, level) {
    let found = null;
    for (const group of groups) {
      if (SEQUENCE_TYPES.includes(group.type)) continue;
      const main = group.cards[0];
      if (isJoker(main) || main.rank !== level) continue;
      if (group.type === "fullhouse") continue;
      if (!found || group.cards.length > found.cards.length) found = group;
    }
    return found;
  }

  /**
   * 智能理牌：返回摆好顺序的牌和分组。
   * { cards, groups: [{ ids, type, category }], hands }
   */
  function smartSort(cards, level) {
    const { groups, hands } = decompose(cards, level);
    const wilds = groups.filter((group) => group.type === "wild");
    const baseGroups = groups.filter((group) => group.type !== "wild");
    const wildCards = wilds.flatMap((group) => group.cards);

    // 三带二如果拿级牌当对子，就把它拆成“三张 + 一对级牌”摆在两边：
    // 级牌比普通牌珍贵，不能让它藏在三带二里面不显眼。
    const rest = [];
    for (const group of baseGroups) {
      if (group.type === "fullhouse") {
        const counts = new Map();
        for (const card of group.cards) counts.set(card.rank, (counts.get(card.rank) || 0) + 1);
        const pairRank = [...counts.entries()].find(([, count]) => count === 2)?.[0];
        if (pairRank === level) {
          const pair = group.cards.filter((card) => card.rank === pairRank);
          const triple = group.cards.filter((card) => card.rank !== pairRank);
          if (pair.length === 2 && triple.length === 3) {
            rest.push({ type: "triple", category: CATEGORY.COMBO, cards: triple, key: power(triple[0].rank, level) });
            rest.push({ type: "pair", category: CATEGORY.PAIR, cards: pair, key: power(pairRank, level) });
            continue;
          }
        }
      }
      rest.push(group);
    }

    // 逢人配挨着同点数的级牌摆，摆在最左边：三张级牌 + 逢人配就是炸弹，一眼看得出来
    const target = wildCards.length ? levelGroup(rest, level) : null;
    if (target) {
      const total = target.cards.length + wildCards.length;
      if (target.type !== "bomb" && target.type !== "fullhouse") {
        target.type = total >= 4 ? "bomb" : total === 3 ? "triple" : "pair";
        target.category = total >= 4 ? CATEGORY.BOMB : total === 3 ? CATEGORY.COMBO : CATEGORY.PAIR;
        target.key = 300 + power(level, level);
      }
      target.cards = [...wildCards, ...target.cards];
    } else {
      wildCards.forEach((card) => {
        rest.push({ type: "wild", category: CATEGORY.SINGLE, cards: [card], key: power(level, level) });
      });
    }

    const ordered = rest.slice().sort(groupOrder);
    const flat = [];
    const result = ordered.map((group) => {
      flat.push(...group.cards);
      return { ids: group.cards.map((card) => card.id), type: group.type, category: group.category };
    });
    return { cards: flat, groups: result, hands: result.length };
  }

  /** 同一点的牌叠成一列时，列里的先后：逢人配最先（露在最前面），其余按花色、副数。 */
  function stackOrder(cards, level) {
    return cards.slice().sort((a, b) => {
      const wa = E.isWild(a, level) ? 0 : 1;
      const wb = E.isWild(b, level) ? 0 : 1;
      if (wa !== wb) return wa - wb;
      if (a.suit !== b.suit) return (SUIT_ORDER[a.suit] ?? 9) - (SUIT_ORDER[b.suit] ?? 9);
      return a.deck - b.deck;
    });
  }

  /**
   * 立体理牌：同点数的牌叠成一列，列从小到大（自然点数，级牌不提前）排开。
   * 一列最多 maxLayers 张；超过就均匀分成几列（一手最多 8 张同点，会拆成两列）。
   * 返回 { cards, columns: [{ rank, ids }], maxLayers }：
   *   cards 是摆好的顺序（一列接一列，列内从“最前面那张”往后），UI 直接照这个顺序排。
   */
  function stackSort(cards, level, maxLayers = 4) {
    const cap = Math.max(1, Math.floor(maxLayers) || 4);
    const groups = new Map();
    for (const card of cards) {
      if (!groups.has(card.rank)) groups.set(card.rank, []);
      groups.get(card.rank).push(card);
    }
    // 自然点数从大到小：大王、小王、A、K……2（级牌留在自己点数那一列，用“级”角标认）
    const order = Array.from(groups.keys()).sort((a, b) => b - a);
    const columns = [];
    for (const rank of order) {
      const members = stackOrder(groups.get(rank), level);
      // 张数多就均分成几列，别让某一列特别高
      const columnCount = Math.ceil(members.length / cap);
      const base = Math.floor(members.length / columnCount);
      const extra = members.length % columnCount;
      let start = 0;
      for (let index = 0; index < columnCount; index++) {
        const size = base + (index < extra ? 1 : 0);
        const column = members.slice(start, start + size);
        start += size;
        columns.push({ rank, ids: column.map((card) => card.id), cards: column });
      }
    }
    const flat = [];
    let layers = 0;
    for (const column of columns) {
      flat.push(...column.cards);
      layers = Math.max(layers, column.cards.length);
    }
    return {
      cards: flat,
      columns: columns.map(({ rank, ids }) => ({ rank, ids })),
      maxLayers: layers,
    };
  }

  /**
   * 还贡时推荐还哪一张：优先还单张，尽量不拆对子、三张、顺子和炸弹；
   * 同样不拆组合时，先还点数小的。eligible 是规则允许还的牌。
   * 返回 { card, reason, groupType } 或 null。
   */
  function bestReturnCard(hand, level, eligible) {
    const allowed = new Set((eligible || []).map((card) => card.id));
    if (!allowed.size) return null;
    const { groups } = decompose(hand, level);
    const groupOf = new Map();
    for (const group of groups) {
      for (const card of group.cards) groupOf.set(card.id, group);
    }
    const breakCost = {
      single: 0,
      pair: 12,
      triple: 24,
      fullhouse: 32,
      straight: 28,
      pairseq: 28,
      steel: 28,
      bomb: 160,
      straightflush: 180,
      jokerbomb: 200,
      wild: 500,
    };
    const reasonText = {
      single: "单张，不拆对子和组合",
      pair: "会拆掉一对",
      triple: "会拆掉三张",
      fullhouse: "会拆掉三带二",
      straight: "会拆掉顺子",
      pairseq: "会拆掉连对",
      steel: "会拆掉钢板",
      bomb: "会拆掉炸弹",
      straightflush: "会拆掉同花顺",
      jokerbomb: "会拆掉天王炸",
      wild: "会拆掉逢人配",
    };
    let best = null;
    for (const card of hand) {
      if (!allowed.has(card.id)) continue;
      const group = groupOf.get(card.id) || { type: "single", cards: [card] };
      const cost = (breakCost[group.type] ?? 20) + power(card.rank, level) * 0.6 +
        (SUIT_ORDER[card.suit] ?? 9) * 0.01 + card.deck * 0.001;
      if (!best || cost < best.cost) {
        const reason = reasonText[group.type] || "会拆掉一组牌";
        const suffix = group.type === "pair" || group.type === "triple" ? `（${E.rankLabel(card.rank)}）` : "";
        best = { card, cost, groupType: group.type, reason: reason + suffix };
      }
    }
    return best ? { card: best.card, reason: best.reason, groupType: best.groupType } : null;
  }

  return {
    CATEGORY,
    bestReturnCard,
    decompose,
    smartSort,
    solveCounts,
    sortCardsDesc,
    stackSort,
  };
});
