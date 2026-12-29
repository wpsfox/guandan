/* 电脑玩家棋力对比（tests/ai-strength.js）：
   固定随机种子，每一副牌都让新旧打法各打一遍（配对），比胜率、升级数和双下。
     1. 单人：只有 0 号座位用新打法，其余三家是旧打法
     2. 团队：0、2 号座位用新打法，1、3 号座位用旧打法
   旧打法 = ai.js 里“走一步看一步”的 chooseTurnLegacy（休闲档电脑）；
   新打法 = hint.js 那套会盘算的（标准、挑战档电脑）。
   每一局都是独立的第一局（打 2、随机领出、没有进贡），这样两种打法拿到的牌一模一样，比出来才准。
   随机数全部固定，每次跑出来的数字都一样；数字比下限低就判失败，电脑被改弱了能发现。
   运行：node tests/ai-strength.js [局数，默认 150] */
"use strict";
const path = require("path");
const web = path.join(__dirname, "..", "src", "web", "js");
const E = require(path.join(web, "engine.js"));
const AI = require(path.join(web, "ai.js"));
const HINT = require(path.join(web, "hint.js"));

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
Math.random = mulberry32(20261228);

let failed = 0;
function check(condition, message) {
  if (!condition) {
    failed++;
    console.log("  失败：" + message);
  }
}
const percent = (a, b) => ((a / b) * 100).toFixed(1) + "%";

const OLD = "old";
const NEW_STD = "standard"; // 新打法 · 标准档
const NEW_BEST = "challenge"; // 新打法 · 挑战档
const NEW_FAST = { simulate: false }; // 新打法，但不算残局（只用来看中局的走法好不好）

/** 打一局（独立的第一局）。P 是四个座位各自的打法。返回这一局 0、2 号这一队的结果。 */
function playHand(index, P) {
  // 每一局的发牌、领出和旧打法的随机扰动都由局号决定：两种打法拿到的牌、面对的“运气”完全一样
  Math.random = mulberry32((index + 1) * 2654435761);
  const game = new E.Game({ humanSeats: [], difficulty: "challenge", rng: mulberry32((index + 1) * 40503) });
  game.startMatch();
  let guard = 0;
  const s = { ms: 0, newMoves: 0 };
  while (game.phase === "playing" && guard++ < 600) {
    const seat = game.turn;
    if (seat === null) break;
    const p = P[seat];
    let cards = null;
    if (p === OLD) {
      const call = AI.chooseTurnLegacy(game, seat, "challenge");
      if (call.action === "play") cards = call.cards;
    } else {
      const t0 = process.hrtime.bigint();
      const d = HINT.decide(game, seat, p);
      s.ms += Number(process.hrtime.bigint() - t0) / 1e6;
      s.newMoves++;
      if (d && d.action === "play") cards = d.cards;
    }
    if (cards && game.validateSelection(seat, cards).ok) game.play(seat, cards);
    else game.pass(seat);
  }
  const r = game.roundResult;
  if (!r) return null;
  return {
    win: r.winnerTeam === 0,
    upgrade: r.winnerTeam === 0 ? r.upgradeBy : -r.upgradeBy,
    double: r.doubleDown,
    ms: s.ms,
    newMoves: s.newMoves,
  };
}

/** 同样的 hands 副牌，两边各打一遍，逐局配对比。 */
function compare(hands, label, P) {
  const a = { win: 0, pts: 0, double: 0, both: 0, only: 0, other: 0, neither: 0, ms: 0, moves: 0 };
  const b = { win: 0, pts: 0, double: 0 };
  for (let i = 0; i < hands; i++) {
    const x = playHand(i, P);
    const y = playHand(i, [OLD, OLD, OLD, OLD]);
    if (!x || !y) continue;
    a.win += x.win ? 1 : 0;
    a.pts += x.upgrade;
    a.double += x.double ? 1 : 0;
    a.ms += x.ms;
    a.moves += x.newMoves;
    b.win += y.win ? 1 : 0;
    b.pts += y.upgrade;
    b.double += y.double ? 1 : 0;
    a[x.win && y.win ? "both" : x.win ? "only" : y.win ? "other" : "neither"]++;
  }
  console.log(
    `  ${label.padEnd(24, "　")}新打法胜率 ${percent(a.win, hands).padStart(6)}（旧打法 ${percent(b.win, hands)}）　` +
      `升级 ${a.pts} : ${b.pts}　双下 ${a.double} : ${b.double}　` +
      `同一副牌新赢旧输 ${a.only} 局、旧赢新输 ${a.other} 局　新打法每步 ${((a.ms / a.moves) * 1000).toFixed(0)} 微秒`
  );
  return { ...a, hands, base: b };
}

const hands = Number(process.argv[2] || 150);
console.log(`电脑玩家棋力对比：${hands} 副牌，每副牌新旧打法各打一遍，统计的都是新打法这一边\n`);

console.log(`一、单人（只有 0 号座位用新打法）`);
const soloFast = compare(hands, "新打法 · 不算残局", [NEW_FAST, OLD, OLD, OLD]);
const soloStd = compare(hands, "新打法 · 标准", [NEW_STD, OLD, OLD, OLD]);
const soloBest = compare(hands, "新打法 · 挑战", [NEW_BEST, OLD, OLD, OLD]);

console.log("二、团队（0、2 号座位用新打法）");
const teamStd = compare(hands, "新打法 · 标准", [NEW_STD, OLD, NEW_STD, OLD]);
const teamBest = compare(hands, "新打法 · 挑战", [NEW_BEST, OLD, NEW_BEST, OLD]);

// 下限留了余量：局数少的时候本来就有两三个点的起伏
const gap = (s) => s.win / s.hands - s.base.win / s.hands;
check(gap(soloBest) >= 0.08, `挑战档一个座位换上新打法，胜率应该比旧打法高 8 个点以上：${percent(gap(soloBest), 1)}`);
check(gap(soloStd) >= 0.06, `标准档一个座位换上新打法，胜率应该比旧打法高 6 个点以上：${percent(gap(soloStd), 1)}`);
check(gap(teamBest) >= 0.06, `挑战档两个座位换上新打法，胜率应该比旧打法高 6 个点以上：${percent(gap(teamBest), 1)}`);
check(gap(teamStd) >= 0.05, `标准档两个座位换上新打法，胜率应该比旧打法高 5 个点以上：${percent(gap(teamStd), 1)}`);
check(gap(soloFast) >= 0.0, `新打法不算残局也不该比旧打法差：${percent(gap(soloFast), 1)}`);
console.log(failed ? `失败 ${failed} 项` : "全部通过");
process.exit(failed ? 1 : 0);
