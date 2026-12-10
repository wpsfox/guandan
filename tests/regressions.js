"use strict";

const assert = require("node:assert/strict");
const E = require("../src/web/js/engine.js");
const AI = require("../src/web/js/ai.js");
const HINT = require("../src/web/js/hint.js");
const { Table } = require("../src/web/js/table.js");
const { createHost } = require("../src/web/js/host.js");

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
    assert.equal(AI.chooseTurn(mustBlock, 0, difficulty).play.type, "bomb");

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
console.log("掼蛋近期回归：全部通过");
