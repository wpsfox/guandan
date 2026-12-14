/* =========================================================
   掼蛋 · 联机房间的核心
   一个 Table 就是一张牌桌：谁坐在哪、什么时候发牌、谁走了让电脑顶上、
   每个玩家各自能看到什么。它只管数据，不管网络——收发消息由外面的
   host.js 负责。这样同一套规则既能跑在 Node 服务器上，也能跑在 App 里，
   还能在测试里直接调用。
   ========================================================= */
(function (root, factory) {
  const hasRequire = typeof require === "function";
  const api = factory(
    root.GDEngine || (hasRequire ? require("./engine.js") : null),
    root.GDAI || (hasRequire ? require("./ai.js") : null)
  );
  if (typeof module === "object" && module.exports) module.exports = api;
  root.GDTable = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (E, AI) {
  "use strict";
  if (!E || !AI) throw new Error("GDTable requires GDEngine and GDAI");

  const CODE_CHARS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // 去掉 0/O、1/I/L 这些容易看错的
  const BOT_NAMES = ["电脑·小掼", "电脑·阿蛋", "电脑·老K", "电脑·阿九"];
  const AVATAR_COUNT = 12; // 和界面的 12 个卡通头像对应
  const BOT_DELAY = [1000, 1900]; // 电脑想多久再出牌（毫秒）
  // 客户端最多 8 秒问一次，14 秒没回音就重新问。所以 20 秒没有消息才是真的断了：
  // 信号差一点、手机卡一下，都不该被当成掉线。
  const DEAD_MS = 20000; // 这么久没有消息，就当掉线了
  const AWAY_GRACE = 5000; // 页面退到后台（锁屏、切到别的 App）这么久，就按暂离处理
  const BYE_GRACE = 5000; // 大厅里页面关掉以后，座位留这么久（刷新页面、开着两个窗口都不会丢座位）
  const AUTO_GRACE = 1500; // 托管后，电脑多久接手
  const OFFLINE_GRACE = 4000; // 掉线、暂离后，电脑多久接手（多给几秒，让人来得及回来）
  const READY_TIMEOUT = 45000; // 结算画面最多停多久
  const IDLE_TIMEOUT = 2000; // 结算时坐着的真人都掉线了、只有等座位的人在：停多久就发下一局
  const EMPTY_TIMEOUT = 60 * 60 * 1000; // 一个人都没有这么久，这一场就算散了
  const LOG_KEEP = 70; // 推给玩家的牌局记录只留最近这么多条
  // 不该让这个人看到的牌，一律用这张“背面”代替
  const HIDDEN_CARD = { id: "hidden", suit: "J", rank: 0, deck: 0 };

  function randomText(length, rng) {
    let text = "";
    for (let i = 0; i < length; i++) text += CODE_CHARS[Math.floor(rng() * CODE_CHARS.length)];
    return text;
  }

  function roomCode(rng) {
    return randomText(4, rng);
  }

  function makeToken(rng) {
    return randomText(20, rng);
  }

  const cleanName = E.cleanName;

  function clampAvatar(value) {
    const index = Number(value);
    return Number.isInteger(index) && index >= 0 && index < AVATAR_COUNT ? index : 0;
  }

  /** 推给玩家的记录只留界面用得到的字段，别把整手牌都带出去。 */
  function slimLog(log) {
    const out = [];
    for (let i = Math.max(0, log.length - LOG_KEEP); i < log.length; i++) {
      const entry = log[i];
      const item = { kind: entry.kind, text: entry.text };
      if (Number.isInteger(entry.seat)) item.seat = entry.seat;
      if (entry.seq != null) item.seq = entry.seq;
      if (entry.kind === "play" && entry.play) item.play = { type: entry.play.type, bomb: !!entry.play.bomb };
      if (entry.kind === "play") item.beat = !!entry.beat; // 压着别人出的牌（语音要先说“管上”）
      out.push(item);
    }
    return out;
  }

  function rotateResult(result, shift) {
    if (!result) return result;
    const copy = { ...result };
    for (const key of ["firstSeat", "partnerSeat"]) {
      if (Number.isInteger(copy[key])) copy[key] = (copy[key] - shift + 4) % 4;
    }
    if (Array.isArray(copy.finishOrder)) copy.finishOrder = copy.finishOrder.map((seat) => (seat - shift + 4) % 4);
    if (Array.isArray(copy.finishPlaces)) {
      copy.finishPlaces = copy.finishPlaces.map((item) => ({ ...item, seat: (item.seat - shift + 4) % 4 }));
    }
    if (Array.isArray(copy.descriptions)) {
      copy.descriptions = copy.descriptions.map((item) => ({ ...item, seat: (item.seat - shift + 4) % 4 }));
    }
    return copy;
  }

  // 玩家坐在东家或西家时，他这一队在规则引擎里是“1 队”。转成以他为准之后，
  // 所有按队伍编号存的数据（级别、获胜队）都要对调，界面才能一律叫“我方 / 对方”。
  const flipTeam = (team) => (team === 0 ? 1 : team === 1 ? 0 : team);
  const swapPair = (list) => (Array.isArray(list) ? [list[1], list[0]] : list);
  function flipResult(result) {
    if (!result) return result;
    return {
      ...result,
      activeTeam: flipTeam(result.activeTeam),
      winnerTeam: flipTeam(result.winnerTeam),
      teamLevelsBefore: swapPair(result.teamLevelsBefore),
      teamLevelsAfter: swapPair(result.teamLevelsAfter),
    };
  }

  class Table {
    constructor(options = {}) {
      this.rng = options.rng || Math.random;
      this.now = options.now || (() => Date.now()); // 当前时间，测试里可以替换成可控的时钟
      this.code = options.code || roomCode(this.rng);
      this.difficulty = options.difficulty || "standard";
      this.seats = this.emptySeats();
      this.waiting = []; // 牌局已经开始才来的人，等下一局入座
      this.order = 0;
      this.serial = 0;
      this.botSerial = 0;
      this.game = null;
      this.matchId = 0;
      this.stage = "lobby"; // lobby | playing | roundOver | matchOver
      this.stageAt = 0;
      this.ready = new Set();
      this.cheatSeats = new Map(); // 大厅里按了 7777/8888 的座位 → 作弊码
      this.botDue = new Map(); // 哪个座位轮到电脑代打、什么时候出
      this.holdUntil = 0; // 发牌后先让动画播完，电脑再动手
      this.emptySince = null; // 牌桌上一个人都没有，是从什么时候开始的
      this.version = 1;
      this.paused = false;
      if (options.snapshot) this.restore(options.snapshot);
    }

    emptySeats() {
      return [0, 1, 2, 3].map((seat) => ({
        seat,
        kind: null, // "human" | "bot" | null
        id: null,
        token: null,
        name: "",
        avatar: 0,
        connected: false,
        auto: false, // 托管中：电脑替这个真人出牌
        lastSeen: 0,
        bye: null, // 大厅里页面关掉的时刻；过几秒没回来就让座
        away: null, // 牌局里页面退到后台的时刻（锁屏、切到别的 App）
        order: 0,
      }));
    }

    snapshot() {
      if (!this.game || this.stage === "lobby") return null;
      return {
        schema: 1,
        code: this.code,
        stage: this.stage,
        difficulty: this.difficulty,
        version: this.version,
        matchId: this.matchId,
        serial: this.serial,
        order: this.order,
        botSerial: this.botSerial,
        seats: this.seats.map(({ kind, id, token, name, avatar, auto, order, seat }) =>
          ({ kind, id, token, name, avatar, auto, order, seat })),
        game: this.game.toJSON(),
      };
    }

    restore(saved) {
      if (saved.schema !== 1 || typeof saved.code !== "string" ||
          !["playing", "roundOver", "matchOver"].includes(saved.stage) ||
          !["version", "matchId", "serial", "order", "botSerial"].every((key) => Number.isSafeInteger(saved[key])) ||
          !Array.isArray(saved.seats) || saved.seats.length !== 4 ||
          !saved.seats.every((seat, index) => seat?.seat === index && ["human", "bot"].includes(seat.kind))) return;
      let game;
      try {
        game = E.Game.fromJSON(saved.game, { rng: this.rng });
        if (game.players.length !== 4) return;
      } catch (e) {
        return;
      }
      for (const key of ["code", "stage", "difficulty", "matchId", "serial", "order", "botSerial"]) this[key] = saved[key];
      this.seats = saved.seats.map((seat) => ({
        ...seat, connected: seat.kind === "bot", lastSeen: -Infinity, away: null, bye: null,
      }));
      this.version = saved.version + 1;
      this.stageAt = this.now();
      this.game = game;
      this.syncHumans();
      this.paused = true;
    }

    // ---------- 基础查询 ----------

    seatOf(id) {
      return this.seats.find((seat) => seat.kind === "human" && seat.id === id) || null;
    }

    waitingOf(id) {
      return this.waiting.find((entry) => entry.id === id) || null;
    }

    hostSeat() {
      let host = null;
      for (const seat of this.seats) {
        if (seat.kind === "human" && (!host || seat.order < host.order)) host = seat;
      }
      return host;
    }

    isHost(id) {
      const host = this.hostSeat();
      return !!host && host.id === id;
    }

    humans() {
      return this.seats.filter((seat) => seat.kind === "human");
    }

    /** 现在有没有真人在看着牌桌（坐着的或在等座位的，在线的都算）。 */
    attended() {
      return [...this.humans(), ...this.waiting].some((player) => player.connected);
    }

    /** 这个座位此刻是不是由电脑代打。 */
    isInactive(seatIndex) {
      const seat = this.seats[seatIndex];
      return !seat || seat.kind !== "human" || !seat.connected || seat.auto;
    }

    /** 每次牌桌有变化都调用：版本号加一，轮询的客户端就知道该拿新数据了。 */
    changed() {
      this.version++;
    }

    /**
     * 客户端每次来消息都记一下时间，用来判断掉线。
     * back 为 true 表示“人回来看了”（页面回到前台后的第一个请求）：解除暂离。
     * 普通的轮询不解除——电脑上的后台标签页照样在轮询，但人并没有在看。
     */
    touch(id, back) {
      const now = this.now();
      for (const player of [...this.seats, ...this.waiting]) {
        if (player.id === id) {
          player.lastSeen = now;
          player.bye = null;
          if (back) player.away = null;
        }
      }
    }

    /**
     * 玩家的页面退到了后台（手机锁屏、切到别的 App）。人还在房间里，只是暂时看不着、点不了。
     * 过 AWAY_GRACE 还没回来就按暂离处理（别人看到“暂离”，轮到他时电脑接手）；
     * 他一回来看一眼（带 back 的请求）就恢复。大厅里不用管。
     */
    away(id) {
      const player = this.seatOf(id) || this.waitingOf(id);
      if (!player) return { ok: false, error: "没有这个玩家" };
      if (this.stage !== "lobby") {
        if (player.away == null) this.changed();
        player.away = this.now();
      }
      return { ok: true };
    }

    /**
     * 玩家的页面关掉了（或者刷新了）。
     * 牌局里：马上按掉线处理，电脑好接手。
     * 大厅里：座位先留一会儿——刷新页面要一两秒，同一个人开着两个窗口时另一个还在用。
     */
    bye(id) {
      const player = this.seatOf(id) || this.waitingOf(id);
      if (!player) return { ok: false, error: "没有这个玩家" };
      if (this.stage !== "lobby") player.lastSeen = 0;
      else player.bye = this.now();
      this.changed();
      return { ok: true };
    }

    /** 大厅里，关掉页面好几秒还没回来的人：座位让出来。 */
    releaseBye(now) {
      let dirty = false;
      for (const seat of this.humans()) {
        if (seat.bye != null && now - Math.max(seat.bye, seat.lastSeen) >= BYE_GRACE) {
          this.leave(seat.id);
          dirty = true;
        }
      }
      for (const entry of Array.from(this.waiting)) {
        if (entry.bye != null && now - Math.max(entry.bye, entry.lastSeen) >= BYE_GRACE) {
          this.waiting.splice(this.waiting.indexOf(entry), 1);
          dirty = true;
        }
      }
      return dirty;
    }

    pickAvatar(preferred, self) {
      const used = new Set(
        [...this.seats, ...this.waiting]
          .filter((player) => player.kind === "human" && player !== self)
          .map((player) => player.avatar)
      );
      if (preferred != null && preferred >= 0 && preferred < AVATAR_COUNT && !used.has(preferred)) return preferred;
      for (let index = 0; index < AVATAR_COUNT; index++) {
        if (!used.has(index)) return index;
      }
      return preferred == null ? 0 : preferred;
    }

    // ---------- 入座、离开 ----------

    /**
     * 有人进来。带着原来的 id 和 token 就是回到自己的座位。
     * 返回 { ok, id, token, seat, resumed }；seat 为 null 表示在等下一局。
     */
    join(input = {}) {
      if (input.code != null && input.code !== this.code) return { ok: false, error: "房间已更换，请重新入座" };
      const id = typeof input.id === "string" ? input.id : null;
      const token = typeof input.token === "string" ? input.token : null;
      let seat = id ? this.seatOf(id) : null;
      let entry = id && !seat ? this.waitingOf(id) : null;
      if ((seat || entry) && (seat || entry).token !== token) {
        seat = null;
        entry = null; // token 对不上：当作新人
      }

      if (seat || entry) {
        const player = seat || entry;
        const name = cleanName(input.name);
        if (name) player.name = name;
        if (seat && this.game) this.game.players[seat.seat].name = player.name;
        if (input.avatar != null) player.avatar = this.pickAvatar(clampAvatar(input.avatar), player);
        player.connected = true;
        player.lastSeen = this.now();
        player.away = null;
        if (entry) this.fillSeats();
        this.changed();
        const seated = this.seatOf(player.id);
        return { ok: true, id: player.id, token: player.token, seat: seated ? seated.seat : null, resumed: true };
      }

      // 旧版存过的身份没有房间号。自动重连只能恢复有效座位，不能替人重新报名。
      if (input.resumeOnly) return { ok: false, error: "旧座位已失效，请重新入座" };
      const player = {
        kind: "human",
        id: `p${++this.serial}${randomText(4, this.rng)}`,
        token: makeToken(this.rng),
        name: cleanName(input.name) || "玩家",
        avatar: clampAvatar(input.avatar),
        connected: true,
        auto: false,
        lastSeen: this.now(),
        bye: null,
        order: ++this.order,
      };
      player.avatar = this.pickAvatar(player.avatar, player);
      // 还没开局：有空位就坐。位置都被电脑占着的话，顶掉一个电脑（人比电脑优先）
      const free =
        this.stage === "lobby"
          ? this.availableSeat(input.seat) || this.seats.find((item) => !item.kind) || this.seats.find((item) => item.kind === "bot")
          : null;
      if (free) {
        Object.assign(free, player, { seat: free.seat });
      } else this.waiting.push(player);
      this.changed();
      return { ok: true, id: player.id, token: player.token, seat: free ? free.seat : null, resumed: false };
    }

    availableSeat(index) {
      const seat = Number.isInteger(index) && this.seats[index];
      return seat && seat.kind !== "human" ? seat : null;
    }

    /** 离开。牌局已经开始的，座位交给电脑。 */
    leave(id) {
      const seat = this.seatOf(id);
      if (seat) {
        this.cheatSeats.delete(seat.seat);
        if (this.stage === "lobby") {
          Object.assign(seat, {
            kind: null,
            id: null,
            token: null,
            name: "",
            connected: false,
            auto: false,
            away: null,
            order: 0,
          });
        } else {
          this.turnToBot(seat);
        }
        this.ready.delete(id);
        this.fillSeats();
      } else {
        const index = this.waiting.findIndex((entry) => entry.id === id);
        if (index >= 0) this.waiting.splice(index, 1);
      }
      // 最后一位入座的真人离开，等座的人也应该能马上组局。
      if (!this.humans().length) this.abandon();
      else this.changed();
      return { ok: true };
    }

    /** 明确解散时清空旧座位和候补，保留递增的版本号和场次，避免旧请求影响新局。 */
    regroup() {
      const code = roomCode(this.rng);
      this.code = code !== this.code ? code : (code[0] === "2" ? "3" : "2") + code.slice(1);
      this.seats = this.emptySeats();
      this.waiting = [];
      this.abandon();
    }

    /** 这一场散了，牌桌回到大厅。电脑让出位置；真人的座位和名字都留着，回来的人接着坐。 */
    abandon() {
      this.paused = false;
      this.cheatSeats.clear();
      for (const seat of this.seats) {
        if (seat.kind === "bot") {
          Object.assign(seat, { kind: null, name: "", avatar: 0, connected: false, order: 0 });
        }
      }
      this.stage = "lobby";
      this.game = null;
      this.ready = new Set();
      this.botDue.clear();
      this.emptySince = null;
      this.fillSeats();
      this.changed();
      return true;
    }

    turnToBot(seat) {
      this.botSerial++;
      Object.assign(seat, {
        kind: "bot",
        id: null,
        token: null,
        name: BOT_NAMES[this.botSerial % BOT_NAMES.length],
        avatar: this.pickAvatar(null, null),
        connected: true,
        auto: false,
        lastSeen: 0,
        order: 0,
      });
      if (this.game) this.game.players[seat.seat].name = seat.name;
    }

    /** 还没开局时，让等着的人入座：先坐空位，位置都被电脑占着就顶掉一个电脑。 */
    fillSeats() {
      if (this.stage !== "lobby") return;
      while (this.waiting.length) {
        const index = this.waiting.findIndex((entry) => entry.connected);
        const seat = this.seats.find((item) => !item.kind) || this.seats.find((item) => item.kind === "bot");
        if (!seat) return;
        const player = this.waiting.splice(index >= 0 ? index : 0, 1)[0];
        player.order = ++this.order;
        Object.assign(seat, player, { seat: seat.seat });
      }
    }

    // ---------- 房间设置（房主操作） ----------

    addBot(seatIndex) {
      if (this.stage !== "lobby") return { ok: false, error: "牌局已经开始" };
      const seat = Number.isInteger(seatIndex) ? this.seats[seatIndex] : this.seats.find((item) => !item.kind);
      if (!seat || seat.kind) return { ok: false, error: "这个座位有人" };
      this.botSerial++;
      Object.assign(seat, {
        kind: "bot",
        id: null,
        token: null,
        name: BOT_NAMES[this.botSerial % BOT_NAMES.length],
        avatar: this.pickAvatar(null, null),
        connected: true,
        auto: false,
        lastSeen: 0,
        order: 0,
      });
      this.changed();
      return { ok: true, seat: seat.seat };
    }

    removeBot(seatIndex) {
      if (this.stage !== "lobby") return { ok: false, error: "牌局已经开始" };
      const seat = this.seats[seatIndex];
      if (!seat || seat.kind !== "bot") return { ok: false, error: "这个座位不是电脑" };
      Object.assign(seat, { kind: null, name: "", avatar: 0, connected: false });
      this.fillSeats();
      this.changed();
      return { ok: true };
    }

    setDifficulty(value) {
      if (!AI.DIFFICULTY[value]) return { ok: false, error: "没有这个难度" };
      this.difficulty = value;
      if (this.game) this.game.options.difficulty = value;
      this.changed();
      return { ok: true };
    }

    // ---------- 开局、下一局 ----------

    start() {
      if (this.stage !== "lobby") return { ok: false, error: "牌局已经开始" };
      if (!this.seats.some((seat) => seat.kind === "human")) return { ok: false, error: "还没有人入座" };
      for (const seat of this.seats) {
        if (!seat.kind) {
          this.botSerial++;
          Object.assign(seat, {
            kind: "bot",
            name: BOT_NAMES[this.botSerial % BOT_NAMES.length],
            avatar: this.pickAvatar(null, null),
                connected: true,
          });
        }
      }
      this.newMatch();
      return { ok: true };
    }

    syncNames() {
      if (!this.game) return;
      for (const seat of this.seats) this.game.players[seat.seat].name = seat.name || seat.seat;
    }

    /** 发牌前告诉规则引擎哪些座位是真人：还贡时，真人的那一张要等他自己挑。 */
    syncHumans() {
      if (!this.game) return;
      const seats = this.seats.filter((seat) => seat.kind === "human").map((seat) => seat.seat);
      this.game.options.humanSeats = seats;
      this.game.players.forEach((player, index) => {
        player.isHuman = seats.includes(index);
      });
    }

    /** 把排队的 7777/8888 用到刚发好的牌上；用过就清空，只生效一局。 */
    applyPendingCheats() {
      for (const [seat, code] of this.cheatSeats) {
        if (this.seats[seat] && this.seats[seat].kind === "human") E.boostOpeningHand(this.game, seat, { code });
      }
      this.cheatSeats.clear();
    }

    newMatch() {
      this.seatWaiting();
      this.matchId++;
      this.game = new E.Game({ humanSeats: [], difficulty: this.difficulty, rng: this.rng });
      this.syncNames();
      this.syncHumans();
      this.game.startMatch();
      this.applyPendingCheats();
      this.beginHand();
      this.changed(); // 开局本身不走规则引擎，得自己说一声“有变化”
    }

    /** 一局结束后、下一局发牌前：等着的真人坐到电脑的座位上。 */
    seatWaiting() {
      for (const seat of this.seats) {
        if (seat.kind !== "bot" || !this.waiting.length) continue;
        const index = this.waiting.findIndex((entry) => entry.connected);
        if (index < 0) continue;
        const player = this.waiting.splice(index, 1)[0];
        player.order = ++this.order;
        Object.assign(seat, player, { seat: seat.seat, auto: false });
      }
    }

    beginHand() {
      this.stage = "playing";
      this.ready = new Set();
      this.botDue.clear();
      const tribute = this.game.tribute;
      const hasTribute = !!tribute && !tribute.anti && (tribute.logs || []).length > 0;
      // 发牌和进贡的动画还没播完时，电脑先别动手
      this.holdUntil = this.now() + (hasTribute ? 5500 : 1800);
    }

    // ---------- 玩家的操作 ----------

    /** 返回 { ok, error }。action.type 决定做什么。 */
    act(id, action) {
      if (!action || typeof action.type !== "string") return { ok: false, error: "看不懂这个操作" };
      this.touch(id); // 能发操作来，说明这个人还在线
      const seat = this.seatOf(id);
      const type = action.type;

      if (type === "cheat") {
        if (!seat) return { ok: false, error: "先入座，再用作弊码" };
        if (action.code !== "7777" && action.code !== "8888") return { ok: false, error: "作弊码不对" };
        // 大厅里按下：这局发牌时生效；牌局中按下：下一局发牌时生效。只排一次，发完牌就清掉。
        this.cheatSeats.set(seat.seat, action.code);
        return { ok: true, pending: true, next: this.stage !== "lobby" };
      }

      if (type === "seat") {
        if (!seat || this.stage !== "lobby") return { ok: false, error: "只能在开局前换座" };
        const target = this.availableSeat(action.seat);
        if (!target) return { ok: false, error: "这个座位已有真人" };
        [seat.seat, target.seat] = [target.seat, seat.seat];
        this.seats[seat.seat] = seat;
        this.seats[target.seat] = target;
        this.changed();
        return { ok: true };
      }

      if (type === "profile") {
        const player = seat || this.waitingOf(id);
        if (!player) return { ok: false, error: "你还没有加入房间" };
        const name = cleanName(action.name);
        if (!name) return { ok: false, error: "请输入有效的名字" };
        player.name = name;
        if (action.avatar != null) player.avatar = this.pickAvatar(clampAvatar(action.avatar), player);
        if (seat && this.game) this.game.players[seat.seat].name = name;
        this.changed();
        return { ok: true, profile: { name, avatar: player.avatar } };
      }

      if (type === "auto") {
        if (!seat) return { ok: false, error: "你还没有座位" };
        seat.auto = !!action.value;
        this.changed();
        return { ok: true };
      }
      if (type === "leave") return this.leave(id);

      if (type === "pause") {
        if (!this.game || !seat || !this.isHost(id)) return { ok: false, error: "只有房主能暂停或继续牌局" };
        this.paused = Boolean(action.value);
        this.botDue.clear();
        if (!this.paused) this.stageAt = this.now();
        this.changed();
        return { ok: true };
      }

      if (type === "ready") {
        if (!seat) return { ok: false, error: "你还没有座位" };
        if (this.stage !== "roundOver" && this.stage !== "matchOver") return { ok: false, error: "现在不是结算的时候" };
        this.ready.add(id);
        this.changed();
        if (!this.paused && this.canAdvance(this.now())) this.advance();
        return { ok: true };
      }

      if (["addBot", "removeBot", "config", "start", "kick"].includes(type)) {
        if (!seat || !this.isHost(id)) return { ok: false, error: "只有房主能这样做" };
        if (type === "addBot") return this.addBot(action.seat);
        if (type === "removeBot") return this.removeBot(action.seat);
        if (type === "config") return this.setDifficulty(action.difficulty);
        if (type === "kick") {
          const target = this.seats[action.seat];
          if (target && target.kind === "human") return this.leave(target.id);
          return { ok: false, error: "这个座位没有玩家" };
        }
        return this.start();
      }

      if (!seat) return { ok: false, error: "你还没有座位" };
      if (this.stage === "lobby" || !this.game) return { ok: false, error: "还没开局" };
      if (this.paused) return { ok: false, error: "牌局已暂停，请等房主继续" };
      if (seat.auto) return { ok: false, error: "托管中，先取消托管" };
      const game = this.game;
      if (["play", "pass", "return"].includes(type) && action.turn) {
        const expected = action.turn;
        if (expected.match !== this.matchId || expected.hand !== game.handNumber ||
            expected.seq !== game.actionSeq ||
            (type === "return" && expected.tribute !== game.tribute?.logs.length)) {
          return { ok: false, error: "牌桌已经推进，这次操作已过期" };
        }
      }

      if (type === "return") {
        const pending = game.tribute && game.tribute.pendingReturn;
        if (game.phase !== "tribute" || !pending || pending.recipient !== seat.seat) {
          return { ok: false, error: "现在轮不到你还贡" };
        }
        const result = game.returnTribute(seat.seat, action.card);
        if (!result.ok) return { ok: false, error: result.error };
        this.afterEngine();
        return { ok: true };
      }

      if (game.phase !== "playing") return { ok: false, error: "现在不能出牌" };
      if (game.turn !== seat.seat) return { ok: false, error: "还没轮到你" };
      const result = type === "play" ? game.play(seat.seat, action.cards, action.interpretation) : type === "pass" ? game.pass(seat.seat) : null;
      if (!result) return { ok: false, error: "看不懂这个操作" };
      if (!result.ok) return { ok: false, error: result.error };
      this.botDue.delete(seat.seat);
      this.afterEngine();
      return { ok: true };
    }

    /** 规则引擎走了一步之后：看看是不是该进入结算。 */
    afterEngine() {
      const game = this.game;
      if (!game) return;
      if (game.phase === "roundEnd" && this.stage === "playing") {
        this.stage = game.roundResult && game.roundResult.passedA ? "matchOver" : "roundOver";
        this.stageAt = this.now();
        this.ready = new Set();
        this.botDue.clear();
      }
      this.changed();
    }

    // ---------- 电脑代打 ----------

    botDelay() {
      return BOT_DELAY[0] + this.rng() * (BOT_DELAY[1] - BOT_DELAY[0]);
    }

    botMove(seatIndex) {
      const game = this.game;
      const difficulty = this.difficulty;
      const decision = AI.chooseTurn(game, seatIndex, difficulty);
      const result = AI.applyTurn(game, seatIndex, decision);
      if (!result.ok) return;
      this.afterEngine();
    }

    /** 电脑替掉线（或托管）的真人还贡。 */
    botReturn(seatIndex) {
      const game = this.game;
      const card = game.autoPickReturnCard(seatIndex);
      if (card) game.returnTribute(seatIndex, card.id, true);
      this.afterEngine();
    }

    /**
     * 每隔一小会儿调用一次：更新掉线状态，让该出牌的电脑出牌，
     * 结算后看是不是该发下一局的牌。返回 true 表示牌桌有变化。
     */
    tick(now = this.now()) {
      let dirty = false;
      const wasAttended = this.attended();
      for (const player of [...this.humans(), ...this.waiting]) {
        const away = player.away != null && now - player.away >= AWAY_GRACE;
        const alive = now - player.lastSeen < DEAD_MS && !away;
        if (alive !== player.connected) {
          player.connected = alive;
          dirty = true;
        }
      }
      if (this.stage === "lobby" || !this.game) {
        if (this.stage === "lobby" && this.releaseBye(now)) dirty = true;
        if (dirty) this.changed();
        return dirty;
      }
      if (this.paused) {
        if (dirty) this.changed();
        return dirty;
      }
      if (!this.attended()) {
        // 一个人都没有了（手机都锁屏了、页面都关了）：电脑自己跟自己打没有意义，牌桌停下来等
        if (this.emptySince == null) this.emptySince = now;
        else if (now - this.emptySince >= EMPTY_TIMEOUT) return this.abandon();
        if (dirty) this.changed();
        return dirty;
      }
      if (!wasAttended) {
        // 有人回来了：接着刚才那一手打。先缓一缓，等他把牌桌画好
        this.emptySince = null;
        this.botDue.clear();
        if (this.stage === "playing") this.holdUntil = Math.max(this.holdUntil, now + 1800);
        if (this.stage === "roundOver" || this.stage === "matchOver") this.stageAt = now;
      }
      const game = this.game;
      if (game.phase === "playing") {
        const seat = game.turn;
        if (seat != null && this.isInactive(seat)) {
          const isBot = this.seats[seat].kind === "bot";
          if (!this.botDue.has(seat)) {
            // 托管的人马上交给电脑；掉线、暂离的人多等一会儿，说不定马上就回来了
            const grace = isBot ? this.botDelay() : this.seats[seat].auto ? AUTO_GRACE : OFFLINE_GRACE;
            this.botDue.set(seat, Math.max(now + this.botDelay(), isBot ? this.holdUntil : now + grace));
          } else if (now >= this.botDue.get(seat)) {
            this.botDue.delete(seat);
            this.botMove(seat);
            dirty = true;
          }
        } else if (seat != null) {
          this.botDue.delete(seat);
        }
      } else if (game.phase === "tribute") {
        const pending = game.tribute && game.tribute.pendingReturn;
        if (pending && this.isInactive(pending.recipient)) {
          if (!this.botDue.has(pending.recipient)) {
            const who = this.seats[pending.recipient];
            this.botDue.set(pending.recipient, now + (who.auto ? 900 : OFFLINE_GRACE));
          }
          else if (now >= this.botDue.get(pending.recipient)) {
            this.botDue.delete(pending.recipient);
            this.botReturn(pending.recipient);
            dirty = true;
          }
        }
      }
      if (this.stage === "roundOver" || this.stage === "matchOver") {
        if (this.canAdvance(now)) {
          this.advance();
          dirty = true;
        }
      }
      if (dirty) this.changed();
      return dirty;
    }

    /**
     * 结算画面能不能进入下一步：该准备的真人都准备好了，或者等够了时间。
     * 坐着的真人都掉线了、只有等座位的人在线：也发下一局，好让他坐下。
     */
    canAdvance(now) {
      const need = this.humans().filter((seat) => seat.connected);
      if (!need.length) return this.attended() && now - this.stageAt >= IDLE_TIMEOUT;
      if (need.every((seat) => this.ready.has(seat.id))) return true;
      return now - this.stageAt >= READY_TIMEOUT;
    }

    advance() {
      if (this.stage === "roundOver") {
        this.seatWaiting();
        this.syncNames();
        this.syncHumans();
        if (!this.game.nextHand()) return;
        this.applyPendingCheats();
        this.beginHand();
      } else if (this.stage === "matchOver") {
        this.newMatch();
      }
      this.changed();
    }

    // ---------- 给玩家看的数据 ----------

    /** 每个座位此刻轮到电脑代打的原因："bot" | "offline" | "auto" | null。 */
    seatStatus(seat) {
      if (seat.kind === "bot") return "bot";
      if (seat.kind !== "human") return null;
      if (seat.auto) return "auto";
      if (!seat.connected) return seat.away != null ? "away" : "offline";
      return null;
    }

    roomView() {
      const host = this.hostSeat();
      const needed = this.humans().filter((seat) => seat.connected);
      return {
        code: this.code,
        stage: this.stage,
        paused: this.paused,
        difficulty: this.difficulty,
        matchId: this.matchId,
        handNumber: this.game ? this.game.handNumber : 0,
        hostSeat: host ? host.seat : null,
        seats: this.seats.map((seat) => ({
          seat: seat.seat,
          name: seat.kind ? seat.name : "",
          kind: seat.kind,
          avatar: seat.avatar,
          status: this.seatStatus(seat),
          cards: this.game && seat.kind ? this.game.players[seat.seat].hand.length : 0,
          place: this.game && seat.kind ? this.game.players[seat.seat].finishPlace : null,
        })),
        waiting: this.waiting.map((entry) => ({ name: entry.name, connected: entry.connected })),
        ready: {
          seats: this.seats.filter((seat) => seat.kind === "human" && this.ready.has(seat.id)).map((seat) => seat.seat),
          needed: needed.length,
          done: needed.filter((seat) => this.ready.has(seat.id)).length,
          secondsLeft: Math.max(0, Math.ceil((READY_TIMEOUT - (this.now() - this.stageAt)) / 1000)),
        },
        started: this.stage !== "lobby",
      };
    }

    /**
     * 把牌局数据转成“以这个玩家为南家”的样子：座位重新编号，
     * 别人手里的牌只给张数（本局结束时才亮出来），记录只留最近的几条。
     */
    gameView(viewer) {
      const shift = viewer;
      const rel = (seat) => (seat == null ? seat : (seat - shift + 4) % 4);
      const data = this.game.toJSON();
      const reveal = data.phase === "roundEnd" || data.phase === "matchEnd";
      const flip = shift % 2 === 1;
      data.players = [0, 1, 2, 3].map((index) => {
        const source = data.players[(shift + index) % 4];
        const hand = index === 0 || reveal ? source.hand : [];
        return {
          seat: index,
          name: source.name,
          seatName: E.seatName(index),
          team: index % 2,
          isHuman: index === 0,
          controllerSlot: null,
          hand,
          handCount: source.hand.length,
          finishPlace: source.finishPlace,
          finishOrder: source.finishOrder,
          passed: source.passed,
          lastPassSeq: source.lastPassSeq,
        };
      });
      data.options = { ...(data.options || {}), humanSeats: [0], controllerSlots: {} };
      data.turn = rel(data.turn);
      if (flip) {
        data.teamLevels = swapPair(data.teamLevels);
        data.teamLevelsBefore = swapPair(data.teamLevelsBefore);
        data.activeTeam = flipTeam(data.activeTeam);
        data.matchWinner = flipTeam(data.matchWinner);
      }
      if (data.trick) {
        const trick = { ...data.trick };
        trick.lastPlayer = rel(trick.lastPlayer);
        trick.previousPlayer = rel(trick.previousPlayer);
        trick.leader = rel(trick.leader);
        trick.passesBy = (trick.passesBy || []).map(rel);
        const bySeat = {};
        for (const key of Object.keys(trick.playsBySeat || {})) bySeat[rel(Number(key))] = trick.playsBySeat[key];
        trick.playsBySeat = bySeat;
        data.trick = trick;
      }
      data.finishOrder = (data.finishOrder || []).map(rel);
      delete data.lastAction; // 上一局最后一手牌的记录，界面用不到
      for (const key of ["roundResult", "lastRoundResult", "pendingPreviousResult"]) {
        if (data[key]) data[key] = rotateResult(flip ? flipResult(data[key]) : data[key], shift);
      }
      if (data.tribute) {
        const tribute = { ...data.tribute };
        const fixMove = (item) =>
          item ? { ...item, from: rel(item.from), to: rel(item.to) } : item;
        const fixPending = (item) =>
          item ? { ...item, recipient: rel(item.recipient), payer: rel(item.payer) } : item;
        if (Array.isArray(tribute.entries)) tribute.entries = tribute.entries.map(fixMove);
        if (Array.isArray(tribute.logs)) {
          // 进贡的牌是明牌，谁都看得到；还贡是暗牌，只有当事人看得到：
          // 给别人发一张背面，文字里也不说是什么牌
          const players = this.game.players;
          tribute.logs = tribute.logs.map((line) => {
            if (!line || line.kind !== "return" || !line.card) return fixMove(line);
            if (line.from === shift || line.to === shift) return fixMove(line);
            return fixMove({
              ...line,
              card: { ...HIDDEN_CARD },
              text: `${players[line.from].name} 还贡一张暗牌给 ${players[line.to].name}`,
            });
          });
        }
        if (tribute.pendingReturn) tribute.pendingReturn = fixPending(tribute.pendingReturn);
        if (Array.isArray(tribute.pendingReturns)) tribute.pendingReturns = tribute.pendingReturns.map(fixPending);
        tribute.leader = rel(tribute.leader);
        data.tribute = tribute;
      }
      data.log = slimLog(data.log).map((entry) => (Number.isInteger(entry.seat) ? { ...entry, seat: rel(entry.seat) } : entry));
      return data;
    }

    /** 玩家 id 能看到的一切。不认识的 id 返回 null。 */
    view(id) {
      const seat = this.seatOf(id);
      const me = seat || this.waitingOf(id);
      if (!me) return null;
      const view = {
        version: this.version,
        code: this.code,
        me: {
          id: me.id,
          seat: seat ? seat.seat : null,
          name: me.name,
          avatar: me.avatar,
          isHost: this.isHost(me.id),
          auto: me.auto,
        },
        room: this.roomView(),
      };
      if (seat && this.game && this.stage !== "lobby") {
        view.game = this.gameView(seat.seat);
        view.players = [0, 1, 2, 3].map((index) => {
          const source = this.seats[(seat.seat + index) % 4];
          return {
            seat: index,
            name: source.name,
            avatar: source.avatar,
            kind: source.kind,
            status: this.seatStatus(source),
            isHost: this.isHost(source.id),
          };
        });
      }
      return view;
    }
  }

  return { Table, roomCode, cleanName, DEAD_MS, AWAY_GRACE, READY_TIMEOUT };
});
