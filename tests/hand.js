/* 拆牌（hand.js）测试：
   1. 随机满手牌：每张牌恰好出现在一组里，每组都是合法牌型，搜索不超步数，耗时可控
   2. 小牌面：和穷举结果对比，确认找到的确实是最少手数
   运行：node tests/hand.js */
"use strict";
const path = require("path");
const web = path.join(__dirname, "..", "src", "web", "js");
const E = require(path.join(web, "engine.js"));
const HAND = require(path.join(web, "hand.js"));

let seed = Number(process.argv[2] || 20260606);
function rng() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}

const label = (card) => E.cardLabel(card);
let failed = 0;
function check(condition, message) {
  if (!condition) {
    failed++;
    if (failed <= 8) console.log("  失败：" + message);
  }
}

/* ---------- 1. 随机满手牌 ---------- */
const HANDS = 20000;
let totalMs = 0;
let maxMs = 0;
let maxSteps = 0;
let totalHands = 0;
let maxGroupCount = 0;
for (let i = 0; i < HANDS; i++) {
  const level = 2 + Math.floor(rng() * 13);
  const deck = E.shuffle(E.makeDeck(), rng);
  const cards = deck.slice(0, 27);
  const t0 = process.hrtime.bigint();
  const sorted = HAND.smartSort(cards, level);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  totalMs += ms;
  if (ms > maxMs) maxMs = ms;
  totalHands += sorted.hands;
  if (sorted.hands > maxGroupCount) maxGroupCount = sorted.hands;

  const ids = sorted.cards.map((card) => card.id).sort().join(",");
  check(ids === cards.map((card) => card.id).sort().join(","), `牌没有恰好出现一次（第 ${i} 手）`);
  check(
    sorted.groups.flatMap((group) => group.ids).length === cards.length,
    `分组里的牌数不对（第 ${i} 手）`
  );
  for (const group of sorted.groups) {
    const members = sorted.cards.filter((card) => group.ids.includes(card.id));
    if (members.some((card) => E.isWild(card, level)) && members.length !== 1) {
      // 并进了逢人配的组：按“把逢人配当成级牌”来校验牌型
      const naturals = members.filter((card) => !E.isWild(card, level));
      check(
        !!E.parsePlay(naturals, level) || (naturals.length === 1 && group.type === "pair"),
        `带逢人配的一组，去掉逢人配后不是合法牌型：${members.map(label).join(" ")}`
      );
      continue;
    }
    const play = E.parsePlay(members, level);
    check(!!play, `这一组不是合法牌型：${members.map(label).join(" ")}`);
    if (play && group.type !== "wild") {
      check(play.type === group.type, `牌型不符：应为 ${group.type}，实际 ${play.type}：${members.map(label).join(" ")}`);
    }
  }
}
console.log(
  `随机满手牌 ${HANDS} 手：平均 ${(totalMs / HANDS).toFixed(2)} 毫秒，最慢 ${maxMs.toFixed(1)} 毫秒；` +
    `平均 ${ (totalHands / HANDS).toFixed(1) } 组，最多 ${maxGroupCount} 组`
);
check(maxMs < 60, `有一手拆得太慢：${maxMs.toFixed(1)} 毫秒`);

/* ---------- 2. 和穷举对比 ---------- */
function bruteForceMinGroups(counts) {
  const c = counts.slice();
  const have = (r, n) => c[r] >= n;
  const rec = () => {
    let low = 0;
    for (let r = 2; r <= 14; r++) {
      if (c[r] > 0) {
        low = r;
        break;
      }
    }
    if (!low) return 0;
    let best = Infinity;
    const tryTake = (take) => {
      for (const [rank, n] of take) c[rank] -= n;
      const sub = rec();
      for (const [rank, n] of take) c[rank] += n;
      if (1 + sub < best) best = 1 + sub;
    };
    if (low <= 10 && [0, 1, 2, 3, 4].every((k) => have(low + k, 1))) {
      tryTake([0, 1, 2, 3, 4].map((k) => [low + k, 1]));
    }
    if (low === 2 && have(2, 1) && have(3, 1) && have(4, 1) && have(5, 1) && have(14, 1)) {
      tryTake([[2, 1], [3, 1], [4, 1], [5, 1], [14, 1]]);
    }
    if (low <= 12 && have(low, 2) && have(low + 1, 2) && have(low + 2, 2)) {
      tryTake([[low, 2], [low + 1, 2], [low + 2, 2]]);
    }
    if (low === 2 && have(2, 2) && have(3, 2) && have(14, 2)) {
      tryTake([[2, 2], [3, 2], [14, 2]]);
    }
    if (low <= 13 && have(low, 3) && have(low + 1, 3)) tryTake([[low, 3], [low + 1, 3]]);
    if (low === 2 && have(2, 3) && have(14, 3)) tryTake([[2, 3], [14, 3]]);
    if (have(low, 2)) {
      // 对子也可以比三张小：小对子配更大的三张
      for (let r = low + 1; r <= 14; r++) {
        if (have(r, 3)) tryTake([[low, 2], [r, 3]]);
      }
    }
    if (have(low, 3)) {
      for (let r = low + 1; r <= 14; r++) {
        if (have(r, 2)) tryTake([[low, 3], [r, 2]]);
      }
    }
    if (have(low, 3)) tryTake([[low, 3]]);
    if (have(low, 2)) tryTake([[low, 2]]);
    tryTake([[low, 1]]);
    return best;
  };
  return rec();
}

let compared = 0;
let mismatches = 0;
for (let i = 0; i < 3000; i++) {
  const level = 2 + Math.floor(rng() * 13);
  const counts = new Array(15).fill(0);
  let total = 0;
  const target = 6 + Math.floor(rng() * 12);
  while (total < target) {
    const r = 2 + Math.floor(rng() * 13);
    if (counts[r] < 3) {
      counts[r]++;
      total++;
    }
  }
  const solved = HAND.solveCounts(counts, level);
  const expected = bruteForceMinGroups(counts);
  compared++;
  if (solved.units.length !== expected) {
    mismatches++;
    if (mismatches <= 5) console.log(`  手数不一致：牌面 ${counts.join("")}，得到 ${solved.units.length}，最少 ${expected}`);
  }
}
check(mismatches === 0, `有 ${mismatches} 个牌面没有拆到最少手数`);
console.log(`和穷举对比 ${compared} 个牌面：不一致 ${mismatches} 个`);

/* ---------- 3. 几个固定的例子 ---------- */
function show(specs, level) {
  const cards = E.demoCards(specs);
  const sorted = HAND.smartSort(cards, level);
  return sorted.groups.map((group) => `${group.type}[${group.ids.map((id) => cards.find((c) => c.id === id)).map(label).join(" ")}]`).join("  ");
}
// 牌面写法：花色 + 点数，例如 S3、H14；王是 SJ、BJ
const examples = [
  { level: 5, specs: ["S3", "S4", "S5", "S6", "S7", "H9", "C9", "D9", "S9", "H8", "D8", "HK", "CK", "HA"] },
  { level: 2, specs: ["BJ", "BJ", "SJ", "SJ", "C3", "D3", "C4", "D4", "C5", "D5", "H10", "C11", "S12", "D13", "C2"] },
  { level: 7, specs: ["H7", "S7", "C7", "D7", "C8", "D8", "H9", "S9", "D2", "C14"] },
  // 三张 8 应该带最小的对子 2，而不是带 9、把 2 剩下来（对子不必比三张大）
  { level: 3, specs: ["S8", "H8", "C8", "S2", "H2", "S9", "H9", "S4", "H7", "C11", "D12", "S13", "H14"] },
];
// 炸弹在最左，然后是连牌等组合、对子，单张在最右；同一类里大的在前
const expected = [
  "bomb[9♠ 9♥ 9♣ 9♦]  straightflush[7♠ 6♠ 5♠ 4♠ 3♠]  pair[K♥ K♣]  pair[8♥ 8♦]  single[A♥]",
  "jokerbomb[大王 大王 小王 小王]  pairseq[5♣ 5♦ 4♣ 4♦ 3♣ 3♦]  single[2♣]  single[K♦]  single[Q♠]  single[J♣]  single[10♥]",
  // 级牌 7：♥7 是逢人配。三张 7 拆进“778899 的三连对”，逢人配和剩下那张 7 并成一对
  "pairseq[9♠ 9♥ 8♣ 8♦ 7♠ 7♣]  pair[7♥ 7♦]  single[A♣]  single[2♦]",
  "fullhouse[8♠ 8♥ 8♣ 2♠ 2♥]  pair[9♠ 9♥]  single[A♥]  single[K♠]  single[Q♦]  single[J♣]  single[7♥]  single[4♠]",
];
examples.forEach((example, index) => {
  const line = show(example.specs, example.level);
  console.log(`  级牌 ${example.level}：${line}`);
  check(line === expected[index], `固定例子 ${index + 1} 的拆法不对`);
});

/* ---------- 4. 还贡推荐 ---------- */
{
  const hand = E.demoCards(["S8", "H8", "C8", "S2", "H2", "S9", "H9", "S4", "H7", "C11", "D12", "S13", "H14"]);
  const eligible = hand.filter((card) => !E.isWild(card, 3) && card.rank < 16 && E.rankPower(card.rank, 3) <= 10);
  const advice = HAND.bestReturnCard(hand, 3, eligible);
  check(advice?.card?.id === "S4_demo0", `有单张时应该先还单张 4♠，实际 ${advice?.card ? label(advice.card) : "无"}`);
  check(advice?.groupType === "single", "还贡推荐应该说明是单张");
}
{
  const hand = E.demoCards(["S3", "H3", "S5", "H5", "S7", "H7"]);
  const eligible = hand.filter((card) => !E.isWild(card, 4) && card.rank < 16 && E.rankPower(card.rank, 4) <= 10);
  const advice = HAND.bestReturnCard(hand, 4, eligible);
  check(advice?.card?.rank === 3 && advice?.groupType === "pair", "只能拆对子时，应该还最小的对子");
  check(/拆掉一对/.test(advice?.reason || ""), "拆对子时应该说明会拆掉一对");
}

/* 级牌当对子时，智能理牌不能把它藏进三带二里 */
{
  const cards = E.demoCards(["S8", "H8", "C8", "SQ", "CQ", "S3", "H4", "C5", "D6", "S7", "H9", "C10", "D11", "SA", "HA", "S2", "H2", "C2", "D2", "SJ", "HJ", "SK", "HK", "CK", "DK", "S9", "H9"]);
  const sorted = HAND.smartSort(cards, 12);
  const levelCards = cards.filter((card) => card.rank === 12).map((card) => card.id);
  const pair = sorted.groups.find((group) => group.type === "pair" && levelCards.every((id) => group.ids.includes(id)));
  check(!!pair, "级牌 Q 应该单独成对，不能藏进三带二");
  check(
    !sorted.groups.some((group) => group.type === "fullhouse" && levelCards.some((id) => group.ids.includes(id))),
    "级牌对子不应该被三带二吃掉"
  );
}

console.log(failed ? `失败 ${failed} 项` : "全部通过");
process.exit(failed ? 1 : 0);
