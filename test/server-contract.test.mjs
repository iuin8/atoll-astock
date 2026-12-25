// Static server contract + pure-module wiring checks for index.js and lib/.
// Does not import index.js (it starts polling/RPC); live HTTP behavior is covered in server-api.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { parseQuoteMap, parseQuoteText } from "../lib/market.js";
import { createMarketState, dataSnapshot, applyQuotesSuccess, markOffline } from "../lib/state.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const INDEX_PATH = resolve(ROOT, "index.js");
const LIB_FILES = ["market.js", "state.js", "watchlist.js", "watchlist-store.js", "search.js"];
const indexSource = readFileSync(INDEX_PATH, "utf8");
const SNAPSHOT_KEYS = ["charts", "lastError", "lastSuccessAt", "online", "phase", "quotes", "updatedAt", "watchlist"];

function quoteFields(code, overrides = {}) {
  const fields = Array.from({ length: 48 }, () => "");
  fields[1] = "上证指数";
  fields[3] = "3619.74";
  fields[4] = "3616.04";
  fields[5] = "3612.00";
  fields[30] = "20261218151537";
  fields[31] = "3.70";
  fields[32] = "0.10";
  fields[33] = "3641.24";
  fields[34] = "3605.50";
  fields[36] = "456789000";
  fields[37] = "5678900";
  fields[43] = "0.99";
  for (const [index, value] of Object.entries(overrides)) fields[Number(index)] = value;
  return 'v_' + code + '="' + fields.join("~") + '";';
}

test("node --check passes for index.js and every lib module", () => {
  for (const file of [INDEX_PATH, ...LIB_FILES.map((name) => resolve(ROOT, "lib", name))]) {
    const result = spawnSync(process.execPath, ["--check", file], { cwd: ROOT, encoding: "utf8" });
    assert.equal(result.status, 0, file + " failed syntax check:\n" + result.stderr);
  }
});

test("index.js delegates market/state/watchlist/search logic to lib/ instead of duplicating it", () => {
  for (const name of ["market.js", "state.js", "watchlist.js", "watchlist-store.js", "search.js"]) {
    assert.match(indexSource, new RegExp("from\\s+[\\\"']\\./lib/" + name.replace(".", "\\.") + "[\\\"']"), "index.js must import lib/" + name);
  }
  for (const fn of ["marketPhase", "isTradingTime", "buildCandles", "parseMinutePoints", "parseQuoteMap", "minuteLabel", "fmtPct", "shortName"]) {
    assert.match(indexSource, new RegExp("\\b" + fn + "\\b"), "index.js should use " + fn);
    assert.doesNotMatch(indexSource, new RegExp("\\bfunction\\s+" + fn + "\\s*\\("), fn + " must live in lib/market.js only");
  }
  for (const fn of ["createMarketState", "dataSnapshot", "mergeCharts", "applyQuotesSuccess", "markOffline", "pruneStateToWatchlist"]) {
    assert.match(indexSource, new RegExp("\\b" + fn + "\\s*\\("), "index.js should call " + fn);
    assert.doesNotMatch(indexSource, new RegExp("\\bfunction\\s+" + fn + "\\s*\\("), fn + " must live in lib/state.js only");
  }
  for (const fn of ["validateWatchlist", "normalizeCode"]) {
    assert.doesNotMatch(indexSource, new RegExp("\\bfunction\\s+" + fn + "\\s*\\("), fn + " must live in lib/watchlist.js only");
  }
  assert.match(indexSource, /\bvalidateWatchlist\s*\(\s*payload\s*\)/, "PUT validates the parsed payload with validateWatchlist");
  assert.match(indexSource, /\bloadWatchlist\s*\(\s*watchlistDir\s*\)/, "startup loads the persisted watchlist");
  assert.match(indexSource, /\bsaveWatchlist\s*\(\s*watchlistDir\s*,\s*checked\.items\s*\)/, "PUT persists the validated items");
  assert.match(indexSource, /\bdefaultWatchlistDir\s*\(\s*\)/, "startup resolves the watchlist directory through defaultWatchlistDir");
  assert.match(indexSource, /\bparseSmartbox\s*\(/, "search responses must be parsed by lib/search.js");
  assert.match(indexSource, /\bsmartboxUrl\s*\(\s*query\s*\)/, "search URLs must be built by lib/search.js");
  assert.match(indexSource, /const\s+state\s*=\s*createMarketState\(\s*storedWatchlist\.items\s*\)/, "state starts with the persisted watchlist items");
  assert.match(indexSource, /\bdataSnapshot\s*\(\s*state\s*\)/, "snapshots always serialize the live state");
  assert.match(indexSource, /state\.charts\s*=\s*mergeCharts\s*\(\s*state\.charts\s*,\s*\[\s*stamped\s*\]\s*,\s*state\.watchlist\.map\(/, "chart refresh goes through mergeCharts with the live watchlist order");
  assert.match(indexSource, /\bapplyQuotesSuccess\s*\(\s*state\s*,\s*quotes\s*,\s*now\s*,\s*marketPhase\(\s*\)\s*\)/, "quote success goes through applyQuotesSuccess");
  assert.match(indexSource, /\bmarkOffline\s*\(\s*state\s*,\s*error\s*\)/, "failures go through markOffline");
  assert.match(indexSource, /\bpruneStateToWatchlist\s*\(\s*state\s*\)/, "watchlist changes prune stale state");
  assert.doesNotMatch(indexSource, /\bmergeMinuteData\b/, "v2 mergeMinuteData must not linger in the v3 server");
});

test("v4 web tab: dynamic shape/page pair from the page-reported desired height (bootstrap 420, no 420 host cap) and local-only contentOnly", () => {
  const webBlock = indexSource.slice(indexSource.indexOf("function buildWebTab"), indexSource.indexOf("function sendJson"));
  assert.ok(webBlock.length > 100, "buildWebTab source not found");
  const expectedConstants = {
    INITIAL_SHAPE_HEIGHT: 420,
    MIN_SHAPE_HEIGHT: 160,
    MAX_SHAPE_HEIGHT: 4000,
    TAB_CHROME_HEIGHT: 60,
    MIN_PAGE_HEIGHT: 120,
    MAX_LAYOUT_BODY_BYTES: 1024,
    LAYOUT_MIN_INTERVAL_MS: 120,
    LAYOUT_RETRY_MS: 3000,
  };
  for (const [name, value] of Object.entries(expectedConstants)) {
    const match = new RegExp("\\b" + name + "\\s*=\\s*([\\d_]+)").exec(indexSource);
    assert.ok(match, name + " constant is required");
    assert.equal(Number(match[1].replace(/_/g, "")), value, name + " value");
  }
  assert.match(webBlock, /const\s+shapeHeight\s*=\s*desiredShapeHeight\s*\?\?\s*INITIAL_SHAPE_HEIGHT\s*;/, "tab height comes from the reported desiredShapeHeight with bootstrap fallback");
  assert.match(webBlock, /const\s+pageHeight\s*=\s*Math\.max\(\s*MIN_PAGE_HEIGHT\s*,\s*shapeHeight\s*-\s*TAB_CHROME_HEIGHT\s*\)\s*;/, "page fallback height tracks shape minus host chrome");
  const tabBlock = webBlock.slice(webBlock.indexOf("tab: {"), webBlock.indexOf("webContent: {"));
  const webContentBlock = webBlock.slice(webBlock.indexOf("webContent: {"));
  assert.match(tabBlock, /\bpreferredHeight\s*:\s*shapeHeight\b/, "tab.preferredHeight uses the dynamic shapeHeight");
  assert.match(webContentBlock, /\bpreferredHeight\s*:\s*pageHeight\b/, "webContent.preferredHeight uses the dynamic pageHeight");
  assert.doesNotMatch(webBlock, /\bpreferredHeight\s*:\s*\d+/, "no hard-coded preferredHeight in buildWebTab");
  assert.doesNotMatch(webBlock, /\b(?:shapeHeight|pageHeight)\s*=\s*(?:Math\.min|Math\.max)\([^)]*\b420\b/, "420 is not a cap on the height resolution");
  assert.doesNotMatch(indexSource, /\bpreferredHeight\s*:\s*(?:168|228|348)\b/, "legacy or outdated host height remains");
  assert.match(webBlock, /\ballowLocalhostRequests\s*:\s*true\b/);
  assert.match(webBlock, /\ballowRemoteRequests\s*:\s*false\b/);
  assert.match(webBlock, /\bcontentLayout\s*:\s*["']contentOnly["']/);
});

test("v4 /api/layout and dynamic atoll.updateNotchExperience wiring: immediate 200, validated rounded height, throttled single-flight latest-wins, retry on failure", () => {
  assert.match(indexSource, /req\.method\s*===\s*["']POST["']\s*&&\s*url\.pathname\s*===\s*["']\/api\/layout["']/, "POST /api/layout route is wired");
  assert.match(indexSource, /const\s+shape\s*=\s*Math\.round\(\s*value\s*\)\s*;/, "accepted height is rounded to an integer");
  assert.match(indexSource, /sendJson\(\s*res\s*,\s*200\s*,\s*\{\s*ok\s*:\s*true\s*,\s*desiredShapeHeight\s*:\s*shape\s*\}\s*,\s*req\s*\)/, "layout ack returns { ok:true, desiredShapeHeight: <rounded shape> }");
  const handler = indexSource.slice(indexSource.indexOf("function handleLayout"), indexSource.indexOf("function startDashboard"));
  assert.ok(handler.length > 100, "handleLayout source not found");
  const at = (pattern) => { const found = handler.search(pattern); assert.ok(found >= 0, "missing layout guard " + pattern); return found; };
  const ctAt = at(/application\/json/);
  const bodyAt = at(/readBody\(\s*req\s*,\s*MAX_LAYOUT_BODY_BYTES\s*\)/);
  const parseAt = at(/JSON\.parse\(\s*raw\s*\)/);
  const finiteAt = at(/Number\.isFinite\(\s*value\s*\)/);
  const boundsAt = at(/MIN_SHAPE_HEIGHT|MAX_SHAPE_HEIGHT/);
  const roundAt = at(/Math\.round\(\s*value\s*\)/);
  const desiredAt = at(/desiredShapeHeight\s*=\s*shape/);
  const scheduleAt = at(/scheduleLayoutUpdate\(\s*\)/);
  const ackAt = at(/sendJson\(\s*res\s*,\s*200\s*,\s*\{\s*ok\s*:\s*true\s*,\s*desiredShapeHeight\s*:\s*shape\s*\}/);
  assert.ok(ctAt < bodyAt && bodyAt < parseAt && parseAt < finiteAt && finiteAt < roundAt && roundAt < desiredAt && desiredAt < scheduleAt && scheduleAt <= ackAt, "layout handler validates Content-Type -> body(1024) -> JSON -> finite bounds -> round -> store -> schedule -> 200 ack");
  for (const code of [415, 413, 400, 200]) assert.match(handler, new RegExp("sendJson\\(\\s*res\\s*,\\s*" + code + "\\b"), "layout handler must return HTTP " + code);
  assert.doesNotMatch(handler, /await\s+client\.request|await\s+scheduleLayoutUpdate|updateNotchExperience/.test(handler) ? /await\s+client\.request|await\s+scheduleLayoutUpdate/ : /$^/, "POST /api/layout never awaits RPC or layout scheduling");
  assert.doesNotMatch(handler, /420/, "/api/layout does not use a 420 cap");
  const scheduleBody = indexSource.slice(indexSource.indexOf("function scheduleLayoutUpdate"), indexSource.indexOf("async function ensureTab"));
  assert.match(indexSource, /function\s+canUpdateLayout\s*\(\s*\)\s*\{[^}]*return\s+webMode\s*&&\s*tabPresented\s*&&\s*client\.isOpen\s*&&\s*!stopped/s, "updates require webMode + presented tab + open client");
  assert.match(scheduleBody, /if\s*\(\s*desiredShapeHeight\s*===\s*appliedShapeHeight\s*\)/, "same desired/applied height is deduplicated");
  assert.match(scheduleBody, /if\s*\(\s*layoutInFlight\s*\)\s*\{[^}]*layoutPending\s*=\s*true/s, "a new value during an in-flight update is merged into pending");
  assert.match(scheduleBody, /LAYOUT_MIN_INTERVAL_MS\s*-\s*\(\s*now\s*-\s*lastLayoutSentAt\s*\)/, "layout RPCs are throttled by LAYOUT_MIN_INTERVAL_MS");
  assert.match(scheduleBody, /client\.request\(\s*["']atoll\.updateNotchExperience["']\s*,\s*\{\s*descriptor\s*\}\s*\)/, "dynamic update calls atoll.updateNotchExperience with the live descriptor");
  assert.match(scheduleBody, /layoutFailedShape\s*=\s*shape/, "failure records the failed shape");
  assert.match(scheduleBody, /armLayoutRetry\(\s*\)/, "failure retries after LAYOUT_RETRY_MS");
  assert.match(indexSource, /layoutRetryTimer\s*=\s*setTimeout\([\s\S]*?LAYOUT_RETRY_MS[\s\S]*?scheduleLayoutUpdate\(\s*\)/, "retry timer reschedules the latest desired height");
  const ensureBody = indexSource.slice(indexSource.indexOf("async function ensureTab"), indexSource.indexOf("function log("));
  assert.match(ensureBody, /tabPresented\s*=\s*true[\s\S]*?scheduleLayoutUpdate\(\s*\)/, "layout update scheduling starts after the first present");
  assert.match(indexSource, /appliedShapeHeight\s*=\s*shape/, "applied height advances only after a successful RPC");
});

test("route wiring: /data, /api/watchlist GET+PUT, /api/search, /api/layout, /viewport, /favicon.ico and local-only bind", () => {
  for (const route of ["/data", "/api/watchlist", "/api/search", "/api/layout", "/viewport", "/favicon.ico", "/index.html"]) {
    assert.ok(indexSource.includes('"' + route + '"'), "missing route " + route);
  }
  assert.match(indexSource, /JSON\.stringify\(\s*dataSnapshot\(\s*state\s*\)\s*\)/, "/data must serialize dataSnapshot(state)");
  assert.doesNotMatch(indexSource, /dataSnapshot\(\s*\)/, "dataSnapshot() without state is a runtime TypeError regression");
  assert.match(indexSource, /req\.method\s*===\s*["']PUT["']\s*&&\s*url\.pathname\s*===\s*["']\/api\/watchlist["']/);
  assert.match(indexSource, /sendJson\(\s*res\s*,\s*200\s*,\s*\{\s*items\s*:/, "GET /api/watchlist returns { items }");
  assert.match(indexSource, /sendJson\(\s*res\s*,\s*200\s*,\s*\{\s*ok\s*:\s*true\s*,\s*snapshot\s*\}\s*,\s*req\s*\)/, "successful PUT returns { ok: true, snapshot }");
  assert.match(indexSource, /sendJson\(\s*res\s*,\s*200\s*,\s*\{\s*results\s*:/, "GET /api/search returns { results }");
  assert.match(indexSource, /server\.listen\(\s*0\s*,\s*["']127\.0\.0\.1["']/, "dashboard server binds an ephemeral port on loopback only");
  assert.match(indexSource, /["']Cache-Control["']\s*:\s*["']no-store["']/, "API responses are never cached");
  assert.doesNotMatch(indexSource, /Access-Control-Allow-Origin/i, "local dashboard API must not emit a wildcard CORS header");
  assert.match(indexSource, /MAX_BODY_BYTES\s*=\s*32_?768\b/, "PUT body limit is 32 KiB");
  assert.match(indexSource, /MAX_SEARCH_QUERY\s*=\s*32\b/, "search query limit is 32 code points");
  // DNS-rebinding guard: loopback Host with the dashboard port only, checked before any route.
  const dashboardHandler = indexSource.slice(indexSource.indexOf("async function handleDashboardRequest"), indexSource.indexOf("function startDashboard"));
  const hostCheckAt = dashboardHandler.indexOf("allowedHosts");
  const routeAt = dashboardHandler.indexOf("handlePutWatchlist");
  assert.ok(hostCheckAt > 0 && routeAt > hostCheckAt, "Host guard runs before routing PUT/GET/API requests");
  assert.match(dashboardHandler, /const\s+host\s*=\s*String\(\s*req\.headers\.host\s*\|\|\s*["']{2}\s*\)\.toLowerCase\(\)/, "Host header is normalized");
  assert.match(dashboardHandler, /const\s+allowedHosts\s*=\s*\[\s*["']127\.0\.0\.1:["']\s*\+\s*dashboardPort\s*,\s*["']localhost:["']\s*\+\s*dashboardPort\s*\]/, "only loopback hosts with the dashboard port are allowed");
  assert.match(dashboardHandler, /if\s*\(\s*!allowedHosts\.includes\(\s*host\s*\)\s*\)\s*\{[^}]*sendJson\(\s*res\s*,\s*403\b/s, "unknown Host is rejected with 403");
  // Optional gzip negotiation for API responses (plain JSON without Accept-Encoding).
  assert.match(indexSource, /function\s+acceptsGzip\s*\(/, "gzip negotiation helper exists");
  assert.match(indexSource, /["']Content-Encoding["']\s*=\s*["']gzip["']|\.Content-Encoding["']?\s*=\s*["']gzip["']|Content-Encoding["']\]\s*=\s*["']gzip["']/, "gzip responses set Content-Encoding: gzip");
});

test("PUT /api/watchlist guards content-type, Origin, body size, validation and save failures", () => {
  const handler = indexSource.slice(indexSource.indexOf("async function handlePutWatchlist"), indexSource.indexOf("async function handleDashboardRequest"));
  assert.ok(handler.length > 100, "handlePutWatchlist source not found");
  const at = (pattern) => { const found = handler.search(pattern); assert.ok(found >= 0, "missing guard " + pattern); return found; };
  const contentTypeAt = at(/application\/json/);
  const originAt = at(/allowedOrigins|origin/);
  const bodyAt = at(/readBody\(\s*req\s*,\s*MAX_BODY_BYTES\s*\)/);
  const parseAt = at(/JSON\.parse\(\s*raw\s*\)/);
  const validateAt = at(/validateWatchlist\(\s*payload\s*\)/);
  const saveAt = at(/saveWatchlist\(/);
  assert.ok(contentTypeAt < originAt && originAt < bodyAt && bodyAt < parseAt && parseAt < validateAt && validateAt < saveAt, "PUT checks must run in order: content-type -> Origin -> body limit -> JSON -> validation -> save");
  for (const code of [415, 403, 413, 400, 500]) {
    assert.match(handler, new RegExp("sendJson\\(\\s*res\\s*,\\s*" + code + "\\b"), "PUT handler must return HTTP " + code);
  }
  assert.match(handler, /req\.headers\.origin/, "PUT handler reads the Origin header");
  assert.match(handler, /(?<![=!])origin\s*!==\s*undefined/, "requests without Origin are allowed, present Origin is checked");
  assert.match(handler, /http:\/\/127\.0\.0\.1:"\s*\+\s*dashboardPort/);
  assert.match(handler, /http:\/\/localhost:"\s*\+\s*dashboardPort/);
  // Saving happens before the state mutation, and the PUT is acknowledged before
  // any upstream refresh: the saved list is durable and the client must not wait
  // on quotes/charts (slow upstream refresh runs in the background).
  const saveLine = handler.indexOf("saveWatchlist(watchlistDir");
  const stateAssign = handler.indexOf("state.watchlist = checked.items");
  const ackLine = handler.indexOf("{ ok: true, snapshot }");
  const refreshLine = handler.indexOf("refreshData().catch");
  assert.ok(saveLine >= 0 && stateAssign > saveLine, "state.watchlist must only change after the file was saved");
  assert.ok(ackLine > stateAssign && refreshLine > ackLine, "PUT sends the saved snapshot before starting the background refresh");
  assert.doesNotMatch(handler, /await\s+refreshData/, "PUT must not await the upstream refresh");
  assert.match(handler, /watchlistGeneration\s*\+=\s*1/, "every saved write bumps the generation guard");
  assert.match(handler, /refreshData\(\)\.catch\(\(error\)\s*=>\s*\{/, "the background refresh handles its own failure");
  assert.match(handler, /markOffline\(\s*state\s*,\s*error\s*\)/, "background refresh failure marks offline");
  // v3 F.5 / P2-1 semantics: quotes apply first, charts refresh per code in the
  // background; a stale refresh is dropped by generation/attempt guards before it
  // can overwrite newer quotes, updatedAt or lastFetch.
  const refreshBody = indexSource.slice(indexSource.indexOf("async function refreshData"), indexSource.indexOf("function pumpChartQueue"));
  assert.match(refreshBody, /const\s+generation\s*=\s*watchlistGeneration/, "refresh captures the watchlist generation");
  assert.match(refreshBody, /const\s+attempt\s*=\s*\+\+refreshAttempt/, "refresh captures a monotonically increasing attempt");
  assert.match(refreshBody, /if\s*\(\s*generation\s*!==\s*watchlistGeneration\s*\|\|\s*attempt\s*!==\s*refreshAttempt\s*\)\s*return;/, "a stale quotes response is discarded before applying");
  assert.match(refreshBody, /quotesByCode\s*=\s*await\s+fetchQuotes\(\s*codes\s*\)/, "refresh fetches quotes for the captured codes");
  assert.match(refreshBody, /applyQuotesSuccess\(\s*state\s*,\s*quotes\s*,\s*now\s*,\s*marketPhase\(\s*\)\s*\)/, "quotes are applied on success");
  assert.match(refreshBody, /startChartRefresh\(\s*code\s*\)/, "charts refresh per stale code");
  assert.match(refreshBody, /stale\.forEach\(\(code\)\s*=>\s*startChartRefresh\(code\)\)/, "refresh schedules chart jobs without awaiting them");
  assert.match(indexSource, /function\s+pumpChartQueue\s*\(/, "global chart concurrency queue is pumped");
  assert.match(indexSource, /MINUTE_CONCURRENCY\s*=\s*3\b/, "minute fetches are capped at concurrency 3");
});

test("/data snapshot contract from lib/state: v3 keys, ordered quotes/charts and offline retention", () => {
  const state = createMarketState([
    { code: "sh000001", name: "上证指数", type: "ZS" },
    { code: "sz399006", name: "创业板指", type: "ZS" },
  ]);
  const empty = dataSnapshot(state);
  assert.deepEqual(Object.keys(empty).sort(), SNAPSHOT_KEYS);
  assert.equal(empty.online, false);
  assert.equal(empty.lastError, null);
  assert.equal(empty.lastSuccessAt, 0);
  assert.equal(empty.updatedAt, 0);
  assert.deepEqual(empty.watchlist, state.watchlist);
  assert.deepEqual(empty.quotes.map((q) => q.code), ["sh000001", "sz399006"]);
  assert.ok(empty.quotes.every((q) => Number.isNaN(q.price) && Number.isNaN(q.pct)), "unknown quotes serialize as JSON null placeholders");
  assert.deepEqual(empty.charts, {});
  applyQuotesSuccess(state, { sh000001: { code: "sh000001", name: "上证指数", price: 3619.74, pct: 0.1 } }, 123456, "交易中");
  state.charts.sh000001 = { candles: [{ slot: 0, open: 1, high: 2, low: 1, close: 2, volume: 3 }], minute: [["0930", 1, 3]], updatedAt: 654 };
  const online = dataSnapshot(state);
  assert.equal(online.online, true);
  assert.equal(online.updatedAt, 123456);
  assert.equal(online.lastSuccessAt, 123456);
  assert.equal(online.lastError, null);
  assert.equal(online.phase, "交易中");
  assert.equal(online.quotes[0].price, 3619.74);
  assert.equal(online.quotes[0].label, "上证");
  assert.equal(online.charts.sh000001.updatedAt, 654);
  markOffline(state, new Error("行情接口 HTTP 502"));
  const offline = dataSnapshot(state);
  assert.equal(offline.online, false);
  assert.equal(offline.lastError, "行情接口 HTTP 502");
  assert.equal(offline.updatedAt, 123456, "offline snapshot retains the last good data");
  assert.equal(offline.quotes[0].price, 3619.74);
  assert.equal(offline.charts.sh000001.updatedAt, 654);
  const routeIndex = indexSource.indexOf('url.pathname === "/data"');
  assert.ok(routeIndex > 0, "the /data route must stay wired");
  const route = indexSource.slice(Math.max(0, routeIndex - 40), routeIndex + 220);
  assert.match(route, /JSON\.stringify\(\s*dataSnapshot\(\s*state\s*\)\s*\)/);
});

test("regression: dataSnapshot requires a state argument and index.js never calls it without one", () => {
  assert.throws(() => dataSnapshot(), TypeError);
  assert.throws(() => dataSnapshot(undefined), TypeError);
  assert.throws(() => dataSnapshot(null), TypeError);
  assert.doesNotMatch(indexSource, /dataSnapshot\(\s*\)/);
});

test("/data quote fields remain available for the UI formatters via lib/market parseQuoteMap/parseQuoteText", () => {
  const quoteKeys = ["code", "name", "label", "price", "previousClose", "open", "high", "low", "volume", "amount", "amplitude", "change", "pct", "quoteTime"];
  const text = quoteFields("sh000001");
  const parsed = parseQuoteText(text)[0];
  for (const field of quoteKeys) assert.ok(field in parsed, "parsed quote is missing field " + field);
  assert.equal(parsed.code, "sh000001");
  assert.equal(parsed.price, 3619.74);
  assert.equal(parsed.previousClose, 3616.04);
  assert.equal(parsed.quoteTime, "20261218151537");
  assert.equal(parsed.pct, 0.1);
  assert.equal(parsed.label, "上证");
  const map = parseQuoteMap(quoteFields("sz399006", { 1: "创业板指数", 3: "2456.78", 32: "0.00", 31: "0.00" }));
  assert.deepEqual(Object.keys(map), ["sz399006"]);
  assert.equal(map.sz399006.price, 2456.78);
  assert.equal(map.sz399006.pct, 0);
  const custom = parseQuoteText(text, [{ code: "sh000001", label: "上证" }, "sz399006"]);
  assert.deepEqual(custom.map((q) => q.code), ["sh000001", "sz399006"]);
  assert.equal(custom[0].label, "上证");
  assert.ok(Number.isNaN(custom[1].price) && Number.isNaN(custom[1].pct), "missing custom code is a NaN placeholder row");
  const missing = parseQuoteText(quoteFields("sh000001", { 3: "", 4: "", 32: "" }))[0];
  assert.ok(Number.isNaN(missing.price) && Number.isNaN(missing.previousClose) && Number.isNaN(missing.pct));
  assert.equal(JSON.parse(JSON.stringify(missing)).pct, null);
});
