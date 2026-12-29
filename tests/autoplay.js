#!/usr/bin/env node
/* 四 AI 自动对局压力测试：从 2 打到过 A，检查非法操作与流程卡死。
   运行：node tests/autoplay.js [休闲档的场数，默认 40]（标准和挑战档各打它的三成） */
const path = require("path");
const E = require(path.join(__dirname, "../src/web/js/engine.js"));
const AI = require(path.join(__dirname, "../src/web/js/ai.js"));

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

function runMatch(seed, difficulty, log = false) {
  const game = new E.Game({
    humanSeats: [],
    difficulty,
    rng: mulberry32(seed),
  });
  game.startMatch();
  let steps = 0;
  let hands = 0;
  let plays = 0;
  const results = [];
  const errors = [];
  const MAX_STEPS = 60000;
  const MAX_HANDS = 400;

  while (game.phase !== "matchEnd" && steps++ < MAX_STEPS) {
    if (game.phase === "playing") {
      const seat = game.turn;
      if (seat === null) {
        errors.push("playing 阶段没有当前玩家");
        break;
      }
      const handBefore = game.players[seat].hand.length;
      const decision = AI.chooseTurn(game, seat, difficulty);
      if (decision.action === "play") {
        if (!decision.cards || !decision.cards.length) {
          errors.push(`AI 出牌但没给牌 seat=${seat}`);
          break;
        }
        const res = game.play(seat, decision.cards);
        if (!res.ok) {
          errors.push(`非法出牌 seat=${seat}: ${res.error} cards=${decision.cards}`);
          if (log) console.error(game.log.slice(-8).map((x) => x.text).join("\n"));
          break;
        }
        const handAfter = game.players[seat].hand.length;
        if (handAfter !== handBefore - decision.cards.length) {
          errors.push(`手牌数量异常 seat=${seat}`);
          break;
        }
        plays++;
      } else if (decision.action === "pass") {
        if (!game.trick.lastPlay) {
          errors.push(`AI 领出时选择过牌 seat=${seat}`);
          break;
        }
        const res = game.pass(seat);
        if (!res.ok) {
          errors.push(`非法过牌 seat=${seat}: ${res.error}`);
          break;
        }
      } else {
        errors.push(`AI 返回未知动作 ${decision.action}`);
        break;
      }
    } else if (game.phase === "roundEnd") {
      hands++;
      results.push(game.roundResult);
      if (log) {
        const r = game.roundResult;
        console.log(
          `第${r.handNumber}局 打${E.levelLabel(r.level)} 胜队${r.winnerTeam} ` +
            `名次 ${r.finishOrder.map((s) => s + 1).join("-")} 升${r.upgradeBy} ` +
            `级别 ${r.teamLevelsAfter.map(E.levelLabel).join(":")}${r.passedA ? " ★过A" : ""}`
        );
      }
      if (hands > MAX_HANDS) {
        errors.push("超过最大局数仍未结束，可能死循环");
        break;
      }
      game.nextHand();
    } else if (game.phase === "tribute") {
      errors.push("全 AI 对局出现等待还贡，进贡流程未自动完成");
      break;
    } else if (game.phase === "idle") {
      errors.push("idle 阶段未继续");
      break;
    } else {
      errors.push(`未知阶段 ${game.phase}`);
      break;
    }
  }

  if (steps >= MAX_STEPS && game.phase !== "matchEnd") {
    errors.push(`超过最大步数 ${MAX_STEPS}，可能死循环`);
  }

  return {
    seed,
    difficulty,
    ok: errors.length === 0,
    errors,
    hands,
    plays,
    steps,
    phase: game.phase,
    levels: game.teamLevels,
    winner: game.matchWinner,
    results,
  };
}

function main() {
  const seeds = Number(process.argv[2] || 40);
  // 标准和挑战档的电脑要盘算，一场要算好几秒：压力测试少打几场，够看出非法操作和卡死就行
  const counts = { easy: seeds, standard: Math.max(4, Math.round(seeds * 0.3)), challenge: Math.max(4, Math.round(seeds * 0.3)) };
  const difficulties = ["easy", "standard", "challenge"];
  let failures = 0;
  const stats = { hands: 0, plays: 0, total: 0 };
  const summary = [];
  for (let i = 0; i < seeds; i++) {
    for (const difficulty of difficulties) {
      if (i >= counts[difficulty]) continue;
      const seed = 1000 + i;
      const result = runMatch(seed, difficulty);
      summary.push(result);
      stats.hands += result.hands;
      stats.plays += result.plays;
      stats.total++;
      if (!result.ok) {
        failures++;
        console.error(`FAIL seed=${seed} ${difficulty}`);
        for (const err of result.errors) console.error("  -", err);
      }
    }
  }
  const wins = summary.filter((r) => r.phase === "matchEnd").length;
  const avgHands = stats.hands / Math.max(1, stats.total);
  const maxHands = Math.max(...summary.map((r) => r.hands));
  const avgPlays = stats.plays / Math.max(1, stats.total);
  console.log(
    `完成 ${stats.total} 场：${wins} 场过 A，失败 ${failures} 场；` +
      `平均 ${avgHands.toFixed(1)} 局/场，最多 ${maxHands} 局，平均 ${avgPlays.toFixed(0)} 手/场`
  );
  if (failures) process.exit(1);
}

if (require.main === module) main();
module.exports = { runMatch, mulberry32 };
