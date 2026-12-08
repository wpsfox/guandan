/* 联机服务器（server/server.js）测试：真的把服务器开起来，用 HTTP 访问。
   1. 网页文件发得出来，类型对，读不到目录外的文件
   2. 入座、操作、轮询：有新数据时轮询立刻返回，没有时压着不回
   3. token 不对会被拒绝；请求太大会被拒绝
   运行：node tests/server.js */
"use strict";
const path = require("path");
const http = require("http");
const { startServer } = require(path.join(__dirname, "..", "server", "server.js"));
const T = require(path.join(__dirname, "..", "src", "web", "js", "table.js"));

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

/** 找一副“两个真人 + 两个电脑、电脑先出牌”的牌：这样真人不动，牌局也能往前走。 */
function seedWhereBotLeads() {
  for (let seed = 1; seed < 2000; seed++) {
    const table = new T.Table({ rng: mulberry32(seed) });
    table.join({ name: "a" });
    table.join({ name: "b" });
    table.addBot();
    table.addBot();
    table.act(table.seats[0].id, { type: "start" });
    if (table.game && table.game.turn >= 2) return seed;
  }
  return 1;
}

let failed = 0;
function check(condition, message) {
  if (!condition) {
    failed++;
    if (failed <= 10) console.log("  失败：" + message);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const server = await startServer({ port: 0, pollWait: 400, tries: 0, table: new T.Table({ rng: mulberry32(seedWhereBotLeads()) }) });
  const base = `http://127.0.0.1:${server.port}`;
  const get = (url) => fetch(base + url);
  const post = async (url, body) => {
    const response = await fetch(base + url, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    return { status: response.status, json: await response.json() };
  };

  /* ---------- 1. 网页文件 ---------- */
  console.log("网页文件……");
  const index = await get("/");
  const html = await index.text();
  check(index.status === 200 && /<html/.test(html), "首页应该能打开");
  check(/text\/html/.test(index.headers.get("content-type")), "首页的类型不对");
  for (const file of ["/js/engine.js", "/js/ai.js", "/js/hand.js", "/js/hint.js", "/js/net.js", "/js/ui.js", "/styles.css", "/assets/joker-big.png"]) {
    check(html.includes(file.slice(1)) || file.includes("voice") || file.includes("joker"), `首页应该引用 ${file}`);
  }
  const script = await get("/js/engine.js");
  check(script.status === 200 && /javascript/.test(script.headers.get("content-type")), "脚本文件的类型不对");
  check(script.headers.get("cache-control") === "no-cache", "脚本文件不该长期缓存，否则更新后手机上还是旧的");
  // 四套声音各 18 段，放在各自的文件夹里：都要能取到、类型都要对
  let voiceFiles = 0;
  for (const set of ["v1", "v2", "v3", "v4"]) {
    for (const key of ["pair", "triple", "fullhouse", "straight", "pairseq", "steel", "bomb", "straightflush", "jokerbomb", "pass", "pass2", "pass3", "beat", "tribute", "return", "anti", "first", "doubledown"]) {
      const clip = await get(`/assets/voice/${set}/${key}-1.mp3`);
      if (clip.status === 200 && /audio\/mpeg/.test(clip.headers.get("content-type") || "")) voiceFiles++;
    }
  }
  check(voiceFiles === 72, `四套声音 72 段都要能取到（现在是 ${voiceFiles} 段）`);
  check((await get("/nope.js")).status === 404, "没有的文件应该回 404");
  const raw = await new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: server.port, path: "/../package.json" }, resolve).on("error", reject);
  });
  let rawText = "";
  raw.on("data", (chunk) => (rawText += chunk));
  await new Promise((resolve) => raw.on("end", resolve));
  check(raw.statusCode === 403 || raw.statusCode === 404, "不该让人读到目录外面的文件");
  const preflight = await fetch(base + "/api/act", { method: "OPTIONS" });
  check(preflight.status === 204 && preflight.headers.get("access-control-allow-origin") === "*", "跨域预检应该通过");

  /* ---------- 2. 入座、操作、轮询 ---------- */
  console.log("入座、操作、轮询……");
  const room = await (await get("/api/room")).json();
  check(/^[2-9A-HJKMNP-Z]{4}$/.test(room.room.code), "房间号应该是 4 个不容易看错的字符：" + room.room.code);
  check(room.room.stage === "lobby", "一开始应该在大厅");

  const a = await post("/api/join", { name: "老张", avatar: 3 });
  if (!a.json || !a.json.joined) console.log("  入座返回：", a.status, JSON.stringify(a.json));
  check(a.status === 200 && a.json.joined.seat === 0 && a.json.joined.token.length >= 16, "第一个人坐 0 号位");
  check(a.json.view.me.isHost === true, "第一个人是房主");
  check(a.json.view.game === undefined, "大厅里没有牌局数据");
  const b = await post("/api/join", { name: "小李", avatar: 5 });
  check(b.json.joined.seat === 1 && b.json.view.me.isHost === false, "第二个人坐 1 号位，不是房主");
  const tokenA = a.json.joined.token;
  const idA = a.json.joined.id;

  const poll = (who, since) => get(`/api/poll?id=${who.json.joined.id}&token=${who.json.joined.token}&since=${since}`);
  let result = await poll(a, 0);
  let body = await result.json();
  check(result.status === 200 && body.version >= a.json.view.version && body.view.me.name === "老张", "版本落后时轮询立刻返回最新数据");
  if (!(result.status === 200 && body.version >= a.json.view.version && body.view.me.name === "老张")) console.log("   实际：", result.status, JSON.stringify(body).slice(0, 200));

  const started = Date.now();
  const held = poll(a, body.version).then(async (response) => ({ status: response.status, body: await response.json() }));
  await sleep(250);
  let settled = false;
  held.then(() => (settled = true));
  await sleep(50);
  check(settled === false, "没有新数据时轮询应该压着不回");

  const add = await post("/api/act", { id: idA, token: tokenA, action: { type: "addBot" } });
  check(add.status === 200 && add.json.ok === true, "房主加电脑");
  const pushed = await held;
  check(Date.now() - started < 1500, "牌桌一有变化，压着的轮询应该马上返回");
  check(pushed.status === 200 && pushed.body.version > body.version && pushed.body.view && pushed.body.view.room.seats[2].kind === "bot", "轮询带回的数据应该是最新的");
  if (!(pushed.body.version > body.version && pushed.body.view && pushed.body.view.room.seats[2].kind === "bot")) console.log("   实际：", JSON.stringify(pushed).slice(0, 300));

  // 没有新数据时，压够时间也要回一个空的，好让客户端接着轮询
  const waitStart = Date.now();
  result = await poll(b, pushed.body.version + 1000);
  body = await result.json();
  check(Date.now() - waitStart >= 300 && body.view === undefined, "压够时间应该回一个不带数据的应答");

  check((await post("/api/act", { id: idA, token: "错的", action: { type: "start" } })).status === 403, "token 不对应该被拒绝");
  check((await post("/api/act", { id: idA, token: tokenA, action: { type: "addBot" } })).status === 200, "再加一个电脑");
  check((await post("/api/act", { id: b.json.joined.id, token: b.json.joined.token, action: { type: "start" } })).status === 409, "不是房主不能开局");
  const start = await post("/api/act", { id: idA, token: tokenA, action: { type: "start" } });
  check(start.status === 200 && start.json.ok === true, "房主开局");
  const viewA = (await (await poll(a, 0)).json()).view;
  const viewB = (await (await poll(b, 0)).json()).view;
  check(viewA.game && viewA.game.players[0].hand.length === 27, "开局后能看到自己 27 张牌");
  check(viewB.game && viewB.game.players[0].hand.length === 27, "另一个人也看到自己 27 张牌");
  const idsA = new Set(viewA.game.players[0].hand.map((card) => card.id));
  check(viewB.game.players[0].hand.every((card) => !idsA.has(card.id)), "两个人手里的牌不该重复");
  check(!JSON.stringify(viewA).includes(viewB.game.players[0].hand[0].id), "一个人的数据里不该有另一个人手里的牌");
  check(JSON.stringify(viewA).length < 60000, "推给玩家的数据不该太大");

  // 电脑会自己出牌：等一会儿，牌桌的状态应该变了
  const before = (await (await poll(a, 0)).json()).version;
  let changed = false;
  for (let i = 0; i < 40 && !changed; i++) {
    await sleep(250);
    const now = await (await poll(a, 0)).json();
    changed = now.version > before && now.view.game.log.length > 0;
  }
  check(changed, "电脑应该在没有人操作的情况下自己出牌");

  const big = await post("/api/act", "x".repeat(40 * 1024));
  check(big.status === 413, "太大的请求应该被拒绝");
  const malformed = await post("/api/join", "{不是 json");
  check(malformed.status === 400, "格式不对的请求应该回 400");

  /* ---------- 2b. 暂离 ---------- */
  console.log("暂离……");
  {
    const ID = b.json.joined.id;
    const TOKEN = b.json.joined.token;
    const SEAT = 1;
    const AWAY_WAIT = 5700;

  // 暂离：手机锁屏、切到别的 App 时，页面会说一声；过几秒按暂离处理；回到前台后的第一个请求带着 back
  check((await post("/api/away", { id: ID, token: TOKEN, back: undefined })).status === 200, "可以说一声“我暂离了”");
  check((await post("/api/away", { id: ID, token: "猜的" })).status === 403, "token 不对不能替别人说暂离");
  await sleep(AWAY_WAIT);
  let seatsNow = (await (await get("/api/room")).json()).room.seats;
  check(seatsNow[SEAT].status === "away", "退到后台几秒后，别人看到的应该是“暂离”：" + seatsNow[SEAT].status);
  const stateBack = await get(`/api/state?id=${ID}&token=${TOKEN}&back=1`);
  check(stateBack.status === 200, "回到前台后能取到最新数据");
  await sleep(600);
  seatsNow = (await (await get("/api/room")).json()).room.seats;
  check(seatsNow[SEAT].status === null, "带着“我回来了”的请求一到，就不再是暂离：" + seatsNow[SEAT].status);
  }

  /* ---------- 3. 离开 ---------- */
  console.log("离开……");
  // 用一个可以拨动的时钟：大厅里页面关掉以后座位要留几秒，测试里不想真等
  let fakeNow = 1000000;
  const again = await startServer({ port: 0, pollWait: 400, tries: 0, table: new T.Table({ now: () => fakeNow }) });
  const base2 = `http://127.0.0.1:${again.port}`;
  const roomNow = async () => (await (await fetch(base2 + "/api/room")).json()).room;
  const first = await (await fetch(base2 + "/api/join", { method: "POST", body: JSON.stringify({ name: "一个人" }) })).json();
  check(first.joined.seat === 0, "新房间里第一个人坐 0 号位");
  const roomInfo = await (await fetch(base2 + "/api/room")).json();
  check(roomInfo.room.seats[0].name === "一个人" && roomInfo.room.seats[1].kind === null, "房间信息里能看到谁坐在哪");
  const sayBye = () =>
    fetch(base2 + "/api/bye", { method: "POST", body: JSON.stringify({ id: first.joined.id, token: first.joined.token }) });
  check((await sayBye()).status === 200, "可以离开");
  check((await roomNow()).seats[0].kind === "human", "大厅里页面刚关掉时，座位先留几秒（刷新页面要一两秒）");
  // 刷新页面回来了：还是原来的座位
  const refreshed = await (await fetch(base2 + "/api/join", { method: "POST", body: JSON.stringify({ id: first.joined.id, token: first.joined.token }) })).json();
  check(refreshed.joined.seat === 0 && refreshed.joined.resumed === true, "刷新页面回来的人坐回原来的座位");
  // 真的走了：过几秒座位才空出来
  fakeNow += 3000;
  await sayBye();
  fakeNow += 3000;
  await sleep(350);
  check((await roomNow()).seats[0].kind === "human", "才过了三秒，座位还留着");
  fakeNow += 3000;
  await sleep(350);
  check((await roomNow()).seats[0].kind === null, "关掉页面超过几秒没回来，座位空出来");
  const lost = await fetch(`${base2}/api/poll?id=${first.joined.id}&token=${first.joined.token}&since=0`);
  check(lost.status === 403, "座位让出去以后，原来的 token 不能再用");
  const back = await (await fetch(base2 + "/api/join", { method: "POST", body: JSON.stringify({ id: first.joined.id, token: first.joined.token }) })).json();
  check(back.joined.resumed === false && back.joined.seat === 0, "离开后再来算新人，有空位就坐下");
  again.close();
  server.close();
  await sleep(100);

  console.log(failed ? `失败 ${failed} 项` : "全部通过");
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error("测试自己出错了：", error);
  process.exit(2);
});
