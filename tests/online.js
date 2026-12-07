/* 联机核心（table.js）测试：不开网络，直接驱动一张牌桌。
   1. 入座、开局；每个人只看得到自己的牌，别人的牌只有张数
   2. 座位换算：坐在任何位置，自己都是“南家”，队友、级别都对得上
   3. 真人只靠“自己看到的数据”就能合法出牌，一直打到整场结束
   4. 掉线后电脑代打，回来后接着自己打；托管；中途离开；等下一局入座
   运行：node tests/online.js */
"use strict";
const path = require("path");
const web = path.join(__dirname, "..", "src", "web", "js");
const E = require(path.join(web, "engine.js"));
const AI = require(path.join(web, "ai.js"));
const T = require(path.join(web, "table.js"));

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
let shown = 0;
function check(condition, message) {
  if (!condition) {
    failed++;
    if (shown++ < 12) console.log("  失败：" + message);
  }
}

function sectionDone(name) {
  shown = 0;
  console.log(`  （${name}：到这里一共 ${failed} 项失败）`);
}

// 可控的时钟：测试里想让时间过多快就过多快
function makeClock(start = 1000000) {
  const clock = { time: start };
  clock.now = () => clock.time;
  clock.advance = (ms, step = 100) => {
    for (let t = 0; t < ms; t += step) {
      clock.time += Math.min(step, ms - t);
      if (clock.table) clock.table.tick(clock.time);
    }
  };
  return clock;
}

/** 把玩家收到的数据还原成一副能用来算牌的牌局：别人的牌用背面占位。 */
function materialize(view) {
  const game = E.Game.fromJSON(JSON.parse(JSON.stringify(view.game)));
  for (let seat = 1; seat < 4; seat++) {
    const player = game.players[seat];
    if (player.hand.length !== player.handCount) {
      player.hand = Array.from({ length: player.handCount }, (_, i) => ({
        id: `hidden-${seat}-${i}`,
        suit: "J",
        rank: 0,
        deck: 0,
      }));
    }
  }
  return game;
}

const rel = (seat, shift) => (seat == null ? seat : (seat - shift + 4) % 4);
const idsOf = (cards) => cards.map((card) => card.id).sort().join(",");
const roomStatus = (view, seat) => view.players[seat].status;

/** 检查一个玩家看到的数据和牌桌上的真实情况逐项对得上。 */
function checkView(table, player, label) {
  const view = table.view(player.id);
  check(!!view.game, `${label}：没有牌局数据`);
  if (!view.game) return view;
  const shift = player.seat;
  const game = table.game;
  const data = view.game;
  check(data.players[0].hand.length === game.players[shift].hand.length, `${label}：自己的牌张数不对`);
  check(
    idsOf(data.players[0].hand) === idsOf(game.players[shift].hand),
    `${label}：自己的牌和牌桌上的不一样`
  );
  const reveal = game.phase === "roundEnd" || game.phase === "matchEnd";
  const myIds = new Set(game.players[shift].hand.map((card) => card.id));
  for (let i = 1; i < 4; i++) {
    const source = game.players[(shift + i) % 4];
    const shown = data.players[i];
    check(shown.handCount === source.hand.length, `${label}：第 ${i} 家的张数不对`);
    if (reveal) {
      check(idsOf(shown.hand) === idsOf(source.hand), `${label}：结算时第 ${i} 家的剩牌不对`);
    } else {
      check(shown.hand.length === 0, `${label}：不该看到第 ${i} 家的牌`);
      for (const card of source.hand) {
        check(!myIds.has(card.id), `${label}：同一张牌在两个人手里`);
      }
    }
    check(shown.isHuman === (i === 0), `${label}：isHuman 标记不对`);
    check(shown.team === i % 2, `${label}：队伍编号不对`);
    check(view.players[i].name === table.seats[(shift + i) % 4].name, `${label}：名字对不上`);
  }
  check(data.turn === rel(game.turn, shift), `${label}：轮到谁对不上`);
  if (game.trick) {
    check(data.trick.lastPlayer === rel(game.trick.lastPlayer, shift), `${label}：谁出的牌对不上`);
    const serverSeats = Object.keys(game.trick.playsBySeat).map(Number).sort();
    const viewSeats = Object.keys(data.trick.playsBySeat).map(Number).sort();
    check(
      serverSeats.map((s) => rel(s, shift)).sort().join(",") === viewSeats.join(","),
      `${label}：本轮出过牌的人对不上`
    );
  }
  check(
    idsOf(data.finishOrder.map(() => ({ id: String(data.finishOrder.length) }))) !== undefined,
    `${label}：名次数据缺失`
  );
  check(
    data.finishOrder.join(",") === game.finishOrder.map((s) => rel(s, shift)).join(","),
    `${label}：名次对不上`
  );
  const flip = shift % 2 === 1;
  check(data.teamLevels[0] === game.teamLevels[flip ? 1 : 0], `${label}：我方级别对不上`);
  check(data.teamLevels[1] === game.teamLevels[flip ? 0 : 1], `${label}：对方级别对不上`);
  check(data.activeTeam === (flip ? 1 - game.activeTeam : game.activeTeam), `${label}：打谁的级牌对不上`);
  if (game.roundResult) {
    check(
      data.roundResult.winnerTeam === (flip ? 1 - game.roundResult.winnerTeam : game.roundResult.winnerTeam),
      `${label}：获胜队对不上`
    );
    check(
      data.roundResult.teamLevelsAfter[0] === game.roundResult.teamLevelsAfter[flip ? 1 : 0],
      `${label}：升级后的级别对不上`
    );
  }
  if (game.tribute && game.tribute.entries.length) {
    for (let i = 0; i < game.tribute.entries.length; i++) {
      const real = game.tribute.entries[i];
      const mine = data.tribute.entries[i];
      check(mine.from === rel(real.from, shift) && mine.to === rel(real.to, shift), `${label}：进贡的座位对不上`);
      check(mine.card.id === real.card.id, `${label}：进贡的牌对不上`);
    }
  }
  if (game.tribute && game.tribute.pendingReturn) {
    const real = game.tribute.pendingReturn;
    check(
      data.tribute.pendingReturn.recipient === rel(real.recipient, shift),
      `${label}：该谁还贡对不上`
    );
  }
  // 玩家收到的全部文字里，不能出现别人手里的牌。例外：进贡的牌是明牌；
  // 还贡的牌只有当事人看得到，别人收到的必须是背面。
  if (!reveal) {
    const text = JSON.stringify(view);
    const publicIds = new Set(((game.tribute && game.tribute.entries) || []).map((entry) => entry.card && entry.card.id));
    for (const line of (game.tribute && game.tribute.logs) || []) {
      // 还贡的牌：当事人看得到
      if (line.kind === "return" && line.card && (line.from === shift || line.to === shift)) publicIds.add(line.card.id);
    }
    for (let s = 0; s < 4; s++) {
      if (s === shift) continue;
      for (const card of game.players[s].hand) {
        if (publicIds.has(card.id)) continue;
        check(!text.includes(`"${card.id}"`), `${label}：数据里泄露了别人手里的牌 ${card.id}`);
      }
    }
    // 还贡的牌：当事人看得到，别人收到的必须是背面
    const serverLogs = (game.tribute && game.tribute.logs) || [];
    serverLogs.forEach((line, index) => {
      if (line.kind !== "return" || !line.card) return;
      const shown = data.tribute.logs[index];
      check(!!shown, `${label}：还贡的记录少了`);
      if (!shown) return;
      const involved = line.from === shift || line.to === shift;
      check(
        involved ? shown.card.id === line.card.id : shown.card.id === "hidden",
        `${label}：还贡的牌${involved ? "当事人应该看得到" : "不该给第三方看"}`
      );
    });
  }
  return view;
}

/** 真家只凭自己收到的数据决定怎么走，然后发给牌桌。返回做了什么。 */
function humanTurn(table, player) {
  const view = table.view(player.id);
  if (!view.game) {
    if (view.room.stage === "roundOver" || view.room.stage === "matchOver") {
      return table.act(player.id, { type: "ready" });
    }
    return null;
  }
  if (view.room.stage !== "playing") return table.act(player.id, { type: "ready" });
  const game = materialize(view);
  if (game.phase === "tribute") {
    const pending = game.tribute && game.tribute.pendingReturn;
    if (!pending || pending.recipient !== 0) return null;
    const card = game.autoPickReturnCard(0);
    return table.act(player.id, { type: "return", card: card.id });
  }
  if (game.phase !== "playing" || game.turn !== 0) return null;
  const decision = AI.chooseTurn(game, 0, "standard");
  if (decision.action === "play" && decision.cards) return table.act(player.id, { type: "play", cards: decision.cards });
  return table.act(player.id, { type: "pass" });
}

/** 让所有真人各走一步（如果轮到他们），再让时间走一小段。 */
function stepGame(table, clock, humans, ms = 1500) {
  for (const player of humans) {
    table.touch(player.id); // 模拟这个客户端一直在轮询
    const seated = table.seatOf(player.id);
    if (!seated || seated.auto || !seated.connected) continue;
    const result = humanTurn(table, player);
    if (result && !result.ok) check(false, `真人 ${player.name} 的操作被拒绝：${result.error}`);
  }
  clock.advance(ms);
}

function newTable(seed) {
  const clock = makeClock();
  const table = new T.Table({ rng: mulberry32(seed), now: clock.now });
  clock.table = table;
  return { table, clock };
}

/* ---------- 1、2. 入座、开局、各自能看到什么 ---------- */
console.log("入座、开局……");
{
  const { table, clock } = newTable(11);
  const a = table.join({ name: "老张", avatar: 3 });
  const b = table.join({ name: "<script>坏名字</script>太长了的名字最多八个字", avatar: 99 });
  check(a.seat === 0 && b.seat === 1, "先来的人应该坐在 0、1 号座位");
  check(table.seats[1].name === "script坏名", "名字里的尖括号应该去掉，并截到 8 个字以内：" + table.seats[1].name);
  check(table.seats[1].avatar === 0, "乱填的头像编号应该变成 0");
  check(table.isHost(a.id) && !table.isHost(b.id), "先来的人是房主");
  check(!table.act(b.id, { type: "start" }).ok, "不是房主不能开局");
  check(table.addBot().ok && table.addBot().ok, "加两个电脑");
  check(!table.addBot().ok, "四个座位都满了，不能再加");
  const full = table.join({ name: "晚来的" });
  check(full.ok && full.seat === null, "座位满了、还没开局的人先等着：" + JSON.stringify(full));
  check(table.view(full.id).room.waiting.length === 1, "房间信息里应该列出等着的人");
  check(table.act(a.id, { type: "config", difficulty: "challenge" }).ok && table.difficulty === "challenge", "房主改难度");
  check(table.act(a.id, { type: "config", difficulty: "nonsense" }).ok === false, "没有的难度不能设");

  const start = table.act(a.id, { type: "start" });
  check(start.ok, "开局：" + start.error);
  check(table.stage === "playing" && table.game.handNumber === 1, "开局后应该在第 1 局");
  check(table.seats[3].kind === "bot", "剩下的空座位由电脑补上");
  // 开局那一刻，等着的人坐到了电脑的座位上
  check(table.seats[2].kind === "human" && table.seats[2].name === "晚来的" && table.seats[3].kind === "bot", "开局时等着的人坐上电脑的座位");
  for (const player of [a, b]) checkView(table, table.seatOf(player.id), "开局后 " + table.seatOf(player.id).name);
}

sectionDone("入座、开局");

/* ---------- 3. 真人凭自己看到的数据打到整场结束 ---------- */
console.log("四个真人各凭自己看到的数据，打完整场……");
{
  const { table, clock } = newTable(2026);
  const humans = ["甲", "乙", "丙", "丁"].map((name, avatar) => table.join({ name, avatar }));
  check(humans.every((p) => p.seat !== null), "四个人都有座位");
  check(table.act(humans[0].id, { type: "start" }).ok, "开局");
  const sizeStats = { max: 0 };
  let hands = 0;
  let guard = 0;
  let lastHand = 0;
  while (table.stage !== "matchOver" && guard++ < 40000) {
    stepGame(table, clock, humans, 300);
    if (table.game && table.game.handNumber !== lastHand) {
      lastHand = table.game.handNumber;
      hands++;
    }
    if (guard % 37 === 0) {
      for (const player of humans) {
        const seated = table.seatOf(player.id);
        if (!seated) continue;
        const view = checkView(table, seated, `第 ${guard} 步 ${seated.name}`);
        if (view) sizeStats.max = Math.max(sizeStats.max, JSON.stringify(view).length);
      }
    }
  }
  check(table.stage === "matchOver", `应该打到整场结束，实际停在 ${table.stage}，第 ${table.game.handNumber} 局`);
  check(hands >= 5, `整场至少要打 5 局，实际 ${hands}`);
  console.log(`  打了 ${hands} 局，${guard} 个时间片；推给一个玩家的数据最大 ${Math.round(sizeStats.max / 1024)} KB`);
  check(sizeStats.max < 60000, "推给玩家的数据太大");
  check(table.act(humans[1].id, { type: "ready" }).ok, "整场结束后准备再来一场");
  check(table.stage === "matchOver", "一个人准备还不够");
  for (const player of humans.slice(0, 1).concat(humans.slice(2))) table.act(player.id, { type: "ready" });
  check(table.stage === "playing" && table.game.handNumber === 1 && table.matchId === 2, "所有人都准备好了，开始新的一场");
}

sectionDone("打完整场");

/* ---------- 4. 掉线、回来、托管、离开、等下一局入座 ---------- */
console.log("掉线、回来、托管、离开……");
{
  const { table, clock } = newTable(77);
  const a = table.join({ name: "甲" });
  const b = table.join({ name: "乙" });
  table.addBot();
  table.addBot();
  table.act(a.id, { type: "start" });
  check(table.act(a.id, { type: "addBot" }).ok === false, "开局后不能再加电脑");

  // 真人不来消息了：过一阵算掉线，轮到他时电脑代打
  clock.advance(T.DEAD_MS + 500);
  check(table.seatOf(b.id).connected === false, "久没消息的人应该算掉线");
  check(roomStatus(table.view(a.id), 1) === "offline", "别人应该看得到他掉线了");
  const handBefore = table.game.players[1].hand.length;
  clock.advance(60000);
  check(table.game.players[1].hand.length < handBefore || table.game.handNumber > 1, "掉线的人轮到时应该由电脑出牌");
  check(!table.act(b.id, { type: "pass" }).ok, "掉线期间不该轮到他操作");

  // 回来：带着原来的 id 和 token，回到原来的座位
  const back = table.join({ id: b.id, token: b.token });
  check(back.ok && back.seat === 1 && back.resumed, "回来后应该坐回原来的座位");
  check(roomStatus(table.view(a.id), 1) === null, "回来后不再是掉线状态");
  const forged = table.join({ id: b.id, token: "猜的" });
  check(forged.seat === null, "token 不对的人不能坐到别人的座位上");
  check(table.leave(forged.id).ok, "把冒名的人请走");

  // 托管
  check(table.act(b.id, { type: "auto", value: true }).ok, "可以托管");
  check(roomStatus(table.view(a.id), 1) === "auto", "别人应该看得到他在托管");
  check(!table.act(b.id, { type: "pass" }).ok, "托管时不该自己出牌");
  const before = table.game.players[1].hand.length;
  clock.advance(90000);
  check(table.game.players[1].hand.length !== before || table.game.phase !== "playing" || table.stage !== "playing", "托管时电脑替他出牌");
  check(table.act(b.id, { type: "auto", value: false }).ok, "可以取消托管");

  // 中途离开：座位交给电脑，原来等着的人在下一局坐上来
  const late = table.join({ name: "后来的人" });
  check(late.seat === null, "牌局已经开始，新来的人先等着");
  table.act(a.id, { type: "leave" });
  check(table.seats[0].kind === "bot", "离开的人的座位交给电脑");
  check(table.isHost(b.id), "房主走了，由下一个真人当房主");
  let guard = 0;
  while (table.stage === "playing" && guard++ < 20000) stepGame(table, clock, [b, late], 300);
  check(table.stage === "roundOver", `应该打到本局结束：${table.stage}`);
  table.act(b.id, { type: "ready" });
  check(table.stage === "playing" && table.seats[0].kind === "human" && table.seats[0].name === "后来的人", "下一局开始时，等着的人坐到电脑的座位上");
  check(table.seats[0].auto === false, "新坐下的人不在托管状态");

  // 结算时没人点准备：等够了时间自动发下一局
  guard = 0;
  while (table.stage === "playing" && guard++ < 20000) stepGame(table, clock, [b, table.seats[0]], 300);
  check(table.stage === "roundOver" || table.stage === "matchOver", "又打到一局结束");
  const hand = table.game.handNumber;
  clock.advance(T.READY_TIMEOUT + 2000, 500);
  check(table.stage === "playing" && table.game.handNumber === hand + 1, "结算等够了时间，应该自动发下一局");
}

sectionDone("掉线、回来、托管、离开");
console.log(failed ? `失败 ${failed} 项` : "全部通过");
process.exit(failed ? 1 : 0);
