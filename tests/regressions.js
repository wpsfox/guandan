"use strict";

const assert = require("node:assert/strict");
const E = require("../src/web/js/engine.js");
const AI = require("../src/web/js/ai.js");
const HINT = require("../src/web/js/hint.js");
const { Table } = require("../src/web/js/table.js");
const { createHost } = require("../src/web/js/host.js");

// 电脑打分里有随机扰动（有意为之，让打法有变化）。这里把随机数固定下来，测试才能原样重跑。
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
Math.random = mulberry32(20261206);

const deck = new Map(E.makeDeck().map((card) => [card.id, card]));
const cards = (...ids) => ids.map((id) => {
  assert.ok(deck.has(id), id);
  return deck.get(id);
});

function position(own, next, previous, leadingSeat = 3) {
  const game = new E.Game();
  game.startMatch();
  game.level = 2;
  game.turn = 0;
  game.players[0].hand = own;
  game.players[1].hand = next;
  game.trick.lastPlay = previous && E.parsePlay(previous, game.level);
  game.trick.lastPlayer = previous && leadingSeat;
  return game;
}

// 联机电脑必须实际执行“不压搭档”，即使手上有炸弹能一把出完。
{
  const own = cards("S9_0", "C9_0", "D9_0", "H9_0");
  const table = new Table();
  table.game = position(own, cards("S8_0"), cards("S7_0"), 2);
  table.stage = "playing";
  table.botMove(0);
  assert.equal(table.game.players[0].hand.length, 4);
  assert.equal(table.game.lastAction.kind, "pass");
}

// 下家只剩一张时，领出优先走组合，散牌则出最大的。
for (const difficulty of ["easy", "standard", "challenge"]) {
  const next = cards("S8_0");
  const pair = position(cards("S7_0", "D7_0", "S14_0"), next);
  assert.equal(AI.chooseTurn(pair, 0, difficulty).play.type, "pair");
  const singles = position(cards("S5_0", "S10_0", "S14_0"), next);
  assert.deepEqual(AI.chooseTurn(singles, 0, difficulty).cards, ["S14_0"]);
  const follow = position(cards("S5_0", "S10_0", "S14_0"), next, cards("S6_0"));
  assert.deepEqual(AI.chooseTurn(follow, 0, difficulty).cards, ["S14_0"]);
}

// 炸弹加两张散牌先走散牌。只有对手快走完时才用炸弹抢牌权。
{
  const own = cards("S9_0", "C9_0", "D9_0", "H9_0", "S3_0", "S5_0");
  const next = cards("S8_0", "S10_0", "S11_0");
  const almostOut = cards("S7_0", "S14_0");
  const jokers = cards("SJ_0", "BJ_0");
  assert.deepEqual(E.playOptions(jokers, 2), []);
  for (const difficulty of ["easy", "standard", "challenge"]) {
    const leading = position(own, next);
    const decision = AI.chooseTurn(leading, 0, difficulty);
    assert.equal(decision.play.type, "single");
    assert.ok(["S3_0", "S5_0"].includes(decision.cards[0]));

    const withJokers = position([...own.slice(0, 4), ...jokers], next);
    const jokerDecision = AI.chooseTurn(withJokers, 0, difficulty);
    assert.equal(jokerDecision.play.type, "single");
    assert.ok(jokers.some((card) => jokerDecision.cards[0] === card.id));

    const defending = position(own, cards("S8_0"));
    assert.deepEqual(AI.chooseTurn(defending, 0, difficulty).cards, ["S5_0"]);

    const canFollow = position(own, next, cards("S4_0"));
    canFollow.players[3].hand = almostOut;
    assert.deepEqual(AI.chooseTurn(canFollow, 0, difficulty).cards, ["S5_0"]);

    const shouldWait = position(own, next, cards("S6_0"));
    shouldWait.players[3].hand = next;
    assert.equal(AI.chooseTurn(shouldWait, 0, difficulty).action, "pass");

    const mustBlock = position(own, next, cards("S6_0"));
    mustBlock.players[3].hand = almostOut;
    const block = AI.chooseTurn(mustBlock, 0, difficulty);
    // 标准和挑战一定用炸弹抢牌权；休闲难度本来就会偶尔“犯傻”拆炸弹出单张（大约五次里有一次）
    assert.ok(block.play.bomb || (difficulty === "easy" && block.play.type === "single"), `${difficulty}：${block.play.type}`);

    const finishes = position(own.slice(0, 4), next);
    assert.equal(AI.chooseTurn(finishes, 0, difficulty).play.type, "bomb");
  }
}

{
  const own = cards("S9_0", "C9_0", "D9_0", "H2_0", "H2_1");
  const options = E.playOptions(own, 2);
  assert.equal(options[0].type, "bomb");
  const fullhouse = options.find((play) => play.type === "fullhouse");
  assert.ok(fullhouse);
  const game = position(own, cards("S8_0"));
  assert.equal(game.play(0, own.map((card) => card.id), "fullhouse:-1").ok, false);
  assert.equal(game.play(0, own.map((card) => card.id), E.playOptionId(fullhouse)).play.type, "fullhouse");
}

{
  const unplayable = position(cards("S3_0"), cards("S8_0"), cards("S14_0"));
  assert.equal(HINT.advise(unplayable, 0).forcedPass, true);
  const playable = position(cards("S14_0"), cards("S8_0"), cards("S7_0"));
  assert.equal(HINT.advise(playable, 0).forcedPass, undefined);
}

// 打出去的牌按牌面大小排整齐：23456 不能显示成 23546。
{
  const straight = E.parsePlay(cards("S5_0", "H3_0", "C2_0", "D4_0", "S6_0"), 2);
  assert.equal(straight.type, "straight");
  assert.deepEqual(straight.cards.map((card) => card.rank), [2, 3, 4, 5, 6]);
  // A 当 1 的顺子：A2345
  const wheel = E.parsePlay(cards("S14_0", "H2_0", "C3_0", "D4_0", "S5_0"), 2);
  assert.equal(wheel.type, "straight");
  assert.deepEqual(wheel.cards.map((card) => card.rank), [14, 2, 3, 4, 5]);
  // 逢人配按它当的点数排
  const wild = E.parsePlay(cards("S2_0", "H2_0", "C3_0", "S5_0", "D6_0"), 2);
  assert.equal(wild.type, "straight");
  assert.deepEqual(
    wild.cards.map((card) => wild.wildAssignments[card.id]?.rank ?? card.rank),
    [2, 3, 4, 5, 6]
  );
  // 三带二也按点数从小到大排
  const fullhouse = E.parsePlay(cards("S4_0", "H10_0", "C10_0", "H4_0", "S10_0"), 2);
  assert.equal(fullhouse.type, "fullhouse");
  assert.deepEqual(fullhouse.cards.map((card) => card.rank), [4, 4, 10, 10, 10]);
}

// 三带二优先带最小的对子：手里的最小对子 44 比王对子更该带出去。
{
  const hand = cards("S10_0", "H10_0", "C10_0", "S4_0", "H4_0", "SJ_0", "SJ_1", "S13_0");
  const game = new E.Game({ humanSeats: [0] });
  game.startMatch();
  const used = new Set(hand.map((card) => card.id));
  const rest = E.makeDeck().filter((card) => !used.has(card.id));
  game.level = 2;
  game.players[0].hand = hand;
  for (let seat = 1; seat < 4; seat++) {
    game.players[seat].hand = rest.slice((seat - 1) * 27, seat * 27);
  }
  game.turn = 0;
  game.phase = "playing";
  game.trick.lastPlay = null;
  game.trick.lastPlayer = null;
  game.trick.passesBy = new Set();
  game.finishOrder = [];

  const advice = HINT.advise(game, 0, { simulate: false });
  assert.equal(advice.options[0].action, "play");
  assert.equal(advice.options[0].play.type, "fullhouse");
  assert.equal(advice.options[0].play.pairRank, 4);
  const decision = AI.chooseTurn(game, 0, "standard");
  assert.equal(decision.play.type, "fullhouse");
  assert.equal(decision.play.pairRank, 4);
}

{
  let snapshot;
  const host = createHost({ onSave: (state) => { snapshot = state; } });
  const { joined: a } = host.handle("POST", "/api/join", { name: "小周", avatar: 1 }).body;
  const { joined: b } = host.handle("POST", "/api/join", { name: "小吴", avatar: 2, seat: 2 }).body;
  const act = (who, action, actionId) =>
    host.handle("POST", "/api/act", { id: who.id, token: who.token, action, actionId });
  assert.equal(b.seat, 2);
  assert.equal(act(b, { type: "seat", seat: 1 }).status, 200);
  assert.equal(host.table.seatOf(b.id).seat, 1);
  assert.equal(act(b, { type: "seat", seat: 0 }).status, 409);
  assert.equal(act(b, { type: "seat", seat: 2 }).status, 200);
  assert.equal(act(a, { type: "start" }).status, 200);
  assert.equal(host.table.seats.filter((seat) => seat.kind === "bot").length, 2);

  assert.deepEqual(act(b, { type: "profile", name: "新名字", avatar: 6 }).body.profile, { name: "新名字", avatar: 6 });
  assert.equal(host.table.view(a.id).room.seats[2].name, "新名字");
  assert.equal(act(b, { type: "pause", value: true }).status, 409);
  assert.equal(act(a, { type: "pause", value: true }).status, 200);
  const restored = createHost({ snapshot });
  const restoredA = restored.handle("POST", "/api/join", { id: a.id, token: a.token }).body;
  assert.equal(restoredA.joined.resumed, true);
  assert.equal(restoredA.view.room.paused, true);
  assert.deepEqual(restoredA.view.game.players[0].hand, snapshot.game.players[0].hand);
  assert.equal(restored.handle("POST", "/api/act", { id: a.id, token: a.token, action: { type: "pause", value: false } }).status, 200);

  act(a, { type: "pause", value: false });
  const game = host.table.game;
  game.turn = a.seat;
  const card = game.players[a.seat].hand[0];
  const turn = { match: host.table.matchId, hand: game.handNumber, seq: game.actionSeq };
  const play = { type: "play", cards: [card.id], turn };
  const accepted = act(a, play, "same-operation");
  assert.equal(accepted.status, 200);
  assert.deepEqual(act(a, play, "same-operation"), accepted);
  assert.equal(game.actionSeq, turn.seq + 1);
  assert.equal(act(a, play, "stale-operation").status, 409);
}

// 到了 A 以后：只有打自己的 A、头游、队友不是末游才算过 A。
// 队友末游，或者这一局打的是对方的级别，都只算普通一局，下一局接着打 A。
{
  const atA = (activeTeam) => {
    const game = new E.Game();
    game.startMatch();
    game.teamLevels = [14, 7];
    game.activeTeam = activeTeam;
    game.level = game.teamLevels[activeTeam];
    return game;
  };
  const finish = (game, order) => {
    game.phase = "playing";
    game.finishOrder = [];
    order.forEach((seat, i) => {
      game.players[seat].finishPlace = i + 1;
      game.players[seat].hand = [];
      game.finishOrder.push(seat);
    });
    game.completeRound();
    return game.roundResult;
  };
  const lastLog = (game) => game.log[game.log.length - 1].text;

  // 打自己的 A，头游 + 三游：过 A，整场结束。
  const won = atA(0);
  assert.equal(finish(won, [0, 1, 2, 3]).passedA, true);
  assert.equal(won.matchWinner, 0);
  assert.equal(won.nextHand(), true);
  assert.equal(won.phase, "matchEnd");
  assert.equal(won.handNumber, 1);

  // 打自己的 A，头游 + 末游：不过 A，级别不动，下一局接着打 A。
  const partnerLast = atA(0);
  const last = finish(partnerLast, [0, 1, 3, 2]);
  assert.equal(last.playedOwnA, true);
  assert.equal(last.passedA, false);
  assert.deepEqual(partnerLast.teamLevels, [14, 7]);
  assert.equal(lastLog(partnerLast), "本局结束：我方获胜，队友末游，打 A 未过");
  assert.equal(partnerLast.nextHand(), true);
  assert.equal(partnerLast.phase !== "matchEnd", true);
  assert.equal(partnerLast.activeTeam, 0);
  assert.equal(partnerLast.level, 14);

  // 已经到 A，但这一局打的是对方的 7：即使双下也不过 A，级别停在 A，下一局轮到自己打 A。
  const theirLevel = atA(1);
  const away = finish(theirLevel, [0, 2, 3, 1]);
  assert.equal(away.doubleDown, true);
  assert.equal(away.playedOwnA, false);
  assert.equal(away.passedA, false);
  assert.deepEqual(away.teamLevelsAfter, [14, 7]);
  assert.equal(lastLog(theirLevel), "本局结束：我方获胜，已到 A，下一局打自己的 A");
  assert.equal(theirLevel.matchWon, false);
  assert.equal(theirLevel.nextHand(), true);
  assert.equal(theirLevel.phase !== "matchEnd", true);
  assert.equal(theirLevel.activeTeam, 0);
  assert.equal(theirLevel.level, 14);

  // 上一局输在对方的级别上，这一局打自己的 A 赢下来：照样过 A。
  const back = finish(theirLevel, [2, 0, 1, 3]);
  assert.equal(back.playedOwnA, true);
  assert.equal(back.passedA, true);
  assert.equal(theirLevel.matchWinner, 0);
}
console.log("掼蛋近期回归：全部通过");
