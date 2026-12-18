// Shared page-level helpers for headless runtime test files (zero dependencies).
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

export async function waitCards(page, { timeoutMs = 8000 } = {}) {
  await page.waitFor(() => {
    const cards = Array.from(document.querySelectorAll("button.card"));
    if (cards.length !== 3) return false;
    if (!cards.every((card) => !card.disabled && card.querySelector(".card-body") && !card.querySelector(".card-body").hidden)) return false;
    const prices = cards.map((card) => card.querySelector(".card-price").textContent.trim());
    const market = document.querySelector("#market");
    return prices.every((text) => /^\d+\.\d{2}$/.test(text)) && market && !/加载中/.test(market.textContent);
  }, { timeoutMs, label: "cards loaded with prices" });
}

export async function waitDetail(page, title, { crosshair = false, timeoutMs = 6000 } = {}) {
  await page.waitFor((expectedTitle, needCrosshair) => {
    const detail = document.querySelector("#detail");
    if (!detail || detail.hidden) return false;
    if (document.querySelector("#detailName").textContent.trim() !== expectedTitle) return false;
    if (!/^\d+\.\d{2}$/.test(document.querySelector("#detailPrice").textContent.trim())) return false;
    if (needCrosshair) {
      const layer = document.querySelector("#crosshairLayer");
      if (!layer || layer.hidden || !layer.classList.contains("visible")) return false;
    }
    return true;
  }, { timeoutMs, label: "detail open (" + title + ")", args: [title, crosshair] });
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

export async function assertLocalRequestsOnly(page, server) {
  for (const requestUrl of page.requests) {
    assert.ok(requestUrl.startsWith(server.origin + "/"), "unexpected non-local request: " + requestUrl);
    const pathname = requestUrl.slice(server.origin.length).split("?")[0];
    assert.ok(["/", "/index.html", "/data", "/viewport", "/favicon.ico"].includes(pathname), "unexpected request path: " + pathname);
  }
  assert.ok(page.requests.some((requestUrl) => requestUrl.startsWith(server.origin + "/data")), "dashboard never fetched local /data");
}

export async function assertNoPageOverflow(page, width, height = 260, dpr = 2) {
  const metrics = await page.evaluate(() => ({
    innerWidth, innerHeight, dpr: devicePixelRatio,
    docScrollWidth: document.documentElement.scrollWidth,
    docScrollHeight: document.documentElement.scrollHeight,
    bodyScrollWidth: document.body.scrollWidth,
    bodyScrollHeight: document.body.scrollHeight,
  }));
  assert.deepEqual(metrics, { innerWidth: width, innerHeight: height, dpr, docScrollWidth: width, docScrollHeight: height, bodyScrollWidth: width, bodyScrollHeight: height });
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

// Page-side rect helper source injected into evaluate snippets for focused geometry assertions.
export const RECT_SOURCE = "const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; };";
