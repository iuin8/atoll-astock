#!/usr/bin/env node
// Atoll 展开态 A股面板：本地 HTTP 面板 + Atoll notch tab。
// Atoll 3.x 的真实扩展接口是 localhost:9020 上的 JSON-RPC WebSocket。
import process from "node:process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { marketPhase, isTradingTime, fmtPct, shortName, directionOf, parseMinutePoints, parseQuoteMap, buildCandles, minuteLabel } from "./lib/market.js";
import { createMarketState, dataSnapshot, mergeCharts, applyQuotesSuccess, markOffline, pruneStateToWatchlist } from "./lib/state.js";
import { validateWatchlist } from "./lib/watchlist.js";
import { defaultWatchlistDir, loadWatchlist, saveWatchlist } from "./lib/watchlist-store.js";
import { parseSmartbox, smartboxUrl } from "./lib/search.js";

const WS_URL = "ws://127.0.0.1:9020";
const BUNDLE_ID = "com.fa.atoll-astock";
const EXPERIENCE_ID = "a-share-dashboard";

const QUOTE_URL = "https://qt.gtimg.cn/q=";
const MINUTE_URL = "https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=";
const USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
const POLL_TRADING_MS = 3_000;
const POLL_IDLE_MS = 300_000;
const CHART_TRADING_MS = 30_000;
const CHART_IDLE_MS = 300_000;
const MINUTE_CONCURRENCY = 3;
const RPC_TIMEOUT_MS = 5_000;
const HTTP_TIMEOUT_MS = 8_000;
const MINUTE_TIMEOUT_MS = 5_000;
const SEARCH_TIMEOUT_MS = 3_500;
const MAX_BODY_BYTES = 32_768;
const MAX_SEARCH_QUERY = 32;
// Adaptive container (v4): the page reports its desired NotchShape height via
// POST /api/layout. This bootstrap value is used only for the first descriptor
// until that first report arrives; it is NOT an upper bound or host clamp.
const INITIAL_SHAPE_HEIGHT = 420;
const MIN_SHAPE_HEIGHT = 160;
const MAX_SHAPE_HEIGHT = 4000;
const TAB_CHROME_HEIGHT = 60;
const MIN_PAGE_HEIGHT = 120;
const MAX_LAYOUT_BODY_BYTES = 1024;
const LAYOUT_MIN_INTERVAL_MS = 120;
const LAYOUT_RETRY_MS = 3_000;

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
const watchlistDir = defaultWatchlistDir();
const storedWatchlist = loadWatchlist(watchlistDir);
const state = createMarketState(storedWatchlist.items);
let dashboardPort = 0;
let dashboardServer = null;
let authorized = false;
let tabPresented = false;
let webMode = true;
let lastFetch = 0;
let lastLog = 0;
let lastError = "";
let lastErrorAt = 0;
let stopped = false;
let busy = false;
// Bumped on every saved watchlist write so an older quote refresh that lands
// late can never overwrite the newer list's quotes/timestamps/offline state.
let watchlistGeneration = 0;
let refreshAttempt = 0;
let desiredShapeHeight = null;
let appliedShapeHeight = null;
let layoutInFlight = false;
let layoutPending = false;
let layoutTimer = null;
let layoutRetryTimer = null;
let lastLayoutSentAt = 0;
let layoutFailedShape = null;
const chartInFlight = new Map();
const chartAttemptAt = new Map();
const chartQueue = [];
let activeChartFetches = 0;

function notchFont(size, weight) {
  return { size, weight, design: "default", isMonospacedDigit: true };
}

async function fetchQuotes(codes) {
  const response = await fetch(QUOTE_URL + codes.join(","), {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error("行情接口 HTTP " + response.status);
  const text = new TextDecoder("gbk").decode(await response.arrayBuffer());
  return parseQuoteMap(text);
}

async function fetchMinuteData(codes) {
  const results = new Array(codes.length);
  let cursor = 0;
  async function worker() {
    while (cursor < codes.length) {
      const index = cursor++;
      const code = codes[index];
      try {
        const response = await fetch(MINUTE_URL + code, {
          headers: { "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(MINUTE_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const points = parseMinutePoints(await response.json(), code);
        results[index] = {
          code,
          ok: true,
          candles: buildCandles(points),
          minute: points.map((point) => [minuteLabel(point.minute), point.price, point.volume]),
        };
      } catch (error) {
        logError(code + " 分时接口: " + (error?.message ?? String(error)));
        results[index] = { code, ok: false, candles: [], minute: [] };
      }
    }
  }
  const workers = Math.min(MINUTE_CONCURRENCY, codes.length);
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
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
  const rows = buildRows(quotes);
  if (!rows.length) {
    rows.push({
      type: "text",
      text: "自选列表为空",
      font: notchFont(14, "semibold"),
      color: WHITE,
      alignment: "leading",
    });
  }
  return {
    id: EXPERIENCE_ID,
    bundleIdentifier: BUNDLE_ID,
    priority: "normal",
    accentColor: COLORS[directionOf(quotes[0]?.pct)],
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
        elements: rows,
      }],
      allowWebInteraction: false,
    },
  };
}

function buildWebTab() {
  if (!webMode || !dashboardHtml || !dashboardPort) return null;
  // Requested NotchShape height (includes the host's 48pt tab bar + 12pt bottom
  // = 60pt chrome). INITIAL_SHAPE_HEIGHT is only the bootstrap fallback until
  // the page's first POST /api/layout; it is not an upper bound. The host owns
  // the final screen clamp and stretches the web view in contentOnly mode.
  const shapeHeight = desiredShapeHeight ?? INITIAL_SHAPE_HEIGHT;
  const pageHeight = Math.max(MIN_PAGE_HEIGHT, shapeHeight - TAB_CHROME_HEIGHT);
  const snapshot = dataSnapshot(state);
  const target = "http://127.0.0.1:" + dashboardPort + "/";
  const html = '<!doctype html><html><head><meta charset="utf-8">'
    + '<meta http-equiv="refresh" content="0;url=' + target + '">'
    + '</head><body style="margin:0;background:transparent"></body></html>';

  return {
    id: EXPERIENCE_ID,
    bundleIdentifier: BUNDLE_ID,
    priority: "normal",
    accentColor: COLORS[directionOf(snapshot.quotes[0]?.pct)],
    metadata: { source: "qt.gtimg.cn", surface: "notch-tab" },
    tab: {
      title: "A股",
      iconSymbolName: "chart.line.uptrend.xyaxis",
      preferredHeight: shapeHeight,
      contentLayout: "contentOnly",
      sections: [],
      allowWebInteraction: true,
      webContent: {
        html,
        // Only a required fallback in contentOnly mode: the host stretches the
        // page to the actually allocated height (shape - 60pt chrome).
        preferredHeight: pageHeight,
        isTransparent: true,
        allowLocalhostRequests: true,
        allowRemoteRequests: false,
      },
    },
  };
}

function sendJson(res, status, payload, req) {
  sendJsonText(res, status, JSON.stringify(payload), req);
}

// Honors Accept-Encoding: gzip (q=0 opts out). Bodies are serialized once and
// Content-Length always describes the bytes actually sent on the wire.
function acceptsGzip(req) {
  const header = String(req?.headers?.["accept-encoding"] || "");
  return header.split(",").some((part) => {
    const [name, ...params] = part.trim().toLowerCase().split(";");
    if (name.trim() !== "gzip") return false;
    const q = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
    return !q || Number(q.slice(2)) > 0;
  });
}

function sendJsonText(res, status, text, req) {
  const body = Buffer.from(text, "utf8");
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Accept-Encoding",
  };
  if (req && acceptsGzip(req)) {
    const compressed = gzipSync(body);
    headers["Content-Encoding"] = "gzip";
    headers["Content-Length"] = compressed.length;
    res.writeHead(status, headers);
    res.end(compressed);
    return;
  }
  headers["Content-Length"] = body.length;
  res.writeHead(status, headers);
  res.end(body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const settle = (fn, value) => {
      if (done) return;
      done = true;
      fn(value);
    };
    req.on("data", (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        // Keep draining so the client can read the 413 response; never buffer more.
        settle(reject, Object.assign(new Error("请求体过大"), { code: "BODY_TOO_LARGE" }));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => settle(resolve, Buffer.concat(chunks).toString("utf8")));
    req.on("error", (error) => settle(reject, error));
  });
}

async function handleSearch(req, url, res) {
  const query = String(url.searchParams.get("q") || "").trim();
  const length = Array.from(query).length;
  if (length < 1 || length > MAX_SEARCH_QUERY) {
    return sendJson(res, 400, { error: "搜索关键词需为 1-32 个字符" }, req);
  }
  try {
    const response = await fetch(smartboxUrl(query), {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return sendJson(res, 200, { results: parseSmartbox(await response.text()) }, req);
  } catch (error) {
    logError("搜索接口: " + (error?.message ?? String(error)));
    return sendJson(res, 502, { error: "搜索服务暂时不可用" }, req);
  }
}

async function handlePutWatchlist(req, res) {
  const contentType = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return sendJson(res, 415, { error: "Content-Type 必须为 application/json" }, req);
  }
  const origin = req.headers.origin;
  if (origin !== undefined) {
    const allowedOrigins = ["http://127.0.0.1:" + dashboardPort, "http://localhost:" + dashboardPort];
    if (!allowedOrigins.includes(origin)) return sendJson(res, 403, { error: "请求来源不被允许" }, req);
  }

  let raw;
  try {
    raw = await readBody(req, MAX_BODY_BYTES);
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE") {
      return sendJson(res, 413, { error: "请求体过大（上限 " + MAX_BODY_BYTES + " 字节）" }, req);
    }
    throw error;
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return sendJson(res, 400, { error: "请求体不是合法的 JSON" }, req);
  }

  const checked = validateWatchlist(payload);
  if (!checked.ok) return sendJson(res, 400, { error: checked.error }, req);

  try {
    saveWatchlist(watchlistDir, checked.items);
  } catch (error) {
    logError("保存自选列表失败: " + (error?.message ?? String(error)));
    return sendJson(res, 500, { error: "保存自选列表失败" }, req);
  }

  watchlistGeneration += 1;
  state.watchlist = checked.items.map((item) => ({ ...item }));
  pruneStateToWatchlist(state);
  for (const code of chartAttemptAt.keys()) {
    if (!state.watchlist.some((item) => item.code === code)) chartAttemptAt.delete(code);
  }
  // The watchlist file is already atomically saved: acknowledge the write now
  // instead of making the UI wait on upstream quotes/charts. The refresh runs
  // in the background; the dashboard's next poll fills quotes/charts in place.
  const snapshot = dataSnapshot(state);
  sendJson(res, 200, { ok: true, snapshot }, req);
  refreshData().catch((error) => {
    markOffline(state, error);
    logError(error?.message ?? String(error));
  });
  return;
}

async function handleDashboardRequest(req, res, seen) {
  // DNS-rebinding guard: loopback Host with the dashboard port only. This also
  // covers PUTs without an Origin header (curl/http.client style requests).
  const host = String(req.headers.host || "").toLowerCase();
  const allowedHosts = ["127.0.0.1:" + dashboardPort, "localhost:" + dashboardPort];
  if (!allowedHosts.includes(host)) {
    req.resume();
    return sendJson(res, 403, { error: "请求来源不被允许" }, req);
  }
  const send = (status, type, body) => {
    res.writeHead(status, {
      "Content-Type": type,
      "Cache-Control": "no-store",
    });
    res.end(body);
  };
  const url = new URL(req.url, "http://127.0.0.1");

  if (req.method === "POST" && url.pathname === "/api/layout") return handleLayout(req, res);
  if (url.pathname === "/api/layout") return send(405, "text/plain; charset=utf-8", "method not allowed");
  if (req.method === "PUT" && url.pathname === "/api/watchlist") return handlePutWatchlist(req, res);
  if (req.method === "GET" && url.pathname === "/api/search") return handleSearch(req, url, res);
  if (req.method === "GET" && url.pathname === "/api/watchlist") {
    return sendJson(res, 200, { items: state.watchlist.map((item) => ({ ...item })) }, req);
  }
  if (req.method !== "GET") return send(405, "text/plain; charset=utf-8", "method not allowed");

  const ua = String(req.headers["user-agent"] || "");
  const requestKey = url.pathname + " " + ua;
  if (!url.pathname.startsWith("/api/") && seen.size < 32 && url.pathname.length <= 64 && !seen.has(requestKey)) {
    seen.add(requestKey);
    log("面板请求 " + url.pathname + " · " + (ua.slice(0, 48) || "no-ua"));
  }

  if (url.pathname === "/data") {
    return sendJsonText(res, 200, JSON.stringify(dataSnapshot(state)), req);
  }
  if (url.pathname === "/viewport") {
    log("面板视口 " + url.search.slice(0, 160));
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
  return send(404, "text/plain; charset=utf-8", "not found");
}

// POST /api/layout: the page reports the NotchShape height it wants (already
// including the 60pt host chrome). Host guard (127.0.0.1/localhost + port) runs
// in handleDashboardRequest; Origin is not required. Respond immediately and
// let the throttled RPC below adjust the window asynchronously.
async function handleLayout(req, res) {
  const contentType = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    req.resume();
    return sendJson(res, 415, { error: "Content-Type 必须为 application/json" }, req);
  }
  let raw;
  try {
    raw = await readBody(req, MAX_LAYOUT_BODY_BYTES);
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE") {
      return sendJson(res, 413, { error: "请求体过大（上限 " + MAX_LAYOUT_BODY_BYTES + " 字节）" }, req);
    }
    throw error;
  }
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return sendJson(res, 400, { error: "请求体不是合法的 JSON" }, req);
  }
  const value = payload && typeof payload === "object" && !Array.isArray(payload) ? payload.desiredShapeHeight : undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < MIN_SHAPE_HEIGHT || value > MAX_SHAPE_HEIGHT) {
    return sendJson(res, 400, { error: "desiredShapeHeight 必须为 160 到 4000 之间的有限数" }, req);
  }
  const shape = Math.round(value);
  desiredShapeHeight = shape;
  scheduleLayoutUpdate();
  return sendJson(res, 200, { ok: true, desiredShapeHeight: shape }, req);
}

function startDashboard() {
  return new Promise((resolve) => {
    if (!dashboardHtml) return resolve(false);
    const seen = new Set();

    const server = createServer((req, res) => {
      handleDashboardRequest(req, res, seen).catch((error) => {
        logError("本地面板请求: " + (error?.message ?? String(error)));
        if (!res.headersSent) sendJson(res, 500, { error: "服务器内部错误" }, req);
        else res.end();
      });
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

// Quotes are applied as soon as they arrive. Charts refresh independently (one
// request per code, deduped) so a slow minute feed can never hold up quotes or
// block the 3s polling loop; with 30 symbols the worst-case chart batch is
// 30 / MINUTE_CONCURRENCY * MINUTE_TIMEOUT_MS and runs in the background.
async function refreshData() {
  const generation = watchlistGeneration;
  const attempt = ++refreshAttempt;
  const codes = state.watchlist.map((item) => item.code);
  if (!codes.length) {
    state.quotes = {};
    state.charts = {};
    applyQuotesSuccess(state, {}, Date.now(), marketPhase());
    lastFetch = state.updatedAt;
    return;
  }

  let quotesByCode;
  try {
    quotesByCode = await fetchQuotes(codes);
  } catch (error) {
    // A newer saved watchlist or refresh owns the state now; let it surface
    // errors instead of marking the newer list offline.
    if (generation !== watchlistGeneration || attempt !== refreshAttempt) return;
    throw error;
  }
  // A PUT or newer refresh started while these quotes were in flight. Dropping
  // the stale response keeps the newer quotes, updatedAt and lastFetch intact.
  if (generation !== watchlistGeneration || attempt !== refreshAttempt) return;
  pruneStateToWatchlist(state);
  const allowed = new Set(state.watchlist.map((item) => item.code));
  const quotes = Object.fromEntries(Object.entries(quotesByCode).filter(([code]) => allowed.has(code)));
  const now = Date.now();
  applyQuotesSuccess(state, quotes, now, marketPhase());
  lastFetch = now;

  const chartTtl = isTradingTime() ? CHART_TRADING_MS : CHART_IDLE_MS;
  const stale = codes.filter((code) => {
    if (chartInFlight.has(code)) return false;
    const lastAttempt = Math.max(state.charts[code]?.updatedAt || 0, chartAttemptAt.get(code) || 0);
    return now - lastAttempt >= chartTtl;
  });
  stale.forEach((code) => startChartRefresh(code));
}

// Global chart concurrency is capped at MINUTE_CONCURRENCY (3). Each code has
// at most one queued/in-flight job; queued jobs re-check the watchlist once
// they actually get a slot, so removed codes never hit the minute upstream.
function pumpChartQueue() {
  while (activeChartFetches < MINUTE_CONCURRENCY && chartQueue.length) {
    const start = chartQueue.shift();
    activeChartFetches += 1;
    start();
  }
}

function startChartRefresh(code) {
  if (chartInFlight.has(code)) return chartInFlight.get(code);
  chartAttemptAt.set(code, Date.now());
  let release;
  const slot = new Promise((resolve) => { release = resolve; });
  const job = (async () => {
    chartQueue.push(release);
    pumpChartQueue();
    await slot;
    try {
      if (stopped || !state.watchlist.some((item) => item.code === code)) return;
      chartAttemptAt.set(code, Date.now());
      const [result] = await fetchMinuteData([code]);
      if (stopped || !state.watchlist.some((item) => item.code === code)) return;
      const stamped = result.ok ? { ...result, updatedAt: Date.now() } : result;
      // A failed request keeps the previous good chart (and its old updatedAt);
      // chartAttemptAt prevents a tight retry every quote tick.
      state.charts = mergeCharts(state.charts, [stamped], state.watchlist.map((item) => item.code));
    } catch (error) {
      logError(code + " 分时接口: " + (error?.message ?? String(error)));
    } finally {
      activeChartFetches -= 1;
      pumpChartQueue();
    }
  })().finally(() => {
    chartInFlight.delete(code);
  });
  chartInFlight.set(code, job);
  return job;
}

// v4 adaptive layout: serialise desiredShapeHeight reports into throttled,
// single-flight atoll.updateNotchExperience calls. The latest desired value
// always wins; HTTP handling never awaits these RPCs.
function clearLayoutTimer() {
  if (layoutTimer) {
    clearTimeout(layoutTimer);
    layoutTimer = null;
  }
}

function clearLayoutRetryTimer() {
  if (layoutRetryTimer) {
    clearTimeout(layoutRetryTimer);
    layoutRetryTimer = null;
  }
}

function canUpdateLayout() {
  return webMode && tabPresented && client.isOpen && !stopped;
}

function armLayoutRetry() {
  if (layoutRetryTimer) return;
  layoutRetryTimer = setTimeout(() => {
    layoutRetryTimer = null;
    scheduleLayoutUpdate();
  }, LAYOUT_RETRY_MS);
}

function scheduleLayoutUpdate() {
  clearLayoutRetryTimer();
  if (desiredShapeHeight === null || !canUpdateLayout()) return;
  if (layoutInFlight) {
    // Coalesce: the in-flight call finishes first, then the latest desired
    // height is sent; intermediate values are dropped.
    layoutPending = true;
    return;
  }
  if (desiredShapeHeight === appliedShapeHeight) {
    layoutPending = false;
    return;
  }
  const now = Date.now();
  const wait = LAYOUT_MIN_INTERVAL_MS - (now - lastLayoutSentAt);
  if (wait > 0) {
    if (!layoutTimer) {
      layoutTimer = setTimeout(() => {
        layoutTimer = null;
        scheduleLayoutUpdate();
      }, wait);
    }
    return;
  }
  clearLayoutTimer();
  const shape = desiredShapeHeight;
  const descriptor = buildWebTab();
  if (!descriptor) return;
  layoutInFlight = true;
  layoutPending = false;
  lastLayoutSentAt = now;
  client.request("atoll.updateNotchExperience", { descriptor }).then(() => {
    layoutInFlight = false;
    if (stopped) return;
    appliedShapeHeight = shape;
    layoutFailedShape = null;
    layoutPending = false;
    if (desiredShapeHeight !== null && desiredShapeHeight !== appliedShapeHeight) scheduleLayoutUpdate();
  }).catch((error) => {
    layoutInFlight = false;
    if (stopped) return;
    layoutFailedShape = shape;
    layoutPending = false;
    logError("A股 tab 尺寸更新失败（" + shape + "）: " + (error?.message ?? String(error)));
    if (desiredShapeHeight !== null && desiredShapeHeight !== appliedShapeHeight) armLayoutRetry();
  });
}

async function ensureTab() {
  const hasData = state.online || state.lastSuccessAt > 0 || state.watchlist.length === 0;
  if (!hasData) return;

  if (!client.isOpen) {
    authorized = false;
    tabPresented = false;
    appliedShapeHeight = null;
    layoutPending = false;
    clearLayoutTimer();
    clearLayoutRetryTimer();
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
  const descriptor = webTab || buildFallbackTab(dataSnapshot(state).quotes);

  try {
    await client.request("atoll.presentNotchExperience", { descriptor });
    tabPresented = true;
    if (webTab) {
      appliedShapeHeight = webTab.tab.preferredHeight;
      layoutPending = false;
      layoutFailedShape = null;
      scheduleLayoutUpdate();
    }
    log(webTab ? "A股 K线面板已注册" : "A股 纯文字 tab 已注册");
  } catch (error) {
    const message = error?.message ?? String(error);
    if (webTab && /unsupported|web|content/i.test(message)) {
      webMode = false;
      appliedShapeHeight = null;
      layoutPending = false;
      clearLayoutTimer();
      clearLayoutRetryTimer();
      logError("K线 WebView 不可用，改用纯文字 tab: " + message);
      await client.request("atoll.presentNotchExperience", {
        descriptor: buildFallbackTab(dataSnapshot(state).quotes),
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
    const due = !state.lastSuccessAt || isTradingTime() || Date.now() - lastFetch >= POLL_IDLE_MS;
    if (due) {
      try {
        await refreshData();
      } catch (error) {
        markOffline(state, error);
        throw error;
      }
    }
    await ensureTab();

    if (state.lastSuccessAt && Date.now() - lastLog >= 60_000) {
      lastLog = Date.now();
      const snapshot = dataSnapshot(state);
      const summary = snapshot.quotes.slice(0, 3).map((quote) =>
        shortName(quote.name, quote.label) + " " + (Number.isFinite(quote.price) ? quote.price.toFixed(2) : "--") + " " + fmtPct(quote.pct)
      ).join(" | ");
      log((summary || "自选列表为空") + " · " + snapshot.phase);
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
  clearLayoutTimer();
  clearLayoutRetryTimer();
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
