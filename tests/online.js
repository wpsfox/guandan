/* 联机核心（table.js）测试：不开网络，直接驱动一张牌桌。
   1. 入座、开局；每个人只看得到自己的牌，别人的牌只有张数
   2. 座位换算：坐在任何位置，自己都是“南家”，队友、级别都对得上
   3. 真人只靠“自己看到的数据”就能合法出牌，一直打到整场结束
   4. 掉线后电脑代打，回来后接着自己打；托管；中途离开；等下一局入座
   5. 没人在线时牌桌停下来等；很久没人回来，或者最后一个人走了，牌桌回到大厅
   6. 掉线判定的余量；锁屏、切到别的 App 算“暂离”，回来就恢复；电脑接手前多等几秒
   7. 牌局记录里写明每一手是不是压着别人出的
   8. 托管要跨局：一局打完不用自己点“继续下一局”；整场打完了不替人开新的一场
   运行：node tests/online.js */
"use strict";
const path = require("path");
const web = path.join(__dirname, "..", "src", "web", "js");
const E = require(path.join(web, "engine.js"));
const AI = require(path.join(web, "ai.js"));
const T = require(path.join(web, "table.js"));
const H = require(path.join(web, "host.js"));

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
      // 还贡是暗牌：第三个人的文字说明里也不能说出是什么牌
      if (!involved) {
        check(!String(shown.text).includes(E.cardLabel(line.card)), `${label}：还贡的文字说明把牌面告诉了第三方：${shown.text}`);
      }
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

/** 这些玩家一直在线，轮到他们会出牌（只用自己看到的数据）；时间走过 ms 毫秒。 */
function runFor(table, clock, players, ms, step = 500) {
  for (let t = 0; t < ms; t += step) stepGame(table, clock, players, Math.min(step, ms - t));
}

/** 这些玩家一直在线看着（一直在轮询），但什么都不做；时间走过 ms 毫秒。 */
function advanceWatching(table, clock, players, ms, step = 500) {
  for (let t = 0; t < ms; t += step) {
    for (const player of players) table.touch(player.id);
    clock.advance(Math.min(step, ms - t), Math.min(step, ms - t));
  }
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
  // 位置都被电脑占着：新来的人直接顶掉一个电脑坐下（人比电脑优先）
  const full = table.join({ name: "晚来的" });
  check(full.ok && full.seat === 2, "位置被电脑占着时，新来的人应该顶掉一个电脑坐下：" + JSON.stringify(full));
  check(table.seats[2].kind === "human" && table.seats[2].name === "晚来的", "坐下的是真人，不是电脑");
  check(table.seats[3].kind === "bot", "另一个电脑先留着");
  const fifth = table.join({ name: "第五个" });
  check(fifth.ok && fifth.seat === 3 && table.seats[3].kind === "human", "再来一个人，把最后一个电脑也顶掉");
  // 四个位置都是真人：再来的人只能等
  const extra = table.join({ name: "更晚的" });
  check(extra.ok && extra.seat === null, "四个座位都是真人，还没开局的人先等着：" + JSON.stringify(extra));
  check(table.view(extra.id).room.waiting.length === 1 && table.view(extra.id).room.waiting[0].name === "更晚的", "房间信息里应该列出等着的人");
  check(!table.addBot().ok, "真人站着等的时候，更不能加电脑");
  check(table.act(a.id, { type: "config", difficulty: "challenge" }).ok && table.difficulty === "challenge", "房主改难度");
  check(table.act(a.id, { type: "config", difficulty: "nonsense" }).ok === false, "没有这个难度不能设");

  const versionBefore = table.version;
  const start = table.act(a.id, { type: "start" });
  check(start.ok, "开局：" + start.error);
  check(table.version > versionBefore, "开局以后版本号要加一，不然等着的客户端不知道牌局开始了");
  const view = table.view(a.id);
  check(view.version === table.version, "玩家拿到的数据要带着最新的版本号");
  check(table.stage === "playing" && table.game.handNumber === 1, "开局后应该在第 1 局");
  check(table.seats.every((seat) => seat.kind === "human"), "四个真人一桌");
  check(table.view(extra.id).game === undefined && table.view(extra.id).room.started, "等着的人看得到牌桌开始了，但看不到牌局数据");
  for (const player of [a, b, full, fifth]) checkView(table, table.seatOf(player.id), "开局后 " + table.seatOf(player.id).name);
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

  // 真人不来消息了：过一阵算掉线
  clock.advance(T.DEAD_MS + 500);
  check(table.seatOf(b.id).connected === false, "久没消息的人应该算掉线");
  check(roomStatus(table.view(a.id), 1) === "offline", "别人应该看得到他掉线了");

  // 一个人都没有（手机都锁屏了、页面都关了）：牌桌停下来等，不能让电脑自己跟自己打
  const frozenAt = table.game.actionSeq;
  const handAtFreeze = table.game.handNumber;
  clock.advance(120000);
  check(table.game.actionSeq === frozenAt && table.stage === "playing" && table.game.handNumber === handAtFreeze, "没人在线时牌桌应该停下来等");

  // 看他自己名下的记录有没有变多：变多了说明电脑确实替他出过牌。
  // 甲一直在线（只是看着），乙掉线：轮到乙时电脑代打。
  // 注意：掉线的人只要发来任何消息，就算重新上线，所以不能替他发请求。
  const movesOf = (seatIndex) => table.game.log.filter((entry) => entry.seat === seatIndex).length;
  const movesBefore = movesOf(1);
  runFor(table, clock, [a], 60000);
  check(table.seatOf(b.id).connected === false, "乙一直没来消息，一直是掉线状态");
  check(table.game.actionSeq > frozenAt || table.stage !== "playing", "有人在线后，牌桌接着往下打");
  check(movesOf(1) > movesBefore, "掉线的人轮到时应该由电脑出牌");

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
  const movesBeforeAuto = movesOf(1);
  runFor(table, clock, [a], 90000);
  check(movesOf(1) > movesBeforeAuto, "托管时电脑替他出牌");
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

  // 结算时有人在线但没人点准备：等够了时间自动发下一局
  guard = 0;
  while (table.stage === "playing" && guard++ < 20000) stepGame(table, clock, [b, table.seats[0]], 300);
  check(table.stage === "roundOver" || table.stage === "matchOver", "又打到一局结束");
  const hand = table.game.handNumber;
  const match = table.matchId;
  advanceWatching(table, clock, [b], T.READY_TIMEOUT - 3000);
  check(table.stage !== "playing" || (table.game.handNumber === hand && table.matchId === match), "还没等够时间，不该自动发下一局");
  advanceWatching(table, clock, [b], T.READY_TIMEOUT + 6000);
  check(table.stage === "playing" && (table.game.handNumber === hand + 1 || table.matchId !== match), "结算等够了时间，应该自动发下一局");

  // 结算时一个人都没有：停下来等。回来以后重新给足 45 秒，不一回来就跳过结算画面
  while (table.stage === "playing" && guard++ < 40000) stepGame(table, clock, [b, table.seats[0]], 300);
  check(table.stage === "roundOver" || table.stage === "matchOver", "再打到一局结束");
  const handEmpty = table.game.handNumber;
  const matchEmpty = table.matchId;
  const stageEmpty = table.stage;
  advanceWatching(table, clock, [], T.READY_TIMEOUT + T.DEAD_MS + 20000);
  check(table.stage === stageEmpty && table.game.handNumber === handEmpty, "没人在线时，结算画面应该停着不动");
  table.touch(b.id);
  clock.advance(2000);
  check(table.stage === stageEmpty && table.game.handNumber === handEmpty, "有人回来的头两秒不该马上跳走");
  advanceWatching(table, clock, [b], T.READY_TIMEOUT + 6000);
  check(
    table.stage === "playing" && (table.game.handNumber === handEmpty + 1 || table.matchId !== matchEmpty),
    "回来以后等够了时间才发下一局"
  );
}

sectionDone("掉线、回来、托管、离开");

/* ---------- 5. 散场：很久没人回来，或者最后一个人走了 ---------- */
console.log("散场……");
{
  // 一个真人加三个电脑：最后这个真人从菜单里离开，牌桌应该直接回到大厅
  const { table, clock } = newTable(31);
  const a = table.join({ name: "甲" });
  table.act(a.id, { type: "start" });
  check(table.stage === "playing" && table.seats.filter((seat) => seat.kind === "bot").length === 3, "开局时空位由电脑补上");
  table.act(a.id, { type: "leave" });
  check(table.stage === "lobby" && table.game === null, "最后一个真人走了，牌桌回到大厅");
  check(table.seats.every((seat) => seat.kind === null), "回到大厅后电脑让出位置");
  const b = table.join({ name: "乙" });
  check(b.seat === 0 && table.isHost(b.id), "新来的人坐得下，并且是房主");
  table.act(b.id, { type: "addBot" });
  check(table.act(b.id, { type: "start" }).ok, "一个真人加电脑也能开局");
  table.act(b.id, { type: "leave" });
  check(table.stage === "lobby", "这一个真人也走了，同样回大厅，不让电脑空转");

  // 所有人都不在线超过一小时：这一场算散了
  const { table: t2, clock: c2 } = newTable(32);
  const c = t2.join({ name: "丙", avatar: 4 });
  const d = t2.join({ name: "丁", avatar: 6 });
  t2.act(c.id, { type: "start" });
  check(t2.stage === "playing", "两个人加两个电脑开局");
  c2.advance(T.DEAD_MS + 1000);
  const seqBefore = t2.game.actionSeq;
  c2.advance(50 * 60 * 1000, 5000);
  check(t2.stage === "playing" && t2.game.actionSeq === seqBefore, "五十分钟没人回来：牌局还留着，停在原处等");
  c2.advance(11 * 60 * 1000, 5000);
  check(t2.stage === "lobby" && t2.game === null, "超过一小时没人回来：这一场散了，回到大厅");
  check(t2.seats.filter((seat) => seat.kind === "human").length === 2 && t2.seats.every((seat) => seat.kind !== "bot"), "电脑让出位置，真人的座位和名字都留着");
  check(t2.seats[0].name === "丙" && t2.seats[1].name === "丁", "座位上还是原来的名字");
  const again = t2.join({ id: d.id, token: d.token });
  check(again.ok && again.seat === 1 && again.resumed, "原来的人回来，还坐原来的座位");
  const fresh = t2.join({ name: "新来的" });
  check(fresh.ok && fresh.seat === 2, "散场以后新来的人有空位坐");
}

sectionDone("散场");

// App 重启后旧局暂停，旧房主不在场，本机也可能没有原来的入座凭据。
{
  const table = new T.Table();
  const a = table.join({ name: "房主" });
  const b = table.join({ name: "家人" });
  table.start();
  let saved = table.snapshot();
  const host = H.createHost({ snapshot: saved, ownerKey: "local-only", onSave: (state) => { saved = state; } });
  const post = (path, body) => host.handle("POST", "/api/" + path, body);
  const old = { code: table.code, matchId: table.matchId };
  const waiting = post("join", { name: "等座" }).body.joined;
  check(waiting.seat === null && host.table.paused, "恢复后确实只能等座");
  check(post("regroup", { ...old, ...b }).status === 403, "普通玩家不能解散");
  check(post("regroup", { ...old, ownerKey: "wrong" }).status === 403, "开房凭据必须匹配");
  check(post("regroup", { ...old, ...a, matchId: 0 }).status === 409, "不能解散别的场次");
  check(post("regroup", { ...old, ownerKey: "local-only" }).status === 200, "本机未入座也能重新组局");
  check(saved === null && !host.table.paused && !host.table.game, "旧牌局和存档一起清空");
  check(host.table.seats.every((s) => !s.kind) && !host.table.waiting.length, "清空旧座位和候补");
  check(host.table.code !== old.code && host.poll(a).status === 403, "新房间不接受旧座位");
  check(post("join", { ...a, resumeOnly: true }).status === 400, "旧身份不能自动占用新座位");
  check(post("join", { ...old, ...waiting }).status === 400, "延迟到达的旧入座请求不占新房间");
  const fresh = post("join", { name: "新房主" }).body.joined;
  check(post("act", { ...fresh, action: { type: "start" } }).status === 200, "可重新开局");
  check(post("regroup", { ...old, ownerKey: "local-only" }).status === 409, "旧确认不会解散新局");
  check(post("regroup", { ...fresh, code: saved.code, matchId: saved.matchId }).status === 200, "房主也可重新组局");
}
{
  const table = new T.Table();
  const a = table.join();
  table.start();
  const b = table.join();
  table.act(a.id, { type: "pause", value: true });
  table.leave(a.id);
  check(table.stage === "lobby" && table.isHost(b.id), "最后一位真人离开暂停牌局，候补可以立即组局");
}
sectionDone("旧局重新组局");

/* ---------- 作弊码和手柄支持已经全部移除 ---------- */
console.log("作弊码和手柄支持已经移除……");
{
  check(typeof E.boostOpeningHand === "undefined", "规则引擎不再提供作弊发牌");
  const table = new T.Table({ rng: mulberry32(20261215) });
  check(!("cheatSeats" in table), "牌桌不再保存作弊码");
  const a = table.join({ name: "甲" });
  const rejected = table.act(a.id, { type: "cheat", code: "7777" });
  check(rejected.ok === false, "服务器不再接受作弊码操作");
  const started = table.act(a.id, { type: "start" });
  check(started.ok === true, "移除作弊码后仍能正常开局");
  check(!("controllerSlots" in table.game.options), "规则引擎不再保存手柄槽位");
  check(table.game.players.every((player) => !("controllerSlot" in player)), "玩家不再绑手柄槽位");
  check(table.game.players.every((player) => player.hand.length === 27), "四家仍然各 27 张");
}
sectionDone("作弊码和手柄支持已经移除");

/* ---------- 6. 掉线判定的余量；暂离；电脑接手前多等几秒 ---------- */
console.log("掉线的余量、暂离……");
{
  // 客户端最多 8 秒问一次，14 秒没回音就重新问。所以十几秒没消息不该被当成掉线。
  const { table, clock } = newTable(91);
  const a = table.join({ name: "甲" });
  const b = table.join({ name: "乙" });
  table.addBot();
  table.addBot();
  table.act(a.id, { type: "start" });
  check(T.DEAD_MS >= 18000, "掉线判定至少要留 18 秒，不然信号差一点就误判");
  advanceWatching(table, clock, [a], T.DEAD_MS - 4000);
  check(table.seatOf(b.id).connected === true, `${(T.DEAD_MS - 4000) / 1000} 秒没消息，不该算掉线`);
  advanceWatching(table, clock, [a], 5000);
  check(table.seatOf(b.id).connected === false, "真的很久没消息才算掉线");
  check(roomStatus(table.view(a.id), 1) === "offline", "没有退到后台的人，写的是“掉线”");
  table.touch(b.id);
  clock.advance(300);
  check(table.seatOf(b.id).connected === true, "一来消息就算回来了");
}

{
  const { table, clock } = newTable(92);
  const a = table.join({ name: "甲" });
  const b = table.join({ name: "乙" });
  table.addBot();
  table.addBot();
  table.act(a.id, { type: "start" });
  const host = H.createHost({ table });

  // 乙锁屏了：页面退到后台，马上告诉服务器
  const away = host.handle("POST", "/api/away", { id: b.id, token: b.token });
  check(away.status === 200 && away.body.ok, "可以说一声“我暂离了”");
  check(host.handle("POST", "/api/away", { id: b.id, token: "猜的" }).status === 403, "token 不对不能替别人说");
  check(table.seatOf(b.id).connected === true, "刚退到后台，还算是连着的（也许只是误触）");
  advanceWatching(table, clock, [a], T.AWAY_GRACE + 700);
  check(table.seatOf(b.id).connected === false, "退到后台超过几秒，就算暂离");
  check(roomStatus(table.view(a.id), 1) === "away", "别人看到的应该是“暂离”，不是“掉线”");

  // 电脑上的后台标签页照样在轮询：不能因为还有消息就当他回来了
  const idle = host.poll({ id: b.id, token: b.token, since: table.version });
  check(idle.wait === true, "后台标签页的轮询照样被压着");
  clock.advance(400);
  check(table.seatOf(b.id).connected === false, "光有轮询、人没回来看：还是暂离");

  // 回到前台：第一个请求带上 back
  const back = host.poll({ id: b.id, token: b.token, since: table.version, back: "1" });
  check(back.wait === true, "没有新数据时，带 back 的轮询也被压着");
  clock.advance(300);
  check(table.seatOf(b.id).connected === true, "页面回到前台后马上恢复");
  check(roomStatus(table.view(a.id), 1) === null, "别人看到他回来了");
  check(host.handle("POST", "/api/act", { id: b.id, token: b.token, back: 1, action: { type: "ready" } }).status !== 403, "操作请求里带 back 也认");
}

{
  // 轮到一个人时他锁屏了：电脑要接手，但多等几秒，别一掉线就抢着替他出牌
  // （第一局谁先出是随机的，所以四个人都是真人，轮到谁就让谁“锁屏”）
  const { table, clock } = newTable(94);
  const players = ["甲", "乙", "丙", "丁"].map((name) => table.join({ name }));
  table.act(players[0].id, { type: "start" });
  const leader = table.game.turn;
  const who = players[leader];
  const watchers = players.filter((player) => player !== who);
  const moves = () => table.game.log.filter((entry) => entry.seat === leader).length;
  table.away(who.id);
  advanceWatching(table, clock, watchers, T.AWAY_GRACE + 2600);
  check(moves() === 0, "刚暂离几秒，电脑先别替他出牌");
  advanceWatching(table, clock, watchers, 4000);
  check(moves() > 0, "等了几秒还没回来，电脑才接手");

  // 托管的人是明确说了“让电脑替我打”的：不用等这么久
  const { table: t2, clock: c2 } = newTable(95);
  const c = t2.join({ name: "丙" });
  t2.addBot();
  t2.addBot();
  t2.addBot();
  t2.act(c.id, { type: "start" });
  if (t2.game.turn === 0) {
    const movesC = () => t2.game.log.filter((entry) => entry.seat === 0).length;
    t2.act(c.id, { type: "auto", value: true });
    c2.advance(3200, 100);
    check(movesC() > 0, "托管的人，电脑很快就接手");
  }
}

{
  // 大厅里锁屏：座位不受影响
  const { table, clock } = newTable(93);
  const a = table.join({ name: "丙" });
  table.away(a.id);
  clock.advance(T.DEAD_MS + 1000);
  check(table.seats[0].kind === "human" && table.seats[0].id === a.id, "在大厅里锁屏再久，座位也还在");
}

sectionDone("掉线的余量、暂离");

/* ---------- 7. 牌局记录里写明是不是“压着别人出的” ---------- */
console.log("牌局记录……");
{
  // 牌局记录：领出不算“压着别人”，接着别人的牌出才算
  const { table, clock } = newTable(98);
  const a = table.join({ name: "甲" });
  table.addBot();
  table.addBot();
  table.addBot();
  table.act(a.id, { type: "start" });
  const realPlay = E.Game.prototype.play;
  const expected = new WeakMap(); // 出出去的这一手 → 按规则该不该算“压着别人”
  E.Game.prototype.play = function (seat, cards) {
    const before = this.trick && this.trick.lastPlay ? this.trick.lastPlayer : null;
    const result = realPlay.call(this, seat, cards);
    if (result.ok && result.play) expected.set(result.play, before !== null && before !== seat);
    return result;
  };
  try {
    runFor(table, clock, [a], 60000);
  } finally {
    E.Game.prototype.play = realPlay;
  }
  const plays = table.game.log.filter((entry) => entry.kind === "play");
  const wrong = plays.filter((entry) => expected.get(entry.play) !== entry.beat).length;
  const beats = plays.filter((entry) => entry.beat).length;
  check(plays.length > 15 && wrong === 0, `每一手都写明了是不是压着别人出的：共 ${plays.length} 手，不对 ${wrong} 手`);
  check(beats > 5 && beats < plays.length, `大部分是压着别人出的，领出只占少数：压过 ${beats} 手`);
  const sent = table.view(a.id).game.log.filter((entry) => entry.kind === "play");
  check(sent.length > 0 && sent.every((entry) => typeof entry.beat === "boolean"), "推给玩家的记录里也带着这个标记");
}

sectionDone("牌局记录");

/* ---------- 8. 托管跨局 ---------- */
console.log("托管跨局……");
{
  const { table, clock } = newTable(77);
  const a = table.join({ name: "甲" });
  const b = table.join({ name: "乙" });
  table.addBot();
  table.addBot();
  table.act(a.id, { type: "start" });
  check(table.act(a.id, { type: "auto", value: true }).ok, "甲托管");
  let guard = 0;
  while (table.stage === "playing" && guard++ < 20000) stepGame(table, clock, [a, b], 300);
  check(table.stage === "roundOver", `打到本局结束：${table.stage}`);
  const hand = table.game.handNumber;

  // 乙没托管也没点准备：甲一个人托管、结算停够了时间，也不能越过乙
  advanceWatching(table, clock, [a, b], T.AUTO_SETTLE + 2000);
  check(table.stage === "roundOver" && table.game.handNumber === hand, "还有人没准备，不能发下一局");
  let ready = table.view(b.id).room.ready;
  check(ready.seats.includes(0) && ready.done === 1 && ready.needed === 2, "托管的人在别人看到的数据里算“已准备”");
  check(table.view(a.id).me.auto === true, "自己看得到在托管");

  // 结算时取消托管：就变回要自己点“继续下一局”
  table.act(a.id, { type: "auto", value: false });
  ready = table.view(b.id).room.ready;
  check(!ready.seats.includes(0) && ready.done === 0, "取消托管以后不算已准备");
  table.act(a.id, { type: "auto", value: true });

  // 乙也点托管：两个人都托管，马上发下一局（结算已经停够了时间）
  table.act(b.id, { type: "auto", value: true });
  advanceWatching(table, clock, [a, b], 1500);
  check(table.stage === "playing" && table.game.handNumber === hand + 1, "都托管了：不用任何人点，自动进入下一局");
  check(table.seatOf(a.id).auto === true && table.seatOf(b.id).auto === true, "托管状态带进了下一局");

  // 这一局打完谁都不点：结算停够一会儿就自动再发下一局（两个人都托管，只在线看着）
  guard = 0;
  while (table.stage === "playing" && guard++ < 20000) advanceWatching(table, clock, [a, b], 300, 300);
  check(table.stage === "roundOver", `又打到一局结束：${table.stage}`);
  advanceWatching(table, clock, [a, b], T.AUTO_SETTLE - 800);
  check(table.stage === "roundOver", "结算画面至少停一会儿，让人看清这一局的结果");
  advanceWatching(table, clock, [a, b], 2000);
  check(table.stage === "playing" && table.game.handNumber === hand + 2, "都托管：停够时间自动发下一局");

  // 一直托管打到整场结束：不能替人开新的一场，要有人点“再来一场”
  const match = table.matchId;
  guard = 0;
  while (table.stage !== "matchOver" && guard++ < 200000) advanceWatching(table, clock, [a, b], 300, 300);
  check(table.stage === "matchOver", `托管着一直打，应该打到整场结束：${table.stage}（第 ${guard} 步）`);
  advanceWatching(table, clock, [a, b], T.AUTO_SETTLE + 3000);
  check(table.stage === "matchOver" && table.matchId === match, "整场打完不替人开新的一场");
  table.act(a.id, { type: "ready" });
  advanceWatching(table, clock, [a, b], 1500);
  check(table.stage === "matchOver" && table.matchId === match, "一个人点了还不够，另一个人托管也不算");
  table.act(b.id, { type: "ready" });
  advanceWatching(table, clock, [a, b], 1500);
  check(table.stage === "playing" && table.matchId !== match, "两个人都点了才开新的一场");
  check(table.seatOf(a.id).auto === true && table.seatOf(b.id).auto === true, "新的一场接着托管");
}

sectionDone("托管跨局");
console.log(failed ? `失败 ${failed} 项` : "全部通过");
process.exit(failed ? 1 : 0);
