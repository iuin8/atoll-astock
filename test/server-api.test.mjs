// Live HTTP contract for index.js against the real lib/ modules.
// index.js is copied into a temp dir with its lib imports rewritten to file://
// URLs of the real lib/ and a tiny stub dashboard.html; a --import preload
// replaces global fetch/WebSocket so no public network, RPC socket or real
// ~/.atoll-astock file is ever touched.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import http from "node:http";
import { DEFAULT_WATCHLIST } from "../lib/watchlist.js";
import { smartboxUrl } from "../lib/search.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const STUB_PATH = resolve(HERE, "support", "api-stub.mjs");
const tempRoot = mkdtempSync(join(tmpdir(), "atoll-api-test-"));
process.on("exit", () => { try { rmSync(tempRoot, { recursive: true, force: true }); } catch {} });

const SNAPSHOT_KEYS = ["charts", "lastError", "lastSuccessAt", "online", "phase", "quotes", "updatedAt", "watchlist"];
const QUOTE_KEYS = ["amount", "amplitude", "change", "code", "high", "label", "low", "name", "open", "pct", "previousClose", "price", "quoteTime", "volume"];
const NUMERIC_FIELDS = ["price", "previousClose", "open", "high", "low", "volume", "amount", "amplitude", "change", "pct"];

function httpRequest(port, method, path, { headers = {}, body } = {}) {
  return new Promise((resolveRequest, rejectRequest) => {
    const payload = body === undefined ? undefined : Buffer.from(typeof body === "string" ? body : JSON.stringify(body), "utf8");
    const request = http.request({
      host: "127.0.0.1", port, method, path,
      headers: { ...(payload ? { "Content-Length": payload.length } : {}), ...headers },
    }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolveRequest({ status: response.statusCode, headers: response.headers, text, json });
      });
    });
    request.on("error", rejectRequest);
    if (payload) request.write(payload);
    request.end();
  });
}

function putWatchlist(app, body, { headers = {}, origin } = {}) {
  const finalHeaders = { "Content-Type": "application/json", ...headers };
  if (origin !== undefined) finalHeaders.Origin = origin;
  return app.request("PUT", "/api/watchlist", { headers: finalHeaders, body: typeof body === "string" ? body : JSON.stringify(body) });
}

let appCounter = 0;
async function startApp({ home, control = {} } = {}) {
  appCounter += 1;
  const base = join(tempRoot, "app-" + appCounter);
  const appDir = join(base, "app");
  const homeDir = home || join(base, "home");
  mkdirSync(appDir, { recursive: true });
  let replacements = 0;
  const source = readFileSync(resolve(ROOT, "index.js"), "utf8").replace(
    /from\s+["']\.\/lib\/([^"']+)["']/g,
    (_, file) => { replacements += 1; return "from " + JSON.stringify(pathToFileURL(resolve(ROOT, "lib", file)).href); },
  );
  assert.ok(replacements >= 5, "expected index.js to import at least 5 lib modules, rewrote " + replacements);
  writeFileSync(join(appDir, "index.js"), source);
  writeFileSync(join(appDir, "dashboard.html"), "<!doctype html><html><head><meta charset=\"utf-8\"><title>stub dashboard</title></head><body>stub dashboard</body></html>");
  const controlPath = join(base, "control.json");
  const logPath = join(base, "fetch.log");
  let currentControl = { ...control };
  const setControl = (patch) => {
    currentControl = { ...currentControl, ...patch };
    writeFileSync(controlPath, JSON.stringify(currentControl));
  };
  writeFileSync(controlPath, JSON.stringify(currentControl));
  const child = spawn(process.execPath, ["--import", pathToFileURL(STUB_PATH).href, join(appDir, "index.js")], {
    cwd: appDir,
    env: { ...process.env, ATOLL_ASTOCK_HOME: homeDir, ATOLL_TEST_CONTROL: controlPath, ATOLL_TEST_FETCH_LOG: logPath },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  let port = 0;
  const ready = new Promise((resolveReady, rejectReady) => {
    const timer = setTimeout(() => rejectReady(new Error("server did not start in time:\n" + output)), 10000);
    child.stdout.on("data", (chunk) => {
      output += chunk.toString("utf8");
      const match = /127\.0\.0\.1:(\d+)\//.exec(output);
      if (match && !port) { port = Number(match[1]); clearTimeout(timer); resolveReady(); }
    });
    child.stderr.on("data", (chunk) => { output += chunk.toString("utf8"); });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      if (!port) rejectReady(new Error("server exited early code=" + code + " signal=" + signal + "\n" + output));
    });
  });
  try {
    await ready;
  } catch (error) {
    try { child.kill("SIGKILL"); } catch {}
    throw error;
  }
  const origin = "http://127.0.0.1:" + port;
  return {
    port, origin, home: homeDir, child,
    output: () => output,
    setControl,
    requests(kind) {
      if (!existsSync(logPath)) return [];
      const list = readFileSync(logPath, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
      return kind ? list.filter((entry) => entry.kind === kind) : list;
    },
    request(method, path, options) { return httpRequest(port, method, path, options); },
    async close() {
      if (child.exitCode !== null) return;
      child.kill("SIGTERM");
      await Promise.race([
        new Promise((resolveExit) => child.once("exit", resolveExit)),
        new Promise((resolveWait) => setTimeout(resolveWait, 1500)),
      ]);
      if (child.exitCode === null) {
        try { child.kill("SIGKILL"); } catch {}
        await new Promise((resolveExit) => child.once("exit", resolveExit));
      }
    },
  };
}

async function waitFor(app, predicate, label, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    const response = await app.request("GET", "/data");
    if (response.status === 200) {
      last = response.json;
      if (predicate(last)) return last;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 25));
  }
  throw new Error("timed out waiting for " + label + "; last=/data " + JSON.stringify(last) + "\n" + app.output());
}

function postLayout(app, body, { headers = {} } = {}) {
  return app.request("POST", "/api/layout", {
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function waitRpc(app, predicate, label, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  let entries = [];
  while (Date.now() < deadline) {
    entries = app.requests();
    const hit = entries.find(predicate);
    if (hit) return hit;
    await new Promise((resolveWait) => setTimeout(resolveWait, 20));
  }
  const summary = entries.map((entry) => ({ kind: entry.kind, method: entry.method, id: entry.id, ok: entry.ok, shape: entry.params?.descriptor?.tab?.preferredHeight }));
  throw new Error("timed out waiting for RPC " + label + "; rpc=" + JSON.stringify(summary) + "\n" + app.output());
}

function layoutShape(entry) {
  return entry.params?.descriptor?.tab?.preferredHeight;
}

function layoutPage(entry) {
  return entry.params?.descriptor?.tab?.webContent?.preferredHeight;
}

const sleepMs = (ms) => new Promise((resolveWait) => setTimeout(resolveWait, ms));

test("index.js HTTP API contract (stubbed upstreams, temp ATOLL_ASTOCK_HOME)", async (t) => {
  const app = await startApp();
  try {
    await t.test("startup: defaults load without writing; /data has the v3 snapshot; local routes respond", async () => {
      const snap = await waitFor(app, (s) => s.online === true && Array.isArray(s.quotes) && s.quotes.length === 3 && s.quotes.every((q) => Number.isFinite(q.price)) && s.watchlist.every((item) => s.charts[item.code] && s.charts[item.code].minute.length === 3), "initial online snapshot with background charts");
      assert.deepEqual(Object.keys(snap).sort(), SNAPSHOT_KEYS);
      assert.deepEqual(snap.watchlist, DEFAULT_WATCHLIST);
      assert.deepEqual(snap.quotes.map((q) => q.code), ["sh000001", "sh000688", "sz399006"]);
      assert.deepEqual(snap.quotes.map((q) => q.name), ["IndexA", "Star50", "Gem"]);
      assert.deepEqual(snap.quotes.map((q) => q.label), ["IndexA", "Star50", "Gem"]);
      assert.equal(snap.quotes[0].price, 3619.74);
      assert.equal(snap.quotes[0].previousClose, 3616.04);
      assert.equal(snap.quotes[0].pct, 0.1);
      assert.equal(snap.quotes[1].pct, -1.46);
      assert.equal(snap.quotes[2].pct, 0);
      assert.equal(snap.online, true);
      assert.equal(snap.lastError, null);
      assert.ok(["交易中", "午间休市", "已收盘", "未开盘", "休市"].includes(snap.phase), "phase: " + snap.phase);
      assert.deepEqual(Object.keys(snap.charts).sort(), ["sh000001", "sh000688", "sz399006"]);
      for (const code of ["sh000001", "sh000688", "sz399006"]) {
        const chart = snap.charts[code];
        assert.equal(chart.minute.length, 3, "minute rows for " + code);
        assert.deepEqual(chart.minute[0], ["0930", 12, 100]);
        assert.deepEqual(chart.minute[1], ["0931", 12.5, 200]);
        assert.deepEqual(chart.minute[2], ["1500", 13, 300]);
        assert.deepEqual(chart.candles.map((candle) => candle.slot), [0, 15]);
        assert.ok(chart.updatedAt > 0);
      }
      assert.equal(existsSync(app.home), false, "loading defaults must not create ATOLL_ASTOCK_HOME");
      const list = await app.request("GET", "/api/watchlist");
      assert.equal(list.status, 200);
      assert.deepEqual(list.json, { items: DEFAULT_WATCHLIST });
      assert.match(list.headers["content-type"], /^application\/json/);
      assert.equal(list.headers["cache-control"], "no-store");
      const data = await app.request("GET", "/data");
      assert.equal(data.status, 200);
      assert.deepEqual(Object.keys(data.json).sort(), SNAPSHOT_KEYS);
      assert.deepEqual(data.json.watchlist, DEFAULT_WATCHLIST);
      const page = await app.request("GET", "/");
      assert.equal(page.status, 200);
      assert.match(page.headers["content-type"], /^text\/html/);
      assert.match(page.text, /stub dashboard/);
      assert.equal((await app.request("GET", "/index.html")).status, 200);
      assert.equal((await app.request("GET", "/viewport?h=360&w=638")).status, 204);
      assert.equal((await app.request("GET", "/favicon.ico")).status, 204);
      const missing = await app.request("GET", "/nope");
      assert.equal(missing.status, 404);
      assert.equal(missing.text, "not found");
      const quoteRequests = app.requests("quotes");
      assert.ok(quoteRequests.length >= 1);
      assert.deepEqual(quoteRequests[0].codes, ["sh000001", "sh000688", "sz399006"]);
      assert.deepEqual(app.requests("unexpected"), []);
    });

    await t.test("PUT guards: 415 content-type, 403 Origin, 413 body, 400 JSON/validation, 405 method; state and disk untouched", async () => {
      const before = (await app.request("GET", "/data")).json;
      const validBody = JSON.stringify({ items: [{ code: "sh600519", name: "贵州茅台", type: "GP-A" }] });
      let res = await app.request("PUT", "/api/watchlist", { headers: { "Content-Type": "text/plain" }, body: validBody });
      assert.equal(res.status, 415, res.text);
      assert.equal(typeof res.json.error, "string");
      assert.equal(res.headers["cache-control"], "no-store");
      res = await app.request("PUT", "/api/watchlist", { body: validBody });
      assert.equal(res.status, 415, "missing content-type is rejected");
      res = await app.request("PUT", "/api/watchlist", { headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "items=[]" });
      assert.equal(res.status, 415);
      res = await app.request("PUT", "/api/watchlist", { headers: { "Content-Type": "text/plain", Origin: "http://evil.example" }, body: validBody });
      assert.equal(res.status, 415, "content-type is checked before Origin");
      for (const origin of ["http://evil.example", "null", "https://127.0.0.1:" + app.port, "http://127.0.0.1:1", "http://localhost:" + (app.port + 1), "http://127.0.0.1.evil.example:" + app.port]) {
        res = await putWatchlist(app, { items: [] }, { origin });
        assert.equal(res.status, 403, origin + ": " + res.text);
        assert.equal(typeof res.json.error, "string");
      }
      res = await app.request("PUT", "/api/watchlist", { headers: { "Content-Type": "application/json", Origin: "http://evil.example" }, body: "{bad" });
      assert.equal(res.status, 403, "Origin is checked before JSON parsing");
      res = await app.request("PUT", "/api/watchlist", { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: [] }) + " ".repeat(33_000) });
      assert.equal(res.status, 413, res.text);
      assert.match(res.json.error, /过大/);
      for (const origin of ["http://127.0.0.1:" + app.port, "http://localhost:" + app.port]) {
        res = await putWatchlist(app, { items: [{ code: "bad", name: "X", type: "GP-A" }] }, { origin });
        assert.equal(res.status, 400, origin + ": " + res.text);
        assert.match(res.json.error, /代码/);
      }
      res = await putWatchlist(app, "{bad");
      assert.equal(res.status, 400);
      assert.match(res.json.error, /JSON/);
      const thirtyOne = Array.from({ length: 31 }, (_, index) => ({ code: "sh" + String(600000 + index).padStart(6, "0"), name: "股票" + index, type: "GP-A" }));
      const badBodies = [
        { items: [{ code: "bad", name: "X", type: "GP-A" }] },
        { items: [{ code: "sh600519", name: "X", type: "GP" }] },
        { items: [{ code: "sh600519", name: "", type: "GP-A" }] },
        { items: [{ code: "sh600519", name: "X", type: "GP-A" }, { code: " SH600519 ", name: "Y", type: "GP-A" }] },
        { items: thirtyOne },
        thirtyOne,
        { symbols: ["sh600519"] },
        {},
        null,
      ];
      for (const body of badBodies) {
        res = await putWatchlist(app, body);
        assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80) + " -> " + res.status + " " + res.text);
        assert.equal(typeof res.json.error, "string");
        assert.ok(res.json.error.length > 0);
        assert.equal(res.headers["cache-control"], "no-store");
      }
      for (const method of ["POST", "DELETE", "PATCH"]) {
        res = await app.request(method, "/api/watchlist", { headers: { "Content-Type": "application/json" }, body: method === "DELETE" ? undefined : validBody });
        assert.equal(res.status, 405, method);
        assert.equal(res.text, "method not allowed");
      }
      const after = (await app.request("GET", "/data")).json;
      assert.deepEqual(after.watchlist, before.watchlist);
      assert.deepEqual(after.quotes.map((q) => q.code), ["sh000001", "sh000688", "sz399006"]);
      assert.deepEqual(Object.keys(after.charts).sort(), ["sh000001", "sh000688", "sz399006"]);
      assert.equal(existsSync(join(app.home, "watchlist.json")), false, "rejected PUTs never write the store");
      assert.deepEqual((await app.request("GET", "/api/watchlist")).json, { items: DEFAULT_WATCHLIST });
      assert.deepEqual(app.requests("unexpected"), []);
    });

    await t.test("PUT success: validates, saves 0600 file + 0700 dir, acknowledges {ok, snapshot} immediately and refreshes quotes/charts in the background", async () => {
      const next = [
        { code: "sh600519", name: "贵州茅台", type: "GP-A" },
        { code: "sz000001", name: "平安银行", type: "GP-A" },
        { code: "sh000001", name: "上证指数", type: "ZS" },
      ];
      const res = await putWatchlist(app, { items: next }, { origin: "http://127.0.0.1:" + app.port });
      assert.equal(res.status, 200, res.text);
      assert.equal(res.json.ok, true);
      const snap = res.json.snapshot;
      assert.deepEqual(Object.keys(snap).sort(), SNAPSHOT_KEYS);
      assert.deepEqual(snap.watchlist, next, "the PUT acknowledgement already carries the saved list");
      assert.deepEqual(snap.quotes.map((q) => q.code), ["sh600519", "sz000001", "sh000001"], "quotes stay aligned to the saved list");
      assert.ok(!("sz399006" in snap.charts), "removed codes are pruned from the live state before the response");
      const file = join(app.home, "watchlist.json");
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { items: next }, "file is saved before the response");
      assert.equal(statSync(file).mode & 0o777, 0o600);
      assert.equal(statSync(app.home).mode & 0o777, 0o700);
      assert.deepEqual(readdirSync(app.home), ["watchlist.json"], "no temp file remains");
      assert.deepEqual((await app.request("GET", "/api/watchlist")).json, { items: next });
      // The PUT handler must not make the client wait for upstream quotes/charts:
      // they are filled in by the background refresh and appear on subsequent /data polls.
      const data = await waitFor(app, (s) => s.watchlist.length === 3 && s.watchlist.every((item, index) => item.code === next[index].code) && s.quotes.every((q) => Number.isFinite(q.price)) && next.every((item) => s.charts[item.code] && s.charts[item.code].minute.length === 3), "background refresh after PUT");
      assert.deepEqual(data.watchlist, next);
      assert.deepEqual(data.quotes.map((q) => q.code), ["sh600519", "sz000001", "sh000001"]);
      assert.deepEqual(data.quotes.map((q) => q.price), [1234.56, 10.5, 3619.74]);
      assert.equal(data.quotes[0].name, "Moutai");
      assert.equal(data.quotes[1].label, "PingAnBank");
      assert.equal(data.online, true);
      assert.equal(data.lastError, null);
      assert.ok(data.updatedAt > 0 && data.lastSuccessAt === data.updatedAt);
      assert.deepEqual(Object.keys(data.charts).sort(), ["sh000001", "sh600519", "sz000001"]);
      assert.equal(data.charts.sh600519.minute.length, 3);
      assert.deepEqual(data.charts.sh600519.candles.map((candle) => candle.slot), [0, 15]);
      const quoteRequests = app.requests("quotes");
      assert.ok(quoteRequests.some((entry) => JSON.stringify(entry.codes) === JSON.stringify(["sh600519", "sz000001", "sh000001"])), "background refresh fetched the saved codes in order");

      const reordered = [
        { code: " SH600519 ", name: "  贵州茅台 ", type: "GP-A" },
        { code: "sh000001", name: "上证指数", type: "ZS" },
        { code: "sz000001", name: "平安银行", type: "GP-A" },
      ];
      const expected = [
        { code: "sh600519", name: "贵州茅台", type: "GP-A" },
        { code: "sh000001", name: "上证指数", type: "ZS" },
        { code: "sz000001", name: "平安银行", type: "GP-A" },
      ];
      const res2 = await putWatchlist(app, reordered, { origin: "http://localhost:" + app.port });
      assert.equal(res2.status, 200, res2.text);
      assert.deepEqual(res2.json.snapshot.watchlist, expected, "raw array body is normalized before acknowledgement");
      assert.deepEqual(res2.json.snapshot.quotes.map((q) => q.code), ["sh600519", "sh000001", "sz000001"]);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { items: expected });
      const reorderedData = await waitFor(app, (s) => s.watchlist.length === 3 && s.watchlist.every((item, index) => item.code === expected[index].code) && s.quotes.every((q) => Number.isFinite(q.price)) && s.quotes[0].price === 1234.56, "background refresh after reorder");
      assert.deepEqual(reorderedData.quotes.map((q) => q.price), [1234.56, 3619.74, 10.5]);
      const res3 = await app.request("PUT", "/api/watchlist", { headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ items: expected }) });
      assert.equal(res3.status, 200, res3.text);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { items: expected });
      assert.equal(statSync(file).mode & 0o777, 0o600);
      assert.deepEqual(res3.json.snapshot.watchlist, expected);
      const finalData = await waitFor(app, (s) => s.quotes.length === 3 && s.quotes[0].price === 1234.56 && s.watchlist.every((item, index) => item.code === expected[index].code), "background refresh after charset PUT");
      assert.deepEqual(finalData.quotes.map((q) => q.code), ["sh600519", "sh000001", "sz000001"]);
      assert.deepEqual(app.requests("unexpected"), []);
    });

    await t.test("PUT with a missing upstream quote exposes JSON-null placeholders, not fabricated prices", async () => {
      app.setControl({ missing: ["sz000002"] });
      try {
        const items = [
          { code: "sz000002", name: "万科A", type: "GP-A" },
          { code: "sh600519", name: "贵州茅台", type: "GP-A" },
        ];
        const res = await putWatchlist(app, { items });
        assert.equal(res.status, 200, res.text);
        assert.deepEqual(res.json.snapshot.watchlist, items);
        const snap = await waitFor(app, (s) => s.quotes.length === 2 && s.quotes[1] && s.quotes[1].price === 1234.56 && s.online === true && Object.keys(s.charts).length === 2, "background quotes/charts with one missing upstream quote");
        assert.deepEqual(snap.watchlist, items);
        assert.equal(snap.online, true, "the quote fetch itself succeeded");
        assert.equal(snap.lastError, null);
        const missing = snap.quotes[0];
        assert.deepEqual(Object.keys(missing).sort(), QUOTE_KEYS);
        assert.equal(missing.code, "sz000002");
        assert.equal(missing.name, "万科A");
        assert.equal(missing.label, "万科A");
        for (const key of NUMERIC_FIELDS) assert.equal(missing[key], null, key + " must be JSON null");
        assert.equal(missing.quoteTime, "");
        assert.equal(snap.quotes[1].code, "sh600519");
        assert.equal(snap.quotes[1].price, 1234.56);
        assert.equal(snap.quotes[1].pct, 1.01);
        assert.deepEqual(Object.keys(snap.charts).sort(), ["sh600519", "sz000002"]);
        assert.equal(JSON.parse(JSON.stringify(snap)).quotes[0].pct, null);
        const viaGet = (await app.request("GET", "/data")).json;
        assert.equal(viaGet.quotes[0].price, null);
        assert.equal(viaGet.quotes[1].price, 1234.56);
      } finally {
        app.setControl({ missing: [] });
      }
    });

    await t.test("removing codes prunes charts from /data and persists the narrower list", async () => {
      const four = [
        { code: "sh600519", name: "贵州茅台", type: "GP-A" },
        { code: "sz000001", name: "平安银行", type: "GP-A" },
        { code: "sh000001", name: "上证指数", type: "ZS" },
        { code: "sh600688", name: "中国石化", type: "GP-A" },
      ];
      let res = await putWatchlist(app, { items: four });
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.json.snapshot.watchlist, four);
      const fourData = await waitFor(app, (s) => s.watchlist.length === 4 && s.quotes.every((q) => Number.isFinite(q.price)) && ["sh000001", "sh600519", "sh600688", "sz000001"].every((code) => s.charts[code] && s.charts[code].minute.length > 0), "background charts for four codes");
      assert.deepEqual(Object.keys(fourData.charts).sort(), ["sh000001", "sh600519", "sh600688", "sz000001"]);
      assert.deepEqual(fourData.quotes.map((q) => q.price), [1234.56, 10.5, 3619.74, 3.2]);
      const two = [
        { code: "sh000001", name: "上证指数", type: "ZS" },
        { code: "sz000001", name: "平安银行", type: "GP-A" },
      ];
      res = await putWatchlist(app, { items: two });
      assert.equal(res.status, 200, res.text);
      const snap = res.json.snapshot;
      assert.deepEqual(snap.watchlist, two);
      assert.deepEqual(snap.quotes.map((q) => q.code), ["sh000001", "sz000001"]);
      assert.deepEqual(Object.keys(snap.charts).sort(), ["sh000001", "sz000001"], "charts for removed codes must be pruned synchronously");
      assert.equal(snap.charts.sh600688, undefined);
      assert.equal(snap.charts.sh600519, undefined);
      const data = await waitFor(app, (s) => s.watchlist.length === 2 && s.quotes.length === 2 && s.quotes.every((q) => Number.isFinite(q.price)) && Object.keys(s.charts).length === 2, "background refresh after removal");
      assert.deepEqual(Object.keys(data.charts).sort(), ["sh000001", "sz000001"]);
      assert.deepEqual(data.quotes.map((q) => q.code), ["sh000001", "sz000001"]);
      assert.deepEqual(JSON.parse(readFileSync(join(app.home, "watchlist.json"), "utf8")), { items: two });
      assert.deepEqual((await app.request("GET", "/api/watchlist")).json, { items: two });
      const quoteRequests = app.requests("quotes");
      assert.ok(quoteRequests.some((entry) => JSON.stringify(entry.codes) === JSON.stringify(["sh000001", "sz000001"])), "background refresh fetched only the narrower list");
    });

    await t.test("PUT empty list: saved, snapshot stays online with empty quotes/charts and no upstream quote call", async () => {
      const beforeEmpty = (await app.request("GET", "/data")).json;
      const quoteCallsBefore = app.requests("quotes").length;
      const res = await putWatchlist(app, { items: [] }, { origin: "http://127.0.0.1:" + app.port });
      assert.equal(res.status, 200, res.text);
      assert.equal(res.json.ok, true);
      assert.deepEqual(res.json.snapshot.watchlist, []);
      assert.deepEqual(res.json.snapshot.quotes, []);
      assert.deepEqual(res.json.snapshot.charts, {});
      const data = await waitFor(app, (s) => s.watchlist.length === 0 && s.quotes.length === 0 && Object.keys(s.charts).length === 0 && s.online === true && s.updatedAt >= beforeEmpty.updatedAt, "empty-list background refresh");
      assert.equal(data.online, true, "an empty watchlist is a successful refresh");
      assert.equal(data.lastError, null);
      assert.ok(data.updatedAt > 0 && data.lastSuccessAt === data.updatedAt);
      assert.ok(data.phase.length > 0);
      const newQuotes = app.requests("quotes").slice(quoteCallsBefore);
      assert.ok(newQuotes.every((entry) => entry.codes.length > 0), "empty list must not call the quote upstream");
      assert.deepEqual(JSON.parse(readFileSync(join(app.home, "watchlist.json"), "utf8")), { items: [] });
      assert.deepEqual((await app.request("GET", "/api/watchlist")).json, { items: [] });
      const restored = await putWatchlist(app, { items: [{ code: "sh600519", name: "贵州茅台", type: "GP-A" }, { code: "sz000001", name: "平安银行", type: "GP-A" }] });
      assert.equal(restored.status, 200, restored.text);
      assert.deepEqual(restored.json.snapshot.watchlist, [{ code: "sh600519", name: "贵州茅台", type: "GP-A" }, { code: "sz000001", name: "平安银行", type: "GP-A" }]);
      const restoredData = await waitFor(app, (s) => s.watchlist.length === 2 && s.quotes.length === 2 && s.quotes.every((q) => Number.isFinite(q.price)) && s.online === true, "background refresh after restoring items");
      assert.deepEqual(restoredData.quotes.map((q) => q.price), [1234.56, 10.5]);
    });

    await t.test("PUT with quote failure acknowledges 200 {ok:true}, saves, then the background refresh marks state offline retaining last good data", async () => {
      const before = (await app.request("GET", "/data")).json;
      assert.equal(before.online, true);
      app.setControl({ quotes: "http502" });
      try {
        const reordered = [
          { code: "sz000001", name: "平安银行", type: "GP-A" },
          { code: "sh600519", name: "贵州茅台", type: "GP-A" },
        ];
        const res = await putWatchlist(app, { items: reordered }, { origin: "http://127.0.0.1:" + app.port });
        assert.equal(res.status, 200, res.text);
        assert.equal(res.json.ok, true);
        assert.deepEqual(res.json.snapshot.watchlist, reordered, "the saved list is acknowledged even though the upstream refresh will fail");
        const data = await waitFor(app, (s) => s.online === false && /502/.test(String(s.lastError)) && s.watchlist.length === 2 && s.watchlist[0].code === "sz000001" && s.watchlist[1].code === "sh600519", "background quote failure marks offline");
        assert.equal(data.updatedAt, before.updatedAt, "failed refresh must not advance updatedAt");
        assert.equal(data.lastSuccessAt, before.lastSuccessAt);
        assert.deepEqual(data.quotes.map((q) => q.code), ["sz000001", "sh600519"]);
        assert.deepEqual(data.quotes.map((q) => q.price), [10.5, 1234.56], "last good quotes are retained");
        assert.deepEqual(JSON.parse(readFileSync(join(app.home, "watchlist.json"), "utf8")), { items: reordered });
        const viaGet = (await app.request("GET", "/data")).json;
        assert.equal(viaGet.online, false);
        assert.match(viaGet.lastError, /502/);
        assert.deepEqual(viaGet.watchlist, reordered);
      } finally {
        app.setControl({ quotes: "ok" });
      }
      const items3 = [
        { code: "sz000001", name: "平安银行", type: "GP-A" },
        { code: "sh600519", name: "贵州茅台", type: "GP-A" },
        { code: "sh600688", name: "中国石化", type: "GP-A" },
      ];
      const recover = await putWatchlist(app, { items: items3 });
      assert.equal(recover.status, 200, recover.text);
      assert.deepEqual(recover.json.snapshot.watchlist, items3);
      const recovered = await waitFor(app, (s) => s.online === true && s.lastError === null && s.watchlist.length === 3 && s.quotes.length === 3 && s.quotes.every((q) => Number.isFinite(q.price)), "background recovery after PUT");
      assert.deepEqual(recovered.quotes.map((q) => q.price), [10.5, 1234.56, 3.2]);
      app.setControl({ quotes: "fail" });
      try {
        const withNew = [
          { code: "sh600519", name: "贵州茅台", type: "GP-A" },
          { code: "sz000002", name: "万科A", type: "GP-A" },
        ];
        const failed = await putWatchlist(app, { items: withNew });
        assert.equal(failed.status, 200, failed.text);
        assert.deepEqual(failed.json.snapshot.watchlist, withNew);
        const data = await waitFor(app, (s) => s.online === false && /stub/.test(String(s.lastError)) && s.watchlist.length === 2 && s.watchlist[0].code === "sh600519" && s.watchlist[1].code === "sz000002", "background network failure marks offline");
        assert.equal(data.quotes[0].code, "sh600519");
        assert.equal(data.quotes[0].price, 1234.56, "previous quote for a retained code survives an offline save");
        assert.equal(data.quotes[1].code, "sz000002");
        assert.equal(data.quotes[1].price, null, "a new code without a quote is a null placeholder while offline");
        assert.deepEqual(JSON.parse(readFileSync(join(app.home, "watchlist.json"), "utf8")), { items: withNew });
      } finally {
        app.setControl({ quotes: "ok" });
      }
      const back = await putWatchlist(app, { items: items3 });
      assert.equal(back.status, 200, back.text);
      const backData = await waitFor(app, (s) => s.online === true && s.lastError === null && s.watchlist.length === 3 && s.quotes.length === 3 && s.quotes.every((q) => Number.isFinite(q.price)), "background refresh recovers");
      assert.deepEqual(backData.quotes.map((q) => q.price), [10.5, 1234.56, 3.2]);
    });

    await t.test("GET /api/search: 200 results, trimming/encoding, 400 validation, 502 upstream errors, no caching", async () => {
      const listBefore = (await app.request("GET", "/api/watchlist")).json;
      const searchCalls = () => app.requests("search");
      let res = await app.request("GET", "/api/search?q=gzmt");
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.json, { results: [
        { code: "sh600519", name: "贵州茅台", pinyin: "gzmt", type: "GP-A", market: "sh" },
        { code: "sz000001", name: "平安银行", pinyin: "payh", type: "GP-A", market: "sz" },
      ] });
      assert.match(res.headers["content-type"], /^application\/json/);
      assert.equal(res.headers["cache-control"], "no-store");
      let calls = searchCalls();
      assert.equal(calls[calls.length - 1].q, "gzmt");
      assert.equal(calls[calls.length - 1].url, smartboxUrl("gzmt"));
      res = await app.request("GET", "/api/search?q=" + encodeURIComponent("贵州茅台"));
      assert.equal(res.status, 200, res.text);
      assert.equal(res.json.results.length, 2);
      calls = searchCalls();
      assert.equal(calls[calls.length - 1].q, "贵州茅台");
      assert.equal(calls[calls.length - 1].url, smartboxUrl("贵州茅台"));
      res = await app.request("GET", "/api/search?q=" + encodeURIComponent("  gzmt  "));
      assert.equal(res.status, 200, res.text);
      calls = searchCalls();
      assert.equal(calls[calls.length - 1].q, "gzmt");
      assert.equal(calls[calls.length - 1].url, smartboxUrl("gzmt"));
      res = await app.request("GET", "/api/search?q=zzqqq");
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.json, { results: [] });
      res = await app.request("GET", "/api/search?q=" + encodeURIComponent("贵".repeat(32)));
      assert.equal(res.status, 200, "32 CJK code points are allowed: " + res.text);
      res = await app.request("GET", "/api/search?q=" + "a".repeat(32));
      assert.equal(res.status, 200);
      const beforeInvalid = searchCalls().length;
      const invalidQueries = [
        "/api/search",
        "/api/search?q=",
        "/api/search?q=" + encodeURIComponent("   "),
        "/api/search?q=" + "a".repeat(33),
        "/api/search?q=" + encodeURIComponent("贵".repeat(33)),
      ];
      for (const path of invalidQueries) {
        res = await app.request("GET", path);
        assert.equal(res.status, 400, path + " -> " + res.status + " " + res.text);
        assert.equal(typeof res.json.error, "string");
        assert.equal(res.headers["cache-control"], "no-store");
      }
      assert.equal(searchCalls().length, beforeInvalid, "invalid queries must not reach the search upstream");
      app.setControl({ search: "fail" });
      try {
        res = await app.request("GET", "/api/search?q=gzmt");
        assert.equal(res.status, 502, res.text);
        assert.equal(typeof res.json.error, "string");
        assert.equal(res.json.results, undefined);
      } finally { app.setControl({ search: "ok" }); }
      app.setControl({ search: "throw" });
      try {
        res = await app.request("GET", "/api/search?q=gzmt");
        assert.equal(res.status, 502, res.text);
        assert.equal(typeof res.json.error, "string");
      } finally { app.setControl({ search: "ok" }); }
      const beforeRepeat = searchCalls().length;
      res = await app.request("GET", "/api/search?q=gzmt");
      assert.equal(res.status, 200);
      assert.equal(searchCalls().length, beforeRepeat + 1);
      res = await app.request("GET", "/api/search?q=gzmt");
      assert.equal(res.status, 200);
      assert.equal(searchCalls().length, beforeRepeat + 2);
      assert.deepEqual((await app.request("GET", "/api/watchlist")).json, listBefore, "search never mutates the watchlist");
      assert.deepEqual(app.requests("unexpected"), []);
    });
  } finally {
    await app.close();
  }

  await t.test("restart with the same ATOLL_ASTOCK_HOME loads the persisted order and fetches only those codes", async () => {
    const home = join(tempRoot, "seeded-home");
    mkdirSync(home, { recursive: true, mode: 0o700 });
    const seeded = [
      { code: "sh600519", name: "贵州茅台", type: "GP-A" },
      { code: "sz000001", name: "平安银行", type: "GP-A" },
    ];
    writeFileSync(join(home, "watchlist.json"), JSON.stringify({ items: seeded }, null, 2) + "\n", { mode: 0o600 });
    const second = await startApp({ home });
    try {
      const snap = await waitFor(second, (s) => s.online === true && s.watchlist.length === 2 && s.quotes.every((q) => Number.isFinite(q.price)) && s.watchlist.every((item) => s.charts[item.code] && s.charts[item.code].minute.length === 3), "seeded app snapshot with background charts");
      assert.deepEqual(snap.watchlist, seeded);
      assert.deepEqual(snap.quotes.map((q) => q.code), ["sh600519", "sz000001"]);
      assert.deepEqual(Object.keys(snap.charts).sort(), ["sh600519", "sz000001"]);
      assert.deepEqual(Object.keys(snap).sort(), SNAPSHOT_KEYS);
      const quoteRequests = second.requests("quotes");
      assert.ok(quoteRequests.length >= 1);
      assert.deepEqual(quoteRequests[0].codes, ["sh600519", "sz000001"], "only persisted codes are fetched, never defaults");
      const minuteCodes = [...new Set(second.requests("minute").map((entry) => entry.code))].sort();
      assert.deepEqual(minuteCodes, ["sh600519", "sz000001"]);
      assert.deepEqual((await second.request("GET", "/api/watchlist")).json, { items: seeded });
      const res = await putWatchlist(second, { items: [seeded[1], seeded[0]] });
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(JSON.parse(readFileSync(join(home, "watchlist.json"), "utf8")), { items: [seeded[1], seeded[0]] });
      assert.deepEqual(res.json.snapshot.watchlist, [seeded[1], seeded[0]]);
      assert.deepEqual(second.requests("unexpected"), []);
    } finally { await second.close(); }
  });

  await t.test("save failure: PUT returns 500 {error}, keeps the live state, and writes nothing", async () => {
    const blocker = join(tempRoot, "blocker-file");
    writeFileSync(blocker, "not a directory");
    const third = await startApp({ home: join(blocker, "home") });
    try {
      const snap = await waitFor(third, (s) => s.online === true && s.watchlist.length === 3 && s.quotes.every((q) => Number.isFinite(q.price)), "blocked-home app snapshot");
      assert.deepEqual(snap.watchlist, DEFAULT_WATCHLIST);
      const res = await putWatchlist(third, { items: [{ code: "sh600519", name: "贵州茅台", type: "GP-A" }] }, { origin: "http://127.0.0.1:" + third.port });
      assert.equal(res.status, 500, res.status + " " + res.text);
      assert.equal(typeof res.json.error, "string");
      assert.equal(res.json.ok, undefined);
      assert.equal(res.json.snapshot, undefined);
      const list = await third.request("GET", "/api/watchlist");
      assert.equal(list.status, 200);
      assert.deepEqual(list.json, { items: DEFAULT_WATCHLIST }, "failed save must not change live state");
      const data = (await third.request("GET", "/data")).json;
      assert.deepEqual(data.watchlist, DEFAULT_WATCHLIST);
      assert.deepEqual(data.quotes.map((q) => q.code), ["sh000001", "sh000688", "sz399006"]);
      assert.equal(data.online, snap.online);
      assert.equal(readFileSync(blocker, "utf8"), "not a directory");
      assert.deepEqual(third.requests("unexpected"), []);
    } finally { await third.close(); }
  });
});

test("Host guard: spoofed Host is rejected 403 on /data, /, /api/search, PUT and POST /api/layout (with or without Origin); loopback Hosts still work", async () => {
  const app = await startApp();
  try {
    await waitFor(app, (s) => s.online === true && s.watchlist.length === 3 && s.watchlist.every((item) => s.charts[item.code] && s.charts[item.code].minute.length === 3), "host-guard app ready");
    const goodItems = [{ code: "sh600519", name: "贵州茅台", type: "GP-A" }];
    const badHosts = ["evil.example", "evil.example:" + app.port, "127.0.0.1:1", "127.0.0.1", "localhost.evil.example:" + app.port, "192.168.1.2:" + app.port];
    for (const badHost of badHosts) {
      let res = await app.request("GET", "/data", { headers: { Host: badHost } });
      assert.equal(res.status, 403, "GET /data Host=" + JSON.stringify(badHost) + " -> " + res.status + " " + res.text);
      assert.equal(typeof res.json.error, "string");
      assert.equal(res.json.watchlist, undefined, "no snapshot data leaks on rejected Host");
      assert.equal(res.json.quotes, undefined);
      assert.equal(res.headers["cache-control"], "no-store");
      res = await app.request("GET", "/", { headers: { Host: badHost } });
      assert.equal(res.status, 403, "GET / Host=" + JSON.stringify(badHost));
      assert.ok(!res.text.includes("<!doctype"), "no dashboard HTML leaks");
      res = await app.request("GET", "/api/watchlist", { headers: { Host: badHost } });
      assert.equal(res.status, 403, "GET /api/watchlist Host=" + JSON.stringify(badHost));
      const searchBefore = app.requests("search").length;
      res = await app.request("GET", "/api/search?q=gzmt", { headers: { Host: badHost } });
      assert.equal(res.status, 403, "GET /api/search Host=" + JSON.stringify(badHost));
      assert.equal(app.requests("search").length, searchBefore, "rejected Host never reaches the search upstream");
      // PUT without Origin but with a spoofed Host must be rejected before touching disk or state.
      res = await app.request("PUT", "/api/watchlist", { headers: { "Content-Type": "application/json", Host: badHost }, body: JSON.stringify({ items: goodItems }) });
      assert.equal(res.status, 403, "PUT no-Origin Host=" + JSON.stringify(badHost) + " -> " + res.status + " " + res.text);
      assert.equal(res.json.ok, undefined);
      // PUT with an allowed Origin but bad Host is still rejected (Host is validated first).
      res = await app.request("PUT", "/api/watchlist", { headers: { "Content-Type": "application/json", Host: badHost, Origin: "http://127.0.0.1:" + app.port }, body: JSON.stringify({ items: goodItems }) });
      assert.equal(res.status, 403, "PUT with Origin Host=" + JSON.stringify(badHost));
      res = await postLayout(app, { desiredShapeHeight: 777 }, { headers: { Host: badHost } });
      assert.equal(res.status, 403, "POST /api/layout Host=" + JSON.stringify(badHost) + " -> " + res.status + " " + res.text);
      assert.equal(res.json.ok, undefined);
    }
    assert.equal(app.requests("rpc").length, 0, "rejected layout reports never reach the Atoll RPC socket");
    assert.equal(existsSync(join(app.home, "watchlist.json")), false, "rejected Host PUTs never write the store");
    assert.deepEqual((await app.request("GET", "/api/watchlist")).json, { items: DEFAULT_WATCHLIST });
    assert.equal(app.requests("unexpected").length, 0);
    // Legit loopback Hosts keep working (default, localhost, uppercase localhost).
    const viaIp = await app.request("GET", "/data", { headers: { Host: "127.0.0.1:" + app.port } });
    assert.equal(viaIp.status, 200);
    const viaLocalhost = await app.request("GET", "/data", { headers: { Host: "localhost:" + app.port } });
    assert.equal(viaLocalhost.status, 200);
    assert.deepEqual(viaLocalhost.json.watchlist, DEFAULT_WATCHLIST);
    const viaUpper = await app.request("GET", "/data", { headers: { Host: "LOCALHOST:" + app.port } });
    assert.equal(viaUpper.status, 200, "Host comparison is case-insensitive");
    const putNoOrigin = await app.request("PUT", "/api/watchlist", { headers: { "Content-Type": "application/json", Host: "localhost:" + app.port }, body: JSON.stringify({ items: goodItems }) });
    assert.equal(putNoOrigin.status, 200, "valid Host + no Origin PUT follows the normal contract: " + putNoOrigin.text);
    assert.deepEqual(putNoOrigin.json.snapshot.watchlist, goodItems);
    assert.deepEqual(JSON.parse(readFileSync(join(app.home, "watchlist.json"), "utf8")), { items: goodItems });
    const layoutNoOrigin = await postLayout(app, { desiredShapeHeight: 448 }, { headers: { Host: "localhost:" + app.port } });
    assert.equal(layoutNoOrigin.status, 200, "valid Host + no Origin POST /api/layout is accepted: " + layoutNoOrigin.text);
    assert.deepEqual(layoutNoOrigin.json, { ok: true, desiredShapeHeight: 448 });
  } finally {
    await app.close();
  }
});

test("concurrent PUT vs stale refresh: a slow earlier quotes fetch never overwrites the newer watchlist quotes", async () => {
  const app = await startApp();
  try {
    await waitFor(app, (s) => s.online === true && s.watchlist.length === 3 && s.quotes.every((q) => Number.isFinite(q.price)), "concurrency app ready");
    app.setControl({ slowQuoteCodes: ["sz000002"], quotesSlowMs: 800 });
    const defaults = DEFAULT_WATCHLIST.map((item) => ({ ...item }));
    const slowItems = [...defaults, { code: "sz000002", name: "万科A", type: "GP-A" }];
    const fastItems = [...defaults, { code: "sh600519", name: "贵州茅台", type: "GP-A" }];
    const slowPut = putWatchlist(app, { items: slowItems });
    const started = Date.now();
    while (!app.requests("quotes").some((entry) => entry.codes.includes("sz000002"))) {
      if (Date.now() - started > 3000) throw new Error("the slow quotes fetch never started");
      await new Promise((resolveWait) => setTimeout(resolveWait, 15));
    }
    // While A's background quotes fetch is still in flight, B saves a different list with a new code and refreshes quickly.
    const fastRes = await putWatchlist(app, { items: fastItems });
    assert.equal(fastRes.status, 200, fastRes.text);
    assert.deepEqual(fastRes.json.snapshot.watchlist, fastItems, "B acknowledges its saved list immediately");
    const fastData = await waitFor(app, (s) => s.watchlist.length === fastItems.length && s.watchlist.every((item, index) => item.code === fastItems[index].code) && s.quotes.length === fastItems.length && s.quotes.every((q) => Number.isFinite(q.price)) && s.watchlist.every((item) => s.charts[item.code] && s.charts[item.code].minute.length === 3), "B's background quotes and charts");
    const fastUpdatedAt = fastData.updatedAt;
    const fastLastSuccessAt = fastData.lastSuccessAt;
    assert.equal(fastData.quotes.find((q) => q.code === "sh600519").price, 1234.56);
    assert.equal(fastData.quotes.find((q) => q.code === "sh600519").pct, 1.01);
    const slowRes = await slowPut;
    assert.equal(slowRes.status, 200, slowRes.text);
    assert.deepEqual(slowRes.json.snapshot.watchlist, slowItems, "A's immediate acknowledgement carries the list it saved");
    // Let A's delayed background refresh resolve after B has already applied its quotes.
    await new Promise((resolveWait) => setTimeout(resolveWait, 1100));
    const data = (await app.request("GET", "/data")).json;
    assert.deepEqual(data.watchlist, fastItems, "the newer saved watchlist stays authoritative");
    assert.deepEqual(data.quotes.map((q) => q.code), fastItems.map((item) => item.code));
    assert.ok(data.quotes.every((q) => Number.isFinite(q.price)), "no quote is nulled by the stale refresh");
    const moutai = data.quotes.find((q) => q.code === "sh600519");
    assert.equal(moutai.price, 1234.56, "new code quote survives the older slow refresh");
    assert.equal(moutai.pct, 1.01);
    assert.ok(data.updatedAt >= fastUpdatedAt, "stale refresh must not move updatedAt backwards");
    assert.ok(data.lastSuccessAt >= fastLastSuccessAt);
    assert.equal(data.online, true);
    assert.equal(data.lastError, null);
    assert.ok(!("sz000002" in data.charts), "superseded code has no chart in the newer state");
    assert.deepEqual(Object.keys(data.charts).sort(), [...fastItems.map((item) => item.code)].sort());
    assert.deepEqual(JSON.parse(readFileSync(join(app.home, "watchlist.json"), "utf8")), { items: fastItems }, "disk holds the last saved list");
    const quotesLog = app.requests("quotes");
    assert.ok(quotesLog.some((entry) => entry.codes.includes("sz000002")), "slow request was issued");
    assert.ok(quotesLog.some((entry) => entry.codes.includes("sh600519") && !entry.codes.includes("sz000002")), "fast request was issued");
    assert.deepEqual(app.requests("unexpected"), []);
  } finally {
    await app.close();
  }
});

test("PUT acknowledgement does not wait for upstream quotes: 1500ms delayed fetchQuotes still returns 200 in <500ms, and /data fills quotes + charts afterwards", async () => {
  const app = await startApp();
  try {
    await waitFor(app, (s) => s.online === true && s.watchlist.length === 3 && s.quotes.every((q) => Number.isFinite(q.price)), "latency app ready");
    app.setControl({ slowQuoteCodes: ["sz000002"], quotesSlowMs: 1500 });
    const defaults = DEFAULT_WATCHLIST.map((item) => ({ ...item }));
    const items = [...defaults, { code: "sz000002", name: "万科A", type: "GP-A" }];
    const started = Date.now();
    const res = await putWatchlist(app, { items });
    const elapsed = Date.now() - started;
    assert.equal(res.status, 200, res.text);
    assert.ok(elapsed < 500, "PUT acknowledgement must not wait for the slow quotes refresh, took " + elapsed + "ms");
    assert.equal(res.json.ok, true);
    assert.deepEqual(res.json.snapshot.watchlist, items, "the acknowledgement already carries the saved list");
    assert.deepEqual(res.json.snapshot.quotes.map((q) => q.code), items.map((item) => item.code));
    assert.equal(res.json.snapshot.quotes[3].price, null, "the new code is still a JSON-null placeholder in the immediate acknowledgement");
    // The response is acknowledged before the background refresh starts/logs; allow a short scheduling window.
    const quoteIssuedDeadline = Date.now() + 1000;
    while (Date.now() < quoteIssuedDeadline && !app.requests("quotes").some((entry) => entry.codes.includes("sz000002"))) {
      await sleepMs(15);
    }
    assert.ok(app.requests("quotes").some((entry) => entry.codes.includes("sz000002")), "the background quotes fetch has been issued");
    assert.deepEqual(JSON.parse(readFileSync(join(app.home, "watchlist.json"), "utf8")), { items });
    // After the delayed upstream fetch resolves, subsequent /data polls contain every quote and chart.
    const data = await waitFor(app, (s) => s.watchlist.length === items.length && s.quotes.length === items.length && s.quotes.every((q) => Number.isFinite(q.price)) && items.every((item) => s.charts[item.code] && s.charts[item.code].minute.length === 3), "quotes and charts filled after slow background refresh", 5000);
    const vanke = data.quotes.find((q) => q.code === "sz000002");
    assert.equal(vanke.price, 8.8);
    assert.equal(vanke.pct, 2.33);
    assert.equal(data.online, true);
    assert.equal(data.lastError, null);
    assert.ok(Date.now() - started >= 1300, "the background quotes fetch really was delayed ~1.5s");
    assert.deepEqual(app.requests("unexpected"), []);
  } finally {
    await app.close();
  }
});

test("POST /api/layout validation: Content-Type, JSON, finite 160..4000 bound, rounding in descriptor, 1024-byte body limit; rejected values never reach RPC", async () => {
  const app = await startApp({ control: { rpc: "ok" } });
  try {
    await waitFor(app, (s) => s.online === true && s.watchlist.length === 3 && s.quotes.every((q) => Number.isFinite(q.price)), "layout validation app ready");
    const present = await waitRpc(app, (r) => r.method === "atoll.presentNotchExperience", "initial present");
    assert.equal(layoutShape(present), 420, "INITIAL_SHAPE_HEIGHT=420 is only the bootstrap descriptor");
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.method === "atoll.presentNotchExperience" && r.ok, "initial present resolved");
    const updates = () => app.requests("rpc").filter((r) => r.method === "atoll.updateNotchExperience");

    // A valid report with extra viewport fields: only desiredShapeHeight matters.
    let res = await postLayout(app, { desiredShapeHeight: 600, viewportWidth: 900, viewportHeight: 500, rows: 6 });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.desiredShapeHeight, 600);
    let update = await waitRpc(app, (r) => r.method === "atoll.updateNotchExperience" && layoutShape(r) === 600, "update 600");
    assert.equal(layoutPage(update), 540, "page fallback height is shape - 60 chrome");
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.id === update.id && r.ok, "update 600 resolved");
    const updatesBeforeInvalid = updates().length;

    for (const headers of [{}, { "Content-Type": "text/plain" }, { "Content-Type": "application/x-www-form-urlencoded" }]) {
      res = await app.request("POST", "/api/layout", { headers, body: JSON.stringify({ desiredShapeHeight: 700 }) });
      assert.equal(res.status, 415, "bad Content-Type " + JSON.stringify(headers) + " -> " + res.status + " " + res.text);
      assert.equal(typeof res.json.error, "string");
      assert.equal(res.json.ok, undefined);
    }
    const invalidBodies = [
      ["bad JSON", "{"], ["empty body", ""], ["JSON null", "null"], ["JSON array", "[600]"], ["JSON string", "\"600\""],
      ["missing field", "{}"],
      ["string value", JSON.stringify({ desiredShapeHeight: "600" })],
      ["boolean value", JSON.stringify({ desiredShapeHeight: true })],
      ["null value", JSON.stringify({ desiredShapeHeight: null })],
      ["array value", JSON.stringify({ desiredShapeHeight: [600] })],
      ["object value", JSON.stringify({ desiredShapeHeight: {} })],
      ["Infinity overflow", "{\"desiredShapeHeight\":1e999}"],
      ["-Infinity overflow", "{\"desiredShapeHeight\":-1e999}"],
      ["NaN literal", "{\"desiredShapeHeight\":NaN}"],
      ["159", JSON.stringify({ desiredShapeHeight: 159 })],
      ["159.999", JSON.stringify({ desiredShapeHeight: 159.999 })],
      ["0", JSON.stringify({ desiredShapeHeight: 0 })],
      ["negative", JSON.stringify({ desiredShapeHeight: -1 })],
      ["4000.001", JSON.stringify({ desiredShapeHeight: 4000.001 })],
      ["5000", JSON.stringify({ desiredShapeHeight: 5000 })],
      ["1e9", JSON.stringify({ desiredShapeHeight: 1e9 })],
      ["1e300", JSON.stringify({ desiredShapeHeight: 1e300 })],
    ];
    for (const [label, body] of invalidBodies) {
      res = await postLayout(app, body);
      assert.equal(res.status, 400, label + " -> " + res.status + " " + res.text);
      assert.equal(typeof res.json.error, "string", label + " must include an error message");
      assert.equal(res.json.ok, undefined, label + " must not look like success");
    }
    await sleepMs(280);
    assert.equal(updates().length, updatesBeforeInvalid, "rejected Content-Type/JSON/bounds reports never trigger updateNotchExperience");
    assert.equal(layoutShape(updates().at(-1)), 600, "the last accepted height is unchanged by rejected reports");

    // Exactly 1024 bytes is allowed; 1025 bytes is rejected with 413.
    const padBase = JSON.stringify({ desiredShapeHeight: 610, pad: "" });
    const exactBody = JSON.stringify({ desiredShapeHeight: 610, pad: "x".repeat(1024 - Buffer.byteLength(padBase)) });
    assert.equal(Buffer.byteLength(exactBody), 1024);
    res = await postLayout(app, exactBody);
    assert.equal(res.status, 200, "1024-byte body must be accepted: " + res.text);
    assert.equal(res.json.ok, true);
    const up610 = await waitRpc(app, (r) => r.method === "atoll.updateNotchExperience" && layoutShape(r) === 610, "update 610 at body limit");
    assert.equal(layoutPage(up610), 550);
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.id === up610.id && r.ok, "update 610 resolved");
    const overBase = JSON.stringify({ desiredShapeHeight: 777, pad: "" });
    const overBody = JSON.stringify({ desiredShapeHeight: 777, pad: "x".repeat(1025 - Buffer.byteLength(overBase)) });
    assert.equal(Buffer.byteLength(overBody), 1025);
    res = await postLayout(app, overBody);
    assert.equal(res.status, 413, "1025-byte body must be rejected as too large: " + res.status + " " + res.text);
    assert.equal(typeof res.json.error, "string");
    assert.equal(res.json.ok, undefined);
    await sleepMs(280);
    assert.equal(layoutShape(updates().at(-1)), 610, "the oversized body never changed desiredShapeHeight");
    const countAfterOversize = updates().length;

    // Accepted boundaries (160 and 4000, no 420 cap) and rounding to whole points in the descriptor.
    const cases = [
      { sent: 160, shape: 160, page: 120 },
      { sent: 160.6, shape: 161, page: 120 },
      { sent: 460.6, shape: 461, page: 401 },
      { sent: 900, shape: 900, page: 840 },
      { sent: 3999.4, shape: 3999, page: 3939 },
      { sent: 4000, shape: 4000, page: 3940 },
    ];
    let expectedUpdates = countAfterOversize;
    for (const item of cases) {
      res = await postLayout(app, { desiredShapeHeight: item.sent });
      assert.equal(res.status, 200, "height " + item.sent + " must be accepted: " + res.text);
      assert.equal(res.json.ok, true);
      assert.equal(res.json.desiredShapeHeight, item.shape, "response reports the rounded integer desiredShapeHeight for " + item.sent);
      const up = await waitRpc(app, (r) => r.method === "atoll.updateNotchExperience" && layoutShape(r) === item.shape, "update shape " + item.shape);
      expectedUpdates += 1;
      assert.equal(updates().length, expectedUpdates, "one RPC for each changed accepted value");
      assert.equal(layoutPage(up), item.page, "page fallback height for shape " + item.shape);
      const desc = up.params.descriptor;
      assert.equal(desc.tab.contentLayout, "contentOnly");
      assert.equal(desc.tab.allowWebInteraction, true);
      assert.equal(desc.tab.webContent.allowLocalhostRequests, true);
      assert.equal(desc.tab.webContent.allowRemoteRequests, false);
      await waitRpc(app, (r) => r.kind === "rpcResult" && r.id === up.id && r.ok, "update shape " + item.shape + " resolved");
    }
    // Same value as the last applied one does not send another update.
    res = await postLayout(app, { desiredShapeHeight: 4000 });
    assert.equal(res.status, 200);
    await sleepMs(320);
    assert.equal(updates().length, expectedUpdates, "posting the same desiredShapeHeight does not repeat updateNotchExperience");
    assert.deepEqual(updates().map(layoutShape), [600, 610, 160, 161, 461, 900, 3999, 4000]);
    assert.ok(app.requests("unexpected").length === 0);
  } finally {
    await app.close();
  }
});

test("dynamic updateNotchExperience after first present: one update per change, slow RPC does not delay HTTP 200, single-flight pending coalesces to the latest value", async () => {
  const app = await startApp({ control: { rpc: "ok" } });
  try {
    await waitFor(app, (s) => s.online === true && s.watchlist.length === 3 && s.quotes.every((q) => Number.isFinite(q.price)), "layout dynamic app ready");
    const present = await waitRpc(app, (r) => r.method === "atoll.presentNotchExperience", "initial present");
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.method === "atoll.presentNotchExperience" && r.ok, "initial present resolved");
    const baseDescriptor = present.params.descriptor;
    assert.equal(layoutShape(present), 420);
    assert.equal(layoutPage(present), 360);
    assert.equal(baseDescriptor.tab.contentLayout, "contentOnly");
    assert.equal(baseDescriptor.id, "a-share-dashboard");
    assert.equal(baseDescriptor.bundleIdentifier, "com.fa.atoll-astock");
    assert.equal(baseDescriptor.tab.allowWebInteraction, true);
    assert.equal(baseDescriptor.tab.webContent.allowLocalhostRequests, true);
    assert.equal(baseDescriptor.tab.webContent.allowRemoteRequests, false);
    assert.ok(typeof baseDescriptor.accentColor === "object" && baseDescriptor.accentColor !== null, "descriptor keeps the accentColor from current state");
    const updates = () => app.requests("rpc").filter((r) => r.method === "atoll.updateNotchExperience");
    assert.equal(updates().length, 0, "presenting alone does not send an update");

    // First layout change after present -> exactly one update, with the complete descriptor from current state.
    let started = Date.now();
    let res = await postLayout(app, { desiredShapeHeight: 460 });
    assert.equal(res.status, 200, res.text);
    assert.ok(Date.now() - started < 500, "POST /api/layout returns immediately");
    assert.deepEqual(res.json, { ok: true, desiredShapeHeight: 460 });
    const up460 = await waitRpc(app, (r) => r.method === "atoll.updateNotchExperience" && layoutShape(r) === 460, "first update 460");
    assert.equal(layoutPage(up460), 400);
    const desc460 = up460.params.descriptor;
    assert.equal(desc460.id, baseDescriptor.id);
    assert.equal(desc460.bundleIdentifier, baseDescriptor.bundleIdentifier);
    assert.equal(desc460.priority, baseDescriptor.priority);
    assert.deepEqual(desc460.accentColor, baseDescriptor.accentColor, "full descriptor rebuilt from live state keeps accentColor");
    assert.equal(desc460.tab.title, "A股");
    assert.equal(desc460.tab.iconSymbolName, "chart.line.uptrend.xyaxis");
    assert.equal(desc460.tab.contentLayout, "contentOnly");
    assert.equal(desc460.tab.allowWebInteraction, true);
    assert.equal(desc460.tab.webContent.allowLocalhostRequests, true);
    assert.equal(desc460.tab.webContent.allowRemoteRequests, false);
    assert.equal(desc460.tab.webContent.isTransparent, true);
    assert.match(desc460.tab.webContent.html, /127\.0\.0\.1:/);
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.id === up460.id && r.ok, "update 460 resolved");
    assert.equal(updates().length, 1);

    // Same value again: no duplicate update.
    res = await postLayout(app, { desiredShapeHeight: 460 });
    assert.equal(res.status, 200);
    await sleepMs(320);
    assert.equal(updates().length, 1, "identical desired height never repeats updateNotchExperience");

    // Slow RPC: 530 goes in flight; 600 then 720 arrive while it is pending. Only the newest (720) is sent afterwards.
    app.setControl({ layoutDelayMs: 500 });
    started = Date.now();
    res = await postLayout(app, { desiredShapeHeight: 530 });
    assert.equal(res.status, 200);
    assert.ok(Date.now() - started < 500, "HTTP 200 does not wait for the slow updateNotchExperience RPC");
    const up530 = await waitRpc(app, (r) => r.method === "atoll.updateNotchExperience" && layoutShape(r) === 530, "in-flight update 530");
    assert.equal(updates().length, 2);
    for (const height of [600, 720]) {
      started = Date.now();
      res = await postLayout(app, { desiredShapeHeight: height });
      assert.equal(res.status, 200);
      assert.ok(Date.now() - started < 500, "POST " + height + " returns immediately while update 530 is in flight");
    }
    assert.equal(updates().length, 2, "only one updateNotchExperience is in flight at a time");
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.id === up530.id && r.ok, "slow update 530 resolved");
    const up720 = await waitRpc(app, (r) => r.method === "atoll.updateNotchExperience" && layoutShape(r) === 720, "coalesced latest update 720");
    assert.equal(layoutPage(up720), 660);
    assert.equal(updates().length, 3);
    assert.deepEqual(updates().map(layoutShape), [460, 530, 720], "intermediate 600 is dropped; pending coalesces to the latest value 720");
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.id === up720.id && r.ok, "coalesced update 720 resolved");
    await sleepMs(350);
    assert.equal(updates().length, 3, "no extra update remains after the pending value is applied");
    assert.deepEqual(updates().map(layoutShape), [460, 530, 720]);

    // Back to immediate RPCs: the same 720 is not repeated, a new value is sent once.
    app.setControl({ layoutDelayMs: 0 });
    res = await postLayout(app, { desiredShapeHeight: 720 });
    assert.equal(res.status, 200);
    await sleepMs(280);
    assert.equal(updates().length, 3);
    res = await postLayout(app, { desiredShapeHeight: 648 });
    assert.equal(res.status, 200);
    const up648 = await waitRpc(app, (r) => r.method === "atoll.updateNotchExperience" && layoutShape(r) === 648, "update 648 after drain");
    assert.equal(layoutPage(up648), 588);
    assert.equal(updates().length, 4);
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.id === up648.id && r.ok, "update 648 resolved");
    assert.equal(app.requests("unexpected").length, 0);
  } finally {
    await app.close();
  }
});

test("layout report before the first present waits for presentation and is then applied once with the live desired height", async () => {
  const app = await startApp({ control: { rpc: "ok", presentDelayMs: 700 } });
  try {
    await waitFor(app, (s) => s.online === true && s.watchlist.length === 3 && s.quotes.every((q) => Number.isFinite(q.price)), "pre-present app ready");
    const present = await waitRpc(app, (r) => r.method === "atoll.presentNotchExperience", "delayed present");
    assert.equal(layoutShape(present), 420, "present was built with the bootstrap height before the report");
    // Report a new height while presentNotchExperience is still awaiting its response.
    const started = Date.now();
    const res = await postLayout(app, { desiredShapeHeight: 530 });
    assert.equal(res.status, 200);
    assert.ok(Date.now() - started < 500, "layout POST is not blocked by a pending presentation");
    await sleepMs(220);
    const updatesBeforePresent = app.requests("rpc").filter((r) => r.method === "atoll.updateNotchExperience");
    assert.equal(updatesBeforePresent.length, 0, "no updateNotchExperience is sent before the tab is presented");
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.method === "atoll.presentNotchExperience" && r.ok, "delayed present resolved", 4000);
    const update = await waitRpc(app, (r) => r.method === "atoll.updateNotchExperience" && layoutShape(r) === 530, "post-present update 530", 4000);
    assert.equal(layoutPage(update), 470);
    assert.equal(update.params.descriptor.tab.contentLayout, "contentOnly");
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.id === update.id && r.ok, "post-present update resolved", 4000);
    const updates = app.requests("rpc").filter((r) => r.method === "atoll.updateNotchExperience");
    assert.equal(updates.length, 1, "the desired height reported before presentation is applied exactly once after present");
    assert.deepEqual(updates.map(layoutShape), [530]);
  } finally {
    await app.close();
  }
});

test("layout RPC failure is isolated from HTTP, /data and watchlist saves; the latest height is retried after ~3s and then updates normally", async () => {
  const app = await startApp({ control: { rpc: "ok" } });
  try {
    await waitFor(app, (s) => s.online === true && s.watchlist.length === 3 && s.watchlist.every((item) => s.charts[item.code] && s.charts[item.code].minute.length === 3), "failure app ready");
    await waitRpc(app, (r) => r.method === "atoll.presentNotchExperience", "present");
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.method === "atoll.presentNotchExperience" && r.ok, "present resolved");
    app.setControl({ layoutFail: true, layoutDelayMs: 140 });
    const started = Date.now();
    let res = await postLayout(app, { desiredShapeHeight: 530 });
    assert.equal(res.status, 200, "RPC failure must not turn POST /api/layout into an error: " + res.text);
    assert.ok(Date.now() - started < 500, "POST /api/layout acknowledges without waiting for the failing RPC");
    const failedUpdate = await waitRpc(app, (r) => r.method === "atoll.updateNotchExperience" && layoutShape(r) === 530, "failing update attempt");
    const failedResult = await waitRpc(app, (r) => r.kind === "rpcResult" && r.id === failedUpdate.id && r.ok === false, "failed layout result");
    assert.match(failedResult.error, /stub layout failure/);
    const failedAt = Date.now();

    // While the RPC is failing, HTTP data and watchlist persistence remain fully functional.
    const dataRes = await app.request("GET", "/data");
    assert.equal(dataRes.status, 200);
    assert.equal(dataRes.json.online, true);
    assert.equal(dataRes.json.watchlist.length, 3);
    act: {
      const items = [...DEFAULT_WATCHLIST, { code: "sz000002", name: "万科A", type: "GP-A" }];
      const put = await putWatchlist(app, { items });
      assert.equal(put.status, 200, "PUT still succeeds while layout RPC is failing: " + put.text);
      assert.equal(put.json.snapshot.watchlist.length, 4);
      assert.deepEqual(JSON.parse(readFileSync(join(app.home, "watchlist.json"), "utf8")), { items });
    }
    const stillOnline = await waitFor(app, (s) => s.online === true && s.watchlist.length === 4 && s.quotes.every((q) => Number.isFinite(q.price)), "data still refreshes after layout failure");
    assert.equal(stillOnline.watchlist.length, 4);

    // Clear the failure; the automatic retry (~3s after the failed attempt) sends the latest desired height once.
    app.setControl({ layoutFail: false, layoutDelayMs: 0 });
    const retry = await waitRpc(app, (r) => r.method === "atoll.updateNotchExperience" && layoutShape(r) === 530 && r.id !== failedUpdate.id, "layout retry", 5500);
    const retryDelay = Date.now() - failedAt;
    assert.ok(retryDelay >= 2500 && retryDelay <= 4500, "retry happens about 3s after the failure, got " + retryDelay + "ms");
    assert.equal(layoutPage(retry), 470, "retry rebuilds the descriptor from current state");
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.id === retry.id && r.ok, "retry resolved");
    const updatesAfterRetry = () => app.requests("rpc").filter((r) => r.method === "atoll.updateNotchExperience");
    const countAfterRetry = updatesAfterRetry().length;
    res = await postLayout(app, { desiredShapeHeight: 530 });
    assert.equal(res.status, 200);
    await sleepMs(350);
    assert.equal(updatesAfterRetry().length, countAfterRetry, "after a successful retry the same height is not re-sent");
    res = await postLayout(app, { desiredShapeHeight: 680 });
    assert.equal(res.status, 200);
    const up680 = await waitRpc(app, (r) => r.method === "atoll.updateNotchExperience" && layoutShape(r) === 680, "update after recovered retry");
    assert.equal(layoutPage(up680), 620);
    await waitRpc(app, (r) => r.kind === "rpcResult" && r.id === up680.id && r.ok, "update 680 resolved");
    assert.equal(app.requests("unexpected").length, 0);
  } finally {
    await app.close();
  }
});
