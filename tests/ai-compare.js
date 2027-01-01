/* 电脑打法配对对比（tests/ai-compare.js）：
   把工作区里的电脑打法（hint.js）和一个基线比较。每副牌打两局：
   新打法坐 0、2 号（一队）、基线坐 1、3 号，再交换一次；统计新打法这一队的胜率、升级数、每步耗时。
   50% 就是两边一样强；同样的牌各打一遍，运气的因素抵消，比单看胜率准。
   基线默认是 HEAD 提交里的打法（改代码之前的样子），也可以给一个目录或别的提交。
   固定随机种子，每次跑出来的数字都一样。
   运行：node tests/ai-compare.js [副数，默认 150] [难度，默认 challenge] [基线：目录或提交，默认 HEAD] [新打法的座位，默认 02]
   试参数：GD_NEW_CFG='{"shrink":60}' node tests/ai-compare.js 150 challenge    （JSON 会盖在难度的配置上）
   注意：engine.js / ai.js / hand.js 两边都用工作区的，只有 hint.js 分新旧。 */
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.join(__dirname, "..");
const web = path.join(root, "src", "web", "js");
const deals = parseInt(process.argv[2] || "150", 10);
const difficulty = process.argv[3] || "challenge";
const baselineArg = process.argv[4] || "HEAD";
const newSeats = (process.argv[5] || "02").split("").map(Number);
const newCfg = process.env.GD_NEW_CFG ? JSON.parse(process.env.GD_NEW_CFG) : null;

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

/** 先加载工作区的，再清掉全局变量、加载基线的：两份 ai.js / hint.js 都靠全局变量互相找，不清会串。 */
function load(dir) {
  const E = require(path.join(dir, "engine.js"));
  const AI = require(path.join(dir, "ai.js"));
  require(path.join(dir, "hand.js"));
  const HINT = require(path.join(dir, "hint.js"));
  for (const key of ["GDEngine", "GDAI", "GDHand", "GDHint"]) delete globalThis[key];
  return { E, AI, HINT };
}

let baselineDir = baselineArg;
if (!fs.existsSync(path.join(baselineArg, "hint.js"))) {
  baselineDir = fs.mkdtempSync(path.join(os.tmpdir(), "gd-baseline-"));
  for (const file of ["engine.js", "ai.js", "hand.js", "hint.js"]) {
    const source = execFileSync("git", ["show", `${baselineArg}:src/web/js/${file}`], { cwd: root, encoding: "utf8" });
    fs.writeFileSync(path.join(baselineDir, file), source);
  }
}

const NEW = load(web);
const OLD = load(baselineDir);
const E = NEW.E;

function cfgFor(mod, isNew) {
  if (!isNew) return difficulty;
  if (!newCfg) return difficulty;
  return { ...(mod.HINT.LEVELS[difficulty] || {}), ...newCfg };
}

function decide(mod, game, seat, cfg) {
  const decision = mod.HINT.decide(game, seat, cfg);
  if (decision && decision.action === "play" && game.play(seat, decision.cards).ok) return;
  if (!game.pass(seat).ok && game.players[seat].hand.length) {
    // 领出又算不出来（不应该发生）：出一张能出的
    const first = NEW.AI.generateCandidates(game.players[seat].hand, game.level, game.trick.lastPlay)[0];
    if (!first || !game.play(seat, first.ids).ok) throw new Error(`座位 ${seat} 卡住了`);
  }
}

/** 打一副牌。candSeats 用新打法，其余用基线。返回新打法这一队的结果。 */
function playHand(index, candSeats) {
  Math.random = mulberry32((index + 1) * 2654435761);
  const game = new E.Game({ humanSeats: [], difficulty: "challenge", rng: mulberry32((index + 1) * 40503) });
  game.startMatch();
  let guard = 0;
  const ms = [0, 0];
  const moves = [0, 0];
  while (game.phase === "playing" && guard++ < 600) {
    const seat = game.turn;
    if (seat == null) break;
    const isNew = candSeats.includes(seat);
    const mod = isNew ? NEW : OLD;
    const t0 = process.hrtime.bigint();
    decide(mod, game, seat, cfgFor(mod, isNew));
    ms[isNew ? 0 : 1] += Number(process.hrtime.bigint() - t0) / 1e6;
    moves[isNew ? 0 : 1]++;
  }
  const result = game.roundResult;
  if (!result) return null;
  const candTeam = candSeats.includes(0) ? 0 : 1;
  const won = result.winnerTeam === candTeam;
  return { won, upgrade: won ? result.upgradeBy : 0, other: won ? 0 : result.upgradeBy, ms, moves };
}

let games = 0;
let wins = 0;
let upgrade = 0;
let other = 0;
let bothWon = 0;
let bothLost = 0;
const totalMs = [0, 0];
const totalMoves = [0, 0];
const startedAt = Date.now();
const others = [0, 1, 2, 3].filter((s) => !newSeats.includes(s));
for (let index = 0; index < deals; index++) {
  const results = [playHand(index, newSeats), playHand(index, others)].filter(Boolean);
  const split = results.length === 2 && results[0].won !== results[1].won;
  if (results.length === 2 && !split) {
    if (results[0].won) bothWon++;
    else bothLost++;
  }
  for (const r of results) {
    games++;
    if (r.won) wins++;
    upgrade += r.upgrade;
    other += r.other;
    for (let k = 0; k < 2; k++) {
      totalMs[k] += r.ms[k];
      totalMoves[k] += r.moves[k];
    }
  }
}
const rate = wins / games;
const error = Math.sqrt((rate * (1 - rate)) / games);
console.log(
  `${difficulty}：新打法坐 ${newSeats.join("")}，${games} 局胜率 ${(rate * 100).toFixed(1)}% ± ${(error * 100).toFixed(1)}` +
    `（50% = 一样强）；升 ${upgrade} 级，对方升 ${other} 级；两局都赢 ${bothWon} 副、都输 ${bothLost} 副`
);
console.log(
  `每步耗时：新 ${(totalMs[0] / totalMoves[0]).toFixed(1)} 毫秒，基线 ${(totalMs[1] / totalMoves[1]).toFixed(1)} 毫秒；用时 ${((Date.now() - startedAt) / 1000).toFixed(0)} 秒`
);
