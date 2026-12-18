// Optional server-side smoke: syntax checks and static /data + host descriptor contracts.
// Does not import index.js (which starts polling/RPC) and never opens a listening port here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { parseQuoteText } from "../lib/market.js";
import { createMarketState, dataSnapshot, applyQuotesSuccess, markOffline, mergeMinuteData } from "../lib/state.js";
import { makeFixture, EXPECTED } from "./support/fixture.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const INDEX_PATH = resolve(ROOT, "index.js");
const MARKET_PATH = resolve(ROOT, "lib/market.js");
const STATE_PATH = resolve(ROOT, "lib/state.js");
const indexSource = readFileSync(INDEX_PATH, "utf8");

function quoteFields(overrides = {}) {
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
  return 'v_sh000001="' + fields.join("~") + '";';
}

test("node --check passes for index.js, lib/market.js and lib/state.js", () => {
  for (const file of [INDEX_PATH, MARKET_PATH, STATE_PATH]) {
    const result = spawnSync(process.execPath, ["--check", file], { cwd: ROOT, encoding: "utf8" });
    assert.equal(result.status, 0, file + " failed syntax check:\n" + result.stderr);
  }
});

test("index.js delegates pure market and state logic to lib/ instead of duplicating it", () => {
  assert.match(indexSource, /from\s+["']\.\/lib\/market\.js["']/);
  assert.match(indexSource, /from\s+["']\.\/lib\/state\.js["']/);
  for (const fn of ["marketPhase", "buildCandles", "parseQuoteText", "parseMinutePoints"]) {
    assert.match(indexSource, new RegExp("\\b" + fn + "\\b"), "index.js should use " + fn);
    assert.doesNotMatch(indexSource, new RegExp("\\bfunction\\s+" + fn + "\\s*\\("), fn + " must live in lib/market.js only");
  }
  for (const fn of ["createMarketState", "dataSnapshot", "mergeMinuteData", "applyQuotesSuccess", "markOffline"]) {
    assert.match(indexSource, new RegExp("\\b" + fn + "\\s*\\("), "index.js should call " + fn);
    assert.doesNotMatch(indexSource, new RegExp("\\bfunction\\s+" + fn + "\\s*\\("), fn + " must live in lib/state.js only");
  }
  assert.match(indexSource, /const\s+state\s*=\s*createMarketState\(\)/);
  assert.match(indexSource, /return\s+parseQuoteText\(text\)/, "fetchQuotes must delegate parsing to parseQuoteText");
  assert.match(indexSource, /applyQuotesSuccess\(state,\s*quotes,\s*now,\s*marketPhase\(\)\)/);
  assert.match(indexSource, /mergeMinuteData\(state\.candles,\s*state\.minute,\s*minuteData,\s*INDICES\.length\)/);
  assert.match(indexSource, /markOffline\(state,\s*error\)/);
  assert.match(indexSource, /ok:\s*true\b/);
  assert.match(indexSource, /ok:\s*false\b/);
});

test("host web tab requests the 320pt shape / 260pt page (no legacy 168/228/348 or 28pt window math)", () => {
  assert.match(indexSource, /\bpreferredHeight\s*:\s*320\b/, "tab.preferredHeight must be 320");
  const webContent = indexSource.match(/\bwebContent\s*:\s*\{([\s\S]*?)\n\s*\},?\s*\n\s*\},/);
  assert.ok(webContent, "webContent descriptor not found");
  assert.match(webContent[1], /\bpreferredHeight\s*:\s*260\b/, "webContent.preferredHeight must be 260");
  assert.doesNotMatch(indexSource, /\bpreferredHeight\s*:\s*(?:168|228|348)\b/, "legacy or outdated host height remains");
  assert.match(indexSource, /\ballowLocalhostRequests\s*:\s*true\b/);
  assert.match(indexSource, /\ballowRemoteRequests\s*:\s*false\b/);
});

test("/data snapshot (lib/state.dataSnapshot) exposes phase/updatedAt/lastSuccessAt/online/lastError/quotes/candles/minute", () => {
  const state = createMarketState();
  const snapshot = dataSnapshot(state);
  assert.deepEqual(Object.keys(snapshot).sort(), ["candles", "lastError", "lastSuccessAt", "minute", "online", "phase", "quotes", "updatedAt"]);
  assert.equal(snapshot.online, false);
  assert.equal(snapshot.lastError, null);
  assert.equal(snapshot.lastSuccessAt, 0);
  assert.equal(snapshot.updatedAt, 0);
  assert.deepEqual(snapshot.quotes, []);
  assert.deepEqual(snapshot.candles, []);
  assert.deepEqual(snapshot.minute, []);
  applyQuotesSuccess(state, [{ code: "sh000001", price: 3619.74, pct: 0.1 }], 123456, "交易中");
  const online = dataSnapshot(state);
  assert.equal(online.online, true);
  assert.equal(online.updatedAt, 123456);
  assert.equal(online.lastSuccessAt, 123456);
  assert.equal(online.lastError, null);
  assert.equal(online.phase, "交易中");
  assert.equal(online.quotes.length, 1);
  markOffline(state, new Error("行情接口 HTTP 502"));
  const offline = dataSnapshot(state);
  assert.equal(offline.online, false);
  assert.equal(offline.lastError, "行情接口 HTTP 502");
  assert.equal(offline.updatedAt, 123456, "offline snapshot retains the last good data");
  assert.equal(offline.quotes.length, 1);
  // Route wiring: /data serializes dataSnapshot(state); regression guarded the no-argument TypeError crash.
  assert.match(indexSource, /url\.pathname\s*===\s*["']\/data["']/);
  assert.match(indexSource, /JSON\.stringify\(dataSnapshot\(state\)\)/, "/data must call dataSnapshot(state) with the market state");
  assert.doesNotMatch(indexSource, /dataSnapshot\(\s*\)/, "dataSnapshot() without state is a runtime TypeError regression");
  assert.doesNotMatch(indexSource, /Access-Control-Allow-Origin/i, "local dashboard API no longer emits a wildcard CORS header");
});

test("regression: dataSnapshot requires a state argument and lib/state does not silently accept a missing state", () => {
  assert.throws(() => dataSnapshot(), TypeError, "dataSnapshot() without state must fail loudly, not fabricate an empty snapshot");
  assert.throws(() => dataSnapshot(undefined), TypeError);
  // The /data route in index.js must be wired to the live state variable, never to a fresh or missing state.
  const route = indexSource.slice(indexSource.indexOf("url.pathname === \"/data\"") - 20, indexSource.indexOf("url.pathname === \"/data\"") + 220);
  assert.match(route, /JSON\.stringify\(dataSnapshot\(state\)\)/);
  assert.match(indexSource, /const\s+state\s*=\s*createMarketState\(\)/);
});

test("/data quote fields remain available for the UI formatters via lib/market.parseQuoteText", () => {
  const quoteKeys = ["code", "name", "label", "price", "previousClose", "open", "high", "low", "volume", "amount", "amplitude", "change", "pct", "quoteTime"];
  const quote = parseQuoteText(quoteFieldsLine())[0];
  for (const field of quoteKeys) assert.ok(field in quote, "parsed quote is missing field " + field);
  assert.equal(quote.code, "sh000001");
  assert.equal(quote.price, 3619.74);
  assert.equal(quote.previousClose, 3616.04);
  assert.equal(quote.quoteTime, "20261218151537");
  assert.equal(quote.pct, 0.1);
  assert.equal(quote.label, "上证");
  const missing = parseQuoteText(quoteFields({ 3: "", 4: "", 32: "" }))[0];
  assert.ok(Number.isNaN(missing.price) && Number.isNaN(missing.previousClose) && Number.isNaN(missing.pct));
  assert.equal(JSON.parse(JSON.stringify(missing)).pct, null);
});

function quoteFieldsLine() {
  return quoteFields();
}

test("fixture data obeys the enriched /data contract used by the UI tests", () => {
  const data = makeFixture();
  assert.deepEqual(Object.keys(data).sort(), ["candles", "lastError", "lastSuccessAt", "minute", "online", "phase", "quotes", "updatedAt"].sort());
  assert.equal(data.online, true);
  assert.equal(data.lastError, null);
  assert.equal(data.lastSuccessAt, data.updatedAt);
  assert.equal(data.quotes.length, 3);
  assert.equal(data.candles.length, 3);
  assert.equal(data.minute.length, 3);
  for (const [index, item] of EXPECTED.entries()) {
    const quote = data.quotes[index];
    assert.equal(quote.code, item.code);
    assert.equal(quote.price, item.price);
    assert.equal(data.minute[index].length, 242, "fixture covers full 09:30-11:30 and 13:00-15:00 day");
    assert.equal(data.candles[index].length, 16, "fixture candles use 16 normalized slots");
    assert.deepEqual(data.candles[index].map((c) => c.slot), Array.from({ length: 16 }, (_, i) => i));
    const prices = data.minute[index].map((row) => row[1]);
    assert.equal(Math.max(...prices), Number(item.highText), "fixture high touches quote high");
    assert.equal(Math.min(...prices), Number(item.lowText), "fixture low touches quote low");
    assert.equal(prices[0], Number(item.openText), "fixture opens at quote open");
    assert.equal(prices[prices.length - 1], item.price, "fixture last price equals quote price");
  }
});
