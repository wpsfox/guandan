/* =========================================================
   掼蛋 · 联机连接层
   只管和服务器说话：入座、发操作、等新数据。不知道牌怎么打、界面怎么画。
   等新数据用的是“长轮询”：发一个请求，服务器有新数据才回答；
   没有就压着最多十秒，再回一个空的，客户端马上再问。
   ========================================================= */
(function (root) {
  "use strict";

  const STORE_KEY = "guandan.online.v1";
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

  /**
   * 建一个连接。options: { onState(view), onStatus(connected), onLost() }
   * 用法：net.base = 网址 → net.join({ name, avatar }) → net.start()
   */
  function create(options = {}) {
    const net = {
      base: "",
      id: null,
      token: null,
      version: 0,
      connected: false,
      polling: false,
      stopped: true,
      failures: 0,
      onState: options.onState || null,
      onStatus: options.onStatus || null,
      onLost: options.onLost || null,
    };

    /** 上次在这个网址用的是哪个身份，回来时接着用。 */
    net.saved = () => loadSaved()[net.base] || null;

    net.request = async (method, path, body, timeoutMs = 8000) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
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
        return { ok: response.ok, status: response.status, json };
      } catch (e) {
        // 网络断了、超时了：统一当成“没连上”，调用的地方不用各自兜底
        return { ok: false, status: 0, json: null, error: "连不上服务器" };
      } finally {
        clearTimeout(timer);
      }
    };

    function setStatus(connected) {
      if (net.connected === connected) return;
      net.connected = connected;
      if (net.onStatus) net.onStatus(connected);
    }

    /** 入座，或者带着原来的身份回到座位。返回 { ok, joined, view, error }。 */
    net.join = async (info = {}) => {
      const saved = net.saved();
      const payload = {
        name: info.name,
        avatar: info.avatar,
        id: info.fresh ? null : saved && saved.id,
        token: info.fresh ? null : saved && saved.token,
      };
      const result = await net.request("POST", "/api/join", payload);
      const data = result.json || {};
      if (!result.ok || !data.joined) {
        return { ok: false, error: data.error || "连不上房间，请确认网址没错、主机还开着" };
      }
      net.id = data.joined.id;
      net.token = data.joined.token;
      net.version = data.view.version;
      setStatus(true);
      const all = loadSaved();
      all[net.base] = { id: net.id, token: net.token, name: info.name, avatar: info.avatar };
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

    net.act = async (action) => {
      if (!net.id) return { ok: false, error: "还没有入座" };
      const result = await net.request("POST", "/api/act", { id: net.id, token: net.token, action });
      if (result.status !== 0) setStatus(true);
      return result.ok && result.json && result.json.ok
        ? { ok: true }
        : { ok: false, error: (result.json && result.json.error) || "服务器没有接受这个操作" };
    };

    /** 房间的公开信息：还没入座时也能看。 */
    net.room = async () => {
      const result = await net.request("GET", "/api/room");
      if (result.ok) setStatus(true);
      return result.ok && result.json ? result.json.room : null;
    };

    /** 马上要一次最新数据（比如手机从后台回到前台）。 */
    net.refresh = async () => {
      if (!net.id) return;
      try {
        const result = await net.request("GET", `/api/state?id=${encodeURIComponent(net.id)}&token=${encodeURIComponent(net.token)}`);
        if (result.status === 403) {
          net.stop();
          if (net.onLost) net.onLost();
          return;
        }
        if (result.ok && result.json && result.json.view && result.json.version >= net.version) {
          net.version = result.json.version;
          setStatus(true);
          if (net.onState) net.onState(result.json.view);
        }
      } catch (e) {
        // 网络不好时什么都不做，轮询那边会重试
      }
    };

    net.stop = () => {
      net.stopped = true;
    };

    net.start = () => {
      if (!net.id) return;
      net.stopped = false;
      if (net.polling) return;
      poll();
    };

    async function poll() {
      if (net.stopped) return;
      net.polling = true;
      try {
        const result = await net.request(
          "GET",
          `/api/poll?id=${encodeURIComponent(net.id)}&token=${encodeURIComponent(net.token)}&since=${net.version}`,
          null,
          45000
        );
        if (net.stopped) return;
        if (result.status === 403) {
          // 座位没了（服务器重开过）：交还给界面处理
          net.stop();
          if (net.onLost) net.onLost();
          return;
        }
        if (!result.ok || !result.json) throw new Error("poll failed");
        setStatus(true);
        net.failures = 0;
        if (result.json.view && result.json.version >= net.version) {
          net.version = result.json.version;
          if (net.onState) net.onState(result.json.view);
        }
      } catch (e) {
        if (!net.stopped) {
          setStatus(false);
          net.failures++;
          await sleep(Math.min(5000, 700 * net.failures));
        }
      } finally {
        // 不管怎么离开这一次循环，“正在轮询”的标记都要清掉，不然停了以后再也启动不了
        net.polling = false;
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

  root.GDNet = { create, STORE_KEY };
})(typeof window !== "undefined" ? window : globalThis);
