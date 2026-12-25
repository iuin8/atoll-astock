// Shared v3 page-level helpers for headless runtime test files (zero dependencies).
import assert from "node:assert/strict";

export function expectRect(actual, expected, label, tol = 0.6) {
  assert.ok(actual, label + ": element not found");
  for (const key of ["x", "y", "w", "h"]) {
    if (expected[key] !== undefined) {
      assert.ok(Math.abs(actual[key] - expected[key]) <= tol, label + "." + key + ": expected " + expected[key] + " ±" + tol + ", got " + actual[key]);
    }
  }
}

export function expectXYWH(actual, x, y, w, h, label, tol = 0.6) {
  expectRect(actual, { x, y, w, h }, label, tol);
}

export async function waitRows(page, expectedCount, { timeoutMs = 8000 } = {}) {
  await page.waitFor((count) => {
    const rows = Array.from(document.querySelectorAll("#watchRows .row"));
    if (rows.length !== count) return false;
    return rows.every((row) => row.querySelector(".row-pick") && row.querySelector(".name") && row.querySelector(".price"));
  }, { timeoutMs, label: "rows=" + expectedCount, args: [expectedCount] });
}

export async function waitReady(page, { rows = 3, timeoutMs = 8000 } = {}) {
  await page.waitFor((expected) => {
    const rows = Array.from(document.querySelectorAll("#watchRows .row"));
    if (rows.length !== expected) return false;
    if (rows.some((row) => !row.querySelector(".row-pick") || !row.querySelector(".name") || !row.querySelector(".price"))) return false;
    if (!rows.every((row) => /^\d+\.\d{2}$/.test(row.querySelector(".price").textContent.trim()))) return false;
    const market = document.querySelector("#marketText");
    if (!market || /加载中/.test(market.textContent)) return false;
    const focused = document.querySelector("#focused");
    if (!focused || focused.hidden) return false;
    const price = document.querySelector("#focusedPrice");
    return Boolean(price && /^\d+\.\d{2}$/.test(price.textContent.trim()));
  }, { timeoutMs, label: "dashboard ready with " + rows + " rows", args: [rows] });
}

export async function waitDetail(page, name, { timeoutMs = 6000 } = {}) {
  await page.waitFor((expectedName) => {
    const detail = document.querySelector("#detail");
    if (!detail || detail.hidden) return false;
    if (document.querySelector("#detailName").textContent.trim() !== expectedName) return false;
    return /^\d+\.\d{2}$/.test(document.querySelector("#detailPrice").textContent.trim());
  }, { timeoutMs, label: "detail open (" + name + ")", args: [name] });
}

export function applyFixture(server, fixture) {
  const copy = JSON.parse(JSON.stringify(fixture));
  server.ctx.snapshot = copy;
  server.ctx.items = copy.watchlist.map((item) => ({ ...item }));
  server.ctx.dataMode = "ok";
  server.ctx.dataQueue.length = 0;
  server.ctx.dataDelayMs = 0;
  server.ctx.dataFailFrom = 0;
  server.ctx.searchMode = "ok";
  server.ctx.searchHandler = null;
  server.ctx.searchDelayMs = 0;
  server.ctx.putMode = "ok";
  server.ctx.putDelayMs = 0;
  server.ctx.layoutMode = "ok";
  server.ctx.layoutDelayMs = 0;
  return copy;
}

export async function assertClean(page, { allowNetworkLog = false, onlyNetworkLog = false } = {}) {
  const errors = await page.collectErrors();
  if (onlyNetworkLog) {
    assert.deepEqual({ exceptions: errors.exceptions, console: errors.console, window: errors.window }, { exceptions: [], console: [], window: [] }, "JS/console errors:\n" + JSON.stringify(errors, null, 1));
    for (const line of errors.log) assert.match(line, /^network:/, "unexpected non-network browser error: " + line);
    return;
  }
  const log = allowNetworkLog ? errors.log.filter((line) => !/^network:/.test(line)) : errors.log;
  assert.deepEqual({ exceptions: errors.exceptions, console: errors.console, window: errors.window, log }, { exceptions: [], console: [], window: [], log: [] }, "browser reported errors:\n" + JSON.stringify(errors, null, 1));
}

export const ALLOWED_PATHS = ["/", "/index.html", "/data", "/viewport", "/favicon.ico", "/api/watchlist", "/api/search", "/api/layout"];

export async function assertLocalRequestsOnly(page, server) {
  for (const requestUrl of page.requests) {
    assert.ok(requestUrl.startsWith(server.origin + "/"), "unexpected non-local request: " + requestUrl);
    const pathname = requestUrl.slice(server.origin.length).split("?")[0];
    assert.ok(ALLOWED_PATHS.includes(pathname), "unexpected request path: " + pathname);
  }
  assert.ok(page.requests.some((requestUrl) => requestUrl.startsWith(server.origin + "/data")), "dashboard never fetched local /data");
}

// Fluid no-page-scroll invariant (v4): any viewport width/height must contain the
// document; callers that know the exact viewport may still assert inner dims.
export async function assertNoPageOverflow(page, width, height, dpr) {
  const metrics = await page.evaluate(() => ({
    innerWidth, innerHeight, dpr: devicePixelRatio,
    docScrollWidth: document.scrollingElement.scrollWidth,
    docScrollHeight: document.scrollingElement.scrollHeight,
    bodyScrollWidth: document.body.scrollWidth,
    bodyScrollHeight: document.body.scrollHeight,
  }));
  if (width !== undefined) assert.equal(metrics.innerWidth, width, "viewport width");
  if (height !== undefined) assert.equal(metrics.innerHeight, height, "viewport height");
  if (dpr !== undefined) assert.equal(metrics.dpr, dpr, "devicePixelRatio");
  assert.ok(metrics.docScrollWidth <= metrics.innerWidth + 1, "page has horizontal scroll: docScrollWidth " + metrics.docScrollWidth + " > innerWidth " + metrics.innerWidth);
  assert.ok(metrics.docScrollHeight <= metrics.innerHeight + 1, "page has vertical scroll: docScrollHeight " + metrics.docScrollHeight + " > innerHeight " + metrics.innerHeight);
  assert.ok(metrics.bodyScrollWidth <= metrics.innerWidth + 1, "body overflows horizontally: " + metrics.bodyScrollWidth + " > " + metrics.innerWidth);
  assert.ok(metrics.bodyScrollHeight <= metrics.innerHeight + 1, "body overflows vertically: " + metrics.bodyScrollHeight + " > " + metrics.innerHeight);
  return metrics;
}

export async function visibleTextFonts(page) {
  return page.evaluate(() => {
    const offenders = [];
    let min = Infinity;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node = null;
    while ((node = walker.nextNode())) {
      const text = node.nodeValue.replace(/\s+/g, " ").trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el) continue;
      if (["script", "style", "noscript", "title"].includes(el.tagName.toLowerCase())) continue;
      if (el.closest("[hidden]") || el.closest(".sr-only")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = Array.from(range.getClientRects()).filter((r) => r.width >= 4 && r.height >= 8 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth);
      if (!rects.length) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none" || parseFloat(style.opacity) < 0.05) continue;
      const size = parseFloat(style.fontSize);
      if (!Number.isFinite(size)) continue;
      if (size < min) min = size;
      if (size < 10) offenders.push({ text: text.slice(0, 24), fontSize: style.fontSize, where: el.className || el.id || el.tagName });
    }
    return { min, offenders };
  });
}

export async function rowOrder(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code));
}

export async function rowData(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll("#watchRows .row")).map((row) => {
    const pick = row.querySelector(".row-pick");
    const price = row.querySelector(".price");
    const pct = row.querySelector(".pct");
    const name = row.querySelector(".name");
    const code = row.querySelector(".code");
    const handle = row.querySelector(".drag-handle");
    const remove = row.querySelector(".row-remove");
    return {
      code: row.dataset.code,
      index: row.dataset.index,
      name: name ? name.textContent.trim() : null,
      codeText: code ? code.textContent.trim() : null,
      price: price ? price.textContent.trim() : null,
      pct: pct ? pct.textContent.trim() : null,
      priceClass: price ? price.className : null,
      pctClass: pct ? pct.className : null,
      ariaCurrent: pick ? pick.getAttribute("aria-current") : null,
      ariaLabel: pick ? pick.getAttribute("aria-label") : null,
      tabIndex: pick ? pick.tabIndex : null,
      handleHidden: handle ? handle.hidden : null,
      handleTabIndex: handle ? handle.tabIndex : null,
      handleLabel: handle ? handle.getAttribute("aria-label") : null,
      removeHidden: remove ? remove.hidden : null,
      removeLabel: remove ? remove.getAttribute("aria-label") : null,
      rowClass: row.className,
    };
  }));
}

export async function activeInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return null;
    const row = el.closest ? el.closest(".row") : null;
    return {
      tag: el.tagName ? el.tagName.toLowerCase() : null,
      id: el.id || null,
      className: typeof el.className === "string" ? el.className : null,
      action: el.getAttribute ? el.getAttribute("data-action") : null,
      code: row ? row.dataset.code : el.getAttribute ? el.getAttribute("data-code") : null,
      ariaLabel: el.getAttribute ? el.getAttribute("aria-label") : null,
    };
  });
}

export async function handleCenter(page, code) {
  return page.evaluate((target) => {
    const row = document.querySelector('#watchRows .row[data-code="' + target + '"]');
    const handle = row && row.querySelector(".drag-handle");
    if (!handle) return null;
    const r = handle.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
  }, code);
}

export async function rowCenter(page, code) {
  return page.evaluate((target) => {
    const row = document.querySelector('#watchRows .row[data-code="' + target + '"]');
    if (!row) return null;
    const pick = row.querySelector(".row-pick") || row;
    const r = pick.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, placeholder: Boolean(row.querySelector(".drag-handle") && row.querySelector(".drag-handle").closest(".row.is-placeholder")) };
  }, code);
}

export async function liveText(page) {
  return page.evaluate(() => (document.querySelector("#liveAnnouncer")?.textContent || "").trim());
}

export async function toastInfo(page) {
  return page.evaluate(() => {
    const toast = document.querySelector("#toast");
    const action = document.querySelector("#toastAction");
    return {
      hidden: toast ? toast.hidden : null,
      text: toast ? toast.textContent.replace(/\s+/g, " ").trim() : null,
      actionHidden: action ? action.hidden : null,
      actionText: action ? action.textContent.trim() : null,
    };
  });
}

export async function waitPutCount(server, count, timeoutMs = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (server.ctx.puts.length >= count) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("timed out waiting for " + count + " PUT(s); got " + server.ctx.puts.length);
}

export const RECT_SOURCE = "const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; };";
