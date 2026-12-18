// Pure state-transition tests for lib/state.js: the server's /data snapshot and
// P1 data-retention rules (quotes failure / per-index minute failure).
import test from "node:test";
import assert from "node:assert/strict";
import {
  createMarketState,
  dataSnapshot,
  mergeMinuteData,
  applyQuotesSuccess,
  markOffline,
} from "../lib/state.js";

const SNAPSHOT_KEYS = ["candles", "lastError", "lastSuccessAt", "minute", "online", "phase", "quotes", "updatedAt"];
const QUOTES = [{ code: "sh000001", price: 3619.74, pct: 0.1 }];
const CHARTS = [[{ slot: 0, open: 1, high: 2, low: 0.5, close: 1.5, volume: 100 }]];
const MINUTES = [[["0930", 1.5, 100]]];

test("createMarketState: starts empty, offline, with zero timestamps and no error", () => {
  assert.deepEqual(createMarketState(), {
    quotes: null,
    candles: null,
    minute: null,
    updatedAt: 0,
    lastSuccessAt: 0,
    phase: "未开盘",
    online: false,
    lastError: "",
  });
});

test("dataSnapshot: empty state exposes the full /data contract with arrays and null error", () => {
  const snapshot = dataSnapshot(createMarketState());
  assert.deepEqual(Object.keys(snapshot).sort(), SNAPSHOT_KEYS);
  assert.deepEqual(snapshot, {
    phase: "未开盘",
    updatedAt: 0,
    lastSuccessAt: 0,
    online: false,
    lastError: null,
    quotes: [],
    candles: [],
    minute: [],
  });
  assert.ok(Array.isArray(snapshot.quotes) && Array.isArray(snapshot.candles) && Array.isArray(snapshot.minute));
});

test("dataSnapshot: missing state throws a TypeError instead of returning a fabricated/empty snapshot", () => {
  assert.throws(() => dataSnapshot(), TypeError);
  assert.throws(() => dataSnapshot(undefined), TypeError);
  assert.throws(() => dataSnapshot(null), TypeError);
});

test("dataSnapshot: populated state keeps quotes/charts/timestamps and passes lastError through", () => {
  const state = createMarketState();
  applyQuotesSuccess(state, QUOTES, 1_700_000_000_000, "交易中");
  state.candles = CHARTS;
  state.minute = MINUTES;
  let snapshot = dataSnapshot(state);
  assert.equal(snapshot.phase, "交易中");
  assert.equal(snapshot.updatedAt, 1_700_000_000_000);
  assert.equal(snapshot.lastSuccessAt, 1_700_000_000_000);
  assert.equal(snapshot.online, true);
  assert.equal(snapshot.lastError, null);
  assert.equal(snapshot.quotes, QUOTES);
  assert.equal(snapshot.candles, CHARTS);
  assert.equal(snapshot.minute, MINUTES);
  markOffline(state, new Error("行情接口 HTTP 502"));
  snapshot = dataSnapshot(state);
  assert.equal(snapshot.online, false);
  assert.equal(snapshot.lastError, "行情接口 HTTP 502");
  assert.equal(snapshot.phase, "交易中", "markOffline must not erase the last known phase");
  assert.equal(snapshot.updatedAt, 1_700_000_000_000);
  assert.equal(snapshot.lastSuccessAt, 1_700_000_000_000);
  assert.equal(snapshot.quotes, QUOTES);
  assert.equal(snapshot.candles, CHARTS);
  assert.equal(snapshot.minute, MINUTES);
});

test("applyQuotesSuccess: marks online, updates updatedAt + lastSuccessAt + phase, uses new quotes and clears lastError", () => {
  const state = createMarketState();
  const first = [{ code: "sh000001", price: 3600 }];
  const second = [{ code: "sh000001", price: 3620 }];
  applyQuotesSuccess(state, first, 1000, "交易中");
  assert.equal(state.quotes, first);
  assert.equal(state.updatedAt, 1000);
  assert.equal(state.lastSuccessAt, 1000);
  assert.equal(state.phase, "交易中");
  assert.equal(state.online, true);
  assert.equal(state.lastError, "");
  markOffline(state, new Error("timeout"));
  assert.equal(state.online, false);
  assert.equal(state.lastError, "timeout");
  applyQuotesSuccess(state, second, 2000, "已收盘");
  assert.equal(state.quotes, second, "successful poll replaces quotes with the new payload");
  assert.equal(state.updatedAt, 2000);
  assert.equal(state.lastSuccessAt, 2000);
  assert.equal(state.phase, "已收盘");
  assert.equal(state.online, true);
  assert.equal(state.lastError, "", "a successful poll clears the previous error");
  assert.equal(dataSnapshot(state).lastError, null);
});

test("markOffline: sets online=false + lastError from Error/message and preserves old quotes, charts and timestamps", () => {
  const state = createMarketState();
  applyQuotesSuccess(state, QUOTES, 5000, "已收盘");
  state.candles = CHARTS;
  state.minute = MINUTES;
  markOffline(state, new Error("行情接口 HTTP 502"));
  assert.equal(state.online, false);
  assert.equal(state.lastError, "行情接口 HTTP 502");
  assert.equal(state.quotes, QUOTES);
  assert.equal(state.candles, CHARTS);
  assert.equal(state.minute, MINUTES);
  assert.equal(state.updatedAt, 5000);
  assert.equal(state.lastSuccessAt, 5000);
  assert.equal(state.phase, "已收盘");
  markOffline(state, { message: "JSON parse failed" });
  assert.equal(state.lastError, "JSON parse failed");
  assert.equal(state.online, false);
  markOffline(state, "network down");
  assert.equal(state.lastError, "network down");
  assert.equal(state.quotes, QUOTES);
  const empty = createMarketState();
  markOffline(empty, new Error("first request failed"));
  assert.equal(empty.online, false);
  assert.equal(empty.lastError, "first request failed");
  assert.deepEqual(dataSnapshot(empty), {
    phase: "未开盘", updatedAt: 0, lastSuccessAt: 0, online: false, lastError: "first request failed", quotes: [], candles: [], minute: [],
  });
});

test("mergeMinuteData: one index failing keeps that index's previous candles/minute while successful indices replace theirs", () => {
  const prevCandles = [[{ slot: 0, open: 1 }], [{ slot: 0, open: 2 }], [{ slot: 0, open: 3 }]];
  const prevMinute = [[["0930", 1, 10]], [["0930", 2, 20]], [["0930", 3, 30]]];
  const newC0 = [{ slot: 0, open: 9 }];
  const newM0 = [["0930", 9, 90]];
  const newC2 = [{ slot: 15, open: 7 }];
  const newM2 = [["1500", 7, 70]];
  const before = JSON.stringify({ prevCandles, prevMinute });
  const result = mergeMinuteData(prevCandles, prevMinute, [
    { ok: true, candles: newC0, minute: newM0 },
    { ok: false, candles: [{ slot: 0, open: 999 }], minute: [["0930", 999, 999]] }, // failed payload must be ignored
    { ok: true, candles: newC2, minute: newM2 },
  ], 3);
  assert.deepEqual(result.candles, [newC0, prevCandles[1], newC2]);
  assert.deepEqual(result.minute, [newM0, prevMinute[1], newM2]);
  assert.equal(result.candles[1], prevCandles[1], "old chart array is retained on failure");
  assert.equal(result.minute[1], prevMinute[1]);
  assert.equal(JSON.stringify({ prevCandles, prevMinute }), before, "previous arrays must not be mutated");
});

test("mergeMinuteData: an ok response with empty arrays clears that index (no stale chart resurrection); non-ok never clears", () => {
  const prevCandles = [[{ slot: 0, open: 1 }], [{ slot: 0, open: 2 }]];
  const prevMinute = [[["0930", 1, 10]], [["0930", 2, 20]]];
  const cleared = mergeMinuteData(prevCandles, prevMinute, [
    { ok: true, candles: [], minute: [] },
    { ok: false, candles: [], minute: [] },
  ], 2);
  assert.deepEqual(cleared.candles, [[], prevCandles[1]]);
  assert.deepEqual(cleared.minute, [[], prevMinute[1]]);
  assert.deepEqual(prevCandles[0], [{ slot: 0, open: 1 }], "input stays intact");
});

test("mergeMinuteData: missing previous state falls back to empty arrays for failed slots and accepts successful ones", () => {
  const newC0 = [{ slot: 0, open: 10 }];
  const newM0 = [["0930", 10, 100]];
  const first = mergeMinuteData(null, null, [
    { ok: true, candles: newC0, minute: newM0 },
    { ok: false, candles: [{ slot: 0, open: 555 }], minute: [["0930", 555, 555]] },
    { ok: false, candles: [], minute: [] },
  ], 3);
  assert.equal(first.candles.length, 3);
  assert.equal(first.minute.length, 3);
  assert.deepEqual(first.candles, [newC0, [], []]);
  assert.deepEqual(first.minute, [newM0, [], []]);
  // Previously populated array with a shorter length: failed out-of-range index becomes [].
  const shorter = mergeMinuteData([[{ slot: 0, open: 1 }]], [[["0930", 1, 1]]], [
    { ok: false, candles: [], minute: [] },
    { ok: false, candles: [], minute: [] },
    { ok: true, candles: newC0, minute: newM0 },
  ], 3);
  assert.deepEqual(shorter.candles, [[{ slot: 0, open: 1 }], [], newC0]);
  assert.deepEqual(shorter.minute, [[["0930", 1, 1]], [], newM0]);
});

test("P1 integration through pure state: quotes failure keeps prior data offline; mixed minute failure keeps old chart; recovery replaces quotes", () => {
  const state = createMarketState();
  const oldCharts = [[{ slot: 0, open: 10 }], [{ slot: 0, open: 20 }], [{ slot: 0, open: 30 }]];
  const oldMinutes = [[["0930", 10, 100]], [["0930", 20, 200]], [["0930", 30, 300]]];
  // 1) Successful first refresh: quotes + full charts.
  const mergedFirst = mergeMinuteData(state.candles, state.minute, [
    { ok: true, candles: oldCharts[0], minute: oldMinutes[0] },
    { ok: true, candles: oldCharts[1], minute: oldMinutes[1] },
    { ok: true, candles: oldCharts[2], minute: oldMinutes[2] },
  ], 3);
  state.candles = mergedFirst.candles;
  state.minute = mergedFirst.minute;
  applyQuotesSuccess(state, QUOTES, 1000, "交易中");
  // 2) Next refresh: quote fetch fails -> markOffline; old quotes/charts remain in /data snapshot.
  markOffline(state, new Error("行情接口 HTTP 502"));
  let snap = dataSnapshot(state);
  assert.equal(snap.online, false);
  assert.equal(snap.lastError, "行情接口 HTTP 502");
  assert.equal(snap.updatedAt, 1000);
  assert.equal(snap.lastSuccessAt, 1000);
  assert.equal(snap.quotes, QUOTES);
  assert.deepEqual(snap.candles, oldCharts);
  assert.deepEqual(snap.minute, oldMinutes);
  // 3) Later refresh succeeds, but index 1's minute request fails: old chart for index 1 survives, quotes refresh.
  const freshQuotes = [{ code: "sh000001", price: 3620.11, pct: 0.11 }];
  const newC0 = [{ slot: 0, open: 11 }];
  const newM0 = [["0930", 11, 110]];
  const newC2 = [{ slot: 15, open: 33 }];
  const newM2 = [["1500", 33, 330]];
  const mergedSecond = mergeMinuteData(state.candles, state.minute, [
    { ok: true, candles: newC0, minute: newM0 },
    { ok: false, candles: [], minute: [] },
    { ok: true, candles: newC2, minute: newM2 },
  ], 3);
  state.candles = mergedSecond.candles;
  state.minute = mergedSecond.minute;
  applyQuotesSuccess(state, freshQuotes, 2000, "交易中");
  snap = dataSnapshot(state);
  assert.equal(snap.online, true);
  assert.equal(snap.lastError, null);
  assert.equal(snap.quotes, freshQuotes);
  assert.equal(snap.updatedAt, 2000);
  assert.equal(snap.lastSuccessAt, 2000);
  assert.deepEqual(snap.candles, [newC0, oldCharts[1], newC2]);
  assert.deepEqual(snap.minute, [newM0, oldMinutes[1], newM2]);
});
