// Minimal zero-dependency Chrome DevTools Protocol driver (Node >= 22, built-in WebSocket).
// Used by the headless acceptance tests and scripts/visual-check.mjs.
import { spawn } from "node:child_process";
import { accessSync, constants, existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function usable(file) {
  try {
    if (!file || !existsSync(file)) return false;
    if (process.platform !== "win32") accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findChrome() {
  const fromEnv = process.env.ATOLL_CHROME || process.env.CHROME_BIN || process.env.CHROME_PATH;
  const candidates = [];
  if (fromEnv) candidates.push(fromEnv);
  if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      join(homedir(), "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
      join(homedir(), "Applications/Chromium.app/Contents/MacOS/Chromium"),
    );
  } else if (process.platform === "win32") {
    for (const root of [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean)) {
      candidates.push(join(root, "Google", "Chrome", "Application", "chrome.exe"));
      candidates.push(join(root, "Chromium", "Application", "chrome.exe"));
      candidates.push(join(root, "Microsoft", "Edge", "Application", "msedge.exe"));
    }
  } else {
    const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "microsoft-edge", "microsoft-edge-stable"];
    for (const dir of String(process.env.PATH || "").split(delimiter)) {
      if (!dir) continue;
      for (const name of names) candidates.push(join(dir, name));
    }
    candidates.push("/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium");
  }
  return candidates.find(usable) || null;
}

class CDPBrowser {
  constructor(ws, proc, profileDir, chromePath) {
    this.ws = ws;
    this.proc = proc;
    this.profileDir = profileDir;
    this.chromePath = chromePath;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    this.ws.addEventListener("message", (event) => this.#onMessage(event));
    this.ws.addEventListener("close", () => {
      for (const item of this.pending.values()) {
        clearTimeout(item.timer);
        item.reject(new Error("CDP socket closed"));
      }
      this.pending.clear();
    });
  }

  static async connect(wsUrl, proc, profileDir, chromePath) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out opening CDP WebSocket")), 10000);
      ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("CDP WebSocket connection failed")); }, { once: true });
    });
    return new CDPBrowser(ws, proc, profileDir, chromePath);
  }

  #onMessage(event) {
    let message;
    try { message = JSON.parse(typeof event.data === "string" ? event.data : Buffer.from(event.data).toString("utf8")); } catch { return; }
    if (message.id !== undefined) {
      const item = this.pending.get(message.id);
      if (!item) return;
      this.pending.delete(message.id);
      clearTimeout(item.timer);
      if (message.error) item.reject(new Error(message.error.message + " (" + message.error.code + ")"));
      else item.resolve(message.result ?? {});
      return;
    }
    if (!message.method) return;
    const key = (message.sessionId || "") + "|" + message.method;
    const handlers = this.listeners.get(key);
    if (handlers) for (const handler of [...handlers]) handler(message.params || {});
  }

  send(method, params = {}, sessionId, timeoutMs = 15000) {
    if (this.closed) return Promise.reject(new Error("Browser is closed"));
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("CDP command timed out: " + method));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try { this.ws.send(JSON.stringify(payload)); } catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }

  on(sessionId, method, handler) {
    const key = (sessionId || "") + "|" + method;
    let set = this.listeners.get(key);
    if (!set) { set = new Set(); this.listeners.set(key, set); }
    set.add(handler);
    return () => { set.delete(handler); if (set.size === 0) this.listeners.delete(key); };
  }

  async newPage(options = {}) {
    let browserContextId = options.browserContextId;
    let ownContext = false;
    if (!browserContextId) {
      const created = await this.send("Target.createBrowserContext", { disposeOnDetach: true });
      browserContextId = created.browserContextId;
      ownContext = true;
    }
    const width = options.width ?? 638;
    const height = options.height ?? 260;
    const created = await this.send("Target.createTarget", { url: "about:blank", browserContextId, width, height });
    const attached = await this.send("Target.attachToTarget", { targetId: created.targetId, flatten: true });
    const page = new Page(this, attached.sessionId, created.targetId, browserContextId, ownContext, { ...options, width, height });
    try {
      await page.init();
    } catch (error) {
      await page.close().catch(() => {});
      throw error;
    }
    return page;
  }

  async close() {
    if (this.closePromise) return this.closePromise;
    this.closePromise = (async () => {
      // Ask Chrome to exit while the CDP socket is still usable; fall back to SIGKILL.
      try { await Promise.race([this.send("Browser.close", {}, undefined, 1500), sleep(800)]); } catch {}
      this.closed = true;
      for (const item of this.pending.values()) { clearTimeout(item.timer); item.reject(new Error("Browser closed")); }
      this.pending.clear();
      try { this.ws.close(); } catch {}
      const exited = await Promise.race([
        new Promise((resolve) => { if (this.proc.exitCode !== null || this.proc.signalCode !== null) resolve(true); else this.proc.once("exit", () => resolve(true)); }),
        sleep(1500).then(() => false),
      ]);
      if (!exited) {
        try { this.proc.kill("SIGKILL"); } catch {}
        await Promise.race([
          new Promise((resolve) => { if (this.proc.exitCode !== null || this.proc.signalCode !== null) resolve(true); else this.proc.once("exit", () => resolve(true)); }),
          sleep(1000),
        ]);
      }
      try { this.proc.stderr?.destroy(); } catch {}
      try { this.proc.unref?.(); } catch {}
      try { rmSync(this.profileDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); } catch {}
    })();
    return this.closePromise;
  }
}

const KEYS = {
  "1": { key: "1", code: "Digit1", vk: 49, text: "1" },
  "2": { key: "2", code: "Digit2", vk: 50, text: "2" },
  Escape: { key: "Escape", code: "Escape", vk: 27 },
  Tab: { key: "Tab", code: "Tab", vk: 9 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", vk: 37 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", vk: 39 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", vk: 38 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", vk: 40 },
  Home: { key: "Home", code: "Home", vk: 36 },
  End: { key: "End", code: "End", vk: 35 },
  PageUp: { key: "PageUp", code: "PageUp", vk: 33 },
  PageDown: { key: "PageDown", code: "PageDown", vk: 34 },
  Backspace: { key: "Backspace", code: "Backspace", vk: 8 },
  Delete: { key: "Delete", code: "Delete", vk: 46 },
  Enter: { key: "Enter", code: "Enter", vk: 13, text: "\r" },
  " ": { key: " ", code: "Space", vk: 32, text: " " },
};

const PUNCTUATION = {
  "/": { code: "Slash", vk: 191 },
  ".": { code: "Period", vk: 190 },
  ",": { code: "Comma", vk: 188 },
  "-": { code: "Minus", vk: 189 },
};

function keyDefFor(name, { shift = false } = {}) {
  if (typeof name !== "string" || name.length !== 1) return null;
  const upper = name.toUpperCase();
  if (/^[A-Za-z]$/.test(name)) {
    const key = shift ? upper : name.toLowerCase();
    return { key, code: "Key" + upper, vk: upper.charCodeAt(0), text: key };
  }
  if (/^[0-9]$/.test(name)) return { key: name, code: "Digit" + name, vk: name.charCodeAt(0), text: name };
  const punctuation = PUNCTUATION[name];
  if (punctuation) return { key: name, code: punctuation.code, vk: punctuation.vk, text: name };
  return null;
}

const INIT_SCRIPT = [
  "(() => {",
  "  window.__testErrors = [];",
  "  window.addEventListener('error', (event) => {",
  "    const message = event && (event.message || (event.error && event.error.message));",
  "    if (message) window.__testErrors.push('error: ' + String(message));",
  "  }, true);",
  "  window.addEventListener('unhandledrejection', (event) => {",
  "    const reason = event && event.reason;",
  "    window.__testErrors.push('unhandledrejection: ' + String((reason && (reason.stack || reason.message)) || reason));",
  "  });",
  "})();",
].join("\n");

class Page {
  constructor(browser, sessionId, targetId, browserContextId, ownContext, options) {
    this.browser = browser;
    this.sessionId = sessionId;
    this.targetId = targetId;
    this.browserContextId = browserContextId;
    this.ownContext = ownContext;
    this.options = options;
    this.offs = [];
    this.errors = { exceptions: [], console: [], log: [] };
    this.requests = [];
    this.viewport = { width: options.width ?? 638, height: options.height ?? 260, dpr: options.dpr ?? 2 };
  }

  send(method, params = {}, timeoutMs) {
    return this.browser.send(method, params, this.sessionId, timeoutMs);
  }

  on(method, handler) {
    const off = this.browser.on(this.sessionId, method, handler);
    this.offs.push(off);
    return off;
  }

  async init() {
    await this.send("Page.enable");
    await this.send("Runtime.enable");
    await this.send("Log.enable");
    await this.send("Network.enable");
    await this.setViewport(this.viewport.width, this.viewport.height, this.viewport.dpr);
    if (this.options.timezoneId) await this.send("Emulation.setTimezoneOverride", { timezoneId: this.options.timezoneId });
    if (this.options.reducedMotion) await this.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    this.on("Runtime.exceptionThrown", (params) => {
      const details = params.exceptionDetails || {};
      const text = details.exception?.description || details.exception?.value || details.text || "uncaught exception";
      this.errors.exceptions.push(String(text));
    });
    this.on("Runtime.consoleAPICalled", (params) => {
      if (params.type !== "error" && params.type !== "assert") return;
      const text = (params.args || []).map((arg) => arg.value !== undefined ? String(arg.value) : (arg.description || arg.unserializableValue || "")).join(" ");
      this.errors.console.push(`console.${params.type}: ${text}`);
    });
    this.on("Log.entryAdded", (params) => {
      const entry = params.entry || {};
      if (entry.level !== "error") return;
      this.errors.log.push({ source: entry.source, text: entry.text, url: entry.url || "" });
    });
    this.on("Network.requestWillBeSent", (params) => {
      const request = params.request || {};
      if (request.url) this.requests.push(request.url);
    });
    await this.send("Page.addScriptToEvaluateOnNewDocument", { source: INIT_SCRIPT });
  }

  async setViewport(width, height, dpr = this.viewport.dpr) {
    this.viewport = { width, height, dpr };
    await this.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dpr, mobile: false, screenWidth: width, screenHeight: height });
    await sleep(40);
  }

  async waitForEvent(method, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      let off = null;
      const timer = setTimeout(() => { if (off) off(); reject(new Error("Timed out waiting for " + method)); }, timeoutMs);
      off = this.on(method, (params) => { clearTimeout(timer); off(); resolve(params); });
    });
  }

  async navigate(url, { timeoutMs = 10000 } = {}) {
    const loaded = this.waitForEvent("Page.loadEventFired", timeoutMs);
    const result = await this.send("Page.navigate", { url });
    if (result.errorText) { loaded.catch(() => {}); throw new Error("Navigation failed: " + result.errorText + " -> " + url); }
    await loaded;
    await this.waitFor(() => document.readyState === "complete", { timeoutMs: 4000, label: "document.readyState complete" });
    await this.send("Page.bringToFront");
    await sleep(30);
  }

  async reload({ timeoutMs = 10000 } = {}) {
    const loaded = this.waitForEvent("Page.loadEventFired", timeoutMs);
    await this.send("Page.reload", { ignoreCache: true });
    await loaded;
    await this.waitFor(() => document.readyState === "complete", { timeoutMs: 4000, label: "document.readyState complete" });
    await sleep(30);
  }

  async evaluate(fnOrSource, ...args) {
    const expression = typeof fnOrSource === "function"
      ? "(" + fnOrSource.toString() + ")(" + args.map((arg) => JSON.stringify(arg === undefined ? null : arg)).join(",") + ")"
      : String(fnOrSource);
    const response = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (response.exceptionDetails) {
      const details = response.exceptionDetails;
      throw new Error("Page evaluation failed: " + (details.exception?.description || details.text || "unknown") + "\n" + expression.slice(0, 600));
    }
    return response.result ? response.result.value : undefined;
  }

  async waitFor(predicate, { timeoutMs = 6000, intervalMs = 40, label = "", args = [] } = {}) {
    const started = Date.now();
    let lastError = null;
    while (Date.now() - started < timeoutMs) {
      try {
        const value = await this.evaluate(predicate, ...args);
        if (value) return value;
      } catch (error) {
        lastError = error;
      }
      await sleep(intervalMs);
    }
    throw new Error("Timed out after " + timeoutMs + "ms" + (label ? " waiting for " + label : "") + (lastError ? " (last evaluation error: " + lastError.message.split("\n")[0] + ")" : ""));
  }

  async sleep(ms) { await sleep(ms); }

  async rect(selector) {
    return this.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }, selector);
  }

  async text(selector) {
    return this.evaluate((sel) => {
      const el = document.querySelector(sel);
      return el ? (el.innerText ?? el.textContent ?? "").replace(/\s+/g, " ").trim() : null;
    }, selector);
  }

  async clickSelector(selector, { dx = 0, dy = 0 } = {}) {
    const r = await this.rect(selector);
    if (!r) throw new Error("clickSelector: not found " + selector);
    await this.click(r.x + r.w / 2 + dx, r.y + r.h / 2 + dy);
  }

  async click(x, y, { button = "left", clickCount = 1 } = {}) {
    const buttons = button === "left" ? 1 : button === "right" ? 2 : 4;
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, buttons, clickCount, pointerType: "mouse" });
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, buttons: 0, clickCount, pointerType: "mouse" });
    await sleep(35);
  }

  async moveMouse(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0, pointerType: "mouse" });
    await sleep(25);
  }

  async typeText(text) {
    await this.send("Input.insertText", { text });
    await sleep(25);
  }

  // IME composition: imeSetComposition fires compositionstart/update + input(isComposing);
  // imeCommit inserts the committed text (compositionend + input).
  async imeSetComposition(text, { selectionStart = text.length, selectionEnd = text.length } = {}) {
    await this.send("Input.imeSetComposition", { text, selectionStart, selectionEnd });
    await sleep(20);
  }

  async imeCommit(text) {
    await this.send("Input.insertText", { text });
    await sleep(25);
  }

  async mouseDown(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0, pointerType: "mouse" });
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1, pointerType: "mouse" });
    await sleep(15);
  }

  async mouseMoveButtons(x, y, { buttons = 1 } = {}) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: buttons ? "left" : "none", buttons, pointerType: "mouse" });
    await sleep(15);
  }

  async mouseUp(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1, pointerType: "mouse" });
    await sleep(25);
  }

  async mouseDrag(from, to, { steps = 8, stepDelayMs = 12, release = true } = {}) {
    await this.mouseDown(from[0], from[1]);
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      await this.mouseMoveButtons(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t);
      if (stepDelayMs) await sleep(stepDelayMs);
    }
    if (release) await this.mouseUp(to[0], to[1]);
  }

  async press(name, { meta = false, ctrl = false, alt = false, shift = false } = {}) {
    const def = KEYS[name] || keyDefFor(name, { shift });
    if (!def) throw new Error("Unsupported test key: " + name);
    const modifiers = (alt ? 1 : 0) | (ctrl ? 2 : 0) | (meta ? 4 : 0) | (shift ? 8 : 0);
    const base = { key: def.key, code: def.code, windowsVirtualKeyCode: def.vk, nativeVirtualKeyCode: def.vk, modifiers };
    const printable = def.text !== undefined && !ctrl && !meta && !alt;
    if (printable) await this.send("Input.dispatchKeyEvent", { ...base, type: "keyDown", text: def.text, unmodifiedText: def.text });
    else await this.send("Input.dispatchKeyEvent", { ...base, type: "rawKeyDown" });
    await this.send("Input.dispatchKeyEvent", { ...base, type: "keyUp" });
    await sleep(30);
  }

  async screenshot() {
    const result = await this.send("Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: false });
    return Buffer.from(result.data, "base64");
  }

  async collectErrors() {
    let windowErrors = [];
    try { windowErrors = await this.evaluate(() => (Array.isArray(window.__testErrors) ? window.__testErrors : [])); } catch {}
    return {
      exceptions: [...this.errors.exceptions],
      console: [...this.errors.console],
      window: windowErrors,
      log: this.errors.log.map((entry) => `${entry.source || "log"}: ${entry.text}${entry.url ? " @ " + entry.url : ""}`),
    };
  }

  async close() {
    for (const off of this.offs.splice(0)) { try { off(); } catch {} }
    try { await this.browser.send("Target.closeTarget", { targetId: this.targetId }, undefined, 3000); } catch {}
    if (this.ownContext) {
      try { await this.browser.send("Target.disposeBrowserContext", { browserContextId: this.browserContextId }, undefined, 3000); } catch {}
    }
  }
}

export async function launchBrowser({ executable, timeoutMs = 20000 } = {}) {
  const chromePath = executable || findChrome();
  if (!chromePath) {
    const error = new Error("Chrome/Chromium not found (set ATOLL_CHROME or CHROME_BIN to override)");
    error.code = "CHROME_NOT_FOUND";
    throw error;
  }
  const profileDir = mkdtempSync(join(tmpdir(), "atoll-astock-chrome-"));
  const args = [
    "--headless=new",
    "--remote-debugging-port=0",
    "--remote-allow-origins=*",
    "--user-data-dir=" + profileDir,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-extensions",
    "--disable-default-apps",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--disable-features=Translate,MediaRouter,OptimizationHints",
    "--force-color-profile=srgb",
    "--mute-audio",
    "--window-size=800,400",
    "about:blank",
  ];
  if (process.platform === "linux") args.splice(1, 0, "--disable-dev-shm-usage");
  const proc = spawn(chromePath, args, { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  const wsUrl = await new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      proc.stderr.removeListener("data", onData);
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, new Error("Chrome did not expose CDP within " + timeoutMs + "ms\n" + stderr.slice(-2000))), timeoutMs);
    const onData = (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 65536) stderr = stderr.slice(-32768);
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) finish(resolve, match[1]);
    };
    proc.stderr.on("data", onData);
    proc.once("error", (error) => finish(reject, new Error("Failed to launch Chrome: " + error.message)));
    proc.once("exit", (code, signal) => finish(reject, new Error("Chrome exited before CDP was ready (code " + code + ", signal " + signal + ")\n" + stderr.slice(-2000))));
  }).catch((error) => {
    try { proc.kill("SIGKILL"); } catch {}
    try { rmSync(profileDir, { recursive: true, force: true }); } catch {}
    throw error;
  });
  try {
    return await CDPBrowser.connect(wsUrl, proc, profileDir, chromePath);
  } catch (error) {
    try { proc.kill("SIGKILL"); } catch {}
    try { rmSync(profileDir, { recursive: true, force: true }); } catch {}
    throw error;
  }
}

export { sleep };
