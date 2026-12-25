// Ephemeral localhost v3 fixture server for dashboard runtime tests.
// Serves the real dashboard.html plus in-memory /data, /api/watchlist and /api/search.
// No public network, no real ~/.atoll-astock file access.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { validateWatchlist } from "../../lib/watchlist.js";
import { makeSnapshot, searchResultsFor, PHASE, UPDATED_AT } from "./fixture.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const DASHBOARD_PATH = resolve(HERE, "../../dashboard.html");
const MAX_BODY_BYTES = 32_768;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function nextSnapshotFor(items, previous) {
  const next = makeSnapshot({
    items,
    phase: previous?.phase ?? PHASE,
    online: previous?.online ?? true,
    updatedAt: previous?.updatedAt ?? UPDATED_AT,
    lastSuccessAt: previous?.lastSuccessAt ?? UPDATED_AT,
    lastError: previous?.lastError ?? null,
  });
  if (previous) {
    const prevQuotes = new Map((previous.quotes || []).map((quote) => [quote.code, quote]));
    next.quotes = next.quotes.map((quote) => (prevQuotes.has(quote.code) ? { ...quote, ...prevQuotes.get(quote.code) } : quote));
    const prevCharts = previous.charts || {};
    for (const code of Object.keys(next.charts)) {
      if (prevCharts[code]) next.charts[code] = prevCharts[code];
    }
  }
  return next;
}

export async function startFixtureServer({ fixture, delayMs = 0, dashboardPath = DASHBOARD_PATH, searchDelayMs = 0 } = {}) {
  const initial = fixture ? clone(fixture) : makeSnapshot();
  const ctx = {
    snapshot: initial,
    items: initial.watchlist.map((item) => ({ ...item })),
    requests: [],
    dataRequests: 0,
    dataMode: "ok", // ok | error | network
    dataStatus: 503,
    dataDelayMs: delayMs,
    dataFailFrom: 0,
    dataQueue: [], // optional FIFO of { snapshot?, delayMs?, status?, destroy? }
    searchMode: "ok", // ok | error | network
    searchStatus: 502,
    searchDelayMs,
    searchHandler: null, // optional async ({ query, ctx }) => { status?, body?, delayMs?, destroy? }
    searchRequests: [],
    putMode: "ok", // ok | error | network
    putStatus: 500,
    putDelayMs: 0,
    puts: [],
    putRequests: 0,
    layoutMode: "ok", // ok | error | network
    layoutStatus: 500,
    layoutDelayMs: 0,
    layoutRequests: [],
    layoutInvalid: [],
    buildSnapshot: null, // optional (items, previous) => snapshot
    timers: new Set(),
  };

  const wait = (ms) => new Promise((resolveWait) => {
    if (!(ms > 0)) { resolveWait(); return; }
    const timer = setTimeout(() => { ctx.timers.delete(timer); resolveWait(); }, ms);
    ctx.timers.add(timer);
  });
  ctx.wait = wait;

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      const send = (status, type, body, extraHeaders = {}) => {
        if (res.writableEnded) return;
        res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", ...extraHeaders });
        res.end(body);
      };
      const sendJson = (status, payload) => send(status, "application/json; charset=utf-8", JSON.stringify(payload));
      const entry = { method: req.method, path: url.pathname + url.search, headers: req.headers };
      ctx.requests.push(entry);

      if (url.pathname === "/viewport") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (url.pathname === "/favicon.ico") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (url.pathname === "/" || url.pathname === "/index.html") {
        if (req.method !== "GET") return send(405, "text/plain; charset=utf-8", "method not allowed");
        const html = await readFile(dashboardPath, "utf8");
        return send(200, "text/html; charset=utf-8", html);
      }

      if (url.pathname === "/data") {
        if (req.method !== "GET") return send(405, "text/plain; charset=utf-8", "method not allowed");
        ctx.dataRequests += 1;
        const requestNumber = ctx.dataRequests;
        const queued = ctx.dataQueue.length ? ctx.dataQueue.shift() : null;
        if (queued) {
          await wait(queued.delayMs ?? 0);
          if (queued.destroy) { res.destroy(); return; }
          if (queued.status) return send(queued.status, "text/plain; charset=utf-8", "unavailable");
          return sendJson(200, queued.snapshot ?? ctx.snapshot);
        }
        await wait(ctx.dataDelayMs);
        if (ctx.dataMode === "network") { res.destroy(); return; }
        if (ctx.dataMode === "error" || (ctx.dataFailFrom && requestNumber >= ctx.dataFailFrom)) {
          return send(ctx.dataStatus, "text/plain; charset=utf-8", "unavailable");
        }
        let payload = ctx.snapshot;
        if (typeof payload === "function") payload = await payload();
        return sendJson(200, payload);
      }

      if (url.pathname === "/api/layout" && req.method === "POST") {
        const contentType = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
        if (contentType !== "application/json") {
          req.resume();
          ctx.layoutInvalid.push({ reason: "content-type", contentType, at: Date.now() });
          return sendJson(415, { error: "Content-Type 必须为 application/json" });
        }
        const raw = await new Promise((resolveBody, rejectBody) => {
          const chunks = [];
          let size = 0;
          let done = false;
          req.on("data", (chunk) => {
            if (done) return;
            size += chunk.length;
            if (size > 1024) { done = true; rejectBody(Object.assign(new Error("too large"), { code: "BODY_TOO_LARGE" })); return; }
            chunks.push(chunk);
          });
          req.on("end", () => { if (!done) { done = true; resolveBody(Buffer.concat(chunks).toString("utf8")); } });
          req.on("error", (error) => { if (!done) { done = true; rejectBody(error); } });
        }).catch((error) => {
          if (error?.code === "BODY_TOO_LARGE") return null;
          throw error;
        });
        if (raw === null) {
          ctx.layoutInvalid.push({ reason: "body-size", at: Date.now() });
          return sendJson(413, { error: "请求体过大（上限 1024 字节）" });
        }
        let payload;
        try { payload = JSON.parse(raw); } catch {
          ctx.layoutInvalid.push({ reason: "json", raw, at: Date.now() });
          return sendJson(400, { error: "请求体不是合法的 JSON" });
        }
        const value = payload && typeof payload === "object" && !Array.isArray(payload) ? payload.desiredShapeHeight : undefined;
        if (typeof value !== "number" || !Number.isFinite(value) || value < 160 || value > 4000) {
          ctx.layoutInvalid.push({ reason: "bounds", value, payload, at: Date.now() });
          return sendJson(400, { error: "desiredShapeHeight 必须为 160 到 4000 之间的有限数" });
        }
        const shape = Math.round(value);
        ctx.layoutRequests.push({
          at: Date.now(),
          desiredShapeHeight: value,
          shape,
          viewportWidth: payload.viewportWidth ?? null,
          viewportHeight: payload.viewportHeight ?? null,
          rows: payload.rows ?? null,
          payload,
          headers: req.headers,
          rawLength: Buffer.byteLength(raw, "utf8"),
        });
        await wait(ctx.layoutDelayMs);
        if (ctx.layoutMode === "network") { res.destroy(); return; }
        if (ctx.layoutMode === "error") return sendJson(ctx.layoutStatus, { error: "layout unavailable" });
        return sendJson(200, { ok: true, desiredShapeHeight: shape });
      }

      if (url.pathname === "/api/watchlist" && req.method === "GET") {
        return sendJson(200, { items: ctx.items.map((item) => ({ ...item })) });
      }

      if (url.pathname === "/api/watchlist" && req.method === "PUT") {
        const contentType = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
        if (contentType !== "application/json") return sendJson(415, { error: "Content-Type 必须为 application/json" });
        const origin = req.headers.origin;
        if (origin !== undefined) {
          const allowedOrigins = ["http://127.0.0.1:" + port, "http://localhost:" + port];
          if (!allowedOrigins.includes(origin)) return sendJson(403, { error: "请求来源不被允许" });
        }
        const raw = await new Promise((resolveBody, rejectBody) => {
          const chunks = [];
          let size = 0;
          let done = false;
          req.on("data", (chunk) => {
            if (done) return;
            size += chunk.length;
            if (size > MAX_BODY_BYTES) { done = true; rejectBody(Object.assign(new Error("too large"), { code: "BODY_TOO_LARGE" })); return; }
            chunks.push(chunk);
          });
          req.on("end", () => { if (!done) { done = true; resolveBody(Buffer.concat(chunks).toString("utf8")); } });
          req.on("error", (error) => { if (!done) { done = true; rejectBody(error); } });
        }).catch((error) => {
          if (error?.code === "BODY_TOO_LARGE") return null;
          throw error;
        });
        if (raw === null) return sendJson(413, { error: "请求体过大" });
        let payload;
        try { payload = JSON.parse(raw); } catch { return sendJson(400, { error: "请求体不是合法的 JSON" }); }
        const checked = validateWatchlist(payload);
        if (!checked.ok) return sendJson(400, { error: checked.error });
        ctx.putRequests += 1;
        ctx.puts.push({ items: checked.items.map((item) => ({ ...item })), raw: payload, origin: origin ?? null, at: Date.now() });
        await wait(ctx.putDelayMs);
        if (ctx.putMode === "network") { res.destroy(); return; }
        if (ctx.putMode === "error") return sendJson(ctx.putStatus, { error: "保存自选列表失败" });
        ctx.items = checked.items.map((item) => ({ ...item }));
        const next = typeof ctx.buildSnapshot === "function" ? ctx.buildSnapshot(ctx.items, ctx.snapshot) : nextSnapshotFor(ctx.items, ctx.snapshot);
        ctx.snapshot = next;
        return sendJson(200, { ok: true, snapshot: next });
      }

      if (url.pathname === "/api/search" && req.method === "GET") {
        const query = String(url.searchParams.get("q") || "").trim();
        const length = Array.from(query).length;
        ctx.searchRequests.push({ query, length, url: url.pathname + url.search, at: Date.now() });
        if (length < 1 || length > 32) return sendJson(400, { error: "搜索关键词需为 1-32 个字符" });
        let plan = null;
        if (typeof ctx.searchHandler === "function") plan = await ctx.searchHandler({ query, ctx, req, res });
        if (res.writableEnded) return;
        if (plan) {
          await wait(plan.delayMs ?? 0);
          if (res.writableEnded) return;
          if (plan.destroy) { res.destroy(); return; }
          if (plan.status && plan.status !== 200) return sendJson(plan.status, plan.body ?? { error: "搜索服务暂时不可用" });
          return sendJson(200, plan.body ?? { results: searchResultsFor(query) });
        }
        await wait(typeof ctx.searchDelayMs === "function" ? ctx.searchDelayMs(query) : ctx.searchDelayMs);
        if (res.writableEnded) return;
        if (ctx.searchMode === "network") { res.destroy(); return; }
        if (ctx.searchMode === "error") return sendJson(ctx.searchStatus, { error: "搜索服务暂时不可用" });
        return sendJson(200, { results: searchResultsFor(query) });
      }

      if (url.pathname.startsWith("/api/")) return sendJson(404, { error: "not found" });
      if (req.method !== "GET") return send(405, "text/plain; charset=utf-8", "method not allowed");
      return send(404, "text/plain; charset=utf-8", "not found");
    } catch (error) {
      try {
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("fixture server error: " + (error?.message ?? String(error)));
        }
      } catch {}
    }
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const port = server.address().port;
  const origin = "http://127.0.0.1:" + port;

  return {
    origin, port, ctx,
    url(query = "") { return origin + "/" + query; },
    async close() {
      for (const timer of ctx.timers) clearTimeout(timer);
      ctx.timers.clear();
      try { server.closeAllConnections?.(); } catch {}
      await new Promise((resolveClose) => {
        const fallback = setTimeout(resolveClose, 1000);
        server.close(() => { clearTimeout(fallback); resolveClose(); });
      });
    },
  };
}
