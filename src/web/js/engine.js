/* =========================================================
   掼蛋 · 规则引擎
   两副牌 · 对家搭档 · 逢人配 · 进贡还贡 · 从 2 打到 A
   ========================================================= */
(function (root, factory) {
  const engine = factory();
  if (typeof module === "object" && module.exports) module.exports = engine;
  root.GDEngine = engine;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SUITS = [
    { id: "S", symbol: "♠", name: "黑桃", color: "black" },
    { id: "H", symbol: "♥", name: "红桃", color: "red" },
    { id: "C", symbol: "♣", name: "梅花", color: "black" },
    { id: "D", symbol: "♦", name: "方块", color: "red" },
  ];
  const SUIT_MAP = Object.fromEntries(SUITS.map((s) => [s.id, s]));
  const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3, J: 4 };

  const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
  const RANK_LABELS = {
    2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8",
    9: "9", 10: "10", 11: "J", 12: "Q", 13: "K", 14: "A",
    16: "小王", 17: "大王",
  };
  const LEVEL_NAMES = {
    2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8",
    9: "9", 10: "10", 11: "J", 12: "Q", 13: "K", 14: "A",
  };

  const TYPES = {
    SINGLE: "single",
    PAIR: "pair",
    TRIPLE: "triple",
    FULLHOUSE: "fullhouse",
    STRAIGHT: "straight",
    PAIRSEQ: "pairseq",
    STEEL: "steel",
    BOMB: "bomb",
    STRAIGHTFLUSH: "straightflush",
    JOKERBOMB: "jokerbomb",
  };

  const TYPE_LABELS = {
    single: "单张",
    pair: "对子",
    triple: "三张",
    fullhouse: "三带二",
    straight: "顺子",
    pairseq: "三连对",
    steel: "钢板",
    bomb: "炸弹",
    straightflush: "同花顺",
    jokerbomb: "天王炸",
  };

  const TYPE_STRENGTH = {
    single: 1,
    pair: 2,
    triple: 3,
    straight: 4,
    pairseq: 5,
    steel: 6,
    fullhouse: 7,
    bomb: 8,
    straightflush: 9,
    jokerbomb: 10,
  };

  const SEAT_NAMES = ["南家", "东家", "北家", "西家"];
  const SEAT_DIRECTIONS = ["下方", "右方", "上方", "左方"];
  const TEAM_NAMES = ["我方", "对方"];

  function rankLabel(rank) {
    return RANK_LABELS[rank] || String(rank);
  }

  function levelLabel(level) {
    return LEVEL_NAMES[level] || String(level);
  }

  function suitOf(card) {
    return SUIT_MAP[card.suit] || null;
  }

  function cardLabel(card) {
    if (card.rank === 16) return "小王";
    if (card.rank === 17) return "大王";
    return rankLabel(card.rank) + (SUIT_MAP[card.suit] ? SUIT_MAP[card.suit].symbol : "");
  }

  function isJoker(card) {
    return card.rank >= 16;
  }

  function isWild(card, level) {
    return card.rank === level && card.suit === "H" && level < 15;
  }

  /** 单张、对子、三张等按“级牌最大”的牌力。顺序/连对/钢板按自然点数。 */
  function rankPower(rank, level) {
    if (rank >= 16) return rank;
    if (rank === level) return 15;
    return rank;
  }

  function sequenceLabel(value) {
    return value === 1 ? "A" : rankLabel(value);
  }

  function makeDeck() {
    const cards = [];
    for (let deck = 0; deck < 2; deck++) {
      for (const suit of SUITS) {
        for (const rank of RANKS) {
          cards.push({
            id: `${suit.id}${rank}_${deck}`,
            suit: suit.id,
            rank,
            deck,
          });
        }
      }
      cards.push({ id: `SJ_${deck}`, suit: "J", rank: 16, deck });
      cards.push({ id: `BJ_${deck}`, suit: "J", rank: 17, deck });
    }
    return cards;
  }

  function shuffle(array, rng = Math.random) {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
  }

  function sortHand(cards, level, mode = "rank") {
    const suitOrder = { S: 0, H: 1, C: 2, D: 3, J: 4 };
    const byPower = (a, b) => {
      if (a.rank !== b.rank) {
        // 级牌排最前，其次王，再按牌力倒序，最后按自然点
        const pa = rankPower(a.rank, level);
        const pb = rankPower(b.rank, level);
        const ja = isJoker(a);
        const jb = isJoker(b);
        if (ja && jb) return b.rank - a.rank;
        if (ja !== jb) return ja ? -1 : 1;
        if (pa !== pb) return pb - pa;
      }
      if (a.suit !== b.suit) return (suitOrder[a.suit] ?? 9) - (suitOrder[b.suit] ?? 9);
      return a.deck - b.deck;
    };
    return cards.slice().sort((a, b) => {
      if (mode === "suit") {
        const sa = suitOrder[a.suit] ?? 9;
        const sb = suitOrder[b.suit] ?? 9;
        if (sa !== sb) return sa - sb;
        return byPower(a, b);
      }
      return byPower(a, b);
    });
  }

  function groupByRank(cards) {
    const map = new Map();
    for (const card of cards) {
      if (!map.has(card.rank)) map.set(card.rank, []);
      map.get(card.rank).push(card);
    }
    return map;
  }

  function lowAValue(rank) {
    return rank === 14 ? 1 : rank;
  }

  function windowValues(start, count) {
    const values = [];
    for (let i = 0; i < count; i++) values.push(start + i);
    return values;
  }

  function nativeRankForSequenceValue(value) {
    return value === 1 ? 14 : value;
  }

  function naturalRanksFitWindow(naturals, values) {
    // 自然牌必须是窗口里的点数；A 可当 1 或 14。返回映射 value -> [cards]。
    const slots = new Map(values.map((v) => [v, []]));
    for (const card of naturals) {
      if (card.rank >= 16) return null;
      let value = null;
      if (card.rank === 14) {
        if (values.includes(1) && !values.includes(14)) value = 1;
        else if (values.includes(14) && !values.includes(1)) value = 14;
        else if (values.includes(14)) value = 14;
        else if (values.includes(1)) value = 1;
      } else if (values.includes(card.rank)) {
        value = card.rank;
      }
      if (value === null) return null;
      const arr = slots.get(value);
      if (arr.length >= 4) return null;
      arr.push(card);
    }
    return slots;
  }

  function assignmentFor(wildCard, rank, suit, asLabel) {
    return {
      cardId: wildCard.id,
      rank,
      suit: suit || null,
      label: asLabel || rankLabel(rank),
    };
  }

  function makePlay(type, cards, key, extra = {}) {
    return {
      type,
      cards: cards.map((c) => ({ ...c })),
      key,
      size: cards.length,
      bomb: false,
      bombTier: 0,
      mainRank: extra.mainRank ?? null,
      wildAssignments: extra.wildAssignments || {},
      label: TYPE_LABELS[type] || type,
      note: extra.note || "",
      ...extra,
    };
  }

  function bombPlay(type, cards, key, extra = {}) {
    const play = makePlay(type, cards, key, extra);
    play.bomb = true;
    if (type === TYPES.JOKERBOMB) play.bombTier = 1000;
    else if (type === TYPES.STRAIGHTFLUSH) play.bombTier = 55;
    else play.bombTier = cards.length * 10;
    return play;
  }

  function typeLabel(playOrType) {
    if (!playOrType) return "";
    const t = typeof playOrType === "string" ? playOrType : playOrType.type;
    if (t === "bomb") return `${playOrType.cards ? playOrType.cards.length : ""}张炸弹`;
    return TYPE_LABELS[t] || t;
  }

  function parsePlay(cards, level, lastPlay = null) {
    return playOptions(cards, level, lastPlay)[0] || null;
  }

  /** 从最强到最弱列出同一组牌可用的解释。 */
  function playOptions(cards, level, lastPlay = null) {
    if (!Array.isArray(cards) || cards.length === 0 || cards.length > 10) return [];
    const uniqueIds = new Set(cards.map((c) => c.id));
    if (uniqueIds.size !== cards.length) return [];

    const wildsAll = cards.filter((c) => isWild(c, level));
    const naturalsAll = cards.filter((c) => !isWild(c, level));
    const counts = groupByRank(naturalsAll);
    const candidates = [];
    const seen = new Set();

    const push = (play) => {
      if (!play) return;
      const sig = [play.type, play.key, play.cards.map((c) => c.id).sort().join(",")].join("|");
      if (seen.has(sig)) return;
      seen.add(sig);
      candidates.push(play);
    };

    // ---------- 王炸、王的对子、单张 ----------
    const jokerCards = naturalsAll.filter(isJoker);
    if (cards.length === 4 && jokerCards.length === 4) {
      const small = jokerCards.filter((c) => c.rank === 16).length;
      const big = jokerCards.filter((c) => c.rank === 17).length;
      if (small === 2 && big === 2) {
        push(
          bombPlay(TYPES.JOKERBOMB, cards, 999, {
            note: "四王齐聚，天下无敌",
          })
        );
        return orderedPlayOptions(candidates, lastPlay);
      }
    }

    if (cards.length === 2 && jokerCards.length === 2 && wildsAll.length === 0) {
      if (jokerCards[0].rank === jokerCards[1].rank) {
        const rank = jokerCards[0].rank;
        push(makePlay(TYPES.PAIR, cards, rankPower(rank, level), { mainRank: rank }));
      } else {
        return [];
      }
    }

    if (cards.length === 1) {
      const c = cards[0];
      push(makePlay(TYPES.SINGLE, cards, rankPower(c.rank, level), { mainRank: c.rank }));
      return orderedPlayOptions(candidates, lastPlay);
    }

    // 含王且不是王炸/王对子/带王的三带二，不能组成其它牌型
    const hasJoker = jokerCards.length > 0;

    // ---------- 同点数：单/对/三/炸弹 ----------
    if (!hasJoker) {
      const naturalRankKeys = Array.from(counts.keys());
      if (naturalRankKeys.length <= 1) {
        let rank = naturalRankKeys.length ? naturalRankKeys[0] : level;
        if (wildsAll.length === cards.length) {
          // 两张逢人配一起出，按普通级牌对子理解
          if (cards.length === 2) {
            rank = level;
          } else {
            rank = null;
          }
        }

        if (rank !== null) {
          const n = cards.length;
          const assignments = {};
          const wildsToRank = cards.filter((c) => isWild(c, level));
          wildsToRank.forEach((c) => {
            assignments[c.id] = assignmentFor(c, rank, null, rankLabel(rank));
          });
          if (n === 2) {
            push(
              makePlay(TYPES.PAIR, cards, rankPower(rank, level), {
                mainRank: rank,
                wildAssignments: assignments,
              })
            );
          } else if (n === 3) {
            push(
              makePlay(TYPES.TRIPLE, cards, rankPower(rank, level), {
                mainRank: rank,
                wildAssignments: assignments,
              })
            );
          } else if (n >= 4 && n <= 10) {
            push(
              bombPlay(TYPES.BOMB, cards, rankPower(rank, level), {
                mainRank: rank,
                wildAssignments: assignments,
                note: n > 8 ? "逢人配铸成的超级炸弹" : "",
              })
            );
          }
        }
      }
    }

    // ---------- 三带二 ----------
    if (cards.length === 5 && jokerCards.length <= 2) {
      for (let tripleRank = 2; tripleRank <= 14; tripleRank++) {
        for (let pairRank = 2; pairRank <= 17; pairRank++) {
          if (pairRank === tripleRank) continue;
          if (pairRank >= 15 && pairRank <= 15) continue;
          if (pairRank === 15) continue;
          let outside = false;
          for (const card of naturalsAll) {
            if (card.rank !== tripleRank && card.rank !== pairRank) {
              outside = true;
              break;
            }
          }
          if (outside) continue;
          const natTriple = counts.get(tripleRank)?.length || 0;
          const natPair = counts.get(pairRank)?.length || 0;
          if (natTriple > 3 || natPair > 2) continue;
          if (natTriple + natPair !== naturalsAll.length) continue;
          if (natTriple === 0) continue;
          if (pairRank >= 16 && natPair !== 2) continue;
          let pairDeficit = 2 - natPair;
          let tripleDeficit = 3 - natTriple;
          // 两张逢人配如独立当对子，只能当级牌对子
          if (natPair === 0 && pairDeficit === 2) {
            if (pairRank !== level) continue;
          }
          if (tripleDeficit + pairDeficit !== wildsAll.length) continue;
          if (tripleDeficit > wildsAll.length || pairDeficit > wildsAll.length) continue;
          if (tripleRank >= 16) continue;
          const wilds = wildsAll.slice();
          const assignments = {};
          for (let i = 0; i < tripleDeficit; i++) {
            const w = wilds.shift();
            assignments[w.id] = assignmentFor(w, tripleRank, null, rankLabel(tripleRank));
          }
          for (let i = 0; i < pairDeficit; i++) {
            const w = wilds.shift();
            assignments[w.id] = assignmentFor(w, pairRank, null, rankLabel(pairRank));
          }
          push(
            makePlay(TYPES.FULLHOUSE, cards, rankPower(tripleRank, level), {
              mainRank: tripleRank,
              pairRank,
              wildAssignments: assignments,
            })
          );
        }
      }
    }

    // ---------- 顺子、同花顺 ----------
    if (cards.length === 5 && !hasJoker && naturalsAll.length > 0) {
      for (let high = 5; high <= 14; high++) {
        const values = windowValues(high - 4, 5);
        const slots = naturalRanksFitWindow(naturalsAll, values);
        if (!slots) continue;
        let deficits = 0;
        let duplicate = false;
        for (const v of values) {
          const arr = slots.get(v);
          if (arr.length > 1) duplicate = true;
          if (arr.length === 0) deficits++;
        }
        if (duplicate) continue;
        if (deficits !== wildsAll.length) continue;
        const wilds = wildsAll.slice();
        const assignments = {};
        for (const v of values) {
          const arr = slots.get(v);
          if (arr.length === 0) {
            const w = wilds.shift();
            assignments[w.id] = assignmentFor(
              w,
              nativeRankForSequenceValue(v),
              null,
              sequenceLabel(v)
            );
          }
        }
        push(
          makePlay(TYPES.STRAIGHT, cards, high, {
            mainRank: high,
            wildAssignments: assignments,
            sequenceHigh: high,
          })
        );

        // 同花顺：所有自然牌同花色
        const suits = new Set(naturalsAll.map((c) => c.suit));
        if (suits.size === 1) {
          const suit = naturalsAll[0].suit;
          const sfAssignments = { ...assignments };
          for (const w of wildsAll) {
            if (!sfAssignments[w.id]) {
              // 理论上不会走到，但保留兜底
              sfAssignments[w.id] = assignmentFor(w, level, suit, "配");
            } else {
              sfAssignments[w.id].suit = suit;
            }
          }
          // 重新标记每张配牌的花色
          for (const v of values) {
            if (slots.get(v).length === 0) {
              // 找到尚未分配的具体配牌
              const assigned = Object.values(sfAssignments).find(
                (a) => a.rank === nativeRankForSequenceValue(v) && !a.suit
              );
              if (assigned) assigned.suit = suit;
            }
          }
          push(
            bombPlay(TYPES.STRAIGHTFLUSH, cards, high, {
              mainRank: high,
              suit,
              wildAssignments: sfAssignments,
              sequenceHigh: high,
              note: "同花顺",
            })
          );
        }
      }
    }

    // ---------- 三连对 ----------
    if (cards.length === 6 && !hasJoker) {
      for (let start = 1; start <= 12; start++) {
        const values = windowValues(start, 3);
        const slots = naturalRanksFitWindow(naturalsAll, values);
        if (!slots) continue;
        let deficits = 0;
        let overflow = false;
        for (const v of values) {
          const n = slots.get(v).length;
          if (n > 2) overflow = true;
          deficits += Math.max(0, 2 - n);
        }
        if (overflow) continue;
        if (deficits !== wildsAll.length) continue;
        const wilds = wildsAll.slice();
        const assignments = {};
        for (const v of values) {
          const n = slots.get(v).length;
          for (let i = n; i < 2; i++) {
            const w = wilds.shift();
            assignments[w.id] = assignmentFor(
              w,
              nativeRankForSequenceValue(v),
              null,
              sequenceLabel(v)
            );
          }
        }
        push(
          makePlay(TYPES.PAIRSEQ, cards, start + 2, {
            mainRank: start + 2,
            wildAssignments: assignments,
            sequenceHigh: start + 2,
          })
        );
      }
    }

    // ---------- 钢板 ----------
    if (cards.length === 6 && !hasJoker) {
      for (let start = 1; start <= 13; start++) {
        const values = windowValues(start, 2);
        const slots = naturalRanksFitWindow(naturalsAll, values);
        if (!slots) continue;
        let deficits = 0;
        let overflow = false;
        for (const v of values) {
          const n = slots.get(v).length;
          if (n > 3) overflow = true;
          deficits += Math.max(0, 3 - n);
        }
        if (overflow) continue;
        if (deficits !== wildsAll.length) continue;
        const wilds = wildsAll.slice();
        const assignments = {};
        for (const v of values) {
          const n = slots.get(v).length;
          for (let i = n; i < 3; i++) {
            const w = wilds.shift();
            assignments[w.id] = assignmentFor(
              w,
              nativeRankForSequenceValue(v),
              null,
              sequenceLabel(v)
            );
          }
        }
        push(
          makePlay(TYPES.STEEL, cards, start + 1, {
            mainRank: start + 1,
            wildAssignments: assignments,
            sequenceHigh: start + 1,
          })
        );
      }
    }

    return orderedPlayOptions(candidates, lastPlay);
  }

  function orderedPlayOptions(candidates, lastPlay) {
    const legal = lastPlay ? candidates.filter((play) => beats(play, lastPlay)) : candidates;
    return legal.sort((a, b) => comparePlays(a, b)).reverse();
  }

  function playOptionId(play) {
    return `${play.type}:${play.key}`;
  }

  function comparePlays(a, b) {
    if (!a) return b ? -1 : 0;
    if (!b) return 1;
    if (a.bomb !== b.bomb) return a.bomb ? 1 : -1;
    if (a.bomb && b.bomb) {
      if (a.bombTier !== b.bombTier) return a.bombTier - b.bombTier;
      return a.key - b.key;
    }
    if (a.type !== b.type) return TYPE_STRENGTH[a.type] - TYPE_STRENGTH[b.type];
    return a.key - b.key;
  }

  function beats(candidate, lastPlay) {
    if (!candidate) return false;
    if (!lastPlay) return true;
    if (candidate.bomb && !lastPlay.bomb) return true;
    if (!candidate.bomb && lastPlay.bomb) return false;
    if (candidate.bomb && lastPlay.bomb) {
      if (candidate.bombTier !== lastPlay.bombTier) return candidate.bombTier > lastPlay.bombTier;
      return candidate.key > lastPlay.key;
    }
    if (candidate.type !== lastPlay.type) return false;
    if (candidate.cards.length !== lastPlay.cards.length) return false;
    return candidate.key > lastPlay.key;
  }

  function canPass(state) {
    return !!state && !!state.lastPlay && state.turn !== state.lastPlayer;
  }

  function describePlay(play) {
    if (!play) return "不出";
    let head = typeLabel(play);
    if (play.note && play.note !== head) head += " · " + play.note;
    const assignmentText = Object.entries(play.wildAssignments || {})
      .map(([id, a]) => {
        const card = play.cards.find((c) => c.id === id);
        return `${card ? cardLabel(card) : "配"} 当 ${a.label}${a.suit ? SUIT_MAP[a.suit]?.symbol || "" : ""}`;
      })
      .join("、");
    return assignmentText ? `${head}（${assignmentText}）` : head;
  }

  function nextSeat(seat) {
    return (seat + 1) % 4;
  }

  function partnerSeat(seat) {
    return (seat + 2) % 4;
  }

  function teamOfSeat(seat) {
    return seat % 2;
  }

  function seatName(seat) {
    return SEAT_NAMES[seat] || `座位${seat}`;
  }

  /** 名字只留中文、字母、数字和几个符号，最多 8 个字。 */
  function cleanName(raw) {
    const text = String(raw == null ? "" : raw)
      .replace(/[^\p{Script=Han}\p{L}\p{N} ·-]/gu, "")
      .replace(/\s+/g, " ")
      .trim();
    return Array.from(text).slice(0, 8).join("");
  }

  function displayNameForSeat(seat, options = {}) {
    const humanSeats = options.humanSeats || [];
    if (humanSeats.length <= 1) {
      if (seat === 0) return "你";
      if (seat === 2) return "北家";
      return seatName(seat);
    }
    if (humanSeats.includes(seat)) {
      const idx = humanSeats.indexOf(seat);
      if (seat === 0) return "你";
      return `玩家 ${idx + 1}`;
    }
    return `${seatName(seat)} · 电脑`;
  }

  // ---------- 牌型示例 ----------
  function cardFromSpec(spec) {
    // "S2" / "H14" / "SJ" / "BJ"
    if (spec === "SJ") return { id: "SJ_demo", suit: "J", rank: 16, deck: 0 };
    if (spec === "BJ") return { id: "BJ_demo", suit: "J", rank: 17, deck: 0 };
    const suit = spec[0];
    const rank = parseInt(spec.slice(1), 10);
    return { id: spec, suit, rank, deck: 0 };
  }

  // =========================================================
  //  对局
  // =========================================================

  class Game {
    constructor(options = {}) {
      this.options = {
        humanSeats: [0],
        difficulty: "standard",
        openHands: false,
        controllerSlots: {},
        beginnerHints: false,
        rng: Math.random,
        ...options,
      };
      this.players = [0, 1, 2, 3].map((seat) => {
        const human = this.options.humanSeats.includes(seat);
        return {
          seat,
          name: displayNameForSeat(seat, this.options),
          seatName: SEAT_NAMES[seat],
          team: teamOfSeat(seat),
          isHuman: human,
          controllerSlot: this.options.controllerSlots[seat] ?? (human ? this.options.controllerSlots[seat] : null),
          hand: [],
          finishPlace: null,
          finishOrder: null,
          passed: false,
          lastPassSeq: null,
        };
      });
      this.teamLevels = [2, 2];
      this.teamLevelsBefore = [2, 2];
      this.activeTeam = 0;
      this.level = 2;
      this.handNumber = 0;
      this.phase = "idle"; // idle | tribute | playing | roundEnd | matchEnd
      this.turn = null;
      this.trick = null;
      this.finishOrder = [];
      this.lastAction = null;
      this.lastRoundResult = null;
      this.pendingPreviousResult = null;
      this.tribute = null;
      this.roundResult = null;
      this.matchWinner = null;
      this.matchWon = false;
      this.log = [];
      this.playedCards = [];
      this.actionSeq = 0;
      this._firstHand = true;
      this._lastHumanPrompt = null;
      this._roundSerial = 0;
    }

    resetMatch() {
      this.teamLevels = [2, 2];
      this.teamLevelsBefore = [2, 2];
      this.activeTeam = 0;
      this.level = 2;
      this.handNumber = 0;
      this.phase = "idle";
      this.turn = null;
      this.trick = null;
      this.finishOrder = [];
      this.roundResult = null;
      this.matchWinner = null;
      this.matchWon = false;
      this.pendingPreviousResult = null;
      this.tribute = null;
      this.log = [];
      this.playedCards = [];
      this.actionSeq = 0;
      this._firstHand = true;
      this.players.forEach((p) => {
        p.hand = [];
        p.finishPlace = null;
        p.finishOrder = null;
        p.passed = false;
        p.lastPassSeq = null;
      });
    }

    startMatch() {
      this.resetMatch();
      this.handNumber = 1;
      this.activeTeam = 0;
      this.level = 2;
      this.dealAndBegin();
      return this;
    }

    dealAndBegin() {
      const deck = shuffle(makeDeck(), this.options.rng);
      this.players.forEach((p) => {
        p.hand = [];
        p.finishPlace = null;
        p.finishOrder = null;
        p.passed = false;
        p.lastPassSeq = null;
      });
      for (let i = 0; i < deck.length; i++) {
        this.players[i % 4].hand.push(deck[i]);
      }
      for (const p of this.players) p.hand = sortHand(p.hand, this.level);
      this.finishOrder = [];
      this.roundResult = null;
      this.tribute = null;
      this.playedCards = [];
      this.trick = {
        lastPlay: null,
        lastPlayer: null,
        previousPlay: null,
        previousPlayer: null,
        playsBySeat: {},
        leader: null,
        passes: 0,
        passesBy: new Set(),
      };

      if (this.handNumber === 1) {
        const leader = Math.floor(this.options.rng() * 4);
        this.trick.leader = leader;
        this.turn = leader;
        this.phase = "playing";
        this.log.push({
          kind: "round-start",
          text: `第 1 局 · 打 ${levelLabel(this.level)} · ${SEAT_NAMES[leader]}先出牌`,
        });
      } else {
        this.prepareTribute();
      }
    }

    activeSeats() {
      return this.players.filter((p) => p.hand.length > 0).map((p) => p.seat);
    }

    nextActiveSeat(from) {
      for (let step = 1; step <= 4; step++) {
        const s = (from + step) % 4;
        if (this.players[s].hand.length > 0) return s;
      }
      return null;
    }

    cardsForSeat(seat) {
      return this.players[seat].hand;
    }

    hasCard(seat, cardId) {
      return this.players[seat].hand.some((c) => c.id === cardId);
    }

    currentPlayer() {
      return this.turn === null ? null : this.players[this.turn];
    }

    isHumanTurn() {
      return this.phase === "playing" && this.turn !== null && this.players[this.turn].isHuman;
    }

    humanSeats() {
      return this.players.filter((p) => p.isHuman).map((p) => p.seat);
    }

    // ---------- 进贡 ----------
    largestTributeCard(seat) {
      const hand = this.players[seat].hand.filter((c) => !isWild(c, this.level));
      if (!hand.length) return this.players[seat].hand[0] || null;
      return hand.slice().sort((a, b) => {
        const pa = rankPower(a.rank, this.level);
        const pb = rankPower(b.rank, this.level);
        if (pa !== pb) return pb - pa;
        return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
      })[0];
    }

    eligibleReturnCards(seat) {
      const hand = this.players[seat].hand;
      const eligible = hand.filter((c) => {
        if (isWild(c, this.level)) return false;
        if (c.rank >= 16) return false;
        return rankPower(c.rank, this.level) <= 10;
      });
      return eligible.length ? eligible : hand.slice();
    }

    autoPickReturnCard(seat) {
      const eligible = this.eligibleReturnCards(seat);
      return eligible.slice().sort((a, b) => {
        const pa = rankPower(a.rank, this.level);
        const pb = rankPower(b.rank, this.level);
        if (pa !== pb) return pa - pb;
        if (a.suit !== b.suit) return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
        return a.deck - b.deck;
      })[0] || null;
    }

    prepareTribute() {
      const prev = this.pendingPreviousResult;
      this.tribute = {
        entries: [],
        logs: [],
        pendingReturn: null,
        auto: false,
        complete: false,
        leader: null,
        anti: false,
      };
      if (!prev) {
        this.turn = Math.floor(this.options.rng() * 4);
        this.phase = "playing";
        return;
      }

      const winnerSeat = prev.finishOrder[0];
      const partnerPlace = prev.partnerPlace;
      const doubleDown = partnerPlace === 2;
      const winningTeam = teamOfSeat(winnerSeat);
      const losingSeats = this.players.filter((p) => p.team !== winningTeam).map((p) => p.seat);
      const recipients = doubleDown
        ? [prev.finishOrder[0], prev.finishOrder[1]]
        : [prev.finishOrder[0]];

      // 抗贡：进贡方一共有两张大王
      const payers = doubleDown ? losingSeats : [prev.finishOrder[3]];
      const bigJokers = payers.reduce(
        (sum, s) => sum + this.players[s].hand.filter((c) => c.rank === 17).length,
        0
      );
      if (bigJokers >= 2) {
        this.tribute.anti = true;
        this.tribute.leader = prev.finishOrder[0];
        this.tribute.logs.push({
          kind: "anti-tribute",
          text: `抗贡：${payers.map((s) => this.players[s].name).join("、")}手握两张大王，本局免贡`,
        });
        this.finishTribute();
        return;
      }

      const pickTribute = (seat) => {
        const card = this.largestTributeCard(seat);
        if (card) {
          this.players[seat].hand = this.players[seat].hand.filter((c) => c.id !== card.id);
        }
        return card;
      };

      if (doubleDown) {
        const entries = losingSeats.map((s) => ({ from: s, card: pickTribute(s) }));
        entries.sort((a, b) => {
          const pa = a.card ? rankPower(a.card.rank, this.level) : -1;
          const pb = b.card ? rankPower(b.card.rank, this.level) : -1;
          if (pa !== pb) return pb - pa;
          return a.from - b.from;
        });
        // 大的给头游，小的给二游
        entries[0].to = recipients[0];
        entries[1].to = recipients[1];
        this.tribute.entries = entries;
        for (const e of entries) {
          if (e.card) this.players[e.to].hand.push(e.card);
          this.players[e.to].hand = sortHand(this.players[e.to].hand, this.level);
          this.tribute.logs.push({
            kind: "tribute",
            from: e.from,
            to: e.to,
            card: e.card,
            text: `${this.players[e.from].name} 向 ${this.players[e.to].name} 进贡 ${cardLabel(e.card)}`,
          });
        }
        this.tribute.leader = entries[0].from;
        this.tribute.pendingReturns = entries
          .filter((e) => e.card)
          .map((e) => ({
            recipient: e.to,
            payer: e.from,
            done: false,
          }));
      } else {
        const from = prev.finishOrder[3];
        const to = recipients[0];
        const card = pickTribute(from);
        if (card) this.players[to].hand.push(card);
        this.players[to].hand = sortHand(this.players[to].hand, this.level);
        this.tribute.entries = [{ from, to, card }];
        this.tribute.logs.push({
          kind: "tribute",
          from,
          to,
          card,
          text: `${this.players[from].name} 向 ${this.players[to].name} 进贡 ${cardLabel(card)}`,
        });
        this.tribute.leader = from;
        this.tribute.pendingReturns = card ? [{ recipient: to, payer: from, done: false }] : [];
      }

      this.phase = "tribute";
      this.turn = null;
      this.tribute.started = true;
      this.resolveTributeReturns();
    }

    resolveTributeReturns() {
      if (!this.tribute) return;
      if (!this.tribute.pendingReturns) this.tribute.pendingReturns = [];
      let guard = 0;
      while (guard++ < 10) {
        const pending = this.tribute.pendingReturns.find((p) => !p.done);
        if (!pending) break;
        if (!this.players[pending.recipient].isHuman) {
          const card = this.autoPickReturnCard(pending.recipient);
          if (card) this.returnTribute(pending.recipient, card.id, true);
          else pending.done = true;
          continue;
        }
        // 人类需要还贡
        this.tribute.pendingReturn = pending;
        this._lastHumanPrompt = { kind: "return-tribute", seat: pending.recipient, payer: pending.payer };
        return;
      }
      this.tribute.pendingReturn = null;
      this.finishTribute();
    }

    returnTribute(recipientSeat, cardId, automatic = false) {
      if (!this.tribute) return { ok: false, error: "当前不是还贡阶段" };
      const pending =
        this.tribute.pendingReturn ||
        (this.tribute.pendingReturns || []).find((p) => !p.done && p.recipient === recipientSeat);
      if (!pending) return { ok: false, error: "当前没有需要还的贡牌" };
      if (pending.recipient !== recipientSeat) return { ok: false, error: "还没轮到你还贡" };
      const card = this.players[recipientSeat].hand.find((c) => c.id === cardId);
      if (!card) return { ok: false, error: "这张牌不在你的手牌中" };
      const hand = this.players[recipientSeat].hand;
      const hasLegal = hand.some((c) => !isWild(c, this.level) && c.rank < 16 && rankPower(c.rank, this.level) <= 10);
      const isLegal = !isWild(card, this.level) && card.rank < 16 && rankPower(card.rank, this.level) <= 10;
      if (!automatic && hasLegal && !isLegal) {
        return { ok: false, error: "还贡牌必须是 10 以下（不含级牌、逢人配与王）" };
      }
      this.players[recipientSeat].hand = this.players[recipientSeat].hand.filter((c) => c.id !== cardId);
      this.players[pending.payer].hand.push(card);
      this.players[pending.payer].hand = sortHand(this.players[pending.payer].hand, this.level);
      pending.done = true;
      this.tribute.pendingReturn = null;
      this.tribute.logs.push({
        kind: "return",
        from: recipientSeat,
        to: pending.payer,
        card,
        text: `${this.players[recipientSeat].name} 还贡 ${cardLabel(card)} 给 ${this.players[pending.payer].name}`,
      });
      this._lastHumanPrompt = null;
      this.resolveTributeReturns();
      return { ok: true, card };
    }

    finishTribute() {
      if (!this.tribute) return;
      if (this.tribute.complete) return;
      this.tribute.complete = true;
      const leader = this.tribute.leader ?? this.finishOrder[0] ?? 0;
      this.phase = "playing";
      this.turn = leader;
      this.trick = {
        lastPlay: null,
        lastPlayer: null,
        previousPlay: null,
        previousPlayer: null,
        playsBySeat: {},
        leader,
        passes: 0,
        passesBy: new Set(),
      };
      this.log.push({
        kind: "tribute-complete",
        text: this.tribute.anti
          ? `抗贡成立，${this.players[leader].name} 先出牌`
          : `进贡完毕，${this.players[leader].name} 先出牌`,
      });
      this._lastHumanPrompt = null;
    }

    // ---------- 出牌 ----------
    play(seat, cardIds, interpretation) {
      if (this.phase !== "playing") return { ok: false, error: "当前不在出牌阶段" };
      if (seat !== this.turn) return { ok: false, error: "还没轮到你出牌" };
      const player = this.players[seat];
      if (!player || player.hand.length === 0) return { ok: false, error: "这一家已经出完牌了" };
      if (!Array.isArray(cardIds) || !cardIds.length) return { ok: false, error: "请先选择要出的牌" };
      const cards = cardIds.map((id) => player.hand.find((c) => c.id === id));
      if (cards.some((c) => !c)) return { ok: false, error: "选牌无效" };
      const lastPlay = this.trick.lastPlay;
      const options = playOptions(cards, this.level, lastPlay);
      const play = interpretation == null ? options[0] : options.find((candidate) => playOptionId(candidate) === interpretation);
      if (!play) {
        return {
          ok: false,
          error: lastPlay ? "这手牌管不上桌面，或不是合法牌型" : "这不是合法牌型",
        };
      }
      if (lastPlay && !beats(play, lastPlay)) {
        return { ok: false, error: "这手牌压不过上一手" };
      }

      const ids = new Set(cardIds);
      player.hand = player.hand.filter((c) => !ids.has(c.id));
      this.playedCards.push(...cards);
      const seq = ++this.actionSeq;
      // 是不是压着别人出的牌；新一轮的领出不算
      const beat = !!this.trick.lastPlay && this.trick.lastPlayer !== seat;
      if (this.trick.lastPlay) {
        this.trick.previousPlay = this.trick.lastPlay;
        this.trick.previousPlayer = this.trick.lastPlayer;
      }
      play.seq = seq;
      this.trick.lastPlay = play;
      this.trick.lastPlayer = seat;
      // 本轮每家最近出的一手，牌桌用它把被压过的牌退回各家面前。
      this.trick.playsBySeat[seat] = play;
      this.trick.passes = 0;
      this.trick.passesBy = new Set();
      this.lastAction = {
        kind: "play",
        seat,
        play,
        seq,
        at: Date.now(),
      };
      player.lastPassSeq = null;
      this.log.push({
        kind: "play",
        seat,
        seq,
        cards: play.cards,
        play,
        beat,
        text: `${player.name} 出 ${describePlay(play)}`,
      });
      play.cards.forEach((c) => {
        if (c.isNew) delete c.isNew;
      });

      if (player.hand.length === 0) {
        this.finishPlayer(seat);
        if (this.phase !== "playing") return { ok: true, play, beat };
      }

      const next = this.nextActiveSeat(seat);
      this.turn = next;
      this.players.forEach((p) => {
        if (p.seat !== seat) p.passed = false;
      });
      if (next === null) {
        this.endRoundByActivePlayers();
      }
      return { ok: true, play, next, beat };
    }

    finishPlayer(seat) {
      const p = this.players[seat];
      if (p.hand.length !== 0 || p.finishPlace !== null) return;
      p.finishPlace = this.finishOrder.length + 1;
      this.finishOrder.push(seat);
      p.finishOrder = this.finishPlace;
      this.log.push({
        kind: "finish",
        seat,
        place: p.finishPlace,
        text: `${p.name} ${this.placeLabel(p.finishPlace)}`,
      });

      const partner = this.players[partnerSeat(seat)];
      if (partner.finishPlace !== null) {
        // 一队两人都已出完：本局结束
        this.completeRound();
      }
    }

    placeLabel(place) {
      return ["头游", "二游", "三游", "末游"][place - 1] || `第${place}名`;
    }

    pass(seat) {
      if (this.phase !== "playing") return { ok: false, error: "当前不在出牌阶段" };
      if (seat !== this.turn) return { ok: false, error: "还没轮到你" };
      if (!this.trick.lastPlay) return { ok: false, error: "你是领出者，不能过牌" };
      if (seat === this.trick.lastPlayer) return { ok: false, error: "你刚刚出过牌" };
      const p = this.players[seat];
      this.trick.passes += 1;
      this.trick.passesBy.add(seat);
      p.passed = true;
      p.lastPassSeq = ++this.actionSeq;
      this.lastAction = {
        kind: "pass",
        seat,
        seq: p.lastPassSeq,
        at: Date.now(),
      };
      this.log.push({ kind: "pass", seat, seq: p.lastPassSeq, text: `${p.name} 不出` });

      const active = this.activeSeats();
      const lastPlayerStillPlaying = active.includes(this.trick.lastPlayer);
      const others = active.filter((s) => s !== this.trick.lastPlayer);
      const allOthersPassed = others.every((s) => this.trick.passesBy.has(s));
      if (allOthersPassed) {
        this.endTrick();
      } else {
        this.turn = this.nextActiveSeat(seat);
      }
      return { ok: true, trickEnded: allOthersPassed };
    }

    endTrick() {
      const lastPlayer = this.trick.lastPlayer;
      let leader = lastPlayer;
      if (lastPlayer !== null && this.players[lastPlayer].hand.length === 0) {
        // 对门借风
        const partner = partnerSeat(lastPlayer);
        if (this.players[partner].hand.length > 0) {
          leader = partner;
          this.log.push({
            kind: "borrow-wind",
            seat: partner,
            text: `${this.players[partner].name} 借风领出`,
          });
        } else {
          leader = this.nextActiveSeat(lastPlayer);
        }
      }
      if (leader === null) {
        this.endRoundByActivePlayers();
        return;
      }
      this.trick = {
        lastPlay: null,
        lastPlayer: null,
        previousPlay: null,
        previousPlayer: null,
        playsBySeat: {},
        leader,
        passes: 0,
        passesBy: new Set(),
      };
      this.players.forEach((p) => (p.passed = false));
      this.turn = leader;
      this.lastAction = { kind: "trick-end", leader, seq: ++this.actionSeq, at: Date.now() };
      this.log.push({
        kind: "trick-end",
        seat: leader,
        seq: this.actionSeq,
        text: `${this.players[leader].name} 领出`,
      });
    }

    endRoundByActivePlayers() {
      // 理论上应在两人同队出完时结束，这里是兜底
      if (this.phase === "playing") this.completeRound();
    }

    completeRound() {
      if (this.roundResult) return;
      const finishedTeams = [0, 1].filter((t) => {
        const members = this.players.filter((p) => p.team === t);
        return members.every((p) => p.finishPlace !== null);
      });
      let winnerTeam;
      if (finishedTeams.length) winnerTeam = finishedTeams[0];
      else if (this.finishOrder.length) winnerTeam = teamOfSeat(this.finishOrder[0]);
      else winnerTeam = this.activeTeam;

      // 补齐剩余名次（用于展示）
      const remaining = this.players
        .filter((p) => p.finishPlace === null)
        .sort((a, b) => a.hand.length - b.hand.length || a.seat - b.seat);
      for (const p of remaining) {
        p.finishPlace = this.finishOrder.length + 1;
        p.finishOrder = p.finishPlace;
        this.finishOrder.push(p.seat);
      }
      // 头游所属队伍才是升级方（通常与 finishedTeams 一致）
      winnerTeam = teamOfSeat(this.finishOrder[0]);
      const firstSeat = this.finishOrder[0];
      const partner = partnerSeat(firstSeat);
      const partnerPlace = this.finishOrder.indexOf(partner) + 1;
      const partnerSucceeded = partnerPlace > 0;
      const upgradeBy = partnerPlace === 2 ? 3 : partnerPlace === 3 ? 2 : 1;
      const winnerLevelBefore = this.teamLevels[winnerTeam];
      const playedOwnA = this.activeTeam === winnerTeam && winnerLevelBefore === 14;
      const passedA = playedOwnA && partnerPlace !== 4;
      const levelsAfter = this.teamLevels.slice();
      if (!passedA) levelsAfter[winnerTeam] = Math.min(14, winnerLevelBefore + upgradeBy);

      this.phase = "roundEnd";
      this.turn = null;
      this.roundResult = {
        handNumber: this.handNumber,
        level: this.level,
        activeTeam: this.activeTeam,
        winnerTeam,
        firstSeat,
        partnerSeat: partner,
        partnerPlace,
        upgradeBy,
        doubleDown: partnerPlace === 2,
        teamLevelsBefore: this.teamLevels.slice(),
        teamLevelsAfter: levelsAfter,
        winnerLevelBefore,
        winnerLevelAfter: levelsAfter[winnerTeam],
        playedOwnA,
        passedA,
        matchWon: passedA,
        finishOrder: this.finishOrder.slice(),
        finishPlaces: this.players.map((p) => ({ seat: p.seat, place: p.finishPlace })),
        isMatchOver: passedA,
        descriptions: this.finishOrder.slice(0, 4).map((s, i) => ({
          seat: s,
          text: `${this.players[s].name} · ${this.placeLabel(i + 1)}`,
        })),
      };
      this.teamLevels = levelsAfter;
      this.lastRoundResult = this.roundResult;
      if (passedA) {
        this.matchWinner = winnerTeam;
        this.matchWon = true;
      }
      this.log.push({
        kind: "round-end",
        text: `本局结束：${TEAM_NAMES[winnerTeam]}获胜，${
          passedA ? "过 A，赢下整场" : `升 ${upgradeBy} 级`
        }`,
      });
    }

    nextHand() {
      if (!this.roundResult) return false;
      if (this.roundResult.passedA) {
        this.phase = "matchEnd";
        return true;
      }
      this.pendingPreviousResult = this.roundResult;
      this.handNumber += 1;
      this.activeTeam = this.roundResult.winnerTeam;
      this.teamLevelsBefore = this.teamLevels.slice();
      this.level = this.teamLevels[this.activeTeam];
      this.roundResult = null;
      this.phase = "idle";
      this.dealAndBegin();
      return true;
    }

    // ---------- 提示与校验 ----------
    validateSelection(seat, cardIds) {
      if (this.phase !== "playing" || this.turn !== seat) {
        return { ok: false, error: "当前不能出牌" };
      }
      const player = this.players[seat];
      const cards = cardIds.map((id) => player.hand.find((c) => c.id === id)).filter(Boolean);
      if (cards.length !== cardIds.length || !cards.length) {
        return { ok: false, error: "选牌无效" };
      }
      const play = parsePlay(cards, this.level, this.trick.lastPlay);
      if (!play) {
        return {
          ok: false,
          error: this.trick.lastPlay ? "这组牌管不上桌面" : "这不是合法牌型",
        };
      }
      return { ok: true, play };
    }

    // ---------- 存档 / 恢复 ----------
    toJSON() {
      const trick = this.trick
        ? { ...this.trick, passesBy: Array.from(this.trick.passesBy || []) }
        : null;
      const data = {
        version: 1,
        options: {
          humanSeats: this.options.humanSeats.slice(),
          difficulty: this.options.difficulty,
          openHands: this.options.openHands,
          controllerSlots: { ...this.options.controllerSlots },
          beginnerHints: this.options.beginnerHints,
        },
        players: this.players,
        teamLevels: this.teamLevels,
        teamLevelsBefore: this.teamLevelsBefore,
        activeTeam: this.activeTeam,
        level: this.level,
        handNumber: this.handNumber,
        phase: this.phase,
        turn: this.turn,
        trick,
        finishOrder: this.finishOrder,
        lastAction: this.lastAction,
        lastRoundResult: this.lastRoundResult,
        pendingPreviousResult: this.pendingPreviousResult,
        tribute: this.tribute,
        roundResult: this.roundResult,
        matchWinner: this.matchWinner,
        matchWon: this.matchWon,
        log: this.log,
        playedCards: this.playedCards,
        actionSeq: this.actionSeq,
        _firstHand: this._firstHand,
        _roundSerial: this._roundSerial,
      };
      return JSON.parse(JSON.stringify(data));
    }

    static fromJSON(data, overrides = {}) {
      if (!data || typeof data !== "object" || !Array.isArray(data.players)) {
        throw new Error("存档数据无效");
      }
      const options = {
        ...(data.options || {}),
        ...overrides,
      };
      const game = new Game(options);
      const keys = [
        "teamLevels",
        "teamLevelsBefore",
        "activeTeam",
        "level",
        "handNumber",
        "phase",
        "turn",
        "finishOrder",
        "lastAction",
        "lastRoundResult",
        "pendingPreviousResult",
        "tribute",
        "roundResult",
        "matchWinner",
        "matchWon",
        "log",
        "playedCards",
        "actionSeq",
        "_firstHand",
        "_roundSerial",
      ];
      for (const key of keys) {
        if (data[key] !== undefined) game[key] = JSON.parse(JSON.stringify(data[key]));
      }
      game.players = data.players.map((p) => ({
        ...p,
        hand: (p.hand || []).map((card) => ({ ...card })),
        lastPassSeq: p.lastPassSeq ?? null,
      }));
      if (data.trick) {
        game.trick = {
          ...data.trick,
          passesBy: new Set(data.trick.passesBy || []),
          playsBySeat: data.trick.playsBySeat || {},
        };
      } else {
        game.trick = null;
      }
      if (game.tribute && game.tribute.pendingReturns) {
        const pending = game.tribute.pendingReturns.find(
          (p) => !p.done && p.recipient === game.tribute.pendingReturn?.recipient
        );
        game.tribute.pendingReturn = pending || null;
      }
      return game;
    }

    // ---------- 导出视图数据 ----------
    snapshot() {
      return {
        phase: this.phase,
        level: this.level,
        handNumber: this.handNumber,
        activeTeam: this.activeTeam,
        turn: this.turn,
        teamLevels: this.teamLevels.slice(),
        trick: this.trick
          ? {
              lastPlay: this.trick.lastPlay,
              lastPlayer: this.trick.lastPlayer,
              previousPlay: this.trick.previousPlay,
              previousPlayer: this.trick.previousPlayer,
              passes: this.trick.passes,
              passesBy: Array.from(this.trick.passesBy || []),
              playsBySeat: this.trick.playsBySeat || {},
              leader: this.trick.leader,
            }
          : null,
        players: this.players.map((p) => ({
          seat: p.seat,
          name: p.name,
          team: p.team,
          isHuman: p.isHuman,
          handCount: p.hand.length,
          finishPlace: p.finishPlace,
          passed: p.passed,
        })),
        roundResult: this.roundResult,
        tributes: this.tribute
          ? {
              entries: this.tribute.entries,
              logs: this.tribute.logs,
              pendingReturn: this.tribute.pendingReturn,
              anti: this.tribute.anti,
              complete: this.tribute.complete,
            }
          : null,
        matchWinner: this.matchWinner,
      };
    }
  }

  // ---------- 快速构造示例牌 ----------
  function demoCards(specs) {
    const counts = new Map();
    return specs.map((spec) => {
      let suit, rank;
      if (spec === "SJ") {
        suit = "J";
        rank = 16;
      } else if (spec === "BJ") {
        suit = "J";
        rank = 17;
      } else {
        suit = spec[0];
        const tail = spec.slice(1);
        if (tail === "A") rank = 14;
        else if (tail === "K") rank = 13;
        else if (tail === "Q") rank = 12;
        else if (tail === "J") rank = 11;
        else rank = parseInt(tail, 10);
      }
      const key = `${suit}_${rank}`;
      const n = counts.get(key) || 0;
      counts.set(key, n + 1);
      return {
        id: `${suit}${rank}_demo${n}`,
        suit,
        rank,
        deck: n,
      };
    });
  }

  /**
   * 作弊码发牌：
   *   7777 = 至少 2 副炸弹 + 随机 2~4 张王 + 没有 10 以下的散牌
   *   8888 = 至少 3 副炸弹 + 恰好 3 张王 + 没有 10 以下的散牌
   * 只改手牌，保持四家各 27 张、整副牌不重复。
   */
  function boostOpeningHand(game, seat, options = {}) {
    if (!game || !game.players || !game.players[seat]) return null;
    const code = options.code === "7777" ? "7777" : "8888";
    const minBombs = code === "7777" ? 2 : 3;
    const maxBombs = code === "7777" ? 5 : 6;
    const specialMin = code === "7777" ? 3 : 4;
    const specialMax = code === "7777" ? 4 : 5;
    const me = game.players[seat];
    const rng = (game.options && typeof game.options.rng === "function" && game.options.rng) || Math.random;
    const protectedIds = new Set();
    const protect = (card) => protectedIds.add(card.id);
    const otherPlayers = () => game.players.filter((player) => player.seat !== seat);
    const isSpecial = (card) => card.rank >= 16 || isWild(card, game.level);
    const level = game.level;
    const ordinaryLowCount = () => {
      let total = 0;
      for (let rank = 2; rank <= 9; rank++) {
        if (rank === level) continue;
        const countInHand = me.hand.filter((card) => card.rank === rank).length;
        if (countInHand > 0 && countInHand < 4) total += countInHand;
      }
      return total;
    };

    // 级牌和逢人配都先保护：它们是整手牌里最不该被随手换掉的
    me.hand.filter((card) => card.rank === level).forEach(protect);

    const spare = () =>
      me.hand
        .filter((card) => !protectedIds.has(card.id))
        .sort((a, b) => rankPower(a.rank, level) - rankPower(b.rank, level) || a.rank - b.rank);

    const steal = (card) => {
      if (!card || protectedIds.has(card.id)) return false;
      const donor = otherPlayers().find((player) => player.hand.includes(card));
      const swap = spare()[0];
      if (!donor || !swap) return false;
      const from = donor.hand.indexOf(card);
      const to = me.hand.indexOf(swap);
      if (from < 0 || to < 0) return false;
      donor.hand[from] = swap;
      me.hand[to] = card;
      protect(card);
      return true;
    };

    const swapOut = (card, incoming) => {
      if (!card || !incoming) return false;
      const from = me.hand.indexOf(card);
      const donor = otherPlayers().find((player) => player.hand.includes(incoming));
      if (from < 0 || !donor) return false;
      me.hand[from] = incoming;
      donor.hand[donor.hand.indexOf(incoming)] = card;
      protectedIds.delete(card.id);
      if (incoming.rank >= 16 || isWild(incoming, level)) protect(incoming);
      return true;
    };

    // 1) “王/逢人配”总数按档位控制：先随机点名要哪几张
    const allSpecials = game.players.flatMap((player) =>
      player.hand.filter((card) => isSpecial(card))
    );
    const wantedSpecials = specialMin + Math.floor(rng() * (specialMax - specialMin + 1));
    const targetSpecials = me.hand.filter((card) => isWild(card, level));
    const specialPool = shuffle(allSpecials.filter((card) => !targetSpecials.includes(card)), rng);
    while (targetSpecials.length < wantedSpecials && specialPool.length) {
      targetSpecials.push(specialPool.pop());
    }
    targetSpecials.forEach((card) => {
      if (me.hand.includes(card)) protect(card);
    });

    // 手里多出来的王换出去（逢人配全部保留）
    for (const card of me.hand.filter((item) => isSpecial(item)).slice()) {
      if (targetSpecials.includes(card)) continue;
      const incoming = otherPlayers()
        .flatMap((player) => player.hand)
        .filter((item) => !isSpecial(item) && item.rank !== level && !protectedIds.has(item.id))
        .sort((a, b) => rankPower(a.rank, level) - rankPower(b.rank, level) || a.rank - b.rank)[0];
      if (incoming) swapOut(card, incoming);
    }
    for (const card of targetSpecials) {
      if (me.hand.includes(card)) {
        protect(card);
        continue;
      }
      steal(card);
    }

    const collectRank = (rank, target) => {
      me.hand.filter((card) => card.rank === rank).forEach(protect);
      let count = me.hand.filter((card) => card.rank === rank).length;
      while (count < target) {
        const fromOther = otherPlayers()
          .flatMap((player) => player.hand.filter((card) => card.rank === rank))
          .find((card) => !protectedIds.has(card.id));
        if (!fromOther || !steal(fromOther)) break;
        count++;
      }
    };

    const countBombs = () => {
      let bombs = 0;
      for (let rank = 2; rank <= 14; rank++) {
        if (me.hand.filter((card) => card.rank === rank).length >= 4) bombs++;
      }
      return bombs;
    };

    // 2) 从 2~9 里凑炸弹；级牌那一档不碰，免得把逢人配换进来/换出去
    const bombCandidates = [];
    for (let rank = 2; rank <= 9; rank++) {
      if (rank === level) continue;
      const total = game.players.reduce(
        (sum, player) => sum + player.hand.filter((card) => card.rank === rank).length,
        0
      );
      const mine = me.hand.filter((card) => card.rank === rank).length;
      if (total >= 4) bombCandidates.push({ rank, need: Math.max(0, 4 - mine) });
    }
    bombCandidates.sort((a, b) => a.need - b.need || a.rank - b.rank);
    const bombRanks = [];
    for (const candidate of bombCandidates) {
      if (bombRanks.length >= minBombs) break;
      bombRanks.push(candidate.rank);
      collectRank(candidate.rank, 4);
    }
    let guard = 0;
    while (countBombs() < minBombs && guard++ < 8) {
      const next = bombCandidates.find((item) => !bombRanks.includes(item.rank));
      if (!next) break;
      bombRanks.push(next.rank);
      collectRank(next.rank, 4);
    }

    // 3) 剩下的位置换成 10 以上的牌；7777 允许留最多 2 张低点散牌
    const lowAllowance = code === "7777" ? 1 + Math.floor(rng() * 3) : 1;
    guard = 0;
    while (guard++ < 30 && ordinaryLowCount() > lowAllowance) {
      const low = me.hand.find((card) => {
        if (protectedIds.has(card.id)) return false;
        if (card.rank < 2 || card.rank > 9 || card.rank === level) return false;
        const countInHand = me.hand.filter((item) => item.rank === card.rank).length;
        return countInHand > 0 && countInHand < 4;
      });
      if (!low) break;
      const high = otherPlayers()
        .flatMap((player) => player.hand)
        .filter((card) => card.rank >= 10 && card.rank < 16 && !isWild(card, level) && !protectedIds.has(card.id))
        .sort((a, b) => b.rank - a.rank || a.deck - b.deck)[0];
      if (!high || !steal(high)) break;
    }

    // 4) 个别发牌会天然多出炸弹；超过档位上限时，拆掉最低的那一副，换成 10 以上的牌
    guard = 0;
    while (countBombs() > maxBombs && guard++ < 10) {
      const extraRank = [];
      for (let rank = 2; rank <= 14; rank++) {
        if (rank === level) continue;
        if (me.hand.filter((card) => card.rank === rank).length >= 4) extraRank.push(rank);
      }
      extraRank.sort((a, b) => a - b);
      const rank = extraRank[0];
      if (rank == null) break;
      while (me.hand.filter((card) => card.rank === rank).length >= 4) {
        const card = me.hand.filter((item) => item.rank === rank && !isSpecial(item))[0];
        if (!card) break;
        protectedIds.delete(card.id);
        const high = otherPlayers()
          .flatMap((player) => player.hand)
          .filter(
            (item) =>
              item.rank >= 10 &&
              item.rank < 16 &&
              !isWild(item, level) &&
              !protectedIds.has(item.id) &&
              me.hand.filter((own) => own.rank === item.rank).length < 3
          )
          .sort((a, b) => b.rank - a.rank || a.deck - b.deck)[0];
        if (!high || !swapOut(card, high)) break;
      }
    }
    // 拆炸弹后留下的低点牌，再用 10 以上的牌补到“低点散牌上限”以内
    guard = 0;
    while (ordinaryLowCount() > lowAllowance && guard++ < 20) {
      const low = me.hand.find((card) => {
        if (protectedIds.has(card.id)) return false;
        if (card.rank < 2 || card.rank > 9 || card.rank === level) return false;
        const countInHand = me.hand.filter((item) => item.rank === card.rank).length;
        return countInHand > 0 && countInHand < 4;
      });
      if (!low) break;
      const high = otherPlayers()
        .flatMap((player) => player.hand)
        .filter(
          (item) =>
            item.rank >= 10 &&
            item.rank < 16 &&
            !isWild(item, level) &&
            !protectedIds.has(item.id) &&
            me.hand.filter((own) => own.rank === item.rank).length < 3
        )
        .sort((a, b) => b.rank - a.rank || a.deck - b.deck)[0];
      if (!high || !swapOut(low, high)) break;
    }

    // 5) 保底留 1 张能还贡的低点散牌；7777 允许 1~3 张，8888 固定 1 张
    guard = 0;
    while (ordinaryLowCount() < 1 && guard++ < 4) {
      let highs = me.hand.filter(
        (card) =>
          card.rank >= 10 &&
          card.rank < 16 &&
          !isWild(card, level) &&
          me.hand.filter((item) => item.rank === card.rank).length < 4
      );
      // 大牌全都四张成炸弹、又没有别的散牌时，可以拆一副高点数炸弹来换低点散牌，
      // 但前提是拆完仍然不少于保底炸弹数。
      if (!highs.length && countBombs() > minBombs) {
        highs = me.hand.filter((card) => card.rank >= 10 && card.rank < 16 && !isWild(card, level));
      }
      const high = highs.sort(
        (a, b) => rankPower(a.rank, level) - rankPower(b.rank, level) || b.rank - a.rank
      )[0];
      if (!high) break;
      const low = otherPlayers()
        .flatMap((player) => player.hand)
        .filter(
          (card) =>
            card.rank >= 2 &&
            card.rank <= 9 &&
            card.rank !== level &&
            !isWild(card, level) &&
            me.hand.filter((item) => item.rank === card.rank).length < 3
        )
        .sort((a, b) => a.rank - b.rank || a.deck - b.deck)[0];
      if (!low) break;
      protectedIds.delete(high.id);
      if (!swapOut(high, low)) break;
    }

    for (const player of game.players) player.hand = sortHand(player.hand, game.level);
    const bigJokers = me.hand.filter((card) => card.rank === 17).length;
    const smallJokers = me.hand.filter((card) => card.rank === 16).length;
    const wilds = me.hand.filter((card) => isWild(card, level)).length;
    const highCards = me.hand.filter((card) => card.rank >= 10).length;
    const lowSingles = ordinaryLowCount();
    return {
      code,
      bigJokers,
      smallJokers,
      jokers: bigJokers + smallJokers,
      wilds,
      specials: bigJokers + smallJokers + wilds,
      bombs: countBombs(),
      maxBombs,
      highCards,
      lowSingles,
    };
  }

  return {
    boostOpeningHand,
    SUITS,
    SUIT_MAP,
    RANKS,
    RANK_LABELS,
    LEVEL_NAMES,
    TYPES,
    TYPE_LABELS,
    TYPE_STRENGTH,
    SEAT_NAMES,
    SEAT_DIRECTIONS,
    TEAM_NAMES,
    rankLabel,
    typeLabel,
    levelLabel,
    cardLabel,
    isJoker,
    isWild,
    rankPower,
    sequenceLabel,
    makeDeck,
    shuffle,
    sortHand,
    groupByRank,
    parsePlay,
    playOptions,
    playOptionId,
    comparePlays,
    beats,
    canPass,
    describePlay,
    nextSeat,
    partnerSeat,
    teamOfSeat,
    seatName,
    displayNameForSeat,
    cleanName,
    demoCards,
    cardFromSpec,
    Game,
  };
});
