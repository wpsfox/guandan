/* 联机连接层（net.js）测试：不开真网络，用“假的网络”模拟各种糟糕情况。
   1. 正常：问一次、压着、拿到新数据、马上问下一轮
   2. 回音丢了：看门狗到点就放弃这一问，马上重新问，不惊动界面
   3. 服务器不理：隔一阵才提示“连接中断”，重试的间隔一次比一次长，恢复后记下断了多久
   4. 点“出牌”时请求丢了：补发一次；服务器说“还没轮到你”就是上一次已经成了
   5. 回到前台：不等旧的那一问，带着“我回来了”重新问
   6. 退到后台：说一声“我暂离了”
   7. 座位没了：告诉界面，不再问
   8. 服务器换了端口：到别的端口上找得到
   9. 离开房间：不再问
  10. 在线版（https 的网页）里输入 http 的房间网址：把页面搬到房主的网页上
   运行：node tests/net.js */
"use strict";
const path = require("path");

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}
globalThis.localStorage = memoryStorage();
globalThis.sessionStorage = memoryStorage();
require(path.join(__dirname, "..", "src", "web", "js", "net.js")); // net.js 把自己挂在 globalThis.GDNet 上（浏览器、Node 都能用）
const NET = globalThis.GDNet;

let failed = 0;
let shown = 0;
function check(condition, message) {
  if (!condition) {
    failed++;
    if (shown++ < 14) console.log("  失败：" + message);
  }
}
function sectionDone(name) {
  shown = 0;
  console.log(`  （${name}：到这里一共 ${failed} 项失败）`);
}

const tick = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(condition, timeout = 3000) {
  const end = Date.now() + timeout;
  while (!condition()) {
    if (Date.now() > end) return false;
    await tick(4);
  }
  return true;
}
const reply = (status, body) => ({ status, body });
const JOINED = reply(200, { joined: { id: "p1", token: "t1", seat: 0 }, view: { version: 5 } });

/** 假的网络：每个请求由 handler 决定是立刻回答、拒绝，还是一直不回（“hang”，由测试稍后再回答）。 */
function setup(timing = {}) {
  const calls = [];
  let handler = () => "reject";
  globalThis.fetch = (url, init = {}) =>
    new Promise((resolve, reject) => {
      const call = { url: String(url), init, at: Date.now(), done: false };
      calls.push(call);
      call.resolve = (r) => {
        if (call.done) return;
        call.done = true;
        resolve({ ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body });
      };
      call.reject = (error) => {
        if (call.done) return;
        call.done = true;
        reject(error);
      };
      if (init.signal) {
        init.signal.addEventListener("abort", () => call.reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      }
      const action = handler(call);
      if (action === "hang") return;
      process.nextTick(() => (action === "reject" ? call.reject(new TypeError("Failed to fetch")) : call.resolve(action)));
    });
  const events = { states: [], statuses: [], lost: 0, moved: null };
  const net = NET.create({
    timing: { watchdogMs: 200, statusDelayMs: 500, retryMs: 10, retryMaxMs: 60, actRetryMs: 20, locateAfter: 4, locateEveryMs: 1000, probeMs: 100, ...timing },
    onState: (view) => events.states.push(view),
    onStatus: (connected) => events.statuses.push(connected),
    onLost: () => events.lost++,
    onMoved: (base) => {
      events.moved = base;
    },
  });
  net.base = "http://host.test:5278";
  return { net, calls, events, route: (fn) => (handler = fn) };
}

const realRandom = Math.random;
Math.random = () => 0; // 重试间隔里的随机抖动去掉，时间才好核对

const last = (list) => list[list.length - 1];

async function main() {
  /* ---------- 1. 正常 ---------- */
  console.log("正常……");
  {
    const { net, calls, events, route } = setup();
    route((call) => (call.url.endsWith("/api/join") ? JOINED : "hang"));
    const joined = await net.join({ name: "老张", avatar: 2 });
    check(joined.ok && net.id === "p1" && net.version === 5, "入座");
    check(net.connected === true && net.saved() && net.saved().name === "老张", "身份记下来了，下次回来还用");
    net.start();
    check(await until(() => calls.length === 2), "马上问了第一轮");
    check(calls[1].url.includes("/api/poll?") && calls[1].url.includes("since=5") && calls[1].url.includes("token=t1"), "问的时候带着版本号和身份");
    calls[1].resolve(reply(200, { version: 7, view: { hello: 1 } }));
    check(await until(() => calls.length === 3), "拿到回答后马上问下一轮");
    check(net.version === 7 && events.states.length === 1 && events.states[0].hello === 1, "新数据交给了界面");
    check(calls[2].url.includes("since=7"), "下一问带着新的版本号");
    check(net.drops === 0 && net.worst === null, "一路顺畅，没有断过");
    net.stop();
    calls[2].resolve(reply(200, { version: 7 }));
    await tick(60);
    check(calls.length === 3, "离开房间以后不再问");
  }
  sectionDone("正常");

  {
    const { net, calls, route, events } = setup();
    route((call) => call.url.endsWith("/api/join") ? JOINED :
      call.url.endsWith("/api/act") ? reply(200, { ok: true }) : "hang");
    await net.join({ name: "老张", avatar: 2 });
    const refreshing = net.refresh();
    await net.leave();
    calls[1].resolve(reply(403, { error: "seat-lost" }));
    await refreshing;
    check(events.lost === 0, "主动退出后迟到的刷新不能触发自动入座");
    for (const store of [globalThis.sessionStorage, globalThis.localStorage]) {
      const profile = JSON.parse(store.getItem(NET.STORE_KEY))[net.base];
      check(!profile.id && !profile.token && profile.name === "老张", "主动退出清掉座位，保留名字");
    }
  }
  {
    const { net, calls, route } = setup();
    route((call) => call.url.endsWith("/api/join") ? "hang" : reply(200, { ok: true }));
    const joining = net.join({ name: "老张" });
    net.leave();
    calls[0].resolve(JOINED);
    await joining;
    check(!net.saved()?.id && calls.length === 2 && JSON.parse(calls[1].init.body).action.type === "leave",
      "入座期间退出，迟到的座位立即释放且不写回");
  }
  sectionDone("主动退出");

  /* ---------- 2. 回音丢了 ---------- */
  console.log("回音丢了……");
  {
    const { net, calls, events, route } = setup();
    let polls = 0;
    route((call) => {
      if (call.url.endsWith("/api/join")) return JOINED;
      polls++;
      return polls === 2 ? reply(200, { version: 5 }) : "hang"; // 第一问永远不回；重问的那一问马上回一个空的
    });
    await net.join({ name: "老张" });
    net.start();
    check(await until(() => polls >= 3), "看门狗到点后重新问了");
    check(calls[1].init.signal.aborted === true, "没回音的那一问被放弃了（没有干等）");
    check(Date.now() - calls[1].at >= 190 && Date.now() - calls[1].at < 600, "差不多到看门狗的时间就放弃：" + (Date.now() - calls[1].at) + " 毫秒");
    check(calls[2].at - calls[1].at < 700, "马上重新问了：" + (calls[2].at - calls[1].at) + " 毫秒");
    check(!events.statuses.includes(false), "一阵波动不惊动界面");
    check(net.drops === 1 && net.failures === 0, "记下波动了一次");
    check(net.log.some((item) => /没等到回音/.test(item.text)) && net.log.some((item) => /重新连上了/.test(item.text)), "来龙去脉都记着");
    check(net.describeLog().every((line) => /^\d\d:\d\d:\d\d /.test(line)), "记录带着时间，看得懂");
    net.stop();
  }
  sectionDone("回音丢了");

  /* ---------- 3. 服务器不理 ---------- */
  console.log("服务器不理……");
  {
    const { net, calls, events, route } = setup();
    let up = true;
    let answered = false;
    route((call) => {
      if (call.url.endsWith("/api/join")) return JOINED;
      if (call.url.endsWith("/api/room")) return "reject"; // 别的端口上没有服务器
      if (!up) return "reject";
      // 服务器回来了：第一问马上回答，之后就正常压着
      if (!answered) {
        answered = true;
        return reply(200, { version: 5 });
      }
      return "hang";
    });
    await net.join({ name: "老张" });
    net.start();
    up = false;
    calls[1].reject(new TypeError("Failed to fetch"));
    check(await until(() => net.failures >= 5, 4000), "连着失败了好几次");
    const polls = calls.filter((call) => call.url.includes("/api/poll?"));
    const gaps = polls.slice(1, 5).map((call, index) => call.at - polls[index].at);
    check(gaps[0] < gaps[3] && gaps[1] < gaps[2], "重试的间隔一次比一次长：" + gaps.map((gap) => Math.round(gap)).join("、"));
    check(net.failures >= 5 && calls.length >= 7, "失败了还在接着试");
    check(!events.statuses.includes(false), "刚连不上那一下先不惊动界面");
    check(await until(() => events.statuses.includes(false), 2000), "一直连不上：过了一阵才告诉界面");
    check(net.worst === null, "还没恢复，不知道断了多久");
    up = true;
    answered = false; // 服务器回来后的第一问要马上回答
    check(await until(() => net.log.some((item) => /重新连上了/.test(item.text)), 3000), "服务器回来了就接上");
    check(last(events.statuses) === true, "界面上的“连接中断”收回去");
    check(net.worst && Number.isInteger(net.worst.downFor), "恢复后记下断了多久：" + JSON.stringify(net.worst));
    net.stop();
  }
  sectionDone("服务器不理");

  /* ---------- 4. 点“出牌”时请求丢了 ---------- */
  console.log("出牌补发……");
  {
    const { net, calls, route } = setup();
    let acts = 0;
    route((call) => {
      if (call.url.endsWith("/api/join")) return JOINED;
      if (call.url.endsWith("/api/act")) {
        acts++;
        return acts === 1 ? "reject" : reply(409, { error: "还没轮到你" });
      }
      if (call.url.includes("/api/state?")) return reply(200, { version: 6, view: { fresh: true } });
      return "hang";
    });
    await net.join({ name: "老张" });
    const result = await net.act({ type: "play", cards: ["c1"] });
    check(!result.ok && acts === 2 && result.error === "还没轮到你", "补发被拒绝时保留真实错误");
    const sent = calls.filter((call) => call.url.endsWith("/api/act"));
    check(JSON.parse(sent[0].init.body).actionId && sent[0].init.body === sent[1].init.body, "补发复用操作编号");
  }
  {
    const { net, route } = setup();
    let acts = 0;
    route((call) => {
      if (call.url.endsWith("/api/join")) return JOINED;
      if (call.url.endsWith("/api/act")) return ++acts <= 2 ? "reject" : reply(200, { ok: true });
      return "hang";
    });
    await net.join({ name: "老张" });
    const both = await net.act({ type: "pass" });
    check(both.ok === false && both.status === 0 && /未能确认/.test(both.error), "两次都没回音时如实提示未确认");
    const third = await net.act({ type: "pass" });
    check(third.ok === true && acts === 3, "网络好了，再点一次就成");
  }
  {
    const { net, route } = setup();
    let acts = 0;
    route((call) => {
      if (call.url.endsWith("/api/join")) return JOINED;
      if (call.url.endsWith("/api/act")) return ++acts === 1 ? "reject" : reply(200, { ok: true });
      return "hang";
    });
    await net.join({ name: "老张" });
    const toggled = await net.act({ type: "auto", value: true });
    check(toggled.ok === true && acts === 2, "托管这类操作丢了也补发");
  }
  sectionDone("出牌补发");

  /* ---------- 5. 回到前台 ---------- */
  console.log("回到前台……");
  {
    const { net, calls, events, route } = setup({ watchdogMs: 5000 });
    route((call) => (call.url.endsWith("/api/join") ? JOINED : "hang"));
    await net.join({ name: "老张" });
    net.start();
    await until(() => calls.length === 2);
    net.kick();
    check(await until(() => calls.length === 3, 800), "不等旧的那一问，马上重新问");
    check(calls[1].init.signal.aborted === true, "旧的那一问放弃了");
    check(calls[2].url.includes("back=1"), "带着“我回来了”");
    check(net.failures === 0 && net.drops === 0 && !events.statuses.includes(false), "自己打断的不算断线");
    await tick(120);
    check(calls.length === 3 && net.polling === true, "新的一问接着等，没有多问");
    net.stop();
  }
  {
    // 刚回到前台又马上锁屏：之后的请求不能再带“我回来了”，不然会把“暂离”冲掉
    const { net, calls, route } = setup({ watchdogMs: 5000 });
    let polls = 0;
    route((call) => {
      if (call.url.endsWith("/api/join")) return JOINED;
      if (call.url.endsWith("/api/away")) return reply(200, { ok: true });
      polls++;
      return "hang";
    });
    await net.join({ name: "老张" });
    net.start();
    await until(() => polls >= 1);
    net.kick(); // 回到前台
    net.away(); // 转眼又锁屏
    await until(() => polls >= 2);
    check(calls.some((call) => call.url.endsWith("/api/away")), "锁屏时说了暂离");
    check(!calls.filter((call) => call.url.includes("/api/poll?")).slice(1).some((call) => call.url.includes("back=1")), "锁屏之后的请求不带“我回来了”");
    net.stop();
  }
  {
    const { net, calls, route } = setup();
    let up = false;
    route((call) => {
      if (call.url.endsWith("/api/join")) return JOINED;
      return up ? "hang" : "reject";
    });
    await net.join({ name: "老张" });
    net.start();
    await until(() => net.failures >= 3);
    const before = calls.length;
    up = true;
    net.kick();
    check(await until(() => calls.length > before, 120), "正在歇着等重试的时候页面回到前台：马上就问");
    check(calls[before].url.includes("back=1"), "也带着“我回来了”");
    net.stop();
  }
  sectionDone("回到前台");

  /* ---------- 6. 退到后台 ---------- */
  console.log("退到后台……");
  {
    const { net, calls, route } = setup();
    route((call) => (call.url.endsWith("/api/join") ? JOINED : "hang"));
    await net.join({ name: "老张" });
    net.away();
    const said = calls.find((call) => call.url.endsWith("/api/away"));
    check(!!said, "说了“我暂离了”");
    if (said) {
      check(said.init.keepalive === true, "页面马上要被暂停，这个请求要能发得出去");
      const body = JSON.parse(said.init.body);
      check(body.id === "p1" && body.token === "t1", "带着身份");
    }
    net.stop();
  }
  sectionDone("退到后台");

  /* ---------- 7. 座位没了 ---------- */
  console.log("座位没了……");
  {
    const { net, calls, events, route } = setup();
    let answers = 0;
    // 先断两下（服务器重开的时候本来就连不上），然后服务器回来了、却说座位没了
    route((call) => {
      if (call.url.endsWith("/api/join")) return JOINED;
      answers++;
      return answers <= 2 ? "reject" : reply(403, { error: "seat-lost" });
    });
    await net.join({ name: "老张" });
    net.start();
    check(await until(() => events.lost === 1), "告诉界面：座位没了");
    check(net.drops === 1 && net.worst === null && net.dropStartedAt > 0, "断了一直没接上就发现座位没了：记下是从什么时候开始断的，界面重新入座时好算断了多久");
    const count = calls.length;
    await tick(200);
    check(calls.length === count && net.stopped === true, "不再问了（界面会带着原来的名字重新入座）");
    check(net.log.some((item) => /座位没了/.test(item.text)), "记下来了");
  }
  sectionDone("座位没了");

  /* ---------- 8. 服务器换了端口 ---------- */
  console.log("服务器换了端口……");
  {
    const { net, calls, events, route } = setup();
    let phase = "up";
    route((call) => {
      if (call.url.endsWith("/api/join")) return JOINED;
      if (call.url.includes("://host.test:5279/api/room")) return phase === "search" ? reply(200, { room: { code: "AB2C" } }) : "reject";
      return "reject";
    });
    await net.join({ name: "老张" });
    net.start();
    check(await until(() => net.failures >= 3, 3000), "原来的端口连不上了");
    phase = "search";
    check(await until(() => events.moved !== null, 3000), "到别的端口上找到了服务器");
    check(events.moved === "http://host.test:5279", "告诉界面新的网址：" + events.moved);
    const probes = calls.filter((call) => /:\d+\/api\/room$/.test(call.url));
    check(probes.length >= 5 && probes.every((call) => !call.url.includes(":5278/")), "把别的端口都问了一遍");
    const count = calls.length;
    await tick(150);
    check(calls.length === count, "找到以后旧连接不再问了（界面会到新网址重新入座）");
  }
  sectionDone("服务器换了端口");

  // 在线版（https 的网页）里输入 http 的房间网址：浏览器不让直接连，改成把页面搬到房主的网页上
  {
    const jump = new URL(NET.lanJump("https://wpsfox.github.io/guandan/", "http://192.168.1.8:5278", { name: "张三", avatar: 2 }));
    check(jump.origin === "http://192.168.1.8:5278" && jump.pathname === "/", "搬到房间主机自己的网页上");
    check(jump.searchParams.get("moved") === "lan" && jump.searchParams.get("name") === "张三" && jump.searchParams.get("avatar") === "2", "带着名字和头像，并标记 moved=lan");
    const long = new URL(NET.lanJump("https://a.example/", "http://192.168.1.8:5278/", { name: "一二三四五六七八九十", avatar: 0 }));
    check(long.searchParams.get("name") === "一二三四五六七八", "名字最多带 8 个字");
    check(NET.lanJump("http://192.168.1.8:5278/", "http://192.168.1.8:5278", { name: "甲", avatar: 0 }) === null, "网页本来就是 http 的：不用搬");
    check(NET.lanJump("file:///tmp/src/web/index.html", "http://192.168.1.8:5278", { name: "甲", avatar: 0 }) === null, "本地直接打开的网页：不用搬");
    check(NET.lanJump("https://a.example/", "https://room.example.com", { name: "甲", avatar: 0 }) === null, "房间也是 https 的：不用搬");
    check(NET.lanJump("https://a.example/", "不是网址", { name: "甲", avatar: 0 }) === null, "网址不对：不搬");
    check(typeof NET.lanJump("https://a.example/", "http://192.168.1.8:5278") === "string", "没给名字也不会出错");
  }
  sectionDone("在线版转到房主的网页");

  Math.random = realRandom;
  console.log(failed ? `失败 ${failed} 项` : "全部通过");
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error("测试自己出错了：", error);
  process.exit(2);
});
