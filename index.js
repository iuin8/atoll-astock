#!/usr/bin/env node
// Atoll 展开态 A股面板：本地 HTTP 面板 + Atoll notch tab。
// Atoll 3.x 的真实扩展接口是 localhost:9020 上的 JSON-RPC WebSocket。
import process from "node:process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const WS_URL = "ws://127.0.0.1:9020";
const BUNDLE_ID = "com.fa.atoll-astock";
const EXPERIENCE_ID = "a-share-dashboard";

const QUOTE_URL = "https://qt.gtimg.cn/q=sh000001,sh000688,sz399006";
const MINUTE_URL = "https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=";
const INDICES = [
  { code: "sh000001", label: "上证" },
  { code: "sh000688", label: "科创50" },
  { code: "sz399006", label: "创业板" },
];

const POLL_TRADING_MS = 3_000;
const POLL_IDLE_MS = 300_000;
const CHART_TRADING_MS = 30_000;
const CHART_IDLE_MS = 300_000;
const RPC_TIMEOUT_MS = 5_000;
const HTTP_TIMEOUT_MS = 8_000;

const COLORS = {
  up:   { red: 1.0,  green: 0.27, blue: 0.23, alpha: 1 },
  down: { red: 0.20, green: 0.78, blue: 0.35, alpha: 1 },
  flat: { red: 0.60, green: 0.60, blue: 0.65, alpha: 1 },
};
const WHITE = { red: 1, green: 1, blue: 1, alpha: 1 };

let dashboardHtml = "";
try {
  dashboardHtml = readFileSync(new URL("./dashboard.html", import.meta.url), "utf8");
} catch (error) {
  console.error("读取 dashboard.html 失败:", error.message);
}

class RpcClient {
  constructor() {
    this.ws = null;
    this.pending = new Map();
    this.nextId = 1;
  }

  get isOpen() {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  connect() {
    if (this.isOpen) return Promise.resolve();

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(WS_URL);
      this.ws = ws;
      let settled = false;
      let timer = null;

      const fail = (error) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        this.ws = null;
        reject(error);
      };

      timer = setTimeout(() => {
        try { ws.close(); } catch {}
        fail(new Error("连接 Atoll 超时"));
      }, RPC_TIMEOUT_MS);

      ws.addEventListener("open", () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      }, { once: true });

      ws.addEventListener("error", () => {
        fail(new Error("无法连接 Atoll，请确认 Atoll 正在运行"));
      }, { once: true });

      ws.addEventListener("message", (event) => this.onMessage(event));

      ws.addEventListener("close", () => {
        if (timer) clearTimeout(timer);
        this.ws = null;
        const error = new Error("与 Atoll 的连接已断开");
        for (const item of this.pending.values()) item.reject(error);
        this.pending.clear();
        fail(error);
      }, { once: true });
    });
  }

  onMessage(event) {
    let text = event.data;
    if (typeof text !== "string") text = new TextDecoder().decode(text);

    let message;
    try { message = JSON.parse(text); } catch { return; }
    if (!message.id) return;

    const item = this.pending.get(message.id);
    if (!item) return;
    this.pending.delete(message.id);
    clearTimeout(item.timer);

    if (message.error) item.reject(new Error(message.error.message ?? "Atoll RPC 返回错误"));
    else item.resolve(message.result ?? {});
  }

  request(method, params = {}) {
    if (!this.isOpen) return Promise.reject(new Error("未连接 Atoll"));

    return new Promise((resolve, reject) => {
      const id = String(this.nextId++);
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(method + " 超时"));
      }, RPC_TIMEOUT_MS);

      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ jsonrpc: "2.0", method, params, id }));
    });
  }

  close() {
    try { this.ws?.close(); } catch {}
    this.ws = null;
  }
}

const client = new RpcClient();
const state = { quotes: null, candles: null, minute: null, updatedAt: 0, phase: "未开盘" };
let dashboardPort = 0;
let dashboardServer = null;
let authorized = false;
let tabPresented = false;
let webMode = true;
let lastFetch = 0;
let chartAt = 0;
let lastLog = 0;
let lastError = "";
let lastErrorAt = 0;
let stopped = false;
let busy = false;

const cnTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Shanghai",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function marketPhase(now = new Date()) {
  const parts = Object.fromEntries(cnTime.formatToParts(now).map((p) => [p.type, p.value]));
  if (parts.weekday === "Sat" || parts.weekday === "Sun") return "休市";
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  if (minutes < 9 * 60 + 15) return "未开盘";
  if (minutes <= 11 * 60 + 35) return "交易中";
  if (minutes < 12 * 60 + 55) return "午间休市";
  if (minutes <= 15 * 60 + 5) return "交易中";
  return "已收盘";
}

function isTradingTime(now = new Date()) {
  return marketPhase(now) === "交易中";
}

function fmtPct(pct) {
  if (!Number.isFinite(pct)) return "--";
  return (pct > 0 ? "+" : "") + pct.toFixed(2) + "%";
}

function shortName(name, fallback) {
  return (name || fallback || "").replace(/指数$/, "");
}

function directionOf(pct) {
  return pct > 0 ? "up" : pct < 0 ? "down" : "flat";
}

function notchFont(size, weight) {
  return { size, weight, design: "default", isMonospacedDigit: true };
}

async function fetchQuotes() {
  const response = await fetch(QUOTE_URL, {
    headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" },
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error("行情接口 HTTP " + response.status);

  const text = new TextDecoder("gbk").decode(await response.arrayBuffer());
  const quotes = new Map();

  for (const line of text.split("\n")) {
    const match = line.match(/v_(\w+)="([^"]*)"/);
    if (!match) continue;

    const fields = match[2].split("~");
    const price = Number(fields[3]);
    const previousClose = Number(fields[4]);
    const open = Number(fields[5]);
    const change = Number(fields[31]);
    const pct = Number(fields[32]);
    const high = Number(fields[33]);
    const low = Number(fields[34]);
    const volume = Number(fields[36]);
    const amount = Number(fields[37]);
    const amplitude = Number(fields[43]);

    quotes.set(match[1], {
      code: match[1],
      name: fields[1],
      price: Number.isFinite(price) && price > 0 ? price : previousClose,
      previousClose: Number.isFinite(previousClose) ? previousClose : NaN,
      open: Number.isFinite(open) ? open : NaN,
      high: Number.isFinite(high) ? high : NaN,
      low: Number.isFinite(low) ? low : NaN,
      volume: Number.isFinite(volume) ? volume : NaN,
      amount: Number.isFinite(amount) ? amount : NaN,
      amplitude: Number.isFinite(amplitude) ? amplitude : NaN,
      change: Number.isFinite(change) ? change : NaN,
      pct: Number.isFinite(pct) ? pct : 0,
      quoteTime: fields[30] || "",
    });
  }

  return INDICES.map((index) => {
    const quote = quotes.get(index.code);
    return quote
      ? { ...quote, label: index.label }
      : { code: index.code, name: index.label, label: index.label, price: NaN, previousClose: NaN, open: NaN, high: NaN, low: NaN, volume: NaN, amount: NaN, amplitude: NaN, change: NaN, pct: 0, quoteTime: "" };
  });
}

function parseMinutePoints(payload, code) {
  const rows = payload?.data?.[code]?.data?.data;
  if (!Array.isArray(rows)) return [];

  const points = [];
  for (const row of rows) {
    const fields = row.split(" ");
    if (fields.length < 2) continue;
    const hhmm = fields[0];
    const price = Number(fields[1]);
    const volume = Number(fields[2]);
    const hour = Number(hhmm.slice(0, 2));
    const minute = Number(hhmm.slice(2, 4));
    if (!Number.isFinite(price) || price <= 0) continue;
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) continue;
    points.push({ minute: hour * 60 + minute, price, volume: Number.isFinite(volume) ? volume : 0 });
  }
  return points;
}

function buildCandles(points, bucketMinutes = 15) {
  const buckets = new Map();
  let previousVolume = 0;
  for (const point of points) {
    const volumeDelta = Math.max(0, point.volume - previousVolume);
    previousVolume = point.volume;
    const morning = point.minute <= 11 * 60 + 30;
    const sessionStart = morning ? 9 * 60 + 30 : 13 * 60;
    const key = (morning ? "m" : "a") + Math.floor((point.minute - sessionStart) / bucketMinutes);
    let candle = buckets.get(key);
    if (!candle) {
      const slot = morning
        ? Math.max(0, Math.floor((point.minute - (9 * 60 + 30)) / bucketMinutes))
        : 9 + Math.max(0, Math.floor((point.minute - 13 * 60) / bucketMinutes));
      candle = { slot, open: point.price, close: point.price, high: point.price, low: point.price, volume: volumeDelta };
      buckets.set(key, candle);
    } else {
      candle.close = point.price;
      if (point.price > candle.high) candle.high = point.price;
      if (point.price < candle.low) candle.low = point.price;
      candle.volume += volumeDelta;
    }
  }
  return Array.from(buckets.values());
}

function minuteLabel(minute) {
  return String(Math.floor(minute / 60)).padStart(2, "0") + String(minute % 60).padStart(2, "0");
}

async function fetchMinuteData() {
  return Promise.all(INDICES.map(async (index) => {
    try {
      const response = await fetch(MINUTE_URL + index.code, {
        headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" },
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const points = parseMinutePoints(await response.json(), index.code);
      return {
        candles: buildCandles(points),
        minute: points.map((point) => [minuteLabel(point.minute), point.price, point.volume]),
      };
    } catch (error) {
      logError(index.label + " 分时接口: " + (error?.message ?? String(error)));
      return { candles: [], minute: [] };
    }
  }));
}

function buildRows(quotes) {
  return quotes.map((quote) => {
    const direction = directionOf(quote.pct);
    const price = Number.isFinite(quote.price) ? quote.price.toFixed(2) : "--";
    return [
      {
        type: "text",
        text: shortName(quote.name, quote.label),
        font: notchFont(14, "semibold"),
        color: WHITE,
        alignment: "leading",
      },
      {
        type: "text",
        text: price + "  " + fmtPct(quote.pct),
        font: notchFont(14, "semibold"),
        color: COLORS[direction],
        alignment: "trailing",
      },
    ];
  }).flat();
}

function buildFallbackTab(quotes) {
  return {
    id: EXPERIENCE_ID,
    bundleIdentifier: BUNDLE_ID,
    priority: "normal",
    accentColor: COLORS[directionOf(quotes[0].pct)],
    metadata: { source: "qt.gtimg.cn", surface: "notch-tab" },
    tab: {
      title: "A股",
      iconSymbolName: "chart.line.uptrend.xyaxis",
      preferredHeight: 220,
      sections: [{
        id: "indices",
        title: "今日行情",
        subtitle: "15 分钟 K 线 · 红涨绿跌",
        layout: "columns",
        elements: buildRows(quotes),
      }],
      allowWebInteraction: false,
    },
  };
}

function buildWebTab() {
  if (!webMode || !dashboardHtml || !dashboardPort) return null;
  const target = "http://127.0.0.1:" + dashboardPort + "/";
  const html = '<!doctype html><html><head><meta charset="utf-8">'
    + '<meta http-equiv="refresh" content="0;url=' + target + '">'
    + '</head><body style="margin:0;background:transparent"></body></html>';

  return {
    id: EXPERIENCE_ID,
    bundleIdentifier: BUNDLE_ID,
    priority: "normal",
    accentColor: COLORS[directionOf(state.quotes[0].pct)],
    metadata: { source: "qt.gtimg.cn", surface: "notch-tab" },
    tab: {
      title: "A股",
      iconSymbolName: "chart.line.uptrend.xyaxis",
      // Match Atoll's native open-notch content height. A taller extension tab
      // does not reliably resize the host window (measured window: 228pt incl.
      // shadow), so a 304pt surface overflows and its bottom is clipped square.
      // Ask Atoll for a 228pt notch shape: 48pt tab bar + 168pt page +
      // 12pt notch bottom padding. The host should size the window to
      // shape + 28pt shadow padding (256pt), which restores the shadow.
      preferredHeight: 228,
      contentLayout: "contentOnly",
      sections: [],
      allowWebInteraction: true,
      webContent: {
        html,
        // The 228pt window holds a 48pt tab bar, the content, and the notch's
        // 12pt bottom padding before the rounded silhouette: 228 - 48 - 12 = 168.
        // At 180 the footer fit, but the extra 12pt pushed the notch's rounded
        // bottom below the window, so the visible edge was the window's square cut.
        preferredHeight: 168,
        isTransparent: true,
        allowLocalhostRequests: true,
        allowRemoteRequests: false,
      },
    },
  };
}

function dataSnapshot() {
  return {
    phase: marketPhase(),
    updatedAt: state.updatedAt,
    quotes: state.quotes || [],
    candles: state.candles || [],
    minute: state.minute || [],
  };
}

function startDashboard() {
  return new Promise((resolve) => {
    if (!dashboardHtml) return resolve(false);
    const seen = new Set();

    const server = createServer((req, res) => {
      const send = (status, type, body) => {
        res.writeHead(status, {
          "Content-Type": type,
          "Cache-Control": "no-store",
          "Access-Control-Allow-Origin": "*",
        });
        res.end(body);
      };

      if (req.method !== "GET") return send(405, "text/plain", "method not allowed");
      const url = new URL(req.url, "http://127.0.0.1");
      const ua = String(req.headers["user-agent"] || "");
      const requestKey = url.pathname + " " + ua;
      if (!seen.has(requestKey)) {
        seen.add(requestKey);
        log("面板请求 " + url.pathname + " · " + (ua.slice(0, 48) || "no-ua"));
      }

      if (url.pathname === "/data") {
        return send(200, "application/json; charset=utf-8", JSON.stringify(dataSnapshot()));
      }
      if (url.pathname === "/viewport") {
        log("面板视口 " + url.search);
        res.writeHead(204);
        return res.end();
      }
      if (url.pathname === "/" || url.pathname === "/index.html") {
        return send(200, "text/html; charset=utf-8", dashboardHtml);
      }
      if (url.pathname === "/favicon.ico") {
        res.writeHead(204);
        return res.end();
      }
      return send(404, "text/plain", "not found");
    });

    server.on("error", (error) => {
      logError("本地面板服务: " + error.message);
      resolve(false);
    });

    server.listen(0, "127.0.0.1", () => {
      dashboardPort = server.address().port;
      dashboardServer = server;
      resolve(true);
    });
  });
}

async function refreshData() {
  const quotes = await fetchQuotes();
  const now = Date.now();

  if (!state.candles || now - chartAt >= (isTradingTime() ? CHART_TRADING_MS : CHART_IDLE_MS)) {
    chartAt = now;
    const minuteData = await fetchMinuteData();
    state.candles = minuteData.map((item) => item.candles);
    state.minute = minuteData.map((item) => item.minute);
  }

  state.quotes = quotes;
  state.updatedAt = now;
  state.phase = marketPhase();
  lastFetch = now;
}

async function ensureTab() {
  if (!state.quotes) return;

  if (!client.isOpen) {
    authorized = false;
    tabPresented = false;
  }
  if (tabPresented && client.isOpen) return;

  await client.connect();

  if (!authorized) {
    const result = await client.request("atoll.requestAuthorization", { bundleIdentifier: BUNDLE_ID });
    authorized = result.authorized === true;
    if (!authorized) {
      throw new Error("Atoll 未授权：请在 Atoll 设置 → Extensions 中允许第三方扩展");
    }
  }

  const webTab = buildWebTab();
  const descriptor = webTab || buildFallbackTab(state.quotes);

  try {
    await client.request("atoll.presentNotchExperience", { descriptor });
    tabPresented = true;
    log(webTab ? "A股 K线面板已注册" : "A股 纯文字 tab 已注册");
  } catch (error) {
    const message = error?.message ?? String(error);
    if (webTab && /unsupported|web|content/i.test(message)) {
      webMode = false;
      logError("K线 WebView 不可用，改用纯文字 tab: " + message);
      await client.request("atoll.presentNotchExperience", {
        descriptor: buildFallbackTab(state.quotes),
      });
      tabPresented = true;
      log("A股 纯文字 tab 已注册");
    } else {
      throw error;
    }
  }
}

function log(message) {
  console.log("[" + new Date().toLocaleTimeString("zh-CN", { hour12: false }) + "] " + message);
}

function logError(message) {
  const now = Date.now();
  if (message === lastError && now - lastErrorAt < 60_000) return;
  lastError = message;
  lastErrorAt = now;
  console.error("[" + new Date().toLocaleTimeString("zh-CN", { hour12: false }) + "] " + message);
}

async function loop() {
  if (stopped) return;
  if (busy) return;

  busy = true;
  try {
    const due = !state.quotes || isTradingTime() || Date.now() - lastFetch >= POLL_IDLE_MS;
    if (due) await refreshData();
    await ensureTab();

    if (state.quotes && Date.now() - lastLog >= 60_000) {
      lastLog = Date.now();
      const [sh, kc, cyb] = state.quotes;
      log(
        shortName(sh.name, sh.label) + " " + (Number.isFinite(sh.price) ? sh.price.toFixed(2) : "--") + " " + fmtPct(sh.pct)
        + " | " + kc.label + " " + fmtPct(kc.pct)
        + " | " + cyb.label + " " + fmtPct(cyb.pct)
        + " · " + state.phase
      );
    }
    lastError = "";
  } catch (error) {
    logError(error?.message ?? String(error));
  } finally {
    busy = false;
  }

  if (!stopped) setTimeout(loop, isTradingTime() ? POLL_TRADING_MS : 30_000);
}

async function shutdown(signal) {
  if (stopped) return;
  stopped = true;
  log("收到 " + signal + "，移除 A股 tab");
  try {
    await client.request("atoll.dismissNotchExperience", {
      experienceID: EXPERIENCE_ID,
      bundleIdentifier: BUNDLE_ID,
    });
  } catch {}
  try { dashboardServer?.close(); } catch {}
  try { dashboardServer?.closeAllConnections?.(); } catch {}
  client.close();
  setTimeout(() => process.exit(0), 200);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

const serverStarted = await startDashboard();
log("启动 A股 tab（展开刘海查看 K 线）" + (serverStarted ? " · 设计预览 http://127.0.0.1:" + dashboardPort + "/?preview=1" : " · 本地面板不可用"));
loop();
