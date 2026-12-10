/* 立体理牌（hand.js stackSort）测试：
   1. 随机满手牌：每张牌恰好出现一次；同一点数的牌在同一列、一列最多 4 张；
      张数多的点数均分成几列；列从大到小排；列内的牌按“逢人配、花色、副数”排。
   2. 固定的牌面：8 张级牌拆成两列；大小王各自成列；单张的点数单独成列。
   3. maxLayers 参数（手机横屏用 3 层）也守得住。
   运行：node tests/stack.js */
"use strict";
const path = require("path");
const web = path.join(__dirname, "..", "src", "web", "js");
const E = require(path.join(web, "engine.js"));
const HAND = require(path.join(web, "hand.js"));

let seed = Number(process.argv[2] || 20261210);
function rng() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}

let failed = 0;
function check(condition, message) {
  if (!condition) {
    failed++;
    if (failed <= 10) console.log("  失败：" + message);
  }
}

const label = (card) => E.cardLabel(card);

function verify(cards, level, maxLayers, tag) {
  const sorted = HAND.stackSort(cards, level, maxLayers);
  // 每张牌恰好出现一次
  const ids = sorted.cards.map((card) => card.id).sort().join(",");
  check(ids === cards.map((card) => card.id).sort().join(","), `${tag}：牌没有恰好出现一次`);
  check(
    sorted.columns.reduce((sum, column) => sum + column.ids.length, 0) === cards.length,
    `${tag}：列里的牌数加起来不对`
  );
  // 每列：同一花色点数、长度不超过上限
  const byId = new Map(cards.map((card) => [card.id, card]));
  for (const column of sorted.columns) {
    const members = column.ids.map((id) => byId.get(id));
    check(members.every((card) => card && card.rank === members[0].rank), `${tag}：同一列混进了不同点数`);
    check(members.length >= 1 && members.length <= maxLayers, `${tag}：一列有 ${members.length} 张，超过 ${maxLayers} 张`);
  }
  // 点数从大到小排（大王 17、小王 16、A 14 …… 2）
  const ranks = sorted.columns.map((column) => column.rank);
  for (let i = 1; i < ranks.length; i++) {
    check(ranks[i - 1] >= ranks[i], `${tag}：列的点数不是从大到小（${ranks.join(",")}）`);
  }
  // 同一点数的列连在一起、均分（任意两列张数最多差 1）
  const sizesByRank = new Map();
  for (const column of sorted.columns) {
    if (!sizesByRank.has(column.rank)) sizesByRank.set(column.rank, []);
    sizesByRank.get(column.rank).push(column.ids.length);
  }
  for (const [rank, sizes] of sizesByRank) {
    if (sizes.length < 2) continue;
    check(Math.max(...sizes) - Math.min(...sizes) <= 1, `${tag}：点数 ${rank} 的几列没均分（${sizes.join(",")}）`);
  }
  // 列内的牌就是 cards 里的顺序：flat 顺序和列顺序一致
  const flat = sorted.columns.flatMap((column) => column.ids).join(",");
  check(flat === sorted.cards.map((card) => card.id).join(","), `${tag}：cards 的顺序和 columns 对不上`);
  check(sorted.maxLayers === Math.max(...sorted.columns.map((column) => column.ids.length)), `${tag}：maxLayers 报得不对`);
  // 同列里逢人配露在最前面
  for (const column of sorted.columns) {
    const members = column.ids.map((id) => byId.get(id));
    const wildIndex = members.findIndex((card) => E.isWild(card, level));
    if (wildIndex > 0) {
      check(members.slice(0, wildIndex).every((card) => !E.isWild(card, level)), `${tag}：逢人配没有排在同列最前面`);
    }
  }
  return sorted;
}

/* ---------- 1. 随机满手牌 ---------- */
const HANDS = 4000;
for (let i = 0; i < HANDS; i++) {
  const level = 2 + Math.floor(rng() * 13);
  const cards = E.shuffle(E.makeDeck(), rng).slice(0, 27);
  verify(cards, level, 4, `随机第 ${i} 手`);
  verify(cards, level, 3, `随机第 ${i} 手（3 层）`);
}

/* ---------- 2. 固定牌面 ---------- */
{
  // 8 张 2（级牌 2）：两列，每列 4 张；红桃 2 是逢人配，排在最前面
  const cards = E.demoCards(["S2", "H2", "C2", "D2", "S2", "H2", "C2", "D2", "S3", "BJ", "SJ"]);
  const sorted = HAND.stackSort(cards, 2, 4);
  const twos = sorted.columns.filter((column) => column.rank === 2);
  check(twos.length === 2 && twos.every((column) => column.ids.length === 4), "8 张级牌应该拆成两列、每列 4 张：" + JSON.stringify(twos.map((column) => column.ids.length)));
  check(sorted.columns[0].rank === 17 && sorted.columns[0].ids.length === 1, "大王应该单独一列、排在最左");
  check(sorted.columns[1].rank === 16 && sorted.columns[1].ids.length === 1, "小王应该排在第二列");
  check(sorted.columns[2].rank === 3, "A 之后按自然点数往下排，这里应该是 3：" + sorted.columns.map((column) => column.rank).join(","));
  const wildFirst = sorted.columns.find((column) => column.rank === 2);
  const byId = new Map(cards.map((card) => [card.id, card]));
  check(E.isWild(byId.get(wildFirst.ids[0]), 2), "级牌那一列，逢人配应该露在最前面");
  // 8 张 3（不是级牌）：也是两列
  const threes = E.demoCards(["S3", "H3", "C3", "D3", "S3", "H3", "C3", "D3"]);
  const sortedThrees = HAND.stackSort(threes, 2, 4);
  check(sortedThrees.columns.length === 2 && sortedThrees.columns.every((column) => column.ids.length === 4), "8 张普通牌也要按 4+4 均分");
  // 5 张：3+2 均分
  const fives = E.demoCards(["S5", "H5", "C5", "D5", "S5"]);
  const sortedFives = HAND.stackSort(fives, 2, 4);
  check(sortedFives.columns.length === 2, "5 张应该分两列");
  check(sortedFives.columns.map((column) => column.ids.length).join(",") === "3,2", "5 张应该按 3+2 均分");
  // 手机 3 层：4 张拆成 2+2
  const mob = HAND.stackSort(E.demoCards(["S9", "H9", "C9", "D9"]), 2, 3);
  check(mob.columns.length === 2 && mob.columns.every((column) => column.ids.length === 2), "3 层时 4 张应该拆成 2+2");
}

/* ---------- 3. 一整手的摆放例子（打印出来给人看） ---------- */
{
  const cards = E.demoCards([
    "S3", "H3", "C4", "D4", "S9", "H9", "C9", "D9", "S9", "H9",
    "HK", "CK", "DK", "SK", "BJ", "BJ", "SJ", "H2", "C2", "D2",
    "S2", "H2", "C5", "D5", "S6", "H6", "C7",
  ]);
  const sorted = HAND.stackSort(cards, 2, 4);
  const byId = new Map(cards.map((card) => [card.id, card]));
  const line = sorted.columns
    .map((column) => `[${column.ids.map((id) => label(byId.get(id))).join(" ")}]`)
    .join(" ");
  console.log(`  示例（级牌 2）：${line}`);
  check(sorted.columns.length === 12, "示例应该摆成 12 列：" + sorted.columns.length);
  // 大王两张一列、小王一张一列
  check(sorted.columns[0].ids.length === 2 && sorted.columns[1].ids.length === 1, "两张大王一列、小王单独一列");
  // 9 有 6 张：两列 3+3
  const nines = sorted.columns.filter((column) => column.rank === 9);
  check(nines.length === 2 && nines.map((column) => column.ids.length).join(",") === "3,3", "6 张 9 应该按 3+3 分两列");
}

console.log(failed ? `失败 ${failed} 项` : "全部通过");
process.exit(failed ? 1 : 0);
