/* =========================================================
   掼蛋 · 房间接口
   把 Table（牌桌）包成几个固定的接口：入座、操作、取数据。
   这里没有任何网络代码——Node 服务器和 App 里的内置服务器都只是
   它的外壳，所以两边的行为完全一样。
   ========================================================= */
(function (root, factory) {
  const hasRequire = typeof require === "function";
  const api = factory(root.GDTable || (hasRequire ? require("./table.js") : null));
  if (typeof module === "object" && module.exports) module.exports = api;
  root.GDHost = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (T) {
  "use strict";
  if (!T) throw new Error("GDHost requires GDTable");

  function createHost(options = {}) {
    const table = options.table || new T.Table(options);
    const actionReceipts = new WeakMap();
    // 一次请求或一次计时推进结束后再保存，避免保存到操作中间。
    let storedVersion = table.version;
    function persist() {
      if (!options.onSave || storedVersion === table.version) return;
      options.onSave(table.snapshot());
      storedVersion = table.version;
    }
    const ok = (body) => ({ status: 200, body });
    const fail = (status, error) => ({ status, body: { error } });

    /** 找到这个 id 对应的玩家，并核对 token。back 为 true 表示人回到前台了（解除暂离）。 */
    function auth(id, token, back) {
      const me = table.seatOf(id) || table.waitingOf(id);
      if (!me || me.token !== token) return null;
      table.touch(id, !!back);
      return me;
    }

    /** 不用等待的那些接口。path 可以带查询串；body 是已经解析好的对象。 */
    function handle(method, path, body) {
      const query = parseQuery(path);
      const pathname = query.pathname;
      if (method === "OPTIONS") return ok({});
      if (pathname === "/api/room" && method === "GET") return ok({ room: table.roomView() });
      if (pathname === "/api/join" && method === "POST") {
        const joined = table.join(body || {});
        if (!joined.ok) return fail(400, joined.error || "进不来");
        table.touch(joined.id);
        return ok({ joined, view: table.view(joined.id) });
      }
      const source = body && typeof body === "object" ? body : {};
      const id = query.params.id != null ? query.params.id : source.id;
      const token = query.params.token != null ? query.params.token : source.token;
      if (pathname === "/api/regroup" && method === "POST") {
        // 开房的 Mac 即使换了端口、没有旧座位，也能结束恢复出来的牌局。
        const owner = options.ownerKey && source.ownerKey === options.ownerKey;
        if (!owner && !(auth(id, token, false) && table.isHost(id))) {
          return fail(403, "只有房主或开房的 Mac 能重新组局");
        }
        if (!table.game || source.code !== table.code || source.matchId !== table.matchId) {
          return fail(409, "牌局已变化，请重新确认");
        }
        table.regroup();
        return ok({ ok: true, room: table.roomView() });
      }
      // “我回来了”：页面带着 back 来的请求（查询串或请求体里都行）
      const back = query.params.back === "1" || (source && source.back === 1);
      const me = auth(id, token, back);
      if (!me) return fail(403, "seat-lost");
      if (pathname === "/api/act" && method === "POST") {
        const actionId = source.actionId;
        let receipts;
        if (typeof actionId === "string" && actionId.length <= 80) {
          let session = actionReceipts.get(me);
          if (session?.id !== id) {
            session = { id, receipts: new Map() };
            actionReceipts.set(me, session);
          }
          receipts = session.receipts;
          if (receipts.has(actionId)) return receipts.get(actionId);
        }
        const result = table.act(id, source.action);
        const response = result.ok ? ok({ ...result, version: table.version }) : fail(409, result.error || "现在不能这样做");
        if (receipts) {
          receipts.set(actionId, response);
          if (receipts.size > 32) receipts.delete(receipts.keys().next().value);
        }
        return response;
      }
      if (pathname === "/api/bye" && method === "POST") {
        table.bye(id); // 牌局里马上按掉线处理；大厅里座位先留几秒（见 Table.bye）
        return ok({ ok: true });
      }
      if (pathname === "/api/away" && method === "POST") {
        table.away(id); // 页面退到了后台（锁屏、切到别的 App）：过几秒按暂离处理
        return ok({ ok: true });
      }
      if (pathname === "/api/state" && method === "GET") {
        return ok({ version: table.version, view: table.view(id) });
      }
      return fail(404, "没有这个接口");
    }

    /**
     * 轮询：有新数据就立刻返回 { wait: false, status, body }；
     * 没有就返回 { wait: true }，由外壳把这个请求先压着，
     * 等牌桌有变化（用 pollReady 判断）或者压够了时间再用 pollBody 回答。
     */
    function poll(query) {
      const id = query.id;
      const me = auth(id, query.token, query.back === "1");
      if (!me) return { wait: false, status: 403, body: { error: "seat-lost" } };
      const since = Number(query.since);
      if (since < table.version) {
        return { wait: false, status: 200, body: { version: table.version, view: table.view(id) } };
      }
      return { wait: true, id, since };
    }

    function pollReady(id, since) {
      return since < table.version;
    }

    /** 压着的轮询要回答时调用。返回 { status, body }。 */
    function pollBody(id, since) {
      const me = table.seatOf(id) || table.waitingOf(id);
      if (!me) return { status: 403, body: { error: "seat-lost" } };
      if (!(since < table.version)) return { status: 200, body: { version: since } }; // 只是压够了时间
      return { status: 200, body: { version: table.version, view: table.view(id) } };
    }

    return {
      table,
      handle(method, path, body) {
        const response = handle(method, path, body);
        persist();
        return response;
      },
      poll,
      pollReady,
      pollBody,
      tick(now) {
        const dirty = table.tick(now);
        persist();
        return dirty;
      },
      get version() {
        return table.version;
      },
    };
  }

  /** 把 "/api/poll?id=p1&token=x" 拆成 { pathname, params }。 */
  function parseQuery(path) {
    const text = String(path || "/");
    const index = text.indexOf("?");
    const pathname = (index < 0 ? text : text.slice(0, index)).replace(/\/+$/, "") || "/";
    const params = {};
    if (index >= 0) {
      for (const pair of text.slice(index + 1).split("&")) {
        if (!pair) continue;
        const eq = pair.indexOf("=");
        const key = decodeURIComponent(eq < 0 ? pair : pair.slice(0, eq));
        try {
          params[key] = eq < 0 ? "" : decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, " "));
        } catch (e) {
          params[key] = "";
        }
      }
    }
    return { pathname, params };
  }

  return { createHost, parseQuery };
});
