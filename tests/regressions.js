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

// 搭档领出一张 7，我手里只剩一个炸弹，下下家的对手只剩一张 8：
// 出炸弹就是头游；不出的话，等对手用 8 接走就白送一个头游。联机电脑必须出。
{
  const own = cards("S9_0", "C9_0", "D9_0", "H9_0");
  const table = new Table();
  table.game = position(own, cards("S8_0"), cards("S7_0"), 2);
  table.stage = "playing";
  table.botMove(0);
  assert.equal(table.game.players[0].hand.length, 0);
  assert.equal(table.game.lastAction.kind, "play");
  assert.deepEqual(table.game.finishOrder, [0]);

  // 搭档的牌已经没人压得住（比如一张大王），我手里的炸弹炸完还剩两张散牌、接不上：犯不上去压
  const mateWins = position(cards("S9_0", "C9_0", "D9_0", "H9_0", "S3_0", "S5_0"), cards("S8_0"), cards("BJ_0"), 2);
  assert.equal(AI.chooseTurn(mateWins, 0, "challenge").action, "pass");
  assert.equal(AI.chooseTurn(mateWins, 0, "standard").action, "pass");
}

// 下家只剩一张时，领出优先走组合，散牌则出下家接不住的。
// 休闲档照老规矩出最大的；标准 / 挑战档只要出的单张比下家那张 8 大就算对
// （先出 10、把 A 留着拦对手喂牌，是说得通的）。
const rankOf = (cardId) => deck.get(cardId).rank;
for (const difficulty of ["easy", "standard", "challenge"]) {
  const next = cards("S8_0");
  const pair = position(cards("S7_0", "D7_0", "S14_0"), next);
  assert.equal(AI.chooseTurn(pair, 0, difficulty).play.type, "pair");
  const singles = position(cards("S5_0", "S10_0", "S14_0"), next);
  const lead = AI.chooseTurn(singles, 0, difficulty);
  assert.equal(lead.play.type, "single");
  assert.ok(rankOf(lead.cards[0]) > 8, `${difficulty} 领出了 ${lead.cards}`);
  if (difficulty === "easy") assert.deepEqual(lead.cards, ["S14_0"]);
  const follow = position(cards("S5_0", "S10_0", "S14_0"), next, cards("S6_0"));
  const followed = AI.chooseTurn(follow, 0, difficulty);
  assert.equal(followed.action, "play");
  assert.equal(followed.play.type, "single");
  assert.ok(rankOf(followed.cards[0]) > 8, `${difficulty} 接出了 ${followed.cards}`);
  if (difficulty === "easy") assert.deepEqual(followed.cards, ["S14_0"]);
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

    // 对手还剩 3 张：休闲档嫌早，先不炸。标准 / 挑战档按局面算：这里对手剩下的三张互相不搭，
    // 模拟下来现在就炸（赢面 40%）比干等他一手一手走完（7%）强得多，所以会炸。反正不能拆炸弹去压。
    const shouldWait = position(own, next, cards("S6_0"));
    shouldWait.players[3].hand = next;
    const waiting = AI.chooseTurn(shouldWait, 0, difficulty);
    assert.ok(waiting.action === "pass" || waiting.play.bomb, `${difficulty}：${waiting.action} ${waiting.cards}`);
    if (difficulty === "easy") assert.equal(waiting.action, "pass");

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

// 牌型规定以国家体育总局棋牌运动管理中心《竞技掼蛋竞赛规则（试行）》为准，逐条钉住：
//   第三条：对子包括两张大王和两张小王；顺子是五张；三连对是三对；三同连张是两个三张。
//   第四条：A 可以当最小的 1；四大天王 > 五张以上的炸弹 > 同花顺 > 五张炸弹 > 四张炸弹 > 普通牌型；不比花色。
//   第五条：级牌在顺子、三连对、三同连张里按自己的牌点插带；红桃级牌（逢人配）只是不能替代大小王。
//   第十条：还牌不超过 10，级牌、逢人配、王不能还；一张能还的都没有时才还别的。
{
  const at = (level, ...ids) => E.parsePlay(cards(...ids), level);
  const type = (level, ...ids) => (at(level, ...ids) || {}).type || null;

  // 打 7，红桃 7 是逢人配
  assert.equal(type(7, "BJ_0", "BJ_1"), "pair");
  assert.equal(type(7, "SJ_0", "SJ_1"), "pair");
  assert.equal(type(7, "BJ_0", "SJ_0"), null);
  assert.equal(type(7, "S3_0", "S4_0", "S5_0", "S6_0", "S7_0"), "straightflush");
  assert.equal(type(7, "S3_0", "S4_0", "S5_0", "S6_0", "H7_0"), "straightflush"); // 逢人配补同花顺
  assert.equal(type(7, "S3_0", "S4_0", "S5_0", "S6_0", "H7_0", "C8_0"), null); // 顺子只有五张
  assert.equal(type(7, "S3_0", "H3_0", "S4_0", "H4_0", "S5_0", "H5_0"), "pairseq");
  assert.equal(type(7, "S3_0", "H3_0", "S4_0", "H4_0", "S5_0", "H5_0", "S6_0", "H6_0"), null); // 三连对只有三对
  assert.equal(type(7, "S4_0", "H4_0", "C4_0", "S5_0", "H5_0", "C5_0"), "steel");
  assert.equal(type(7, "S4_0", "H4_0", "C4_0", "S5_0", "H5_0", "C5_0", "S6_0", "H6_0", "C6_0"), null); // 三同连张只有两个
  assert.equal(type(7, "BJ_0", "BJ_1", "SJ_0", "SJ_1"), "jokerbomb");

  // A 当 1
  assert.equal(type(7, "S14_0", "S2_0", "S3_0", "S4_0", "S5_0"), "straightflush");
  assert.equal(type(7, "S14_0", "H14_0", "S2_0", "H2_0", "S3_0", "H3_0"), "pairseq");
  assert.equal(type(7, "S14_0", "H14_0", "C14_0", "S2_0", "H2_0", "C2_0"), "steel");

  // 级牌按自己的牌点插带（打 5）
  assert.equal(type(5, "S3_0", "H4_0", "S5_0", "C6_0", "D7_0"), "straight");
  assert.equal(type(5, "S3_0", "H3_0", "S4_0", "H4_0", "S5_0", "C5_0"), "pairseq");
  assert.equal(type(5, "S4_0", "H4_0", "C4_0", "S5_0", "C5_0", "D5_0"), "steel");
  assert.equal(type(2, "S14_0", "C2_0", "S3_0", "S4_0", "S5_0"), "straight");

  // 逢人配不能配王
  assert.equal(type(7, "H7_0", "BJ_0"), null);
  assert.equal(type(7, "H7_0", "BJ_0", "BJ_1"), null);

  // 牌型大小
  const flush = at(7, "S3_0", "S4_0", "S5_0", "S6_0", "S7_0");
  const five = at(7, "S9_0", "H9_0", "C9_0", "D9_0", "H7_0");
  const six = at(7, "S9_0", "H9_0", "C9_0", "D9_0", "H7_0", "H7_1");
  const eight = at(7, "S9_0", "H9_0", "C9_0", "D9_0", "S9_1", "H9_1", "C9_1", "D9_1");
  const four = at(7, "S8_0", "H8_0", "C8_0", "D8_0");
  const plain = at(7, "S3_0", "H4_0", "S5_0", "C6_0", "D7_0");
  const kings = at(7, "BJ_0", "BJ_1", "SJ_0", "SJ_1");
  assert.ok(E.beats(flush, five) && !E.beats(five, flush)); // 同花顺 > 五张炸弹
  assert.ok(E.beats(six, flush) && !E.beats(flush, six)); // 六张炸弹 > 同花顺
  assert.ok(E.beats(five, four) && E.beats(four, plain) && !E.beats(plain, four));
  assert.ok(E.beats(kings, eight) && !E.beats(eight, kings));
  assert.ok(!E.beats(at(7, "H3_0", "H4_0", "H5_0", "H6_0", "D7_0"), at(7, "S3_0", "S4_0", "S5_0", "S6_0", "C7_0"))); // 不比花色
  assert.ok(E.beats(at(5, "SJ_0"), at(5, "H5_0")) && E.beats(at(5, "H5_0"), at(5, "S14_0"))); // 小王 > 级牌 > A
  assert.ok(E.beats(at(5, "BJ_0", "BJ_1"), at(5, "SJ_0", "SJ_1"))); // 两张大王 > 两张小王

  // 还牌：不超过 10，级牌、逢人配、王不行；一张能还的都没有时才都能还
  const game = new E.Game();
  game.startMatch();
  game.level = 5;
  game.players[0].hand = cards("S10_0", "S11_0", "S5_0", "H5_0", "BJ_0", "SJ_0");
  assert.deepEqual(game.eligibleReturnCards(0).map((c) => c.id), ["S10_0"]);
  game.players[0].hand = cards("S11_0", "BJ_0");
  assert.deepEqual(game.eligibleReturnCards(0).map((c) => c.id).sort(), ["BJ_0", "S11_0"]);
}

// ---------- 电脑第六轮：守不守得住要数对、出小留大、炸弹出得值才出 ----------
{
  // 四家的手牌都摆好，其余的牌当作已经打出去；lead 是桌面上那一手（已经从手里拿走）
  function table(level, hands, { turn = 0, lead = null } = {}) {
    const game = new E.Game();
    game.startMatch();
    game.level = level;
    hands.forEach((hand, seat) => {
      game.players[seat].hand = hand;
    });
    game.playedCards = E.makeDeck().filter((c) => !hands.flat().some((x) => x.id === c.id));
    game.trick.lastPlay = lead ? E.parsePlay(lead.cards, level) : null;
    game.trick.lastPlayer = lead ? lead.seat : null;
    game.trick.passesBy = new Set(lead ? lead.passed : []);
    game.turn = turn;
    return game;
  }
  // 把 mine 以外的牌按顺序分给另外三家，各家 nth 张，其余当作已经打出去
  function dealOut(game, mine, counts, ...extraUsed) {
    const rest = E.makeDeck().filter((c) => !mine.some((x) => x.id === c.id) && !extraUsed.flat().some((x) => x.id === c.id));
    let at = 0;
    [1, 2, 3].forEach((seat, i) => {
      game.players[seat].hand = rest.slice(at, at + counts[i]);
      at += counts[i];
    });
    game.playedCards = rest.slice(at).concat(extraUsed.flat());
  }

  // 守不守得住：以前数同花顺的威胁只看点数不看花色，一张 A 都算成“对手有上千种同花顺压我”，
  // 中局所有牌的把握全是 0。现在 A 守得住的机会比 K 大、比小单张大，长组合比单张容易守住。
  const mine = cards("S6_0", "S7_0", "H7_0", "S8_0", "H8_0", "S9_0", "H2_0", "S3_0", "H4_0", "C5_0", "SJ_0", "H12_0");
  const mid = table(2, [mine, [], [], []]);
  dealOut(mid, mine, [12, 12, 12]);
  const ctx = HINT.buildContext(mid, 0);
  const hold = (...ids) => HINT.holdFor(E.parsePlay(cards(...ids), 2), ctx);
  assert.ok(hold("H14_0") > hold("S13_0"), `A ${hold("H14_0")} K ${hold("S13_0")}`);
  assert.ok(hold("S13_0") >= hold("S9_0") && hold("S9_0") >= hold("S3_0"));
  assert.ok(hold("S3_0", "S4_0", "S5_0", "S6_0", "S7_0") > hold("H14_0"));
  const threats = ctx.beats.get(`single|${E.rankPower(14, 2)}|1`).bombs;
  assert.ok(threats > 0 && threats < 50, `能压住 A 的炸弹数了 ${threats} 种`);

  // 出小留大：6 77 88 9 + 逢人配（打 2）。两个三连对手数、张数一样，出 667788 把 9 留到最后，
  // 因为出完三连对还要领最后一张单牌，9 比 6 容易走。以前两种出法打分打平，靠先后顺序碰巧选对。
  const run = cards("S6_0", "S7_0", "H7_0", "S8_0", "H8_0", "S9_0", "H2_0");
  const keepNine = table(2, [run, [], [], []]);
  dealOut(keepNine, run, [8, 8, 8]);
  const advice = HINT.advise(keepNine, 0, { simulate: false });
  assert.equal(advice.options[0].play.type, "pairseq");
  assert.equal(advice.options[0].play.key, 8, "逢人配当 6，留 9");
  assert.ok(!advice.options[0].cards.includes("S9_0"));
  assert.ok(advice.options[0].score > advice.options[1].score, "不能是平局");

  // 真实牌局（存档第 5 局 #391）：四家还剩 16 / 16 / 8 / 12 张，谁都没危险，西家用 3333 炸了北家的三张。
  // 北家拿 JJJJ 去压，接着西家再用 55555 压回来，北家的炸弹白扔。旧打法（挑战档）就这么干过。
  const bombsFly = table(
    9,
    [
      cards("BJ_0", "SJ_0", "S9_1", "S13_0", "S12_0", "C12_0", "C12_1", "D12_0", "C11_0", "H8_0", "S4_0", "H4_1", "S2_1", "C2_0", "C2_1", "D2_1"),
      cards("C14_0", "C14_1", "D13_0", "H12_0", "D12_1", "D8_1", "H7_1", "C7_0", "C7_1", "S6_1", "H6_1", "C6_0", "D6_1", "S5_0", "D5_1", "D3_1"),
      cards("S11_0", "H11_1", "C11_1", "D11_1", "BJ_1", "SJ_1", "D13_1", "H3_1"),
      cards("H5_0", "H5_1", "C5_0", "C5_1", "D5_0", "H10_1", "D10_1", "S14_1", "H14_0", "D8_0", "C6_1", "D4_1"),
    ],
    { turn: 2, lead: { seat: 3, cards: cards("S3_0", "S3_1", "C3_0", "C3_1"), passed: [0, 1] } }
  );
  for (const level of ["standard", "challenge"]) {
    assert.equal(AI.chooseTurn(bombsFly, 2, level).action, "pass", `${level}：没人快走完，不拿炸弹换出牌权`);
  }

  // 炸完再出一手就能出完：这和一手出完差不多，该炸就炸（对手还多也一样）。
  const bombAndOne = cards("S3_0", "H3_0", "C3_0", "D3_0", "S9_0");
  const exit = table(2, [bombAndOne, [], [], []], { turn: 0, lead: { seat: 3, cards: cards("S5_0") } });
  dealOut(exit, bombAndOne, [10, 10, 9], cards("S5_0"));
  for (const level of ["standard", "challenge"]) {
    const decision = AI.chooseTurn(exit, 0, level);
    assert.equal(decision.action, "play");
    assert.ok(decision.play.bomb, `${level}：炸完剩一张，炸了就能走`);
  }

  // 搭档领一张 7（搭档和对手都还有十来张），我手里炸弹加三张散牌：不压搭档，更不拿炸弹压搭档。
  const bombJunk = cards("S3_0", "H3_0", "C3_0", "D3_0", "S5_0", "H8_0", "S11_0");
  const overPartner = table(2, [bombJunk, [], [], []], {
    turn: 0,
    lead: { seat: 2, cards: cards("S7_0"), passed: [3] },
  });
  dealOut(overPartner, bombJunk, [10, 10, 10], cards("S7_0"));
  for (const level of ["standard", "challenge"]) {
    const decision = AI.chooseTurn(overPartner, 0, level);
    assert.ok(!(decision.action === "play" && decision.play.bomb), `${level}：不拿炸弹压搭档`);
  }

  // 领出：手里一个炸弹加散牌，对手都还有十来张：先出散牌，不领炸弹。
  const leadJunk = table(2, [bombJunk, [], [], []]);
  dealOut(leadJunk, bombJunk, [10, 10, 10]);
  for (const level of ["standard", "challenge"]) {
    const decision = AI.chooseTurn(leadJunk, 0, level);
    assert.ok(!(decision.action === "play" && decision.play.bomb), `${level}：不领炸弹`);
  }
}

console.log("掼蛋近期回归：全部通过");
