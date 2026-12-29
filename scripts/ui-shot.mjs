#!/usr/bin/env node
/**
 * ui-shot.mjs — 无头 Chrome 界面截图 / 交互自检工具（零依赖，只用 Node 内置模块）
 *
 * 干什么：
 *   把纯静态的 src/web 用 node:http 伺服起来，用本机 Chrome 的 headless 模式（CDP 远程调试）
 *   打开 index.html，按需点击 / 执行表达式 / 等条件，然后在多种视口尺寸下截图，并记录
 *   console 报错与未捕获异常（pageerror）。不需要 npm install，不依赖 puppeteer / playwright。
 *
 * 默认冒烟流程（不带 --no-smoke）：
 *   打开页面 → 等首页就绪 → 拍 [1280x720, 1440x900, 390x844, 844x390] 四种尺寸的首页 →
 *   点“我已经会掼蛋” → 等 #screen-game 显示 → 等发牌动画结束（约 1.6s）→
 *   拍同样四种尺寸的牌桌 → 摆出一局“已经是 A、这一局打对方的级别、赢了”的结算，
 *   检查结算上有没有说清楚为什么整场没结束（没说清楚就非零退出），四种尺寸各拍一张 →
 *   点“继续下一局”，检查下一局轮到我方打 A → 摆一局“打自己的 A 赢了”，检查整场结束 →
 *   手机横屏尺寸下右上角「托管」「同花顺」的文字要居中；开托管 → 回首页 → 继续，托管要还在 →
 *   期间记录 console error / pageerror，有 JS 报错就非零退出。
 *
 * 用法示例：
 *   node scripts/ui-shot.mjs
 *   node scripts/ui-shot.mjs --verbose
 *   node scripts/ui-shot.mjs --sizes "1280x720,1440x900" --screens game
 *   node scripts/ui-shot.mjs --width 1440 --height 900
 *   node scripts/ui-shot.mjs --no-smoke --click "#start-known-btn" --wait "#screen-game" --shot game-1440
 *   node scripts/ui-shot.mjs --no-smoke --eval "document.title" --eval "window.__gd && window.__gd.phase"
 *   node scripts/ui-shot.mjs --no-smoke --click "#start-tutorial-btn" \
 *     --wait "#tutorial-overlay:not([hidden])" --eval "document.querySelector('.tutorial-copy h2')?.textContent"
 *   node scripts/ui-shot.mjs --no-smoke --wait "js:window.__gd && window.__gd.phase === 'playing'" --shot playing
 *
 * 参数（--help 也会打印）：
 *   --width N          基准视口宽，默认 1280（给了 --width/--height 又没给 --sizes 时，冒烟只拍这个尺寸）
 *   --height N         基准视口高，默认 720
 *   --sizes LIST       冒烟截图尺寸，逗号分隔，如 "1280x720,1440x900,390x844,844x390"（默认这四个）
 *   --screens MODE     both | home | game，默认 both（只拍首页 / 只拍牌桌 / 都拍）
 *   --out DIR          截图输出目录，默认 build/ui-shots（相对当前目录；默认值相对仓库根目录）
 *   --deal-wait MS     发牌动画额外等待，默认 1600ms（自点击开始计时）
 *   --timeout MS       单个等待条件超时，默认 15000ms
 *   --no-smoke         不跑默认冒烟：加载页面后按顺序执行 --wait/--click/--eval，再截图
 *   --click SEL        点击元素（可重复；在 --no-smoke 时按参数顺序执行）
 *   --wait COND        等待条件（可重复）：CSS 选择器（等它可见）或 JS 表达式；
 *                      以 "js:" 开头的按 JS 表达式处理
 *   --eval EXPR        在页面里执行任意表达式并打印结果（可重复，按参数顺序执行）
 *   --shot NAME        自定义截图名前缀；--no-smoke 时默认 custom；冒烟模式下给了才额外截图
 *   --chrome PATH      Chrome 可执行文件，默认 macOS 的 /Applications/Google Chrome.app/...
 *   --headful          有头模式（本地调试看画面用）
 *   --strict-network   把失败的网络请求（如 4xx/5xx）也计入错误、非零退出（默认只记录）
 *   --keep-profile     结束后保留临时 Chrome user-data-dir（调试用）
 *   --clean            开始前清掉输出目录里本工具生成过的 png / manifest.json
 *   --verbose          打印更多过程信息（CDP、Chrome stderr、静态请求等）
 *   --help, -h         显示帮助
 *
 * 约定：
 *   - 只写 --out 目录（默认 build/ui-shots/）和临时 Chrome profile；不改 src/、tests/、git 状态。
 *   - Chrome 用独立的临时 user-data-dir，不碰用户正在用的浏览器；退出前会 kill 掉 Chrome、
 *     关掉本地 HTTP 服务、删掉临时 profile（--keep-profile 时保留）。
 *   - 退出码：0 = 流程走通且无 JS console error / pageerror；1 = 参数、环境、流程或 JS 报错。
 *   - console.error / 未捕获异常会判失败；静态伺服下页面对 /api/room 的联机探测会 404，
 *     这属于网络资源日志（不是 JS 报错），默认只记录不判失败，需要严格时可加 --strict-network。
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");
const WEB_ROOT = path.join(REPO_ROOT, "src", "web");
const DEFAULT_OUT = path.join(REPO_ROOT, "build", "ui-shots");
const DEFAULT_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const DEFAULT_BASE = { width: 1280, height: 720 };
const DEFAULT_SIZES = [
  [1280, 720],
  [1440, 900],
  [390, 844],
  [844, 390],
];
const POLL_INTERVAL = 80; // 等待条件轮询间隔
const SETTLE_MS = 320; // 视口变化后等布局/过渡稳定

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

const USAGE = `ui-shot.mjs — 无头 Chrome 界面截图 / 交互自检工具（零依赖）

用法：
  node scripts/ui-shot.mjs [参数] [--wait/--click/--eval ...]

默认（不带 --no-smoke）：
  伺服 src/web → 打开 index.html → 截首页 4 种尺寸 → 点 #start-known-btn →
  等 #screen-game 显示 → 等发牌动画结束（约 1.6s）→ 截牌桌 4 种尺寸；
  记录 console error / pageerror，有 JS 报错则退出码非 0。

参数：
  --width N          基准视口宽，默认 1280
  --height N         基准视口高，默认 720
  --sizes LIST       冒烟尺寸，逗号分隔，默认 "1280x720,1440x900,390x844,844x390"
  --screens MODE     both | home | game，默认 both
  --out DIR          截图输出目录，默认 build/ui-shots
  --deal-wait MS     发牌动画额外等待，默认 1600
  --timeout MS       单个等待条件超时，默认 15000
  --no-smoke         只加载页面，按顺序执行 --wait/--click/--eval 后再截图
  --click SEL        点击元素（可重复）
  --wait COND        等待条件（可重复）：CSS 选择器（可见）或 JS 表达式（js: 前缀强制当表达式）
  --eval EXPR        执行任意 JS 表达式并打印结果（可重复）
  --shot NAME        自定义截图名前缀（--no-smoke 默认 custom）
  --chrome PATH      Chrome 可执行文件路径
  --headful          有头模式
  --strict-network   网络资源错误（4xx/5xx）也计入失败
  --keep-profile     保留临时 Chrome profile
  --clean            先清掉输出目录里本工具生成过的 png / manifest.json
  --verbose          更多过程信息
  --help, -h         显示本帮助

示例：
  node scripts/ui-shot.mjs --verbose
  node scripts/ui-shot.mjs --sizes "1280x720,1440x900" --screens game
  node scripts/ui-shot.mjs --no-smoke --click "#start-known-btn" --wait "#screen-game" --shot game
  node scripts/ui-shot.mjs --no-smoke --eval "document.title" --eval "window.__gd && window.__gd.phase"
`;

/* ============================== 小工具 ============================== */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 抛一个“预期内的失败”，main 里统一打印，不打整段堆栈。 */
function fail(message) {
  const error = new Error(message);
  error.fatal = true;
  throw error;
}

function truncate(text, max) {
  const value = String(text);
  return value.length > max ? `${value.slice(0, max)}…（已截断，共 ${value.length} 字）` : value;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** 展示路径：在当前目录下就显示相对路径，否则用绝对路径。 */
function displayPath(file) {
  const relative = path.relative(process.cwd(), file);
  return relative && !relative.startsWith("..") ? relative : file;
}

function parsePositiveInt(name, value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) fail(`${name} 需要一个正整数，收到：${value}`);
  return number;
}

/** 解析 "1280x720,390x844" 形式的尺寸列表；去重、保序。 */
function parseSizes(text) {
  const sizes = [];
  const seen = new Set();
  for (const part of String(text).split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const match = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(trimmed);
    if (!match) fail(`--sizes 里的尺寸格式不对：${trimmed}（应为 宽x高，如 1280x720）`);
    const width = parsePositiveInt("--sizes 宽", match[1]);
    const height = parsePositiveInt("--sizes 高", match[2]);
    const key = `${width}x${height}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sizes.push([width, height]);
  }
  if (!sizes.length) fail(`--sizes 是空的：${text}`);
  return sizes;
}

/* ============================== 参数解析 ============================== */

function parseArgs(argv) {
  const options = {
    width: null,
    height: null,
    sizes: null,
    screens: "both",
    out: null,
    dealWait: 1600,
    timeout: 15000,
    smoke: true,
    shot: null,
    actions: [], // 顺序保留：{ type: "wait" | "click" | "eval", value }
    chrome: DEFAULT_CHROME,
    headless: true,
    strictNetwork: false,
    keepProfile: false,
    clean: false,
    verbose: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    let token = argv[i];
    let inline = null;
    if (token.startsWith("--") && token.includes("=")) {
      inline = token.slice(token.indexOf("=") + 1);
      token = token.slice(0, token.indexOf("="));
    }
    // 取值：支持 --opt value 和 --opt=value 两种写法；下一个参数被吃掉后跳过。
    const takeValue = () => {
      if (inline !== null) return inline;
      if (i + 1 >= argv.length) fail(`${token} 需要一个参数值`);
      i += 1;
      return argv[i];
    };
    const rejectInline = () => {
      if (inline !== null) fail(`${token} 是开关参数，不需要值`);
    };
    switch (token) {
      case "--width":
        options.width = parsePositiveInt("--width", takeValue());
        break;
      case "--height":
        options.height = parsePositiveInt("--height", takeValue());
        break;
      case "--sizes":
        options.sizes = parseSizes(takeValue());
        break;
      case "--screens": {
        const value = takeValue();
        if (!["both", "home", "game"].includes(value)) fail(`--screens 只能是 both / home / game，收到：${value}`);
        options.screens = value;
        break;
      }
      case "--out":
        options.out = takeValue();
        break;
      case "--deal-wait":
        options.dealWait = parsePositiveInt("--deal-wait", takeValue());
        break;
      case "--timeout":
        options.timeout = parsePositiveInt("--timeout", takeValue());
        break;
      case "--no-smoke":
        rejectInline();
        options.smoke = false;
        break;
      case "--click":
        options.actions.push({ type: "click", value: takeValue() });
        break;
      case "--wait":
        options.actions.push({ type: "wait", value: takeValue() });
        break;
      case "--eval":
        options.actions.push({ type: "eval", value: takeValue() });
        break;
      case "--shot":
        options.shot = takeValue();
        break;
      case "--chrome":
        options.chrome = takeValue();
        break;
      case "--headful":
        rejectInline();
        options.headless = false;
        break;
      case "--strict-network":
        rejectInline();
        options.strictNetwork = true;
        break;
      case "--keep-profile":
        rejectInline();
        options.keepProfile = true;
        break;
      case "--clean":
        rejectInline();
        options.clean = true;
        break;
      case "--verbose":
        rejectInline();
        options.verbose = true;
        break;
      case "--help":
      case "-h":
        rejectInline();
        options.help = true;
        break;
      default:
        fail(`未知参数：${token}（用 --help 查看用法）`);
    }
  }

  if (options.shot) {
    if (/[\\/]/.test(options.shot)) fail(`--shot 只能是文件名前缀，不能带路径分隔符：${options.shot}`);
    options.shot = options.shot.replace(/\.png$/i, "");
  }
  return options;
}

/* ============================== CDP 客户端 ============================== */

/** 一个极简的 Chrome DevTools Protocol 客户端：请求/响应配 id，事件按 method 分发。 */
class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    ws.addEventListener("message", (event) => this.handleMessage(event));
    ws.addEventListener("close", () => {
      this.closed = true;
      for (const [id, pending] of this.pending) {
        pending.reject(new Error(`CDP 连接已断开（等待 ${pending.method}）`));
        this.pending.delete(id);
      }
    });
  }

  handleMessage(event) {
    let message;
    try {
      const text = typeof event.data === "string" ? event.data : Buffer.from(event.data).toString("utf8");
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (message.id !== undefined) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) {
        const error = new Error(`${pending.method} 失败：${message.error.message}${message.error.data ? `（${message.error.data}）` : ""}`);
        error.cdp = message.error;
        pending.reject(error);
      } else {
        pending.resolve(message.result || {});
      }
      return;
    }
    const handlers = this.listeners.get(message.method);
    if (handlers) {
      for (const handler of [...handlers]) {
        try {
          handler(message.params || {}, message.sessionId);
        } catch {
          /* 事件处理函数自己的异常不能影响主流程 */
        }
      }
    }
  }

  send(method, params = {}, sessionId) {
    if (this.closed) return Promise.reject(new Error("CDP 连接已关闭"));
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      try {
        this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(handler);
    return () => this.listeners.get(method)?.delete(handler);
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* 已经断了就算了 */
    }
  }
}

function connectWebSocket(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let socket;
    try {
      socket = new WebSocket(url);
    } catch (error) {
      reject(new Error(`无法连接 CDP WebSocket：${error.message}`));
      return;
    }
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        socket.close();
      } catch {
        /* ignore */
      }
      reject(new Error(`连接 CDP WebSocket 超时（${url}）`));
    }, timeoutMs);
    socket.addEventListener("open", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(socket);
    });
    socket.addEventListener("error", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`CDP WebSocket 连接失败（${url}）`));
    });
  });
}

/* ============================== 页面异常采集 ============================== */

/** 把 Runtime.RemoteObject 变成人类可读的一行文字。 */
function describeRemoteObject(object) {
  if (!object) return String(object);
  if (object.type === "string") return object.value ?? "";
  if (Object.prototype.hasOwnProperty.call(object, "value")) {
    if (typeof object.value === "string") return object.value;
    try {
      return truncate(JSON.stringify(object.value), 800);
    } catch {
      return String(object.value);
    }
  }
  if (object.unserializableValue !== undefined) return String(object.unserializableValue);
  if (object.description) return truncate(object.description.split("\n")[0], 500);
  return object.type || "?";
}

function formatExceptionDetails(details) {
  if (!details) return "未知异常";
  const description = details.exception?.description || "";
  const text = details.text || "";
  const message = description || text || "未知异常";
  return truncate(message, 1200);
}

function installCollectors(ctx) {
  // console.error / console.assert
  ctx.on("Runtime.consoleAPICalled", (params) => {
    const type = params.type || "log";
    const text = (params.args || []).map(describeRemoteObject).join(" ");
    if (type === "error" || type === "assert") {
      ctx.consoleErrors.push({ kind: `console.${type}`, text: text || "（无输出）" });
    } else if (type === "warning") {
      ctx.warnings.push(`console.warning：${truncate(text, 400)}`);
    }
  });
  // 未捕获异常 / pageerror
  ctx.on("Runtime.exceptionThrown", (params) => {
    const details = params.exceptionDetails || {};
    ctx.pageErrors.push({
      kind: "pageerror",
      text: formatExceptionDetails(details),
      url: details.url || "",
      line: details.lineNumber ?? 0,
      column: details.columnNumber ?? 0,
    });
  });
  // Log 域：网络资源加载失败（4xx/5xx / 断网）等
  ctx.on("Log.entryAdded", (params) => {
    const entry = params.entry || {};
    const level = entry.level || "info";
    const source = entry.source || "other";
    if (level === "error" && source === "network") {
      ctx.networkErrors.push({
        kind: "network",
        text: truncate(entry.text || "网络请求失败", 600),
        url: entry.url || "",
      });
    } else if (level === "error") {
      ctx.logErrors.push({
        kind: `log.${source}`,
        text: truncate(entry.text || "", 600),
        url: entry.url || "",
      });
    }
  });
  ctx.on("Inspector.targetCrashed", () => {
    ctx.warnings.push("页面进程崩溃（Inspector.targetCrashed）");
  });
}

/* ============================== 静态伺服 ============================== */

function startStaticServer(ctx) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (request, response) => {
      let pathname = "/";
      try {
        pathname = decodeURIComponent(new URL(request.url, "http://ui-shot.local").pathname);
      } catch {
        pathname = "/";
      }
      let status = 200;
      try {
        if (pathname.endsWith("/")) pathname += "index.html";
        const filePath = path.resolve(WEB_ROOT, `.${pathname}`);
        const relative = path.relative(WEB_ROOT, filePath);
        if (relative.startsWith("..") || path.isAbsolute(relative)) {
          status = 403;
          response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
          response.end("403 Forbidden\n");
          return;
        }
        const body = await readFile(filePath);
        const type = MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
        response.writeHead(200, {
          "Content-Type": type,
          "Content-Length": body.length,
          "Cache-Control": "no-store",
        });
        response.end(body);
      } catch {
        status = 404;
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        response.end(`404 Not Found: ${pathname}\n`);
      } finally {
        if (ctx.requests.length >= 300) ctx.requests.shift();
        ctx.requests.push({ method: request.method, path: pathname, status });
        if (ctx.verbose) console.log(`[serve] ${request.method} ${pathname} → ${status}`);
      }
    });
    server.on("error", (error) => reject(new Error(`本地静态服务启动失败：${error.message}`)));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      ctx.server = server;
      ctx.serverPort = address.port;
      ctx.serverUrl = `http://127.0.0.1:${address.port}/index.html`;
      console.log(`[ui-shot] 本地服务: ${ctx.serverUrl}（根目录 src/web）`);
      resolve(server);
    });
  });
}

/* ============================== Chrome 启动 / 退出 ============================== */

function findFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function chromeStderrTail(ctx) {
  const text = (ctx.chromeStderr || "").trim();
  if (!text) return "";
  const tail = text.split("\n").slice(-12).join("\n");
  return `\n  Chrome stderr（末尾）:\n${tail.replace(/^/gm, "    ")}`;
}

async function launchChrome(ctx) {
  const { opts } = ctx;
  if (!existsSync(opts.chrome)) {
    fail(`找不到 Chrome：${opts.chrome}\n  可以用 --chrome 指定 Chrome 可执行文件路径`);
  }
  ctx.profileDir = await mkdtemp(path.join(os.tmpdir(), "guandan-ui-shot-"));
  const port = await findFreePort();
  const args = [
    opts.headless ? "--headless=new" : null,
    `--remote-debugging-port=${port}`,
    "--remote-allow-origins=*",
    `--user-data-dir=${ctx.profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-component-update",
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
    "--window-size=1280,720",
    "about:blank",
  ].filter(Boolean);

  ctx.chrome = spawn(opts.chrome, args, { stdio: ["ignore", "ignore", "pipe"] });
  ctx.chrome.on("error", (error) => {
    ctx.chromeSpawnError = error;
  });
  ctx.chrome.stderr.setEncoding("utf8");
  ctx.chrome.stderr.on("data", (chunk) => {
    ctx.chromeStderr = (ctx.chromeStderr + chunk).slice(-8000);
    if (opts.verbose) process.stderr.write(`[chrome] ${chunk}`);
  });

  const deadline = Date.now() + Math.max(15000, opts.timeout);
  let version = null;
  while (Date.now() < deadline) {
    if (ctx.chromeSpawnError) fail(`Chrome 进程启动失败：${ctx.chromeSpawnError.message}`);
    if (ctx.chrome.exitCode !== null) {
      fail(`Chrome 启动失败（退出码 ${ctx.chrome.exitCode}）${chromeStderrTail(ctx)}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) });
      if (response.ok) {
        version = await response.json();
        break;
      }
    } catch {
      /* 端口还没起来，继续等 */
    }
    await sleep(120);
  }
  if (!version) fail(`Chrome DevTools 端口 ${port} 在 ${opts.timeout}ms 内没有就绪${chromeStderrTail(ctx)}`);

  ctx.cdpPort = port;
  ctx.browserWsUrl = version.webSocketDebuggerUrl;
  ctx.chromeVersion = version.Browser || "unknown";
  console.log(`[ui-shot] Chrome: ${ctx.chromeVersion}${opts.headless ? "（headless）" : "（有头）"}`);
}

function waitForChildExit(child, timeoutMs) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => {
      child.removeListener("exit", onExit);
      resolve(false);
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    child.once("exit", onExit);
  });
}

/* ============================== 会话 / 页面操作 ============================== */

async function attachPage(ctx) {
  const socket = await connectWebSocket(ctx.browserWsUrl, 10000);
  ctx.browser = new CdpClient(socket);
  ctx.listeners = [];

  const { targetId } = await ctx.browser.send("Target.createTarget", { url: "about:blank" });
  ctx.targetId = targetId;
  const { sessionId } = await ctx.browser.send("Target.attachToTarget", { targetId, flatten: true });
  ctx.sessionId = sessionId;

  ctx.send = (method, params = {}) => ctx.browser.send(method, params, sessionId);
  ctx.on = (method, handler) => {
    const off = ctx.browser.on(method, (params, fromSession) => {
      if (fromSession === sessionId) handler(params);
    });
    ctx.listeners.push(off);
    return off;
  };

  installCollectors(ctx);
  await ctx.send("Page.enable");
  await ctx.send("Runtime.enable");
  await ctx.send("Log.enable");
}

function remoteValue(result) {
  if (!result) return undefined;
  if (Object.prototype.hasOwnProperty.call(result, "value")) return result.value;
  if (result.unserializableValue !== undefined) return result.unserializableValue;
  if (result.type === "undefined") return undefined;
  return result.description ?? undefined;
}

/** Runtime.evaluate：支持 await Promise；返回值自动转成 JS 值。 */
async function evaluate(ctx, expression, options = {}) {
  const params = {
    expression,
    returnByValue: true,
    awaitPromise: options.awaitPromise !== false,
    userGesture: !!options.userGesture,
    includeCommandLineAPI: false,
    silent: false,
  };
  let response;
  try {
    response = await ctx.send("Runtime.evaluate", params);
  } catch (error) {
    // 返回循环引用 / 超大对象时 Chrome 会拒绝 by value；退化成拿描述。
    if (/return by value|reference chain|Object couldn't/i.test(error.message)) {
      const fallback = await ctx.send("Runtime.evaluate", { ...params, returnByValue: false });
      if (fallback.exceptionDetails) fail(`页面执行出错：${formatExceptionDetails(fallback.exceptionDetails)}`);
      if (fallback.result?.objectId) {
        try {
          await ctx.send("Runtime.releaseObject", { objectId: fallback.result.objectId });
        } catch {
          /* ignore */
        }
      }
      return fallback.result?.description ?? "[对象无法按值返回]";
    }
    throw error;
  }
  if (response.exceptionDetails) fail(`页面执行出错：${formatExceptionDetails(response.exceptionDetails)}`);
  return remoteValue(response.result);
}

/** 页面上取一个可 JSON 序列化的快照（失败返回 null，不打断流程）。 */
async function evaluateJson(ctx, expression) {
  try {
    return await evaluate(ctx, expression);
  } catch (error) {
    ctx.warnings.push(`表达式执行失败：${expression}；${error.message}`);
    return null;
  }
}

function printable(value) {
  if (value === undefined) return "undefined";
  if (typeof value === "string") return truncate(JSON.stringify(value), 2000);
  try {
    const text = JSON.stringify(value);
    return text === undefined ? String(value) : truncate(text, 2000);
  } catch {
    return truncate(String(value), 2000);
  }
}

function selectorVisibleExpression(selector) {
  return `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    return el.getClientRects().length > 0;
  })()`;
}

async function waitForJs(ctx, expression, label, timeoutMs, options = {}) {
  const retryErrors = options.retryErrors !== false;
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await evaluate(ctx, expression, { awaitPromise: true });
      if (value) return value;
    } catch (error) {
      lastError = error;
      if (!retryErrors) throw error;
    }
    await sleep(POLL_INTERVAL);
  }
  const detail = lastError ? `；最后一次错误：${lastError.message}` : "";
  fail(`等待超时（${timeoutMs}ms）：${label}${detail}`);
}

async function waitForSelector(ctx, selector, timeoutMs) {
  await waitForJs(ctx, selectorVisibleExpression(selector), `元素可见：${selector}`, timeoutMs);
}

/** --wait 的条件：能当 CSS 选择器就等元素可见，否则当 JS 表达式轮询。 */
async function waitForCondition(ctx, condition) {
  const text = String(condition).trim();
  if (!text) fail("--wait 的条件是空的");
  if (text.startsWith("js:")) {
    await waitForJs(ctx, text.slice(3).trim(), text, ctx.opts.timeout);
    return;
  }
  let isSelector = false;
  try {
    isSelector = await evaluate(
      ctx,
      `(() => { try { document.querySelector(${JSON.stringify(text)}); return true; } catch (error) { return false; } })()`
    );
  } catch {
    isSelector = false;
  }
  if (isSelector) {
    await waitForSelector(ctx, text, ctx.opts.timeout);
  } else {
    await waitForJs(ctx, text, text, ctx.opts.timeout);
  }
}

async function clickSelector(ctx, selector) {
  const expression = `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error(${JSON.stringify(`找不到元素：${selector}`)});
    el.scrollIntoView({ block: "center", inline: "center" });
    if (typeof el.click === "function") {
      el.click();
    } else {
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
    }
    return true;
  })()`;
  try {
    await evaluate(ctx, expression, { userGesture: true });
  } catch (error) {
    fail(`点击 ${selector} 失败：${error.message}`);
  }
  console.log(`[click] ${selector}`);
}

/** 视口切换：手机尺寸（最短边 ≤ 500）自动开 mobile + touch 仿真。 */
async function setViewport(ctx, width, height) {
  const mobile = Math.min(width, height) <= 500;
  const params = { width, height, deviceScaleFactor: 1, mobile };
  if (mobile) {
    params.screenOrientation = {
      type: width >= height ? "landscapePrimary" : "portraitPrimary",
      angle: width >= height ? 90 : 0,
    };
  }
  await ctx.send("Emulation.setDeviceMetricsOverride", params);
  await ctx.send("Emulation.setTouchEmulationEnabled", mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
  ctx.viewport = { width, height, mobile };
  if (ctx.opts.verbose) console.log(`[viewport] ${width}x${height}${mobile ? "（mobile / touch）" : ""}`);
  await settle(ctx);
}

/** 等两帧 + 一小段过渡时间，避免截图截到布局/动画中间态。 */
async function settle(ctx) {
  try {
    await evaluate(
      ctx,
      "new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))))",
      { awaitPromise: true }
    );
  } catch {
    /* 页面可能还没开始加载；下面的 sleep 兜底 */
  }
  await sleep(SETTLE_MS);
}

/** 读 PNG 的 IHDR，确认截图有效并拿到实际像素尺寸。 */
function pngSize(buffer) {
  if (buffer.length < 24) return null;
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < signature.length; i += 1) {
    if (buffer[i] !== signature[i]) return null;
  }
  if (buffer.toString("ascii", 12, 16) !== "IHDR") return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function captureScreenshot(ctx, name, screen) {
  const { data } = await ctx.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false,
  });
  const buffer = Buffer.from(data, "base64");
  const size = pngSize(buffer);
  if (!size) fail(`截图 ${name} 不是有效的 PNG`);
  const file = path.join(ctx.outDir, `${name}.png`);
  await writeFile(file, buffer);
  const shot = {
    screen,
    name,
    width: ctx.viewport.width,
    height: ctx.viewport.height,
    actualWidth: size.width,
    actualHeight: size.height,
    bytes: buffer.length,
    file: displayPath(file),
  };
  ctx.screenshots.push(shot);
  if (size.width !== ctx.viewport.width || size.height !== ctx.viewport.height) {
    ctx.warnings.push(
      `截图 ${name}.png 的实际尺寸 ${size.width}x${size.height} 与视口 ${ctx.viewport.width}x${ctx.viewport.height} 不一致`
    );
  }
  console.log(`[shot] ${path.basename(shot.file)}（${size.width}x${size.height}, ${formatBytes(buffer.length)}）`);
  return shot;
}

/* ============================== 页面打开 ============================== */

async function openPage(ctx) {
  const { opts } = ctx;
  const [initialWidth, initialHeight] = opts.smoke ? ctx.sizes[0] : [ctx.base.width, ctx.base.height];
  await setViewport(ctx, initialWidth, initialHeight);
  const navigation = await ctx.send("Page.navigate", { url: ctx.serverUrl });
  if (navigation.errorText) fail(`页面打开失败：${navigation.errorText}`);
  await waitForJs(
    ctx,
    'document.readyState === "complete" && !!document.querySelector("#app")',
    "页面加载完成（readyState=complete 且 #app 存在）",
    opts.timeout
  );
  await waitForJs(
    ctx,
    "(document.fonts && document.fonts.ready) ? document.fonts.ready.then(() => true) : true",
    "字体加载完成",
    Math.min(opts.timeout, 8000)
  );
  console.log(`[ui-shot] 已打开 ${ctx.serverUrl}`);
}

/* ============================== 自定义动作 ============================== */

async function runActions(ctx) {
  if (!ctx.opts.actions.length) return;
  for (const action of ctx.opts.actions) {
    if (action.type === "wait") {
      await waitForCondition(ctx, action.value);
      console.log(`[wait] ${action.value}`);
    } else if (action.type === "click") {
      await clickSelector(ctx, action.value);
    } else if (action.type === "eval") {
      try {
        const value = await evaluate(ctx, action.value, { userGesture: true });
        ctx.evaluations.push({ expression: action.value, ok: true, value: printable(value) });
        console.log(`[eval] ${action.value} => ${printable(value)}`);
      } catch (error) {
        ctx.evaluations.push({ expression: action.value, ok: false, error: error.message });
        ctx.evalErrors.push({ kind: "eval", expression: action.value, text: error.message });
        console.error(`[eval] ${action.value} => 出错：${error.message}`);
      }
    }
  }
}

/* ============================== 默认冒烟流程 ============================== */

async function runSmoke(ctx) {
  const { opts } = ctx;
  console.log("[smoke] 打开首页，等待首页按钮…");
  await waitForSelector(ctx, "#start-known-btn", opts.timeout);
  console.log("[smoke] 首页就绪");

  if (opts.screens === "both" || opts.screens === "home") {
    for (const [width, height] of ctx.sizes) {
      await setViewport(ctx, width, height);
      await captureScreenshot(ctx, `home-${width}x${height}`, "home");
    }
  }
  if (opts.screens === "home") return;

  const [baseWidth, baseHeight] = ctx.sizes[0];
  await setViewport(ctx, baseWidth, baseHeight);
  const startedAt = Date.now();
  await clickSelector(ctx, "#start-known-btn");
  await waitForSelector(ctx, "#screen-game.is-active", opts.timeout);
  console.log("[smoke] 牌桌已显示，等待发牌…");
  await waitForJs(ctx, 'document.querySelectorAll("#big-hand .playing-card").length > 0', "手牌渲染完成", opts.timeout);
  await waitForJs(ctx, '!document.querySelector("#big-hand").classList.contains("is-dealing")', "发牌动画结束", opts.timeout);

  // 需求里的“约 1.6s”：动画类名消失可能偏早，再补齐总时长，视觉上更接近真正发完牌。
  const remaining = opts.dealWait - (Date.now() - startedAt);
  if (remaining > 0) await sleep(remaining);
  await settle(ctx);

  const snapshot = await evaluateJson(
    ctx,
    `(() => ({
      screen: document.querySelector("#screen-game")?.className || "",
      gameVisible: !!document.querySelector("#screen-game.is-active"),
      hasDebugGame: !!window.__gd,
      phase: window.__gd?.phase ?? null,
      turn: window.__gd?.turn ?? null,
      handCards: document.querySelectorAll("#big-hand .playing-card").length,
      trickCards: document.querySelectorAll("#trick-cards .playing-card").length,
    }))()`
  );
  if (snapshot) console.log(`[smoke] 牌桌状态 ${JSON.stringify(snapshot)}`);
  if (snapshot && !snapshot.hasDebugGame) ctx.warnings.push("window.__gd 调试入口不存在（仅记录，不判失败）");
  if (snapshot && !snapshot.gameVisible) ctx.warnings.push("#screen-game 未处于 is-active（仅记录）");

  for (const [width, height] of ctx.sizes) {
    await setViewport(ctx, width, height);
    await captureScreenshot(ctx, `game-${width}x${height}`, "game");
    // 手机横屏那一套样式把右上角的按钮改成了弹性布局：文字必须还在正中
    if (height <= 520 && width <= 1000) {
      const gaps = await evaluateJson(
        ctx,
        `(() => ["game-auto-btn", "flush-btn"].map((id) => {
          const el = document.getElementById(id);
          if (!el || !el.offsetParent) return null;
          const box = el.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(el);
          const text = range.getBoundingClientRect();
          return { id, dx: (text.left - box.left) - (box.right - text.right), dy: (text.top - box.top) - (box.bottom - text.bottom) };
        }).filter(Boolean))()`
      );
      for (const gap of gaps || []) {
        const off = Math.max(Math.abs(gap.dx), Math.abs(gap.dy));
        if (off > 1.5) ctx.checkFailures.push(`${width}x${height} 右上角「#${gap.id}」的文字没有居中：左右差 ${gap.dx.toFixed(1)}px，上下差 ${gap.dy.toFixed(1)}px`);
      }
    }
  }

  await setViewport(ctx, ctx.base.width, ctx.base.height);
  await checkAutoPlayPersists(ctx);
  await checkLevelASettlement(ctx);
}

/* 托管开了就一直是开的：回首页再“继续”，也该接着托管（用户反馈过：托管只管当局）。 */
async function checkAutoPlayPersists(ctx) {
  const { opts } = ctx;
  if (!(await evaluateJson(ctx, "!!window.__gd && !!window.__gdState"))) {
    ctx.warnings.push("没有 window.__gdState 调试入口，跳过“托管跨局”检查（仅记录）");
    return;
  }
  console.log("[smoke] 检查托管能不能跟着存档走…");
  const isAuto = () => evaluateJson(ctx, "!!window.__gdState.autoPlaying");
  await clickSelector(ctx, "#game-auto-btn");
  await waitForJs(ctx, "window.__gdState.autoPlaying === true", "点「托管」后进入托管", opts.timeout);
  const saved = await evaluateJson(ctx, "!!(window.__gdState.resumeInfo && window.__gdState.resumeInfo.ui && window.__gdState.resumeInfo.ui.autoPlaying)");
  if (!saved) ctx.checkFailures.push("开着托管时，存档里没有记下托管状态");
  const label = await evaluateJson(ctx, 'document.querySelector("#game-auto-btn")?.textContent || ""');
  if (label !== "取消托管") ctx.checkFailures.push(`托管以后右上角按钮应该写「取消托管」，现在写的是「${label}」`);

  await clickSelector(ctx, "#game-menu-btn");
  await clickSelector(ctx, "#menu-home-btn");
  await waitForJs(ctx, 'document.querySelector("#screen-home")?.classList.contains("is-active")', "回到首页", opts.timeout);
  await waitForJs(ctx, '!document.querySelector("#resume-btn")?.closest("[hidden]")', "首页出现「继续」", opts.timeout);
  if (await isAuto()) ctx.checkFailures.push("回到首页以后托管应该先关掉（首页上没有牌桌）");
  await clickSelector(ctx, "#resume-btn");
  await waitForJs(ctx, 'document.querySelector("#screen-game")?.classList.contains("is-active")', "继续牌局", opts.timeout);
  if (!(await isAuto())) ctx.checkFailures.push("「继续」上一局以后托管没有恢复");
  else console.log("  ✓ 托管 → 回首页 → 继续：托管还在");

  // 检查完关掉，后面的检查按“自己打”来进行
  if (await isAuto()) await clickSelector(ctx, "#game-auto-btn");
  await waitForJs(ctx, "window.__gdState.autoPlaying === false", "取消托管", opts.timeout);
}

/* 到 A 以后的结算。用户实际遇到过的情况：已经是 A，这一局打的是对方的 7，结果赢了（双下）。
   按规则整场不结束（要轮到自己打 A 才算），但结算上必须说清楚为什么，
   不能像以前那样写一句“升 3 级”就让人点“继续下一局”。 */
async function checkLevelASettlement(ctx) {
  const { opts } = ctx;
  if (!(await evaluateJson(ctx, "!!window.__gd && !!window.__gdDebug"))) {
    ctx.warnings.push("没有 window.__gd 调试入口，跳过“到 A 的结算”检查（仅记录）");
    return;
  }
  console.log("[smoke] 检查“到 A 以后没过 A”的结算说明…");
  await setViewport(ctx, ctx.base.width, ctx.base.height);
  await evaluate(
    ctx,
    `(() => {
      const g = window.__gd, s = window.__gdState;
      clearTimeout(s.aiTimer); clearTimeout(s.autoPassTimer); clearTimeout(s.resultTimer);
      g.teamLevels = [14, 7]; g.activeTeam = 1; g.level = 7; g.phase = "playing"; g.finishOrder = [];
      [0, 2, 3, 1].forEach((seat, i) => { g.players[seat].finishPlace = i + 1; g.players[seat].hand = []; g.finishOrder.push(seat); });
      g.completeRound();
      window.__gdDebug.refresh();
    })()`
  );
  await waitForSelector(ctx, "#settlement-overlay:not([hidden])", opts.timeout);
  await settle(ctx);
  const read = () =>
    evaluateJson(
      ctx,
      `(() => ({
        title: document.querySelector("#result-title")?.textContent || "",
        sub: document.querySelector("#result-sub")?.textContent || "",
        gain: document.querySelector("#result-upgrade .up-gain")?.textContent || "",
        tag0: document.querySelector("#level-tag-0")?.textContent || "",
        overflow: (() => { const m = document.querySelector(".result-modal"); return m ? m.scrollHeight - m.clientHeight : 0; })(),
      }))()`
    );
  let result = null;
  for (const [width, height] of ctx.sizes) {
    await setViewport(ctx, width, height);
    await captureScreenshot(ctx, `settle-A-${width}x${height}`, "custom");
    const at = await read();
    if (!result) result = at;
    const want = /不算打自己的 A/.test(at.sub) && /下一局我方打 A/.test(at.sub);
    const got = `「${at.sub}」/「${at.gain}」`;
    if (want && at.gain === "级别停在 A" && at.tag0 === "还没过 A") console.log(`  ✓ ${width}x${height}  ${got}`);
    else {
      console.log(`  ✗ ${width}x${height}  ${got} · 级别栏「${at.tag0}」`);
      ctx.checkFailures.push(`到 A 的结算没说清楚（${width}x${height}）：${got} · 级别栏「${at.tag0}」`);
    }
    if (at.overflow > 2) ctx.warnings.push(`到 A 的结算在 ${width}x${height} 下超出 ${at.overflow}px（要滚动才看得全）`);
  }
  console.log(`  标题「${result.title}」`);

  // 点“继续下一局”：下一局必须轮到我方打 A（打自己的 A 赢了才算过）。
  await setViewport(ctx, ctx.base.width, ctx.base.height);
  await clickSelector(ctx, "#result-continue-btn");
  await waitForJs(ctx, "window.__gd.handNumber === 2", "进入下一局", opts.timeout);
  const next = await evaluateJson(
    ctx,
    `({ level: window.__gd.level, activeTeam: window.__gd.activeTeam, tag0: document.querySelector("#level-tag-0")?.textContent || "" })`
  );
  if (next.level === 14 && next.activeTeam === 0 && next.tag0 === "本局打 A") {
    console.log(`  ✓ 下一局：我方打 A（级别栏「${next.tag0}」）`);
  } else {
    console.log(`  ✗ 下一局：${JSON.stringify(next)}`);
    ctx.checkFailures.push(`到 A 没过以后下一局应该轮到我方打 A：${JSON.stringify(next)}`);
  }

  // 轮到自己打 A 的那一局赢了（头游 + 三游）：整场必须结束。
  console.log("[smoke] 检查打自己的 A 赢了以后整场结束…");
  await evaluate(
    ctx,
    `(() => {
      const g = window.__gd, s = window.__gdState;
      clearTimeout(s.aiTimer); clearTimeout(s.autoPassTimer); clearTimeout(s.resultTimer);
      document.querySelector("#settlement-overlay").hidden = true;
      document.querySelector("#tribute-overlay").hidden = true;
      g.roundResult = null; g.phase = "playing"; g.finishOrder = [];
      [0, 1, 2, 3].forEach((seat, i) => { g.players[seat].finishPlace = i + 1; g.players[seat].hand = []; g.finishOrder.push(seat); });
      g.completeRound();
      window.__gdDebug.refresh();
    })()`
  );
  await waitForSelector(ctx, "#match-overlay:not([hidden])", opts.timeout);
  await settle(ctx);
  const done = await evaluateJson(
    ctx,
    `({ title: document.querySelector("#match-title")?.textContent || "", phase: window.__gd.phase, matchWinner: window.__gd.matchWinner })`
  );
  await captureScreenshot(ctx, `match-win-${ctx.base.width}x${ctx.base.height}`, "custom");
  if (done.title === "我方过 A！" && done.phase === "roundEnd" && done.matchWinner === 0) {
    console.log(`  ✓ 整场结束：「${done.title}」`);
  } else {
    console.log(`  ✗ 整场没结束：${JSON.stringify(done)}`);
    ctx.checkFailures.push(`打自己的 A 赢了以后整场应该结束：${JSON.stringify(done)}`);
  }
}

/* ============================== 自定义截图 ============================== */

async function runCustomShots(ctx) {
  const { opts } = ctx;
  if (opts.smoke && !opts.shot) return;
  const prefix = opts.shot || "custom";
  const sizes = !opts.smoke && opts.sizes ? ctx.sizes : [[ctx.base.width, ctx.base.height]];
  for (const [width, height] of sizes) {
    await setViewport(ctx, width, height);
    await captureScreenshot(ctx, `${prefix}-${width}x${height}`, "custom");
  }
}

/* ============================== 清理 ============================== */

async function cleanup(ctx) {
  if (!ctx) return;
  if (ctx.cleanupPromise) return ctx.cleanupPromise;
  ctx.cleanupPromise = (async () => {
    // 1) 断开 CDP
    try {
      if (ctx.listeners) ctx.listeners.forEach((off) => off());
      if (ctx.browser) ctx.browser.close();
    } catch {
      /* ignore */
    }
    await sleep(60);

    // 2) 关闭 Chrome（SIGTERM → SIGKILL）
    const child = ctx.chrome;
    if (child) {
      if (child.exitCode === null && child.signalCode === null) {
        try {
          child.kill("SIGTERM");
        } catch {
          /* 可能已经退出 */
        }
        const exited = await waitForChildExit(child, 4000);
        if (!exited) {
          try {
            child.kill("SIGKILL");
          } catch {
            /* ignore */
          }
          await waitForChildExit(child, 2000);
        }
      }
      if (child.exitCode !== null || child.signalCode !== null) {
        console.log(`[cleanup] Chrome 已退出（${child.signalCode ? `signal ${child.signalCode}` : `code ${child.exitCode}`}）`);
      } else {
        ctx.warnings.push("Chrome 进程可能没有完全退出");
      }
    }

    // 3) 关闭本地 HTTP 服务
    if (ctx.server) {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve();
        };
        ctx.server.close(finish);
        if (typeof ctx.server.closeAllConnections === "function") ctx.server.closeAllConnections();
        setTimeout(finish, 2000).unref();
      });
      console.log(`[cleanup] 本地服务已关闭（端口 ${ctx.serverPort}）`);
    }

    // 4) 删临时 Chrome profile
    if (ctx.profileDir) {
      if (ctx.opts.keepProfile) {
        console.log(`[cleanup] 已保留 Chrome profile：${ctx.profileDir}`);
      } else {
        try {
          await rm(ctx.profileDir, { recursive: true, force: true, maxRetries: 3 });
        } catch (error) {
          ctx.warnings.push(`删除临时 Chrome profile 失败：${error.message}（${ctx.profileDir}）`);
        }
      }
    }
  })();
  return ctx.cleanupPromise;
}

/* ============================== 结果输出 ============================== */

async function writeManifest(ctx, ok, fatal) {
  const manifest = {
    ok,
    mode: ctx.opts.smoke ? "smoke" : "custom",
    generatedAt: new Date().toISOString(),
    url: ctx.serverUrl || null,
    outputDir: displayPath(ctx.outDir),
    chrome: ctx.chromeVersion || null,
    headless: ctx.opts.headless,
    sizes: (ctx.opts.smoke ? ctx.sizes : ctx.sizes.length ? ctx.sizes : [[ctx.base.width, ctx.base.height]]).map(
      ([width, height]) => `${width}x${height}`
    ),
    screenshots: ctx.screenshots,
    evaluations: ctx.evaluations,
    consoleErrors: ctx.consoleErrors,
    pageErrors: ctx.pageErrors,
    evalErrors: ctx.evalErrors,
    networkErrors: ctx.networkErrors,
    logErrors: ctx.logErrors,
    warnings: ctx.warnings,
    checkFailures: ctx.checkFailures,
    fatal: fatal ? { message: fatal.message } : null,
    requests: ctx.requests,
  };
  try {
    await mkdir(ctx.outDir, { recursive: true });
    const file = path.join(ctx.outDir, "manifest.json");
    await writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`);
    return file;
  } catch (error) {
    ctx.warnings.push(`写 manifest.json 失败：${error.message}`);
    return null;
  }
}

function uniqueNetworkErrors(ctx) {
  const seen = new Set();
  const list = [];
  for (const item of ctx.networkErrors) {
    const key = `${item.url}|${item.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(item);
  }
  return list;
}

function printSummary(ctx, ok, fatal) {
  const lines = [];
  lines.push("");
  lines.push("—— 界面自检结果 ——");
  if (fatal) lines.push(`致命错误：${fatal.message}`);
  lines.push(`模式：${ctx.opts.smoke ? "默认冒烟" : "自定义"}${ctx.opts.smoke && ctx.opts.actions.length ? " + 自定义动作" : ""}`);
  if (ctx.screenshots.length) {
    lines.push(`截图：${ctx.screenshots.length} 张 → ${displayPath(ctx.outDir)}`);
    for (const shot of ctx.screenshots) {
      lines.push(`  ${shot.name}.png  ${shot.actualWidth}x${shot.actualHeight}  ${formatBytes(shot.bytes)}`);
    }
  } else {
    lines.push("截图：无");
  }
  lines.push(`JS console 错误：${ctx.consoleErrors.length}`);
  for (const item of ctx.consoleErrors) lines.push(`  - ${item.kind}: ${item.text.split("\n")[0]}`);
  lines.push(`JS pageerror：${ctx.pageErrors.length}`);
  for (const item of ctx.pageErrors) {
    lines.push(`  - ${item.text.split("\n")[0]}${item.url ? `（${item.url}:${item.line}）` : ""}`);
  }
  if (ctx.evalErrors.length) {
    lines.push(`表达式执行错误：${ctx.evalErrors.length}`);
    for (const item of ctx.evalErrors) lines.push(`  - ${item.expression} → ${item.text.split("\n")[0]}`);
  }
  const networkErrors = uniqueNetworkErrors(ctx);
  const networkNote = ctx.opts.strictNetwork ? "（--strict-network：计入失败）" : "（网络资源日志，不判失败；严格模式请加 --strict-network）";
  lines.push(`网络资源错误：${networkErrors.length}${networkErrors.length ? networkNote : ""}`);
  for (const item of networkErrors.slice(0, 8)) {
    lines.push(`  - ${item.text.split("\n")[0]}${item.url ? `  ${item.url}` : ""}`);
  }
  if (networkErrors.length > 8) lines.push(`  …还有 ${networkErrors.length - 8} 条`);
  if (ctx.checkFailures.length) {
    lines.push(`界面检查没通过：${ctx.checkFailures.length}`);
    for (const item of ctx.checkFailures) lines.push(`  - ${item}`);
  }
  if (ctx.warnings.length) {
    lines.push(`提示：${ctx.warnings.length} 条`);
    for (const warning of ctx.warnings.slice(0, 8)) lines.push(`  - ${warning}`);
  }
  lines.push("");
  lines.push(ok ? "结论：✅ 通过" : "结论：❌ 失败");
  lines.push("");
  console.log(lines.join("\n"));
}

/* ============================== 主流程 ============================== */

async function prepare(ctx) {
  await mkdir(ctx.outDir, { recursive: true });
  if (ctx.opts.clean) {
    const entries = await readdir(ctx.outDir).catch(() => []);
    const previous = new Set();
    try {
      const manifest = JSON.parse(await readFile(path.join(ctx.outDir, "manifest.json"), "utf8"));
      for (const shot of manifest.screenshots || []) {
        if (shot && typeof shot.name === "string") previous.add(`${shot.name}.png`);
      }
    } catch {
      /* 没有旧 manifest 就算了 */
    }
    for (const entry of entries) {
      // 本工具生成的截图都是 “前缀-宽x高.png”；先把旧的都清掉，避免尺寸变了留下过期图。
      if (previous.has(entry) || /^[A-Za-z0-9_.-]+-\d+x\d+\.png$/.test(entry) || entry === "manifest.json") {
        await unlink(path.join(ctx.outDir, entry)).catch(() => {});
      }
    }
    console.log(`[ui-shot] 已清理 ${displayPath(ctx.outDir)} 里的旧截图`);
  }
  await startStaticServer(ctx);
  await launchChrome(ctx);
  await attachPage(ctx);
  await openPage(ctx);
}

async function main() {
  if (typeof WebSocket === "undefined") {
    // 连 Chrome 用的 WebSocket 是 Node.js 22 才内置的；版本太旧时直接说清楚，别报一个看不懂的错
    console.error("✖ 这里的 Node.js 版本太旧：界面检查要用 Node.js 22 以上（现在没有内置的 WebSocket）");
    process.exitCode = 1;
    return;
  }
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`✖ ${error.message}`);
    console.error("");
    console.error("用 --help 查看用法。");
    process.exitCode = 1;
    return;
  }
  if (opts.help) {
    console.log(USAGE);
    return;
  }

  const base = {
    width: opts.width ?? DEFAULT_BASE.width,
    height: opts.height ?? DEFAULT_BASE.height,
  };
  const sizes =
    opts.sizes ??
    (opts.width !== null || opts.height !== null ? [[base.width, base.height]] : DEFAULT_SIZES.map(([width, height]) => [width, height]));

  const outDir = opts.out ? path.resolve(process.cwd(), opts.out) : DEFAULT_OUT;
  const ctx = {
    opts,
    base,
    sizes,
    outDir,
    server: null,
    serverPort: null,
    serverUrl: null,
    chrome: null,
    chromeStderr: "",
    chromeVersion: null,
    cdpPort: null,
    browserWsUrl: null,
    browser: null,
    listeners: [],
    sessionId: null,
    targetId: null,
    send: null,
    on: null,
    viewport: { width: base.width, height: base.height, mobile: false },
    profileDir: null,
    cleanupPromise: null,
    requests: [],
    screenshots: [],
    evaluations: [],
    consoleErrors: [],
    pageErrors: [],
    evalErrors: [],
    networkErrors: [],
    logErrors: [],
    warnings: [],
    checkFailures: [],
    verbose: opts.verbose,
  };

  const onSignal = async (signal) => {
    console.error(`\n收到 ${signal}，正在清理 Chrome 与本地服务…`);
    await cleanup(ctx);
    process.exit(130);
  };
  process.once("SIGINT", () => void onSignal("SIGINT"));
  process.once("SIGTERM", () => void onSignal("SIGTERM"));

  let fatal = null;
  try {
    console.log(`[ui-shot] 输出目录：${displayPath(outDir)}`);
    await prepare(ctx);
    if (opts.smoke) await runSmoke(ctx);
    if (opts.actions.length) await runActions(ctx);
    await runCustomShots(ctx);
  } catch (error) {
    fatal = error;
  } finally {
    await cleanup(ctx);
  }

  const jsErrorCount = ctx.consoleErrors.length + ctx.pageErrors.length + ctx.evalErrors.length;
  const networkFailure = opts.strictNetwork ? ctx.networkErrors.length : 0;
  const ok = !fatal && jsErrorCount === 0 && networkFailure === 0 && ctx.checkFailures.length === 0;

  await writeManifest(ctx, ok, fatal);
  printSummary(ctx, ok, fatal);
  process.exitCode = ok ? 0 : 1;

  // 兜底：别让 fetch / Chrome 留下的句柄把进程挂住。
  const forceExit = setTimeout(() => process.exit(ok ? 0 : 1), 250);
  forceExit.unref();
}

main().catch((error) => {
  console.error(`✖ 未处理的错误：${error.stack || error.message}`);
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 250).unref();
});
