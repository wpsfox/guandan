#!/usr/bin/env node
/**
 * ui-drag.mjs — 无头 Chrome 里用真实鼠标 / 触摸事件回归“拖拽选牌”（零依赖，只用 Node 内置模块）
 *
 * 干什么：
 *   固定一手已知的牌、固定轮到自己领出，然后按场景从一张牌露出的那一条上按下、拖到另一张、松开，
 *   检查「松手前」和「松手后」选中的牌是不是期望的那几张。覆盖：
 *   - 智能理牌 / 按点数理牌 / 立体理牌 × 从左到右 / 从右到左 / 拖过头再拖回来
 *   - 炸弹：拖 5555 多滑进旁边的 J、按错起点从 J 拖回 5555、从第二张 5 起手
 *   - 取消：从已选中的牌起拖是取消这一片
 *   - 立体理牌：横拖每列一张（顺子）、竖拖整列（对子 / 三张 / 炸弹）
 *   - 触控板轻点拖动（pointermove 的 buttons 一直是 0）
 *   拖动过程中选区必须一直跟着指针走：中途不能出现“牌掉下去”或者卡在某一组不动。
 *
 * 用法：
 *   node scripts/ui-drag.mjs              # 电脑尺寸 1280×720，真实鼠标事件
 *   node scripts/ui-drag.mjs mobile       # 手机横屏 844×390，真实单指触摸事件
 *   node scripts/ui-drag.mjs all          # 两种都跑
 *   node scripts/ui-drag.mjs --web DIR    # 指定网页目录（默认 src/web）
 *   node scripts/ui-drag.mjs --chrome PATH
 *
 * 约定：不写任何文件（截图也没有），只用临时目录放 Chrome profile，退出前删掉。
 * 退出码：0 = 全部场景通过且无 JS 报错；1 = 有场景失败、页面报错或环境问题。
 */

import { spawn } from "node:child_process";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".mp3": "audio/mpeg",
  ".txt": "text/plain; charset=utf-8",
};

function parseArgs(argv) {
  const opts = { suites: [], web: path.join(REPO, "src", "web"), chrome: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--web") opts.web = path.resolve(argv[++i]);
    else if (arg === "--chrome") opts.chrome = argv[++i];
    else if (arg === "desktop" || arg === "mobile" || arg === "all") opts.suites.push(arg);
    else if (arg === "-h" || arg === "--help") {
      console.log("用法：node scripts/ui-drag.mjs [desktop|mobile|all] [--web DIR] [--chrome PATH]");
      process.exit(0);
    } else {
      console.error(`不认识的参数：${arg}`);
      process.exit(1);
    }
  }
  if (!opts.suites.length) opts.suites.push("desktop");
  if (opts.suites.includes("all")) opts.suites = ["desktop", "mobile"];
  return opts;
}

/* ============================== 极简 CDP ============================== */

function connectWebSocket(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.addEventListener("open", () => resolve(socket), { once: true });
    socket.addEventListener("error", () => reject(new Error(`无法连接 CDP WebSocket：${url}`)), { once: true });
  });
}

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.seq = 0;
    this.pending = new Map();
    this.handlers = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(`${message.error.message} ${JSON.stringify(message.error.data || "")}`));
        else resolve(message.result);
      } else if (message.method) {
        for (const handler of this.handlers.get(message.method) || []) handler(message.params, message.sessionId);
      }
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.seq;
    this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(handler);
  }
}

/** 起一个无头 Chrome + 一页，返回操作这一页用的工具。 */
async function openPage(opts, { width, height, mobile }) {
  const server = http.createServer(async (req, res) => {
    try {
      const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
      const file = path.join(opts.web, urlPath === "/" ? "index.html" : urlPath);
      const data = await readFile(file);
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const profileDir = await mkdtemp(path.join(os.tmpdir(), "guandan-ui-drag-"));
  const port = 9900 + Math.floor(Math.random() * 90);
  const args = [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    "--remote-allow-origins=*",
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-sync",
    "--disable-gpu",
    "--hide-scrollbars",
    "--mute-audio",
    "--autoplay-policy=no-user-gesture-required",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    // GitHub Actions 这类环境里 Chrome 的沙箱常常起不来（Ubuntu 24.04 不让普通用户用用户命名空间），CI 里关掉沙箱
    ...(process.env.CI ? ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"] : []),
    `--window-size=${width},${height}`,
    ...(mobile ? ["--touch-events=enabled"] : []),
    "about:blank",
  ];
  const chrome = spawn(opts.chrome, args, { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  chrome.stderr.setEncoding("utf8");
  chrome.stderr.on("data", (chunk) => (stderr = (stderr + chunk).slice(-4000)));
  let version = null;
  for (let i = 0; i < 150 && !version; i++) {
    if (chrome.exitCode !== null) throw new Error(`Chrome 启动失败（退出码 ${chrome.exitCode}）：${stderr.slice(-600)}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) version = await response.json();
    } catch {
      /* 端口还没起来 */
    }
    if (!version) await sleep(100);
  }
  if (!version) {
    chrome.kill("SIGKILL");
    throw new Error(`Chrome DevTools 端口 ${port} 没有就绪：${stderr.slice(-600)}`);
  }
  const browser = new CdpClient(await connectWebSocket(version.webSocketDebuggerUrl));
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params = {}) => browser.send(method, params, sessionId);
  const errors = [];
  browser.on("Runtime.exceptionThrown", (params) => {
    if (params.sessionId === sessionId) errors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
  });
  browser.on("Runtime.consoleAPICalled", (params) => {
    if (params.sessionId === sessionId && params.type === "error") {
      errors.push(params.args.map((arg) => arg.value ?? arg.description).join(" "));
    }
  });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

  async function evaluate(expression) {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) {
      throw new Error(`页面内求值出错：${exceptionDetails.exception?.description || exceptionDetails.text}`);
    }
    return result.value;
  }
  async function waitFor(expression, label, timeout = 15000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      try {
        if (await evaluate(expression)) return true;
      } catch {
        /* 页面还没准备好 */
      }
      await sleep(50);
    }
    throw new Error(`等待超时：${label}`);
  }
  const mouse = (type, x, y, extra) => send("Input.dispatchMouseEvent", { type, x, y, ...extra });
  const touch = (type, touchPoints) => send("Input.dispatchTouchEvent", { type, touchPoints });
  const selection = () => evaluate("window.__t.sel()");
  const point = (x, y) => ({ x, y, id: 1, radiusX: 6, radiusY: 6, force: 1 });

  /** 真实按下 → 沿 waypoints 一路移动 → 松开。返回每一步之后选中的牌（最后一项是松手后）。 */
  async function drag(from, waypoints, input, steps = 16) {
    const trace = [];
    const path = waypoints.length ? waypoints : [from];
    if (input === "touch") await touch("touchStart", [point(from.x, from.y)]);
    else {
      await mouse("mouseMoved", from.x, from.y, { button: "none", buttons: 0 });
      await mouse("mousePressed", from.x, from.y, { button: "left", buttons: 1, clickCount: 1 });
    }
    trace.push(await selection());
    let current = from;
    for (const to of path) {
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const x = current.x + (to.x - current.x) * t;
        const y = current.y + (to.y - current.y) * t;
        if (input === "touch") await touch("touchMove", [point(x, y)]);
        else await mouse("mouseMoved", x, y, { button: "left", buttons: 1 });
        trace.push(await selection());
        await sleep(16);
      }
      current = to;
    }
    if (input === "touch") await touch("touchEnd", []);
    else await mouse("mouseReleased", current.x, current.y, { button: "left", buttons: 0, clickCount: 1 });
    await sleep(60);
    trace.push(await selection());
    return trace;
  }

  async function close() {
    try {
      await browser.send("Browser.close");
    } catch {
      /* 已经退出 */
    }
    chrome.kill("SIGKILL");
    server.close();
    await rm(profileDir, { recursive: true, force: true }).catch(() => {});
  }
  return { send, evaluate, waitFor, drag, errors, url, close };
}

/* ============================== 场景 ============================== */

// 固定的手牌（两副牌里的第一副）：5555、JJJ、QQ、33、44、66、77、88、99、AA、KK、22
const HAND = ["S5_0", "H5_0", "C5_0", "D5_0", "S11_0", "H11_0", "C11_0", "S12_0", "H12_0", "S3_0", "S4_0", "S6_0", "S7_0", "S8_0", "S9_0", "H3_0", "H4_0", "H6_0", "H7_0", "H8_0", "H9_0", "S14_0", "H14_0", "S13_0", "H13_0", "S2_0", "H2_0"];

/** 电脑和手机上不一样时分别写。手机最多叠 3 层，四张 5 会被拆成两列。 */
const both = (desktop, mobile) => ({ desktop, mobile });

const SCENARIOS = [
  // 智能理牌的顺序：5555 JJJ 33 AA KK QQ 88 77 66 22 99 44
  { name: "智能 · 5555 起手拖到 J 露出的那一条，松手收成 5555", mode: "smart", from: "S5_0", to: ["S11_0"], live: "S5 H5 C5 D5 S11", final: "S5 H5 C5 D5" },
  { name: "智能 · 5555 起手滑过两张 J，松手还是 5555", mode: "smart", from: "S5_0", to: ["H11_0"], live: "S5 H5 C5 D5 S11 H11", final: "S5 H5 C5 D5" },
  { name: "智能 · 从最右的 J 拖回最左的 5（两边都是整组）→ 炸弹", mode: "smart", from: "C11_0", to: ["S5_0"], live: "S5 H5 C5 D5 S11 H11 C11", final: "S5 H5 C5 D5" },
  { name: "智能 · 按错起点：从旁边的 J 拖过整个 5555 → 5555", mode: "smart", from: "S11_0", to: ["S5_0"], live: "S5 H5 C5 D5 S11", final: "S5 H5 C5 D5" },
  { name: "智能 · 从第二张 5 起手滑进 J → 补齐整个炸弹", mode: "smart", from: "H5_0", to: ["S11_0"], live: "H5 C5 D5 S11", final: "S5 H5 C5 D5" },
  { name: "智能 · 右→左拖出 AAKKQQ 连对，松手不变", mode: "smart", from: "H12_0", to: ["S14_0"], live: "S14 H14 S13 H13 S12 H12", final: "S14 H14 S13 H13 S12 H12" },
  { name: "智能 · AAKKQ 不合法、去哪一边都不合法 → 原样保留", mode: "smart", from: "H14_0", to: ["S12_0"], live: "H14 S13 H13 S12", final: "H14 S13 H13 S12" },
  { name: "智能 · 右→左拖出 66 77 88 连对", mode: "smart", from: "H6_0", to: ["S8_0"], live: "S8 H8 S7 H7 S6 H6", final: "S8 H8 S7 H7 S6 H6" },
  { name: "智能 · 在 5555 里从第二张拖到第三张 = 整组", mode: "smart", from: "H5_0", to: ["C5_0"], live: "S5 H5 C5 D5", final: "S5 H5 C5 D5" },
  { name: "智能 · 拖过头再拖回来：以松手位置为准（AAKK 不合法 → 收成 AA）", mode: "smart", from: "S14_0", to: ["H12_0", "H13_0"], live: "S14 H14 S13 H13", final: "S14 H14" },
  { name: "智能 · 取消：已选 AAKKQQ，从 Q 往回拖 → 只剩 AAQ", mode: "smart", pre: "S14 H14 S13 H13 S12 H12", from: "S12_0", to: ["S13_0"], live: "S14 H14 H12", final: "S14 H14 H12" },
  { name: "智能 · 取消：已选 AAKKQQ，从 Q 拖到另一张 Q → 剩 AAKK", mode: "smart", pre: "S14 H14 S13 H13 S12 H12", from: "H12_0", to: ["S12_0"], live: "S14 H14 S13 H13", final: "S14 H14 S13 H13" },
  { name: "智能 · 点一下不拖 = 只切换这一张", mode: "smart", from: "H13_0", to: [], live: "H13", final: "H13" },
  { name: "智能 · 触控板轻点拖动（pointermove 的 buttons 一直是 0）", mode: "smart", synthetic: ["S5_0", "H11_0"], live: "S5 H5 C5 D5 S11 H11", final: "S5 H5 C5 D5" },
  // 按点数理牌的顺序：22 AA KK QQ JJJ 99 88 77 66 5555 44 33
  { name: "点数 · 99+88 不合法，去掉终点 → 99", mode: "rank", from: "S9_0", to: ["H8_0"], live: "S9 H9 S8 H8", final: "S9 H9" },
  { name: "点数 · JJJ99 三带二，松手不变", mode: "rank", from: "S11_0", to: ["H9_0"], live: "S11 H11 C11 S9 H9", final: "S11 H11 C11 S9 H9" },
  { name: "点数 · 左→右 66→D5：66 5555 不合法，去掉起点 → 5555", mode: "rank", from: "H6_0", to: ["D5_0"], live: "H6 S5 H5 C5 D5", final: "S5 H5 C5 D5" },
  { name: "点数 · 右→左 D5→H6 同上", mode: "rank", from: "D5_0", to: ["H6_0"], live: "H6 S5 H5 C5 D5", final: "S5 H5 C5 D5" },
  { name: "点数 · 右→左拖到头再拖回来：以松手位置为准", mode: "rank", from: "S13_0", to: ["S2_0", "H13_0"], live: "S13 H13", final: "S13 H13" },
  { name: "点数 · 往下偏出手牌 60px 继续拖，选区照样跟着走", mode: "rank", from: "S14_0", to: ["S13_0"], dy: 60, live: "S14 H14 S13", final: "S14 H14" },
  { name: "点数 · 取消：已选 998877，从 9 拖到第一张 8 → 剩 8 77", mode: "rank", pre: "S9 H9 S8 H8 S7 H7", from: "S9_0", to: ["S8_0"], live: "H8 S7 H7", final: "H8 S7 H7" },
  { name: "点数 · 取消：已选 JJJ99，从 9 拖到第三张 J → 剩 JJ（对子合法，不动）", mode: "rank", pre: "S11 H11 C11 S9 H9", from: "H9_0", to: ["C11_0"], live: "S11 H11", final: "S11 H11" },
  { name: "点数 · 取消：已选 JJJ99，从 9 拖到另一张 9 → 剩 JJJ", mode: "rank", pre: "S11 H11 C11 S9 H9", from: "H9_0", to: ["S9_0"], live: "S11 H11 C11", final: "S11 H11 C11" },
  { name: "点数 · 取消：已选 5555，从第二张 5 拖到第四张 → 整组一起取消", mode: "rank", pre: "S5 H5 C5 D5", from: "H5_0", to: ["D5_0"], live: "", final: "" },
  // 立体理牌：电脑上每列是 A K Q J(3 层) 9 8 7 6 5(4 层) 4 3 2；手机最多 3 层，5 拆成两列
  { name: "立体 · 横拖 A→Q：每列一张 = A K Q", mode: "stack", from: "S14_0", to: ["S12_0"], live: "S14 S13 S12", final: "S14 S13 S12" },
  { name: "立体 · 从第二层横拖 A♥→Q♥：每列取同花色", mode: "stack", from: "H14_0", to: ["H12_0"], live: "H14 H13 H12", final: "H14 H13 H12" },
  { name: "立体 · 横拖 A→J（四列）", mode: "stack", from: "S14_0", to: ["S11_0"], live: "S14 S13 S12 S11", final: "S14 S13 S12 S11" },
  { name: "立体 · 横拖 Q→J→K 拖回来 = K Q", mode: "stack", from: "S12_0", to: ["S11_0", "S13_0"], live: "S13 S12", final: "S13 S12" },
  { name: "立体 · 右→左横拖 Q→A", mode: "stack", from: "S12_0", to: ["S14_0"], live: "S14 S13 S12", final: "S14 S13 S12" },
  { name: "立体 · 竖拖 J 列 = JJJ", mode: "stack", from: "S11_0", to: ["C11_0"], live: "S11 H11 C11", final: "S11 H11 C11" },
  { name: "立体 · 竖拖 J 列两层 = JJ", mode: "stack", from: "S11_0", to: ["H11_0"], live: "S11 H11", final: "S11 H11" },
  { name: "立体 · 竖拖 5 列四层 = 5555", mode: "stack", from: "D5_0", to: ["S5_0"], live: "S5 H5 C5 D5", final: "S5 H5 C5 D5" },
  { name: "立体 · 竖拖 5 列中间两层 = 55（手机上 5 拆成两列，横拖 = 整组）", mode: "stack", from: "H5_0", to: ["C5_0"], live: both("H5 C5", "S5 H5 C5 D5"), final: both("H5 C5", "S5 H5 C5 D5") },
  { name: "立体 · 从第二层横拖 5→4 = 5 4（手机上跨过拆开的两列 = 整组）", mode: "stack", from: "H5_0", to: ["H4_0"], live: both("H5 H4", "S5 H5 C5 D5"), final: both("H5 H4", "S5 H5 C5 D5") },
  { name: "立体 · 取消：已选 5555，竖拖下面两层（电脑从上往下、手机从下往上）→ 剩上面两张", mode: "stack", pre: "S5 H5 C5 D5", from: both("H5_0", "S5_0"), to: [both("S5_0", "H5_0")], live: "C5 D5", final: "C5 D5" },
];

/** 进页面之前先装好的测试工具（在页面里运行）。 */
const INSTALL_TOOLS = `(() => {
  const g = window.__gd, s = window.__gdState;
  clearTimeout(s.aiTimer); clearTimeout(s.autoPassTimer); s.aiToken++; s.autoPassToken++;
  const deck = GDEngine.makeDeck();
  const hand = ${JSON.stringify(HAND)};
  g.phase = 'playing'; g.turn = 0;
  g.trick = { leader: 0, lastPlay: null, lastPlayer: null, previousPlay: null, previousPlayer: null, playsBySeat: {}, passes: 0, passesBy: new Set() };
  g.players[0].hand = hand.map(id => deck.find(c => c.id === id));
  s.selected.clear(); s.hintIds.clear(); s.viewSeat = 0; s.autoPlaying = false; s.paused = false; s.focusIndex = 0;
  const shortId = (id) => id.replace(/_.*/, '');
  window.__t = {
    sel: () => [...s.selected].map(shortId).join(' '),
    // 这张牌“露出来的那一条”的中点，按此刻看到的位置算（选中的牌浮着）。
    // 和游戏里拖拽的命中一致：按下那一刻的位置固定到松手。
    point(id) {
      const host = document.querySelector('#big-hand');
      const cards = [...host.querySelectorAll('.playing-card')];
      const el = cards.find(c => c.dataset.id === id);
      if (!el) throw new Error('没有这张牌 ' + id);
      const r = el.getBoundingClientRect();
      const lefts = cards.map(c => c.getBoundingClientRect().left).filter(l => l > r.left + 1);
      const nextLeft = lefts.length ? Math.min(...lefts) : r.right;
      const x = Math.round((r.left + Math.min(nextLeft, r.right)) / 2);
      if (s.settings.sortMode !== 'stack') return { x, y: Math.round(r.top + r.height * 0.6) };
      const at = s.handStackPos.get(id);
      const below = cards.find(c => { const q = s.handStackPos.get(c.dataset.id); return q && q.column === at.column && q.layer === at.layer - 1; });
      const y = below ? Math.round((r.top + below.getBoundingClientRect().top) / 2) : Math.round(r.top + r.height * 0.12);
      return { x, y };
    },
    // 立体理牌里，这张牌露在外面的那一条现在有多高：压着它的那张（下面一层）的顶边，到自己顶边的距离。
    // 最下面一层没有牌压着，返回整张牌的高度。
    stripOf(id) {
      const s = window.__gdState;
      const cards = [...document.querySelectorAll('#big-hand .playing-card')];
      const at = s.handStackPos.get(id);
      const el = cards.find(c => c.dataset.id === id);
      const below = cards.find(c => { const q = s.handStackPos.get(c.dataset.id); return q && q.column === at.column && q.layer === at.layer - 1; });
      const top = el.getBoundingClientRect().top;
      return below ? Math.round((below.getBoundingClientRect().top - top) * 10) / 10 : Math.round(el.getBoundingClientRect().height * 10) / 10;
    },
    // 等手牌停稳：牌的位置连续 120ms 不变，而且牌上没有还在跑的过渡动画。
    // 换理牌方式、选中上浮都有动画；机器慢或者无头 Chrome 帧率低的时候（比如屏幕刷新率降下来，
    // rAF 可能只有每秒几帧），固定等一小会儿并不够，牌还没摆稳就去量位置会拖错牌。
    // 最多等 10 秒，超时也继续（宁可场景失败，也不卡住）。
    settled() {
      return new Promise((resolve) => {
        const host = document.querySelector('#big-hand');
        const snap = () => JSON.stringify([...host.querySelectorAll('.playing-card')].map(c => { const r = c.getBoundingClientRect(); return [c.dataset.id, Math.round(r.left * 10), Math.round(r.top * 10)]; }));
        const t0 = performance.now();
        let last = snap(), since = t0;
        const timer = setTimeout(() => resolve({ ms: Math.round(performance.now() - t0), how: 'timeout' }), 10000);
        const tick = () => {
          const now = snap();
          if (now !== last) { last = now; since = performance.now(); }
          const moving = document.getAnimations().some(a => a.playState === 'running' && a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#big-hand'));
          if (performance.now() - since > 120 && !moving) { clearTimeout(timer); resolve({ ms: Math.round(performance.now() - t0), how: 'settled' }); }
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    },
    // 模拟 macOS 触控板轻点拖动：pointermove 的 buttons 一直是 0
    synthetic(fromId, toId) {
      const fire = (type, x, y, target, buttons) => (target || window).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 7, pointerType: 'mouse', button: 0, buttons, isPrimary: true }));
      const card = document.querySelector('#big-hand .playing-card[data-id="' + fromId + '"]');
      const a = this.point(fromId), z = this.point(toId);
      const trace = [];
      fire('pointerdown', a.x, a.y, card, 1); trace.push(this.sel());
      for (let i = 1; i <= 10; i++) { fire('pointermove', a.x + (z.x - a.x) * i / 10, a.y + (z.y - a.y) * i / 10, null, 0); trace.push(this.sel()); }
      fire('pointerup', z.x, z.y, null, 0); trace.push(this.sel());
      return trace;
    },
  };
})()`;

const pick = (value, mobile) => (typeof value === "string" ? value : mobile ? value.mobile : value.desktop);
const normalize = (text) => text.split(" ").filter(Boolean).sort().join(" ");

async function runSuite(opts, name) {
  const mobile = name === "mobile";
  const input = mobile ? "touch" : "mouse";
  const page = await openPage(opts, { width: mobile ? 844 : 1280, height: mobile ? 390 : 720, mobile });
  let failed = 0;
  let passed = 0;
  try {
    await page.send("Page.navigate", { url: page.url });
    await page.waitFor("!!window.__gdState && !!document.querySelector('#start-known-btn')", "首页");
    await sleep(300);
    await page.evaluate("document.querySelector('#start-known-btn').click()");
    await page.waitFor("window.__gd && window.__gd.phase === 'playing'", "发牌");
    await sleep(1800);
    await page.evaluate(INSTALL_TOOLS);

    console.log(`\n—— ${mobile ? "手机横屏 844×390 · 真实触摸事件" : "电脑 1280×720 · 真实鼠标事件"} ——`);
    for (const scenario of SCENARIOS) {
      await page.evaluate(`(() => {
        const s = window.__gdState;
        for (let i = 0; i < 3 && (s.settings.sortMode !== ${JSON.stringify(scenario.mode)} || i === 0); i++) document.querySelector('#sort-btn').click();
        clearTimeout(s.aiTimer); clearTimeout(s.autoPassTimer);
        s.selected.clear(); s.hintIds.clear(); s.paused = false; s.autoPlaying = false;
        ${(scenario.pre || "").split(" ").filter(Boolean).map((shortId) => `s.selected.add(s.game.players[0].hand.find(c => c.id.replace(/_.*/, '') === ${JSON.stringify(shortId)}).id);`).join("\n")}
        window.__gdDebug.refresh();
      })()`);
      // 等牌真正停稳再量位置（见下面 settled 的说明）
      await page.evaluate("window.__t.settled()");
      let trace;
      if (scenario.synthetic) {
        trace = await page.evaluate(`window.__t.synthetic(${JSON.stringify(scenario.synthetic[0])}, ${JSON.stringify(scenario.synthetic[1])})`);
      } else {
        const from = await page.evaluate(`window.__t.point(${JSON.stringify(pick(scenario.from, mobile))})`);
        const waypoints = [];
        for (const id of scenario.to) {
          const point = await page.evaluate(`window.__t.point(${JSON.stringify(pick(id, mobile))})`);
          waypoints.push(point);
        }
        if (scenario.dy) {
          from.y += scenario.dy / 2;
          waypoints[0].y += scenario.dy;
        }
        trace = await page.drag(from, waypoints, input, waypoints.length > 1 ? 10 : 16);
      }
      const final = trace[trace.length - 1];
      const live = trace[trace.length - 2];
      const wantLive = pick(scenario.live, mobile);
      const wantFinal = pick(scenario.final, mobile);
      if (normalize(final) === normalize(wantFinal) && normalize(live) === normalize(wantLive)) {
        passed++;
        console.log(`  ✓ ${scenario.name}`);
      } else {
        failed++;
        const changes = trace.filter((value, index) => index === 0 || value !== trace[index - 1]);
        console.log(`  ✗ ${scenario.name}`);
        console.log(`      期望 松手前「${wantLive}」/ 松手后「${wantFinal}」`);
        console.log(`      实际 松手前「${live}」/ 松手后「${final}」`);
        console.log(`      轨迹 ${JSON.stringify(changes)}`);
      }
    }
    // 点选检查：立体理牌里点中一张牌以后，它上面那一张露出来的边还得够点。
    // 选中的牌会上浮；以前固定浮 14px，手机上一层只错开约 16px，上面那张就只剩两像素，点不中了。
    {
      const name = "立体 · 点中一张牌后，上面那一张还露着、还点得到";
      await page.evaluate(`(() => {
        const s = window.__gdState;
        for (let i = 0; i < 3 && (s.settings.sortMode !== 'stack' || i === 0); i++) document.querySelector('#sort-btn').click();
        clearTimeout(s.aiTimer); clearTimeout(s.autoPassTimer);
        s.selected.clear(); s.hintIds.clear(); s.paused = false; s.autoPlaying = false;
        window.__gdDebug.refresh();
      })()`);
      await page.evaluate("window.__t.settled()");
      const layerGap = await page.evaluate("window.__t.stripOf('H11_0')"); // 没选的时候，中间那张 J 露出的高度就是每层的错开量
      await page.drag(await page.evaluate("window.__t.point('S11_0')"), [], input, 1); // 点一下最下面那张 J
      await page.evaluate("window.__t.settled()");
      const leftGap = await page.evaluate("window.__t.stripOf('H11_0')"); // 它上面那张现在还露多少
      await page.drag(await page.evaluate("window.__t.point('H11_0')"), [], input, 1); // 再点上面那张露出来的那一条
      const picked = await page.evaluate("window.__t.sel()");
      if (leftGap >= Math.max(5, layerGap * 0.45) && normalize(picked) === normalize("S11 H11")) {
        passed++;
        console.log(`  ✓ ${name}（每层错开 ${layerGap}px，点选后还露 ${leftGap}px）`);
      } else {
        failed++;
        console.log(`  ✗ ${name}`);
        console.log(`      期望 上面那张至少还露 ${Math.max(5, (layerGap * 0.45).toFixed(1))}px，两下点选后是「S11 H11」`);
        console.log(`      实际 每层错开 ${layerGap}px，点选后还露 ${leftGap}px，两下点选后是「${picked}」`);
      }
    }
    const uniqueErrors = [...new Set(page.errors)];
    console.log(`\n[${name}] 通过 ${passed}，失败 ${failed}；页面报错：${uniqueErrors.length ? uniqueErrors.join(" | ") : "无"}`);
    return failed + (uniqueErrors.length ? 1 : 0);
  } finally {
    await page.close();
  }
}

async function main() {
  if (typeof WebSocket === "undefined") {
    // 连 Chrome 用的 WebSocket 是 Node.js 22 才内置的；版本太旧时直接说清楚，别报一个看不懂的错
    console.error("[ui-drag] 这里的 Node.js 版本太旧：需要 Node.js 22 以上（现在没有内置的 WebSocket）");
    process.exit(1);
  }
  const opts = parseArgs(process.argv.slice(2));
  let failed = 0;
  for (const suite of opts.suites) failed += await runSuite(opts, suite);
  console.log(failed ? "\n结论：❌ 有场景失败" : "\n结论：✅ 拖拽选牌全部通过");
  process.exitCode = failed ? 1 : 0;
}

main().catch((error) => {
  console.error(`[ui-drag] ${error.message}`);
  process.exit(1);
});
