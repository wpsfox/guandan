/* 出牌提示（hint.js）测试：
   1. 听提示自动打若干局：每条建议都合法、理由具体、方案不重复、不超过 4 个
   2. 同一个局面算两遍结果相同；分步算和一次算完结果相同
   3. 不该压搭档的时候不压
   4. 和简单打法比胜率（同样的牌，0 号座位一边听提示，一边按 ai.js 里走一步看一步的打法；
      标准和挑战档的电脑现在用的就是这套提示，所以它比简单打法强，电脑才算变强了）
   随机数全部固定，每次跑出来的数字都一样。
   运行：node tests/hint.js [第 4 项的局数，默认 240] */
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

let failed = 0;
function check(condition, message) {
  if (!condition) {
    failed++;
    if (failed <= 8) console.log("  失败：" + message);
  }
}
const percent = (a, b) => ((a / b) * 100).toFixed(1) + "%";

// 电脑玩家的随机数也固定下来
Math.random = mulberry32(20261206);

/**
 * 打 hands 局：0 号座位听提示（useHint）或按电脑的打法，其余三家是标准电脑。
 * strict 为 true 时逐条检查提示。
 */
function play(hands, seed, useHint, strict) {
  const rng = mulberry32(seed);
  const s = {
    hands: 0, win: 0, pts: 0, oppPts: 0,
    turns: 0, simTurns: 0, partnerTurns: 0, overPartner: 0, maxMs: 0,
    reasons: new Set(),
  };
  while (s.hands < hands) {
    const game = new E.Game({ humanSeats: [0], difficulty: "standard", rng });
    game.startMatch();
    let guard = 0;
    while (!game.matchWon && guard++ < 600 && s.hands < hands) {
      if (game.phase === "roundEnd") {
        const r = game.roundResult;
        s.hands++;
        if (r.winnerTeam === 0) {
          s.win++;
          s.pts += r.upgradeBy;
        } else {
          s.oppPts += r.upgradeBy;
        }
        game.nextHand();
        continue;
      }
      if (game.phase !== "playing") break;
      const seat = game.turn;
      if (seat === null) break;
      let cards = null;

      if (seat === 0 && useHint) {
        const partnerLeading = !!game.trick.lastPlay && game.trick.lastPlayer === 2;
        const t0 = process.hrtime.bigint();
        const advice = HINT.advise(game, 0);
        s.maxMs = Math.max(s.maxMs, Number(process.hrtime.bigint() - t0) / 1e6);
        s.turns++;
        if (advice.simulated) s.simTurns++;

        if (strict) {
          check(advice.options.length >= 1 && advice.options.length <= 4, `方案数不对：${advice.options.length}`);
          const seen = new Set();
          for (const option of advice.options) {
            const sig = option.action + ":" + option.cards.slice().sort().join(",");
            check(!seen.has(sig), `方案重复：${sig}`);
            seen.add(sig);
            check(!!option.reason, "有方案没有说明理由");
            s.reasons.add(option.reason);
            if (option.action === "pass") {
              check(!!game.trick.lastPlay && game.trick.lastPlayer !== 0, "领出的时候建议不出");
            } else {
              const result = game.validateSelection(0, option.cards);
              check(result.ok, `建议的牌出不了：${result.error}`);
              check(result.ok && result.play.type === option.play.type, "建议里写的牌型和实际不符");
            }
          }
          if (s.turns % 25 === 1) {
            const job = HINT.startAdvise(game, 0);
            while (!job.done) job.advance();
            const again = HINT.advise(game, 0);
            const pick = (a) => JSON.stringify(a.options.map((o) => [o.action, o.cards, o.reason]));
            check(pick(job.result) === pick(advice), "分步算和一次算完的结果不一样");
            check(pick(again) === pick(advice), "同一个局面两次提示不一样");
          }
        }

        const option = advice.options[0];
        if (partnerLeading && option.action === "play" && option.cards.length !== game.players[0].hand.length) {
          s.overPartner++;
        }
        if (partnerLeading) s.partnerTurns++;
        if (option.action === "play") cards = option.cards;
      } else {
        // 其余座位、以及“不听提示”的那一边，都用 ai.js 里走一步看一步的简单打法，
        // 这样比出来的差别才是这套推算带来的
        const call = AI.chooseTurnLegacy(game, seat, "standard");
        if (call.action === "play" && call.cards) cards = call.cards;
      }

      if (cards && game.validateSelection(seat, cards).ok) game.play(seat, cards);
      else game.pass(seat);
    }
  }
  return s;
}

/* ---------- 1 ~ 3. 逐条检查 ---------- */
console.log("听提示自动打 60 局，逐条检查……");
const strict = play(60, 424242, true, true);
console.log(
  `  提示 ${strict.turns} 次，其中做了残局模拟 ${strict.simTurns} 次（${percent(strict.simTurns, strict.turns)}）；` +
    `最慢的一次 ${strict.maxMs.toFixed(0)} 毫秒`
);
console.log(
  `  搭档领先时压搭档、又不是一手出完：${strict.overPartner} / ${strict.partnerTurns} 次，` +
    `占 ${percent(strict.overPartner, strict.partnerTurns)}`
);
console.log(`  一共用过 ${strict.reasons.size} 种不同的理由`);
check(strict.turns > 500, "提示次数太少，测试没跑到");
check(strict.overPartner <= strict.partnerTurns * 0.15, "压搭档的提示太多");
check(strict.maxMs < 2000, `有一次提示算得太慢：${strict.maxMs.toFixed(0)} 毫秒`);
check(strict.reasons.size >= 15, "理由太单调");

/* ---------- 4. 和简单打法比胜率 ---------- */const hands = Number(process.argv[2] || 240);
console.log(`同样的 ${hands} 局，0 号座位一边听提示、一边按简单打法……`);
const byHint = play(hands, 20260606, true, false);
const byAI = play(hands, 20260606, false, false);
console.log(
  `  听提示：我方获胜 ${percent(byHint.win, byHint.hands)}，升 ${byHint.pts} 级，对方升 ${byHint.oppPts} 级；` +
    `简单打法：我方获胜 ${percent(byAI.win, byAI.hands)}，升 ${byAI.pts} 级，对方升 ${byAI.oppPts} 级`
);
check(byHint.win >= byAI.win, `听提示反而赢得少：${byHint.win} 对 ${byAI.win}`);

console.log(failed ? `失败 ${failed} 项` : "全部通过");
process.exit(failed ? 1 : 0);
