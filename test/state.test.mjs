// Pure v3 state-transition tests for lib/state.js: watchlist-ordered /data
// snapshots, per-code quotes/charts, offline retention and pruning.
import test from "node:test";
import assert from "node:assert/strict";
import {
  createMarketState,
  dataSnapshot,
  mergeCharts,
  applyQuotesSuccess,
  markOffline,
  pruneStateToWatchlist,
} from "../lib/state.js";

const WATCHLIST = [
  { code: "sh000001", name: "上证指数", type: "ZS" },
  { code: "sh000688", name: "科创50", type: "ZS" },
  { code: "sz399006", name: "创业板指", type: "ZS" },
];
const SNAPSHOT_KEYS = ["charts", "lastError", "lastSuccessAt", "online", "phase", "quotes", "updatedAt", "watchlist"];
const QUOTE_KEYS = ["amount", "amplitude", "change", "code", "high", "label", "low", "name", "open", "pct", "previousClose", "price", "quoteTime", "volume"];
const NUMERIC_FIELDS = ["price", "previousClose", "open", "high", "low", "volume", "amount", "amplitude", "change", "pct"];

function quote(code, name, price, pct) {
  return {
    code, name, price,
    previousClose: Number((price - 1).toFixed(2)),
    open: Number((price - 0.5).toFixed(2)),
    high: Number((price + 1).toFixed(2)),
    low: Number((price - 2).toFixed(2)),
    volume: 1000, amount: 2000, amplitude: 1.2, change: 1, pct,
    quoteTime: "20261218151537",
  };
}

function chart(slot, stamp) {
  return {
    candles: [{ slot, open: 1, high: 2, low: 0.5, close: 1.5, volume: 100 }],
    minute: [["0930", 1.5, 100]],
    updatedAt: stamp,
  };
}

test("createMarketState: empty defaults and a cloned watchlist limited to code/name/type", () => {
  assert.deepEqual(createMarketState(), {
    watchlist: [],
    quotes: {},
    charts: {},
    updatedAt: 0,
    lastSuccessAt: 0,
    phase: "未开盘",
    online: false,
    lastError: "",
  });
  const input = WATCHLIST.map((item) => ({ ...item, extra: "dropped" }));
  const state = createMarketState(input);
  assert.deepEqual(state.watchlist, WATCHLIST);
  assert.notEqual(state.watchlist, input);
  assert.notEqual(state.watchlist[0], input[0]);
  input[0].name = "mutated";
  assert.equal(state.watchlist[0].name, "上证指数", "state must not alias the caller's watchlist");
});

test("dataSnapshot: empty state exposes the v3 /data contract with arrays, object charts and null error", () => {
  const snapshot = dataSnapshot(createMarketState());
  assert.deepEqual(Object.keys(snapshot).sort(), SNAPSHOT_KEYS);
  assert.deepEqual(snapshot, {
    phase: "未开盘",
    updatedAt: 0,
    lastSuccessAt: 0,
    online: false,
    lastError: null,
    watchlist: [],
    quotes: [],
    charts: {},
  });
  assert.ok(Array.isArray(snapshot.watchlist) && Array.isArray(snapshot.quotes));
  assert.equal(typeof snapshot.charts, "object");
  assert.ok(snapshot.charts !== null && !Array.isArray(snapshot.charts));
});

test("dataSnapshot: missing state throws a TypeError instead of fabricating an empty snapshot", () => {
  assert.throws(() => dataSnapshot(), TypeError);
  assert.throws(() => dataSnapshot(undefined), TypeError);
  assert.throws(() => dataSnapshot(null), TypeError);
});

test("dataSnapshot: quotes follow watchlist order; missing codes are NaN placeholders (JSON null) with shortName labels", () => {
  const state = createMarketState(WATCHLIST);
  const rawQuotes = {
    sz399006: quote("sz399006", "创业板指数", 2456.78, 0),
    sh000001: quote("sh000001", "上证指数", 3619.74, 0.1),
    sh600519: quote("sh600519", "贵州茅台", 1234.56, 1.01),
  };
  applyQuotesSuccess(state, rawQuotes, 1000, "交易中");
  const snapshot = dataSnapshot(state);
  assert.deepEqual(snapshot.watchlist, WATCHLIST);
  assert.deepEqual(snapshot.quotes.map((item) => item.code), ["sh000001", "sh000688", "sz399006"], "watchlist order wins, unknown codes are dropped");
  assert.deepEqual(snapshot.quotes[0], { ...rawQuotes.sh000001, label: "上证" });
  assert.deepEqual(snapshot.quotes[2], { ...rawQuotes.sz399006, label: "创业板" });
  assert.notEqual(snapshot.quotes[0], rawQuotes.sh000001, "snapshot quotes are copies, not live stored objects");
  const missing = snapshot.quotes[1];
  assert.deepEqual(Object.keys(missing).sort(), QUOTE_KEYS);
  assert.equal(missing.code, "sh000688");
  assert.equal(missing.name, "科创50");
  assert.equal(missing.label, "科创50");
  assert.equal(missing.quoteTime, "");
  for (const key of NUMERIC_FIELDS) assert.ok(Number.isNaN(missing[key]), key + " of a missing quote must be NaN");
  const serialized = JSON.parse(JSON.stringify(snapshot));
  for (const key of NUMERIC_FIELDS) assert.equal(serialized.quotes[1][key], null, key + " must serialize as JSON null");
  assert.ok(!JSON.stringify(snapshot).includes("NaN"), "no raw NaN leaks into the JSON payload");
  // Stored quote without a name falls back to the watchlist name and still fills every missing field.
  applyQuotesSuccess(state, { sh000001: { code: "sh000001", price: 3600, pct: 0.5 } }, 1500, "交易中");
  const partial = dataSnapshot(state).quotes[0];
  assert.equal(partial.name, "上证指数");
  assert.equal(partial.label, "上证");
  assert.equal(partial.price, 3600);
  assert.equal(partial.pct, 0.5);
  assert.ok(Number.isNaN(partial.previousClose) && Number.isNaN(partial.volume));
});

test("dataSnapshot: charts are keyed by code, normalized to candles/minute/updatedAt, and copied", () => {
  const state = createMarketState(WATCHLIST);
  state.charts = {
    sh000001: chart(0, 111),
    sz399006: { candles: null },
    sh000688: { candles: undefined, minute: undefined, updatedAt: 0 },
  };
  const snapshot = dataSnapshot(state);
  assert.deepEqual(snapshot.charts.sh000001, chart(0, 111));
  assert.deepEqual(snapshot.charts.sz399006, { candles: [], minute: [], updatedAt: 0 });
  assert.deepEqual(snapshot.charts.sh000688, { candles: [], minute: [], updatedAt: 0 });
  assert.notEqual(snapshot.charts, state.charts);
  assert.notEqual(snapshot.charts.sh000001, state.charts.sh000001);
});

test("applyQuotesSuccess and markOffline: timestamps/phase/online/error semantics and retention of last good data", () => {
  const state = createMarketState(WATCHLIST);
  const first = { sh000001: quote("sh000001", "上证指数", 3619.74, 0.1) };
  applyQuotesSuccess(state, first, 1000, "交易中");
  assert.notEqual(state.quotes, first, "state owns its quotes map");
  assert.deepEqual(state.quotes, first);
  assert.equal(state.updatedAt, 1000);
  assert.equal(state.lastSuccessAt, 1000);
  assert.equal(state.phase, "交易中");
  assert.equal(state.online, true);
  assert.equal(state.lastError, "");
  assert.equal(dataSnapshot(state).lastError, null);

  markOffline(state, new Error("行情接口 HTTP 502"));
  assert.equal(state.online, false);
  assert.equal(state.lastError, "行情接口 HTTP 502");
  assert.deepEqual(state.quotes, first, "offline keeps last good quotes");
  assert.equal(state.updatedAt, 1000);
  assert.equal(state.lastSuccessAt, 1000);
  assert.equal(state.phase, "交易中");
  let snapshot = dataSnapshot(state);
  assert.equal(snapshot.online, false);
  assert.equal(snapshot.lastError, "行情接口 HTTP 502");
  assert.equal(snapshot.updatedAt, 1000);
  assert.equal(snapshot.lastSuccessAt, 1000);
  assert.equal(snapshot.quotes[0].price, 3619.74);

  markOffline(state, { message: "JSON parse failed" });
  assert.equal(state.lastError, "JSON parse failed");
  assert.equal(state.online, false);
  markOffline(state, "network down");
  assert.equal(state.lastError, "network down");
  assert.deepEqual(state.quotes, first);

  const second = { sz399006: quote("sz399006", "创业板指数", 2456.78, 0) };
  applyQuotesSuccess(state, second, 2000, "已收盘");
  assert.deepEqual(state.quotes, second, "successful poll replaces quotes with the new payload");
  assert.equal(state.updatedAt, 2000);
  assert.equal(state.lastSuccessAt, 2000);
  assert.equal(state.phase, "已收盘");
  assert.equal(state.online, true);
  assert.equal(state.lastError, "", "success clears the previous error");
  snapshot = dataSnapshot(state);
  assert.equal(snapshot.lastError, null);
  assert.ok(Number.isNaN(snapshot.quotes[0].price), "codes absent from the new map fall back to placeholders");
  assert.equal(snapshot.quotes[2].price, 2456.78);
});

test("mergeCharts: ok replaces with updatedAt, failure keeps the old chart, removed codes disappear", () => {
  const oldSh = chart(0, 100);
  const oldStar = chart(1, 200);
  const oldGem = chart(2, 300);
  const oldMoutai = chart(3, 400);
  const previous = { sh000001: oldSh, sh000688: oldStar, sz399006: oldGem, sh600519: oldMoutai };
  const before = JSON.stringify(previous);
  const newCandles = [{ slot: 7, open: 9, high: 9, low: 9, close: 9, volume: 1 }];
  const newMinute = [["0930", 9, 90]];
  const merged = mergeCharts(previous, [
    { code: "sh000001", ok: true, candles: newCandles, minute: newMinute, updatedAt: 500 },
    { code: "sh000688", ok: false, candles: [{ slot: 99 }], minute: [["1500", 999, 999]], updatedAt: 999 },
    { code: "sh600519", ok: true, candles: newCandles, minute: newMinute, updatedAt: 600 },
  ], ["sh000001", "sh000688", "sz399006"]);
  assert.deepEqual(Object.keys(merged).sort(), ["sh000001", "sh000688", "sz399006"], "codes outside the watchlist are dropped");
  assert.deepEqual(merged.sh000001, { candles: newCandles, minute: newMinute, updatedAt: 500 });
  assert.deepEqual(merged.sh000688, oldStar, "failed result keeps the previous chart and its timestamp");
  assert.deepEqual(merged.sz399006, oldGem, "absent result keeps the previous chart");
  assert.equal(JSON.stringify(previous), before, "previous charts must not be mutated");
  assert.notEqual(merged, previous);
  assert.notEqual(merged.sh000001, previous.sh000001);
});

test("mergeCharts: ok empty arrays clear a stale chart; codes may be {code} objects; missing stamps fall back", () => {
  const oldSh = chart(0, 100);
  const oldGem = chart(2, 300);
  const previous = { sh000001: oldSh, sz399006: oldGem };
  const newCandles = [{ slot: 7, open: 9, high: 9, low: 9, close: 9, volume: 1 }];
  const newMinute = [["0930", 9, 90]];
  const viaObjects = mergeCharts(previous, [
    { code: "sh000001", ok: true, candles: [], minute: [], updatedAt: 700 },
    { code: "sz399006", ok: true, candles: newCandles, minute: newMinute },
  ], [{ code: "sh000001" }, { code: "sh000688" }, { code: "sz399006" }]);
  assert.deepEqual(Object.keys(viaObjects).sort(), ["sh000001", "sh000688", "sz399006"]);
  assert.deepEqual(viaObjects.sh000001, { candles: [], minute: [], updatedAt: 700 }, "an ok empty payload replaces stale data");
  assert.deepEqual(viaObjects.sh000688, { candles: [], minute: [], updatedAt: 0 }, "no previous and no result yields an empty chart");
  assert.deepEqual(viaObjects.sz399006, { candles: newCandles, minute: newMinute, updatedAt: 300 }, "missing updatedAt keeps the previous stamp");
  assert.deepEqual(oldSh, chart(0, 100));
});

test("mergeCharts: missing previous state yields empties for failed slots and accepts successful ones", () => {
  const newCandles = [{ slot: 0, open: 10, high: 11, low: 9, close: 10.5, volume: 500 }];
  const newMinute = [["0930", 10.5, 500]];
  const fresh = mergeCharts(null, [
    { code: "sh000001", ok: false, candles: [{ slot: 0, open: 555 }], minute: [["0930", 555, 555]] },
    { code: "sh000688", ok: true, candles: newCandles, minute: newMinute },
    { code: "sz399006", ok: true, candles: null, minute: undefined, updatedAt: 42 },
  ], ["sh000001", "sh000688", "sz399006"]);
  assert.deepEqual(fresh, {
    sh000001: { candles: [], minute: [], updatedAt: 0 },
    sh000688: { candles: newCandles, minute: newMinute, updatedAt: 0 },
    sz399006: { candles: [], minute: [], updatedAt: 42 },
  });
  assert.deepEqual(mergeCharts(null, [{ code: "sh000001", ok: true, updatedAt: 9 }], []), {}, "no codes means no charts");
  assert.deepEqual(mergeCharts(), {});
});

test("pruneStateToWatchlist: drops quotes and charts for codes no longer in the watchlist", () => {
  const state = createMarketState([WATCHLIST[0], WATCHLIST[2]]);
  state.quotes = {
    sh000001: { code: "sh000001", price: 1 },
    sh000688: { code: "sh000688", price: 2 },
    sz399006: { code: "sz399006", price: 3 },
    sh600519: { code: "sh600519", price: 4 },
  };
  state.charts = {
    sh000001: chart(0, 100),
    sh000688: chart(1, 200),
    sz399006: chart(2, 300),
    sh600519: chart(3, 400),
  };
  const returned = pruneStateToWatchlist(state);
  assert.equal(returned, state);
  assert.deepEqual(Object.keys(state.quotes).sort(), ["sh000001", "sz399006"]);
  assert.deepEqual(Object.keys(state.charts).sort(), ["sh000001", "sz399006"]);
  state.watchlist = [];
  pruneStateToWatchlist(state);
  assert.deepEqual(state.quotes, {});
  assert.deepEqual(state.charts, {});
  assert.deepEqual(pruneStateToWatchlist(createMarketState()), { watchlist: [], quotes: {}, charts: {}, updatedAt: 0, lastSuccessAt: 0, phase: "未开盘", online: false, lastError: "" });
});

test("v3 integration through pure state: add/remove keeps snapshot aligned, failures retain data, empty list is online", () => {
  const state = createMarketState(WATCHLIST);
  state.charts = mergeCharts({}, [
    { code: "sh000001", ok: true, ...chart(0, 100) },
    { code: "sh000688", ok: true, ...chart(1, 100) },
    { code: "sz399006", ok: true, ...chart(2, 100) },
  ], WATCHLIST.map((item) => item.code));
  const quotes = {
    sh000001: quote("sh000001", "上证指数", 3619.74, 0.1),
    sh000688: quote("sh000688", "科创50指数", 1320.5, -1.46),
    sz399006: quote("sz399006", "创业板指数", 2456.78, 0),
  };
  applyQuotesSuccess(state, quotes, 1000, "交易中");

  // 1) Add a stock: charts and quotes follow the new watchlist order.
  state.watchlist.push({ code: "sh600519", name: "贵州茅台", type: "GP-A" });
  const codes1 = state.watchlist.map((item) => item.code);
  state.charts = mergeCharts(state.charts, [
    { code: "sh600519", ok: true, candles: [{ slot: 0, open: 1200, high: 1250, low: 1190, close: 1234.56, volume: 10 }], minute: [["0930", 1234.56, 10]], updatedAt: 2000 },
  ], codes1);
  applyQuotesSuccess(state, { ...quotes, sh600519: quote("sh600519", "贵州茅台", 1234.56, 1.01) }, 2000, "交易中");
  let snap = dataSnapshot(state);
  assert.deepEqual(snap.watchlist.map((item) => item.code), ["sh000001", "sh000688", "sz399006", "sh600519"]);
  assert.deepEqual(snap.quotes.map((item) => item.code), codes1);
  assert.equal(snap.quotes[3].label, "贵州茅台");
  assert.deepEqual(Object.keys(snap.charts).sort(), [...codes1].sort());

  // 2) Quote poll fails: offline, old quotes/charts stay visible.
  markOffline(state, new Error("行情接口 HTTP 502"));
  snap = dataSnapshot(state);
  assert.equal(snap.online, false);
  assert.equal(snap.lastError, "行情接口 HTTP 502");
  assert.equal(snap.updatedAt, 2000);
  assert.equal(snap.lastSuccessAt, 2000);
  assert.equal(snap.quotes[3].price, 1234.56);
  assert.equal(snap.charts.sh600519.updatedAt, 2000);

  // 3) Remove two codes: prune + mergeCharts drop their charts; snapshot narrows.
  state.watchlist = state.watchlist.filter((item) => item.code === "sh000688" || item.code === "sz399006");
  pruneStateToWatchlist(state);
  const remaining = state.watchlist.map((item) => item.code);
  state.charts = mergeCharts(state.charts, [], remaining);
  snap = dataSnapshot(state);
  assert.deepEqual(snap.watchlist.map((item) => item.code), ["sh000688", "sz399006"]);
  assert.deepEqual(snap.quotes.map((item) => item.code), ["sh000688", "sz399006"]);
  assert.deepEqual(Object.keys(snap.charts).sort(), ["sh000688", "sz399006"]);
  assert.equal(snap.online, false, "removal does not fake a successful refresh");

  // 4) Empty watchlist: refreshData's empty path marks online with empty data.
  state.watchlist = [];
  pruneStateToWatchlist(state);
  state.charts = mergeCharts(state.charts, [], []);
  applyQuotesSuccess(state, {}, 3000, "已收盘");
  snap = dataSnapshot(state);
  assert.deepEqual(snap.watchlist, []);
  assert.deepEqual(snap.quotes, []);
  assert.deepEqual(snap.charts, {});
  assert.equal(snap.online, true);
  assert.equal(snap.updatedAt, 3000);
  assert.equal(snap.lastError, null);
  assert.equal(snap.phase, "已收盘");
});
