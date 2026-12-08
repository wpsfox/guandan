/* App 内置的联机服务器（src/mac/Server.swift）测试。
   查的事情和 tests/server.js 一样——网页文件发得出来、入座、轮询、电脑自己出牌、
   坏请求被拒绝——只是服务器换成了 Swift 写的那个版本，行为必须一模一样。
   scripts/test-embedded-server.sh 会先把它编译好、跑起来，再调用这个文件。
   运行：node tests/embedded.js http://127.0.0.1:61013 */
"use strict";
const http = require("http");
const net = require("net");

const base = process.argv[2];
if (!base) {
  console.log("用法：node tests/embedded.js <服务器网址>");
  process.exit(2);
}

let failed = 0;
function check(condition, message) {
  if (!condition) {
    failed++;
    if (failed <= 12) console.log("  失败：" + message);
  }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const get = (url) => fetch(base + url);
const post = async (url, body) => {
  const response = await fetch(base + url, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await response.json();
  } catch (e) {}
  return { status: response.status, json, headers: response.headers };
};

async function main() {
  /* ---------- 1. 网页文件 ---------- */
  console.log("网页文件……");
  const index = await get("/");
  const html = await index.text();
  check(index.status === 200 && /<html/.test(html), "首页应该能打开");
  check(/text\/html/.test(index.headers.get("content-type") || ""), "首页的类型不对");
  check(index.headers.get("access-control-allow-origin") === "*", "网页是从本机文件里打开的，必须允许跨域");
  for (const file of ["js/engine.js", "js/ai.js", "js/hand.js", "js/hint.js", "js/net.js", "js/ui.js", "styles.css"]) {
    check(html.includes(file), `首页应该引用 ${file}`);
  }
  // 牌桌规则（table.js、host.js）服务器自己要用，也要能从网页目录里读到
  const tableSource = await get("/js/table.js");
  check(tableSource.status === 200 && /GDA?Table|class Table|function Table/.test(await tableSource.text()), "牌桌规则文件要能读到");
  const script = await get("/js/engine.js");
  check(script.status === 200 && /javascript/.test(script.headers.get("content-type") || ""), "脚本文件的类型不对");
  check(script.headers.get("cache-control") === "no-cache", "脚本文件不该长期缓存");
  check((await script.text()).includes("GDEngine"), "脚本内容不对");
  // 四套声音各 18 段，放在各自的文件夹里：都要能取到、类型都要对
  let voiceFiles = 0;
  let voiceWhole = 0;
  for (const set of ["v1", "v2", "v3", "v4"]) {
    for (const key of ["pair", "triple", "fullhouse", "straight", "pairseq", "steel", "bomb", "straightflush", "jokerbomb", "pass", "pass2", "pass3", "beat", "tribute", "return", "anti", "first", "doubledown"]) {
      const clip = await get(`/assets/voice/${set}/${key}-1.mp3`);
      if (clip.status === 200 && /audio\/mpeg/.test(clip.headers.get("content-type") || "")) voiceFiles++;
      if (Number(clip.headers.get("content-length")) > 1000) voiceWhole++;
    }
  }
  check(voiceFiles === 72, `四套声音 72 段都要能取到（现在是 ${voiceFiles} 段）`);
  check(voiceWhole === 72, `语音文件都应该是完整的（现在是 ${voiceWhole} 段）`);
  check((await get("/nope.js")).status === 404, "没有的文件应该回 404");
  const head = await new Promise((resolve, reject) => {
    const request = http.request({ host: "127.0.0.1", port: new URL(base).port, method: "HEAD", path: "/" }, (response) => {
      let size = 0;
      response.on("data", (chunk) => (size += chunk.length));
      response.on("end", () => resolve({ status: response.statusCode, size, headers: response.headers }));
    });
    request.on("error", reject);
    request.end();
  });
  check(head.status === 200 && head.size === 0 && Number(head.headers["content-length"]) > 100, "HEAD 应该只回请求头");
  for (const path of ["/../package.json", "/js/../../server/server.js", "/%2e%2e/Info.plist"]) {
    const raw = await new Promise((resolve, reject) => {
      http.get({ host: "127.0.0.1", port: new URL(base).port, path }, (response) => {
        let text = "";
        response.on("data", (chunk) => (text += chunk));
        response.on("end", () => resolve({ status: response.statusCode, text }));
      }).on("error", reject);
    });
    check(raw.status === 403 || raw.status === 404, `不该让人读到目录外面的文件：${path}（${raw.status}）`);
    check(!raw.text.includes("CFBundleIdentifier") && !raw.text.includes("startServer"), `目录外的内容泄露出去了：${path}`);
  }
  const preflight = await fetch(base + "/api/act", { method: "OPTIONS" });
  check(preflight.status === 204 && preflight.headers.get("access-control-allow-origin") === "*", "跨域预检应该通过");
  check((await fetch(base + "/", { method: "POST", body: "x" })).status === 405, "网页文件只支持 GET");

  /* ---------- 2. 入座、操作、轮询 ---------- */
  console.log("入座、操作、轮询……");
  const roomResponse = await get("/api/room");
  const room = (await roomResponse.json()).room;
  check(/^[2-9A-HJKMNP-Z]{4}$/.test(room.code), "房间号应该是 4 个不容易看错的字符：" + room.code);
  check(room.stage === "lobby", "一开始应该在大厅");
  check(roomResponse.headers.get("access-control-allow-origin") === "*", "接口也要允许跨域");
  check(Array.isArray(room.urls) && room.urls.every((url) => /^http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/$/.test(url)), "房间信息里要带局域网网址，大厅要显示给手机用：" + JSON.stringify(room.urls));

  const a = await post("/api/join", { name: "老张", avatar: 3 });
  if (!a.json || !a.json.joined) console.log("  入座返回：", a.status, JSON.stringify(a.json));
  check(a.status === 200 && a.json.joined.seat === 0 && a.json.joined.token.length >= 16, "第一个人坐 0 号位");
  check(a.json.view.me.isHost === true && a.json.view.me.name === "老张", "第一个人是房主，名字要对");
  check(a.json.view.game === undefined, "大厅里没有牌局数据");
  const b = await post("/api/join", { name: "小李", avatar: 5 });
  check(b.json.joined.seat === 1 && b.json.view.me.isHost === false, "第二个人坐 1 号位，不是房主");
  const idA = a.json.joined.id;
  const tokenA = a.json.joined.token;

  const poll = (who, since) => get(`/api/poll?id=${who.json.joined.id}&token=${who.json.joined.token}&since=${since}`);
  let result = await poll(a, 0);
  let body = await result.json();
  check(result.status === 200 && body.version >= a.json.view.version && body.view.me.name === "老张", "版本落后时轮询立刻返回最新数据");

  const started = Date.now();
  let settled = false;
  const held = poll(a, body.version).then(async (response) => {
    settled = true;
    return { status: response.status, body: await response.json() };
  });
  await sleep(300);
  check(settled === false, "没有新数据时轮询应该压着不回");
  const add = await post("/api/act", { id: idA, token: tokenA, action: { type: "addBot" } });
  check(add.status === 200 && add.json.ok === true, "房主加电脑");
  const pushed = await held;
  check(Date.now() - started < 1500, "牌桌一有变化，压着的轮询应该马上返回");
  check(pushed.body.version > body.version && pushed.body.view.room.seats[2].kind === "bot", "轮询带回的数据应该是最新的");

  // 没有新数据时，压够时间也要回一个不带数据的应答
  const waitStart = Date.now();
  result = await poll(b, pushed.body.version + 1000);
  body = await result.json();
  check(Date.now() - waitStart >= 300 && body.view === undefined, "压够时间应该回一个不带数据的应答");

  check((await post("/api/act", { id: idA, token: "错的", action: { type: "start" } })).status === 403, "token 不对应该被拒绝");
  check((await post("/api/act", { id: idA, token: tokenA, action: { type: "addBot" } })).status === 200, "再加一个电脑");
  check((await post("/api/act", { id: b.json.joined.id, token: b.json.joined.token, action: { type: "start" } })).status === 409, "不是房主不能开局");
  check((await post("/api/act", { id: idA, token: tokenA, action: { type: "start" } })).status === 200, "房主开局");
  const viewA = (await (await poll(a, 0)).json()).view;
  const viewB = (await (await poll(b, 0)).json()).view;
  check(viewA.game && viewA.game.players[0].hand.length === 27, "开局后能看到自己 27 张牌");
  check(viewB.game && viewB.game.players[0].hand.length === 27, "另一个人也看到自己 27 张牌");
  const idsA = new Set(viewA.game.players[0].hand.map((card) => card.id));
  check(viewB.game.players[0].hand.every((card) => !idsA.has(card.id)), "两个人手里的牌不该重复");
  check(!JSON.stringify(viewA).includes(viewB.game.players[0].hand[0].id), "一个人的数据里不该有另一个人手里的牌");
  check(JSON.stringify(viewA).length < 60000, "推给玩家的数据不该太大");

  // 电脑会自己出牌。这里的牌是服务器自己洗的，没法挑一副“电脑先出牌”的牌，
  // 所以让两个真人都托管：不管谁先出牌，整桌都能自己往前走。
  check((await post("/api/act", { id: idA, token: tokenA, action: { type: "auto", value: true } })).status === 200, "老张托管");
  check((await post("/api/act", { id: b.json.joined.id, token: b.json.joined.token, action: { type: "auto", value: true } })).status === 200, "小李托管");
  const before = (await (await poll(a, 0)).json()).version;
  let changed = false;
  for (let i = 0; i < 50 && !changed; i++) {
    await sleep(250);
    const now = await (await poll(a, 0)).json();
    changed = now.version > before && now.view.game.log.length > 0;
  }
  check(changed, "都托管后牌桌应该自己往前走（内置服务器要定时让牌桌往前走）");

  check((await post("/api/act", "x".repeat(40 * 1024))).status === 413, "太大的请求应该被拒绝");
  check((await post("/api/join", "{不是 json")).status === 400, "格式不对的请求应该回 400");
  check((await post("/api/nope", {})).status === 403, "没带身份访问接口，先被拒绝（403 seat-lost），和 Node 版一样");
  check((await post("/api/nope", { id: idA, token: tokenA })).status === 404, "带着正确身份访问没有的接口，应该回 404");

  /* ---------- 3. 连接的边角情况 ---------- */
  console.log("同一条连接连着用、压着的轮询被掐断……");
  // 浏览器会把连接留着反复用（keep-alive）。同一条连接上连着发四个请求，都要有回音。
  {
    const port = new URL(base).port;
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const one = (path) => new Promise((resolve, reject) => {
      const request = http.get({ host: "127.0.0.1", port, path, agent }, (response) => {
        let text = "";
        response.on("data", (chunk) => (text += chunk));
        response.on("end", () => resolve({ status: response.statusCode, text }));
      });
      request.setTimeout(3000, () => request.destroy(new Error("等不到回音：" + path)));
      request.on("error", reject);
    });
    for (let i = 0; i < 4; i++) {
      const reply = await one("/api/room");
      check(reply.status === 200 && JSON.parse(reply.text).room.code === room.code, `同一条连接上第 ${i + 1} 个请求应该有回音`);
    }
    // 请求都答完后连接会留在“空闲”列表里：加起来只有一条，说明四个请求复用的是同一条连接
    const kept = [...Object.values(agent.freeSockets), ...Object.values(agent.sockets)].reduce((sum, list) => sum + list.length, 0);
    check(kept === 1, `这四个请求应该走的是同一条连接（现在有 ${kept} 条）`);
    agent.destroy();
  }

  // 轮询压着的时候对方突然断开（手机锁屏、页面刷新）。服务器不能被卡住，也不能留下垃圾。
  {
    const latest = (await (await poll(a, 0)).json()).version;
    const port = Number(new URL(base).port);
    const socket = net.connect({ host: "127.0.0.1", port });
    await new Promise((resolve) => socket.once("connect", resolve));
    socket.write(`GET /api/poll?id=${idA}&token=${tokenA}&since=${latest + 5000} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`);
    await sleep(300);
    socket.destroy();
    await sleep(200);
    const alive = await poll(a, 0);
    check(alive.status === 200 && (await alive.json()).view.me.name === "老张", "有人压着轮询时断开，别人照常能问");
    const again = await get("/");
    check(again.status === 200, "断开之后网页文件照常发得出来");
  }

  /* ---------- 3b. 暂离 ---------- */
  console.log("暂离……");
  {
    // 前面小李托管了，先取消，不然状态一直显示“托管”
    check((await post("/api/act", { id: b.json.joined.id, token: b.json.joined.token, action: { type: "auto", value: false } })).status === 200, "小李取消托管");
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

  /* ---------- 4. 离开 ---------- */
  console.log("离开……");
  check((await post("/api/bye", { id: b.json.joined.id, token: b.json.joined.token })).status === 200, "可以说一声再走");
  const bye = await post("/api/bye", { id: b.json.joined.id, token: "猜的" });
  check(bye.status === 403, "token 不对的告别不该被当成这个玩家");

  console.log(failed ? `失败 ${failed} 项` : "全部通过");
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error("测试自己出错了：", error);
  process.exit(2);
});
