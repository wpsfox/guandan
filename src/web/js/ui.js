/* =========================================================
   掼蛋 · 界面与交互
   ========================================================= */
(function () {
  "use strict";

  const E = window.GDEngine;
  const AI = window.GDAI;
  const HAND = window.GDHand;
  const HINT = window.GDHint;
  const NET = window.GDNet; // 联机连接层；老页面里没有它时只是不能联机
  if (!E || !AI || !HAND || !HINT) {
    document.body.innerHTML =
      '<p style="color:#fff;padding:40px;font:16px sans-serif">游戏引擎加载失败。</p>';
    return;
  }

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const DIFFICULTY_NOTES = {
    easy: "电脑会偶尔失误 · 适合熟悉牌型",
    standard: "会配合、会控牌 · 推荐的牌桌强度",
    challenge: "精于记牌与残局压制 · 认真较量",
  };
  const DIFFICULTY_NAMES = { easy: "休闲", standard: "标准", challenge: "挑战" };
  const TEAM_NAMES = ["南北队", "东西队"];
  const PLACE_NAMES = ["头游", "二游", "三游", "末游"];
  const SEAT_BUBBLE = { 0: "south", 1: "east", 2: "north", 3: "west" };
  const SEAT_NAMES = ["南家", "东家", "北家", "西家"];
  const SETTINGS_KEY = "guandan.settings.v2";
  const SAVE_KEY = "guandan.save.v2";
  const DEFAULT_SETTINGS = {
    sound: true,
    difficulty: "standard",
    speed: "normal",
    autoPass: true,
    inputHints: true,
    fontScale: "normal",
    sortMode: "smart",
    avatar: 0,
    voice: true,
    voiceVolume: 0.9,
    onlineName: "", // 联机时用的名字
  };
  const SPEED_LABELS = { slow: "慢", normal: "标准", fast: "快" };
  // 理牌方式：智能（按组合分组）、按点数、按花色。顶栏按钮和 S 键按这个顺序轮换。
  const SORT_MODES = ["smart", "rank", "suit"];
  const SORT_MODE_LABELS = { smart: "智能理牌", rank: "按点数", suit: "按花色" };

  /* ============================ 卡通头像 ============================ */
  // 原创的卡通动物头像。三个电脑玩家每场随机分配，自己的头像在设置里选。

  const avatarFace = (bg, body) =>
    `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" fill="${bg}"/>${body}</svg>`;
  const avatarEyes = (y = 31) =>
    `<circle cx="24" cy="${y}" r="3.1" fill="#2a2220"/><circle cx="40" cy="${y}" r="3.1" fill="#2a2220"/>` +
    `<circle cx="25.1" cy="${y - 1.2}" r="1.05" fill="#fff"/><circle cx="41.1" cy="${y - 1.2}" r="1.05" fill="#fff"/>`;
  const avatarCheeks = (y = 38, color = "#ff8f8f") =>
    `<ellipse cx="17.5" cy="${y}" rx="3.9" ry="2.4" fill="${color}" opacity=".55"/>` +
    `<ellipse cx="46.5" cy="${y}" rx="3.9" ry="2.4" fill="${color}" opacity=".55"/>`;
  const avatarSmile = (d = "M29 38.5q3 3.2 6 0", color = "#3a2a26") =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/>`;
  const avatarMuzzleMouth = (y = 39.6, color = "#6b4a34") =>
    `<path d="M32 ${y}v1.6M32 ${y + 1.6}q-1.6 2-3.4 1M32 ${y + 1.6}q1.6 2 3.4 1" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round"/>`;

  const AVATARS = [
    {
      name: "熊猫",
      svg: avatarFace(
        "#e4eee6",
        `<circle cx="15" cy="18" r="8" fill="#2b2624"/><circle cx="49" cy="18" r="8" fill="#2b2624"/>
         <circle cx="32" cy="34" r="20.5" fill="#fbfaf6"/>
         <ellipse cx="23.5" cy="31" rx="6.2" ry="7.6" transform="rotate(-20 23.5 31)" fill="#2b2624"/>
         <ellipse cx="40.5" cy="31" rx="6.2" ry="7.6" transform="rotate(20 40.5 31)" fill="#2b2624"/>
         <circle cx="24" cy="31" r="2.5" fill="#fff"/><circle cx="40" cy="31" r="2.5" fill="#fff"/>
         <circle cx="24.8" cy="30.2" r=".9" fill="#2b2624"/><circle cx="40.8" cy="30.2" r=".9" fill="#2b2624"/>
         <ellipse cx="32" cy="38" rx="2.8" ry="2" fill="#2b2624"/>${avatarMuzzleMouth(40, "#3a2a26")}`
      ),
    },
    {
      name: "小猫",
      svg: avatarFace(
        "#fde9d2",
        `<path d="M11.5 23 13.5 7.5 27 15.5z" fill="#f3a24d"/><path d="M52.5 23 50.5 7.5 37 15.5z" fill="#f3a24d"/>
         <path d="M14.6 18.6 15.8 11.4 21.6 15z" fill="#f7c4c8"/><path d="M49.4 18.6 48.2 11.4 42.4 15z" fill="#f7c4c8"/>
         <circle cx="32" cy="34" r="20.5" fill="#f3a24d"/>
         <path d="M32 14.5v6M25 15.8l1.8 5.6M39 15.8l-1.8 5.6" stroke="#cf7a2b" stroke-width="2.2" stroke-linecap="round"/>
         ${avatarEyes()}
         <path d="M29.2 36.6h5.6L32 40z" fill="#e26d78"/>${avatarMuzzleMouth(40, "#8a4a1f")}${avatarCheeks()}
         <path d="M8 33.5h8M8.5 38.5l7.5-2M48 33.5h8M48.5 36.5l7.5 2" stroke="#b96a25" stroke-width="1.2" stroke-linecap="round"/>`
      ),
    },
    {
      name: "狐狸",
      svg: avatarFace(
        "#e5efda",
        `<path d="M9 25 11.5 6.5 27 16z" fill="#f08a3c"/><path d="M55 25 52.5 6.5 37 16z" fill="#f08a3c"/>
         <path d="M11 15.5 11.5 6.5 19 11z" fill="#4a2a1c"/><path d="M53 15.5 52.5 6.5 45 11z" fill="#4a2a1c"/>
         <circle cx="32" cy="34" r="20.5" fill="#f08a3c"/>
         <path d="M12 35.5c0-4.6 9-8.5 20-8.5s20 3.9 20 8.5a20 20 0 0 1-40 0z" fill="#fff5e8"/>
         ${avatarEyes()}
         <ellipse cx="32" cy="38.5" rx="2.9" ry="2.2" fill="#3a2721"/>${avatarMuzzleMouth(40.6, "#5a3a2c")}`
      ),
    },
    {
      name: "兔子",
      svg: avatarFace(
        "#f1e6f4",
        `<ellipse cx="23" cy="12.5" rx="5.6" ry="13" transform="rotate(-9 23 12.5)" fill="#f6f3ee"/>
         <ellipse cx="41" cy="12.5" rx="5.6" ry="13" transform="rotate(9 41 12.5)" fill="#f6f3ee"/>
         <ellipse cx="23" cy="13.5" rx="2.6" ry="8.5" transform="rotate(-9 23 13.5)" fill="#f5bfc8"/>
         <ellipse cx="41" cy="13.5" rx="2.6" ry="8.5" transform="rotate(9 41 13.5)" fill="#f5bfc8"/>
         <circle cx="32" cy="37" r="19" fill="#f6f3ee"/>
         ${avatarEyes(35)}
         <path d="M29.6 40.4h4.8L32 43z" fill="#e8798a"/>${avatarMuzzleMouth(43, "#6b5550")}${avatarCheeks(42, "#f7a9b6")}`
      ),
    },
    {
      name: "青蛙",
      svg: avatarFace(
        "#e2f2df",
        `<ellipse cx="32" cy="38" rx="22" ry="17.5" fill="#5fbd57"/>
         <circle cx="21.5" cy="19" r="7.5" fill="#5fbd57"/><circle cx="42.5" cy="19" r="7.5" fill="#5fbd57"/>
         <circle cx="21.5" cy="19" r="4.4" fill="#fff"/><circle cx="42.5" cy="19" r="4.4" fill="#fff"/>
         <circle cx="21.5" cy="19.6" r="2.3" fill="#2a2220"/><circle cx="42.5" cy="19.6" r="2.3" fill="#2a2220"/>
         <circle cx="29.4" cy="32.5" r="1" fill="#2f6b2a"/><circle cx="34.6" cy="32.5" r="1" fill="#2f6b2a"/>
         <path d="M22 39.5q10 7.5 20 0" fill="none" stroke="#2f6b2a" stroke-width="2" stroke-linecap="round"/>
         ${avatarCheeks(42, "#ffd27d")}`
      ),
    },
    {
      name: "小熊",
      svg: avatarFace(
        "#f5e8d5",
        `<circle cx="14.5" cy="17" r="7.5" fill="#b17c48"/><circle cx="49.5" cy="17" r="7.5" fill="#b17c48"/>
         <circle cx="14.5" cy="17" r="3.9" fill="#e3bf8f"/><circle cx="49.5" cy="17" r="3.9" fill="#e3bf8f"/>
         <circle cx="32" cy="34" r="20.5" fill="#b17c48"/>
         <ellipse cx="32" cy="40" rx="9.2" ry="7" fill="#ecd1a6"/>
         ${avatarEyes()}
         <ellipse cx="32" cy="37.4" rx="3.1" ry="2.3" fill="#3f2c22"/>${avatarMuzzleMouth(39.6)}`
      ),
    },
    {
      name: "老虎",
      svg: avatarFace(
        "#fff0d4",
        `<circle cx="14.5" cy="17.5" r="7.8" fill="#f4a62a"/><circle cx="49.5" cy="17.5" r="7.8" fill="#f4a62a"/>
         <circle cx="14.5" cy="17.5" r="4" fill="#7c4b24"/><circle cx="49.5" cy="17.5" r="4" fill="#7c4b24"/>
         <circle cx="32" cy="34" r="20.5" fill="#f4a62a"/>
         <path d="M32 13.8v6.4M24.6 15.2l2.2 6M39.4 15.2l-2.2 6M13.5 30h5.5M45 30h5.5M15 39.5l5-2.4M44 37.1l5 2.4" stroke="#3b2a1f" stroke-width="2.5" stroke-linecap="round"/>
         <ellipse cx="32" cy="40.5" rx="9.6" ry="6.8" fill="#fdf6e8"/>
         ${avatarEyes()}
         <ellipse cx="32" cy="37.6" rx="2.9" ry="2.1" fill="#5a3a2c"/>${avatarMuzzleMouth(39.6)}`
      ),
    },
    {
      name: "企鹅",
      svg: avatarFace(
        "#dfeaf5",
        `<ellipse cx="32" cy="35" rx="21" ry="20" fill="#2f3744"/>
         <path d="M26 12q3-4 6-3M32 8.5q1-3.5 4-4.5" stroke="#2f3744" stroke-width="1.9" stroke-linecap="round" fill="none"/>
         <ellipse cx="32" cy="38.5" rx="14.5" ry="11.5" fill="#fff"/>
         ${avatarEyes(34)}
         <path d="M27.4 37.6h9.2L32 42.6z" fill="#f6a431"/>${avatarCheeks(39.5, "#ffb3a0")}`
      ),
    },
    {
      name: "小猪",
      svg: avatarFace(
        "#ffe2e6",
        `<path d="M10.5 21.5 14 8.5 27 16.5z" fill="#f5b3bf"/><path d="M53.5 21.5 50 8.5 37 16.5z" fill="#f5b3bf"/>
         <circle cx="32" cy="34" r="20.5" fill="#f5b3bf"/>
         ${avatarEyes()}
         <ellipse cx="32" cy="39" rx="7.8" ry="5.6" fill="#ea8da0"/>
         <ellipse cx="29.2" cy="39" rx="1.35" ry="2.1" fill="#b6586d"/><ellipse cx="34.8" cy="39" rx="1.35" ry="2.1" fill="#b6586d"/>
         ${avatarSmile("M28.6 45.8q3.4 2.2 6.8 0", "#a5525f")}${avatarCheeks(33.5, "#f08fa0")}`
      ),
    },
    {
      name: "考拉",
      svg: avatarFace(
        "#e6ecf2",
        `<circle cx="11.5" cy="21" r="8.6" fill="#98a5b2"/><circle cx="52.5" cy="21" r="8.6" fill="#98a5b2"/>
         <circle cx="11.5" cy="21" r="4.8" fill="#d9bdc6"/><circle cx="52.5" cy="21" r="4.8" fill="#d9bdc6"/>
         <circle cx="32" cy="34" r="20.5" fill="#98a5b2"/>
         ${avatarEyes()}
         <rect x="28.2" y="33.4" width="7.6" height="9.6" rx="3.8" fill="#3f3540"/>
         <path d="M32 43v1.6M32 44.6q-1.6 2-3.4 1M32 44.6q1.6 2 3.4 1" fill="none" stroke="#4a3f4b" stroke-width="1.7" stroke-linecap="round"/>
         ${avatarCheeks(40, "#f3a7b4")}`
      ),
    },
    {
      name: "猴子",
      svg: avatarFace(
        "#fdebd3",
        `<circle cx="10.5" cy="32" r="5.6" fill="#c4874b"/><circle cx="53.5" cy="32" r="5.6" fill="#c4874b"/>
         <circle cx="10.5" cy="32" r="2.8" fill="#e8b98a"/><circle cx="53.5" cy="32" r="2.8" fill="#e8b98a"/>
         <circle cx="32" cy="34" r="20.5" fill="#c4874b"/>
         <path d="M12.6 33.2a7.2 7.2 0 0 1 12.3-4.9 13.6 13.6 0 0 1 14.2 0 7.2 7.2 0 0 1 12.3 4.9c0 8.2-8.7 13.8-19.4 13.8s-19.4-5.6-19.4-13.8z" fill="#f7dcb8"/>
         ${avatarEyes(31.5)}
         <circle cx="30.3" cy="37.6" r=".9" fill="#7a5234"/><circle cx="33.7" cy="37.6" r=".9" fill="#7a5234"/>
         ${avatarSmile("M27.5 41.2q4.5 4 9 0", "#7a5234")}${avatarCheeks(39, "#f39a8a")}`
      ),
    },
    {
      name: "小鸡",
      svg: avatarFace(
        "#fff5d6",
        `<path d="M26.5 14.5q.2-5 2.8-6.6M31.6 13q0-5.4 2-7.2M36.6 14q2.2-4.4 4.6-5" stroke="#e8a21f" stroke-width="1.9" stroke-linecap="round" fill="none"/>
         <circle cx="32" cy="35" r="20.5" fill="#ffd44f"/>
         ${avatarEyes()}
         <path d="M27.2 36.6h9.6L32 41.8z" fill="#f39220"/>${avatarCheeks(41, "#ff9d5c")}`
      ),
    },
  ];

  function loadStoredSettings() {
    const settings = { ...DEFAULT_SETTINGS };
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") Object.assign(settings, parsed);
      }
      const legacySound = localStorage.getItem("guandan.sound");
      if (legacySound === "off") settings.sound = false;
    } catch (e) {}
    if (!DIFFICULTY_NAMES[settings.difficulty]) settings.difficulty = "standard";
    if (!SPEED_LABELS[settings.speed]) settings.speed = "normal";
    if (!["normal", "large"].includes(settings.fontScale)) settings.fontScale = "normal";
    if (typeof settings.voice !== "boolean") settings.voice = true;
    if (![0.5, 0.9, 1].includes(settings.voiceVolume)) settings.voiceVolume = 0.9;
    if (!SORT_MODES.includes(settings.sortMode)) settings.sortMode = "smart";
    // 旧版本的默认是“按点数”。没有亲手选过的话，直接换成新的智能理牌。
    if (settings.sortMode === "rank" && !settings.sortModeChosen) settings.sortMode = "smart";
    // 炸弹不再需要确认：旧版本存过的这一项直接丢掉。
    delete settings.bombConfirm;
    settings.avatar = avatarIndexOf(settings.avatar);
    return settings;
  }

  function saveStoredSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
      localStorage.setItem("guandan.sound", state.settings.sound ? "on" : "off");
    } catch (e) {}
  }

  const initialSettings = loadStoredSettings();

  const state = {
    screen: "home",
    game: null,
    humanCount: 1,
    humanSeats: [0],
    avatars: [0, 1, 2, 3], // 四个座位用的头像（南家是自己选的，其余每场随机）
    difficulty: initialSettings.difficulty,
    openHands: false,
    party: false,
    beginner: false,
    selected: new Set(),
    hintIds: new Set(),
    // 提示：同一回合里连按，在几个方案之间切换
    hintKey: "",
    hintIndex: 0,
    hintCount: 0,
    hintBusy: false,
    hintCache: null, // { key, promise } 这一回合已经算好的提示
    flushIds: new Set(), // 「同花顺」按钮标出来、固定在手牌最左边的那一组
    focusIndex: 0,
    viewSeat: 0,
    lastHumanSeat: 0,
    controllers: [],
    nativeBridge: false,
    sound: initialSettings.sound,
    settings: initialSettings,
    audioCtx: null,
    aiTimer: null,
    aiToken: 0,
    resultTimer: null,
    toastTimer: null,
    autoPassTimer: null,
    autoPassToken: 0,
    paused: false,
    aiPending: false,
    uiFocus: null,
    tutorialOpen: false,
    tutorialStep: 0,
    tutorialSelection: new Set(),
    tutorialFocus: 0,
    tutorialQuizAnswer: null,
    tutorialSolved: {},
    tributeSelection: null,
    tributeFocus: 0,
    announcedHand: 0, // 这一局已经播报过的节点：头游、双下
    announcedFirst: false,
    announcedDouble: false,
    tributeSeen: null, // 这一局的进贡表演看到哪一步了：{ hand, paid, returned }
    tributeShow: null, // 正在进行的进贡表演
    showToken: 0,
    dealToken: 0,
    lastHandNumber: 0,
    inputMode: "pointer",
    confirmAction: null,
    resumeInfo: null,
    historyOpenFrom: null,
    // 牌桌增量渲染用的状态
    cardEls: new Map(),
    trickView: { center: null, slots: {}, sweeps: [] },
    handLayoutDirty: false,
    handGroupOf: null, // 智能理牌：每张牌属于第几组（牌 id → 组号），组与组之间留空白
    handGapReserve: 0, // 理牌那一刻的组数：给组间空白预留位置，之后出牌间距不变
  };

  function escapeHTML(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function seatName(seat) {
    return SEAT_NAMES[seat] || "座位";
  }

  function teamName(team) {
    if (!state.game) return TEAM_NAMES[team] || "队伍";
    const humans = state.humanSeats;
    if (humans.length <= 1) return team === E.teamOfSeat(humans[0]) ? "我方" : "对方";
    if (humans.every((s) => E.teamOfSeat(s) === E.teamOfSeat(humans[0]))) {
      return team === E.teamOfSeat(humans[0]) ? "我方" : "对方";
    }
    return TEAM_NAMES[team] || "队伍";
  }

  function humanIndex(seat) {
    return state.humanSeats.indexOf(seat);
  }

  function displayPlayerName(seat) {
    if (!state.game) return seatName(seat);
    const player = state.game.players[seat];
    if (!player) return seatName(seat);
    if (player.isHuman) {
      if (state.humanSeats.length <= 1) return "你";
      if (seat === 0) return "你";
      return `玩家 ${humanIndex(seat) + 1}`;
    }
    const info = Online.view && Online.view.players ? Online.view.players[seat] : null;
    return info ? info.name : seatName(seat);
  }

  function playerLabel(seat) {
    if (!state.game) return seatName(seat);
    const name = displayPlayerName(seat);
    const base = seatName(seat);
    return name === base ? base : `${name} · ${base}`;
  }

  /** 以玩家（南家）为参照：你 / 下家 / 对家 / 上家。牌局记录里用来标关系。 */
  function seatRelation(seat) {
    if (seat == null || !state.game) return "";
    const base = state.humanSeats[0] ?? 0;
    if (seat === base) return "你";
    const diff = (seat - base + 4) % 4;
    if (diff === 1) return "下家";
    if (diff === 2) return "对家";
    return "上家";
  }

  function controllerName(index) {
    const c = state.controllers.find((x) => x.index === index);
    if (!c) return `Joy-Con ${index + 1}`;
    return c.short || c.name || `Joy-Con ${index + 1}`;
  }

  function shortControllerName(id, index) {
    const text = String(id || "");
    if (/joy-con\s*\(l\)|joy-con l/i.test(text)) return `Joy-Con L`;
    if (/joy-con\s*\(r\)|joy-con r/i.test(text)) return `Joy-Con R`;
    if (/joy-con/i.test(text)) return `Joy-Con ${index + 1}`;
    if (/pro controller/i.test(text)) return `Pro 手柄 ${index + 1}`;
    if (/xbox/i.test(id)) return `Xbox 手柄 ${index + 1}`;
    if (/dualsense|dualshock|playstation/i.test(id)) return `PS 手柄 ${index + 1}`;
    return `手柄 ${index + 1}`;
  }

  function levelText(level) {
    return E.levelLabel(level);
  }

  function placeLabel(place) {
    return PLACE_NAMES[place - 1] || `第 ${place} 名`;
  }

  function fmtSeatTeam(seat) {
    return teamName(E.teamOfSeat(seat));
  }

  /* ============================ 声音 ============================ */

  const Sound = {
    ensure() {
      if (!state.sound) return null;
      if (!state.audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        try {
          state.audioCtx = new Ctx();
        } catch (e) {
          return null;
        }
      }
      if (state.audioCtx.state === "suspended") state.audioCtx.resume().catch(() => {});
      return state.audioCtx;
    },
    tone(freq, options = {}) {
      const ctx = this.ensure();
      if (!ctx) return;
      const {
        type = "sine",
        duration = 0.16,
        gain = 0.05,
        delay = 0,
        slide = 0,
        attack = 0.008,
      } = options;
      const start = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), start + duration);
      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + attack);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(amp).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.03);
    },
    noise(duration = 0.12, gain = 0.04, delay = 0, filterFreq = 2600) {
      const ctx = this.ensure();
      if (!ctx) return;
      const start = ctx.currentTime + delay;
      const frames = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < frames; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / frames) ** 2;
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = filterFreq;
      filter.Q.value = 0.7;
      const amp = ctx.createGain();
      amp.gain.value = gain;
      src.connect(filter).connect(amp).connect(ctx.destination);
      src.start(start);
    },
    select() {
      this.tone(860, { type: "sine", duration: 0.06, gain: 0.025 });
      this.tone(1180, { type: "sine", duration: 0.045, gain: 0.014, delay: 0.02 });
    },
    deselect() {
      this.tone(520, { type: "sine", duration: 0.05, gain: 0.018 });
    },
    play(strong) {
      if (strong) {
        this.bomb();
        return;
      }
      this.noise(0.09, 0.045);
      this.tone(190, { type: "triangle", duration: 0.11, gain: 0.04, slide: -50 });
      this.tone(110, { type: "sine", duration: 0.18, gain: 0.035, delay: 0.02 });
    },
    bomb() {
      this.noise(0.62, 0.16, 0, 760);
      this.noise(0.24, 0.09, 0.015, 3000);
      this.tone(58, { type: "sine", duration: 0.72, gain: 0.2, slide: -20, attack: 0.004 });
      this.tone(92, { type: "triangle", duration: 0.42, gain: 0.1, slide: -38 });
      this.tone(430, { type: "square", duration: 0.1, gain: 0.02, slide: -300 });
      this.tone(1180, { type: "sine", duration: 0.18, gain: 0.035, delay: 0.02, slide: -620 });
    },
    pass() {
      this.tone(220, { type: "triangle", duration: 0.1, gain: 0.035, slide: -80 });
      this.tone(160, { type: "sine", duration: 0.12, gain: 0.025, delay: 0.04 });
    },
    deal() {
      for (let i = 0; i < 10; i++) this.noise(0.045, 0.022, i * 0.045);
      this.tone(660, { type: "sine", duration: 0.2, gain: 0.025, delay: 0.05 });
    },
    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((n, i) => {
        this.tone(n, { type: "sine", duration: 0.65, gain: 0.06, delay: i * 0.11 });
        this.tone(n / 2, { type: "triangle", duration: 0.7, gain: 0.025, delay: i * 0.11 });
      });
    },
    error() {
      this.tone(180, { type: "sawtooth", duration: 0.16, gain: 0.035, slide: -40 });
    },
    levelUp() {
      [392, 523.25, 659.25, 880].forEach((n, i) =>
        this.tone(n, { type: "sine", duration: 0.5, gain: 0.05, delay: i * 0.09 })
      );
    },
  };

  /** 给 App 外壳发消息；在普通浏览器里运行时没有外壳，返回 false。 */
  function postNative(payload) {
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.guandan) {
        window.webkit.messageHandlers.guandan.postMessage(payload);
        return true;
      }
    } catch (e) {}
    return false;
  }

  function haptic(strong) {
    postNative({ type: "haptic", strong: !!strong });
  }

  /* ============================ 语音播报 ============================ */
  // 语音文件放在 assets/voice/v<几号>/<名字>-1.mp3。每一套一个文件夹（v1 到 v4），牌桌上四家各用一套：
  // 单人版按座位固定（VOICE_BY_SEAT），联机时每人自己选（见 voiceOf）。
  // 文件不存在就安静跳过，不报错、不打断牌局。
  const VOICE_DIR = "assets/voice/";
  const VOICE_SETS = [1, 2, 3, 4];
  const VOICE_BY_SEAT = [1, 2, 3, 4]; // 单人版：你、东家、北家、西家各用哪一套
  const VOICE_LABELS = ["一", "二", "三", "四"];
  const VOICE_VOLUMES = [0.5, 0.9, 1];
  const PASS_LINES = ["pass", "pass2", "pass3"]; // “不出”的三种说法：不出、过、要不起
  let passLine = 0;
  const VOICE_NAMES = [
    "pair",
    "triple",
    "fullhouse",
    "straight",
    "pairseq",
    "steel",
    "bomb",
    "straightflush",
    "jokerbomb",
    "pass",
    "pass2",
    "pass3",
    "beat",
    "tribute",
    "return",
    "anti",
    "first",
    "doubledown",
  ];
  const Voice = {
    clips: new Map(), // "<几号>/<名字>" → { list: [audio], missing }
    unlocked: false, // 已经有过一次“点按解锁”了（手机上不点一下就不出声）
    needsUnlock: false, // 解锁之后又新建了语音，下次点按时再解一次
    /** 在用户的点按里调用：每段语音悄悄放一下再停，之后程序就能随时放了。 */
    unlock() {
      this.unlocked = true;
      if (!this.needsUnlock && this.unlockedOnce) return;
      this.unlockedOnce = true;
      this.needsUnlock = false;
      this.clips.forEach((clip) => {
        clip.list.forEach((audio) => {
          // 静音放一下、马上停：要等真正开始放了再恢复声音，不然会“哔”一声
          audio.muted = true;
          const playing = audio.play();
          const restore = () => {
            audio.pause();
            audio.currentTime = 0;
            audio.muted = false;
          };
          if (playing && typeof playing.then === "function") playing.then(restore, () => (audio.muted = false));
          else restore();
        });
      });
    },
    clip(key, set) {
      const id = `${set}/${key}`;
      let clip = this.clips.get(id);
      if (clip) return clip;
      this.needsUnlock = this.unlocked;
      clip = { list: [], missing: false };
      this.clips.set(id, clip);
      const audio = new Audio(`${VOICE_DIR}v${set}/${key}-1.mp3`);
      audio.preload = "auto";
      // 这个文件不存在：这句整体不再尝试
      audio.addEventListener("error", () => {
        clip.list = [];
        clip.missing = true;
      });
      clip.list.push(audio);
      return clip;
    },
    preload() {
      if (!state.sound || !state.settings.voice) return;
      // 四套一共 72 段。App 里是本地文件，一次全读；网页上分几批读，别一下子挤满连接
      VOICE_SETS.forEach((set, index) => {
        const load = () => VOICE_NAMES.forEach((key) => this.clip(key, set));
        if (window.location.protocol === "file:" || index === 0) load();
        else setTimeout(() => load(), 600 * index);
      });
    },
    play(key, set) {
      // 没有对应语音的（比如单张不报）直接跳过，不去找文件
      if (!key || !state.sound || !state.settings.voice) return false;
      const clip = this.clip(key, VOICE_SETS.includes(set) ? set : VOICE_SETS[0]);
      if (clip.missing || !clip.list.length) return false;
      const audio = clip.list[0];
      try {
        audio.currentTime = 0;
        audio.volume = state.settings.voiceVolume;
        const playing = audio.play();
        if (playing && typeof playing.catch === "function") playing.catch(() => {});
      } catch (e) {
        return false;
      }
      return true;
    },
    /** 先说一句，说完了紧接一句（“管上”后面接牌型）。第一句没有录音，就直接说第二句。 */
    playThen(first, second, set) {
      if (!this.play(first, set)) return this.play(second, set);
      const audio = this.clip(first, VOICE_SETS.includes(set) ? set : VOICE_SETS[0]).list[0];
      let done = false;
      const next = () => {
        if (done) return;
        done = true;
        this.play(second, set);
      };
      audio.addEventListener("ended", next, { once: true });
      setTimeout(next, 2500); // 没等到“说完”（被打断了）：过一会儿也接上
      return true;
    },
  };

  /** 这个座位用哪套声音：联机时每人自己选的（记在座位上）；单人版按座位固定。 */
  function voiceOf(seat) {
    const online = Online.inGame && Online.view && Online.view.players ? Online.view.players[seat] : null;
    return (online && online.voice) || VOICE_BY_SEAT[((seat | 0) % 4 + 4) % 4];
  }

  /** 刚打出去的这一手是不是压着别人出的：看牌局记录的最后一条。 */
  function lastPlayBeat(game) {
    const entry = game.log[game.log.length - 1];
    return !!(entry && entry.kind === "play" && entry.beat);
  }

  /** 这一手牌该报什么；单张不报。 */
  function voiceKeyForPlay(play) {
    if (!play || play.type === "single") return "";
    return VOICE_NAMES.includes(play.type) ? play.type : "";
  }

  /** seat：谁出的牌；beat：是不是压着别人的牌。 */
  function announceMove(result, seat, beat) {
    if (!result || !result.ok) return;
    if (result.play) {
      Sound.play(result.play.bomb);
      const key = voiceKeyForPlay(result.play);
      // 压住了别人的牌：先说“管上”，再报牌型。单张照旧不报，免得太吵
      if (key && beat) Voice.playThen("beat", key, voiceOf(seat));
      else Voice.play(key, voiceOf(seat));
    } else {
      announcePass(seat);
    }
  }

  function announcePass(seat) {
    Sound.pass();
    // 不出、过、要不起：轮换着说
    passLine = (passLine + 1) % PASS_LINES.length;
    Voice.play(PASS_LINES[passLine], voiceOf(seat));
  }

  /** 有人打完牌、本局分出胜负时的播报。 */
  function announceProgress() {
    const game = state.game;
    if (!game) return;
    if (state.announcedHand !== game.handNumber) {
      state.announcedHand = game.handNumber;
      state.announcedFirst = false;
      state.announcedDouble = false;
    }
    // 头游、双下：让头游那个人自己说
    const hero = Number.isInteger(game.finishOrder[0]) ? voiceOf(game.finishOrder[0]) : undefined;
    if (!state.announcedFirst && game.finishOrder.length === 1) {
      state.announcedFirst = true;
      Voice.play("first", hero);
    }
    const result = game.roundResult;
    if (!state.announcedDouble && result && result.doubleDown) {
      state.announcedDouble = true;
      Voice.play("doubledown", hero);
    }
  }

  /* ============================ 扑克牌渲染 ============================ */

  function isRedCard(card) {
    return card.suit === "H" || card.suit === "D";
  }

  function wildBadgeText(card, play, level) {
    const activeLevel = level ?? (state.game ? state.game.level : 2);
    if (!E.isWild(card, activeLevel)) return "";
    if (play && play.wildAssignments && play.wildAssignments[card.id]) {
      const a = play.wildAssignments[card.id];
      return `→${a.label}${a.suit ? E.SUIT_MAP[a.suit]?.symbol || "" : ""}`;
    }
    return "配";
  }

  function cardFaceHTML(card, options = {}) {
    const level = options.level ?? (state.game ? state.game.level : 2);
    const play = options.play || null;
    const wild = E.isWild(card, level);
    const joker = E.isJoker(card);
    const levelCard = !joker && card.rank === level;
    const badge = wildBadgeText(card, play, level);
    const label = joker ? (card.rank === 17 ? "大" : "小") : E.rankLabel(card.rank);
    const suit = joker ? "王" : E.SUIT_MAP[card.suit]?.symbol || "";
    const corner = joker
      ? `<span class="pc-corner tl"><b>${label}</b><i>王</i></span>`
      : `<span class="pc-corner tl"><b>${escapeHTML(label)}</b><i>${suit}</i></span><span class="pc-center">${suit}</span><span class="pc-corner br"><b>${escapeHTML(label)}</b><i>${suit}</i></span>`;
    let badges = "";
    if (badge) badges += `<span class="pc-badge wild" title="逢人配">${escapeHTML(badge)}</span>`;
    else if (levelCard) badges += `<span class="pc-badge level" title="级牌">级</span>`;
    let cls = "playing-card";
    if (!joker && isRedCard(card)) cls += " red";
    if (joker) cls += ` joker ${card.rank === 17 ? "big" : "small"}`;
    if (wild) cls += " is-wild";
    if (levelCard) cls += " is-level-card";
    if (options.selected) cls += " is-selected";
    if (options.hint) cls += " is-hint";
    if (options.focus) cls += " is-focus";
    if (options.dimmed) cls += " is-dimmed";
    if (options.extraClass) cls += ` ${options.extraClass}`;
    const edge = wild
      ? '<span class="pc-edge wild" aria-hidden="true"></span>'
      : levelCard
      ? '<span class="pc-edge level" aria-hidden="true"></span>'
      : "";
    return {
      cls,
      html: `${edge}${corner}${badges}`,
      style: options.index != null ? `--i:${options.index};z-index:${options.index + 1};` : "",
      wild,
      label,
      suit,
    };
  }

  function createCard(card, options = {}) {
    const info = cardFaceHTML(card, options);
    const el = document.createElement("div");
    el.className = info.cls;
    el.dataset.id = card.id;
    if (info.style) el.setAttribute("style", info.style);
    el.innerHTML = info.html;
    if (options.index != null) el.dataset.index = String(options.index);
    if (options.interactive) {
      el.setAttribute("role", "button");
      el.setAttribute("tabindex", options.focus ? "0" : "-1");
      el.setAttribute("aria-pressed", options.selected ? "true" : "false");
      el.setAttribute(
        "aria-label",
        `${info.label}${info.suit}${info.wild ? "，逢人配" : ""}${options.selected ? "，已选中" : ""}`
      );
    }
    return el;
  }

  function createMiniCard(card, options = {}) {
    const level = options.level ?? (state.game ? state.game.level : 2);
    const wild = E.isWild(card, level);
    const joker = E.isJoker(card);
    const el = document.createElement("div");
    let cls = "mini-card";
    if (!joker && isRedCard(card)) cls += " red";
    if (joker) cls += ` joker ${card.rank === 17 ? "big" : "small"}`;
    if (options.className) cls += ` ${options.className}`;
    el.className = cls;
    if (options.title) el.title = options.title;
    if (joker) {
      el.innerHTML = `<b>${card.rank === 17 ? "大" : "小"}</b><i>王</i>`;
    } else {
      el.innerHTML = `<b>${escapeHTML(E.rankLabel(card.rank))}</b><i>${E.SUIT_MAP[card.suit]?.symbol || ""}</i>`;
    }
    if (wild) {
      const badge = document.createElement("span");
      badge.className = "mini-wild";
      badge.textContent = "配";
      el.appendChild(badge);
    }
    return el;
  }

  function miniCardHTML(card, level) {
    const wild = E.isWild(card, level);
    const joker = E.isJoker(card);
    const red = !joker && isRedCard(card);
    return `<div class="mini-card${red ? " red" : ""}${joker ? ` joker ${card.rank === 17 ? "big" : "small"}` : ""}">${
      joker
        ? `<b>${card.rank === 17 ? "大" : "小"}</b><i>王</i>`
        : `<b>${escapeHTML(E.rankLabel(card.rank))}</b><i>${E.SUIT_MAP[card.suit]?.symbol || ""}</i>`
    }${wild ? '<span class="mini-wild">配</span>' : ""}</div>`;
  }

  function deckFromSpecs(specs) {
    return E.demoCards(specs);
  }

  /* ============================ 首页与设置 ============================ */

  function syncSettingsUI() {
    $$("#difficulty-seg button").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.difficulty === state.difficulty);
    });
    const note = $("#players-note");
    if (note) note.textContent = "你坐南家 · 北家搭档 · 东家快攻 · 西家控场";
    const diffNote = $("#difficulty-note");
    if (diffNote) diffNote.textContent = DIFFICULTY_NOTES[state.difficulty] || "";
    renderControllerChips();
    updateSoundButtons();
    syncSettingControls();
    applyFontScale();
    renderInputHints();
    renderAvatarPicker();
    renderHomeAvatar();
    const sortBtn = $("#sort-btn");
    if (sortBtn) {
      sortBtn.dataset.mode = state.settings.sortMode;
      sortBtn.title = `切换理牌方式（S）· 当前${SORT_MODE_LABELS[state.settings.sortMode]}`;
    }
  }

  function syncSettingControls() {
    $$("#settings-body [data-setting]").forEach((group) => {
      const key = group.dataset.setting;
      const value =
        key === "sortMode"
          ? state.settings.sortMode
          : key === "fontScale"
          ? state.settings.fontScale
          : key === "speed"
          ? state.settings.speed
          : key === "difficulty"
          ? state.difficulty
          : state.settings[key];
      $$("button[data-value]", group).forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.value === String(value));
      });
    });
    $$("#settings-overlay [data-setting-toggle]").forEach((btn) => {
      const key = btn.dataset.settingToggle;
      const on = !!state.settings[key];
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-checked", on ? "true" : "false");
    });
  }

  function applyFontScale() {
    document.body.classList.toggle("font-large", state.settings.fontScale === "large");
  }

  function inputKeyLabels() {
    if (state.inputMode === "controller") {
      return { hint: "Y", clear: "L", pass: "B", play: "A" };
    }
    return { hint: "H", clear: "C", pass: "P", play: "⏎" };
  }

  function renderInputHints() {
    const labels = inputKeyLabels();
    const enabled = state.settings.inputHints;
    for (const key of ["hint", "clear", "pass", "play"]) {
      const el = $(`#${key}-key`);
      if (!el) continue;
      el.textContent = labels[key];
      el.style.display = enabled ? "" : "none";
    }
  }

  function setInputMode(mode) {
    if (!mode || state.inputMode === mode) return;
    state.inputMode = mode;
    document.body.dataset.inputMode = mode;
    renderInputHints();
  }

  function renderControllerChips() {
    const wrap = $("#home-controller-chips");
    if (!wrap) return;
    if (!state.controllers.length) {
      wrap.innerHTML = `<div class="controller-chip is-empty"><span class="chip-dot"></span>鼠标 / 等待 Joy-Con</div>`;
    } else {
      wrap.innerHTML = state.controllers
        .slice(0, 4)
        .map(
          (controller) =>
            `<div class="controller-chip is-connected" title="${escapeHTML(
              controller.name || controller.short || "手柄"
            )}"><span class="chip-dot"></span>${escapeHTML(
              controller.short || `手柄 ${controller.index + 1}`
            )}</div>`
        )
        .join("");
    }
    const note = $("#controller-note");
    if (note) {
      if (!state.controllers.length) {
        note.textContent = "单只 Joy-Con 也能完整操作";
      } else if (state.controllers.length > 1) {
        note.textContent = `已连接 ${Math.min(4, state.controllers.length)} 只 · 都会控制你`;
      } else {
        note.textContent = "已连接 1 只 · 可完整操作";
      }
    }
  }

  function updateSoundButtons() {
    const icon = $("#home-sound-icon");
    if (icon) icon.textContent = state.sound ? "♪" : "×";
    const stateLabel = $("#menu-sound-state");
    if (stateLabel) stateLabel.textContent = state.sound ? "开" : "关";
    const homeBtn = $("#home-sound-btn");
    if (homeBtn) homeBtn.classList.toggle("is-muted", !state.sound);
  }

  function updateControllers(list) {
    const previousCount = state.controllers.length;
    state.controllers = (list || [])
      .filter((c) => c && c.index != null)
      .sort((a, b) => a.index - b.index)
      .slice(0, 8)
      .map((c) => ({
        ...c,
        short: c.short || shortControllerName(c.name || c.id || "", c.index),
      }));
    renderControllerChips();
    if (isOverlayOpen("pair-overlay")) {
      renderPairStatus();
      if (state.controllers.length > previousCount) {
        const latest = state.controllers[state.controllers.length - 1];
        toast(`已连接 ${latest.short || "手柄"}`);
        Sound.select();
      }
    }
    if (
      state.controllers.length &&
      previousCount === 0 &&
      state.screen === "home" &&
      !state.nativeBridge
    ) {
      toast("手柄已连接 · 可以按 A 开始");
    }
    if (state.screen === "game" && previousCount > 0 && state.controllers.length < previousCount) {
      toast("有手柄断开连接，仍可用鼠标继续");
    }
  }

  function configureHumanSeats() {
    state.humanCount = 1;
    state.humanSeats = [0];
    state.party = false;
    state.openHands = false;
  }

  /* ============================ 自动存档 / 续局 ============================ */

  function readSavedGame() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.game || !Array.isArray(parsed.game.players)) return null;
      if (parsed.game.phase === "matchEnd" || parsed.game.phase === "idle") return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function humanHandCount(game) {
    const seat = game.options.humanSeats?.[0] ?? 0;
    return game.players[seat]?.hand?.length ?? 0;
  }

  function saveGame() {
    if (!state.game || Online.inGame) return; // 联机时牌局存在服务器上，本地不存
    const game = state.game;
    if (game.phase === "matchEnd") {
      clearSavedGame();
      return;
    }
    try {
      game.options.difficulty = state.difficulty;
      game.options.beginnerHints = state.beginner;
      const payload = {
        version: 2,
        savedAt: Date.now(),
        ui: {
          difficulty: state.difficulty,
          beginner: state.beginner,
          viewSeat: state.viewSeat,
          lastHumanSeat: state.lastHumanSeat,
          humanSeats: state.humanSeats.slice(),
          avatars: state.avatars.slice(),
          flushIds: Array.from(state.flushIds),
          tributeSeen: state.tributeSeen ? { ...state.tributeSeen } : null,
        },
        summary: {
          handNumber: game.handNumber,
          level: game.level,
          phase: game.phase,
          humanCards: humanHandCount(game),
          humanSeats: (game.options.humanSeats || [0]).slice(),
        },
        game: game.toJSON(),
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
      state.resumeInfo = payload;
    } catch (e) {
      // 存档失败不应打断牌局（例如隐私模式禁用 localStorage）。
    }
  }

  function clearSavedGame() {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch (e) {}
    state.resumeInfo = null;
    refreshResumeCard();
  }

  function refreshResumeCard() {
    const card = $("#resume-card");
    if (!card) return;
    const saved = state.resumeInfo || readSavedGame();
    state.resumeInfo = saved;
    if (!saved) {
      card.hidden = true;
      return;
    }
    const summary = saved.summary || {};
    const phase = summary.phase || saved.game?.phase;
    const level = summary.level ?? saved.game?.level ?? 2;
    const handNumber = summary.handNumber ?? saved.game?.handNumber ?? 1;
    const title = $("#resume-title");
    const meta = $("#resume-meta");
    if (title) {
      title.textContent = `第 ${handNumber} 局 · 打 ${levelText(level)}${
        phase === "tribute" ? " · 进贡还贡" : phase === "roundEnd" ? " · 本局结算" : ""
      }`;
    }
    if (meta) {
      const time = saved.savedAt ? new Date(saved.savedAt) : null;
      const timeText =
        time && !Number.isNaN(time.getTime())
          ? `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}`
          : "刚刚";
      meta.textContent = `南家 · 你还有 ${summary.humanCards ?? "?"} 张牌 · ${timeText} 保存`;
    }
    card.hidden = false;
  }

  function resumeSavedGame() {
    const saved = state.resumeInfo || readSavedGame();
    if (!saved) {
      toast("没有可继续的存档");
      refreshResumeCard();
      return;
    }
    let game;
    try {
      game = E.Game.fromJSON(saved.game, { rng: Math.random });
    } catch (e) {
      toast("存档损坏，无法继续", true);
      clearSavedGame();
      return;
    }
    closeAllOverlays();
    closeTutorial(true);
    state.resumeInfo = saved;
    state.game = game;
    state.humanSeats = (game.options.humanSeats || [0]).slice();
    state.humanCount = state.humanSeats.length;
    state.beginner = !!game.options.beginnerHints;
    state.difficulty = DIFFICULTY_NAMES[game.options.difficulty] ? game.options.difficulty : state.difficulty;
    state.settings.difficulty = state.difficulty;
    state.controllers.slice(0, state.humanSeats.length).forEach((controller, i) => {
      game.options.controllerSlots[state.humanSeats[i]] = controller.index;
      game.players[state.humanSeats[i]].controllerSlot = controller.index;
    });
    state.selected.clear();
    state.hintIds.clear();
    state.paused = false;
    state.aiPending = false;
    state.lastHandNumber = game.handNumber;
    state.viewSeat = game.players[saved.ui?.viewSeat]?.isHuman ? saved.ui.viewSeat : state.humanSeats[0];
    state.flushIds = new Set(Array.isArray(saved.ui?.flushIds) ? saved.ui.flushIds : []);
    const seenTribute = saved.ui?.tributeSeen;
    state.tributeSeen = seenTribute && typeof seenTribute === "object" ? { ...seenTribute } : null;
    applySortToHumanHand();
    const savedAvatars = Array.isArray(saved.ui?.avatars) ? saved.ui.avatars : null;
    if (savedAvatars && savedAvatars.length === 4 && savedAvatars.every((index) => AVATARS[index])) {
      state.avatars = savedAvatars.slice();
      // 自己的头像以当前设置为准；和电脑撞了就给电脑换一个。
      setUserAvatar(avatarIndexOf(state.settings.avatar));
    } else {
      rollAvatars();
    }
    window.__gd = game;
    window.__gdState = state;
    showScreen("game");
    renderGame();
    refreshResumeCard();
    if (game.phase === "tribute") {
      showTribute();
    } else if (game.phase === "roundEnd") {
      queueRoundResult();
    } else if (game.phase === "playing") {
      dealAnimation();
      scheduleAI();
      scheduleAutoPass();
    }
    toast("已恢复上次牌局");
  }

  /** 按当前理牌方式摆一手牌。智能理牌会把能凑成一组的牌放在一起。 */
  function sortedHand(cards, level, mode) {
    if (mode === "smart" && HAND) return HAND.smartSort(cards, level).cards;
    return E.sortHand(cards, level, mode === "suit" ? "suit" : "rank");
  }

  function applySortToHumanHand() {
    if (!state.game) return;
    const mode = state.settings.sortMode;
    state.handGroupOf = null;
    for (const seat of state.humanSeats) {
      const player = state.game.players[seat];
      if (!player) continue;
      if (mode === "smart" && HAND) {
        const sorted = HAND.smartSort(player.hand, state.game.level);
        player.hand = sorted.cards;
        if (seat === state.viewSeat) {
          const groups = new Map();
          sorted.groups.forEach((group, index) => group.ids.forEach((id) => groups.set(id, index)));
          state.handGroupOf = groups;
          state.handGapReserve = sorted.groups.length;
        }
      } else {
        player.hand = E.sortHand(player.hand, state.game.level, mode);
      }
    }
    // 「同花顺」标出来的那一组始终留在最左边
    pinFlushGroup();
  }

  /* ============================ 开局 ============================ */

  function startGame(beginner) {
    closeAllOverlays();
    closeTutorial(true);
    configureHumanSeats();
    state.beginner = !!beginner;
    state.selected.clear();
    state.hintIds.clear();
    state.flushIds.clear();
    state.focusIndex = 0;
    state.aiPending = false;
    state.paused = false;
    const controllerSlots = {};
    state.controllers.slice(0, state.humanSeats.length).forEach((controller, i) => {
      controllerSlots[state.humanSeats[i]] = controller.index;
    });
    state.game = new E.Game({
      humanSeats: state.humanSeats.slice(),
      difficulty: state.difficulty,
      openHands: state.openHands,
      controllerSlots,
      beginnerHints: state.beginner,
      rng: Math.random,
    });
    state.game.startMatch();
    // 调试与自动化测试入口（不影响正常游玩）
    window.__gd = state.game;
    window.__gdState = state;
    applySortToHumanHand();
    state.lastHandNumber = state.game.handNumber;
    const firstHuman = state.humanSeats.includes(state.game.turn) ? state.game.turn : state.humanSeats[0];
    state.viewSeat = firstHuman;
    state.lastHumanSeat = firstHuman;
    rollAvatars();
    Voice.preload();
    showScreen("game");
    renderGame();
    dealAnimation();
    Sound.deal();
    saveGame();
    if (state.game.phase === "tribute") {
      showTribute();
    } else {
      scheduleAI();
    }
  }

  function showScreen(screen) {
    state.screen = screen;
    $("#screen-home").classList.toggle("is-active", screen === "home");
    $("#screen-game").classList.toggle("is-active", screen === "game");
    $("#screen-lobby")?.classList.toggle("is-active", screen === "lobby");
    // 牌桌只按横屏排：手机竖着拿的时候提醒横过来（见样式表里的 .rotate-hint）
    document.body.classList.toggle("on-table", screen === "game");
    if (screen === "game") {
      keepScreenOn();
      requestAnimationFrame(() => {
        layoutHand();
        applyUiFocus();
      });
    } else {
      letScreenSleep();
      state.uiFocus = null;
      applyUiFocus();
    }
  }

  function dealAnimation() {
    const token = ++state.dealToken;
    const flare = $("#deal-flare");
    if (flare) {
      flare.classList.remove("is-active");
      void flare.offsetWidth;
      flare.classList.add("is-active");
    }
    const hand = $("#big-hand");
    if (hand) {
      hand.classList.remove("is-dealing");
      void hand.offsetWidth;
      hand.classList.add("is-dealing");
    }
    setTimeout(() => {
      if (token !== state.dealToken) return;
      if (hand) hand.classList.remove("is-dealing");
      if (flare) flare.classList.remove("is-active");
    }, 1200);
  }

  /* ============================ 牌桌渲染 ============================ */
  // 牌桌只更新变了的部分：出牌、不出都不再整体重建 DOM，避免闪屏。
  // 牌面节点按物理牌 id 复用——同一张牌从手里飞到桌面、再退回牌槽，始终是同一个节点。

  const SLOT_IDS = ["#slot-south", "#slot-east", "#slot-north", "#slot-west"];
  const FULL_HAND_SIZE = 27; // 一局开始时每人 27 张，手牌的间距按满手时算
  // 皇冠：桌上有牌 = 这手牌的主人；桌上没牌 = 有出牌权的人
  const CROWN_SVG = `<svg viewBox="0 0 48 38" aria-hidden="true">
    <defs><linearGradient id="gd-crown-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffeaa9"/><stop offset="1" stop-color="#e2a83a"/></linearGradient></defs>
    <path d="M5 13.5l8.6 6.6L24 6.2l10.4 13.9L43 13.5l-3.4 16.3H8.4z" fill="url(#gd-crown-gold)" stroke="#a86f1c" stroke-width="1.4" stroke-linejoin="round"/>
    <rect x="7.6" y="29.6" width="32.8" height="5" rx="2.5" fill="#c98a2a" stroke="#a86f1c" stroke-width="1.2"/>
    <circle cx="5" cy="12.4" r="2.7" fill="#ff6b6b" stroke="#a86f1c" stroke-width="1"/>
    <circle cx="24" cy="4.8" r="2.9" fill="#5aa9ff" stroke="#a86f1c" stroke-width="1"/>
    <circle cx="43" cy="12.4" r="2.7" fill="#ff6b6b" stroke="#a86f1c" stroke-width="1"/>
    <circle cx="16" cy="24.6" r="1.7" fill="#5aa9ff"/><circle cx="32" cy="24.6" r="1.7" fill="#5aa9ff"/>
  </svg>`;
  function canAnimate() {
    return (
      !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) &&
      typeof Element !== "undefined" &&
      typeof Element.prototype.animate === "function"
    );
  }

  /** FLIP：先量旧位置，改 DOM，再让节点从旧位置平滑走到新位置。 */
  function flip(nodes, mutate, options = {}) {
    if (!canAnimate()) {
      mutate();
      return null;
    }
    const first = nodes.map((el) => el.getBoundingClientRect());
    mutate();
    const duration = options.duration ?? 420;
    const stagger = options.stagger ?? 0;
    return nodes.map((el, i) => {
      const last = el.getBoundingClientRect();
      const dx = first[i].left - last.left;
      const dy = first[i].top - last.top;
      const sx = first[i].width / (last.width || 1);
      const sy = first[i].height / (last.height || 1);
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) {
        return null;
      }
      const end = getComputedStyle(el).transform;
      return el.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, transformOrigin: "0 0" },
          { transform: end === "none" ? "translate(0px, 0px)" : end, transformOrigin: "0 0" },
        ],
        {
          duration,
          delay: stagger * i,
          easing: options.easing || "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "backwards",
        }
      );
    });
  }

  /** 新牌从出牌者头像飞到桌面各自的位置。 */
  function flyIn(nodes, from) {
    if (!canAnimate() || !from) return;
    nodes.forEach((el, i) => {
      const rect = el.getBoundingClientRect();
      const dx = from.x - (rect.left + rect.width / 2);
      const dy = from.y - (rect.top + rect.height / 2);
      el.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(0.42) rotate(${i % 2 ? 7 : -7}deg)`, opacity: 0.3 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 520, delay: i * 30, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" }
      );
    });
  }

  function avatarCenter(seat) {
    const avatar = $(`#seat-${SEAT_BUBBLE[seat]} .avatar`);
    if (!avatar) return null;
    const rect = avatar.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  function handRects() {
    const map = new Map();
    $$(".playing-card", $("#big-hand")).forEach((el) => map.set(el.dataset.id, el.getBoundingClientRect()));
    return map;
  }

  /** 打出几张某牌后，其余手牌滑过来补位。 */
  function animateHandShift(before) {
    if (!canAnimate() || !before) return;
    $$(".playing-card", $("#big-hand")).forEach((el, i) => {
      const first = before.get(el.dataset.id);
      if (!first) return;
      const last = el.getBoundingClientRect();
      const dx = first.left - last.left;
      const dy = first.top - last.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      const end = getComputedStyle(el).transform;
      el.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: end === "none" ? "translate(0px, 0px)" : end }],
        { duration: 320, delay: i * 4, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" }
      );
    });
  }

  /** 桌面或牌槽里的牌面节点（与手牌共用同一个节点，挪过去时清掉手牌状态）。 */
  function tableCardNode(card, play, index) {
    let el = state.cardEls.get(card.id);
    if (!el) {
      el = document.createElement("div");
      el.dataset.id = card.id;
      state.cardEls.set(card.id, el);
    }
    const info = cardFaceHTML(card, {
      level: state.game.level,
      play,
      index,
      extraClass: play.bomb ? "bomb-card" : "",
    });
    el.className = info.cls;
    el.innerHTML = info.html;
    el.setAttribute("style", info.style || "");
    ["role", "tabindex", "aria-pressed", "aria-label"].forEach((attr) => el.removeAttribute(attr));
    delete el.dataset.index;
    return el;
  }

  function updateHandCardState(player, index, canInteract) {
    const card = player.hand[index];
    const el = card ? state.cardEls.get(card.id) : null;
    if (!el) return;
    const selected = state.selected.has(card.id);
    const focus = canInteract && index === state.focusIndex;
    const info = cardFaceHTML(card, {
      level: state.game.level,
      index,
      selected,
      hint: state.hintIds.has(card.id),
      focus,
    });
    // 只写有变化的属性，并且不碰 layoutHand() 排版用的行内样式（margin-left / --arc-y）。
    // 「同花顺」按钮标出来的那一组加一圈描边，清空选择后也还认得出来。
    let cls = state.flushIds.has(card.id) ? `${info.cls} is-flush` : info.cls;
    // 智能理牌：每组的第一张左边留白并投一道阴影，一眼看得出哪几张是一组
    if (index > 0 && state.settings.sortMode === "smart" && state.handGroupOf) {
      const groupOf = state.handGroupOf;
      if (groupOf.get(card.id) !== groupOf.get(player.hand[index - 1].id)) cls += " is-group-start";
    }
    if (el.className !== cls) el.className = cls;
    const zIndex = String(index + 1);
    if (el.style.getPropertyValue("--i") !== String(index)) el.style.setProperty("--i", String(index));
    if (el.style.zIndex !== zIndex) el.style.zIndex = zIndex;
    if (el.dataset.index !== String(index)) el.dataset.index = String(index);
    if (canInteract) {
      setAttr(el, "role", "button");
      setAttr(el, "tabindex", focus ? "0" : "-1");
      setAttr(el, "aria-pressed", selected ? "true" : "false");
      setAttr(
        el,
        "aria-label",
        `${info.label}${info.suit}${info.wild ? "，逢人配" : ""}${selected ? "，已选中" : ""}`
      );
    } else {
      ["role", "tabindex", "aria-pressed", "aria-label"].forEach((attr) => {
        if (el.hasAttribute(attr)) el.removeAttribute(attr);
      });
    }
  }

  function setAttr(el, name, value) {
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }

  function resolveViewSeat() {
    if (!state.game) return;
    const game = state.game;
    if (game.turn !== null && game.players[game.turn] && game.players[game.turn].isHuman) {
      state.viewSeat = game.turn;
      state.lastHumanSeat = game.turn;
      return;
    }
    if (state.humanSeats.length === 1) {
      state.viewSeat = state.humanSeats[0];
      state.lastHumanSeat = state.viewSeat;
      return;
    }
    const current = state.viewSeat;
    const currentIsHuman = state.humanSeats.includes(current);
    const currentHasCards = currentIsHuman && game.players[current].hand.length > 0;
    if (!currentIsHuman || (!currentHasCards && game.phase === "playing")) {
      const fallback =
        state.humanSeats.find((s) => game.players[s].hand.length > 0 && game.players[s].finishPlace === null) ||
        state.humanSeats.find((s) => game.players[s].hand.length > 0) ||
        state.humanSeats[0];
      state.viewSeat = fallback;
      if (state.humanSeats.includes(fallback)) state.lastHumanSeat = fallback;
    }
  }

  /** 整体重建：开局、续局、新一局、改设置时用。不做动画。 */
  function renderGame() {
    if (!state.game) return;
    resolveViewSeat();
    renderHeader();
    const hand = $("#big-hand");
    if (hand) {
      $$(".playing-card", hand).forEach((el) => state.cardEls.delete(el.dataset.id));
      hand.innerHTML = "";
    }
    state.handLayoutDirty = false;
    renderTrick({ full: true });
    syncSeats();
    syncOwnHand();
    syncActions();
    renderPeekHands();
    requestAnimationFrame(layoutHand);
  }

  /** 每一步行动之后调用：只更新有变化的部分。 */
  function syncTable(options = {}) {
    const game = state.game;
    if (!game) return;
    resolveViewSeat();
    const handHost = $("#big-hand");
    const viewPlayer = game.players[state.viewSeat];
    const domCount = handHost ? handHost.querySelectorAll(".playing-card").length : 0;
    // 手里的牌被打出去了：先记下其余牌的位置，稍后平滑补位。
    const beforeHand =
      options.animate && domCount > viewPlayer.hand.length ? handRects() : null;
    state.handLayoutDirty = false;
    renderHeader();
    renderTrick({ animate: !!options.animate });
    syncSeats();
    syncOwnHand();
    if (beforeHand) animateHandShift(beforeHand);
    syncActions();
  }

  function renderHeader() {
    const game = state.game;
    const title = $("#round-title");
    if (title) title.textContent = `第 ${game.handNumber} 局`;
    for (let team = 0; team < 2; team++) {
      const wrap = $(`#level-team-${team}`);
      if (!wrap) continue;
      wrap.classList.toggle("is-active", game.activeTeam === team);
      const label = wrap.querySelector(".team-copy small");
      if (label) label.textContent = teamName(team);
      const value = wrap.querySelector(".team-copy b");
      if (value) value.textContent = levelText(game.teamLevels[team]);
      const tag = $(`#level-tag-${team}`);
      if (tag) tag.textContent = game.activeTeam === team ? `本局打 ${levelText(game.level)}` : "";
    }
  }

  /* ---------- 座位：头像 + 剩余张数 + 头顶状态图标 ---------- */

  function ensureSeatPod(seat) {
    const host = $(`#seat-${SEAT_BUBBLE[seat]}`);
    if (!host) return null;
    if (!host.querySelector(".seat-pod")) {
      host.dataset.tone = String(seat);
      host.innerHTML = `
        <div class="seat-pod">
          <div class="avatar">
            <span class="avatar-face"></span>
            <span class="turn-crown" hidden>${CROWN_SVG}</span>
          </div>
          <div class="seat-info">
            <span class="card-count"><b>0</b><small>张</small></span>
            <span class="seat-name" hidden></span>
          </div>
        </div>
        <span class="finish-ribbon" hidden></span>
        <span class="pass-bubble">不出</span>
      `;
    }
    return host;
  }

  function syncSeat(seat) {
    const host = ensureSeatPod(seat);
    const game = state.game;
    if (!host || !game) return;
    const player = game.players[seat];
    if (!player) return;
    const trick = game.trick || null;
    const playing = game.phase === "playing";
    const finished = player.finishPlace !== null;
    const active = playing && game.turn === seat;
    const isLastPlayer = playing && !!trick && !!trick.lastPlay && trick.lastPlayer === seat;
    const passed = playing && !!trick && !!trick.passesBy && trick.passesBy.has(seat);
    host.dataset.tone = String(seat);
    host.classList.toggle("is-active", active);
    host.classList.toggle("is-last-player", isLastPlayer);
    host.classList.toggle("is-finished", finished);

    const avatar = $(".avatar", host);
    if (avatar) {
      avatar.classList.toggle("human", !!player.isHuman);
      avatar.classList.toggle("is-clickable", !!player.isHuman);
      const avatarIndex = state.avatars[seat];
      if (host.dataset.avatar !== String(avatarIndex)) {
        host.dataset.avatar = String(avatarIndex);
        const face = $(".avatar-face", avatar);
        if (face) face.innerHTML = avatarSVG(seat);
      }
    }
    const count = $(".card-count b", host);
    if (count) count.textContent = String(player.hand.length);
    // 联机时写名字；掉线、托管中名字变红
    const info = Online.inGame && Online.view && Online.view.players ? Online.view.players[seat] : null;
    const nameEl = $(".seat-name", host);
    if (nameEl) {
      nameEl.hidden = !info;
      nameEl.textContent = info ? (seat === 0 ? "你" : info.name) : "";
      const gone = !!info && (info.status === "offline" || info.status === "away");
      const auto = !!info && info.status === "auto";
      nameEl.classList.toggle("is-away", gone || auto);
      if (info && (gone || auto)) {
        const state = auto ? "托管" : info.status === "away" ? "暂离" : "掉线";
        nameEl.textContent = `${seat === 0 ? "你" : info.name} · ${state}`;
      }
    }

    // 皇冠：桌上有牌，戴在这手牌的主人头上；桌上没牌，戴在有出牌权的人头上
    const crown = $(".turn-crown", host);
    if (crown) crown.hidden = !(isLastPlayer || (active && !(trick && trick.lastPlay)));
    const ribbon = $(".finish-ribbon", host);
    if (ribbon) {
      ribbon.hidden = !finished;
      if (finished) ribbon.textContent = placeLabel(player.finishPlace);
    }
    // 收牌动画期间先保留“不出”气泡，让它和牌一起退场。
    const bubble = $(".pass-bubble", host);
    if (bubble && !state.trickView.sweeps.length) bubble.classList.toggle("is-visible", passed);
  }

  function syncSeats() {
    for (let seat = 0; seat < 4; seat++) syncSeat(seat);
  }

  function renderPeekHands() {
    const game = state.game;
    const map = {
      2: { id: "peek-north", rows: 2, perRow: 14 },
      3: { id: "peek-west", rows: 3, perRow: 14 },
      1: { id: "peek-east", rows: 3, perRow: 14 },
      0: { id: "peek-south", rows: 2, perRow: 14 },
    };
    for (let seat = 0; seat < 4; seat++) {
      const config = map[seat];
      const host = config ? $(`#${config.id}`) : null;
      if (!host) continue;
      host.innerHTML = "";
      const player = game.players[seat];
      const show =
        state.openHands &&
        state.viewSeat !== seat &&
        player.hand.length > 0 &&
        (game.phase === "playing" || game.phase === "roundEnd" || game.phase === "tribute");
      host.classList.toggle("has-cards", show);
      if (!show) continue;
      const label = document.createElement("div");
      label.className = "peek-label";
      label.textContent = `${displayPlayerName(seat)} · 明牌`;
      host.appendChild(label);
      const total = player.hand.length;
      const rowCount = Math.min(config.rows, Math.max(1, Math.ceil(total / config.perRow)));
      const perRow = Math.ceil(total / rowCount);
      for (let r = 0; r < rowCount; r++) {
        const row = document.createElement("div");
        row.className = "peek-row";
        const slice = player.hand.slice(r * perRow, (r + 1) * perRow);
        for (const card of slice) row.appendChild(createMiniCard(card));
        host.appendChild(row);
      }
    }
  }

  /* ---------- 桌面：中央是当前这一手，被压过的退回各家牌槽 ---------- */

  function trickHosts() {
    return ["#trick-cards", ...SLOT_IDS].map((sel) => $(sel)).filter(Boolean);
  }

  function dropCards(host) {
    $$(".playing-card", host).forEach((el) => state.cardEls.delete(el.dataset.id));
    host.innerHTML = "";
  }

  function hidePassBubbles() {
    $$(".pass-bubble.is-visible").forEach((el) => el.classList.remove("is-visible"));
  }

  /** 把还没结束的收牌动画立刻结算掉（新的一手到来时用）。 */
  function finishTrickMotion() {
    const running = state.trickView.sweeps;
    state.trickView.sweeps = [];
    running.forEach(({ host, animation }) => {
      animation.cancel();
      dropCards(host);
    });
    hidePassBubbles();
  }

  /** 本轮结束：中央和各家牌槽一起下沉淡出。 */
  function sweepTrick() {
    const view = state.trickView;
    const groups = trickHosts().filter((host) => host.children.length);
    if (!canAnimate()) {
      groups.forEach(dropCards);
      hidePassBubbles();
      return;
    }
    groups.forEach((host) => {
      const animation = host.animate(
        [
          { opacity: 1, transform: "translateY(0px)" },
          { opacity: 0, transform: "translateY(10px)" },
        ],
        { duration: 300, easing: "ease-in", fill: "forwards" }
      );
      const entry = { host, animation };
      view.sweeps.push(entry);
      animation.onfinish = () => {
        dropCards(host);
        // 撤掉 fill:forwards 留下的“透明”效果，否则之后放进这个容器的牌也会不可见。
        animation.cancel();
        view.sweeps = view.sweeps.filter((item) => item !== entry);
        if (!view.sweeps.length) hidePassBubbles();
      };
    });
  }

  /** 中央牌的宽度：牌多时自动收窄，并让开两侧的牌槽。 */
  function layoutCenterCards(count) {
    const host = $("#trick-cards");
    const stage = $("#table-stage");
    if (!host || !stage || !count) return;
    const stageWidth = stage.clientWidth || window.innerWidth;
    let left = stageWidth * 0.18;
    let right = stageWidth * 0.82;
    const west = $("#slot-west");
    const east = $("#slot-east");
    if (west && west.children.length) left = Math.max(left, west.getBoundingClientRect().right + 14);
    if (east && east.children.length) right = Math.min(right, east.getBoundingClientRect().left - 14);
    const available = Math.max(stageWidth * 0.3, Math.min(900, right - left));
    const gap = count > 8 ? 4 : 7;
    const maxWidth =
      window.innerHeight <= 350 ? 46 : window.innerHeight <= 520 ? 54 : window.innerWidth <= 640 ? 48 : window.innerHeight <= 700 ? 64 : 84;
    const width = Math.max(28, Math.min(maxWidth, Math.floor((available - gap * (count - 1)) / count)));
    host.style.setProperty("--trick-card-w", `${width}px`);
    host.style.setProperty("--trick-card-h", `${Math.round(width * 1.42)}px`);
    host.style.setProperty("--trick-gap", `${gap}px`);
  }

  function relayoutTrick() {
    const host = $("#trick-cards");
    if (host && host.children.length) layoutCenterCards(host.querySelectorAll(".playing-card").length);
  }

  function renderTrick(options = {}) {
    const host = $("#trick-cards");
    const game = state.game;
    if (!host || !game) return;
    const view = state.trickView;

    if (options.full) {
      finishTrickMotion();
      trickHosts().forEach(dropCards);
      view.center = null;
      view.slots = {};
    }

    const play = game.trick ? game.trick.lastPlay : null;
    if (!play) {
      // 没有牌可显示：要么桌面本来就是空的，要么本轮刚结束、把牌收走。
      if (!view.center) return;
      view.center = null;
      view.slots = {};
      host.classList.remove("is-bomb");
      if (options.animate) sweepTrick();
      else {
        trickHosts().forEach(dropCards);
        hidePassBubbles();
      }
      return;
    }

    const lastSeat = game.trick.lastPlayer;
    const previous = view.center;
    // 桌面没变（例如有人不出）：一张牌都不碰。
    if (previous && previous.play.seq === play.seq) return;
    finishTrickMotion();

    const animate = !!options.animate;
    view.center = { play, seat: lastSeat };
    host.classList.toggle("is-bomb", !!play.bomb);

    // 1) 牌槽：本轮各家最近一手（当前在中央的那一手除外）
    const bySeat = game.trick.playsBySeat || {};
    for (let seat = 0; seat < 4; seat++) {
      const slotPlay = bySeat[seat];
      if (!slotPlay || seat === lastSeat) {
        if (view.slots[seat] != null) {
          const empty = $(SLOT_IDS[seat]);
          if (empty) dropCards(empty);
          delete view.slots[seat];
        }
        continue;
      }
      if (view.slots[seat] === slotPlay.seq) continue;
      const slotHost = $(SLOT_IDS[seat]);
      if (!slotHost) continue;
      view.slots[seat] = slotPlay.seq;
      const fill = () =>
        slotHost.append(...slotPlay.cards.map((card, index) => tableCardNode(card, slotPlay, index)));
      // 刚被压下的那一手：从中央缩小、退回出牌者面前
      const nodes =
        previous && previous.seat === seat && previous.play.seq === slotPlay.seq
          ? slotPlay.cards.map((card) => state.cardEls.get(card.id))
          : [];
      const inCenter =
        nodes.length === slotPlay.cards.length && nodes.every((el) => el && el.parentElement === host);
      if (animate && inCenter) {
        slotHost.classList.add("is-moving");
        flip(nodes, fill, { duration: 500, stagger: 18, easing: "cubic-bezier(0.4, 0, 0.2, 1)" });
        setTimeout(() => slotHost.classList.remove("is-moving"), 500 + 18 * nodes.length + 40);
      } else {
        fill();
      }
    }

    // 2) 中央：新一手
    const nodes = play.cards.map((card, index) => tableCardNode(card, play, index));
    const handHost = $("#big-hand");
    const fromHand =
      !!handHost &&
      lastSeat === state.viewSeat &&
      !!game.players[lastSeat] &&
      game.players[lastSeat].isHuman &&
      nodes.every((el) => el.parentElement === handHost);
    layoutCenterCards(play.cards.length);
    if (animate && fromHand) {
      state.handLayoutDirty = true;
      flip(nodes, () => host.append(...nodes), {
        duration: 480,
        stagger: 22,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      });
    } else {
      host.append(...nodes);
      if (animate) flyIn(nodes, avatarCenter(lastSeat));
    }
  }

  function selectedCards() {
    const game = state.game;
    if (!game) return [];
    const player = game.players[state.viewSeat];
    if (!player) return [];
    return Array.from(state.selected)
      .map((id) => player.hand.find((card) => card.id === id))
      .filter(Boolean);
  }

  /** 手牌只建一次；之后只补新牌、移除打出的牌、更新选中状态。返回布局是否有变化。 */
  function syncOwnHand() {
    const game = state.game;
    const host = $("#big-hand");
    const player = game.players[state.viewSeat];
    if (!host || !player) return;
    const canInteract = game.phase === "playing" && game.turn === state.viewSeat && player.isHuman;
    state.selected.forEach((id) => {
      if (!player.hand.some((card) => card.id === id)) state.selected.delete(id);
    });
    if (!player.hand.length) {
      if (!host.querySelector(".hand-empty")) {
        host.innerHTML = `<div class="hand-empty">手牌已出完<small>${escapeHTML(
          player.finishPlace ? placeLabel(player.finishPlace) : ""
        )}</small></div>`;
      }
      return;
    }
    const emptyNote = host.querySelector(".hand-empty");
    if (emptyNote) emptyNote.remove();
    if (state.focusIndex >= player.hand.length) state.focusIndex = 0;
    if (state.focusIndex < 0) state.focusIndex = player.hand.length - 1;

    let changed = false;
    const wanted = new Set(player.hand.map((card) => card.id));
    $$(".playing-card", host).forEach((el) => {
      if (wanted.has(el.dataset.id)) return;
      state.cardEls.delete(el.dataset.id);
      el.remove();
      changed = true;
    });
    // 按手牌顺序逐张对位：位置对的节点一动不动，只挪动错位或新来的。
    let cursor = host.firstElementChild;
    player.hand.forEach((card, index) => {
      let el = state.cardEls.get(card.id);
      if (!el) {
        el = document.createElement("div");
        el.dataset.id = card.id;
        state.cardEls.set(card.id, el);
        el.innerHTML = cardFaceHTML(card, { level: game.level }).html;
        changed = true;
      }
      if (el !== cursor) {
        host.insertBefore(el, cursor);
        changed = true;
      } else {
        cursor = el.nextElementSibling;
      }
      updateHandCardState(player, index, canInteract);
    });
    if (changed || state.handLayoutDirty) layoutHand();
    state.handLayoutDirty = false;
  }

  function syncHandSelectionClasses() {
    const game = state.game;
    const host = $("#big-hand");
    if (!game || !host) return;
    const player = game.players[state.viewSeat];
    if (!player) return;
    const canInteract = game.phase === "playing" && game.turn === state.viewSeat && player.isHuman;
    player.hand.forEach((_, index) => updateHandCardState(player, index, canInteract));
  }

  function layoutHand() {
    const host = $("#big-hand");
    const scroll = $("#hand-scroll");
    if (!host || !scroll || !state.game) return;
    const cards = $$(".playing-card", host);
    if (!cards.length) return;
    const available = Math.max(200, scroll.clientWidth - 18);
    const cardWidth = cards[0].offsetWidth || 102;
    const count = cards.length;
    const gapCount = count - 1;

    // 智能理牌：换到下一组的第一张牌前面留一段空白，一眼看得出哪几张是一组
    const groupOf = state.settings.sortMode === "smart" ? state.handGroupOf : null;
    const groupGap = Math.round(cardWidth * 0.2);
    const gapBefore = new Set();
    if (groupOf) {
      for (let i = 1; i < count; i++) {
        if (groupOf.get(cards[i].dataset.id) !== groupOf.get(cards[i - 1].dataset.id)) {
          gapBefore.add(cards[i].dataset.id);
        }
      }
    }
    // 空白按理牌那一刻的组数预留：之后出牌、组数变少，牌的间距也不会变
    const reserved = groupOf ? Math.max(gapBefore.size, Math.max(1, state.handGapReserve) - 1) : 0;

    const placeCard = (card, index, step) => {
      const extra = gapBefore.has(card.dataset.id) ? groupGap : 0;
      card.style.marginLeft = index === 0 ? "0px" : `${step - cardWidth + extra}px`;
      const center = (count - 1) / 2;
      const distance = center === 0 ? 0 : Math.abs(index - center) / center;
      card.style.setProperty("--arc-y", `${Math.round(distance * distance * 5)}px`);
    };

    if (gapCount < 1) {
      placeCard(cards[0], 0, 0);
      return;
    }

    // Cards always overlap like a real hand. Selecting a card lifts it up;
    // it must not widen the hand or expose the whole face over its neighbour.
    const minStep = Math.max(7, Math.min(15, Math.round(cardWidth * 0.17)));
    const maxStep = cardWidth + Math.max(6, Math.round(cardWidth * 0.08));
    // 间距固定：始终按开局满手 27 张时叠放。出牌后手牌变少也不摊开，
    // 只是从两边往中间收。
    const spread = Math.max(gapCount, FULL_HAND_SIZE - 1);
    const fullHandStep = (available - cardWidth - reserved * groupGap) / spread;
    const step = Math.max(minStep, Math.min(maxStep, fullHandStep));

    host.style.setProperty("--stack-gap", "0px");
    cards.forEach((card, index) => placeCard(card, index, step));
  }

  function wildSelectionTip(cards, level) {
    const levelCards = cards.filter((card) => !E.isJoker(card) && card.rank === level);
    if (!levelCards.length) return "";
    const wilds = levelCards.filter((card) => E.isWild(card, level));
    const offSuit = levelCards.filter((card) => card.suit !== "H");
    const otherCards = cards.filter((card) => !E.isJoker(card) && card.rank !== level);
    if (levelCards.length >= 3 && otherCards.length >= 1) {
      const lvl = E.levelLabel(level);
      return `只有红桃${lvl}能变牌；三个${lvl} + 一张其他牌凑不成四张同点炸弹。`;
    }
    if (!wilds.length) {
      return `只有红桃${E.levelLabel(level)}能变牌；这些${E.levelLabel(level)}不是红桃，不能变。`;
    }
    if (offSuit.length) {
      return `只有红桃${E.levelLabel(level)}是逢人配，一张只能顶一张牌；其余${E.levelLabel(
        level
      )}不能变牌。`;
    }
    return "";
  }

  /** 当前选牌能不能出、是什么牌型；结果显示在「出牌」按钮上。 */
  function selectionInfo() {
    const game = state.game;
    const cards = selectedCards();
    if (!cards.length) return { count: 0 };
    const raw = E.parsePlay(cards, game.level, null);
    if (!raw) {
      return {
        count: cards.length,
        valid: false,
        type: "",
        bomb: false,
        tip: wildSelectionTip(cards, game.level) || "这不是合法牌型",
      };
    }
    const lastPlay = game.trick && game.trick.lastPlay;
    const beatsTable = !lastPlay || !!E.parsePlay(cards, game.level, lastPlay);
    return {
      count: cards.length,
      valid: beatsTable,
      type: E.typeLabel(raw),
      bomb: !!raw.bomb,
      tip: beatsTable ? "" : `压不过桌上的${E.typeLabel(lastPlay)}`,
    };
  }

  function syncActions() {
    const game = state.game;
    if (!game) return;
    const viewPlayer = game.players[state.viewSeat];
    const canInteract =
      game.phase === "playing" &&
      game.turn === state.viewSeat &&
      !!viewPlayer &&
      viewPlayer.isHuman &&
      !state.paused;
    const info = selectionInfo();
    const hasSelection = info.count > 0;
    const wrap = $("#play-actions");
    const hintBtn = $("#hint-btn");
    const clearBtn = $("#clear-btn");
    const passBtn = $("#pass-btn");
    const playBtn = $("#play-btn");
    const label = $("#play-label");
    // 轮到你时按钮才出现；位置始终留着，手牌不会上下跳。
    if (wrap) wrap.classList.toggle("is-visible", canInteract);
    if (hintBtn) {
      hintBtn.disabled = !canInteract || state.hintBusy;
      syncHintLabel(hintBtn);
    }
    if (clearBtn) clearBtn.disabled = !canInteract || !hasSelection;
    if (playBtn) {
      playBtn.disabled = !canInteract || !hasSelection;
      playBtn.classList.toggle("is-invalid", canInteract && hasSelection && !info.valid);
      playBtn.classList.toggle("is-pulsing", canInteract && !!game.trick && !game.trick.lastPlay);
      playBtn.title = canInteract && hasSelection && !info.valid ? info.tip : "";
    }
    if (label) label.textContent = info.type ? `出牌 · ${info.type}` : "出牌";
    if (passBtn) {
      passBtn.disabled = !(
        canInteract &&
        game.trick &&
        game.trick.lastPlay &&
        game.trick.lastPlayer !== state.viewSeat
      );
    }
  }

  /* ============================ 玩家操作 ============================ */

  function canHumanAct() {
    const game = state.game;
    return (
      !!game &&
      state.screen === "game" &&
      game.phase === "playing" &&
      game.turn === state.viewSeat &&
      game.players[state.viewSeat] &&
      game.players[state.viewSeat].isHuman &&
      !state.paused &&
      !(Online.inGame && Online.view && Online.view.me.auto) // 托管中由电脑替我出牌
    );
  }

  function toggleCard(cardId) {
    if (!canHumanAct()) {
      if (state.game && state.game.phase === "playing") toast("还没轮到你出牌");
      return;
    }
    const player = state.game.players[state.viewSeat];
    const index = player.hand.findIndex((card) => card.id === cardId);
    if (index < 0) return;
    if (state.selected.has(cardId)) {
      state.selected.delete(cardId);
      Sound.deselect();
    } else {
      state.selected.add(cardId);
      Sound.select();
      haptic(false);
    }
    state.hintIds.clear();
    state.focusIndex = index;
    syncHandSelectionClasses();
    layoutHand();
    syncActions();
  }

  function clearSelection(silent) {
    if (!state.selected.size && !state.hintIds.size) return;
    state.selected.clear();
    state.hintIds.clear();
    if (!silent) Sound.deselect();
    syncHandSelectionClasses();
    layoutHand();
    syncActions();
  }

  // 提示按钮上的字：平时是“提示”，算的时候是“思考中”，有多个方案时是“提示 2/3”
  function syncHintLabel(btn) {
    const text = $("#hint-text", btn);
    if (!text) return;
    const game = state.game;
    const key = game ? `${game.handNumber}:${game.actionSeq}` : "";
    if (state.hintBusy) text.textContent = "思考中";
    else if (key && state.hintKey === key && state.hintCount > 1) {
      text.textContent = `提示 ${state.hintIndex + 1}/${state.hintCount}`;
    } else text.textContent = "提示";
  }

  // 让出一步，界面好先画一下。不用 setTimeout：页面不在最前面时定时器会被系统放慢
  function yieldToUI() {
    return new Promise((resolve) => {
      if (typeof MessageChannel === "undefined") {
        setTimeout(resolve, 0);
        return;
      }
      const channel = new MessageChannel();
      channel.port1.onmessage = () => resolve();
      channel.port2.postMessage(0);
    });
  }

  // 残局模拟分几步算，每算一小段先让界面响应一下
  async function computeAdvice(game, seat, key) {
    if (!state.hintCache || state.hintCache.key !== key) {
      const job = HINT.startAdvise(game, seat);
      const promise = (async () => {
        while (!job.done) {
          // 每算十来毫秒就让界面一下。要是这一让等了很久（页面在后台），
          // 再分步也没有意义，干脆一口气算完
          const waited = performance.now();
          await yieldToUI();
          const budget = performance.now() - waited > 200 ? Infinity : 12;
          const start = performance.now();
          while (!job.done && performance.now() - start < budget) job.advance();
        }
        return job.result;
      })().catch(() => null);
      state.hintCache = { key, promise };
    }
    return state.hintCache.promise;
  }

  async function requestHint() {
    if (!canHumanAct() || state.hintBusy) return;
    const game = state.game;
    const key = `${game.handNumber}:${game.actionSeq}`;
    const sameTurn = state.hintKey === key;
    state.hintBusy = true;
    syncActions();
    const advice = await computeAdvice(game, state.viewSeat, key);
    state.hintBusy = false;
    if (!advice) {
      toast("提示暂时算不出来，请再按一次", true);
      syncActions();
      return;
    }
    // 算的这一会儿牌局变了（比如你先点了不出）：这次提示作废
    if (!canHumanAct() || key !== `${state.game.handNumber}:${state.game.actionSeq}`) {
      syncActions();
      return;
    }
    const list = advice.options;
    state.hintKey = key;
    state.hintCount = list.length;
    state.hintIndex = sameTurn ? (state.hintIndex + 1) % list.length : 0;
    const option = list[state.hintIndex];
    const tag = list.length > 1 ? `方案 ${state.hintIndex + 1}/${list.length}：` : "";
    // 首选说“建议怎么走、为什么”；后面的方案文字里已经带了走法
    const text =
      state.hintIndex === 0
        ? `${option.action === "pass" ? "建议不出" : `建议出${option.label || E.typeLabel(option.play)}`} · ${option.reason}`
        : option.reason;
    if (option.action === "pass") {
      state.hintIds.clear();
      state.selected.clear();
      toast(`${tag}${text}`, false, 4200);
    } else {
      state.selected = new Set(option.cards);
      state.hintIds = new Set(option.cards);
      const firstIndex = game.players[state.viewSeat].hand.findIndex((card) =>
        option.cards.includes(card.id)
      );
      state.focusIndex = Math.max(0, firstIndex);
      toast(`${tag}${text}`, false, 4200);
      Sound.select();
    }
    syncHandSelectionClasses();
    layoutHand();
    syncActions();
  }

  function playSelected() {
    if (!canHumanAct()) return;
    const cards = selectedCards();
    if (!cards.length) {
      toast("请先选择要出的牌");
      Sound.error();
      return;
    }
    const info = selectionInfo();
    if (!info.valid) {
      toast(info.tip || "这手牌不能出", true);
      Sound.error();
      return;
    }
    commitPlay(cards);
  }

  function commitPlay(cards) {
    if (!canHumanAct()) return;
    const result = state.game.play(state.viewSeat, cards.map((card) => card.id));
    if (!result.ok) {
      toast(result.error || "这手牌不能出", true);
      Sound.error();
      syncActions();
      return;
    }
    announceMove(result, state.viewSeat, lastPlayBeat(state.game));
    haptic(result.play.bomb);
    if (Online.inGame) Online.send({ type: "play", cards: cards.map((card) => card.id) }, result.play.seq);
    state.selected.clear();
    state.hintIds.clear();
    state.focusIndex = 0;
    afterMove();
  }

  function passTurn() {
    if (!canHumanAct()) return;
    if (!state.game.trick || !state.game.trick.lastPlay) {
      toast("你是领出者，必须出牌");
      Sound.error();
      return;
    }
    if (state.game.trick.lastPlayer === state.viewSeat) {
      toast("你刚刚出过牌，不能过");
      return;
    }
    const result = state.game.pass(state.viewSeat);
    if (!result.ok) {
      toast(result.error || "现在不能不出");
      return;
    }
    announcePass(state.viewSeat);
    if (Online.inGame) Online.send({ type: "pass" }, state.game.actionSeq);
    state.selected.clear();
    state.hintIds.clear();
    afterMove();
  }

  function afterMove() {
    if (!state.game) return;
    state.selected.clear();
    state.hintIds.clear();
    // 同花顺那一组被打出去了：标记跟着取消
    if (state.flushIds.size) pinFlushGroup();
    syncTable({ animate: true });
    updateSoundButtons();
    announceProgress();
    saveGame();
    if (state.game.phase === "roundEnd") {
      queueRoundResult();
      return;
    }
    if (state.game.phase === "tribute") {
      showTribute();
      return;
    }
    scheduleAutoPass();
    scheduleAI();
  }

  function scheduleAutoPass() {
    clearTimeout(state.autoPassTimer);
    state.autoPassTimer = null;
    state.autoPassToken++;
    const game = state.game;
    if (!game || state.screen !== "game" || game.phase !== "playing") return;
    if (!state.settings.autoPass || state.paused) return;
    const seat = game.turn;
    if (seat == null || !game.players[seat] || !game.players[seat].isHuman) return;
    if (state.viewSeat !== seat) return;
    const lastPlay = game.trick && game.trick.lastPlay;
    if (!lastPlay || game.trick.lastPlayer === seat) return;
    const player = game.players[seat];
    if (!player.hand.length) return;
    let candidates = [];
    try {
      candidates = AI.generateCandidates(player.hand, game.level, lastPlay);
    } catch (e) {
      candidates = [];
    }
    if (candidates.length) return;
    const token = state.autoPassToken;
    state.autoPassTimer = setTimeout(() => {
      if (token !== state.autoPassToken) return;
      if (!canHumanAct()) return;
      const g = state.game;
      if (!g || g.turn !== seat || !g.trick || !g.trick.lastPlay) return;
      if (g.trick.lastPlayer === seat) return;
      const result = g.pass(seat);
      if (!result.ok) return;
      state.selected.clear();
      state.hintIds.clear();
      announcePass(seat);
      if (Online.inGame) Online.send({ type: "pass" }, g.actionSeq);
      toast("没有能压过桌面的牌，已自动不出");
      afterMove();
    }, 980);
  }

  function queueRoundResult() {
    clearTimeout(state.resultTimer);
    clearTimeout(state.aiTimer);
    state.aiTimer = null;
    const game = state.game;
    const token = game ? game.handNumber + ":" + game.finishOrder.join("-") : "";
    state.resultTimer = setTimeout(() => {
      if (!sameHand(game) || state.screen !== "game") return;
      if (state.game.phase !== "roundEnd") return;
      if (game.roundResult && game.roundResult.passedA) showMatch();
      else showSettlement();
    }, 850);
  }

  /* ============================ AI ============================ */

  function scheduleAI() {
    clearTimeout(state.aiTimer);
    state.aiTimer = null;
    const game = state.game;
    if (!game || state.screen !== "game") return;
    if (Online.inGame) return; // 联机时电脑和别人的出牌由服务器安排，这里只等新数据
    if (game.phase === "roundEnd") {
      queueRoundResult();
      return;
    }
    if (game.phase === "tribute") {
      showTribute();
      return;
    }
    if (game.phase !== "playing") return;
    const seat = game.turn;
    if (seat == null || !game.players[seat] || game.players[seat].isHuman) return;
    if (state.paused) {
      state.aiPending = true;
      return;
    }
    state.aiPending = false;
    const decision = AI.chooseTurn(game, seat, state.difficulty);
    const token = ++state.aiToken;
    const speedScale = state.settings.speed === "fast" ? 0.45 : state.settings.speed === "slow" ? 1.65 : 1;
    const delay = Math.max(
      220,
      Math.min(2600, Math.round((decision.thinkMs || 760) * speedScale))
    );
    state.aiTimer = setTimeout(() => {
      if (token !== state.aiToken) return;
      const g = state.game;
      if (!g || g !== game || state.screen !== "game") return;
      if (g.phase !== "playing" || g.turn !== seat) return;
      if (state.paused) {
        state.aiPending = true;
        return;
      }
      applyAIMove(seat, decision);
    }, delay);
  }

  function applyAIMove(seat, decision) {
    const game = state.game;
    if (!game || game.turn !== seat) return;
    let result;
    if (decision && decision.action === "play" && decision.cards && decision.cards.length) {
      result = game.play(seat, decision.cards);
      if (!result.ok) {
        // 兜底：如果候选失效，就重新决策一次，再不行就不出
        const retry = AI.chooseTurn(game, seat, state.difficulty);
        result =
          retry.action === "play" && retry.cards && retry.cards.length
            ? game.play(seat, retry.cards)
            : { ok: false };
        if (!result.ok) result = game.pass(seat);
        if (!result.ok) {
          toast("电脑无法行动：" + (result.error || "未知错误"));
          return;
        }
      }
    } else {
      result = game.pass(seat);
      if (!result.ok) {
        // 有可能是领出者，强制出最小合法牌
        const candidates = AI.generateCandidates(player.hand, game.level, game.trick && game.trick.lastPlay);
        if (candidates.length) result = game.play(seat, candidates[0].ids);
        if (!result || !result.ok) return;
      }
    }
    announceMove(result, seat, lastPlayBeat(game));
    afterMove();
  }


  /* ============================ 进贡还贡 ============================ */

  function returnCardEligible(card) {
    if (!state.game) return false;
    return (
      !E.isWild(card, state.game.level) &&
      card.rank < 16 &&
      E.rankPower(card.rank, state.game.level) <= 10
    );
  }

  function showTribute() {
    const game = state.game;
    if (!game || game.phase !== "tribute") return;
    const pending = game.tribute && game.tribute.pendingReturn;
    // 联机时每个人的屏幕都是“以南家为自己”：还贡的选择框只在收贡的那个人的屏幕上弹
    if (!pending || (Online.inGame && pending.recipient !== 0)) {
      if (game.phase === "playing") scheduleAI();
      return;
    }
    state.paused = true;
    const overlay = $("#tribute-overlay");
    if (!overlay) return;
    overlay.hidden = false;
    state.tributeSelection = null;
    state.tributeFocus = 0;
    const recipient = pending.recipient;
    const payer = pending.payer;
    const title = $("#tribute-title");
    const sub = $("#tribute-sub");
    const logHost = $("#tribute-log");
    const handHost = $("#tribute-hand");
    const selectionHint = $("#tribute-selection-hint");
    const confirmBtn = $("#tribute-confirm-btn");
    if (title) title.textContent = `还贡给 ${displayPlayerName(payer)}`;
    if (sub) {
      sub.textContent = `${displayPlayerName(payer)} 向你进贡了大牌。按规则，你需要还一张 10 以下的牌；级牌、逢人配和王都不能还。`;
    }
    if (logHost) {
      logHost.innerHTML = (game.tribute.logs || [])
        .map(
          (line) => `<div class="tribute-log-line"><span class="tribute-mark">◇</span><span>${escapeHTML(
            line.text
          )}</span></div>`
        )
        .join("");
    }
    if (handHost) {
      handHost.innerHTML = "";
      const hand = game.players[recipient].hand;
      hand.forEach((card, index) => {
        const eligible = returnCardEligible(card);
        const el = createCard(card, {
          level: game.level,
          index,
          interactive: eligible,
          selected: state.tributeSelection === card.id,
          dimmed: !eligible,
          extraClass: eligible ? "" : "is-ineligible",
        });
        if (eligible) {
          el.dataset.tributeId = card.id;
          el.setAttribute("role", "button");
        }
        handHost.appendChild(el);
      });
    }
    if (selectionHint) selectionHint.textContent = "请选择一张 10 以下的牌";
    if (confirmBtn) confirmBtn.disabled = true;
    applyUiFocus();
  }

  function selectTributeCard(cardId) {
    const game = state.game;
    if (!game || !game.tribute || !game.tribute.pendingReturn) return;
    const hand = game.players[game.tribute.pendingReturn.recipient].hand;
    const card = hand.find((c) => c.id === cardId);
    if (!card || !returnCardEligible(card)) {
      toast("只能还 10 以下的牌，级牌和王不行");
      Sound.error();
      return;
    }
    state.tributeSelection = cardId;
    Sound.select();
    $$("#tribute-hand .playing-card").forEach((el) => {
      el.classList.toggle("is-selected", el.dataset.tributeId === cardId);
    });
    const confirmBtn = $("#tribute-confirm-btn");
    if (confirmBtn) confirmBtn.disabled = false;
    const hint = $("#tribute-selection-hint");
    if (hint) hint.textContent = `将还出 ${E.cardLabel(card)}`;
  }

  function confirmTribute() {
    const game = state.game;
    if (!game || !game.tribute || !game.tribute.pendingReturn || !state.tributeSelection) return;
    const pending = game.tribute.pendingReturn;
    const result = game.returnTribute(pending.recipient, state.tributeSelection);
    if (!result.ok) {
      toast(result.error || "还贡失败");
      Sound.error();
      return;
    }
    Sound.select();
    haptic(false);
    state.tributeSelection = null;
    $("#tribute-overlay").hidden = true;
    state.paused = false;
    if (Online.inGame) Online.send({ type: "return", card: result.card.id }, state.game.actionSeq);
    saveGame();
    if (game.phase === "tribute" && game.tribute && game.tribute.pendingReturn) {
      showTribute();
      return;
    }
    renderGame();
    beginHand();
  }

  /* ============================ 进贡表演 ============================ */
  // 发牌时，进贡和电脑的还贡在规则引擎里是瞬间完成的。这里把刚发生的事“演”一遍：
  // 牌从进贡者飞到收贡者，还贡再飞回去，让玩家看清谁给了谁什么牌。
  // 版面按实际位置算：字幕排在北家头像下面，牌停在字幕和手牌之间，空间不够时牌变小。

  /** 是不是还在同一局里。联机时每次收到新数据，牌局都会换一个新的对象，不能直接比对象。 */
  function sameHand(game) {
    return (
      !!state.game &&
      !!game &&
      state.game.handNumber === game.handNumber &&
      state.game.__match === game.__match
    );
  }

  function tributeSeen() {
    const game = state.game;
    const seen = state.tributeSeen;
    if (!game) return { hand: 0, paid: false, returned: false };
    if (!seen || seen.hand !== game.handNumber) {
      return { hand: game.handNumber, paid: false, returned: false };
    }
    return seen;
  }

  function markTributeSeen(patch) {
    state.tributeSeen = Object.assign(tributeSeen(), patch);
    saveGame();
  }

  /** 这一局还有没演过的进贡 / 还贡。 */
  function tributePendingShow() {
    const game = state.game;
    if (!game || !game.tribute) return false;
    const seen = tributeSeen();
    if (!seen.paid) return true;
    return game.phase !== "tribute" && !seen.returned;
  }

  /** 新一局发完牌之后：先演进贡（如果有），再开始出牌。 */
  function beginHand() {
    const game = state.game;
    if (!game) return;
    if (tributePendingShow()) playTributeShow();
    else if (game.phase === "tribute") showTribute();
    else {
      scheduleAutoPass();
      scheduleAI();
    }
  }

  function afterTributeShow() {
    const game = state.game;
    if (!game || state.screen !== "game") return;
    state.paused = false;
    syncActions();
    if (game.phase === "tribute") {
      showTribute();
      return;
    }
    scheduleAutoPass();
    scheduleAI();
  }

  function avatarRect(seat) {
    const avatar = $(`#seat-${SEAT_BUBBLE[seat]} .avatar`);
    return avatar ? avatar.getBoundingClientRect() : null;
  }

  function tributeShowPoint(seat, role) {
    // 自己进贡的牌从手牌的位置飞出，看起来像“从手里被拿走”
    if (role === "from" && state.humanSeats.includes(seat)) {
      return { x: window.innerWidth / 2, y: window.innerHeight - 36 };
    }
    const rect = avatarRect(seat);
    return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
  }

  function tributeCaption(step, game) {
    const line = document.createElement("div");
    if (step.kind === "anti") {
      line.className = "ts-line is-anti";
      line.innerHTML = `<b>抗贡</b><span>${escapeHTML(step.text)}</span>`;
      return line;
    }
    // 进贡的牌是明牌；还贡的牌只有当事人看得到
    const involvesMe = state.humanSeats.includes(step.from) || state.humanSeats.includes(step.to);
    const faceUp = step.kind === "tribute" || involvesMe;
    line.className = `ts-line${step.kind === "return" ? " is-return" : ""}`;
    line.innerHTML =
      `<b>${escapeHTML(displayPlayerName(step.from))}</b>` +
      `<span>${step.kind === "tribute" ? "进贡" : "还贡"}</span>` +
      (faceUp ? miniCardHTML(step.card, game.level) : '<div class="card-back ts-mini-back"></div>') +
      `<span>给</span><b>${escapeHTML(displayPlayerName(step.to))}</b>`;
    return line;
  }

  /** 定下字幕的位置和牌的大小、停留高度。调用前字幕要已经排进页面（可以先隐藏）。 */
  function layoutTributeShow(session) {
    const captions = $("#tribute-show-captions");
    const skip = $("#tribute-show-skip");
    const viewH = window.innerHeight;
    const north = avatarRect(2);
    if (captions) captions.style.top = `${Math.round((north ? north.bottom : viewH * 0.2) + 12)}px`;
    const handTop = $("#big-hand")?.getBoundingClientRect().top || viewH - 150;
    // “跳过”放在手牌上沿的上方、屏幕正中
    if (skip) skip.style.bottom = `${Math.max(12, Math.round(viewH - handTop + 14))}px`;
    const captionBottom = captions ? captions.getBoundingClientRect().bottom : viewH * 0.3;
    const room = handTop - 16 - (captionBottom + 14);
    let width = viewH <= 620 ? 92 : 112;
    if (width * 1.42 > room) width = Math.max(70, Math.floor(room / 1.42));
    const height = Math.round(width * 1.42);
    const holdY = Math.max(
      captionBottom + 14 + height / 2,
      Math.min(viewH * 0.58, handTop - 16 - height / 2)
    );
    session.card = { width, height, holdY };
  }

  /** 一张牌：从进贡者飞到桌面中央停住，再飞向收牌的人。 */
  function flyTributeCard(step, game, lane, laneCount, session) {
    const stage = $("#tribute-show-stage");
    if (!stage) return null;
    const { width, height, holdY } = session.card;
    const faceUp =
      step.kind === "tribute" ||
      state.humanSeats.includes(step.from) ||
      state.humanSeats.includes(step.to);
    const el = document.createElement("div");
    if (faceUp) {
      const info = cardFaceHTML(step.card, { level: game.level });
      el.className = `${info.cls} ts-card`;
      el.innerHTML = info.html;
    } else {
      el.className = "card-back ts-card is-back";
    }
    el.style.setProperty("--card-w", `${width}px`);
    el.style.setProperty("--card-h", `${height}px`);
    el.style.setProperty("--mini-w", `${width}px`);
    el.style.setProperty("--mini-h", `${height}px`);
    stage.appendChild(el);

    const viewW = stage.clientWidth || window.innerWidth;
    const viewH = stage.clientHeight || window.innerHeight;
    const from = tributeShowPoint(step.from, "from") || { x: viewW / 2, y: viewH / 2 };
    const to = tributeShowPoint(step.to, "to") || { x: viewW / 2, y: viewH * 0.3 };
    // 双下时两张牌并排停在桌面中央，不互相遮挡
    const shift = (lane - (laneCount - 1) / 2) * (width + 16);
    const center = { x: viewW / 2 + shift, y: holdY };
    const at = (point, scale, opacity) => ({
      transform: `translate(${Math.round(point.x - width / 2)}px, ${Math.round(point.y - height / 2)}px) scale(${scale})`,
      opacity,
    });
    const duration = step.kind === "return" ? 1500 : 1950;
    // 前段飞入、中段停住看清、后段飞向收牌的人（三段各占三分之一）
    const anim = el.animate(
      [at(from, 0.34, 0.4), at(center, 1, 1), at(center, 1, 1), at(to, 0.34, 0)],
      { duration, easing: "cubic-bezier(0.3, 0.7, 0.3, 1)", fill: "both" }
    );
    anim.onfinish = () => el.remove();
    return anim;
  }

  function playTributeShow() {
    const game = state.game;
    const layer = $("#tribute-show");
    const stage = $("#tribute-show-stage");
    const captions = $("#tribute-show-captions");
    cancelTributeShow();
    if (!game || !game.tribute || !layer || !stage || !captions || !canAnimate()) {
      // 不做动画时（或系统开了“减少动态效果”）直接当作看过，不耽误出牌
      if (game && game.tribute) markTributeSeen({ paid: true, returned: true });
      afterTributeShow();
      return;
    }
    const tribute = game.tribute;
    const seen = tributeSeen();
    const steps = [];
    if (!seen.paid) {
      if (tribute.anti) {
        const line = (tribute.logs || []).find((item) => item.kind === "anti-tribute");
        steps.push({
          kind: "anti",
          from: line ? line.from : undefined,
          text: line ? line.text.replace(/^抗贡[：:]\s*/, "") : "手握两张大王，本局免贡",
        });
      } else {
        tribute.entries.forEach((entry) => {
          if (entry.card) steps.push({ kind: "tribute", from: entry.from, to: entry.to, card: entry.card });
        });
      }
    }
    if (game.phase !== "tribute" && !seen.returned) {
      (tribute.logs || []).forEach((line) => {
        if (line.kind === "return" && line.card) {
          steps.push({ kind: "return", from: line.from, to: line.to, card: line.card });
        }
      });
    }
    if (!steps.length) {
      markTributeSeen({ paid: true, returned: true });
      afterTributeShow();
      return;
    }
    // 表演期间牌局暂停：不出牌，电脑也不动
    clearTimeout(state.aiTimer);
    state.aiTimer = null;
    clearTimeout(state.autoPassTimer);
    state.autoPassToken++;
    state.paused = true;
    syncActions();
    const session = {
      token: ++state.showToken,
      timers: new Set(),
      pending: new Set(),
      animations: new Set(),
      lines: [],
      card: { width: 92, height: 131, holdY: window.innerHeight * 0.5 },
      skipped: false,
    };
    state.tributeShow = session;
    stage.innerHTML = "";
    layer.hidden = false;
    captions.innerHTML = `<div class="ts-kicker">第 ${game.handNumber} 局 · ${
      steps[0].kind === "anti" ? "抗贡" : "进贡还贡"
    }</div>`;
    // 字幕先全部排好（暂时隐藏）：这样一开始就知道字幕一共占多高
    steps.forEach((step) => {
      const line = tributeCaption(step, game);
      line.classList.add("is-pending");
      captions.appendChild(line);
      session.lines.push(line);
    });
    layoutTributeShow(session);
    runTributeShow(steps, session, game);
  }

  async function runTributeShow(steps, session, game) {
    const layer = $("#tribute-show");
    const stage = $("#tribute-show-stage");
    const captions = $("#tribute-show-captions");
    // 联机时每收到一次新数据，牌局都会换成一个新的对象；只要还在同一局里，表演就接着演
    const alive = () => state.tributeShow === session && sameHand(game) && state.screen === "game";
    // 等发牌动画走完一点再开始
    if (!(await showWait(420, session))) return;
    let index = 0;
    while (index < steps.length && alive() && !session.skipped) {
      const kind = steps[index].kind;
      let count = 1;
      while (index + count < steps.length && steps[index + count].kind === kind) count++;
      // 进贡的人说“进贡”，还贡的人说“还贡”，抗贡的人说“抗贡”
      const speaker = voiceOf(steps[index].from);
      if (kind === "anti") Voice.play("anti", speaker);
      else Voice.play(kind === "return" ? "return" : "tribute", speaker);
      for (let lane = 0; lane < count && alive() && !session.skipped; lane++) {
        const step = steps[index + lane];
        const line = session.lines[index + lane];
        if (line) {
          line.classList.remove("is-pending");
          line.classList.add("is-shown");
        }
        if (step.kind === "anti") break;
        const anim = flyTributeCard(step, game, lane, count, session);
        if (anim) session.animations.add(anim);
        // 双下的第二张不用等第一张落地
        if (lane < count - 1 && !(await showWait(420, session))) return;
      }
      index += count;
      // 最后一张停够时间，再进下一段
      const rest = kind === "anti" ? 1700 : 420 * (count - 1) + (kind === "return" ? 1650 : 2100);
      if (!(await showWait(rest, session))) return;
    }
    if (!alive()) return;
    // 字幕停留片刻让人看清，然后整体淡出
    if (!(await showWait(650, session))) return;
    if (!alive()) return;
    layer.classList.add("is-leaving");
    if (!(await showWait(260, session))) return;
    if (alive()) finishTributeShow(session, game);
  }

  /** 等一段时间；被跳过时提前结束并返回 false。 */
  function showWait(ms, session) {
    return new Promise((resolve) => {
      const done = (proceed) => {
        session.pending.delete(done);
        resolve(proceed);
      };
      const timer = setTimeout(() => {
        session.timers.delete(timer);
        done(true);
      }, ms);
      session.timers.add(timer);
      session.pending.add(done);
    });
  }

  function wakeTributeShow(session, proceed) {
    session.timers.forEach(clearTimeout);
    session.timers.clear();
    Array.from(session.pending).forEach((done) => done(proceed));
  }

  function skipTributeShow() {
    const session = state.tributeShow;
    if (!session || session.skipped) return;
    session.skipped = true;
    wakeTributeShow(session, false);
    finishTributeShow(session, state.game);
  }

  function finishTributeShow(session, game) {
    const layer = $("#tribute-show");
    const stage = $("#tribute-show-stage");
    const captions = $("#tribute-show-captions");
    if (layer) {
      layer.hidden = true;
      layer.classList.remove("is-leaving");
    }
    if (stage) stage.innerHTML = "";
    if (captions) captions.innerHTML = "";
    session.animations.forEach((anim) => {
      try {
        anim.cancel();
      } catch (e) {}
    });
    session.animations.clear();
    state.tributeShow = null;
    if (sameHand(game)) markTributeSeen({ paid: true, returned: state.game.phase !== "tribute" });
    afterTributeShow();
  }

  /** 离开牌局时把表演收干净。 */
  function cancelTributeShow() {
    const session = state.tributeShow;
    state.showToken++;
    if (session) {
      session.skipped = true;
      wakeTributeShow(session, false);
      session.animations.forEach((anim) => {
        try {
          anim.cancel();
        } catch (e) {}
      });
      session.animations.clear();
    }
    state.tributeShow = null;
    const layer = $("#tribute-show");
    if (layer) {
      layer.hidden = true;
      layer.classList.remove("is-leaving");
    }
    const stage = $("#tribute-show-stage");
    if (stage) stage.innerHTML = "";
    const captions = $("#tribute-show-captions");
    if (captions) captions.innerHTML = "";
  }

  /* ============================ 结算 ============================ */

  function showSettlement() {
    const game = state.game;
    if (!game || !game.roundResult) return;
    const result = game.roundResult;
    state.paused = true;
    const overlay = $("#settlement-overlay");
    if (!overlay) return;
    overlay.hidden = false;
    const title = $("#result-title");
    const sub = $("#result-sub");
    const ranks = $("#result-ranks");
    const upgrade = $("#result-upgrade");
    const winner = result.winnerTeam;
    if (title) title.textContent = `${teamName(winner)}拿下本局`;
    if (sub) {
      sub.textContent = `第 ${result.handNumber} 局 · 打 ${levelText(result.level)} · 只有头游队升级`;
    }
    if (ranks) {
      ranks.innerHTML = "";
      result.finishOrder.forEach((seat, index) => {
        const player = game.players[seat];
        const card = document.createElement("div");
        card.className = `result-rank${player.team === winner ? " is-winner" : ""}`;
        card.innerHTML = `
          <span class="rank-place">${escapeHTML(placeLabel(index + 1))}</span>
          <span class="rank-avatar">${avatarSVG(seat)}</span>
          <span class="rank-name">${escapeHTML(displayPlayerName(seat))}</span>
          <span class="rank-team">${escapeHTML(teamName(player.team))}</span>
        `;
        ranks.appendChild(card);
      });
    }
    renderLeftover($("#result-left"));
    if (upgrade) {
      const before = result.teamLevelsBefore[winner];
      const after = result.teamLevelsAfter[winner];
      let gainText = `升 ${result.upgradeBy} 级`;
      if (result.playedOwnA) gainText = result.passedA ? "过 A" : "打 A 未过";
      upgrade.innerHTML = `
        <span class="up-label">${escapeHTML(teamName(winner))}升级</span>
        <span class="up-levels"><span>${escapeHTML(levelText(before))}</span><span class="up-arrow">→</span><span>${escapeHTML(
        levelText(after)
      )}</span></span>
        <span class="up-gain">${escapeHTML(gainText)}</span>
      `;
    }
    const btn = $("#result-continue-btn");
    if (btn) btn.textContent = "继续下一局";
    syncReadyButtons();
    Sound.levelUp();
    applyUiFocus();
  }

  function continueAfterResult() {
    const game = state.game;
    if (!game) return;
    if (Online.inGame) {
      onlineReady();
      return;
    }
    $("#settlement-overlay").hidden = true;
    state.paused = false;
    state.selected.clear();
    state.hintIds.clear();
    const advanced = game.nextHand();
    if (!advanced) {
      toast("无法继续下一局");
      return;
    }
    state.flushIds.clear();
    if (game.phase === "matchEnd") {
      showMatch();
      return;
    }
    const firstHuman = state.humanSeats.find((s) => game.players[s].hand.length) ?? state.humanSeats[0];
    state.viewSeat = game.turn != null && game.players[game.turn]?.isHuman ? game.turn : firstHuman;
    state.lastHumanSeat = state.viewSeat;
    state.focusIndex = 0;
    // 新发的牌按当前的理牌方式摆好
    applySortToHumanHand();
    state.tributeSeen = null;
    renderGame();
    dealAnimation();
    Sound.deal();
    saveGame();
    beginHand();
  }

  function showMatch() {
    const game = state.game;
    if (!game || !game.roundResult) return;
    state.paused = true;
    if (!Online.inGame) clearSavedGame(); // 联机时别把单机的存档删了
    const result = game.roundResult;
    const overlay = $("#match-overlay");
    if (!overlay) return;
    overlay.hidden = false;
    const title = $("#match-title");
    const sub = $("#match-sub");
    const stats = $("#match-stats");
    const kicker = $("#match-kicker");
    const winner = result.winnerTeam;
    const humanTeam = E.teamOfSeat(state.humanSeats[0]);
    const humanWon = winner === humanTeam;
    if (kicker) kicker.textContent = humanWon ? "MATCH COMPLETE · VICTORY" : "MATCH COMPLETE";
    if (title) title.textContent = `${teamName(winner)}过 A！`;
    if (sub) {
      sub.textContent = humanWon
        ? "打自己的 A，头游且队友不是末游——整场胜利。"
        : "对方在自己的 A 局过关，这一场由他们拿下。";
    }
    if (stats) {
      stats.innerHTML = `
        <div class="match-stat"><b>${game.handNumber}</b><span>总局数</span></div>
        <div class="match-stat"><b>${escapeHTML(levelText(game.teamLevels[humanTeam]))}</b><span>我方级别</span></div>
        <div class="match-stat"><b>${escapeHTML(levelText(game.teamLevels[1 - humanTeam]))}</b><span>对方级别</span></div>
      `;
    }
    renderLeftover($("#match-left"));
    Sound.win();
    haptic(true);
    applyUiFocus();
  }

  function restartMatch() {
    if (Online.inGame) {
      onlineReady();
      return;
    }
    $("#match-overlay").hidden = true;
    $("#settlement-overlay").hidden = true;
    $("#menu-overlay").hidden = true;
    state.paused = false;
    startGame(state.beginner);
  }

  function goHome() {
    const wasOnline = Online.inGame;
    if (Online.inGame || Online.net) onlineLeave();
    clearTimeout(state.aiTimer);
    clearTimeout(state.resultTimer);
    clearTimeout(state.autoPassTimer);
    state.autoPassToken++;
    state.aiToken++;
    state.aiPending = false;
    if (state.game && !wasOnline) saveGame();
    state.paused = false;
    state.game = null;
    state.selected.clear();
    state.hintIds.clear();
    closeAllOverlays();
    closeTutorial(true);
    showScreen("home");
    refreshResumeCard();
    syncSettingsUI();
  }

  /* ============================ 菜单 / 明牌 / 帮助 ============================ */

  function openMenu() {
    if (!state.game) return;
    state.paused = true;
    const overlay = $("#menu-overlay");
    if (!overlay) return;
    overlay.hidden = false;
    const diff = $("#menu-difficulty");
    if (diff) diff.textContent = DIFFICULTY_NAMES[state.difficulty] || state.difficulty;
    const online = Online.inGame;
    const mode = $("#menu-mode");
    if (mode) {
      mode.textContent = online
        ? `联机对局 · 电脑${DIFFICULTY_NAMES[Online.view.room.difficulty] || "标准"}`
        : "单人 vs 电脑";
    }
    $("#menu-restart-btn")?.toggleAttribute("hidden", online);
    $("#menu-auto-btn")?.toggleAttribute("hidden", !online);
    const autoState = $("#menu-auto-state");
    if (autoState) autoState.textContent = online && Online.view.me.auto ? "开" : "关";
    const homeNote = $("#menu-home-btn small");
    if (homeNote) homeNote.textContent = online ? "这一局由电脑替你打" : "可随时继续";
    renderNetInfo();
    applyUiFocus();
  }

  /** 菜单里那一行“连接情况”：网络好不好、断过几次、最近都发生了什么（掉线了的话照着这里说就行）。 */
  function renderNetInfo() {
    const line = $("#menu-net");
    const detail = $("#menu-net-log");
    if (!line || !detail) return;
    const net = Online.net;
    const shown = Online.inGame && !!net;
    line.hidden = !shown;
    detail.hidden = !shown;
    line.closest(".menu-modal")?.classList.toggle("has-net", shown);
    if (!shown) return;
    const shape = net.connected ? "正常" : "正在重连";
    const speed = net.roundTrip != null ? `，一来一回 ${net.roundTrip} 毫秒` : "";
    const drops = net.drops + Online.netDrops;
    const worst = worstDrop();
    const record = !drops
      ? "。没有断过"
      : `。断过 ${drops} 次${worst ? `（${drops > 1 ? "最久一次" : "断了"} ${worst.downFor} 秒，${worst.at}）` : ""}`;
    line.textContent = `连接：${shape}${speed}${record}`;
    const history = $("#menu-net-history");
    if (history) history.textContent = netHistory().join("\n") || "还没有记录。";
  }

  /** 连接情况的来龙去脉：重新入座之前的那些也留着（掉线多半就发生在那之前）。 */
  function netHistory() {
    return (Online.netArchive || []).concat(Online.net ? Online.net.describeLog() : []);
  }

  /** 这次在线期间断得最久的那一次。 */
  function worstDrop() {
    const now = Online.net ? Online.net.worst : null;
    const old = Online.netWorst;
    if (!now) return old;
    if (!old || now.downFor >= old.downFor) return now;
    return old;
  }

  /** 要重新入座了：把刚才那条连接的记录留档，菜单里的“连接情况”才是完整的。 */
  function archiveNet() {
    const net = Online.net;
    if (!net) return;
    const time = new Date().toTimeString().slice(0, 8);
    Online.netArchive = (Online.netArchive || []).concat(net.describeLog(), [`${time} —— 重新入座 ——`]).slice(-80);
    Online.netDrops = (Online.netDrops || 0) + net.drops;
    if (!net.worst && net.dropStartedAt) {
      // 断了以后一直没接上、就重新入座了：这一次断了多久也要记下来
      Online.netWorst = {
        at: new Date(net.dropStartedAt).toTimeString().slice(0, 8),
        text: "",
        downFor: Math.round((Date.now() - net.dropStartedAt) / 1000),
      };
    }
    Online.netWorst = worstDrop();
  }

  function closeMenu() {
    const overlay = $("#menu-overlay");
    if (overlay) overlay.hidden = true;
    syncPauseAfterOverlayClose();
    applyUiFocus();
  }

  function openOpenHands() {
    if (!state.openHands || !state.game) {
      toast("单人模式手牌保密");
      return;
    }
    const menu = $("#menu-overlay");
    if (menu) menu.hidden = true;
    state.paused = true;
    const overlay = $("#openhands-overlay");
    if (!overlay) return;
    overlay.hidden = false;
    renderOpenHands();
    applyUiFocus();
  }

  function renderOpenHands() {
    const game = state.game;
    const host = $("#openhands-grid");
    if (!game || !host) return;
    host.innerHTML = "";
    [0, 2, 1, 3].forEach((seat) => {
      const player = game.players[seat];
      const panel = document.createElement("div");
      panel.className = `openhand-panel${game.turn === seat ? " is-active" : ""}`;
      const metaText = player.finishPlace
        ? placeLabel(player.finishPlace)
        : `${player.hand.length} 张 · ${teamName(player.team)}`;
      panel.innerHTML = `
        <div class="openhand-head">
          <div class="avatar${player.isHuman ? " human" : ""}">${escapeHTML(seatName(seat).slice(0, 1))}</div>
          <b>${escapeHTML(playerLabel(seat))}</b>
          <span class="openhand-meta">${escapeHTML(metaText)}</span>
        </div>
      `;
      const cards = document.createElement("div");
      cards.className = "openhand-cards";
      if (player.hand.length) {
        for (const card of player.hand) cards.appendChild(createMiniCard(card));
      } else {
        cards.innerHTML = '<span class="openhand-meta">已出完</span>';
      }
      panel.appendChild(cards);
      host.appendChild(panel);
    });
  }

  function closeOpenHands() {
    const overlay = $("#openhands-overlay");
    if (overlay) overlay.hidden = true;
    syncPauseAfterOverlayClose();
    applyUiFocus();
  }

  function openHelp() {
    const overlay = $("#help-overlay");
    if (!overlay) return;
    state.paused = state.screen === "game" ? true : state.paused;
    overlay.hidden = false;
    renderHelp();
    applyUiFocus();
  }

  function renderHelp() {
    const host = $("#help-grid");
    if (!host) return;
    const rows = [
      ["摇杆", "移动选牌光标", "左、右切换手牌；菜单中上下移动"],
      ["SL / A", "选牌 / 确认", "按下选中当前牌，再按一次取消"],
      ["SR / X", "出牌", "把选中的牌打到桌面"],
      ["L / B", "不出 / 返回", "跟牌时过牌；选牌时清空选择"],
      ["ZL / Y", "提示", "高亮推荐牌型，并给出教练建议"],
      ["− / +", "菜单", "暂停、规则、重开或返回首页"],
      ["双只 Joy-Con", "单人更顺手", "两只都控制你的座位"],
      ["鼠标", "备用操作", "点击牌面选牌，按钮出牌或不出"],
      ["键盘 F", "同花顺", "找出手里的一组同花顺，整组移到手牌最左边并选中；再按一次换下一组"],
    ];
    host.innerHTML = rows
      .map(
        ([key, title, desc]) => `
        <div class="help-row">
          <span class="help-key">${escapeHTML(key)}</span>
          <span><b>${escapeHTML(title)}</b><small>${escapeHTML(desc)}</small></span>
        </div>`
      )
      .join("");
  }

  function closeHelp() {
    const overlay = $("#help-overlay");
    if (overlay) overlay.hidden = true;
    syncPauseAfterOverlayClose();
    applyUiFocus();
  }

  /* ============================ 头像 ============================ */

  function avatarIndexOf(value) {
    return Number.isInteger(value) && AVATARS[value] ? value : 0;
  }

  /** 新的一场：三个电脑玩家各随机一个没被占用的头像。 */
  function rollAvatars() {
    const mine = avatarIndexOf(state.settings.avatar);
    const free = AVATARS.map((_, index) => index).filter((index) => index !== mine);
    state.avatars = [mine];
    for (let seat = 1; seat < 4; seat++) {
      state.avatars.push(free.splice(Math.floor(Math.random() * free.length), 1)[0]);
    }
  }

  /** 换自己的头像；和某个电脑玩家撞了，就给那个电脑玩家换一个。 */
  function setUserAvatar(index) {
    if (!AVATARS[index]) return;
    state.settings.avatar = index;
    const taken = new Set();
    for (let seat = 0; seat < 4; seat++) {
      const current = state.avatars[seat];
      if (seat === 0 || taken.has(current) || !AVATARS[current]) {
        const free = AVATARS.map((_, i) => i).filter((i) => !taken.has(i));
        state.avatars[seat] = seat === 0 ? index : free[Math.floor(Math.random() * free.length)];
      }
      taken.add(state.avatars[seat]);
    }
  }

  function avatarSVG(seat) {
    return (AVATARS[state.avatars[seat]] || AVATARS[0]).svg;
  }

  function chooseAvatar(index) {
    if (!AVATARS[index]) return;
    setUserAvatar(index);
    saveStoredSettings();
    saveGame();
    syncSettingsUI();
    if (state.game) syncSeats();
    Sound.select();
  }

  function renderAvatarPicker() {
    const host = $("#avatar-picker");
    if (!host) return;
    if (!host.children.length) {
      host.innerHTML = AVATARS.map(
        (avatar, index) =>
          `<button class="avatar-option" type="button" role="radio" data-avatar="${index}" title="${escapeHTML(
            avatar.name
          )}" aria-label="${escapeHTML(avatar.name)}">${avatar.svg}</button>`
      ).join("");
    }
    const current = avatarIndexOf(state.settings.avatar);
    $$(".avatar-option", host).forEach((btn) => {
      const on = Number(btn.dataset.avatar) === current;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-checked", on ? "true" : "false");
    });
  }

  function renderHomeAvatar() {
    const btn = $("#home-avatar-btn");
    if (btn) btn.innerHTML = AVATARS[avatarIndexOf(state.settings.avatar)].svg;
  }

  /* ============================ 连接手柄 ============================ */
  // 配对由 macOS 完成，这里只负责讲清楚步骤，并实时显示有没有连上。

  function openPairDialog() {
    const overlay = $("#pair-overlay");
    if (!overlay) return;
    if (state.screen === "game" && state.game) state.paused = true;
    overlay.hidden = false;
    renderPairStatus();
    Sound.select();
    applyUiFocus();
  }

  function closePairDialog() {
    const overlay = $("#pair-overlay");
    if (overlay) overlay.hidden = true;
    syncPauseAfterOverlayClose();
    applyUiFocus();
  }

  function renderPairStatus() {
    const box = $("#pair-status");
    if (!box || $("#pair-overlay").hidden) return;
    const list = state.controllers;
    box.classList.toggle("is-connected", list.length > 0);
    if (list.length) {
      const names = list.map((controller) => controller.short || `手柄 ${controller.index + 1}`).join("、");
      box.innerHTML = `<i></i><span>已连接：${escapeHTML(names)}。回到牌桌就能用。</span>`;
      return;
    }
    box.innerHTML =
      `<i></i><span>` +
      (state.nativeBridge
        ? "还没检测到手柄。配对好以后按手柄上任意一个键，这里会自动变成已连接。"
        : "还没检测到手柄。请先按上面的步骤在系统里完成配对。") +
      `</span>`;
  }

  function rescanControllers() {
    // 让 App 外壳把手柄列表重新同步一遍；在浏览器里只能刷新一次游戏手柄 API。
    if (!postNative({ type: "rescan" })) refreshBrowserControllers(readGamepads());
    renderPairStatus();
    toast("已重新检测");
  }

  function openBluetoothSettings() {
    if (!postNative({ type: "open-bluetooth" })) toast("请打开「系统设置 → 蓝牙」");
  }

  /* ============================ 结算：剩下的牌 ============================ */

  /** 一局结束时各家手里还没打出的牌，用小牌列出来。 */
  function leftoverHTML() {
    const game = state.game;
    if (!game) return "";
    const rows = game.players
      .filter((player) => player.hand.length)
      .sort((a, b) => (a.finishPlace || 9) - (b.finishPlace || 9) || a.seat - b.seat)
      .map((player) => {
        const cards = sortedHand(player.hand, game.level, state.settings.sortMode);
        const place = player.finishPlace ? placeLabel(player.finishPlace) : "";
        return `
          <div class="left-row">
            <span class="left-who">
              <span class="left-avatar">${avatarSVG(player.seat)}</span>
              <span class="left-meta"><b>${escapeHTML(displayPlayerName(player.seat))}</b><small>${escapeHTML(
          place
        )} · 剩 ${cards.length} 张</small></span>
            </span>
            <div class="left-cards">${cards.map((card) => miniCardHTML(card, game.level)).join("")}</div>
          </div>`;
      });
    if (!rows.length) return "";
    return `<div class="result-left-title">这一局结束时手里还没打出的牌</div>${rows.join("")}`;
  }

  function renderLeftover(host) {
    if (!host) return;
    host.innerHTML = leftoverHTML();
    host.hidden = !host.innerHTML;
  }

  /* ============================ 同花顺 ============================ */
  // 按一下「同花顺」：自动找出手里的一组同花顺，整组挪到手牌最左边并选中；再按一下换下一组。

  /**
   * 手里所有能组成的同花顺，每组 5 张、按点数从小到大。
   * 按本游戏的规则，顺子可以带 2（A 可当 1），逢人配也能补进同花顺：
   * 先列五张都是真牌的，再列只差一张、用逢人配补上的红桃同花顺。
   */
  function findStraightFlushes() {
    const game = state.game;
    const player = game && game.players[state.viewSeat];
    if (!player) return [];
    const natural = [];
    const filled = [];
    // 同一个点数有两张时固定选编号小的那张，这样换理牌方式前后找出来的始终是同一组
    const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const wilds = player.hand.filter((card) => E.isWild(card, game.level)).sort(byId);
    const wild = wilds[0] || null;
    for (const suit of ["S", "H", "C", "D"]) {
      const byRank = new Map();
      for (const card of player.hand) {
        if (card.suit !== suit || E.isJoker(card)) continue;
        if (!byRank.has(card.rank)) byRank.set(card.rank, []);
        byRank.get(card.rank).push(card);
      }
      // 从 A-2-3-4-5 到 10-J-Q-K-A
      for (let low = 1; low <= 10; low++) {
        const ranks = [0, 1, 2, 3, 4].map((offset) => {
          const rank = low + offset;
          return rank === 1 ? 14 : rank;
        });
        const have = ranks.map((rank) =>
          (byRank.get(rank) || []).filter((card) => !wilds.includes(card)).sort(byId)
        );
        const missing = have.map((cards, index) => (cards.length ? -1 : index)).filter((i) => i >= 0);
        if (!missing.length) {
          natural.push(ranks.map((_, index) => have[index][0]));
        } else if (missing.length === 1 && wild && suit === "H") {
          filled.push(ranks.map((_, index) => (index === missing[0] ? wild : have[index][0])));
        }
      }
    }
    // 交给引擎把关，只留下真的能当同花顺打出去的组合。
    // 同一组牌有时能拼成两种（比如 2-3-4-5-6 和 A-2-3-4-5）：只留大的那种，和出牌时的算法一致。
    const unique = new Map();
    for (const group of natural.concat(filled)) {
      const play = E.parsePlay(group, game.level, null);
      if (play && play.type === E.TYPES.STRAIGHTFLUSH) {
        unique.set(
          group
            .map((card) => card.id)
            .sort()
            .join(","),
          group
        );
      }
    }
    return Array.from(unique.values());
  }

  /** 把标出来的同花顺整组挪到手牌最左边；这一组已经不完整了，就取消标记。 */
  function pinFlushGroup() {
    const game = state.game;
    const player = game && game.players[state.viewSeat];
    const ids = state.flushIds;
    const group =
      player && ids.size
        ? findStraightFlushes().find(
            (cards) => cards.length === ids.size && cards.every((card) => ids.has(card.id))
          )
        : null;
    if (!group) {
      ids.clear();
      return;
    }
    player.hand = group.concat(player.hand.filter((card) => !ids.has(card.id)));
  }

  function showStraightFlush() {
    const game = state.game;
    if (!game || state.screen !== "game") {
      toast("开局后才能理牌");
      return;
    }
    const groups = findStraightFlushes();
    state.hintIds.clear();
    if (!groups.length) {
      const hadGroup = state.flushIds.size > 0;
      state.flushIds.clear();
      state.selected.clear();
      if (hadGroup) syncOwnHand();
      syncActions();
      toast("手里没有同花顺");
      return;
    }
    // 标着的那一组已经选中了：换到下一组；只是标着、没选中（比如被清空过）：重新选中它
    let index = 0;
    if (state.flushIds.size) {
      const current = state.flushIds;
      const at = groups.findIndex((cards) => cards.every((card) => current.has(card.id)));
      const stillSelected = Array.from(current).every((id) => state.selected.has(id));
      index = stillSelected ? (at + 1) % groups.length : Math.max(at, 0);
    }
    const group = groups[index];
    state.flushIds = new Set(group.map((card) => card.id));
    pinFlushGroup();
    state.selected.clear();
    state.flushIds.forEach((id) => state.selected.add(id));
    const before = handRects();
    syncOwnHand();
    animateHandShift(before);
    syncActions();
    saveGame();
    Sound.select();
    toast(
      groups.length > 1
        ? `同花顺 第 ${index + 1} 组（共 ${groups.length} 组）· 再按一次换下一组`
        : "已把这组同花顺移到手牌最左边"
    );
  }

  /* ============================ 设置 / 记录 / 逢人配 / 确认 ============================ */

  function openSettings() {
    if (state.screen === "game" && state.game) state.paused = true;
    syncSettingControls();
    renderAvatarPicker();
    const overlay = $("#settings-overlay");
    if (!overlay) return;
    overlay.hidden = false;
    Sound.select();
    applyUiFocus();
  }

  function closeSettings() {
    const overlay = $("#settings-overlay");
    if (overlay) overlay.hidden = true;
    syncPauseAfterOverlayClose();
    applyUiFocus();
  }

  function applySettingChoice(key, value) {
    if (key === "difficulty") {
      if (!DIFFICULTY_NAMES[value]) return;
      state.difficulty = value;
      state.settings.difficulty = value;
      if (state.game) state.game.options.difficulty = value;
    } else if (key === "voiceVolume") {
      state.settings.voiceVolume = VOICE_VOLUMES.includes(Number(value)) ? Number(value) : 0.9;
    } else if (key === "sortMode") {
      if (!SORT_MODES.includes(value)) return;
      state.settings.sortMode = value;
      state.settings.sortModeChosen = true;
    } else {
      state.settings[key] = value;
    }
    if (key === "sortMode") {
      applySortToHumanHand();
      if (state.game) syncOwnHand();
    }
    saveStoredSettings();
    saveGame();
    syncSettingsUI();
    if (state.game) renderGame();
    Sound.select();
    if (key === "voiceVolume") Voice.play("steel", VOICE_BY_SEAT[0]);
  }

  function toggleSetting(key) {
    if (!(key in state.settings)) return;
    state.settings[key] = !state.settings[key];
    if (key === "sound") state.sound = state.settings.sound;
    // 打开语音时播一句，确认声音正常
    if (key === "voice" && state.settings.voice) Voice.play("bomb", VOICE_BY_SEAT[0]);
    saveStoredSettings();
    syncSettingControls();
    updateSoundButtons();
    renderInputHints();
    if (state.game && key === "autoPass") {
      if (state.settings.autoPass) scheduleAutoPass();
      else {
        clearTimeout(state.autoPassTimer);
        state.autoPassTimer = null;
        state.autoPassToken++;
      }
    }
    Sound.select();
  }

  function resetSettings() {
    Object.assign(state.settings, DEFAULT_SETTINGS);
    state.difficulty = state.settings.difficulty;
    state.sound = state.settings.sound;
    if (state.game) state.game.options.difficulty = state.difficulty;
    applySortToHumanHand();
    saveStoredSettings();
    saveGame();
    syncSettingsUI();
    if (state.game) renderGame();
    toast("已恢复默认设置");
    Sound.select();
  }

  function toggleSortMode() {
    if (!state.game) {
      toast("开局后才能理牌");
      return;
    }
    const current = SORT_MODES.indexOf(state.settings.sortMode);
    state.settings.sortMode = SORT_MODES[(current + 1) % SORT_MODES.length];
    state.settings.sortModeChosen = true;
    applySortToHumanHand();
    saveStoredSettings();
    saveGame();
    syncSettingsUI();
    syncOwnHand();
    Sound.select();
    toast(
      state.settings.sortMode === "smart"
        ? "已智能理牌：能凑成一组的牌放在一起"
        : `已${SORT_MODE_LABELS[state.settings.sortMode]}理牌`
    );
  }

  function openHistory() {
    if (state.screen === "game" && state.game) state.paused = true;
    const overlay = $("#history-overlay");
    if (!overlay) return;
    renderHistory();
    overlay.hidden = false;
    Sound.select();
    applyUiFocus();
  }

  function renderHistory() {
    const host = $("#history-list");
    if (!host) return;
    const game = state.game;
    const logs = game && Array.isArray(game.log) ? game.log.slice(-60).reverse() : [];
    if (!logs.length) {
      host.innerHTML = `<div class="history-empty">还没有出牌记录<br /><small>开局后，这里会按座位颜色记下每一手。</small></div>`;
      return;
    }
    const kindNames = {
      play: "出牌",
      pass: "不出",
      finish: "出完",
      "trick-end": "领出",
      "borrow-wind": "借风",
    };
    host.innerHTML = logs
      .map((entry) => {
        const seat = Number.isInteger(entry.seat) ? entry.seat : null;
        const tone = seat == null ? "" : `tone-${seat}`;
        const relation = seat == null ? "" : seatRelation(seat);
        const relationText = relation && relation !== "你" ? ` · ${relation}` : "";
        const name = seat == null ? "牌桌" : displayPlayerName(seat);
        const kind = kindNames[entry.kind] || "记录";
        return `
          <div class="history-row ${tone}">
            <span class="history-avatar" aria-hidden="true">${seat == null ? "" : avatarSVG(seat)}</span>
            <div class="history-copy">
              <b>${escapeHTML(name)}<em>${escapeHTML(relationText)}</em></b>
              <span>${escapeHTML(entry.text || "")}</span>
            </div>
            <span class="history-kind kind-${escapeHTML(entry.kind || "other")}">${escapeHTML(kind)}</span>
          </div>
        `;
      })
      .join("");
    host.scrollTop = 0;
  }

  function closeHistory() {
    const overlay = $("#history-overlay");
    if (overlay) overlay.hidden = true;
    syncPauseAfterOverlayClose();
    applyUiFocus();
  }

  function renderWildExamples() {
    const host = $("#wild-examples");
    if (!host) return;
    const rows = [
      {
        tone: "bad",
        label: "没有 ♥2",
        specs: ["S2", "C2", "D2", "SQ"],
        note: "三张 2 都只是级牌，一张也变不了 → 只有 1 张 Q",
      },
      {
        tone: "bad",
        label: "只有 1 张 ♥2",
        specs: ["H2", "C2", "D2", "SQ"],
        note: "♥2 顶一张 Q → 2 张 Q，还不是炸弹",
      },
      {
        tone: "bad",
        label: "最多 2 张 ♥2",
        specs: ["H2", "H2", "D2", "SQ"],
        note: "两张 ♥2 都顶 Q → 也只有 3 张 Q",
      },
      {
        tone: "good",
        label: "这样才是四个 Q",
        specs: ["SQ", "HQ", "DQ", "H2"],
        note: "三张 Q + 一张 ♥2 → 四张同点炸弹",
      },
    ];
    host.innerHTML = rows
      .map((row) => {
        const cards = deckFromSpecs(row.specs);
        const cardsHTML = cards.map((card) => miniCardHTML(card, 2)).join("");
        return `
          <div class="wild-example-row is-${row.tone}">
            <span class="wild-example-label">${escapeHTML(row.label)}</span>
            <div class="wild-example-cards">${cardsHTML}</div>
            <span class="wild-example-note">${escapeHTML(row.note)}</span>
          </div>
        `;
      })
      .join("");
  }

  function openWildHelp() {
    if (state.screen === "game" && state.game) state.paused = true;
    renderWildExamples();
    const overlay = $("#wild-overlay");
    if (!overlay) return;
    overlay.hidden = false;
    Sound.select();
    applyUiFocus();
  }

  function closeWildHelp() {
    const overlay = $("#wild-overlay");
    if (overlay) overlay.hidden = true;
    syncPauseAfterOverlayClose();
    applyUiFocus();
  }

  function requestConfirm(options = {}) {
    state.confirmAction = typeof options.onConfirm === "function" ? options.onConfirm : null;
    const overlay = $("#confirm-overlay");
    if (!overlay) return;
    state.paused = true;
    const title = $("#confirm-title");
    const message = $("#confirm-message");
    const icon = $("#confirm-icon");
    const okBtn = $("#confirm-ok-btn");
    const cancelBtn = $("#confirm-cancel-btn");
    if (title) title.textContent = options.title || "确认操作";
    if (message) message.textContent = options.message || "这个操作会改变当前牌局。";
    if (icon) icon.textContent = options.danger ? "!" : "?";
    if (okBtn) {
      okBtn.textContent = options.confirmText || "确认";
      okBtn.classList.toggle("danger", !!options.danger);
    }
    if (cancelBtn) cancelBtn.textContent = options.cancelText || "取消";
    overlay.hidden = false;
    applyUiFocus();
  }

  function closeConfirm(confirmed) {
    const action = state.confirmAction;
    state.confirmAction = null;
    const overlay = $("#confirm-overlay");
    if (overlay) overlay.hidden = true;
    if (confirmed && action) {
      state.paused = false;
      try {
        action();
      } catch (e) {
        console.error(e);
      }
      applyUiFocus();
      return;
    }
    syncPauseAfterOverlayClose();
    applyUiFocus();
  }

  function syncPauseAfterOverlayClose() {
    const blocking = [
      "rules-overlay",
      "menu-overlay",
      "openhands-overlay",
      "help-overlay",
      "tribute-overlay",
      "settlement-overlay",
      "match-overlay",
      "settings-overlay",
      "pair-overlay",
      "history-overlay",
      "wild-overlay",
      "confirm-overlay",
      "tribute-show",
    ];
    const anyOpen = blocking.some((id) => {
      const el = document.getElementById(id);
      return el && !el.hidden;
    });
    if (anyOpen) return;
    state.paused = false;
    syncActions();
    if (state.screen === "game" && state.game && state.game.phase === "playing") {
      scheduleAutoPass();
      scheduleAI();
    }
  }

  function closeAllOverlays() {
    cancelTributeShow();
    [
      "rules-overlay",
      "tribute-overlay",
      "tribute-show",
      "settlement-overlay",
      "match-overlay",
      "menu-overlay",
      "openhands-overlay",
      "help-overlay",
      "settings-overlay",
      "pair-overlay",
      "history-overlay",
      "wild-overlay",
      "confirm-overlay",
      "install-overlay",
    ].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.hidden = true;
    });
    state.confirmAction = null;
  }

  function toast(message, isError, duration = 2500) {
    const el = $("#toast");
    if (!el) return;
    clearTimeout(state.toastTimer);
    el.textContent = message;
    el.classList.toggle("is-error", !!isError);
    el.classList.add("is-visible");
    state.toastTimer = setTimeout(() => {
      el.classList.remove("is-visible");
    }, duration);
  }

  /* ============================ 规则 ============================ */

  const RULE_SECTIONS = [
    {
      title: "目标与搭档",
      html: `
        <p>两副牌共 108 张，四人各 27 张。<strong>坐在对面的两人是搭档</strong>，按逆时针方向依次出牌。</p>
        <p>当同一队的两名玩家都出完手牌，本局结束。最先出完的是<em>头游</em>，队友的名次决定这一队升几级。</p>
        <p>两队各自从 2 开始升级，先打过 A 的队伍赢下整场。下一局由上一局的获胜队打自己的级别。</p>
        <div class="rule-cards" data-demo="SA,H2,S3,S4,S5"></div>
      `,
    },
    {
      title: "牌力与级牌",
      html: `
        <p>单张、对子、三张按同一套牌力比较：<strong>大王 &gt; 小王 &gt; 级牌 &gt; A &gt; K &gt; Q &gt; J &gt; 10 … &gt; 2</strong>。</p>
        <p>当前打几，几就是<em>级牌</em>。级牌在单张、对子、三张里仅小于王；但在顺子、连对、钢板中，它按自然点数参与。</p>
        <p>两张<strong>红桃级牌</strong>是逢人配，双王不能配。例如打 2 时，两张 ♥2 可以代替除王以外的任意牌。</p>
        <div class="rule-cards" data-demo="BJ,SJ,H2,SA,SK,SQ"></div>
      `,
    },
    {
      title: "牌型一览",
      html: `
        <div class="rule-example"><span class="rule-example-label">单张</span><div class="rule-cards" data-demo="SA"></div></div>
        <div class="rule-example"><span class="rule-example-label">对子</span><div class="rule-cards" data-demo="SK,HK"></div></div>
        <div class="rule-example"><span class="rule-example-label">三张</span><div class="rule-cards" data-demo="SQ,HQ,CQ"></div></div>
        <div class="rule-example"><span class="rule-example-label">三带二</span><div class="rule-cards" data-demo="S9,H9,D9,SK,HK"></div></div>
        <div class="rule-example"><span class="rule-example-label">顺子</span><div class="rule-cards" data-demo="S3,H4,C5,D6,S7"></div></div>
        <div class="rule-example"><span class="rule-example-label">三连对</span><div class="rule-cards" data-demo="S3,H3,C4,D4,S5,H5"></div></div>
        <div class="rule-example"><span class="rule-example-label">钢板</span><div class="rule-cards" data-demo="S7,H7,D7,C8,D8,H8"></div></div>
        <ul class="rule-list">
          <li>顺子为五张连续单牌；三连对为三组连续对子；钢板为两组连续三张。</li>
          <li>A 在顺子中可当 1 或 14；连对与钢板同样允许 A 接在 2 前或 K 后。</li>
          <li>三带二只比较三张的点数，对子不参与大小比较。</li>
        </ul>
      `,
    },
    {
      title: "炸弹与同花顺",
      html: `
        <p>炸弹可以压任何普通牌型；普通牌型不能压炸弹。炸弹之间先比张数，同张数再比点数。</p>
        <div class="rule-order">
          <div class="rule-order-row"><b>4 张炸弹</b><i></i><span>如 7777</span></div>
          <div class="rule-order-row"><b>5 张炸弹</b><i></i><span>如 99999</span></div>
          <div class="rule-order-row"><b>同花顺</b><i></i><span>介于 5 炸与 6 炸之间</span></div>
          <div class="rule-order-row"><b>6–10 张炸弹</b><i></i><span>张数越多越大</span></div>
          <div class="rule-order-row"><b>天王炸</b><i></i><span>两大王 + 两小王，最大</span></div>
        </div>
        <p>逢人配可以把同点炸弹扩到 9 张甚至 10 张，但仍然小于天王炸。</p>
        <div class="rule-cards" data-demo="S7,H7,D7,C7,S9,H9,D9,C9,S9"></div>
      `,
    },
    {
      title: "逢人配怎么用",
      html: `
        <p>逢人配只在需要时改变身份：可以补顺子、连对、钢板、三带二，也可以把同点牌补成炸弹。</p>
        <p><strong>只有红桃级牌是逢人配。</strong>打 2 时，只有 ♥2 能变牌；♠2、♣2、♦2 虽然也是级牌，但只能按 2 使用，不能变成 Q、8 或其他点数。逢人配跟着本局级别走：本局打 8，逢人配就是 ♥8。</p>
        <p>它不能用来配王，因此凑不出第二个天王炸。单独打出时，它仍是一张级牌。</p>
        <div class="rule-callout">
          <b>三个 2 + 一个 Q，为什么不是四个 Q？</b>
          <p><strong>只有红桃级牌是逢人配。</strong>打 2 时，只有 ♥2 能变牌；♠2、♣2、♦2 都不是逢人配，不能变成 Q。</p>
          <p>每张逢人配一次只能顶一张牌。两副牌里最多只有两张 ♥2；即使三个 2 里正好有两张 ♥2，它们都变成 Q，再加上原来的 Q，也一共只有三张 Q，仍然不是四个 Q。如果只有一张 ♥2，那就只有两张 Q。</p>
          <p>想炸四个 Q，需要<strong>三张 Q + 一张 ♥2</strong>，或者<strong>两张 Q + 两张 ♥2</strong>。</p>
        </div>
        <div class="rule-example"><span class="rule-example-label">不能变</span><div class="rule-cards" data-demo="H2,S2,C2,SQ"></div><span class="rule-verdict bad">× 不是四个 Q</span></div>
        <div class="rule-example"><span class="rule-example-label">可以变</span><div class="rule-cards" data-demo="H2,SQ,HQ,CQ"></div><span class="rule-verdict good">✓ 四个 Q 炸弹</span></div>
        <div class="rule-example"><span class="rule-example-label">补顺子</span><div class="rule-cards" data-demo="H2,S8,D9,C10,SJ"></div></div>
        <div class="rule-example"><span class="rule-example-label">补炸弹</span><div class="rule-cards" data-demo="H2,S9,H9,D9,C9"></div></div>
      `,
    },
    {
      title: "进贡与还贡",
      html: `
        <p>上一局的<strong>末游</strong>向<strong>头游</strong>进贡手中最大的牌（逢人配除外）。头游收到后，还一张 <em>10 以下</em>的牌；级牌、逢人配和王都不能还。</p>
        <p>如果上一局是<strong>双下</strong>（头游与二游同队），输方两人都要进贡，贡牌大的给头游，另一张给二游，再分别还贡。</p>
        <p>若进贡方合计握有<strong>两张大王</strong>，可以抗贡，本局免进贡。正常进贡后由进贡者先出牌；抗贡时由头游先出牌。</p>
      `,
    },
    {
      title: "升级与过 A",
      html: `
        <p>只有头游所在的队伍升级：</p>
        <ul class="rule-list">
          <li>头游 + 二游：升 3 级（双下）</li>
          <li>头游 + 三游：升 2 级</li>
          <li>头游 + 末游：升 1 级</li>
        </ul>
        <p>打自己的 A 时，必须拿到头游，并且<strong>队友不是末游</strong>，才算过 A。若队友是末游，则这一局不能过 A，继续打 A。</p>
        <p>过 A 成功后整场结束；另一队即使级别更高，也要轮到自己打 A 并满足条件才能过关。</p>
      `,
    },
    {
      title: "出牌流程",
      html: `
        <p>领出者先出任意合法牌型，其余玩家按逆时针依次跟牌：可以出更大的同型牌，也可以出炸弹，或选择不出。</p>
        <p>当其余三家都不出，最后出牌者重新领出。已经出完牌的玩家，如果搭档还在场上，搭档可以<strong>借风</strong>领出。</p>
        <p>出牌必须一次打出合法牌型；不能拆开桌面牌，也不能用王参与普通顺子。炸弹与同花顺可随时打断普通牌型。</p>
      `,
    },
  ];

  function renderRules() {
    const host = $("#rules-body");
    if (!host) return;
    host.innerHTML = RULE_SECTIONS.map((section, index) => {
      return `
        <section class="rule-section${index === 0 ? " is-open" : ""}" data-section="${index}">
          <button class="rule-toggle" type="button">
            <span class="rule-num">${String(index + 1).padStart(2, "0")}</span>
            <b>${escapeHTML(section.title)}</b>
            <span class="rule-chev">›</span>
          </button>
          <div class="rule-content">${section.html}</div>
        </section>
      `;
    }).join("");
    $$("[data-demo]", host).forEach((node) => {
      const specs = node.dataset.demo.split(",").filter(Boolean);
      const cards = E.demoCards(specs);
      node.innerHTML = cards.map((card) => miniCardHTML(card, 2)).join("");
    });
  }

  function openRules() {
    const menu = $("#menu-overlay");
    if (menu) menu.hidden = true;
    state.paused = state.screen === "game" ? true : state.paused;
    const overlay = $("#rules-overlay");
    if (!overlay) return;
    overlay.hidden = false;
    renderRules();
    applyUiFocus();
  }

  function closeRules() {
    const overlay = $("#rules-overlay");
    if (overlay) overlay.hidden = true;
    syncPauseAfterOverlayClose();
    applyUiFocus();
  }

  /* ============================ 新手教学 ============================ */

  const TUTORIAL_CARDS = {
    pair: ["S8", "H8", "S10", "C10", "D10", "SQ", "HQ", "S3"],
    straight: ["H2", "S6", "D7", "C8", "S9", "SQ"],
    ranks: ["BJ", "SJ", "H2", "SA", "SK", "SQ"],
    sequence: ["S3", "H4", "C5", "D6", "S7"],
    pairseq: ["S3", "H3", "C4", "D4", "S5", "H5"],
    steel: ["S7", "H7", "D7", "C8", "D8", "H8"],
    bombFive: ["S9", "H9", "C9", "D9", "S9"],
    flush: ["S3", "S4", "S5", "S6", "S7"],
  };

  const TUTORIAL_STEPS = [
    {
      id: "teams",
      kicker: "LESSON 01 · TABLE",
      title: "四个人，两支队",
      body: `
        <p>你坐在南家，对面是北家。你们是一队；东家和西家是另一队。</p>
        <p>这不是单打独斗：<strong>队友先走，你也要帮他拦住对手</strong>。谁先出完不重要，重要的是你们两个人谁先都出完。</p>
        <div class="lesson-points">
          <div class="lesson-point"><b>1</b><span>对家为友，左右两家为对手。</span></div>
          <div class="lesson-point"><b>2</b><span>头游 + 队友的名次，决定这一队升几级。</span></div>
        </div>
      `,
      stage: "seats",
      hint: "先记住：坐你对面的人，永远是你的搭档。",
      task: null,
    },
    {
      id: "ranks",
      kicker: "LESSON 02 · POWER",
      title: "谁更大？",
      body: `
        <p>单张、对子、三张都按同一套牌力：<strong>大王 &gt; 小王 &gt; 级牌 &gt; A &gt; K &gt; Q &gt; J … &gt; 2</strong>。</p>
        <p>这一局打 2，所以所有 2 都是级牌，只小于王。两张<strong>红桃 2</strong>还是逢人配，可以代替别的牌。</p>
        <p>但顺子、连对和钢板按自然点数比较，级牌不会把顺子整体抬高。</p>
      `,
      stage: "ranks",
      hint: "级牌只放大单张、对子和三张；顺子里它仍是自然点数。",
      task: null,
    },
    {
      id: "pair",
      kicker: "LESSON 03 · BASIC TYPES",
      title: "选出第一手牌",
      body: `
        <p>最常用的牌型是单张、对子、三张和三带二。现在请在下面选出一组<strong>对子</strong>：两张点数相同的牌。</p>
        <p>选中两张后，系统会立即检查牌型。对子只能压更小的对子，或者被炸弹压住。</p>
      `,
      stage: "pair",
      hint: "点击两张点数相同的牌，例如两张 8 或两张 Q。",
      task: "pair",
      need: 2,
    },
    {
      id: "sequences",
      kicker: "LESSON 04 · SEQUENCES",
      title: "顺子、连对与钢板",
      body: `
        <p>五张连续的顺子、三组连续的对子、两组连续的三张，是掼蛋里最讲究牌型的三种组合。</p>
        <p>它们都按<strong>最高点数</strong>比较，A 可以接在 K 后，也可以接在 2 前。例如 A2345 是顺子，10JQKA 也是顺子。</p>
      `,
      stage: "sequences",
      hint: "顺子 5 张、三连对 6 张、钢板 6 张，张数不够都不是合法牌型。",
      task: null,
    },
    {
      id: "bombs",
      kicker: "LESSON 05 · BOMBS",
      title: "炸弹的等级",
      body: `
        <p>炸弹可以压任何普通牌型。四张同点是最小的炸弹，五张更大；<strong>同花顺</strong>排在五张炸弹之上、六张炸弹之下。</p>
        <p>继续往上：6 张、7 张……直到 10 张炸弹。两张大王加两张小王组成<strong>天王炸</strong>，是牌桌的顶点。</p>
        <p>下面哪一手更大？</p>
      `,
      stage: "bombQuiz",
      hint: "同花顺是特殊炸弹，大于五张炸弹，小于六张炸弹。",
      task: "quiz",
      options: [
        { text: "5 张 9 炸弹", value: 0 },
        { text: "♠3-7 同花顺", value: 1 },
      ],
      answer: 1,
      feedbackCorrect: "对。同花顺虽然只有 5 张，但炸弹等级高于五张同点炸弹。",
      feedbackWrong: "再看一眼炸弹顺序：4 炸 < 5 炸 < 同花顺 < 6 炸。",
    },
    {
      id: "wild",
      kicker: "LESSON 06 · WILD CARD",
      title: "逢人配的魔法",
      body: `
        <p>打 2 时，两张红桃 2 是逢人配。它们可以变成除王以外的任何牌，帮你补齐顺子、连对或炸弹。</p>
        <p>现在用 ♥2 当逢人配，从下面六张牌里选出五张，凑成一手<strong>顺子</strong>。</p>
        <p>提示：把它想成 10，就能和 6、7、8、9 连起来。</p>
      `,
      stage: "straight",
      hint: "选 ♥2、6、7、8、9，让 ♥2 代替 10，组成 6-10 顺子。",
      task: "straight",
      need: 5,
    },
    {
      id: "upgrade",
      kicker: "LESSON 07 · TRIBUTE & LEVELS",
      title: "进贡、升级与过 A",
      body: `
        <p>上一局的末游要向头游进贡最大的牌，头游再还一张 10 以下的牌。双下时，输方两人都要进贡；手里有两张大王可以抗贡。</p>
        <p>升级只看头游队：头游 + 二游升 3 级，头游 + 三游升 2 级，头游 + 末游升 1 级。</p>
        <p>那么，<strong>头游 + 二游</strong>，这一队升几级？</p>
      `,
      stage: "upgradeQuiz",
      hint: "双下是最痛快的胜利，直接升 3 级。",
      task: "quiz",
      options: [
        { text: "升 1 级", value: 0 },
        { text: "升 2 级", value: 1 },
        { text: "升 3 级", value: 2 },
      ],
      answer: 2,
      feedbackCorrect: "正确。头游 + 二游称为双下，升 3 级。",
      feedbackWrong: "再想想名次：一二是 3 级，一三是 2 级，一四是 1 级。",
    },
    {
      id: "ready",
      kicker: "LESSON 08 · READY",
      title: "上桌吧",
      body: `
        <p>你已经认识了牌型、炸弹、逢人配和升级规则。真正的默契要在牌桌上练出来。</p>
        <p>开局后，右上角的「规则」可以随时查阅；轮到你时按「提示」，教练会推荐一手牌并解释原因。</p>
        <div class="lesson-points">
          <div class="lesson-point"><b>◇</b><span>对家为友，先出为胜。祝你第一手就摸到好牌。</span></div>
        </div>
      `,
      stage: "ready",
      hint: "随时可以回到首页重新打开教学。",
      task: null,
    },
  ];

  function tutorialCardFromSpec(spec) {
    return E.demoCards([spec])[0];
  }

  function stageScale(items) {
    const scale = document.createElement("div");
    scale.className = "demo-scale";
    items.forEach((item) => {
      const wrap = document.createElement("div");
      wrap.className = "scale-item";
      wrap.appendChild(createCard(tutorialCardFromSpec(item.spec), { level: 2 }));
      const label = document.createElement("span");
      label.innerHTML = item.label;
      wrap.appendChild(label);
      scale.appendChild(wrap);
    });
    return scale;
  }

  function stageCardRow(specs, capture) {
    const row = document.createElement("div");
    row.className = "demo-row";
    specs.forEach((spec, index) => {
      const card = tutorialCardFromSpec(spec);
      const el = createCard(card, {
        level: 2,
        index,
        interactive: true,
        selected: state.tutorialSelection.has(card.id),
        focus: state.tutorialFocus === index && !state.tutorialSolved[TUTORIAL_STEPS[state.tutorialStep].id],
      });
      if (capture) el.dataset.demoCard = card.id;
      row.appendChild(el);
    });
    return row;
  }

  function renderTutorialStage(step) {
    const host = $("#tutorial-demo");
    if (!host) return;
    host.innerHTML = "";
    if (step.stage === "seats") {
      const map = document.createElement("div");
      map.className = "tutorial-seat-map";
      map.innerHTML = `
        <div class="demo-seat team-a s-north"><span class="demo-avatar">北</span><span><b>北家</b><small>你的搭档 · 南北队</small></span></div>
        <div class="demo-seat team-b s-east"><span class="demo-avatar">东</span><span><b>东家</b><small>对手 · 东西队</small></span></div>
        <div class="demo-seat team-b s-west"><span class="demo-avatar">西</span><span><b>西家</b><small>对手 · 东西队</small></span></div>
        <div class="demo-seat team-a s-south"><span class="demo-avatar">南</span><span><b>你 · 南家</b><small>出牌顺序 南→东→北→西</small></span></div>
        <div class="demo-seat center">对家为友</div>
      `;
      host.appendChild(map);
      return;
    }
    if (step.stage === "ranks") {
      host.appendChild(
        stageScale([
          { spec: "BJ", label: "大王" },
          { spec: "SJ", label: "小王" },
          { spec: "H2", label: "级牌 · 逢人配" },
          { spec: "SA", label: "A" },
          { spec: "SK", label: "K" },
          { spec: "SQ", label: "Q" },
        ])
      );
      const caption = document.createElement("div");
      caption.className = "demo-caption";
      caption.innerHTML = "单张牌力：<b>大王 &gt; 小王 &gt; 级牌 &gt; A &gt; K &gt; Q</b> …";
      host.appendChild(caption);
      return;
    }
    if (step.stage === "pair") {
      host.appendChild(stageCardRow(TUTORIAL_CARDS.pair, true));
      const caption = document.createElement("div");
      caption.className = "demo-caption";
      caption.textContent = "选两张点数相同的牌。选中后会立即判型。";
      host.appendChild(caption);
      return;
    }
    if (step.stage === "sequences") {
      const rows = [
        ["顺子 · 5 张", TUTORIAL_CARDS.sequence],
        ["三连对 · 6 张", TUTORIAL_CARDS.pairseq],
        ["钢板 · 6 张", TUTORIAL_CARDS.steel],
      ];
      rows.forEach(([label, specs]) => {
        const row = document.createElement("div");
        row.className = "demo-sequence-row";
        const cap = document.createElement("span");
        cap.className = "demo-sequence-label";
        cap.textContent = label;
        row.appendChild(cap);
        const cards = document.createElement("div");
        cards.className = "demo-row compact";
        specs.forEach((spec, index) => {
          cards.appendChild(createCard(tutorialCardFromSpec(spec), { level: 2, index }));
        });
        row.appendChild(cards);
        host.appendChild(row);
      });
      return;
    }
    if (step.stage === "bombQuiz") {
      const compare = document.createElement("div");
      compare.className = "demo-bomb-compare";
      const groupA = document.createElement("div");
      groupA.className = "demo-bomb-group";
      groupA.innerHTML = '<span class="demo-caption">5 张 9 炸弹</span>';
      const rowA = document.createElement("div");
      rowA.className = "demo-row compact";
      TUTORIAL_CARDS.bombFive.forEach((spec, i) =>
        rowA.appendChild(createCard(tutorialCardFromSpec(spec), { level: 2, index: i }))
      );
      groupA.appendChild(rowA);
      const vs = document.createElement("span");
      vs.className = "demo-vs";
      vs.textContent = "VS";
      const groupB = document.createElement("div");
      groupB.className = "demo-bomb-group";
      groupB.innerHTML = '<span class="demo-caption">♠3-7 同花顺</span>';
      const rowB = document.createElement("div");
      rowB.className = "demo-row compact";
      TUTORIAL_CARDS.flush.forEach((spec, i) =>
        rowB.appendChild(createCard(tutorialCardFromSpec(spec), { level: 2, index: i }))
      );
      groupB.appendChild(rowB);
      compare.appendChild(groupA);
      compare.appendChild(vs);
      compare.appendChild(groupB);
      host.appendChild(compare);
      const quiz = document.createElement("div");
      quiz.className = "demo-quiz";
      step.options.forEach((option) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quiz-option";
        btn.dataset.quizValue = String(option.value);
        btn.innerHTML = `<span>${escapeHTML(option.text)}</span><small>选择</small>`;
        if (state.tutorialQuizAnswer === option.value) {
          btn.classList.add(option.value === step.answer ? "is-correct" : "is-wrong");
        }
        quiz.appendChild(btn);
      });
      host.appendChild(quiz);
      return;
    }
    if (step.stage === "straight") {
      host.appendChild(stageCardRow(TUTORIAL_CARDS.straight, true));
      const caption = document.createElement("div");
      caption.className = "demo-caption";
      caption.innerHTML = "用 <b>♥2</b> 当逢人配，选出五张组成顺子。";
      host.appendChild(caption);
      return;
    }
    if (step.stage === "upgradeQuiz") {
      const ranks = document.createElement("div");
      ranks.className = "demo-place-flow";
      ranks.innerHTML = `
        <div class="demo-place"><b>头游</b><span>你</span></div>
        <div class="demo-place"><b>二游</b><span>搭档</span></div>
        <div class="demo-place"><b>三游</b><span>对手</span></div>
        <div class="demo-place"><b>末游</b><span>对手</span></div>
      `;
      host.appendChild(ranks);
      const quiz = document.createElement("div");
      quiz.className = "demo-quiz";
      step.options.forEach((option) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quiz-option";
        btn.dataset.quizValue = String(option.value);
        btn.innerHTML = `<span>${escapeHTML(option.text)}</span><small>选择</small>`;
        if (state.tutorialQuizAnswer === option.value) {
          btn.classList.add(option.value === step.answer ? "is-correct" : "is-wrong");
        }
        quiz.appendChild(btn);
      });
      host.appendChild(quiz);
      return;
    }
    if (step.stage === "ready") {
      const ready = document.createElement("div");
      ready.className = "tutorial-ready";
      ready.innerHTML = `
        <div class="ready-fan">
          <span class="ready-card r1">A<span>♠</span></span>
          <span class="ready-card r2">K<span>♥</span></span>
          <span class="ready-card r3">Q<span>♣</span></span>
          <span class="ready-card r4">J<span>♦</span></span>
          <span class="ready-card r5">王</span>
        </div>
        <p>对家为友 · 先出为胜</p>
      `;
      host.appendChild(ready);
    }
  }

  function renderTutorial() {
    if (!state.tutorialOpen) return;
    const step = TUTORIAL_STEPS[state.tutorialStep];
    if (!step) return;
    const kicker = $("#tutorial-kicker");
    const title = $("#tutorial-title");
    const body = $("#tutorial-body");
    const progress = $("#tutorial-progress-fill");
    const progressText = $("#tutorial-progress-text");
    const nextBtn = $("#tutorial-next-btn");
    const backBtn = $("#tutorial-back-btn");
    const dots = $("#tutorial-dots");
    const feedback = $("#tutorial-feedback");
    const stageHint = $("#tutorial-stage-hint");
    const solved = !!state.tutorialSolved[step.id];
    if (kicker) kicker.textContent = step.kicker;
    if (title) title.textContent = step.title;
    if (body) body.innerHTML = step.body;
    if (progress) progress.style.width = `${((state.tutorialStep + 1) / TUTORIAL_STEPS.length) * 100}%`;
    if (progressText) progressText.textContent = `${state.tutorialStep + 1} / ${TUTORIAL_STEPS.length}`;
    if (backBtn) backBtn.disabled = state.tutorialStep === 0;
    if (nextBtn) {
      nextBtn.textContent = state.tutorialStep === TUTORIAL_STEPS.length - 1 ? "开始实战" : "下一步";
      nextBtn.disabled = !!step.task && !solved;
    }
    if (dots) {
      dots.innerHTML = TUTORIAL_STEPS.map(
        (_, i) =>
          `<i class="${i === state.tutorialStep ? "is-active" : i < state.tutorialStep ? "is-done" : ""}"></i>`
      ).join("");
    }
    if (feedback) {
      feedback.textContent = solved ? "完成得很好，可以继续下一步。" : "";
      feedback.className = "tutorial-feedback";
    }
    if (stageHint) stageHint.innerHTML = `<b>提示</b> ${escapeHTML(step.hint)}`;
    renderTutorialStage(step);
  }

  function openTutorial() {
    closeAllOverlays();
    state.tutorialOpen = true;
    state.paused = true;
    state.tutorialStep = 0;
    state.tutorialSelection.clear();
    state.tutorialFocus = 0;
    state.tutorialQuizAnswer = null;
    state.tutorialSolved = {};
    const overlay = $("#tutorial-overlay");
    if (!overlay) return;
    overlay.hidden = false;
    renderTutorial();
    applyUiFocus();
  }

  function closeTutorial(silent) {
    state.tutorialOpen = false;
    state.paused = state.screen === "game" ? state.paused : false;
    const overlay = $("#tutorial-overlay");
    if (overlay) overlay.hidden = true;
    if (!silent) applyUiFocus();
  }

  function tutorialNext() {
    if (!state.tutorialOpen) return;
    const step = TUTORIAL_STEPS[state.tutorialStep];
    if (!step) return;
    if (step.task && !state.tutorialSolved[step.id]) {
      const feedback = $("#tutorial-feedback");
      if (feedback) {
        feedback.textContent = "先完成这上面的小练习，再继续。";
        feedback.className = "tutorial-feedback error";
      }
      return;
    }
    if (state.tutorialStep >= TUTORIAL_STEPS.length - 1) {
      closeTutorial(true);
      startGame(true);
      toast("已开启教练提示 · 不确定时按「提示」");
      return;
    }
    state.tutorialStep += 1;
    state.tutorialSelection.clear();
    state.tutorialFocus = 0;
    state.tutorialQuizAnswer = null;
    renderTutorial();
    applyUiFocus();
    Sound.select();
  }

  function tutorialBack() {
    if (!state.tutorialOpen || state.tutorialStep === 0) return;
    state.tutorialStep -= 1;
    state.tutorialSelection.clear();
    state.tutorialFocus = 0;
    state.tutorialQuizAnswer = null;
    renderTutorial();
    applyUiFocus();
    Sound.deselect();
  }

  function checkTutorialTask(step) {
    if (!step.task || step.task === "quiz") return;
    const cards = Array.from(state.tutorialSelection)
      .map((id) => {
        const all = [...TUTORIAL_CARDS[step.stage], ...TUTORIAL_CARDS.ranks];
        return all.find((spec) => tutorialCardFromSpec(spec).id === id);
      })
      .filter(Boolean)
      .map((spec) => tutorialCardFromSpec(spec));
    const required = step.need || 2;
    if (cards.length < required) return;
    if (cards.length > required) {
      setTutorialFeedback("牌数不对，再调整一下选择。", true);
      return;
    }
    const play = E.parsePlay(cards, 2, null);
    let ok = false;
    if (step.task === "pair") ok = !!play && play.type === "pair";
    if (step.task === "straight") {
      ok = !!play && play.type === "straight" && cards.some((card) => E.isWild(card, 2));
    }
    if (ok) {
      state.tutorialSolved[step.id] = true;
      setTutorialFeedback("很好，这就是合法牌型。", false);
      renderTutorial();
      Sound.select();
    } else {
      setTutorialFeedback(
        step.task === "pair" ? "这还不是对子：需要两张点数相同的牌。" : "这还不是顺子：需要五张连续牌，并且用上 ♥2。",
        true
      );
    }
  }

  function setTutorialFeedback(text, error) {
    const feedback = $("#tutorial-feedback");
    if (!feedback) return;
    feedback.textContent = text;
    feedback.className = `tutorial-feedback${error ? " error" : ""}`;
  }

  /* ============================ 手柄与焦点 ============================ */

  function isOverlayOpen(id) {
    const el = document.getElementById(id);
    return !!el && !el.hidden;
  }

  function activeScope() {
    if (state.tutorialOpen) return $("#tutorial-overlay");
    if (isOverlayOpen("confirm-overlay")) return $("#confirm-overlay");
    if (isOverlayOpen("settings-overlay")) return $("#settings-overlay");
    if (isOverlayOpen("pair-overlay")) return $("#pair-overlay");
    if (isOverlayOpen("history-overlay")) return $("#history-overlay");
    if (isOverlayOpen("wild-overlay")) return $("#wild-overlay");
    if (isOverlayOpen("match-overlay")) return $("#match-overlay");
    if (isOverlayOpen("settlement-overlay")) return $("#settlement-overlay");
    if (isOverlayOpen("tribute-overlay")) return $("#tribute-overlay");
    if (isOverlayOpen("help-overlay")) return $("#help-overlay");
    if (isOverlayOpen("openhands-overlay")) return $("#openhands-overlay");
    if (isOverlayOpen("rules-overlay")) return $("#rules-overlay");
    if (isOverlayOpen("menu-overlay")) return $("#menu-overlay");
    return state.screen === "game" ? $("#screen-game") : $("#screen-home");
  }

  function visibleFocusable(el) {
    if (!el || el.disabled) return false;
    if (el.closest("[hidden]")) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) !== 0;
  }

  function focusablesIn(scope) {
    if (!scope) return [];
    return $$("button, [role='button']", scope).filter(visibleFocusable);
  }

  function defaultFocus(scope) {
    if (!scope) return null;
    const byId = (id) => scope.querySelector(`#${id}`);
    if (scope.id === "screen-home") return byId("start-known-btn") || focusablesIn(scope)[0];
    if (scope.id === "menu-overlay") return byId("menu-resume-btn");
    if (scope.id === "rules-overlay") return byId("rules-got-it");
    if (scope.id === "openhands-overlay") return byId("openhands-close-btn");
    if (scope.id === "help-overlay") return byId("help-close-btn");
    if (scope.id === "settlement-overlay") return byId("result-continue-btn");
    if (scope.id === "match-overlay") return byId("match-again-btn");
    if (scope.id === "confirm-overlay") return byId("confirm-ok-btn");
    if (scope.id === "settings-overlay") return byId("settings-got-it");
    if (scope.id === "pair-overlay") return byId("pair-close-btn");
    if (scope.id === "history-overlay") return byId("history-got-it");
    if (scope.id === "wild-overlay") return byId("wild-confirm-btn");
    return focusablesIn(scope)[0];
  }

  function applyUiFocus() {
    $$(".is-controller-focus").forEach((el) => el.classList.remove("is-controller-focus"));
    if (!state.focusActive) return;
    const scope = activeScope();
    const list = focusablesIn(scope);
    if (!list.length) return;
    if (!state.uiFocus || !list.includes(state.uiFocus)) {
      state.uiFocus = defaultFocus(scope) || list[0];
    }
    if (state.uiFocus && visibleFocusable(state.uiFocus)) {
      state.uiFocus.classList.add("is-controller-focus");
    }
  }

  function moveUiFocus(direction) {
    state.focusActive = true;
    const scope = activeScope();
    const list = focusablesIn(scope);
    if (!list.length) return;
    if (!state.uiFocus || !list.includes(state.uiFocus)) {
      state.uiFocus = defaultFocus(scope) || list[0];
      applyUiFocus();
      return;
    }
    const currentRect = state.uiFocus.getBoundingClientRect();
    const cx = currentRect.left + currentRect.width / 2;
    const cy = currentRect.top + currentRect.height / 2;
    const vector = {
      left: [-1, 0],
      right: [1, 0],
      up: [0, -1],
      down: [0, 1],
    }[direction];
    if (!vector) return;
    let best = null;
    let bestScore = Infinity;
    for (const el of list) {
      if (el === state.uiFocus) continue;
      const rect = el.getBoundingClientRect();
      const ex = rect.left + rect.width / 2;
      const ey = rect.top + rect.height / 2;
      const dx = ex - cx;
      const dy = ey - cy;
      const primary = dx * vector[0] + dy * vector[1];
      if (primary <= 6) continue;
      const secondary = Math.abs(dx * vector[1] - dy * vector[0]);
      const score = primary + secondary * 0.45;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    if (!best) best = list[(list.indexOf(state.uiFocus) + 1) % list.length];
    state.uiFocus = best;
    applyUiFocus();
    try {
      best.scrollIntoView({ block: "nearest", inline: "nearest" });
    } catch (e) {}
  }

  function clickUiFocus() {
    state.focusActive = true;
    const scope = activeScope();
    const list = focusablesIn(scope);
    if (!state.uiFocus || !list.includes(state.uiFocus)) {
      state.uiFocus = defaultFocus(scope) || list[0];
    }
    if (state.uiFocus) {
      applyUiFocus();
      state.uiFocus.click();
    }
  }

  function moveHandFocus(direction) {
    if (!canHumanAct()) return;
    const player = state.game.players[state.viewSeat];
    if (!player.hand.length) return;
    const delta = direction === "left" || direction === "up" ? -1 : 1;
    state.focusIndex = (state.focusIndex + delta + player.hand.length) % player.hand.length;
    state.focusActive = true;
    syncHandSelectionClasses();
  }

  function handleTutorialAction(index, action) {
    state.focusActive = true;
    const step = TUTORIAL_STEPS[state.tutorialStep];
    if (!step) return;
    if (action === "menu") {
      closeTutorial();
      return;
    }
    if (action === "back") {
      if (state.tutorialSelection.size) {
        state.tutorialSelection.clear();
        renderTutorialStage(step);
        setTutorialFeedback("已清空选择。", false);
        return;
      }
      tutorialBack();
      return;
    }
    if (step.task === "quiz") {
      if (["left", "right", "up", "down"].includes(action)) {
        if (!state.uiFocus || !state.uiFocus.closest("#tutorial-demo")) {
          state.uiFocus = $("#tutorial-demo .quiz-option");
        }
        moveUiFocus(action);
        return;
      }
      if (action === "confirm") {
        const options = $$("#tutorial-demo .quiz-option");
        const target =
          state.uiFocus && options.includes(state.uiFocus)
            ? state.uiFocus
            : options[0];
        if (target) target.click();
        return;
      }
      if (action === "play") {
        if (state.tutorialSolved[step.id]) tutorialNext();
        else {
          const target = $("#tutorial-demo .quiz-option");
          if (target) target.click();
        }
        return;
      }
      return;
    }
    if (step.task) {
      if (["left", "right", "up", "down"].includes(action)) {
        const cards = $$("#tutorial-demo .playing-card");
        if (!cards.length) return;
        const delta = action === "left" || action === "up" ? -1 : 1;
        state.tutorialFocus = (state.tutorialFocus + delta + cards.length) % cards.length;
        cards.forEach((card, i) => card.classList.toggle("is-focus", i === state.tutorialFocus));
        return;
      }
      if (action === "confirm") {
        if (state.tutorialSolved[step.id]) {
          tutorialNext();
          return;
        }
        const cards = $$("#tutorial-demo .playing-card");
        const target = cards[state.tutorialFocus];
        if (target) target.click();
        return;
      }
      if (action === "play") {
        if (state.tutorialSolved[step.id]) tutorialNext();
        else setTutorialFeedback("先按 A 选出正确的牌，再继续。", true);
        return;
      }
      return;
    }
    if (action === "confirm" || action === "play") tutorialNext();
  }

  function handleTributeAction(index, action) {
    const game = state.game;
    if (!game || !game.tribute || !game.tribute.pendingReturn) return;
    const recipient = game.tribute.pendingReturn.recipient;
    const hand = game.players[recipient].hand;
    if (["left", "right", "up", "down"].includes(action)) {
      const eligibleIndices = hand
        .map((card, i) => (returnCardEligible(card) ? i : -1))
        .filter((i) => i >= 0);
      if (!eligibleIndices.length) return;
      let pos = eligibleIndices.findIndex(
        (i) => hand[i].id === state.tributeSelection
      );
      if (pos < 0) pos = 0;
      else {
        const delta = action === "left" || action === "up" ? -1 : 1;
        pos = (pos + delta + eligibleIndices.length) % eligibleIndices.length;
      }
      const id = hand[eligibleIndices[pos]].id;
      selectTributeCard(id);
      return;
    }
    if (action === "confirm") {
      if (state.tributeSelection) {
        confirmTribute();
        return;
      }
      const first = hand.find((card) => returnCardEligible(card));
      if (first) selectTributeCard(first.id);
      return;
    }
    if (action === "play") {
      confirmTribute();
    }
  }

  function handleControllerAction(index, action) {
    if (!action) return;
    state.focusActive = true;
    setInputMode("controller");
    if (state.tutorialOpen) {
      handleTutorialAction(index, action);
      return;
    }
    if (isOverlayOpen("confirm-overlay")) {
      if (action === "confirm" || action === "play") closeConfirm(true);
      else if (action === "back" || action === "menu") closeConfirm(false);
      else if (["left", "right", "up", "down"].includes(action)) moveUiFocus(action);
      return;
    }
    if (isOverlayOpen("pair-overlay")) {
      if (action === "back" || action === "menu") closePairDialog();
      else if (["left", "right", "up", "down"].includes(action)) moveUiFocus(action);
      else if (action === "confirm" || action === "play") clickUiFocus();
      return;
    }
    if (isOverlayOpen("settings-overlay")) {
      if (action === "back" || action === "menu") closeSettings();
      else if (["left", "right", "up", "down"].includes(action)) moveUiFocus(action);
      else if (action === "confirm" || action === "play") clickUiFocus();
      return;
    }
    if (isOverlayOpen("history-overlay")) {
      if (["back", "menu", "confirm", "play"].includes(action)) closeHistory();
      return;
    }
    if (isOverlayOpen("wild-overlay")) {
      if (["back", "menu", "confirm", "play"].includes(action)) closeWildHelp();
      return;
    }
    if (isOverlayOpen("rules-overlay")) {
      if (["back", "menu", "confirm", "play"].includes(action)) closeRules();
      return;
    }
    if (isOverlayOpen("openhands-overlay")) {
      if (["back", "menu", "confirm", "play"].includes(action)) closeOpenHands();
      return;
    }
    if (isOverlayOpen("help-overlay")) {
      if (["back", "menu", "confirm", "play"].includes(action)) closeHelp();
      return;
    }
    if (isOverlayOpen("menu-overlay")) {
      if (action === "menu" || action === "back") closeMenu();
      else if (["left", "right", "up", "down"].includes(action)) moveUiFocus(action);
      else if (action === "confirm" || action === "play") clickUiFocus();
      return;
    }
    if (isOverlayOpen("settlement-overlay")) {
      if (action === "confirm" || action === "play") continueAfterResult();
      return;
    }
    if (isOverlayOpen("match-overlay")) {
      if (action === "confirm" || action === "play") restartMatch();
      else if (action === "back" || action === "menu") goHome();
      return;
    }
    if (isOverlayOpen("tribute-overlay")) {
      handleTributeAction(index, action);
      return;
    }
    if (state.screen === "home") {
      if (action === "menu") {
        openRules();
        return;
      }
      if (action === "play") {
        openTutorial();
        return;
      }
      if (["left", "right", "up", "down"].includes(action)) {
        moveUiFocus(action);
        return;
      }
      if (action === "confirm") clickUiFocus();
      return;
    }
    if (state.screen !== "game" || !state.game) return;
    if (action === "menu") {
      openMenu();
      return;
    }
    if (state.game.phase !== "playing") return;
    const activeSeat = state.game.turn;
    if (activeSeat == null) return;
    const player = state.game.players[activeSeat];
    if (!player || !player.isHuman) return;
    if (state.viewSeat !== activeSeat) state.viewSeat = activeSeat;
    const soloHuman = state.humanSeats.length === 1;
    if (
      !soloHuman &&
      player.controllerSlot != null &&
      index != null &&
      player.controllerSlot !== index
    ) {
      return;
    }
    if (["left", "right", "up", "down"].includes(action)) {
      moveHandFocus(action);
      return;
    }
    if (action === "confirm") {
      const hand = player.hand;
      const card = hand[state.focusIndex];
      if (card) toggleCard(card.id);
      return;
    }
    if (action === "play") {
      playSelected();
      return;
    }
    if (action === "back") {
      if (state.selected.size) clearSelection();
      else passTurn();
      return;
    }
    if (action === "hint") {
      requestHint();
      return;
    }
    if (action === "clear") {
      clearSelection();
    }
  }

  window.GDControllerBridge = {
    receive(payload) {
      let data = payload;
      if (typeof payload === "string") {
        try {
          data = JSON.parse(payload);
        } catch (e) {
          return;
        }
      }
      if (!data || !data.type) return;
      state.nativeBridge = true;
      if (data.type === "controllers" || data.type === "hello") {
        updateControllers(data.controllers || []);
      } else if (data.type === "action") {
        handleControllerAction(data.index, data.action);
      } else if (data.type === "server") {
        // App 外壳回话：内置服务器开好了（或者没开成）
        if (Online.serverWaiter) Online.serverWaiter(data);
      }
    },
    setControllers(controllers) {
      state.nativeBridge = true;
      updateControllers(controllers || []);
    },
    action(index, action) {
      state.nativeBridge = true;
      handleControllerAction(index, action);
    },
  };

  /* ---------- 浏览器 Gamepad API 回退 ---------- */

  const gamepadState = {
    connected: [],
    prevButtons: new Map(),
    nav: new Map(),
  };

  function readGamepads() {
    if (state.nativeBridge) return [];
    if (!navigator.getGamepads) return [];
    const pads = [];
    let list = [];
    try {
      list = Array.from(navigator.getGamepads() || []);
    } catch (e) {
      return [];
    }
    for (const pad of list) {
      if (pad && pad.connected) pads.push(pad);
    }
    return pads;
  }

  function refreshBrowserControllers(pads) {
    const signature = pads.map((p) => `${p.index}:${p.id}`).join("|");
    if (signature === gamepadState.signature) return;
    gamepadState.signature = signature;
    updateControllers(
      pads.map((pad) => ({
        index: pad.index,
        name: pad.id,
        id: pad.id,
        short: shortControllerName(pad.id, pad.index),
      }))
    );
  }

  function gamepadBindings(pad) {
    const id = String(pad.id || "");
    const leftJoyCon = /joy-con\s*\(l\)|joy-con l/i.test(id);
    if (leftJoyCon) {
      return {
        confirm: [4],
        play: [5],
        back: [6],
        hint: [7],
        menu: [8],
      };
    }
    return {
      confirm: [0],
      back: [1],
      play: [2],
      hint: [3],
      menu: [9],
    };
  }

  function pollGamepads(now) {
    const pads = readGamepads();
    if (pads.length || gamepadState.connected.length) {
      refreshBrowserControllers(pads);
      gamepadState.connected = pads;
    }
    for (const pad of pads) {
      const bindings = gamepadBindings(pad);
      for (const action of Object.keys(bindings)) {
        const pressed = bindings[action].some((i) => pad.buttons[i] && pad.buttons[i].pressed);
        const key = `${pad.index}:${action}`;
        const was = !!gamepadState.prevButtons.get(key);
        if (pressed && !was) handleControllerAction(pad.index, action);
        gamepadState.prevButtons.set(key, pressed);
      }
      const dpad = [
        ["up", 12],
        ["down", 13],
        ["left", 14],
        ["right", 15],
      ];
      for (const [action, index] of dpad) {
        const pressed = pad.buttons[index] && pad.buttons[index].pressed;
        const key = `${pad.index}:${action}`;
        const was = !!gamepadState.prevButtons.get(key);
        if (pressed && !was) handleControllerAction(pad.index, action);
        gamepadState.prevButtons.set(key, pressed);
      }
      // 摇杆导航：首次 300ms，之后 120ms 连发
      const ax = pad.axes[0] || 0;
      const ay = pad.axes[1] || 0;
      const dead = 0.62;
      let direction = null;
      if (Math.abs(ax) > dead || Math.abs(ay) > dead) {
        if (Math.abs(ax) > Math.abs(ay)) direction = ax < 0 ? "left" : "right";
        else direction = ay < 0 ? "up" : "down";
      }
      const navKey = `${pad.index}:stick`;
      const nav = gamepadState.nav.get(navKey) || { dir: null, next: 0 };
      if (direction) {
        if (nav.dir !== direction || now >= nav.next) {
          handleControllerAction(pad.index, direction);
          nav.dir = direction;
          nav.next = now + (nav.dir === direction ? 120 : 300);
        }
      } else {
        nav.dir = null;
        nav.next = 0;
      }
      gamepadState.nav.set(navKey, nav);
    }
    requestAnimationFrame(pollGamepads);
  }

  /* ============================ 键盘 ============================ */

  function onKeyDown(event) {
    // 在输入框里打字时，不响应快捷键
    if (event.target && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
    const key = event.key;
    if (key !== "Control" && key !== "Shift" && key !== "Alt" && key !== "Meta") {
      setInputMode("keyboard");
    }
    if (state.tutorialOpen) {
      if (key === "Escape") {
        closeTutorial();
        return;
      }
      if (key === "ArrowLeft") {
        tutorialBack();
        event.preventDefault();
        return;
      }
      if (key === "ArrowRight" || key === "Enter") {
        if ($("#tutorial-next-btn") && !$("#tutorial-next-btn").disabled) tutorialNext();
        event.preventDefault();
      }
      return;
    }
    if (isOverlayOpen("match-overlay")) {
      if (key === "Enter" || key === " ") {
        restartMatch();
        event.preventDefault();
      } else if (key === "Escape") {
        goHome();
      }
      return;
    }
    if (isOverlayOpen("settlement-overlay")) {
      if (key === "Enter" || key === " ") {
        continueAfterResult();
        event.preventDefault();
      }
      return;
    }
    if (isOverlayOpen("confirm-overlay")) {
      if (key === "Enter") {
        closeConfirm(true);
        event.preventDefault();
      } else if (key === "Escape") {
        closeConfirm(false);
        event.preventDefault();
      }
      return;
    }
    if (isOverlayOpen("pair-overlay")) {
      if (key === "Escape") closePairDialog();
      else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) {
        moveUiFocus(key.replace("Arrow", "").toLowerCase());
        event.preventDefault();
      } else if (key === "Enter" || key === " ") {
        clickUiFocus();
        event.preventDefault();
      }
      return;
    }
    if (isOverlayOpen("settings-overlay")) {
      if (key === "Escape") closeSettings();
      else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) {
        moveUiFocus(key.replace("Arrow", "").toLowerCase());
        event.preventDefault();
      } else if (key === "Enter" || key === " ") {
        clickUiFocus();
        event.preventDefault();
      }
      return;
    }
    if (isOverlayOpen("history-overlay")) {
      if (key === "Escape" || key === "j") closeHistory();
      return;
    }
    if (isOverlayOpen("wild-overlay")) {
      if (key === "Escape" || key === "Enter" || key === " ") closeWildHelp();
      return;
    }
    if (isOverlayOpen("tribute-overlay")) {
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) {
        handleTributeAction(0, key.replace("Arrow", "").toLowerCase());
        event.preventDefault();
      } else if (key === "Enter") {
        handleTributeAction(0, "confirm");
        event.preventDefault();
      }
      return;
    }
    if (isOverlayOpen("menu-overlay")) {
      if (key === "Escape" || key === "m") closeMenu();
      else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) {
        moveUiFocus(key.replace("Arrow", "").toLowerCase());
        event.preventDefault();
      } else if (key === "Enter" || key === " ") {
        clickUiFocus();
        event.preventDefault();
      }
      return;
    }
    if (isOverlayOpen("rules-overlay")) {
      if (key === "Escape" || key === "r") closeRules();
      return;
    }
    if (isOverlayOpen("openhands-overlay")) {
      if (key === "Escape" || key === "m") closeOpenHands();
      return;
    }
    if (isOverlayOpen("help-overlay")) {
      if (key === "Escape") closeHelp();
      return;
    }
    if (state.screen === "home") {
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) {
        moveUiFocus(key.replace("Arrow", "").toLowerCase());
        event.preventDefault();
      } else if (key === "Enter") {
        clickUiFocus();
      } else if (key === "r") {
        openRules();
      }
      return;
    }
    if (state.screen !== "game" || !state.game) return;
    if (key === "Escape") {
      if (state.selected.size) clearSelection();
      else if (isOverlayOpen("menu-overlay")) closeMenu();
      return;
    }
    if (key === "r") {
      openRules();
      return;
    }
    if (key === "s") {
      toggleSortMode();
      return;
    }
    if (key === "f") {
      showStraightFlush();
      return;
    }
    if (key === "j") {
      openHistory();
      return;
    }
    if (key === "?") {
      openWildHelp();
      return;
    }
    if (key === "h" && canHumanAct()) {
      requestHint();
      return;
    }
    if (!canHumanAct()) return;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) {
      moveHandFocus(key.replace("Arrow", "").toLowerCase());
      event.preventDefault();
      return;
    }
    if (key === " " || key === "Enter" && event.shiftKey) {
      const card = state.game.players[state.viewSeat].hand[state.focusIndex];
      if (card) toggleCard(card.id);
      event.preventDefault();
      return;
    }
    if (key === "Enter") {
      playSelected();
      event.preventDefault();
      return;
    }
    if (key === "p" || key === "Backspace") {
      passTurn();
      event.preventDefault();
      return;
    }
    if (key === "c") clearSelection();
  }

  /* ============================ 初始化 ============================ */

  function bindEvents() {
    $("#start-known-btn")?.addEventListener("click", () => {
      Sound.ensure();
      Sound.select();
      startGame(false);
    });
    $("#start-tutorial-btn")?.addEventListener("click", () => {
      Sound.ensure();
      Sound.select();
      openTutorial();
    });
    $("#difficulty-seg")?.addEventListener("click", (event) => {
      const btn = event.target.closest("button[data-difficulty]");
      if (!btn) return;
      state.difficulty = btn.dataset.difficulty;
      state.settings.difficulty = state.difficulty;
      saveStoredSettings();
      syncSettingsUI();
      Sound.select();
    });
    $("#home-rules-btn")?.addEventListener("click", openRules);
    $("#home-settings-btn")?.addEventListener("click", openSettings);
    $("#home-sound-btn")?.addEventListener("click", toggleSound);
    $("#home-controller-chips")?.addEventListener("click", openPairDialog);
    $("#home-pair-btn")?.addEventListener("click", openPairDialog);
    $("#home-avatar-btn")?.addEventListener("click", openSettings);
    $("#resume-btn")?.addEventListener("click", () => {
      Sound.ensure();
      Sound.select();
      resumeSavedGame();
    });
    $("#resume-discard-btn")?.addEventListener("click", () => {
      requestConfirm({
        title: "放弃上次存档？",
        message: "这段牌局记录会被删除，无法恢复。",
        confirmText: "放弃存档",
        danger: true,
        onConfirm: () => {
          clearSavedGame();
          toast("已放弃上次存档");
        },
      });
    });

    $("#game-history-btn")?.addEventListener("click", openHistory);
    $("#sort-btn")?.addEventListener("click", toggleSortMode);
    $("#flush-btn")?.addEventListener("click", showStraightFlush);

    $("#game-rules-btn")?.addEventListener("click", openRules);
    $("#game-menu-btn")?.addEventListener("click", openMenu);
    // 展开“连接情况明细”时把它滚到眼前（菜单卡片放不下的话，卡片里面可以滚动）
    $("#menu-net-log")?.addEventListener("toggle", (event) => {
      if (!event.target.open) return;
      requestAnimationFrame(() => event.target.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    });

    let handDrag = null;
    const adjustHandDrag = (cardId, shouldSelect) => {
      if (!canHumanAct()) return false;
      const player = state.game.players[state.viewSeat];
      const index = player.hand.findIndex((card) => card.id === cardId);
      if (index < 0) return false;
      const has = state.selected.has(cardId);
      if (has === shouldSelect) return false;
      if (shouldSelect) {
        state.selected.add(cardId);
        Sound.select();
      } else {
        state.selected.delete(cardId);
        Sound.deselect();
      }
      state.hintIds.clear();
      state.focusIndex = index;
      syncHandSelectionClasses();
      layoutHand();
      syncActions();
      return true;
    };
    $("#big-hand")?.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const card = event.target.closest(".playing-card");
      if (!card) return;
      if (!canHumanAct()) {
        if (state.game && state.game.phase === "playing") toast("还没轮到你出牌");
        return;
      }
      event.preventDefault();
      handDrag = {
        pointerId: event.pointerId,
        mode: !state.selected.has(card.dataset.id),
        visited: new Set([card.dataset.id]),
        startX: event.clientX,
        startY: event.clientY,
      };
      adjustHandDrag(card.dataset.id, handDrag.mode);
      try {
        $("#big-hand").setPointerCapture(event.pointerId);
      } catch (e) {}
    });
    window.addEventListener("pointermove", (event) => {
      if (!handDrag || event.pointerId !== handDrag.pointerId) return;
      // 鼠标键其实已经松开、只是没收到抬起事件：别再继续拖着选牌 / 取消选牌
      if (event.buttons === 0) {
        handDrag = null;
        return;
      }
      if (Math.hypot(event.clientX - handDrag.startX, event.clientY - handDrag.startY) > 3) {
        event.preventDefault();
      }
      const target = document.elementFromPoint(event.clientX, event.clientY);
      const card = target && target.closest("#big-hand .playing-card");
      if (!card) return;
      const id = card.dataset.id;
      if (handDrag.visited.has(id)) return;
      handDrag.visited.add(id);
      adjustHandDrag(id, handDrag.mode);
    });
    const endHandDrag = (event) => {
      if (!handDrag || event.pointerId !== handDrag.pointerId) return;
      handDrag = null;
    };
    window.addEventListener("pointerup", endHandDrag);
    window.addEventListener("pointercancel", endHandDrag);
    $("#hint-btn")?.addEventListener("click", requestHint);
    $("#clear-btn")?.addEventListener("click", () => clearSelection());
    $("#pass-btn")?.addEventListener("click", passTurn);
    $("#play-btn")?.addEventListener("click", playSelected);

    $("#tribute-hand")?.addEventListener("click", (event) => {
      const card = event.target.closest(".playing-card");
      if (!card || !card.dataset.tributeId) return;
      selectTributeCard(card.dataset.tributeId);
    });
    $("#tribute-confirm-btn")?.addEventListener("click", confirmTribute);
    // 进贡表演：点一下或按任意键跳过
    $("#tribute-show")?.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      skipTributeShow();
    });
    document.addEventListener(
      "keydown",
      (event) => {
        if (!state.tributeShow) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        skipTributeShow();
      },
      true
    );

    $("#result-continue-btn")?.addEventListener("click", continueAfterResult);
    $("#match-again-btn")?.addEventListener("click", restartMatch);
    $("#match-home-btn")?.addEventListener("click", goHome);

    $("#menu-resume-btn")?.addEventListener("click", closeMenu);
    $("#menu-history-btn")?.addEventListener("click", openHistory);
    $("#menu-settings-btn")?.addEventListener("click", openSettings);
    $("#menu-rules-btn")?.addEventListener("click", openRules);
    $("#menu-sound-btn")?.addEventListener("click", () => {
      toggleSound();
      openMenu();
    });
    $("#menu-help-btn")?.addEventListener("click", openHelp);
    $("#menu-pair-btn")?.addEventListener("click", () => {
      $("#menu-overlay").hidden = true;
      openPairDialog();
    });
    $("#help-pair-btn")?.addEventListener("click", () => {
      closeHelp();
      openPairDialog();
    });
    $("#pair-help-btn")?.addEventListener("click", () => {
      closePairDialog();
      openHelp();
    });
    $("#pair-close-btn")?.addEventListener("click", closePairDialog);
    $("#pair-close-x")?.addEventListener("click", closePairDialog);
    $("#pair-rescan-btn")?.addEventListener("click", rescanControllers);
    $("#pair-open-bt")?.addEventListener("click", openBluetoothSettings);
    $("#pair-overlay")?.addEventListener("click", (event) => {
      if (event.target === $("#pair-overlay")) closePairDialog();
    });
    // 牌桌上点自己的头像就能换
    $("#seat-south")?.addEventListener("click", (event) => {
      if (event.target.closest(".avatar")) openSettings();
    });
    $("#menu-restart-btn")?.addEventListener("click", () => {
      requestConfirm({
        title: "重新开一局？",
        message: "当前牌局会被新牌局替换，自动存档也会更新。",
        confirmText: "重新开局",
        danger: true,
        onConfirm: () => {
          $("#menu-overlay").hidden = true;
          state.paused = false;
          startGame(state.beginner);
          toast("已重新开局");
        },
      });
    });
    $("#menu-home-btn")?.addEventListener("click", () => {
      if (Online.inGame) {
        $("#menu-overlay").hidden = true;
        requestConfirm({
          title: "离开牌桌？",
          message: "离开以后，这一场由电脑替你打。想回来的时候重新进这个房间就行。",
          confirmText: "离开",
          danger: true,
          onConfirm: () => goHome(),
        });
        return;
      }
      saveGame();
      goHome();
      const info = state.resumeInfo;
      toast(info ? "已保存，可在首页继续" : "已返回首页");
    });

    $("#settings-body")?.addEventListener("click", (event) => {
      const avatar = event.target.closest("button[data-avatar]");
      if (avatar) {
        chooseAvatar(Number(avatar.dataset.avatar));
        return;
      }
      const choice = event.target.closest("button[data-value]");
      if (choice) {
        const group = choice.closest("[data-setting]");
        if (group) applySettingChoice(group.dataset.setting, choice.dataset.value);
        return;
      }
      const toggle = event.target.closest("[data-setting-toggle]");
      if (toggle) toggleSetting(toggle.dataset.settingToggle);
    });
    $("#settings-close-btn")?.addEventListener("click", closeSettings);
    $("#settings-got-it")?.addEventListener("click", closeSettings);
    $("#settings-reset-btn")?.addEventListener("click", resetSettings);
    $("#settings-overlay")?.addEventListener("click", (event) => {
      if (event.target === $("#settings-overlay")) closeSettings();
    });
    $("#history-close-btn")?.addEventListener("click", closeHistory);
    $("#history-got-it")?.addEventListener("click", closeHistory);
    $("#history-overlay")?.addEventListener("click", (event) => {
      if (event.target === $("#history-overlay")) closeHistory();
    });
    $("#wild-close-btn")?.addEventListener("click", closeWildHelp);
    $("#wild-confirm-btn")?.addEventListener("click", closeWildHelp);
    $("#wild-overlay")?.addEventListener("click", (event) => {
      if (event.target === $("#wild-overlay")) closeWildHelp();
    });
    $("#confirm-ok-btn")?.addEventListener("click", () => closeConfirm(true));
    $("#confirm-cancel-btn")?.addEventListener("click", () => closeConfirm(false));
    $("#confirm-overlay")?.addEventListener("click", (event) => {
      if (event.target === $("#confirm-overlay")) closeConfirm(false);
    });

    $("#rules-close-btn")?.addEventListener("click", closeRules);
    $("#rules-got-it")?.addEventListener("click", closeRules);
    $("#rules-overlay")?.addEventListener("click", (event) => {
      if (event.target === $("#rules-overlay")) closeRules();
    });
    $("#rules-body")?.addEventListener("click", (event) => {
      const toggle = event.target.closest(".rule-toggle");
      if (!toggle) return;
      const section = toggle.closest(".rule-section");
      const wasOpen = section.classList.contains("is-open");
      $$(".rule-section", $("#rules-body")).forEach((s) => s.classList.remove("is-open"));
      if (!wasOpen) section.classList.add("is-open");
      Sound.select();
    });

    $("#openhands-close-btn")?.addEventListener("click", closeOpenHands);
    $("#openhands-overlay")?.addEventListener("click", (event) => {
      if (event.target === $("#openhands-overlay")) closeOpenHands();
    });
    $("#help-close-btn")?.addEventListener("click", closeHelp);
    $("#help-overlay")?.addEventListener("click", (event) => {
      if (event.target === $("#help-overlay")) closeHelp();
    });

    $("#tutorial-close-btn")?.addEventListener("click", () => closeTutorial());
    $("#tutorial-back-btn")?.addEventListener("click", tutorialBack);
    $("#tutorial-next-btn")?.addEventListener("click", tutorialNext);
    $("#tutorial-demo")?.addEventListener("click", (event) => {
      const step = TUTORIAL_STEPS[state.tutorialStep];
      if (!step) return;
      const option = event.target.closest(".quiz-option");
      if (option) {
        handleTutorialQuizClick(Number(option.dataset.quizValue));
        return;
      }
      const card = event.target.closest(".playing-card");
      if (!card) return;
      handleTutorialCardClick(card.dataset.id);
    });

    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", () => {
      layoutHand();
      relayoutTrick();
      applyUiFocus();
    });
    document.addEventListener(
      "pointerdown",
      () => {
        setInputMode("pointer");
        state.focusActive = false;
        $$(".is-controller-focus").forEach((el) => el.classList.remove("is-controller-focus"));
      },
      true
    );
    window.addEventListener("gamepadconnected", () => {
      setTimeout(() => refreshBrowserControllers(readGamepads()), 80);
    });
    window.addEventListener("gamepaddisconnected", () => {
      setTimeout(() => refreshBrowserControllers(readGamepads()), 80);
    });
  }

  function toggleSound() {
    state.sound = !state.sound;
    state.settings.sound = state.sound;
    saveStoredSettings();
    updateSoundButtons();
    if (state.sound) {
      Sound.ensure();
      Sound.select();
    }
  }

  function handleTutorialCardClick(cardId) {
    const step = TUTORIAL_STEPS[state.tutorialStep];
    if (!step || !step.task || step.task === "quiz") return;
    if (state.tutorialSolved[step.id]) return;
    if (state.tutorialSelection.has(cardId)) {
      state.tutorialSelection.delete(cardId);
      Sound.deselect();
    } else {
      state.tutorialSelection.add(cardId);
      Sound.select();
    }
    $$("#tutorial-demo .playing-card").forEach((el) => {
      el.classList.toggle("is-selected", state.tutorialSelection.has(el.dataset.id));
    });
    checkTutorialTask(step);
  }

  function handleTutorialQuizClick(value) {
    const step = TUTORIAL_STEPS[state.tutorialStep];
    if (!step || step.task !== "quiz" || state.tutorialSolved[step.id]) return;
    if (value === step.answer) {
      state.tutorialQuizAnswer = value;
      state.tutorialSolved[step.id] = true;
      Sound.select();
      renderTutorial();
      setTutorialFeedback(step.feedbackCorrect || "回答正确。", false);
    } else {
      state.tutorialQuizAnswer = value;
      Sound.error();
      $$("#tutorial-demo .quiz-option").forEach((btn) => {
        btn.classList.toggle("is-wrong", Number(btn.dataset.quizValue) === value);
      });
      setTutorialFeedback(step.feedbackWrong || "再试一次。", true);
    }
  }

  // 轻量调试入口：便于自动化测试还贡、结算等低频流程。
  /* ============================ 联机 ============================ */
  // 联机时牌局在服务器上（table.js），这里只做三件事：
  // 把自己的操作发出去；把服务器推来的数据画到牌桌上；在大厅里入座、开局。
  // 不管坐在哪个位置，都把自己当成“南家”，牌桌的代码因此不用改。

  const Online = {
    net: null, // 连接
    base: "",
    view: null, // 最近一次收到的数据
    roomInfo: null, // 还没入座时拿到的房间公开信息
    inGame: false, // 已经坐在牌桌里，服务器在发牌局数据
    lastSeq: 0, // 已经播过声音的出牌序号
    readyAt: 0, // 准备好以后，等到什么时候自动开始
    readyTimer: null,
    server: null, // App 内置服务器的信息
    serverWaiter: null,
    joinAvatar: 0,
    joinVoice: null, // 还没入座时选好的声音（入座以后以座位上的为准）
    joining: false,
    netArchive: null, // 重新入座之前的连接记录
    netDrops: 0, // 重新入座之前断过几次
    netWorst: null, // 重新入座之前断得最久的那一次

    /**
     * 把自己的操作发给服务器。seq 是这一步在牌局里的序号：
     * 服务器把同一步回传过来时，就不再播一遍声音。
     */
    send(action, seq) {
      const net = this.net;
      if (!net) return;
      if (Number.isInteger(seq)) this.lastSeq = Math.max(Number.isFinite(this.lastSeq) ? this.lastSeq : 0, seq);
      net.act(action).then((result) => {
        if (result.ok || this.net !== net) return;
        toast(result.error || "服务器没有接受这个操作", true);
        net.refresh(); // 以服务器为准，重新拿一次数据
      });
    },
  };

  function hasNativeShell() {
    return !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.guandan);
  }

  /* ---------- 打牌时屏幕别自己关 ---------- */
  // 手机放下一会儿屏幕就会锁定，页面被系统暂停：自己点不了，别人看到的就是“掉线”。
  // 牌局进行中请求屏幕常亮。浏览器只认用户自己的点按（苹果手机尤其如此），
  // 所以每次点按都顺手申请一下；已经常亮就什么都不做。老浏览器不支持，大厅里会提醒去改设置。
  let wakeLock = null;
  const CAN_KEEP_AWAKE = !!(navigator.wakeLock && typeof navigator.wakeLock.request === "function");
  async function keepScreenOn() {
    if (!CAN_KEEP_AWAKE || document.visibilityState !== "visible") return;
    if (wakeLock && !wakeLock.released) return;
    try {
      const lock = await navigator.wakeLock.request("screen");
      wakeLock = lock;
      lock.addEventListener("release", () => {
        if (wakeLock === lock) wakeLock = null;
      });
    } catch (e) {
      wakeLock = null;
    }
  }
  function letScreenSleep() {
    if (wakeLock && !wakeLock.released) wakeLock.release().catch(() => {});
    wakeLock = null;
  }

  /* ---------- 手机全屏 ---------- */
  // 只有手机、平板才显示“全屏”按键（电脑窗口本来就由用户自己控制）
  const IS_PHONE = (() => {
    if (hasNativeShell()) return false;
    const ua = navigator.userAgent || "";
    const touch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
    return touch && /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  })();

  /** 已经是“添加到主屏幕”以后的样子：没有浏览器的地址栏。 */
  function isStandalone() {
    return (
      (window.navigator && window.navigator.standalone === true) ||
      (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches)
    );
  }

  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  /**
   * 点“全屏”：能全屏的浏览器（安卓）就进全屏并锁成横屏；
   * 苹果手机不让网页全屏，改教用户“添加到主屏幕”。
   */
  async function toggleFullscreen() {
    const doc = document;
    if (isFullscreen()) {
      try {
        await (doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen());
      } catch (e) {}
      return;
    }
    const root = doc.documentElement;
    const request = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!request || doc.fullscreenEnabled === false) {
      openInstallGuide();
      return;
    }
    try {
      await request.call(root, { navigationUI: "hide" });
      // 安卓：进了全屏才能锁方向
      if (window.screen && screen.orientation && typeof screen.orientation.lock === "function") {
        try {
          await screen.orientation.lock("landscape");
        } catch (e) {}
      }
    } catch (e) {
      openInstallGuide();
    }
  }

  function syncFullscreenButtons() {
    const label = $("#menu-fullscreen-label");
    if (label) label.textContent = isFullscreen() ? "退出全屏" : "全屏";
  }

  /** 苹果手机（或者不支持全屏的浏览器）：三步图示。 */
  function openInstallGuide() {
    const overlay = $("#install-overlay");
    if (!overlay) return;
    const ua = navigator.userAgent || "";
    const iPhone = /iPhone|iPod/i.test(ua);
    const wechat = /MicroMessenger/i.test(ua);
    const sub = $("#install-sub");
    const note = $("#install-note");
    if (iPhone) {
      sub.textContent = isStandalone()
        ? "你已经是全屏模式了：没有地址栏，也没有标签栏。"
        : "苹果手机不让网页自己全屏。把游戏添加到主屏幕，从桌面打开就没有地址栏和标签栏了。";
      note.textContent = wechat
        ? "现在是在微信里打开的：先点右上角「···」，选「在 Safari 中打开」，再做上面三步。"
        : "画面没有横过来？把手机横着拿。还不转的话，是手机开着「竖排方向锁定」，到控制中心关掉它。";
    } else {
      sub.textContent = "这个浏览器不支持网页全屏。换 Chrome 或手机自带的浏览器打开这个网址，再点「全屏」就行。";
      note.textContent = wechat
        ? "在微信里：点右上角「···」，选「在浏览器中打开」。"
        : "也可以点浏览器菜单里的「添加到主屏幕」，从桌面打开。";
    }
    overlay.hidden = false;
    applyUiFocus();
  }

  function closeInstallGuide() {
    const overlay = $("#install-overlay");
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    syncPauseAfterOverlayClose();
    applyUiFocus();
  }

  /** 请 App 外壳把内置服务器开起来，等它回话。 */
  function requestNativeServer() {
    return new Promise((resolve) => {
      const settle = (info) => {
        Online.serverWaiter = null;
        clearTimeout(timer);
        resolve(info && info.ok ? info : { ok: false, error: (info && info.error) || "内置服务器没有回应" });
      };
      const timer = setTimeout(() => settle({ ok: false, error: "内置服务器启动超时" }), 15000);
      Online.serverWaiter = settle;
      if (!postNative({ type: "server-start" })) settle({ ok: false, error: "没有 App 外壳" });
    });
  }

  /** 首页点“联机对局”。knownRoom 是已经问到的房间信息，有了就不用再问一次。 */
  async function openOnline(knownRoom) {
    if (!NET) {
      toast("这个版本里没有联机功能", true);
      return;
    }
    closeAllOverlays();
    closeTutorial(true);
    if (hasNativeShell()) {
      Online.server = null;
      showScreen("lobby");
      Online.roomInfo = null;
      Online.view = null;
      renderLobby(null);
      const info = await requestNativeServer();
      if (!info.ok) {
        toast(info.error, true);
        openJoinDialog();
        return;
      }
      Online.server = info;
      startOnline(`http://127.0.0.1:${info.port}`);
      return;
    }
    if (/^https?:$/.test(window.location.protocol)) {
      // 这个网页就是服务器发出来的：网址本身就是房间
      startOnline(window.location.origin, knownRoom);
      return;
    }
    openJoinDialog();
  }

  function openJoinDialog() {
    const overlay = $("#join-overlay");
    if (!overlay) return;
    const input = $("#join-url");
    try {
      input.value = window.localStorage.getItem("guandan.online.url") || "";
    } catch (e) {
      input.value = "";
    }
    overlay.hidden = false;
    if (state.screen === "game" && state.game) state.paused = true;
    applyUiFocus();
  }

  function joinFromDialog() {
    let base = ($("#join-url")?.value || "").trim();
    if (!base) return;
    if (!/^https?:\/\//i.test(base)) base = `http://${base}`;
    let origin;
    try {
      origin = new URL(base).origin;
    } catch (e) {
      toast("网址格式不对", true);
      return;
    }
    try {
      window.localStorage.setItem("guandan.online.url", origin);
    } catch (e) {}
    $("#join-overlay").hidden = true;
    syncPauseAfterOverlayClose();
    startOnline(origin);
  }

  /** 连到一个房间。上次在这个房间里坐过的话，直接回到座位。 */
  async function startOnline(base, knownRoom) {
    if (Online.net) {
      archiveNet();
      Online.net.stop();
    }
    Online.base = base;
    Online.inGame = false;
    Online.view = null;
    Online.lastSeq = 0;
    Online.roomInfo = null;
    const net = NET.create({ onState: applyOnlineState, onStatus: setOnlineStatus, onLost: onlineLost, onMoved: onlineMoved });
    net.base = base;
    Online.net = net;
    showScreen("lobby");
    renderLobby(null);
    const room = knownRoom || (await net.room());
    if (Online.net !== net) return; // 中途换房间了
    if (!room) {
      $("#lobby-sub").textContent = "连不上房间";
      toast("连不上这个房间：请确认网址没错、主机的掼蛋开着", true);
      return;
    }
    Online.roomInfo = room;
    const saved = net.saved();
    if (saved && saved.id) {
      // 上次在这个房间里坐过：直接回去（服务器重开过的话，就当新人重新入座）
      const result = await net.join({ name: saved.name, avatar: saved.avatar, voice: saved.voice });
      if (Online.net !== net) return;
      if (result.ok) {
        applyOnlineState(result.view);
        net.start();
        return;
      }
    }
    renderLobby(null);
  }

  /** 可以发给家人的网址。 */
  function shareUrls() {
    if (Online.server) return (Online.server.addresses || []).map((address) => `http://${address}:${Online.server.port}/`);
    // 服务器自己知道它在局域网里的网址（用 localhost 打开的页面也能显示给手机用的网址）
    for (const room of [Online.roomInfo, Online.view && Online.view.room]) {
      if (room && Array.isArray(room.urls) && room.urls.length) return room.urls;
    }
    if (/^https?:$/.test(window.location.protocol)) return [`${window.location.origin}/`];
    return [];
  }

  function fallbackCopy(text) {
    const input = $("#lobby-url");
    if (!input) return false;
    const previous = input.value;
    input.value = text;
    input.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {
      ok = false;
    }
    input.value = previous;
    return ok;
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {}
    }
    return fallbackCopy(text);
  }

  /* ---------- 大厅 ---------- */

  function lobbyCard(seat, room, me) {
    const where = ["南家", "东家", "北家", "西家"][seat.seat];
    if (!seat.kind) {
      return `<div class="lobby-seat is-empty"><span class="lobby-empty-mark">空</span><small>${where}</small></div>`;
    }
    const isMe = !!me && me.seat === seat.seat;
    let tag = "";
    if (seat.kind === "bot") tag = "电脑";
    else if (seat.status === "offline") tag = "掉线";
    else if (seat.status === "away") tag = "暂离";
    else if (seat.status === "auto") tag = "托管中";
    else if (room.hostSeat === seat.seat) tag = "房主";
    const warn = /掉线|暂离|托管/.test(tag);
    let note;
    if (room.started) note = seat.cards ? `剩 ${seat.cards} 张` : "已出完";
    else note = where;
    if (seat.voice && VOICE_LABELS[seat.voice - 1]) note = `${note} · 声音${VOICE_LABELS[seat.voice - 1]}`;
    return `
      <div class="lobby-seat${isMe ? " is-me" : ""}">
        ${tag ? `<span class="lobby-tag${warn ? " is-warn" : ""}">${tag}</span>` : ""}
        <span class="lobby-avatar">${AVATARS[avatarIndexOf(seat.avatar)].svg}</span>
        <b>${escapeHTML(isMe ? `你 · ${seat.name}` : seat.name)}</b>
        <small>${escapeHTML(note)}</small>
      </div>
    `;
  }

  function renderLobby(view) {
    view = view || Online.view;
    const room = (view && view.room) || Online.roomInfo;
    const me = view && view.me;
    const net = Online.net;
    const codeEl = $("#lobby-code");
    if (codeEl) codeEl.textContent = room ? room.code : "····";
    const humans = room ? room.seats.filter((seat) => seat.kind === "human").length : 0;
    const sub = $("#lobby-sub");
    if (sub) {
      if (!room) sub.textContent = "正在连接……";
      else if (room.stage === "lobby") sub.textContent = `${humans} 个人在房间里`;
      else if (room.stage === "playing") sub.textContent = `牌局进行中 · 第 ${room.handNumber} 局`;
      else sub.textContent = "本局结束";
      if (net && net.id && !net.connected) sub.textContent = "连接中断，正在重连……";
    }

    const urls = shareUrls();
    const share = $("#lobby-share");
    if (share) {
      share.hidden = !urls.length || (!!room && room.stage !== "lobby");
      if (urls.length) {
        $("#lobby-url").value = urls[0];
        $("#lobby-share-hint").textContent =
          urls.length > 1 ? "让家人用手机浏览器打开下面任意一个网址：" : "让家人用手机浏览器打开这个网址：";
      }
    }

    const seats = $("#lobby-seats");
    if (seats) {
      seats.innerHTML = [0, 1, 2, 3]
        .map((index) => lobbyCard(room ? room.seats[index] : { seat: index, kind: null }, room, me))
        .join("");
    }
    const waiting = $("#lobby-waiting");
    if (waiting) {
      const names = (room && room.waiting.map((entry) => entry.name)) || [];
      const iAmWaiting = !!me && me.seat === null;
      waiting.hidden = !names.length;
      if (names.length) {
        waiting.textContent = iAmWaiting
          ? "牌局已经开始。下一局发牌的时候，你自动入座。"
          : `等下一局入座：${names.join("、")}`;
      }
    }

    const joined = !!(net && net.id);
    const join = $("#lobby-join");
    if (join) join.classList.toggle("is-visible", !joined);
    const leave = $("#lobby-leave-btn");
    if (leave) leave.hidden = !joined;
    if (!joined) {
      const saved = net && net.saved();
      const nameInput = $("#lobby-name");
      if (nameInput && !nameInput.value) nameInput.value = (saved && saved.name) || state.settings.onlineName || "";
      if (nameInput) nameInput.disabled = Online.joining;
      syncLobbyAvatars();
    }
    const joinBtn = $("#lobby-join-btn");
    if (joinBtn) {
      joinBtn.disabled = Online.joining || !room;
      joinBtn.textContent = Online.joining ? "正在入座……" : "入座";
    }
    // 声音：每人一套。没入座先选好，入座以后随时能换；别人正用着的不能选
    const voices = $("#lobby-voices");
    if (voices) {
      const seatedNow = !!me && me.seat !== null && !!room;
      const taken = new Set(
        (room ? room.seats : []).filter((seat) => seat.kind && !(me && seat.seat === me.seat)).map((seat) => seat.voice)
      );
      if (seatedNow && me.voice) Online.joinVoice = me.voice;
      if (!Online.joinVoice || taken.has(Online.joinVoice)) {
        Online.joinVoice = VOICE_SETS.find((set) => !taken.has(set)) || Online.joinVoice || VOICE_SETS[0];
      }
      if (!voices.children.length) {
        voices.innerHTML = VOICE_SETS.map(
          (set, index) => `<button type="button" role="radio" data-voice="${set}">声音${VOICE_LABELS[index]}</button>`
        ).join("");
      }
      $$("button", voices).forEach((button) => {
        const on = Number(button.dataset.voice) === Online.joinVoice;
        button.classList.toggle("is-active", on);
        button.setAttribute("aria-checked", on ? "true" : "false");
        button.disabled = !on && taken.has(Number(button.dataset.voice));
      });
      if (voices.parentElement) voices.parentElement.hidden = !room;
    }
    // 这个浏览器不支持“屏幕常亮”：提醒一句，不然手机一会儿就锁屏、被当成掉线
    const wakeHint = $("#lobby-wake-hint");
    if (wakeHint) wakeHint.hidden = !(IS_PHONE && !CAN_KEEP_AWAKE);

    const seated = !!me && me.seat !== null && !!room;
    const controls = $("#lobby-controls");
    if (controls) controls.hidden = !seated;
    if (seated) {
      const isHost = !!me.isHost;
      const canAdd = isHost && room.stage === "lobby" && room.seats.some((seat) => !seat.kind);
      const addBtn = $("#lobby-addbot-btn");
      if (addBtn) {
        addBtn.hidden = !isHost || room.stage !== "lobby";
        addBtn.disabled = !canAdd;
      }
      const difficulty = $("#lobby-difficulty");
      if (difficulty) {
        difficulty.hidden = !isHost || room.stage !== "lobby";
        $$("button", difficulty).forEach((button) => button.classList.toggle("is-active", button.dataset.difficulty === room.difficulty));
      }
      const startBtn = $("#lobby-start-btn");
      if (startBtn) {
        startBtn.hidden = !isHost || room.stage !== "lobby";
        startBtn.textContent = "开始牌局（空位由电脑补上）";
      }
      const waitHost = $("#lobby-wait-host");
      if (waitHost) {
        waitHost.hidden = !(!isHost && room.stage === "lobby");
        waitHost.textContent = "人都到了以后，房主点“开始牌局”。";
      }
    }
    setOnlineStatus(!net || net.connected);
  }

  function syncLobbyAvatars() {
    $$("#lobby-avatars button").forEach((button) => {
      const on = Number(button.dataset.avatar) === Online.joinAvatar;
      button.classList.toggle("is-active", on);
      button.setAttribute("aria-checked", on ? "true" : "false");
    });
  }

  async function lobbyJoin() {
    const net = Online.net;
    if (!net || Online.joining || net.id) return;
    const name = ($("#lobby-name")?.value || "").trim().slice(0, 8) || "玩家";
    Online.joining = true;
    renderLobby(null);
    const result = await net.join({ name, avatar: Online.joinAvatar, voice: Online.joinVoice, fresh: true });
    if (Online.net !== net) return;
    Online.joining = false;
    if (!result.ok) {
      renderLobby(null);
      toast(result.error, true);
      return;
    }
    state.settings.onlineName = name;
    saveStoredSettings();
    applyOnlineState(result.view);
    net.start();
  }

  function onlineAct(action) {
    const net = Online.net;
    if (!net) return Promise.resolve();
    return net.act(action).then((result) => {
      if (!result.ok) toast(result.error || "现在不能这样做", true);
      return result;
    });
  }

  function setOnlineStatus(connected) {
    $("#net-banner")?.toggleAttribute("hidden", connected || !Online.inGame);
    $("#lobby-sub")?.classList.toggle("is-error", !connected);
    if (!connected && state.screen === "lobby") {
      const sub = $("#lobby-sub");
      if (sub && Online.net && Online.net.id) sub.textContent = "连接中断，正在重连……";
    }
  }

  /** 离开房间：座位让给别人（牌局已经开始的话，这一场由电脑替打）。keepHistory：马上要重新入座的，连接记录留着。 */
  function onlineLeave(keepHistory = false) {
    const net = Online.net;
    if (net) {
      if (net.id) net.act({ type: "leave" }).catch(() => {});
      net.stop();
    }
    clearInterval(Online.readyTimer);
    Online.readyTimer = null;
    Online.net = null;
    Online.view = null;
    Online.roomInfo = null;
    Online.inGame = false;
    Online.lastSeq = 0;
    Online.joining = false;
    setOnlineStatus(true);
    if (!keepHistory) {
      Online.netArchive = null;
      Online.netDrops = 0;
      Online.netWorst = null;
    }
  }

  /** 服务器说这个座位没了（服务器重开过，或者座位让了出去）：不把人踢回首页，直接重新入座回大厅。 */
  function onlineLost() {
    const wasInGame = Online.inGame;
    const base = Online.base;
    if (!base) {
      goHome();
      return;
    }
    archiveNet();
    onlineLeave(true);
    toast(wasInGame ? "房间重开了，正在帮你重新入座……" : "座位有了变化，正在重新入座……");
    startOnline(base);
  }

  /**
   * 原来的网址一直连不上，结果在别的端口上找到了房间（App 重开时原来的端口还没放开）：带着原来的名字过去。
   * 网页是从服务器上打开的，干脆把整个页面搬到新网址上——不然手机上留着的一直是打不开的旧网址，一刷新就没了。
   * 新页面打开时看到网址里的 moved，会带着名字自动入座（见 autoEnterRoom）。
   */
  function onlineMoved(base) {
    const saved = Online.net ? Online.net.saved() : null;
    if (/^https?:$/.test(window.location.protocol)) {
      try {
        const name = (saved && saved.name) || state.settings.onlineName || "";
        const target = new URL(base);
        target.pathname = "/";
        target.search = "";
        target.searchParams.set("moved", "1");
        target.searchParams.set("name", name);
        target.searchParams.set("avatar", String(avatarIndexOf(saved ? saved.avatar : Online.joinAvatar)));
        target.searchParams.set("voice", String((saved && saved.voice) || Online.joinVoice || ""));
        window.location.replace(target.href);
        return;
      } catch (e) {
        // 网址拼不出来（不该发生）：退回原来的办法，在这里直接连过去
      }
    }
    if (saved) {
      try {
        for (const storage of [window.localStorage, window.sessionStorage]) {
          const all = JSON.parse(storage.getItem(NET.STORE_KEY) || "{}");
          all[base] = saved;
          storage.setItem(NET.STORE_KEY, JSON.stringify(all));
        }
      } catch (e) {}
    }
    toast("服务器换了端口，已经自动找回来");
    startOnline(base);
  }

  /* ---------- 服务器推来的数据 ---------- */

  function applyOnlineState(view) {
    if (!view || !Online.net) return;
    Online.view = view;
    if (state.screen === "lobby") renderLobby(view);
    if (!view.game) {
      if (Online.inGame) goHome();
      return;
    }
    if (!Online.inGame) {
      // 第一次坐进牌桌
      closeAllOverlays();
      closeTutorial(true);
      clearTimeout(state.aiTimer);
      clearTimeout(state.resultTimer);
      clearTimeout(state.autoPassTimer);
      state.autoPassToken++;
      state.aiToken++;
      state.aiPending = false;
      state.humanSeats = [0];
      state.humanCount = 1;
      state.viewSeat = 0;
      state.lastHumanSeat = 0;
      state.beginner = false;
      state.openHands = false;
      state.game = null;
      Online.inGame = true;
      Online.lastSeq = 0;
      showScreen("game");
      Voice.preload();
    }
    updateOnlineTable(view);
  }

  /** 把服务器发来的牌局画出来。只更新变了的部分，动画和单机时一样。 */
  function updateOnlineTable(view) {
    const previous = state.game; // 第一次坐进来时是 null
    const game = E.Game.fromJSON(view.game);
    // 别人的牌用背面占位，张数要对（算提示、看谁都剩几张都要用）
    for (let seat = 1; seat < 4; seat++) {
      const player = game.players[seat];
      if (player.hand.length !== player.handCount) {
        player.hand = Array.from({ length: player.handCount }, (_, index) => ({
          id: `hidden-${seat}-${index}`,
          suit: "J",
          rank: 0,
          deck: 0,
        }));
      }
    }
    const matchId = view.room.matchId;
    const sameHand = !!previous && previous.handNumber === game.handNumber && previous.__match === matchId;
    let added = false;
    if (sameHand) {
      // 还是这一局：手里的牌保持原来的顺序，只拿走打出去的。重新理牌会让牌跳来跳去
      const fresh = new Map(game.players[0].hand.map((card) => [card.id, card]));
      const order = previous.players[0].hand.filter((card) => fresh.has(card.id));
      added = order.length !== game.players[0].hand.length;
      if (!added) game.players[0].hand = order.map((card) => fresh.get(card.id));
    }
    Object.defineProperty(game, "__match", { value: matchId, enumerable: false });
    state.game = game;
    window.__gd = game;
    state.lastHandNumber = game.handNumber;
    if (view.players) {
      view.players.forEach((info, seat) => {
        state.avatars[seat] = avatarIndexOf(info.avatar);
      });
    }
    if (!sameHand || added) applySortToHumanHand();
    else if (state.flushIds.size) pinFlushGroup();

    if (!sameHand) {
      // 新的一局（或者刚坐进来）：整体重画
      ["settlement-overlay", "match-overlay", "tribute-overlay", "menu-overlay"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.hidden = true;
      });
      state.paused = false;
      clearTimeout(state.resultTimer);
      clearTimeout(state.aiTimer);
      clearTimeout(state.autoPassTimer);
      state.autoPassToken++;
      state.selected.clear();
      state.hintIds.clear();
      state.hintKey = "";
      state.hintCache = null;
      state.flushIds.clear();
      state.focusIndex = 0;
      state.tributeSeen = null;
      Online.lastSeq = game.actionSeq;
      renderGame();
      if (game.phase === "roundEnd") {
        queueRoundResult();
      } else if (!previous && game.players.some((player) => player.handCount < 27)) {
        // 刚坐进来时这一局已经开打了（刷新了页面、掉线后回来）：不重演发牌和进贡，直接接着打
        if (tributePendingShow()) markTributeSeen({ paid: true, returned: true });
        beginHand();
      } else {
        dealAnimation();
        Sound.deal();
        beginHand();
      }
    } else {
      // 同一局：别人出的牌补上声音，然后只更新变了的部分
      announceOnlineMoves(game);
      syncTable({ animate: true });
      updateSoundButtons();
      announceProgress();
      if (game.phase === "roundEnd") {
        if (!isOverlayOpen("settlement-overlay") && !isOverlayOpen("match-overlay")) queueRoundResult();
      } else if (game.phase === "tribute") {
        showTribute();
      } else if (previous.phase === "tribute" && !state.tributeShow && tributePendingShow()) {
        // 别人把贡还回来了：把“还贡”这一步演出来（进贡那一步刚才演过了）
        playTributeShow();
      }
    }
    if (view.room.stage === "roundOver" || view.room.stage === "matchOver") {
      Online.readyAt = Date.now() + view.room.ready.secondsLeft * 1000;
    }
    syncReadyButtons();
  }

  /** 同一局里，服务器新推来的出牌、不出：按顺序补上声音。 */
  function announceOnlineMoves(game) {
    const from = Online.lastSeq;
    Online.lastSeq = game.actionSeq;
    if (!Number.isFinite(from) || from >= game.actionSeq) return;
    const entries = (game.log || []).filter((entry) => Number.isInteger(entry.seq) && entry.seq > from);
    if (entries.length > 8) return; // 一次来了很多条（断线后重新连上）：不补播，免得噼里啪啦
    for (const entry of entries) {
      if (entry.kind === "play" && entry.play) announceMove({ ok: true, play: entry.play }, entry.seat, !!entry.beat);
      else if (entry.kind === "pass") announcePass(entry.seat);
    }
  }

  /* ---------- 结算：准备好了就等下一局 ---------- */

  function onlineReady() {
    const view = Online.view;
    const net = Online.net;
    if (!net || !view || !view.room) return;
    const room = view.room;
    if (room.ready.seats.includes(view.me.seat)) return;
    net.act({ type: "ready" }).then((result) => {
      if (!result.ok && result.error !== "现在不是结算的时候") toast(result.error, true);
    });
    // 本地先显示“已准备”，不等服务器回话
    Online.view = {
      ...view,
      room: { ...room, ready: { ...room.ready, seats: [...room.ready.seats, view.me.seat], done: room.ready.done + 1 } },
    };
    syncReadyButtons();
  }

  /** 结算画面上的按钮：“继续下一局 / 再来一场”，点了以后变成“已准备，等其他人”。 */
  function syncReadyButtons() {
    const view = Online.view;
    if (!Online.inGame || !view || !view.room || !state.game) return;
    const room = view.room;
    if ((room.stage !== "roundOver" && room.stage !== "matchOver") || state.game.phase !== "roundEnd") {
      clearInterval(Online.readyTimer);
      Online.readyTimer = null;
      return;
    }
    const mine = view.me.seat;
    const ready = room.ready.seats.includes(mine);
    const left = Math.max(0, Math.ceil((Online.readyAt - Date.now()) / 1000));
    const waiting = `已准备 · 等其他人（${Math.min(room.ready.done, room.ready.needed)}/${room.ready.needed}） · ${left} 秒后自动开始`;
    const set = (selector, label) => {
      const button = $(selector);
      if (!button) return;
      button.disabled = ready;
      button.textContent = ready && room.ready.needed > 1 ? waiting : ready ? "已准备" : label;
    };
    set("#result-continue-btn", "继续下一局");
    set("#match-again-btn", "再来一场");
    if (!Online.readyTimer && ready && room.ready.needed > 1) {
      Online.readyTimer = setInterval(syncReadyButtons, 1000);
    }
  }

  function bindOnlineEvents() {
    $("#start-online-btn")?.addEventListener("click", openOnline);
    $("#lobby-back-btn")?.addEventListener("click", goHome);
    $("#lobby-leave-btn")?.addEventListener("click", goHome);
    $("#lobby-join-btn")?.addEventListener("click", lobbyJoin);
    $("#lobby-name")?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") lobbyJoin();
    });
    $("#lobby-avatars")?.addEventListener("click", (event) => {
      const option = event.target.closest("button[data-avatar]");
      if (!option) return;
      Online.joinAvatar = avatarIndexOf(Number(option.dataset.avatar));
      syncLobbyAvatars();
    });
    $("#lobby-voices")?.addEventListener("click", (event) => {
      const option = event.target.closest("button[data-voice]");
      if (!option) return;
      const set = Number(option.dataset.voice);
      if (Online.net && Online.net.id) onlineAct({ type: "voice", value: set }); // 已经坐下：让服务器换
      else {
        Online.joinVoice = set;
        renderLobby(null);
      }
    });
    $("#lobby-copy-btn")?.addEventListener("click", async () => {
      const ok = await copyText($("#lobby-url").value);
      toast(ok ? "网址已复制，发给家人就行" : "复制没成功，请照着抄一下网址");
    });
    $("#lobby-addbot-btn")?.addEventListener("click", () => onlineAct({ type: "addBot" }));
    $("#lobby-start-btn")?.addEventListener("click", () => onlineAct({ type: "start" }));
    $("#lobby-difficulty")?.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-difficulty]");
      if (button) onlineAct({ type: "config", difficulty: button.dataset.difficulty });
    });
    $("#menu-auto-btn")?.addEventListener("click", () => {
      const on = !(Online.view && Online.view.me.auto);
      onlineAct({ type: "auto", value: on }).then((result) => {
        if (result && result.ok) toast(on ? "已托管：电脑替你打。想自己打，再到菜单里关掉" : "已取消托管");
      });
      closeMenu();
    });
    // 手机全屏
    if (IS_PHONE) {
      document.body.classList.add("is-phone");
      $("#lobby-fullscreen-btn")?.removeAttribute("hidden");
      $("#menu-fullscreen-btn")?.removeAttribute("hidden");
    }
    $("#lobby-fullscreen-btn")?.addEventListener("click", toggleFullscreen);
    $("#menu-fullscreen-btn")?.addEventListener("click", () => {
      closeMenu();
      toggleFullscreen();
    });
    $("#install-ok-btn")?.addEventListener("click", closeInstallGuide);
    $("#install-close-x")?.addEventListener("click", closeInstallGuide);
    document.addEventListener("fullscreenchange", syncFullscreenButtons);
    document.addEventListener("webkitfullscreenchange", syncFullscreenButtons);
    $("#join-cancel-btn")?.addEventListener("click", () => {
      $("#join-overlay").hidden = true;
      syncPauseAfterOverlayClose();
      applyUiFocus();
    });
    $("#join-ok-btn")?.addEventListener("click", joinFromDialog);
    $("#join-url")?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") joinFromDialog();
    });
    // 大厅里的头像选择
    const picker = $("#lobby-avatars");
    if (picker && !picker.children.length) {
      picker.innerHTML = AVATARS.map(
        (avatar, index) =>
          `<button class="avatar-option" type="button" role="radio" data-avatar="${index}" title="${escapeHTML(
            avatar.name
          )}" aria-label="${escapeHTML(avatar.name)}">${avatar.svg}</button>`
      ).join("");
    }
    Online.joinAvatar = avatarIndexOf(state.settings.avatar);
  }

  window.__gdDebug = {
    refresh() {
      if (!state.game) return false;
      showScreen("game");
      renderGame();
      if (state.game.phase === "tribute") showTribute();
      return true;
    },
    forceHumanTribute() {
      if (!state.game) return false;
      const game = state.game;
      game.teamLevels = [2, 2];
      game.activeTeam = 0;
      game.level = 2;
      game.handNumber = 2;
      game.pendingPreviousResult = { finishOrder: [0, 1, 2, 3], partnerPlace: 3 };
      game.dealAndBegin();
      state.selected.clear();
      state.hintIds.clear();
      state.viewSeat = 0;
      this.refresh();
      return !!(game.tribute && game.tribute.pendingReturn);
    },
    say(key, set) {
      return Voice.play(key, set);
    },
    hint() {
      return state.game ? HINT.advise(state.game, state.viewSeat) : null;
    },
    // 联机（自动化测试用）
    online: {
      join(base, name, avatar) {
        state.settings.onlineName = name;
        Online.joinAvatar = avatarIndexOf(avatar == null ? 0 : avatar);
        $("#join-overlay").hidden = true;
        return startOnline(base).then(() => lobbyJoin());
      },
      status() {
        return {
          inGame: Online.inGame,
          connected: !!(Online.net && Online.net.connected),
          seat: Online.view && Online.view.me ? Online.view.me.seat : null,
          stage: Online.view && Online.view.room ? Online.view.room.stage : null,
          ready: Online.view && Online.view.room ? Online.view.room.ready : null,
          version: Online.net ? Online.net.version : null,
          screen: state.screen,
          awake: !!(wakeLock && !wakeLock.released), // 屏幕常亮是不是已经生效
          drops: Online.net ? Online.net.drops + Online.netDrops : null,
          roundTrip: Online.net ? Online.net.roundTrip : null,
          netLog: netHistory(),
          humans: (Online.view && Online.view.room ? Online.view.room.seats : []).filter((seat) => seat.kind === "human").length,
          occupied: (Online.view && Online.view.room ? Online.view.room.seats : []).filter((seat) => seat.kind).length,
          isHost: !!(Online.view && Online.view.me && Online.view.me.isHost),
        };
      },
      act(action) {
        return onlineAct(action);
      },
      // 结算画面上“继续”按钮此刻的样子
      readyButton() {
        const button = $("#result-continue-btn");
        return button ? { text: button.textContent, disabled: button.disabled } : null;
      },
      // 模拟手机锁屏、回到前台（和页面收到 visibilitychange 时做的事完全一样；自动化测试用）
      hide() {
        if (Online.inGame && Online.net) Online.net.away();
        return true;
      },
      show() {
        if (Online.net) Online.net.kick("页面回到前台");
        keepScreenOn();
        return true;
      },
      // 模拟断网（不再收发）和回到前台
      pause() {
        if (!Online.net) return false;
        Online.net.stop();
        return true;
      },
      resume() {
        if (!Online.net) return false;
        Online.net.start();
        Online.net.refresh();
        return true;
      },
    },
    // 只看结算、整场结束的画面（自动化测试用）：要先打完一局
    forceSettlement() {
      if (!state.game) return false;
      showSettlement();
      return true;
    },
    forceMatchEnd() {
      if (!state.game) return false;
      showMatch();
      return true;
    },
    voiceStatus() {
      return Array.from(Voice.clips.entries()).map(([key, clip]) => ({
        key,
        takes: clip.list.length,
        missing: clip.missing,
        ready: clip.list.map((audio) => audio.readyState),
      }));
    },
    // 强制进入进贡局面（自动化测试用）。finishOrder 是上一局的名次，例如 [0, 1, 2, 3]。
    forceTribute(finishOrder = [0, 1, 2, 3]) {
      if (!state.game) return false;
      const game = state.game;
      game.teamLevels = [2, 2];
      game.teamLevelsBefore = [2, 2];
      game.activeTeam = 0;
      game.level = 2;
      game.handNumber = Math.max(2, game.handNumber + 1);
      game.finishOrder = [];
      game.players.forEach((p) => {
        p.finishPlace = null;
        p.finishOrder = null;
      });
      game.pendingPreviousResult = {
        finishOrder: finishOrder.slice(),
        partnerPlace: finishOrder.indexOf((finishOrder[0] + 2) % 4) + 1,
      };
      state.tributeSeen = null;
      state.paused = false;
      game.dealAndBegin();
      state.selected.clear();
      state.hintIds.clear();
      state.viewSeat = state.humanSeats[0];
      applySortToHumanHand();
      showScreen("game");
      renderGame();
      dealAnimation();
      Sound.deal();
      beginHand();
      return !!(game.tribute && (game.tribute.anti || game.tribute.entries.length));
    },
  };

  function boot() {
    bindEvents();
    window.__gdState = state; // 调试与自动化测试入口（不影响正常游玩）
    syncSettingsUI();
    updateSoundButtons();
    configureHumanSeats();
    document.body.dataset.inputMode = state.inputMode;
    refreshResumeCard();
    state.uiFocus = $("#start-known-btn");
    requestAnimationFrame(pollGamepads);
    const persistGame = () => {
      if (state.game && state.screen === "game") saveGame();
    };
    window.addEventListener("pagehide", persistGame);
    window.addEventListener("beforeunload", persistGame);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        persistGame();
        // 锁屏、切到别的 App：马上告诉服务器“我暂离了”，别让它干等十几秒才发觉
        if (Online.inGame && Online.net) Online.net.away();
        return;
      }
      // 回到前台：之前等着的那个请求多半早就没戏了，不等它，马上重新问一次
      if (Online.net) Online.net.kick("页面回到前台");
      keepScreenOn();
    });
    // 网络恢复了、窗口又拿到焦点了（电脑上切回这个标签页）：马上重试，别等下一轮
    window.addEventListener("online", () => {
      if (Online.net) Online.net.kick("网络恢复了");
    });
    window.addEventListener("pageshow", (event) => {
      if (event.persisted && Online.net) Online.net.kick("页面从缓存里回来");
    });
    window.addEventListener("focus", () => {
      if (Online.net && !Online.net.connected) Online.net.kick("窗口拿到焦点");
    });
    window.addEventListener("pagehide", () => {
      if (Online.net) Online.net.bye();
    });
    // 手机和浏览器要先有一次点按才让出声：第一次点按时把所有语音都“解锁”
    document.addEventListener(
      "pointerdown",
      () => {
        if (state.sound && state.settings.voice) Voice.unlock();
        // 牌局进行中（或者在房间里等开局）：借这次点按让屏幕保持常亮
        if (state.screen === "game" || (state.screen === "lobby" && Online.net && Online.net.id)) keepScreenOn();
      },
      true
    );
    bindOnlineEvents();
    Voice.preload();
    if (window.location.protocol === "file:") {
      console.log("掼蛋 · 本地版已启动");
    } else if (NET) {
      autoEnterRoom();
    }
  }

  /**
   * 这个网页是房间服务器发出来的：打开网址就是想进房间，不用再在首页点一次“联机对局”。
   * 上次在这个房间坐过的话，直接回到牌桌。只是放在普通网页空间上（没有房间接口）就什么都不做。
   */
  async function autoEnterRoom() {
    const probe = NET.create({});
    probe.base = window.location.origin;
    const room = await probe.room();
    // 网址上带着 moved：这个页面是从旧端口那边自己搬过来的（服务器换了端口，见 onlineMoved）。带着原来的名字直接入座。
    let moved = null;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("moved") === "1") {
        moved = {
          name: (params.get("name") || "").slice(0, 8),
          avatar: avatarIndexOf(Number(params.get("avatar"))),
          voice: Number(params.get("voice")) || null,
        };
        window.history.replaceState(null, "", window.location.pathname); // 网址收拾干净，刷新时不再当成“搬家”
      }
    } catch (e) {}
    // 探测的这一点时间里，用户自己已经点了“联机对局”：那就听他的
    if (!room || Online.net || Online.server || Online.joining) return;
    if (!moved || !moved.name) {
      openOnline(room);
      return;
    }
    state.settings.onlineName = moved.name;
    Online.joinAvatar = moved.avatar;
    Online.joinVoice = moved.voice;
    await startOnline(window.location.origin, room);
    if (!Online.net) return;
    toast("服务器换了端口，已经自动找回来");
    lobbyJoin();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
