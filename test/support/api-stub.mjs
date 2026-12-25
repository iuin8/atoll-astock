// Preload stub for server-api.test.mjs: replaces global fetch/WebSocket so the
// copied index.js never reaches the public network or the Atoll RPC socket.
// Behavior is controlled by ATOLL_TEST_CONTROL (JSON file); every upstream
// request is appended to ATOLL_TEST_FETCH_LOG as one JSON line.
import { appendFileSync, readFileSync } from "node:fs";

const controlPath = process.env.ATOLL_TEST_CONTROL;
const logPath = process.env.ATOLL_TEST_FETCH_LOG;

function control() {
  try {
    return JSON.parse(readFileSync(controlPath, "utf8"));
  } catch {
    return {};
  }
}

function log(entry) {
  try {
    appendFileSync(logPath, JSON.stringify(entry) + "\n");
  } catch {}
}

function okResponse(text) {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    headers: new Map([["content-type", "text/plain"]]),
    async text() { return text; },
    async arrayBuffer() { const buffer = Buffer.from(text, "utf8"); return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength); },
    async json() { return JSON.parse(text); },
  };
}

function errorResponse(status) {
  return {
    ok: false,
    status,
    statusText: "ERR",
    headers: new Map(),
    async text() { return ""; },
    async arrayBuffer() { return new ArrayBuffer(0); },
    async json() { throw new Error("stub error response is not JSON"); },
  };
}

// ASCII-only names keep GBK decoding identical to UTF-8 for the stub lines.
const PRICES = {
  sh000001: { name: "IndexA", price: 3619.74, prev: 3616.04, pct: 0.1 },
  sh000688: { name: "Star50", price: 1320.5, prev: 1340.0, pct: -1.46 },
  sz399006: { name: "Gem", price: 2456.78, prev: 2456.78, pct: 0 },
  sh600519: { name: "Moutai", price: 1234.56, prev: 1222.22, pct: 1.01 },
  sz000001: { name: "PingAnBank", price: 10.5, prev: 10.7, pct: -1.87 },
  sh600688: { name: "Sinopec", price: 3.2, prev: 3.1, pct: 3.23 },
  sz000002: { name: "Vanke", price: 8.8, prev: 8.6, pct: 2.33 },
};

function quoteLine(code) {
  const info = PRICES[code] || { name: "Stock" + code.slice(2), price: 10, prev: 9.9, pct: 1.01 };
  const fields = Array.from({ length: 48 }, () => "");
  fields[0] = "1";
  fields[1] = info.name;
  fields[2] = code.slice(2);
  fields[3] = info.price.toFixed(2);
  fields[4] = info.prev.toFixed(2);
  fields[5] = info.prev.toFixed(2);
  fields[30] = "20261223143200";
  fields[31] = (info.price - info.prev).toFixed(2);
  fields[32] = info.pct.toFixed(2);
  fields[33] = (info.price + 1).toFixed(2);
  fields[34] = (info.price - 1).toFixed(2);
  fields[36] = "123456";
  fields[37] = "789000";
  fields[43] = "1.50";
  return 'v_' + code + '="' + fields.join("~") + '";';
}

function searchText(query, ctl) {
  if (ctl.searchResults === "empty" || query === "zzqqq" || query === "none") return 'v_hint="N"';
  return 'v_hint="sh~600519~\\u8d35\\u5dde\\u8305\\u53f0~gzmt~GP-A^sz~000001~\\u5e73\\u5b89\\u94f6\\u884c~payh~GP-A^hk~00700~x~x~GP"';
}

globalThis.fetch = async (input) => {
  const url = typeof input === "string" ? input : input?.url ?? String(input);
  const ctl = control();

  if (url.startsWith("https://qt.gtimg.cn/q=")) {
    const codes = url.slice("https://qt.gtimg.cn/q=".length).split(",").filter(Boolean);
    log({ kind: "quotes", url, codes });
    if (ctl.quotes === "fail") throw new Error("connect ECONNREFUSED stub");
    if (ctl.quotes === "http502") return errorResponse(502);
    // Optional per-code artificial latency (used by the concurrent PUT / stale refresh tests).
    if (Array.isArray(ctl.slowQuoteCodes) && codes.some((code) => ctl.slowQuoteCodes.includes(code))) {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, Number(ctl.quotesSlowMs) || 600));
    }
    const missing = new Set(Array.isArray(ctl.missing) ? ctl.missing : []);
    return okResponse(codes.filter((code) => !missing.has(code)).map(quoteLine).join("\n"));
  }

  if (url.startsWith("https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=")) {
    const code = url.slice(url.indexOf("?code=") + 6);
    log({ kind: "minute", url, code });
    if (ctl.minute === "fail") return errorResponse(500);
    if (ctl.minute && typeof ctl.minute === "object" && ctl.minute[code] === "fail") return errorResponse(500);
    if (ctl.minute && typeof ctl.minute === "object" && ctl.minute[code] === "throw") throw new Error("minute network down");
    const rows = ["0930 12.00 100", "0931 12.50 200", "1500 13.00 300"];
    return okResponse(JSON.stringify({ data: { [code]: { data: { data: rows } } } }));
  }

  if (url.startsWith("https://smartbox.gtimg.cn/s3/")) {
    const parsed = new URL(url);
    const query = parsed.searchParams.get("q");
    log({ kind: "search", url, q: query });
    if (ctl.search === "fail") return errorResponse(502);
    if (ctl.search === "throw") throw new Error("search network down");
    return okResponse(searchText(query, ctl));
  }

  log({ kind: "unexpected", url });
  throw new Error("unexpected fetch in test: " + url);
};

function emitToSocket(target, type, event) {
  const entries = [...(target.listeners.get(type) || [])];
  for (const entry of entries) {
    if (entry.once) {
      const list = target.listeners.get(type) || [];
      const index = list.indexOf(entry);
      if (index >= 0) list.splice(index, 1);
    }
    try { entry.fn(event); } catch {}
  }
}

// By default the stub behaves like the original "no Atoll running" socket:
// it closes immediately so ensureTab fails without sending RPC. With
// control.rpc === "ok" it acts as a controllable Atoll RPC server so the
// dynamic layout contract can be verified without a real host.
class FakeWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.listeners = new Map();
    queueMicrotask(() => {
      if (control().rpc === "ok") {
        this.readyState = FakeWebSocket.OPEN;
        emitToSocket(this, "open", { type: "open" });
        return;
      }
      this.readyState = FakeWebSocket.CLOSED;
      emitToSocket(this, "error", { type: "error" });
      emitToSocket(this, "close", { type: "close" });
    });
  }
  addEventListener(type, fn, options) {
    const list = this.listeners.get(type) || [];
    list.push({ fn, once: Boolean(options?.once) });
    this.listeners.set(type, list);
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type) || [];
    this.listeners.set(type, list.filter((entry) => entry.fn !== fn));
  }
  send(raw) {
    if (this.readyState !== FakeWebSocket.OPEN) throw new Error("WebSocket stub is not open");
    let message;
    try { message = JSON.parse(String(raw)); } catch { return; }
    const ctl = control();
    log({ kind: "rpc", method: message.method, params: message.params, id: message.id });
    const respond = (error = null, result = {}) => {
      if (this.readyState !== FakeWebSocket.OPEN) return;
      log({ kind: "rpcResult", method: message.method, id: message.id, ok: !error, error: error ? error.message : null });
      const payload = error
        ? { jsonrpc: "2.0", id: message.id, error }
        : { jsonrpc: "2.0", id: message.id, result };
      emitToSocket(this, "message", { data: JSON.stringify(payload) });
    };
    const method = message.method;
    if (method === "atoll.requestAuthorization") {
      queueMicrotask(() => respond(null, { authorized: true }));
      return;
    }
    if (method === "atoll.presentNotchExperience") {
      const delay = Number(ctl.presentDelayMs) || 0;
      if (delay > 0) { setTimeout(() => respond(), delay); return; }
      queueMicrotask(() => respond());
      return;
    }
    if (method === "atoll.updateNotchExperience") {
      const error = ctl.layoutFail ? { code: -32000, message: "stub layout failure" } : null;
      const delay = Number(ctl.layoutDelayMs) || 0;
      if (delay > 0) { setTimeout(() => respond(error), delay); return; }
      queueMicrotask(() => respond(error));
      return;
    }
    queueMicrotask(() => respond());
  }
  close() {
    this.readyState = FakeWebSocket.CLOSED;
  }
}
globalThis.WebSocket = FakeWebSocket;
