// Ephemeral localhost fixture server for dashboard runtime tests.
// Serves the real dashboard.html and a fixed/stubbed /data payload; never touches the public network.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
export const DASHBOARD_PATH = resolve(HERE, "../../dashboard.html");

export async function startFixtureServer({ fixture, delayMs = 0, dashboardPath = DASHBOARD_PATH } = {}) {
  const ctx = {
    fixture,
    delayMs,
    mode: "ok", // "ok" | "error"
    errorStatus: 503,
    failFromRequest: 0,
    requests: [],
    dataRequests: 0,
    timers: new Set(),
  };

  const wait = (ms) => new Promise((resolveWait) => {
    const timer = setTimeout(() => { ctx.timers.delete(timer); resolveWait(); }, ms);
    ctx.timers.add(timer);
  });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      ctx.requests.push({ method: req.method, path: url.pathname + url.search });
      const send = (status, type, body) => {
        res.writeHead(status, {
          "Content-Type": type,
          "Cache-Control": "no-store",
          "Access-Control-Allow-Origin": "*",
        });
        res.end(body);
      };
      if (req.method !== "GET") return send(405, "text/plain; charset=utf-8", "method not allowed");
      if (url.pathname === "/data") {
        ctx.dataRequests += 1;
        const requestNumber = ctx.dataRequests;
        if (ctx.delayMs > 0) await wait(ctx.delayMs);
        if (ctx.mode === "error" || (ctx.failFromRequest && requestNumber >= ctx.failFromRequest)) {
          return send(ctx.errorStatus, "text/plain; charset=utf-8", "unavailable");
        }
        if (typeof ctx.fixture === "function") ctx.fixture = await ctx.fixture();
        return send(200, "application/json; charset=utf-8", JSON.stringify(ctx.fixture ?? {}));
      }
      if (url.pathname === "/viewport") {
        res.writeHead(204);
        return res.end();
      }
      if (url.pathname === "/favicon.ico") {
        res.writeHead(204);
        return res.end();
      }
      if (url.pathname === "/" || url.pathname === "/index.html") {
        const html = await readFile(dashboardPath, "utf8");
        return send(200, "text/html; charset=utf-8", html);
      }
      return send(404, "text/plain; charset=utf-8", "not found");
    } catch (error) {
      try {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("fixture server error: " + (error?.message ?? String(error)));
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
    origin,
    port,
    ctx,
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
