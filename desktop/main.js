/* =========================================================
   掼蛋 · Windows / Linux 客户端外壳（Electron）
   和 macOS 的 Swift 外壳（src/mac/main.swift）做的是同样的事：
   1. 开一个窗口，把游戏网页（src/web）装进去；
   2. 网页要开联机房间时，在本进程里把 Node 服务器（server/server.js）跑起来，
      再把端口和局域网网址告诉网页。接口和 Mac 上完全一样：
      网页 → window.webkit.messageHandlers.guandan.postMessage({ type: "server-start" })
      外壳 → window.GDAppBridge.receive({ type: "server", ok, port, urls, ... })
   网页本身不需要知道自己跑在哪种外壳里。
   ========================================================= */
"use strict";
const { app, BrowserWindow, ipcMain, Menu, powerSaveBlocker, shell } = require("electron");
const fs = require("fs");
const path = require("path");

// 仓库根目录；打包后是 resources/app（electron-builder 按同样的目录结构打包）
const ROOT = path.resolve(__dirname, "..");
const WEB_ROOT = path.join(ROOT, "src", "web");
const SELFTEST = process.argv.includes("--selftest");

let win = null;
let server = null; // 已经开起来的内置服务器
let serverStarting = null;
let playingBlocker = null; // 在牌桌上：屏幕别自己关了
let hostingBlocker = null; // 开着房间：别让系统把这个 App 挂起（挂起了牌桌就不走，手机会掉线）
let selftestErrors = [];

/** 给网页回话。走的是主进程 → 页面，网页那边只认 window.GDAppBridge.receive()。 */
function send(payload) {
  if (!win || win.isDestroyed()) return;
  const json = JSON.stringify(JSON.stringify(payload));
  win.webContents
    .executeJavaScript(`window.GDAppBridge && window.GDAppBridge.receive(${json})`)
    .catch(() => {});
}

/** 网页要开联机房间（首页点“联机对局”）。开好了把端口和网址告诉它。 */
function startEmbeddedServer() {
  if (server) return replyServerInfo();
  if (serverStarting) return serverStarting.then(replyServerInfo, replyServerInfo);
  const dir = path.join(app.getPath("userData"), "server");
  fs.mkdirSync(dir, { recursive: true });
  serverStarting = Promise.resolve()
    .then(() => require(path.join(ROOT, "server", "server.js")).startServer({
      webRoot: WEB_ROOT,
      saveFile: path.join(dir, "Room.json"),
    }))
    .then((started) => {
      server = started;
      if (hostingBlocker == null) hostingBlocker = powerSaveBlocker.start("prevent-app-suspension");
      log(`联机房间已开：端口 ${started.port}，网址 ${started.urls.join(" ")}`);
    })
    .catch((error) => {
      serverStarting = null;
      log(`内置服务器没开起来：${error && error.message}`);
      send({ type: "server", ok: false, error: "内置联机服务器没有开起来" });
    });
  return serverStarting.then(replyServerInfo, replyServerInfo);
}

function replyServerInfo() {
  if (!server) return;
  send({
    type: "server",
    ok: true,
    port: server.port,
    addresses: lanAddresses(),
    urls: server.urls,
    code: server.host && server.host.table ? server.host.table.code : "",
    ownerKey: "",
  });
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(require("os").networkInterfaces())) {
    for (const item of list || []) {
      if (item.family === "IPv4" && !item.internal && !item.address.startsWith("169.254.")) out.push(item.address);
    }
  }
  return out;
}

/** 网页发来的消息。 */
ipcMain.handle("native", (event, payload) => {
  if (!win || event.sender !== win.webContents) return false;
  if (!payload || typeof payload !== "object") return false;
  if (payload.type === "server-start") startEmbeddedServer();
  else if (payload.type === "table-visible") {
    // 牌局进行中别让屏幕自己关；回到首页 / 大厅就放开
    if (payload.visible && playingBlocker == null) playingBlocker = powerSaveBlocker.start("prevent-display-sleep");
    else if (!payload.visible && playingBlocker != null) {
      powerSaveBlocker.stop(playingBlocker);
      playingBlocker = null;
    }
  }
  // haptic（震动）：电脑上没有可震的，忽略
  return true;
});

function log(text) {
  console.log(`[Guandan] ${text}`);
}

/** 记住上次关闭时窗口的位置和大小。 */
const stateFile = () => path.join(app.getPath("userData"), "window.json");
function savedBounds() {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), "utf8"));
  } catch (e) {
    return null;
  }
}
function saveBounds() {
  if (!win || win.isDestroyed()) return;
  try {
    fs.writeFileSync(stateFile(), JSON.stringify(win.getNormalBounds()));
  } catch (e) {}
}

function createWindow() {
  const bounds = savedBounds();
  win = new BrowserWindow({
    minWidth: 960,
    minHeight: 600,
    x: bounds && Number.isFinite(bounds.x) ? bounds.x : undefined,
    y: bounds && Number.isFinite(bounds.y) ? bounds.y : undefined,
    width: bounds && bounds.width > 0 ? bounds.width : 1280,
    height: bounds && bounds.height > 0 ? bounds.height : 800,
    title: "掼蛋",
    backgroundColor: "#0b1f17",
    show: !SELFTEST,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      autoplayPolicy: "no-user-gesture-required",
    },
  });
  win.loadFile(path.join(WEB_ROOT, "index.html"));
  win.webContents.setWindowOpenHandler(({ url }) => {
    // 页面里的外部链接（比如说明里的网址）交给系统浏览器打开
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    // 只许待在游戏页面里；联机是页面自己发请求，不需要跳转
    if (!url.startsWith("file://")) event.preventDefault();
  });
  win.webContents.on("render-process-gone", (_event, details) => log(`网页进程退出了：${details.reason}`));
  win.webContents.on("console-message", (event) => {
    // 开发模式下 Electron 自己会打一条“安全警告”，不算页面报错
    if (SELFTEST && event.level === "error" && !event.message.includes("Electron Security Warning")) {
      selftestErrors.push(event.message);
    }
  });
  // 几个 Windows 上没有菜单也要有的快捷键：F11 全屏、Ctrl+R 重来
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11") {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    } else if (input.key === "r" && input.control && !input.alt && !input.shift) {
      win.webContents.reload();
      event.preventDefault();
    }
  });
  win.on("close", saveBounds);
  win.on("closed", () => {
    win = null;
  });
  win.webContents.on("did-finish-load", () => {
    if (SELFTEST) selftest();
  });
}

/* ----------------------------- 自检（打包后 / CI 里跑） ----------------------------- */

/** 在窗口里真实走一遍：首页 → 开联机房间 → 局域网接口 → 入座 → 回首页开一局。成功退出码 0。 */
async function selftest() {
  const js = (code) => win.webContents.executeJavaScript(code);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (code, label, tries = 150) => {
    for (let i = 0; i < tries; i++) {
      if (win.isDestroyed()) throw new Error("窗口没了");
      if (await js(code)) return true;
      await sleep(100);
    }
    throw new Error(`等不到：${label}`);
  };
  const step = (text) => console.log(`selftest: ${text}`);
  let code = 0;
  try {
    await until("!!(window.__gdState && document.querySelector('#start-online-btn'))", "首页");
    step("首页就绪");
    await js("document.querySelector('#start-online-btn').click()");
    await until("(window.__gdDebug.online.status() || {}).connected", "内置服务器 + 联机");
    const url = await js("document.querySelector('#lobby-url')?.value || ''");
    if (!/^http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/$/.test(url)) throw new Error(`大厅没显示出局域网网址：${url}`);
    step(`联机房间 ${url} 房间号 ${server && server.host && server.host.table.code}`);
    const local = server.localUrl;
    const room = await (await fetch(`${local}api/room`)).json();
    if (!room.room || !room.room.code) throw new Error("局域网接口 /api/room 不对");
    const html = await (await fetch(local)).text();
    if (!html.includes("<title>")) throw new Error("局域网取不到首页");
    step("手机用这个网址能拿到房间信息和页面");
    await js("document.querySelector('#lobby-name').value = '自检'; document.querySelector('#lobby-join-btn').click()");
    await until("(window.__gdDebug.online.status() || {}).humans >= 1", "入座");
    step("入座成功");
    await js("document.querySelector('#lobby-back-btn').click()");
    await sleep(300);
    await until("window.__gdState.screen === 'home'", "回到首页");
    await js("document.querySelector('#start-known-btn').click()");
    await until("window.__gd && window.__gd.phase === 'playing' && document.querySelectorAll('#big-hand .playing-card').length === 27", "发牌");
    step("单机牌局发牌正常");
    if (selftestErrors.length) throw new Error(`页面有报错：${selftestErrors.slice(0, 3).join(" | ")}`);
    step("全部通过");
  } catch (error) {
    code = 1;
    console.error(`selftest 失败：${error && error.message}`);
    if (selftestErrors.length) console.error(`页面报错：${selftestErrors.slice(0, 5).join(" | ")}`);
  }
  app.exit(code);
}

/* ----------------------------- 生命周期 ----------------------------- */

// 只开一个：两个窗口抢同一个端口和同一份联机存档会乱
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.commandLine.appendSwitch("lang", "zh-CN");
  app.whenReady().then(() => {
    if (process.platform === "win32") app.setAppUserModelId(app.name);
    Menu.setApplicationMenu(null);
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}
app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => {
  if (playingBlocker != null) powerSaveBlocker.stop(playingBlocker);
  if (hostingBlocker != null) powerSaveBlocker.stop(hostingBlocker);
  if (server) server.close();
});
process.on("uncaughtException", (error) => {
  console.error("[Guandan] 没接住的错误：", error);
});
