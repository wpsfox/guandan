/* =========================================================
   掼蛋 · 联机连接层
   只管和服务器说话：入座、发操作、等新数据。不知道牌怎么打、界面怎么画。
   等新数据用的是“长轮询”：发一个请求，服务器有新数据才回答；
   没有就压着最多八秒，再回一个空的，客户端马上再问。

   家里的 Wi-Fi 不会一直很稳，所以这一层处处按“会断”来设计：
   - 十四秒没回音就当这一问丢了，马上重新问（不等浏览器自己的超时，那要几十秒）；
   - 断了一下下不惊动界面，持续一秒半以上才说“连接中断”；
   - 点“出牌”时请求丢了，自动补发一次；
   - 手机锁屏、切到别的 App 时告诉服务器“我暂离了”，回来马上对齐；
   - 服务器换了端口（App 重开时原来的端口还没放开），也能自己找回来。
   ========================================================= */
(function (root) {
  "use strict";

  const STORE_KEY = "guandan.online.v1";
  const HOLD_MS = 6000; // 服务器最多把一问压多久（和服务器里的设置一致）
  const WATCHDOG_MS = HOLD_MS + 4000; // 服务器最多压 6 秒；再多等 4 秒没回音，就当这一问丢了
  const STATUS_DELAY = 2500; // 断了这么久才告诉界面（Wi-Fi 抖一下不算掉线）
  const LOG_KEEP = 40; // 记下最近这么多条连接情况，出了问题好查
  const PORTS = [5278, 5279, 5280, 5281, 5282, 5283, 5284, 5285, 5286, 5287]; // 服务器可能用的端口（5278 被占就往后挪）
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // 身份记两份：sessionStorage 跟着这个窗口走，localStorage 跟着这台设备走。
  // 先看窗口里的——这样同一台电脑开两个窗口，可以各当一个人。
  function readStore(storage) {
    try {
      const data = JSON.parse(storage && storage.getItem(STORE_KEY));
      return data && typeof data === "object" ? data : {};
    } catch (e) {
      return {};
    }
  }

  function writeStore(storage, all) {
    try {
      storage && storage.setItem(STORE_KEY, JSON.stringify(all));
    } catch (e) {}
  }

  function loadSaved() {
    return { ...readStore(root.localStorage), ...readStore(root.sessionStorage) };
  }

  function storeSaved(all) {
    writeStore(root.sessionStorage, all);
    writeStore(root.localStorage, all);
  }

  function stamp(date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  /**
   * 网页是用 https 打开的、房间却是 http 的（比如放在网上的在线版里，输入家里的房间网址）：
   * 浏览器不让 https 的网页去访问 http 的地址，直接连是连不上的。这时干脆把整个页面搬到房间主机
   * 自己的网页上，带着名字和头像——那边的网页看到网址里的 moved=lan 会自动入座（见界面里的 autoEnterRoom）。
   * 用不着搬的时候返回 null：网页本来就是 http 的、房间也是 https 的、网址不对。
   * player: { name, avatar }
   */
  function lanJump(pageHref, base, player) {
    try {
      const page = new URL(pageHref);
      const room = new URL(base);
      if (page.protocol !== "https:" || room.protocol !== "http:") return null;
      const target = new URL(room.origin);
      const params = new URLSearchParams();
      params.set("moved", "lan");
      params.set("name", String((player && player.name) || "").slice(0, 8));
      params.set("avatar", String(player && player.avatar != null ? player.avatar : 0));
      target.search = params.toString();
      return target.href;
    } catch (e) {
      return null;
    }
  }

  /**
   * 建一个连接。options: { onState(view), onStatus(connected), onLost(), onMoved(base) }
   * 用法：net.base = 网址 → net.join({ name, avatar }) → net.start()
   */
  function create(options = {}) {
    // 各种等待的时间。正常情况都用上面的默认值；测试里可以调小，不用真的等十几秒。
    const timing = {
      holdMs: HOLD_MS,
      watchdogMs: WATCHDOG_MS,
      statusDelayMs: STATUS_DELAY,
      retryMs: 600, // 第一次重试前歇多久，之后一次比一次长
      retryMaxMs: 5000,
      actRetryMs: 400,
      locateAfter: 6, // 连着失败这么多次，就去别的端口上找服务器
      locateEveryMs: 12000, // 找过一次没找到，隔这么久再找一次
      probeMs: 1800,
      ...options.timing,
    };
    const net = {
      base: "",
      id: null,
      token: null,
      version: 0,
      connected: false,
      polling: false,
      stopped: false, // 离开房间时才变成 true（没开始轮询不算，不然补发、暂离这些都不敢做）
      failures: 0, // 连着失败了几次（成功一次就清零）
      drops: 0, // 这次连接一共“断了又接上”几次（包括短到界面都没提示的）
      worst: null, // 断得最久的那一次：{ at, text, downFor }
      dropStartedAt: 0, // 这一次（或者最后一次）是从什么时候开始连不上的（0 = 没断过）
      roundTrip: null, // 最近一次一来一回用了多少毫秒
      log: [], // 最近发生的连接情况：[{ at, text }]
      ports: PORTS.slice(),
      onState: options.onState || null,
      onStatus: options.onStatus || null,
      onLost: options.onLost || null,
      onMoved: options.onMoved || null,
    };
    let back = false; // 页面刚回到前台：接下来的请求都带上“我回来了”
    let current = null; // 正在等回音的那一问（要打断时用）
    const interrupted = new Set(); // 是我们自己打断的请求，不算断线
    let statusTimer = null;
    let waiting = null; // 正在歇一会儿再重试：可以让它别歇了
    let locateTried = 0; // 上一次去别的端口上找服务器是什么时候
    let dropStarted = 0; // 这一次是从什么时候开始连不上的

    const clock = () => (root.performance && root.performance.now ? root.performance.now() : Date.now());

    /** 记一笔连接情况。 */
    function note(text) {
      net.log.push({ at: Date.now(), text });
      if (net.log.length > LOG_KEEP) net.log.shift();
      if (options.verbose && root.console && root.console.log) root.console.log("联机：" + text);
    }
    net.describeLog = () => net.log.map((item) => `${stamp(new Date(item.at))} ${item.text}`);
    net.note = note; // 界面那边有值得记的事（回到前台、网络恢复）也记在这里

    /** 上次在这个网址用的是哪个身份，回来时接着用。 */
    net.saved = () => loadSaved()[net.base] || null;

    // 主动退出只清掉这个房间、这个身份的自动入座凭据，保留名字和头像。
    net.forgetSeat = () => {
      const player = net.id ? net : net.saved();
      if (!player?.id) return;
      for (const storage of [root.sessionStorage, root.localStorage]) {
        const all = readStore(storage);
        const saved = all[net.base];
        if (saved?.id !== player.id || saved.token !== player.token) continue;
        all[net.base] = { name: saved.name, avatar: saved.avatar };
        writeStore(storage, all);
      }
    };

    net.request = async (method, path, body, timeoutMs = 8000) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      if (method === "GET" && path.indexOf("/api/") === 0) current = controller; // 只盯“等数据”的那一问
      try {
        const started = clock();
        const response = await fetch(net.base + path, {
          method,
          // 用 text/plain 发 JSON：这样不用先发一个“预检”请求，App 里和手机上都简单
          body: body == null ? undefined : JSON.stringify(body),
          headers: body == null ? undefined : { "Content-Type": "text/plain" },
          signal: controller.signal,
          cache: "no-store",
        });
        let json = null;
        try {
          json = await response.json();
        } catch (e) {
          json = null;
        }
        const took = Math.round(clock() - started);
        // 服务器没压着、马上就回的那些，一来一回的时间就是网络快慢
        if (response.ok && json && json.view && took < timing.holdMs / 2) net.roundTrip = took;
        return { ok: response.ok, status: response.status, json };
      } catch (e) {
        // 网络断了、超时了、被我们自己打断了：统一当成“没连上”，调用的地方不用各自兜底
        const ours = interrupted.delete(controller);
        return {
          ok: false,
          status: 0,
          json: null,
          error: "连不上服务器",
          timedOut: controller.signal.aborted && !ours,
          manual: ours,
        };
      } finally {
        clearTimeout(timer);
        if (current === controller) current = null;
      }
    };

    /** 带上“我回来了”的标记（请求体里）。 */
    const withBack = (payload) => (back ? { ...payload, back: 1 } : payload);

    function applyStatus(connected) {
      if (net.connected === connected) return;
      net.connected = connected;
      if (net.onStatus) net.onStatus(connected);
    }

    /** 断了先别声张，从第一次失败起持续 STATUS_DELAY 才告诉界面；接上了马上告诉。 */
    function setStatus(connected) {
      if (net.stopped) return;
      if (connected) {
        clearTimeout(statusTimer);
        statusTimer = null;
        if (dropStarted) {
          const downFor = Math.round((Date.now() - dropStarted) / 1000);
          const drop = net.log[net.log.length - 1];
          note(`重新连上了（${downFor >= 1 ? `断了 ${downFor} 秒` : "波动了一下"}）`);
          if (!net.worst || downFor > net.worst.downFor) {
            net.worst = { at: stamp(new Date(dropStarted)), text: drop ? drop.text : "", downFor };
          }
          dropStarted = 0;
          net.dropStartedAt = 0;
        }
        applyStatus(true);
        return;
      }
      if (!dropStarted) {
        dropStarted = Date.now();
        net.dropStartedAt = dropStarted;
        net.drops++;
      }
      // 计时从第一次失败算起；后面再失败不重新计时（越试越不成，越该早点告诉玩家）
      if (!statusTimer && net.connected) {
        statusTimer = setTimeout(() => {
          statusTimer = null;
          applyStatus(false);
        }, timing.statusDelayMs);
      }
    }

    /** 入座，或者带着原来的身份回到座位。返回 { ok, joined, view, error }。 */
    net.join = async (info = {}) => {
      const saved = net.saved();
      const payload = {
        code: info.code,
        resumeOnly: info.resumeOnly,
        name: info.name,
        avatar: info.avatar,
        seat: info.seat,
        id: info.fresh ? null : saved && saved.id,
        token: info.fresh ? null : saved && saved.token,
      };
      const result = await net.request("POST", "/api/join", withBack(payload));
      const data = result.json || {};
      if (!result.ok || !data.joined) {
        return { ok: false, status: result.status, error: data.error || "连不上房间，请确认网址没错、主机还开着" };
      }
      net.id = data.joined.id;
      net.token = data.joined.token;
      if (net.stopped) {
        if (net.leaving) await net.act({ type: "leave" });
        return { ok: false, error: "已经离开房间" };
      }
      net.version = data.view.version;
      back = false;
      setStatus(true);
      const all = loadSaved();
      all[net.base] = {
        id: net.id,
        token: net.token,
        name: data.view.me?.name ?? info.name,
        avatar: data.view.me?.avatar ?? info.avatar,
      };
      storeSaved(all);
      return { ok: true, joined: data.joined, view: data.view };
    };

    /** 更新记住的名字（下次进来还用它）。 */
    net.rememberName = (info) => {
      const saved = net.saved();
      if (!saved) return;
      const all = loadSaved();
      all[net.base] = { ...saved, name: info.name, avatar: info.avatar };
      storeSaved(all);
    };

    // 同一次操作补发时使用同一个编号；只有服务器能确认它是否已经执行。
    const actionPrefix = Date.now().toString(36) + Math.random().toString(36).slice(2);
    let actionSerial = 0;
    net.act = async (action) => {
      if (!net.id) return { ok: false, error: "还没有入座" };
      const payload = { id: net.id, token: net.token, action, actionId: actionPrefix + "-" + ++actionSerial };
      const send = () => net.request("POST", "/api/act", withBack(payload));
      let result = await send();
      if (result.status === 0 && !result.manual) {
        const what = action?.type === "play" ? "出牌" : action?.type === "pass" ? "不出" : "操作";
        note(`发“${what}”时${result.timedOut ? "等不到回音" : "没发出去"}，补发一次`);
        await sleep(timing.actRetryMs);
        if (net.stopped && action.type !== "leave") return { ok: false, error: "连接已经断开" };
        result = await send();
        if (result.status === 0) return { ok: false, status: 0, error: "网络不好，未能确认操作结果" };
      }
      if (result.status !== 0) setStatus(true);
      return result.ok && result.json && result.json.ok
        ? result.json
        : { ok: false, status: result.status, error: (result.json && result.json.error) || "服务器没有接受这个操作" };
    };

    /** 房间的公开信息：还没入座时也能看。 */
    net.room = async () => {
      const result = await net.request("GET", "/api/room");
      if (result.ok) setStatus(true);
      return result.ok && result.json ? result.json.room : null;
    };

    /** 马上要一次最新数据。 */
    net.refresh = async () => {
      if (!net.id) return;
      const result = await net.request(
        "GET",
        `/api/state?id=${encodeURIComponent(net.id)}&token=${encodeURIComponent(net.token)}${back ? "&back=1" : ""}`
      );
      if (net.stopped || result.manual) return;
      if (result.status === 403) {
        lost("服务器说座位没了（多半是重开过）");
        return;
      }
      if (result.ok && result.json && result.json.view && result.json.version >= net.version) {
        back = false;
        net.version = result.json.version;
        setStatus(true);
        if (net.onState) net.onState(result.json.view);
      }
    };

    function lost(why) {
      net.stop();
      note(why);
      if (net.onLost) net.onLost();
    }

    net.leave = () => {
      net.leaving = true;
      net.stop();
      net.forgetSeat();
      if (net.id) return net.act({ type: "leave" });
    };

    /** 别再问了（离开房间、换房间的时候用）。 */
    net.stop = () => {
      net.stopped = true;
      clearTimeout(statusTimer);
      if (waiting) {
        const wait = waiting;
        waiting = null;
        clearTimeout(wait.timer);
        wait.go();
      }
    };

    net.start = () => {
      if (!net.id) return;
      net.stopped = false;
      if (net.polling) return;
      poll();
    };

    /**
     * “现在就问”：页面回到前台、网络回来了的时候调用。
     * 之前等着的那一问可能早就没戏了（系统把页面暂停过），不等它，重新问一次。
     */
    net.kick = (why) => {
      if (net.stopped || !net.id) return;
      if (!back) note(why ? `回到前台（${why}）：不等了，马上重新问` : "马上重新问");
      back = true;
      if (current) {
        interrupted.add(current);
        try {
          current.abort();
        } catch (e) {}
      }
      if (waiting) {
        const wait = waiting;
        waiting = null;
        clearTimeout(wait.timer);
        wait.go();
      }
    };

    /** 页面退到后台（锁屏、切到别的 App）：告诉服务器“我暂离了”。 */
    net.away = () => {
      if (!net.id || net.stopped || !root.fetch) return;
      // 刚回到前台又马上退出去（之前的“我回来了”还没来得及发）：别让它把“暂离”冲掉
      back = false;
      note("页面退到后台：告诉服务器我暂离了");
      try {
        root
          .fetch(`${net.base}/api/away`, {
            method: "POST",
            body: JSON.stringify({ id: net.id, token: net.token }),
            headers: { "Content-Type": "text/plain" },
            keepalive: true, // 页面马上要被暂停了，这个请求要能发得出去
            cache: "no-store",
          })
          .catch(() => {});
      } catch (e) {}
    };

    /** 服务器换了端口也能找回来：在同一台主机的几个端口上找一找我们的房间。找到了返回新的网址。 */
    net.locate = async (ports) => {
      let origin;
      try {
        origin = new URL(net.base);
      } catch (e) {
        return null;
      }
      const probe = (port) =>
        new Promise((resolve) => {
          const base = `${origin.protocol}//${origin.hostname}:${port}`;
          const controller = new AbortController();
          const timer = setTimeout(() => {
            controller.abort();
            resolve(null);
          }, timing.probeMs);
          fetch(`${base}/api/room`, { signal: controller.signal, cache: "no-store" })
            .then((response) => response.json())
            .then((data) =>
              resolve(data && data.room && /^[2-9A-HJKMNP-Z]{4}$/.test(String(data.room.code)) ? base : null)
            )
            .catch(() => resolve(null))
            .finally(() => clearTimeout(timer));
        });
      const others = ports.filter((port) => String(port) !== origin.port);
      const found = await Promise.all(others.map(probe));
      return found.find((item) => item) || null;
    };

    async function poll() {
      if (net.stopped) return;
      net.polling = true;
      const started = clock();
      const query = `id=${encodeURIComponent(net.id)}&token=${encodeURIComponent(net.token)}&since=${net.version}${back ? "&back=1" : ""}`;
      const result = await net.request("GET", `/api/poll?${query}`, null, timing.watchdogMs);
      net.polling = false;
      if (net.stopped) return;
      if (result.manual) return poll(); // 是我们自己打断的（页面回到了前台）：马上重新问，不算断线
      if (result.status === 403) return lost("服务器说座位没了（多半是重开过）");
      let pause = 0;
      if (!result.ok || !result.json) {
        note(result.timedOut ? `${Math.round((clock() - started) / 1000)} 秒没等到回音，重新问` : "这一问没发出去，重新问");
        net.failures++;
        setStatus(false);
        pause = Math.min(timing.retryMaxMs, timing.retryMs * net.failures) + Math.random() * 300;
      } else {
        back = false;
        net.failures = 0;
        setStatus(true);
        if (result.json.view && result.json.version >= net.version) {
          net.version = result.json.version;
          if (net.onState) net.onState(result.json.view);
        }
      }
      if (net.stopped) return;
      if (pause) {
        // 一直连不上：可能是服务器重开时换了端口。隔一阵就到别的端口上找一次。
        if (net.failures >= timing.locateAfter && net.onMoved && Date.now() - locateTried > timing.locateEveryMs) {
          locateTried = Date.now();
          note(`一直连不上（已经 ${net.failures} 次），到别的端口上找一找服务器`);
          const found = await net.locate(net.ports);
          if (net.stopped) return;
          if (found) {
            note(`找到了：服务器现在在 ${found}`);
            net.onMoved(found);
            return;
          }
        }
        await new Promise((resolve) => {
          waiting = { timer: setTimeout(resolve, pause), go: resolve };
        });
        waiting = null;
      }
      if (!net.stopped) poll();
    }

    /** 关页面的时候告诉服务器一声（它收到就知道可以马上让电脑接手）。 */
    net.bye = () => {
      if (!net.id || !root.navigator || typeof root.navigator.sendBeacon !== "function") return;
      try {
        root.navigator.sendBeacon(`${net.base}/api/bye`, JSON.stringify({ id: net.id, token: net.token }));
      } catch (e) {}
    };

    return net;
  }

  root.GDNet = { create, lanJump, STORE_KEY, PORTS, HOLD_MS, WATCHDOG_MS, STATUS_DELAY };
})(typeof window !== "undefined" ? window : globalThis);
