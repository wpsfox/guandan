#!/usr/bin/env node
/* =========================================================
   掼蛋 · 联机服务器（Node，不需要安装任何第三方包）
   做两件事：
   1. 把游戏网页发给来访问的手机、电脑；
   2. 提供房间接口（见 src/web/js/host.js），并定时让牌桌往前走。
   用法：node server/server.js [--port 5278] [--code 7K3M] [--difficulty standard] [--save /path/to/room.json]
   App 里的内置服务器做的是同样的事，只是外壳用的是 Swift。
   ========================================================= */
"use strict";
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const WEB_ROOT = path.join(ROOT, "src", "web");
const H = require(path.join(ROOT, "src", "web", "js", "host.js"));

const DEFAULT_PORT = 5278;
const POLL_WAIT = 6000; // 轮询最多压多久（毫秒）。也就是客户端的“心跳”间隔，和 App 里的内置服务器保持一致
const MAX_BODY = 32 * 1024;
const TICK_MS = 250;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};
const NO_CACHE = new Set([".html", ".js", ".css", ".webmanifest"]);

function sendJSON(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(data),
    "Access-Control-Allow-Origin": "*",
  });
  res.end(data);
}

/** 读请求体，最多 MAX_BODY 字节；超了就返回 null（内容丢掉不读）。 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(tooLarge ? null : Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list || []) {
      if (item.family === "IPv4" && !item.internal && !item.address.startsWith("169.254.")) out.push(item.address);
    }
  }
  return out;
}

/**
 * 建一个服务器。options: { port, host, pollWait, webRoot, table, log }
 * 返回 Promise<server>，server.port / server.urls 可以用来显示地址。
 */
function startServer(options = {}) {
  const webRoot = options.webRoot || WEB_ROOT;
  const saveFile = options.saveFile && path.resolve(options.saveFile);
  if (saveFile && (saveFile === path.resolve(webRoot) || saveFile.startsWith(path.resolve(webRoot) + path.sep))) {
    return Promise.reject(new Error("联机存档必须放在网页目录之外"));
  }
  let snapshot;
  if (saveFile && fs.existsSync(saveFile)) {
    try {
      snapshot = JSON.parse(fs.readFileSync(saveFile, "utf8"));
    } catch (error) {
      console.warn("无法读取联机存档，将打开新房间：", error.message);
    }
  }
  const host = H.createHost({
    table: options.table, code: options.code, difficulty: options.difficulty, snapshot,
    onSave: saveFile ? (state) => {
      const pending = `${saveFile}.${process.pid}.tmp`;
      try {
        fs.writeFileSync(pending, JSON.stringify(state), { mode: 0o600 });
        fs.renameSync(pending, saveFile);
      } catch (error) {
        console.warn("联机存档写入失败：", error.message);
      }
    } : null,
  });
  const pollWait = options.pollWait || POLL_WAIT;
  const pending = new Set(); // 压着的轮询请求

  const answer = (item) => {
    pending.delete(item);
    clearTimeout(item.timer);
    if (item.res.writableEnded) return;
    const out = host.pollBody(item.id, item.since);
    sendJSON(item.res, out.status, out.body);
  };
  // 牌桌一有变化，就把压着的轮询都看一遍
  const flush = () => {
    for (const item of Array.from(pending)) {
      if (host.pollReady(item.id, item.since)) answer(item);
    }
  };

  const server = http.createServer((req, res) => {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "600",
    };
    let url;
    try {
      url = new URL(req.url, "http://localhost");
    } catch (e) {
      sendJSON(res, 400, { error: "网址不对" });
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch (e) {
      sendJSON(res, 400, { error: "网址不对" });
      return;
    }

    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      res.end();
      return;
    }

    if (pathname.startsWith("/api/")) {
      const target = pathname + url.search;
      if (req.method === "GET" && pathname === "/api/poll") {
        const result = host.poll({
          id: url.searchParams.get("id"),
          token: url.searchParams.get("token"),
          since: url.searchParams.get("since"),
          back: url.searchParams.get("back"),
        });
        if (!result.wait) {
          sendJSON(res, result.status, result.body);
          return;
        }
        // 暂时没有新数据：把请求压着，有变化时再回答
        const item = { res, id: result.id, since: result.since, timer: null };
        item.timer = setTimeout(() => answer(item), pollWait);
        pending.add(item);
        req.on("close", () => {
          pending.delete(item);
          clearTimeout(item.timer);
        });
        return;
      }
      readBody(req)
        .then((text) => {
          if (text === null) {
            sendJSON(res, 413, { error: "请求太大" });
            return;
          }
          let body = null;
          if (text) {
            try {
              body = JSON.parse(text);
            } catch (e) {
              sendJSON(res, 400, { error: "数据格式不对" });
              return;
            }
          }
          const out = host.handle(req.method, target, body);
          // 把局域网网址告诉页面：大厅里要显示给手机用的网址
          if (out.body && out.body.room) out.body.room.urls = server.urls || [];
          if (out.body && out.body.view && out.body.view.room) out.body.view.room.urls = server.urls || [];
          if (!res.writableEnded) sendJSON(res, out.status, out.body);
          flush();
        })
        .catch((error) => {
          if (!res.writableEnded) sendJSON(res, error.status || 500, { error: "服务器没听懂" });
        });
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("只支持 GET");
      return;
    }
    serveStatic(pathname, res, webRoot);
  });

  // 空着的连接多留一会儿（Node 默认 5 秒就关）。关得太快，手机下一次发操作时
  // 可能正好撞上服务器在关这条连接，白白报一次“连接失败”。
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 70000;
  server.on("connection", (socket) => {
    socket.setKeepAlive(true, 5000); // 对方悄悄没了（走出 Wi-Fi 范围、没电）时好早点发现
    socket.setNoDelay(true); // 出牌请求别被 Nagle 合包拖慢
  });

  server.on("close", () => {
    for (const item of Array.from(pending)) answer(item);
    clearInterval(timer);
  });
  const timer = setInterval(() => {
    if (host.tick()) flush();
  }, TICK_MS);

  return new Promise((resolve, reject) => {
    const tryPort = (port, attemptsLeft) => {
      server.once("error", (error) => {
        if (error.code === "EADDRINUSE" && attemptsLeft > 0) {
          tryPort(port + 1, attemptsLeft - 1);
        } else {
          reject(error);
        }
      });
      server.listen(port, options.host || "0.0.0.0", () => {
        server.port = server.address().port;
        server.host = host;
        server.urls = lanAddresses().map((address) => `http://${address}:${server.port}/`);
        server.localUrl = `http://127.0.0.1:${server.port}/`;
        resolve(server);
      });
    };
    tryPort(options.port == null ? DEFAULT_PORT : options.port, options.tries == null ? 9 : options.tries);
  });
}

/** 把网页文件发出去。只发 webRoot 里的文件，不让人读到别处。 */
function serveStatic(pathname, res, webRoot) {
  // 网址里带控制字符（比如空字节）：不是来要网页的，直接回 404，别让文件系统报错、请求挂着不回话
  if (/[\u0000-\u001f\u007f]/.test(pathname)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end("没有这个文件");
    return;
  }
  let file = path.normalize(path.join(webRoot, pathname));
  if (file !== webRoot && !file.startsWith(webRoot + path.sep)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("不行");
    return;
  }
  fs.stat(file, (error, stat) => {
    if (!error && stat.isDirectory()) file = path.join(file, "index.html");
    fs.readFile(file, (readError, data) => {
      if (readError) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        res.end("没有这个文件");
        return;
      }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Content-Length": data.length,
        "Cache-Control": NO_CACHE.has(ext) ? "no-cache" : "max-age=3600",
      });
      res.end(data);
    });
  });
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--port") out.port = Number(argv[++i]);
    else if (arg === "--code") out.code = String(argv[++i] || "").toUpperCase();
    else if (arg === "--difficulty") out.difficulty = argv[++i];
    else if (arg === "--save") out.saveFile = argv[++i];
  }
  return out;
}

module.exports = { startServer, serveStatic, lanAddresses, DEFAULT_PORT, MIME };

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  // 服务器是给一家人开着玩的：万一哪里出了岔子，记下来、接着跑，别让所有人的牌局都断了
  const survive = (where) => (error) => {
    console.error(`[${new Date().toLocaleTimeString("zh-CN", { hour12: false })}] ${where}出错（已经接着运行）：`, error && error.stack ? error.stack : error);
  };
  process.on("uncaughtException", survive("服务器"));
  process.on("unhandledRejection", survive("服务器"));
  startServer(args)
    .then((server) => {
      const code = server.host.table.code;
      console.log("掼蛋联机服务器已经启动。保持这个窗口开着，其他人就能进来。");
      console.log(`  房间号：${code}`);
      console.log(`  本机打开：${server.localUrl}`);
      for (const url of server.urls) console.log(`  同一个 Wi-Fi 下，手机打开：${url}`);
      if (!server.urls.length) console.log("  （现在没有连上局域网，别的设备进不来）");
      console.log("  停止：按 Control + C");
    })
    .catch((error) => {
      console.error("启动失败：", error.message);
      process.exit(1);
    });
}
