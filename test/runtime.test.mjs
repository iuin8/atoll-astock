// Headless acceptance tests: real dashboard.html in Chrome via raw CDP at 638x260 @2x.
// Uses a fixed localhost /data stub (no live Tencent market network).
// When no local Chrome/Chromium exists every test is skipped gracefully (set ATOLL_CHROME to override).
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { findChrome, launchBrowser } from "./support/chrome.mjs";
import { startFixtureServer } from "./support/server.mjs";
import {
  makeFixture,
  emptyFixture,
  EXPECTED,
  EXPECTED_BY_CODE,
  QUERY,
  CROSSHAIR_20,
  UPDATED_AT,
} from "./support/fixture.mjs";
import { artifactDirFromEnv, saveScreenshot, pngSize } from "./support/artifacts.mjs";

const chromePath = findChrome();
const skip = chromePath ? false : "未找到本机 Chrome/Chromium（可用 ATOLL_CHROME 指定）；跳过 headless 验收";
const artifacts = artifactDirFromEnv();

let browser = null;
let server = null;
let baselineFixture = null;

before(async () => {
  if (skip) return;
  baselineFixture = makeFixture();
  server = await startFixtureServer({ fixture: JSON.parse(JSON.stringify(baselineFixture)) });
  browser = await launchBrowser({ executable: chromePath });
});

after(async () => {
  if (browser) await browser.close();
  if (server) await server.close();
});

function resetFixture() {
  if (!server) return;
  server.ctx.fixture = baselineFixture ? JSON.parse(JSON.stringify(baselineFixture)) : makeFixture();
  server.ctx.delayMs = 0;
  server.ctx.mode = "ok";
  server.ctx.failFromRequest = 0;
}

function expectRect(actual, expected, label, tol = 0.6) {
  assert.ok(actual, label + ": element not found");
  for (const key of ["x", "y", "w", "h"]) {
    if (expected[key] !== undefined) {
      assert.ok(Math.abs(actual[key] - expected[key]) <= tol, `${label}.${key}: expected ${expected[key]} ±${tol}, got ${actual[key]}`);
    }
  }
}

function expectXYWH(actual, x, y, w, h, label, tol = 0.6) {
  expectRect(actual, { x, y, w, h }, label, tol);
}

async function waitCards(page, { timeoutMs = 8000 } = {}) {
  await page.waitFor(() => {
    const cards = Array.from(document.querySelectorAll("button.card"));
    if (cards.length !== 3) return false;
    if (!cards.every((card) => !card.disabled && card.querySelector(".card-body") && !card.querySelector(".card-body").hidden)) return false;
    const prices = cards.map((card) => card.querySelector(".card-price").textContent.trim());
    const market = document.querySelector("#market");
    return prices.every((text) => /^\d+\.\d{2}$/.test(text)) && market && !/加载中/.test(market.textContent);
  }, { timeoutMs, label: "cards loaded with prices" });
}

async function waitDetail(page, title, { crosshair = false, timeoutMs = 6000 } = {}) {
  await page.waitFor((expectedTitle, needCrosshair) => {
    const detail = document.querySelector("#detail");
    if (!detail || detail.hidden) return false;
    const name = document.querySelector("#detailName").textContent.trim();
    if (name !== expectedTitle) return false;
    const price = document.querySelector("#detailPrice").textContent.trim();
    if (!/^\d+\.\d{2}$/.test(price)) return false;
    if (needCrosshair) {
      const layer = document.querySelector("#crosshairLayer");
      if (!layer || layer.hidden || !layer.classList.contains("visible")) return false;
    }
    return true;
  }, { timeoutMs, label: `detail open (${title})`, args: [title, crosshair] });
}

async function assertClean(page, { allowNetworkLog = false } = {}) {
  const errors = await page.collectErrors();
  const log = allowNetworkLog ? errors.log.filter((line) => !/^network:/.test(line)) : errors.log;
  assert.deepEqual(
    { exceptions: errors.exceptions, console: errors.console, window: errors.window, log },
    { exceptions: [], console: [], window: [], log: [] },
    "browser reported console/page errors:\n" + JSON.stringify(errors, null, 1),
  );
}

async function assertLocalRequestsOnly(page) {
  for (const requestUrl of page.requests) {
    assert.ok(requestUrl.startsWith(server.origin + "/"), "unexpected non-local resource request: " + requestUrl);
    const pathname = requestUrl.slice(server.origin.length).split("?")[0];
    assert.ok(["/", "/index.html", "/data", "/viewport", "/favicon.ico"].includes(pathname), "unexpected request path: " + pathname);
  }
  assert.ok(page.requests.some((requestUrl) => requestUrl.startsWith(server.origin + "/data")), "dashboard never fetched local /data");
}

async function assertViewportAndNoOverflow(page, { width = 638, height = 260, dpr = 2 } = {}) {
  const metrics = await page.evaluate(() => ({
    innerWidth,
    innerHeight,
    dpr: devicePixelRatio,
    docScrollWidth: document.documentElement.scrollWidth,
    docScrollHeight: document.documentElement.scrollHeight,
    bodyScrollWidth: document.body.scrollWidth,
    bodyScrollHeight: document.body.scrollHeight,
  }));
  assert.deepEqual(metrics, {
    innerWidth: width,
    innerHeight: height,
    dpr,
    docScrollWidth: width,
    docScrollHeight: height,
    bodyScrollWidth: width,
    bodyScrollHeight: height,
  }, "viewport must be exactly " + width + "x" + height + " without horizontal/vertical page overflow");
}

async function visibleTextFonts(page) {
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
      const tag = el.tagName.toLowerCase();
      if (["script", "style", "noscript", "title"].includes(tag)) continue;
      if (el.closest("[hidden]")) continue;
      if (el.closest(".sr-only")) continue; // visually hidden polite live region
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = Array.from(range.getClientRects()).filter((rect) => rect.width >= 4 && rect.height >= 8 && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth);
      if (!rects.length) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none" || parseFloat(style.opacity) < 0.05) continue;
      const size = parseFloat(style.fontSize);
      if (!Number.isFinite(size)) continue;
      if (size < min) min = size;
      if (size < 10) offenders.push({ text: text.slice(0, 24), fontSize: style.fontSize, where: el.className || el.id || tag });
    }
    return { min, offenders };
  });
}

function directionSymbol(item) {
  return item.direction === "up" ? "▲" : item.direction === "down" ? "▼" : "—";
}

function normalizeText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

// Independent oracle for line-mode crosshair snapping: nearest trading-minute t at a given x ratio.
function expectedPointAtRatio(item, ratio) {
  const targetT = ratio * 240;
  let best = null;
  let bestDistance = Infinity;
  for (const row of item.minute) {
    const stamp = String(row[0]).padStart(4, "0");
    const hour = Number(stamp.slice(0, 2));
    const minute = Number(stamp.slice(2, 4));
    const total = hour * 60 + minute;
    const t = total <= 690 ? Math.min(120, Math.max(0, total - 570)) : 120 + Math.min(120, Math.max(0, total - 780));
    const distance = Math.abs(t - targetT);
    if (distance <= bestDistance) {
      bestDistance = distance;
      const price = row[1];
      const pct = ((price - item.previousClose) / item.previousClose) * 100;
      best = {
        time: stamp.slice(0, 2) + ":" + stamp.slice(2, 4),
        priceText: price.toFixed(2),
        pctText: (pct > 0 ? "+" : "") + pct.toFixed(2) + "%",
        volume: row[2],
        t,
      };
    }
  }
  return best;
}

test("line page: 638x260@2x layout, card typography/direction/ARIA, line+volume marks, clean console & 1276x520 screenshot", { skip, timeout: 30000 }, async () => {
  resetFixture();
  const page = await browser.newPage();
  try {
    await page.navigate(server.url(QUERY.line));
    await waitCards(page);
    await page.sleep(160);
    await assertViewportAndNoOverflow(page);

    const info = await page.evaluate(() => {
      const rect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      };
      const q = (sel, root = document) => root.querySelector(sel);
      const style = (sel, root = document) => {
        const el = q(sel, root);
        if (!el) return null;
        const s = getComputedStyle(el);
        return {
          fontSize: s.fontSize, lineHeight: s.lineHeight, fontWeight: s.fontWeight, color: s.color, backgroundColor: s.backgroundColor,
          gridTemplateRows: s.gridTemplateRows, padding: s.padding, rowGap: s.rowGap, overflow: s.overflow, borderRadius: s.borderRadius,
          fontVariantNumeric: s.fontVariantNumeric, minWidth: s.minWidth, textAlign: s.textAlign, whiteSpace: s.whiteSpace, display: s.display,
        };
      };
      const norm = (value) => String(value || "").replace(/\s+/g, " ").trim();
      const cards = Array.from(document.querySelectorAll("button.card")).map((card) => {
        const marks = Array.from(card.querySelectorAll(".layer-line path, .layer-vol-line rect, .grid-layer line")).map((el) => {
          const cs = getComputedStyle(el);
          return { cls: el.getAttribute("class") || el.tagName, stroke: cs.stroke, fill: cs.fill, dash: cs.strokeDasharray, display: cs.display, opacity: cs.opacity };
        });
        const svgInfo = (sel) => {
          const el = q(sel, card);
          return el ? { ariaHidden: el.getAttribute("aria-hidden"), focusable: el.getAttribute("focusable") } : null;
        };
        return {
          code: card.dataset.code, tag: card.tagName, type: card.type, haspopup: card.getAttribute("aria-haspopup"), disabled: card.disabled,
          cls: card.className, aria: card.getAttribute("aria-label"), rect: rect(card),
          scroll: [card.scrollWidth, card.clientWidth, card.scrollHeight, card.clientHeight],
          name: q(".card-name", card).textContent, nameStyle: style(".card-name", card),
          codeText: q(".card-code", card).textContent, codeStyle: style(".card-code", card),
          badge: q(".card-badge", card).textContent, badgeStyle: style(".card-badge", card),
          price: q(".card-price", card).textContent, priceStyle: style(".card-price", card),
          deltaText: norm(q(".card-delta", card).innerText), deltaStyle: style(".card-delta", card), deltaRect: rect(q(".card-delta", card)),
          pts: q(".pts", card).textContent, ptsStyle: style(".pts", card),
          chip: q(".pct-chip", card).textContent, chipStyle: style(".pct-chip", card), chipRect: rect(q(".pct-chip", card)),
          spark: rect(q(".spark", card)), plot: rect(q(".spark-plot", card)), vol: rect(q(".spark-vol", card)), axis: rect(q(".spark-axis", card)),
          axisStyle: style(".spark-axis", card), axisTicks: Array.from(card.querySelectorAll(".spark-axis .axis-tick")).map((node) => norm(node.innerText)),
          plotRole: q(".spark-plot", card).getAttribute("role"), plotAria: q(".spark-plot", card).getAttribute("aria-label"),
          plotSvg: svgInfo(".spark-svg"), volSvg: svgInfo(".spark-vol"), marks,
        };
      });
      const footer = q("footer");
      return {
        lang: document.documentElement.lang, title: document.title,
        stage: rect(q(".stage")), stageStyle: style(".stage"), shell: rect(q(".shell")), shellStyle: style(".shell"),
        header: rect(q("header")), main: rect(q("main")), mainBusy: q("main").getAttribute("aria-busy"), footer: rect(footer),
        footerStyle: style("footer"), footerText: norm(footer.innerText), footerScroll: [footer.scrollWidth, footer.clientWidth],
        h1: q("h1").textContent, h1Style: style("h1"), modeSub: q("#modeSub").textContent, modeSubStyle: style("#modeSub"),
        modeHint: q("#modeHint").textContent, updated: q("#updated").textContent, clock: q("#clock").textContent, clockStyle: style("#clock"), clockRect: rect(q("#clock")),
        market: q("#market").textContent, marketText: q("#marketText").textContent,
        marketAttrs: { role: q("#market").getAttribute("role"), live: q("#market").getAttribute("aria-live"), atomic: q("#market").getAttribute("aria-atomic"), cls: q("#market").className, rect: rect(q("#market")) },
        liveAnnouncer: { text: q("#liveAnnouncer").textContent, role: q("#liveAnnouncer").getAttribute("role"), live: q("#liveAnnouncer").getAttribute("aria-live"), atomic: q("#liveAnnouncer").getAttribute("aria-atomic"), rect: rect(q("#liveAnnouncer")), cls: q("#liveAnnouncer").className },
        topButtons: Array.from(document.querySelectorAll("#topbar button")).map((button) => {
          const s = getComputedStyle(button);
          const group = button.closest('[role="group"]');
          return {
            mode: button.getAttribute("data-mode"), scale: button.getAttribute("data-scale"), pressed: button.getAttribute("aria-pressed"),
            shortcuts: button.getAttribute("aria-keyshortcuts"), tag: button.tagName, type: button.type, rect: rect(button),
            fontSize: s.fontSize, lineHeight: s.lineHeight, fontWeight: s.fontWeight, color: s.color,
            groupRole: group ? group.getAttribute("role") : null, groupLabel: group ? group.getAttribute("aria-label") : null,
            groupRect: rect(group), groupHeight: group ? getComputedStyle(group).height : null, groupRadius: group ? getComputedStyle(group).borderRadius : null,
          };
        }),
        roleButtons: document.querySelectorAll('[role="button"]').length,
        enabledVisibleButtons: Array.from(document.querySelectorAll("button")).filter((button) => !button.disabled && button.offsetParent !== null).length,
        detailHidden: q("#detail").hidden, cards,
      };
    });

    assert.equal(info.lang, "zh-CN");
    assert.equal(info.title, "A股 · 实时");
    expectXYWH(info.stage, 0, 0, 638, 260, ".stage");
    assert.equal(info.stageStyle.borderRadius, "22px");
    assert.equal(info.stageStyle.overflow, "hidden");
    expectXYWH(info.shell, 0, 0, 638, 260, ".shell");
    assert.equal(info.shellStyle.display, "grid");
    assert.equal(info.shellStyle.padding, "8px 12px 10px");
    assert.equal(info.shellStyle.rowGap, "6px");
    assert.equal(info.shellStyle.gridTemplateRows, "32px 176px 22px");
    expectXYWH(info.header, 12, 8, 614, 32, "header");
    expectXYWH(info.main, 12, 46, 614, 176, "main");
    expectXYWH(info.footer, 12, 228, 614, 22, "footer");
    assert.equal(info.mainBusy, "false");
    assert.equal(info.h1, "A股");
    assert.equal(info.h1Style.fontSize, "15px");
    assert.equal(info.h1Style.lineHeight, "20px");
    assert.equal(info.h1Style.fontWeight, "700");
    assert.equal(info.modeSub, "12/18 · 分时");
    assert.equal(info.modeSubStyle.fontSize, "11px");
    assert.equal(info.modeHint, "实时分时");
    assert.equal(info.updated, "更新于 15:15:37");
    assert.equal(info.clock, "15:15");
    assert.equal(info.clockStyle.fontSize, "11px");
    assert.match(info.clockStyle.fontVariantNumeric, /tabular-nums/);
    assert.ok(parseFloat(info.clockStyle.minWidth) >= 36);
    assert.ok(info.clockRect.right >= 638 - 12 - 1.5 && info.clockRect.right <= 638 - 12 + 0.6, "clock should be right-aligned at the header edge");
    assert.equal(info.market, "已收盘");
    assert.equal(info.marketText, "已收盘");
    assert.equal(info.marketAttrs.role, "status");
    assert.equal(info.marketAttrs.live, "polite");
    assert.equal(info.marketAttrs.atomic, "true");
    assert.equal(info.marketAttrs.rect.h, 24);
    assert.ok(!/\blive\b/.test(info.marketAttrs.cls), "closed market pill must not pulse as live");
    assert.equal(info.liveAnnouncer.text, "", "initial loading announcement is cleared after the first payload");
    assert.equal(info.liveAnnouncer.role, "status");
    assert.equal(info.liveAnnouncer.live, "polite");
    assert.equal(info.liveAnnouncer.atomic, "true");
    assert.ok(info.liveAnnouncer.rect.w <= 2 && info.liveAnnouncer.rect.h <= 2, "live announcer must be visually hidden");
    assert.equal(info.footerStyle.fontSize, "11px");
    assert.equal(info.footerStyle.color, "rgb(141, 155, 176)");
    assert.equal(info.footerStyle.whiteSpace, "nowrap");
    assert.ok(info.footerScroll[0] <= info.footerScroll[1] + 1, "footer must not overflow horizontally");
    for (const text of ["腾讯财经", "实时分时", "更新于 15:15:37", "1/2 切换 · 点卡片看详情", "仅供参考"]) {
      assert.ok(info.footerText.includes(text), "footer missing visible text: " + text);
    }

    assert.equal(info.topButtons.length, 4, "topbar must expose exactly four segmented buttons");
    const modeButtons = Object.fromEntries(info.topButtons.filter((b) => b.mode).map((b) => [b.mode, b]));
    const scaleButtons = Object.fromEntries(info.topButtons.filter((b) => b.scale).map((b) => [b.scale, b]));
    assert.deepEqual(Object.keys(modeButtons).sort(), ["candle", "line"]);
    assert.deepEqual(Object.keys(scaleButtons).sort(), ["fit", "fixed"]);
    assert.equal(modeButtons.line.pressed, "true");
    assert.equal(modeButtons.candle.pressed, "false");
    assert.equal(scaleButtons.fixed.pressed, "true");
    assert.equal(scaleButtons.fit.pressed, "false");
    assert.equal(modeButtons.line.shortcuts, "1");
    assert.equal(modeButtons.candle.shortcuts, "2");
    for (const button of info.topButtons) {
      assert.equal(button.tag, "BUTTON");
      assert.equal(button.type, "button");
      assert.equal(button.groupRole, "group");
      assert.equal(button.groupLabel, button.mode ? "图表类型" : "卡片时间轴");
      assert.equal(button.rect.h, 26, "segmented button height");
      assert.ok(button.rect.w >= 40, "segmented button minimum width");
      assert.equal(button.groupHeight, "28px");
      assert.equal(button.groupRadius, "9px");
      assert.equal(button.fontSize, "12px");
      assert.equal(button.lineHeight, "16px");
      assert.equal(button.fontWeight, "600");
      assert.ok(button.groupRect.left >= info.header.x && button.groupRect.right <= info.header.right + 0.6, "controls must stay inside the header");
    }
    assert.ok(modeButtons.line.rect.x < modeButtons.candle.rect.x && modeButtons.candle.rect.x < scaleButtons.fixed.rect.x && scaleButtons.fixed.rect.x < scaleButtons.fit.rect.x, "topbar control order must be 分时 K线 全天 自适应");
    assert.equal(info.roleButtons, 0, "no role=button substitutes; controls are native buttons");
    assert.equal(info.enabledVisibleButtons, 7, "four header buttons + three cards are the only visible enabled buttons on the main page");
    assert.equal(info.detailHidden, true);

    const CARD_X = [12, 220, 428];
    assert.equal(info.cards.length, 3);
    info.cards.forEach((card, index) => {
      const item = EXPECTED[index];
      assert.equal(card.code, item.code);
      assert.equal(card.tag, "BUTTON");
      assert.equal(card.type, "button");
      assert.equal(card.haspopup, "dialog");
      assert.equal(card.disabled, false);
      assert.ok(card.cls.split(/\s+/).includes("dir-" + item.direction), `card ${item.code} needs direction class dir-${item.direction}, got ${card.cls}`);
      expectXYWH(card.rect, CARD_X[index], 46, 198, 176, `button.card[${item.code}]`);
      assert.ok(card.scroll[0] <= card.scroll[1] + 1 && card.scroll[2] <= card.scroll[3] + 1, `card ${item.code} content overflows its 198x176 box`);
      assert.equal(card.name, item.label);
      assert.equal(card.nameStyle.fontSize, "14px");
      assert.equal(card.nameStyle.lineHeight, "18px");
      assert.equal(card.nameStyle.fontWeight, "600");
      assert.equal(card.codeText, item.exchangeCode);
      assert.equal(card.codeStyle.fontSize, "10px");
      assert.equal(card.badge, "分时");
      assert.equal(card.badgeStyle.fontSize, "10px");
      assert.equal(card.price, item.priceText);
      assert.equal(card.priceStyle.fontSize, "30px");
      assert.equal(card.priceStyle.lineHeight, "33px");
      assert.equal(card.priceStyle.fontWeight, "700");
      assert.equal(card.priceStyle.color, item.color);
      assert.equal(card.priceStyle.whiteSpace, "nowrap");
      assert.equal(card.pts, item.deltaText);
      assert.equal(card.chip, item.pctText);
      assert.equal(card.ptsStyle.color, item.color);
      assert.equal(card.chipStyle.color, item.color);
      assert.equal(card.chipRect.h, 18);
      assert.equal(card.deltaStyle.fontSize, "12px");
      assert.equal(card.deltaStyle.lineHeight, "18px");
      assert.ok(Math.abs(card.deltaRect.h - 18) <= 0.6);
      assert.ok(card.aria.includes("查看" + item.label + "详情"), card.aria);
      assert.ok(card.aria.includes("现价 " + item.priceText), card.aria);
      assert.ok(card.aria.includes(item.directionWord), card.aria);
      assert.ok(card.aria.includes(item.pctText.replace(/^[+-]/, "")), card.aria);
      const innerX = CARD_X[index] + 13;
      expectXYWH(card.spark, innerX, 134, 172, 76, `card ${item.code} .spark`);
      expectXYWH(card.plot, innerX, 134, 172, 48, `card ${item.code} .spark-plot`);
      expectXYWH(card.vol, innerX, 184, 172, 12, `card ${item.code} .spark-vol`);
      expectXYWH(card.axis, innerX, 198, 172, 12, `card ${item.code} .spark-axis`);
      assert.deepEqual(card.axisTicks, ["09:30", "11:30/13:00", "15:00"]);
      assert.equal(card.axisStyle.fontSize, "10px");
      assert.equal(card.axisStyle.color, "rgb(141, 155, 176)");
      assert.equal(card.plotRole, "img");
      assert.ok(card.plotAria.includes(item.label) && card.plotAria.includes("分时") && card.plotAria.includes("现价 " + item.priceText), card.plotAria);
      assert.ok(card.plotAria.includes(item.directionWord) && card.plotAria.includes(item.pctText.replace(/^[+-]/, "")), card.plotAria);
      assert.equal(card.plotSvg.ariaHidden, "true");
      assert.equal(card.plotSvg.focusable, "false");
      assert.equal(card.volSvg.ariaHidden, "true");
      assert.equal(card.volSvg.focusable, "false");
      const strokes = new Set(card.marks.filter((m) => m.display !== "none" && m.stroke && m.stroke !== "none").map((m) => m.stroke));
      assert.ok(strokes.has("rgb(245, 247, 250)"), `card ${item.code} needs near-white price line`);
      assert.ok(strokes.has("rgb(255, 209, 102)"), `card ${item.code} needs yellow average line`);
      assert.ok(card.marks.some((m) => m.display !== "none" && m.dash && m.dash !== "none"), `card ${item.code} needs a dashed baseline`);
      assert.ok(card.marks.some((m) => m.display !== "none" && m.fill === "rgb(255, 101, 106)"), `card ${item.code} needs up volume bars`);
      assert.ok(card.marks.some((m) => m.display !== "none" && m.fill === "rgb(59, 212, 131)"), `card ${item.code} needs down volume bars`);
      assert.deepEqual(card.axisTicks, ["09:30", "11:30/13:00", "15:00"]);
    });

    const fonts = await visibleTextFonts(page);
    assert.deepEqual(fonts.offenders, [], "visible text below 10px found: " + JSON.stringify(fonts.offenders));
    assert.ok(fonts.min >= 10, "minimum visible font size must be at least 10px, got " + fonts.min);
    assert.ok(fonts.min <= 10.01, "the design's micro text (10px) should actually be present");

    const shot = await page.screenshot();
    const size = pngSize(shot);
    assert.deepEqual(size, { width: 1276, height: 520 }, "DPR2 screenshot must be 1276x520 pixels");
    assert.ok(shot.length > 20000, "screenshot looks blank/too small");
    saveScreenshot(artifacts, "01-line-638x260@2x.png", shot);
    await assertClean(page);
    await assertLocalRequestsOnly(page);
  } finally {
    await page.close();
  }
});

test("candle page: 15M state, 16 normalized slots in every card spark, red-up/green-down candles & volume; clean console & screenshot", { skip, timeout: 30000 }, async () => {
  resetFixture();
  const page = await browser.newPage();
  try {
    await page.navigate(server.url(QUERY.candle));
    await waitCards(page);
    await page.sleep(160);
    await assertViewportAndNoOverflow(page);
    const info = await page.evaluate(() => {
      const q = (sel, root = document) => root.querySelector(sel);
      const norm = (value) => String(value || "").replace(/\s+/g, " ").trim();
      const cards = Array.from(document.querySelectorAll("button.card")).map((card) => {
        const plot = q(".spark-plot", card);
        const candles = Array.from(card.querySelectorAll(".layer-candles .candle"));
        const visible = candles.filter((g) => getComputedStyle(g).display !== "none");
        const wickXs = visible.map((g) => Number(g.querySelector("line").getAttribute("x1")));
        const bodies = visible.map((g) => g.querySelector("rect"));
        const fills = bodies.map((rect) => getComputedStyle(rect).fill);
        const widths = bodies.map((rect) => Number(rect.getAttribute("width")));
        const heights = bodies.map((rect) => Number(rect.getAttribute("height")));
        const wickStrokes = visible.map((g) => getComputedStyle(g.querySelector("line")).stroke);
        const volRects = Array.from(card.querySelectorAll(".spark-vol .layer-vol-candles rect"));
        const visibleVol = volRects.filter((r) => getComputedStyle(r).display !== "none" && Number(r.getAttribute("height")) > 0);
        return {
          code: card.dataset.code,
          badge: q(".card-badge", card).textContent,
          price: q(".card-price", card).textContent,
          aria: q(".spark-plot", card).getAttribute("aria-label"),
          axisTicks: Array.from(card.querySelectorAll(".spark-axis .axis-tick")).map((node) => norm(node.textContent)),
          axisText: norm(q(".spark-axis", card).innerText),
          lineLayerDisplay: getComputedStyle(q(".layer-line", card)).display,
          candleLayerDisplay: getComputedStyle(q(".layer-candles", card)).display,
          volLineDisplay: getComputedStyle(q(".layer-vol-line", card)).display,
          volCandleDisplay: getComputedStyle(q(".layer-vol-candles", card)).display,
          areaDisplay: getComputedStyle(q(".area-path", card)).display,
          candleCount: visible.length,
          wickXs, bodyCount: bodies.length, fills, widths, heights, wickStrokes,
          volCount: visibleVol.length,
          volFills: visibleVol.map((r) => getComputedStyle(r).fill),
          volHeights: visibleVol.map((r) => Number(r.getAttribute("height"))),
          volOpacity: getComputedStyle(visibleVol[0] || q(".layer-vol-candles rect", card)).opacity,
          candleLayerVisible: plot ? getComputedStyle(plot).display !== "none" : false,
        };
      });
      return {
        modeSub: q("#modeSub").textContent, modeHint: q("#modeHint").textContent, market: q("#market").textContent,
        h1: q("h1").textContent, updated: q("#updated").textContent,
        modePressed: Object.fromEntries(Array.from(document.querySelectorAll("#topbar button[data-mode]")).map((b) => [b.getAttribute("data-mode"), b.getAttribute("aria-pressed")])),
        detailModePressed: Object.fromEntries(Array.from(document.querySelectorAll("#detail button[data-mode]")).map((b) => [b.getAttribute("data-mode"), b.getAttribute("aria-pressed")])),
        scalePressed: Object.fromEntries(Array.from(document.querySelectorAll("button[data-scale]")).map((b) => [b.getAttribute("data-scale"), b.getAttribute("aria-pressed")])),
        legendLineHidden: q("#legendLine").hidden, legendCandleHidden: q("#legendCandle").hidden,
        cards,
      };
    });
    assert.equal(info.modeSub, "12/18 · 15M");
    assert.equal(info.modeHint, "15分钟K线");
    assert.equal(info.market, "已收盘");
    assert.equal(info.h1, "A股");
    assert.deepEqual(info.modePressed, { line: "false", candle: "true" });
    assert.deepEqual(info.detailModePressed, { line: "false", candle: "true" }, "hidden detail mode buttons stay synced");
    assert.deepEqual(info.scalePressed, { fixed: "true", fit: "false" });
    assert.equal(info.legendLineHidden, true);
    assert.equal(info.legendCandleHidden, false);

    info.cards.forEach((card, index) => {
      const item = EXPECTED[index];
      assert.equal(card.code, item.code);
      assert.equal(card.badge, "15M");
      assert.equal(card.price, item.priceText);
      assert.ok(card.aria.includes(item.label) && card.aria.includes("15分钟K线") && card.aria.includes("现价 " + item.priceText), card.aria);
      assert.ok(card.aria.includes(item.directionWord) && card.aria.includes(item.pctText.replace(/^[+-]/, "")), card.aria);
      assert.deepEqual(card.axisTicks, ["09:30", "11:30/13:00", "15:00"]);
      assert.equal(card.lineLayerDisplay, "none", "line layer must be hidden in K-line mode");
      assert.notEqual(card.candleLayerDisplay, "none");
      assert.equal(card.areaDisplay, "none");
      assert.equal(card.volLineDisplay, "none");
      assert.notEqual(card.volCandleDisplay, "none");
      assert.equal(card.candleCount, 16, `card ${item.code} must draw 16 normalized candles, not 18 boundary bars`);
      assert.equal(card.bodyCount, 16);
      assert.equal(card.wickXs.length, 16);
      for (let slot = 0; slot < 16; slot += 1) {
        const expectedX = ((slot + 0.5) / 16) * 172;
        assert.ok(Math.abs(card.wickXs[slot] - expectedX) <= 0.05, `card ${item.code} candle slot ${slot} x: expected ${expectedX}, got ${card.wickXs[slot]}`);
      }
      assert.ok(card.fills.includes("rgb(255, 101, 106)"), `card ${item.code} needs red up candles`);
      assert.ok(card.fills.includes("rgb(59, 212, 131)"), `card ${item.code} needs green down candles`);
      assert.ok(card.wickStrokes.includes("rgb(255, 101, 106)") && card.wickStrokes.includes("rgb(59, 212, 131)"), `card ${item.code} wicks need up/down colours`);
      for (const width of card.widths) assert.ok(width >= 3 - 0.01 && width <= 5 + 0.01, `card body width ${width} outside clamp(3px, step*.38, 5px)`);
      for (const height of card.heights) assert.ok(height >= 2 - 0.01, `doji body must be at least 2px, got ${height}`);
      assert.equal(card.volCount, 16, `card ${item.code} volume needs 16 bars`);
      assert.ok(card.volFills.includes("rgb(255, 101, 106)") && card.volFills.includes("rgb(59, 212, 131)"), `card ${item.code} volume bars must share candle direction colours`);
      assert.ok(Math.abs(Number(card.volOpacity) - 0.72) <= 0.03, "volume bar opacity should be .72");
      for (const height of card.volHeights) assert.ok(height >= 1 - 0.01, "volume bar minimum height is 1px");
    });

    const fonts = await visibleTextFonts(page);
    assert.deepEqual(fonts.offenders, [], "visible text below 10px found: " + JSON.stringify(fonts.offenders));
    const shot = await page.screenshot();
    assert.deepEqual(pngSize(shot), { width: 1276, height: 520 });
    saveScreenshot(artifacts, "02-candle-638x260@2x.png", shot);
    await assertClean(page);
    await assertLocalRequestsOnly(page);
  } finally {
    await page.close();
  }
});

test("detail sh000001 with crosshair=0.2: full-screen layer, header/quote, fixed axes, 8 stats, tooltip inside plot; clean console & screenshot", { skip, timeout: 30000 }, async () => {
  resetFixture();
  const page = await browser.newPage();
  try {
    await page.navigate(server.url(QUERY.detailSh));
    await waitCards(page);
    await waitDetail(page, "上证", { crosshair: true });
    await page.sleep(260);
    await assertViewportAndNoOverflow(page);
    const info = await page.evaluate(() => {
      const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; };
      const q = (sel, root = document) => root.querySelector(sel);
      const style = (sel) => { const el = q(sel); const s = getComputedStyle(el); return { fontSize: s.fontSize, lineHeight: s.lineHeight, fontWeight: s.fontWeight, color: s.color, backgroundColor: s.backgroundColor, padding: s.padding, rowGap: s.rowGap, borderRadius: s.borderRadius, pointerEvents: s.pointerEvents, display: s.display, maxWidth: s.maxWidth, textAlign: s.textAlign, whiteSpace: s.whiteSpace, inset: [s.top, s.right, s.bottom, s.left].join(" "), position: s.position, overflow: s.overflow }; };
      const norm = (value) => String(value || "").replace(/\s+/g, " ").trim();
      const detail = q("#detail");
      const detailPath = Array.from(document.querySelectorAll("#detailPlotSvg .layer-line path"));
      const stats = Array.from(document.querySelectorAll("#detailStats .stat")).map((cell) => {
        const dt = cell.querySelector("dt"), dd = cell.querySelector("dd");
        return { rect: rect(cell), dt: dt.textContent, dd: dd.textContent, dtSize: getComputedStyle(dt).fontSize, dtColor: getComputedStyle(dt).color, ddSize: getComputedStyle(dd).fontSize, ddWeight: getComputedStyle(dd).fontWeight, ddColor: getComputedStyle(dd).color, ddAlign: getComputedStyle(dd).textAlign, ddWhiteSpace: getComputedStyle(dd).whiteSpace, ddRight: rect(dd).right, right: rect(cell).right, overflow: [cell.scrollWidth, cell.clientWidth, cell.scrollHeight, cell.clientHeight] };
      });
      const ticks = Array.from(document.querySelectorAll("#detailAxis .tick")).map((node) => ({ text: norm(node.textContent), rect: rect(node), fontSize: getComputedStyle(node).fontSize, color: getComputedStyle(node).color }));
      const axis = Array.from(document.querySelectorAll("#detailPriceAxis span")).map((node) => ({ text: node.textContent, rect: rect(node), fontSize: getComputedStyle(node).fontSize, color: getComputedStyle(node).color }));
      const cross = { hidden: q("#crosshairLayer").hidden, ariaHidden: q("#crosshairLayer").getAttribute("aria-hidden"), cls: q("#crosshairLayer").className, layerRect: rect(q("#crosshairLayer")), line: rect(q("#crosshairLine")), hline: rect(q("#crosshairH")), dot: rect(q("#crosshairDot")), tip: rect(q("#crosshairTip")), tipText: norm(q("#crosshairTip").innerText), lines: Array.from(document.querySelectorAll("#crosshairTip .tip-line")).map((node) => norm(node.innerText)), tipStyle: style("#crosshairTip"), layerStyle: style("#crosshairLayer") };
      const gridLines = Array.from(document.querySelectorAll("#detailPlotSvg .grid-layer line")).map((line) => ({ x1: line.getAttribute("x1"), y1: line.getAttribute("y1"), x2: line.getAttribute("x2"), y2: line.getAttribute("y2"), dash: line.getAttribute("stroke-dasharray"), stroke: getComputedStyle(line).stroke }));
      return {
        hidden: detail.hidden, role: detail.getAttribute("role"), modal: detail.getAttribute("aria-modal"), labelledby: detail.getAttribute("aria-labelledby"), describedby: detail.getAttribute("aria-describedby"), tabindex: detail.getAttribute("tabindex"), ariaHidden: detail.getAttribute("aria-hidden"),
        shellInert: q("#shell").inert, shellInertAttr: q("#shell").hasAttribute("inert"), shellAria: q("#shell").getAttribute("aria-hidden"), active: { id: document.activeElement.id, tag: document.activeElement.tagName, insideDetail: detail.contains(document.activeElement) },
        detailRect: rect(detail), detailStyle: style("#detail"), shellRect: rect(q(".detail-shell")), shellStyle: style(".detail-shell"), headRect: rect(q(".detail-head")),
        name: q("#detailName").textContent, nameTag: q("#detailName").tagName, nameStyle: style("#detailName"), code: q("#detailCode").textContent, codeStyle: style("#detailCode"),
        summaryRect: rect(q("#detailQuoteSummary")), summaryText: norm(q("#detailQuoteSummary").innerText), price: q("#detailPrice").textContent, priceStyle: style("#detailPrice"), deltaText: norm(q("#detailDelta").innerText), deltaStyle: style("#detailDelta"), deltaRect: rect(q("#detailDelta")),
        prev: { rect: rect(q("#detailPrev")), label: q("#detailPrev").getAttribute("aria-label"), keys: q("#detailPrev").getAttribute("aria-keyshortcuts") }, next: { rect: rect(q("#detailNext")), label: q("#detailNext").getAttribute("aria-label"), keys: q("#detailNext").getAttribute("aria-keyshortcuts") }, close: { rect: rect(q("#detailClose")), label: q("#detailClose").getAttribute("aria-label"), keys: q("#detailClose").getAttribute("aria-keyshortcuts") },
        detailMode: Array.from(document.querySelectorAll("#detail button[data-mode]")).map((b) => ({ mode: b.getAttribute("data-mode"), pressed: b.getAttribute("aria-pressed"), rect: rect(b), fontSize: getComputedStyle(b).fontSize, group: b.closest('[role="group"]').getAttribute("aria-label") })), detailScaleButtons: document.querySelectorAll("#detail [data-scale]").length,
        legendRect: rect(q("#detailLegend")), legendLineHidden: q("#legendLine").hidden, legendCandleHidden: q("#legendCandle").hidden, legendText: norm(q("#legendLine").innerText), legendStyle: style("#legendLine"), dotPrice: getComputedStyle(q(".dot-price")).backgroundColor, dotAvg: getComputedStyle(q(".dot-avg")).backgroundColor, dashBorder: getComputedStyle(q("#legendLine .legend-dash")).borderTopStyle,
        chartRect: rect(q("#detailChart")), plotStackRect: rect(q("#plotStack")), plotAreaRect: rect(q("#detailPlotArea")), plotRole: q("#detailPlotArea").getAttribute("role"), plotAria: q("#detailPlotArea").getAttribute("aria-label"),
        plotSvg: { rect: rect(q("#detailPlotSvg")), ariaHidden: q("#detailPlotSvg").getAttribute("aria-hidden"), focusable: q("#detailPlotSvg").getAttribute("focusable") }, volSvg: { rect: rect(q("#detailVolSvg")), ariaHidden: q("#detailVolSvg").getAttribute("aria-hidden"), focusable: q("#detailVolSvg").getAttribute("focusable") },
        priceAxisRect: rect(q("#detailPriceAxis")), volLabel: { text: norm(q(".vol-label").textContent), rect: rect(q(".vol-label")), fontSize: getComputedStyle(q(".vol-label")).fontSize }, axisRect: rect(q("#detailAxis")), ticks, priceTicks: axis,
        linePaths: detailPath.map((p) => ({ stroke: getComputedStyle(p).stroke, width: getComputedStyle(p).strokeWidth, d: p.getAttribute("d"), vector: p.getAttribute("vector-effect"), display: getComputedStyle(p.parentElement).display })), areaDisplay: getComputedStyle(q("#detailPlotSvg .area-path")).display, gridLines, beforeCandleDisplay: getComputedStyle(q("#detailPlotSvg .layer-candles")).display, volBarsVisible: Array.from(document.querySelectorAll("#detailVolSvg .layer-vol-line rect")).filter((r) => getComputedStyle(r).display !== "none").length, volBarColors: Array.from(new Set(Array.from(document.querySelectorAll("#detailVolSvg .layer-vol-line rect")).filter((r) => getComputedStyle(r).display !== "none").map((r) => getComputedStyle(r).fill))),
        statsTag: q("#detailStats").tagName, statsClass: q("#detailStats").className, statsRect: rect(q("#detailStats")), stats, cross,
      };
    });
    assert.equal(info.hidden, false);
    assert.equal(info.role, "dialog");
    assert.equal(info.modal, "true");
    assert.equal(info.labelledby, "detailName");
    assert.equal(info.describedby, "detailQuoteSummary");
    assert.equal(info.tabindex, "-1");
    assert.equal(info.ariaHidden, "false");
    assert.equal(info.shellInert, true);
    assert.equal(info.shellInertAttr, true);
    assert.equal(info.shellAria, "true");
    assert.equal(info.active.id, "detail", "initial focus must land on the dialog container");
    expectXYWH(info.detailRect, 0, 0, 638, 260, "#detail full-screen layer");
    assert.equal(info.detailStyle.borderRadius, "22px");
    assert.equal(info.detailStyle.backgroundColor, "rgb(10, 17, 28)", "opaque solid fallback for the overlay");
    assert.equal(info.detailStyle.overflow, "hidden");
    expectXYWH(info.shellRect, 0, 0, 638, 260, ".detail-shell");
    assert.equal(info.shellStyle.padding, "10px 14px 8px");
    assert.equal(info.shellStyle.display, "grid");
    assert.equal(info.shellStyle.rowGap, "6px");
    expectXYWH(info.headRect, 14, 10, 610, 50, ".detail-head");
    assert.equal(info.name, "上证");
    assert.equal(info.nameTag, "H2");
    assert.equal(info.nameStyle.fontSize, "16px");
    assert.equal(info.nameStyle.lineHeight, "20px");
    assert.equal(info.nameStyle.fontWeight, "700");
    assert.equal(info.code, "SH · 000001");
    assert.equal(info.codeStyle.fontSize, "10px");
    assert.equal(info.summaryRect.y, 10);
    assert.equal(info.summaryRect.h, 50);
    assert.equal(normalizeText(info.summaryText), "3619.74 ▲ +3.70 +0.10%");
    assert.equal(info.price, "3619.74");
    assert.equal(info.priceStyle.fontSize, "36px");
    assert.equal(info.priceStyle.lineHeight, "36px");
    assert.equal(info.priceStyle.fontWeight, "700");
    assert.equal(info.priceStyle.color, EXPECTED_BY_CODE.sh000001.color);
    assert.ok(Math.abs(info.deltaRect.h - 14) <= 0.6);
    assert.equal(info.deltaStyle.fontSize, "12px");
    assert.equal(info.deltaStyle.lineHeight, "14px");
    expectXYWH(info.prev.rect, 14, 21, 28, 28, "#detailPrev");
    expectXYWH(info.next.rect, 124.97, 21, 28, 28, "#detailNext", 1);
    expectXYWH(info.close.rect, 596, 21, 28, 28, "#detailClose");
    assert.equal(info.prev.label, "上一个指数：创业板");
    assert.equal(info.next.label, "下一个指数：科创50");
    assert.equal(info.close.label, "关闭详情");
    assert.equal(info.prev.keys, "ArrowLeft");
    assert.equal(info.next.keys, "ArrowRight");
    assert.equal(info.close.keys, "Escape");
    assert.ok(info.close.rect.x > info.summaryRect.right, "close button sits at the far right of the header");
    assert.deepEqual(info.detailMode.map((b) => [b.mode, b.pressed, b.group]), [["line", "true", "图表类型"], ["candle", "false", "图表类型"]]);
    for (const button of info.detailMode) { assert.equal(button.rect.h, 26); assert.ok(button.rect.w >= 40); assert.equal(button.fontSize, "12px"); }
    assert.equal(info.detailScaleButtons, 0, "detail must not expose card scale controls");
    expectXYWH(info.legendRect, 14, 66, 552, 14, "#detailLegend");
    assert.equal(info.legendLineHidden, false);
    assert.equal(info.legendCandleHidden, true);
    assert.equal(normalizeText(info.legendText), "价格 均价 昨收");
    assert.equal(info.legendStyle.fontSize, "11px");
    assert.equal(info.legendStyle.color, "rgb(183, 194, 210)");
    assert.equal(info.dotPrice, "rgb(245, 247, 250)");
    assert.equal(info.dotAvg, "rgb(255, 209, 102)");
    assert.equal(info.dashBorder, "dashed");
    expectXYWH(info.chartRect, 14, 66, 610, 136, "#detailChart");
    expectXYWH(info.plotStackRect, 14, 82, 552, 106, "#plotStack");
    expectXYWH(info.plotAreaRect, 14, 82, 552, 86, "#detailPlotArea");
    assert.equal(info.plotRole, "img");
    assert.equal(info.plotAria, "上证分时图，09:30 至 15:00，现价 3619.74，上涨 0.10%");
    expectXYWH(info.plotSvg.rect, 14, 82, 552, 86, "#detailPlotSvg");
    assert.equal(info.plotSvg.ariaHidden, "true");
    assert.equal(info.plotSvg.focusable, "false");
    expectXYWH(info.volSvg.rect, 14, 170, 552, 18, "#detailVolSvg");
    assert.equal(info.volSvg.ariaHidden, "true");
    assert.equal(info.volSvg.focusable, "false");
    expectXYWH(info.priceAxisRect, 578, 82, 46, 86, "#detailPriceAxis");
    assert.equal(info.volLabel.text, "成交量");
    assert.equal(info.volLabel.fontSize, "10px");
    assert.ok(info.volLabel.rect.right <= 624 + 0.6 && info.volLabel.rect.right >= 624 - 0.6, "volume label right-aligned to axis");
    assert.ok(info.volLabel.rect.y >= 170 - 0.6 && info.volLabel.rect.bottom <= 188 + 0.6, "volume label sits in the 18px volume row");
    expectXYWH(info.axisRect, 14, 188, 552, 14, "#detailAxis");
    assert.deepEqual(info.ticks.map((t) => normalizeText(t.text)), ["09:30", "10:30", "11:30 / 13:00", "14:00", "15:00"]);
    for (const tick of info.ticks) { assert.equal(tick.fontSize, "10px"); assert.equal(tick.color, "rgb(141, 155, 176)"); assert.ok(Math.abs(tick.rect.y - 188) <= 0.6 || (tick.rect.y >= 188 && tick.rect.bottom <= 202.6), "time tick within row"); }
    assert.ok(Math.abs(info.ticks[0].rect.left - 14) <= 0.8, "09:30 flush left at plot start");
    assert.ok(Math.abs(info.ticks[4].rect.right - 566) <= 0.8, "15:00 flush right at plot end");
    assert.ok(Math.abs(info.ticks[1].rect.cx - 152) <= 1, "10:30 centered at 25%");
    assert.ok(Math.abs(info.ticks[2].rect.cx - 290) <= 1, "11:30 / 13:00 centered at lunch boundary 50%");
    assert.ok(Math.abs(info.ticks[3].rect.cx - 428) <= 1, "14:00 centered at 75%");
    assert.deepEqual(info.priceTicks.map((t) => t.text), EXPECTED_BY_CODE.sh000001.axisTicks, "price axis ticks must come from the unified symmetric domain");
    for (const tick of info.priceTicks) { assert.equal(tick.fontSize, "10px"); assert.equal(tick.color, "rgb(141, 155, 176)"); assert.ok(tick.rect.x >= 578 - 0.6 && tick.rect.right <= 624 + 0.6, "tick stays in the 46px price axis"); }
    const visibleLines = info.linePaths.filter((p) => p.display !== "none");
    assert.equal(visibleLines.length, 2);
    const priceLine = visibleLines.find((p) => p.stroke === "rgb(245, 247, 250)");
    const avgLine = visibleLines.find((p) => p.stroke === "rgb(255, 209, 102)");
    assert.ok(priceLine && avgLine, "white price line and yellow average line must both be visible");
    assert.equal(priceLine.width, "1.75px");
    assert.equal(avgLine.width, "1.25px");
    assert.equal(priceLine.vector, "non-scaling-stroke");
    assert.equal(avgLine.vector, "non-scaling-stroke");
    assert.ok(/^M0\.00 /.test(priceLine.d), "fixed full-day line must start at 09:30 x=0: " + priceLine.d.slice(0, 24));
    assert.ok(/L552\.00 /.test(priceLine.d), "fixed full-day line must reach 15:00 x=552: " + priceLine.d.slice(-24));
    assert.ok(info.areaDisplay !== "none");
    assert.equal(info.beforeCandleDisplay, "none");
    assert.equal(info.gridLines.length, 6, "4 grid lines + baseline + noon divider");
    const noon = info.gridLines.find((line) => line.x1 === "276.00" && line.x2 === "276.00");
    assert.ok(noon && noon.dash && noon.dash !== "none", "vertical noon divider dashed at 50%");
    const baseline = info.gridLines.find((line) => line.y1 === "43.00" && line.y2 === "43.00");
    assert.ok(baseline && baseline.dash && baseline.dash !== "none", "prev-close horizontal dashed baseline");
    assert.ok(info.volBarsVisible > 0 && info.volBarColors.includes("rgb(255, 101, 106)") && info.volBarColors.includes("rgb(59, 212, 131)"), "detail volume bars render both directions");
    assert.equal(info.statsTag, "DL");
    assert.match(info.statsClass, /\bdetail-stats\b/);
    expectXYWH(info.statsRect, 14, 208, 610, 44, "#detailStats");
    const statItem = EXPECTED_BY_CODE.sh000001;
    assert.deepEqual(info.stats.map((s) => s.dt), ["今开", "昨收", "最高", "最低", "成交量", "成交额", "振幅", "时间"]);
    assert.deepEqual(info.stats.map((s) => normalizeText(s.dd).replace(/\s+/g, "")), statItem.stats);
    info.stats.forEach((stat, index) => {
      const col = index % 4, row = Math.floor(index / 4);
      expectXYWH(stat.rect, 14 + col * 154, 208 + row * 24, 148, 20, `stat[${index}]`);
      assert.equal(stat.dtSize, "10px");
      assert.equal(stat.dtColor, "rgb(141, 155, 176)");
      assert.equal(stat.ddSize, "12px");
      assert.equal(stat.ddWeight, "600");
      assert.equal(stat.ddColor, "rgb(245, 247, 250)");
      assert.equal(stat.ddAlign, "right");
      assert.equal(stat.ddWhiteSpace, "nowrap");
      assert.ok(stat.ddRight <= stat.right - 7, "stat value should stay inside cell padding");
      assert.ok(stat.overflow[0] <= stat.overflow[1] + 1 && stat.overflow[2] <= stat.overflow[3] + 1, "stat cell content overflows");
    });
    // Crosshair at 20%: x = 14 + 0.2*552 = 124.4; snaps to minute 10:18, price 3632.94 (+0.47%).
    assert.equal(info.cross.hidden, false);
    assert.ok(info.cross.cls.split(/\s+/).includes("visible"));
    assert.equal(info.cross.ariaHidden, "true");
    assert.equal(info.cross.layerStyle.pointerEvents, "none");
    assert.equal(info.cross.tipStyle.pointerEvents, "none");
    assert.ok(Math.abs(info.cross.line.cx - (14 + 0.2 * 552)) <= 1.5, `vertical crosshair x expected ~${14 + 0.2 * 552}, got ${info.cross.line.cx}`);
    assert.ok(Math.abs(info.cross.line.top - 82) <= 0.7 && Math.abs(info.cross.line.h - 106) <= 0.7, "vertical crosshair spans main+volume, 106px");
    assert.ok(Math.abs(info.cross.hline.left - 14) <= 0.7 && Math.abs(info.cross.hline.w - 552) <= 0.7, "horizontal crosshair spans the 552px plot");
    assert.ok(info.cross.hline.top >= 82 - 0.7 && info.cross.hline.top <= 168 + 0.7, "horizontal crosshair only inside main 86px plot");
    assert.ok(Math.abs(info.cross.dot.w - 5) <= 0.7 && Math.abs(info.cross.dot.h - 5) <= 0.7, "crosshair dot is 5px");
    assert.ok(Math.abs(info.cross.dot.cx - info.cross.line.cx) <= 0.8 && Math.abs(info.cross.dot.cy - info.cross.hline.top) <= 0.8, "dot at crosshair intersection");
    assert.equal(info.cross.lines.length, 2, "line-mode tooltip has two rows");
    assert.ok(info.cross.lines[0].includes("10:18") && info.cross.lines[0].includes("3632.94") && info.cross.lines[0].includes("+0.47%"), info.cross.lines[0]);
    assert.ok(info.cross.lines[1].includes("均价") && info.cross.lines[1].includes("量") && info.cross.lines[1].includes("手"), info.cross.lines[1]);
    assert.ok(info.cross.tip.w <= 240.6, "tooltip max width 240px");
    assert.equal(info.cross.tipStyle.fontSize, "11px");
    assert.equal(info.cross.tipStyle.lineHeight, "16px");
    assert.equal(info.cross.tipStyle.padding, "6px 8px");
    assert.equal(info.cross.tipStyle.borderRadius, "8px");
    assert.equal(info.cross.tipStyle.backgroundColor, "rgba(10, 17, 28, 0.96)");
    assert.ok(info.cross.tip.left >= info.plotStackRect.left - 0.7 && info.cross.tip.right <= info.plotStackRect.right + 0.7, "tooltip must stay inside the 552px stack horizontally");
    assert.ok(info.cross.tip.top >= info.plotStackRect.top - 0.7 && info.cross.tip.bottom <= info.plotStackRect.bottom + 0.7, "tooltip must stay inside the 106px plot+volume stack");

    const shot = await page.screenshot();
    assert.deepEqual(pngSize(shot), { width: 1276, height: 520 });
    saveScreenshot(artifacts, "03-detail-sh000001-crosshair0.2-638x260@2x.png", shot);
    await assertClean(page);
    await assertLocalRequestsOnly(page);
  } finally {
    await page.close();
  }
});

test("detail sz399006: flat palette/labels, Arrow keys + prev/next cycle with announcer, Escape restores same-code card focus; clean console & screenshot", { skip, timeout: 30000 }, async () => {
  resetFixture();
  const page = await browser.newPage();
  try {
    await page.navigate(server.url(QUERY.detailSz));
    await waitCards(page);
    await waitDetail(page, "创业板");
    await page.sleep(220);
    const flat = await page.evaluate(() => {
      const q = (sel) => document.querySelector(sel);
      const norm = (value) => String(value || "").replace(/\s+/g, " ").trim();
      return { price: q("#detailPrice").textContent, priceColor: getComputedStyle(q("#detailPrice")).color, delta: norm(q("#detailDelta").innerText), deltaColor: getComputedStyle(q("#detailDelta .pts")).color, chipColor: getComputedStyle(q("#detailDelta .pct-chip")).color, summary: norm(q("#detailQuoteSummary").innerText), aria: q("#detailPlotArea").getAttribute("aria-label"), prevLabel: q("#detailPrev").getAttribute("aria-label"), nextLabel: q("#detailNext").getAttribute("aria-label"), crosshairHidden: q("#crosshairLayer").hidden, priceTicks: Array.from(document.querySelectorAll("#detailPriceAxis span")).map((s) => s.textContent), stats: Array.from(document.querySelectorAll("#detailStats dd")).map((d) => norm(d.textContent).replace(/\s+/g, "")), priceAxisAria: q("#detailPlotArea").getAttribute("aria-label") };
    });
    assert.equal(flat.price, "2456.78");
    assert.equal(flat.priceColor, EXPECTED_BY_CODE.sz399006.color);
    assert.equal(flat.deltaColor, EXPECTED_BY_CODE.sz399006.color);
    assert.equal(flat.chipColor, EXPECTED_BY_CODE.sz399006.color);
    assert.equal(flat.delta, "— 0.00 0.00%");
    assert.equal(flat.summary, "2456.78 — 0.00 0.00%");
    assert.equal(flat.aria, "创业板分时图，09:30 至 15:00，现价 2456.78，平盘 0.00%");
    assert.equal(flat.prevLabel, "上一个指数：科创50");
    assert.equal(flat.nextLabel, "下一个指数：上证");
    assert.equal(flat.crosshairHidden, true, "no crosshair without the preview parameter or pointer");
    assert.deepEqual(flat.priceTicks, EXPECTED_BY_CODE.sz399006.axisTicks);
    assert.deepEqual(flat.stats, EXPECTED_BY_CODE.sz399006.stats);
    const shot = await page.screenshot();
    assert.deepEqual(pngSize(shot), { width: 1276, height: 520 });
    saveScreenshot(artifacts, "04-detail-sz399006-638x260@2x.png", shot);

    const state = () => page.evaluate(() => ({ title: document.querySelector("#detailName").textContent, code: document.querySelector("#detailCode").textContent, price: document.querySelector("#detailPrice").textContent, announcer: document.querySelector("#liveAnnouncer").textContent, activeId: document.activeElement.id, insideDetail: document.querySelector("#detail").contains(document.activeElement), hidden: document.querySelector("#detail").hidden }));
    // ArrowLeft from 创业板 wraps to 科创50 (previous in the three-index ring).
    await page.press("ArrowLeft");
    await waitDetail(page, "科创50");
    let current = await state();
    assert.equal(current.code, "SH · 000688");
    assert.equal(current.price, "1320.50");
    assert.equal(current.announcer, "已切换到 科创50，现价 1320.50，下跌 1.46%");
    assert.equal(current.insideDetail, true);
    // ArrowRight goes back to 创业板 and refreshes stats/plot/announcer.
    await page.press("ArrowRight");
    await waitDetail(page, "创业板");
    current = await state();
    assert.equal(current.price, "2456.78");
    assert.equal(current.announcer, "已切换到 创业板，现价 2456.78，平盘 0.00%");
    assert.deepEqual(await page.evaluate(() => Array.from(document.querySelectorAll("#detailStats dd")).map((d) => d.textContent.replace(/\s+/g, "").trim())), EXPECTED_BY_CODE.sz399006.stats);
    // Two more ArrowLeft presses walk 创业板 -> 科创50 -> 上证.
    await page.press("ArrowLeft");
    await waitDetail(page, "科创50");
    await page.press("ArrowLeft");
    await waitDetail(page, "上证");
    current = await state();
    assert.equal(current.price, "3619.74");
    assert.equal(current.announcer, "已切换到 上证，现价 3619.74，上涨 0.10%");
    assert.equal(current.insideDetail, true);
    // Real mouse click on the next button advances and keeps focus on the button.
    await page.clickSelector("#detailNext");
    await waitDetail(page, "科创50");
    current = await state();
    assert.equal(current.activeId, "detailNext", "clicking next keeps focus on that button");
    assert.ok(current.insideDetail);
    await page.clickSelector("#detailPrev");
    await waitDetail(page, "上证");
    // Escape closes and, because this page opened via ?detail= with no source card, falls back to the same-code card.
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#detail").hidden === true, { label: "detail hidden after Escape" });
    const closed = await page.evaluate(() => ({
      hidden: document.querySelector("#detail").hidden, ariaHidden: document.querySelector("#detail").getAttribute("aria-hidden"),
      shellInert: document.querySelector("#shell").inert, shellHasInert: document.querySelector("#shell").hasAttribute("inert"), shellAria: document.querySelector("#shell").getAttribute("aria-hidden"),
      activeCode: document.activeElement.getAttribute("data-code"), activeTag: document.activeElement.tagName, activeClass: document.activeElement.className,
      crosshairHidden: document.querySelector("#crosshairLayer").hidden,
    }));
    assert.equal(closed.hidden, true);
    assert.equal(closed.ariaHidden, "true");
    assert.equal(closed.shellInert, false);
    assert.equal(closed.shellHasInert, false);
    assert.equal(closed.shellAria, null);
    assert.equal(closed.activeTag, "BUTTON");
    assert.equal(closed.activeCode, "sh000001", "fallback after closing ?detail=sh000001 is the same-code card (current index was reset to 上证 by prev)");
    assert.match(closed.activeClass, /\bcard\b/);
    assert.equal(closed.crosshairHidden, true);
    // On the main page ArrowLeft and Escape are no-ops.
    await page.press("ArrowLeft");
    await page.press("Escape");
    assert.equal(await page.evaluate(() => document.querySelector("#detail").hidden), true);
    await assertClean(page);
    await assertLocalRequestsOnly(page);
  } finally {
    await page.close();
  }
});

test("interactions: any card position opens its detail, inner clicks do not close, 1/2 switch modes & storage, Tab/Shift+Tab trap, scale toggle preserves geometry, close restores card focus", { skip, timeout: 30000 }, async () => {
  resetFixture();
  const page = await browser.newPage();
  try {
    await page.navigate(server.url(QUERY.line));
    await waitCards(page);
    const cardRects = await page.evaluate(() => Array.from(document.querySelectorAll("button.card")).map((card) => {
      const r = card.getBoundingClientRect();
      return { code: card.dataset.code, x: r.x, y: r.y, w: r.width, h: r.height };
    }));
    // Real mouse clicks near top-left and bottom-right of every card open the matching detail.
    for (const [index, card] of cardRects.entries()) {
      const item = EXPECTED[index];
      for (const [dx, dy] of [[9, 9], [card.w - 9, card.h - 9]]) {
        await page.click(card.x + dx, card.y + dy);
        await waitDetail(page, item.label);
        const opened = await page.evaluate(() => ({ activeId: document.activeElement.id, inert: document.querySelector("#shell").inert, price: document.querySelector("#detailPrice").textContent }));
        assert.equal(opened.activeId, "detail", "openDetail must focus the dialog container");
        assert.equal(opened.inert, true);
        assert.equal(opened.price, item.priceText);
        await page.press("Escape");
        await page.waitFor(() => document.querySelector("#detail").hidden === true, { label: "detail hidden after Escape" });
        const focus = await page.evaluate(() => ({ code: document.activeElement.getAttribute("data-code"), tag: document.activeElement.tagName }));
        assert.equal(focus.tag, "BUTTON");
        assert.equal(focus.code, card.code, `Escape must restore focus to the clicked card ${card.code}`);
      }
    }

    await page.evaluate(() => { window.__cardRefs = Array.from(document.querySelectorAll("button.card")); });
    const modeState = () => page.evaluate(() => ({
      sub: document.querySelector("#modeSub").textContent,
      hint: document.querySelector("#modeHint").textContent,
      badges: Array.from(document.querySelectorAll("button.card .card-badge")).map((node) => node.textContent),
      top: Object.fromEntries(Array.from(document.querySelectorAll("#topbar button[data-mode]")).map((b) => [b.dataset.mode, b.getAttribute("aria-pressed")])),
      detail: Object.fromEntries(Array.from(document.querySelectorAll("#detail button[data-mode]")).map((b) => [b.dataset.mode, b.getAttribute("aria-pressed")])),
      storage: (() => { try { return localStorage.getItem("atoll-astock-mode"); } catch { return "ERR"; } })(),
      legendLineHidden: document.querySelector("#legendLine").hidden,
      legendCandleHidden: document.querySelector("#legendCandle").hidden,
      sameCards: !!window.__cardRefs && Array.from(document.querySelectorAll("button.card")).every((node, i) => node === window.__cardRefs[i]) && document.querySelectorAll("button.card").length === window.__cardRefs.length,
    }));
    await page.press("2");
    await page.waitFor(() => document.querySelector("#modeSub").textContent.includes("15M"), { label: "key 2 switches to candle" });
    let mode = await modeState();
    assert.equal(mode.sub, "12/18 · 15M");
    assert.equal(mode.hint, "15分钟K线");
    assert.deepEqual(mode.badges, ["15M", "15M", "15M"]);
    assert.deepEqual(mode.top, { line: "false", candle: "true" });
    assert.deepEqual(mode.detail, { line: "false", candle: "true" });
    assert.equal(mode.storage, "candle");
    assert.equal(mode.legendLineHidden, true);
    assert.equal(mode.legendCandleHidden, false);
    assert.equal(mode.sameCards, true, "switching mode must keep card DOM identity");
    await page.press("1");
    await page.waitFor(() => document.querySelector("#modeSub").textContent.includes("分时"), { label: "key 1 switches to line" });
    mode = await modeState();
    assert.equal(mode.sub, "12/18 · 分时");
    assert.equal(mode.hint, "实时分时");
    assert.deepEqual(mode.badges, ["分时", "分时", "分时"]);
    assert.deepEqual(mode.top, { line: "true", candle: "false" });
    assert.equal(mode.storage, "line");
    assert.equal(mode.legendCandleHidden, true);
    assert.equal(mode.sameCards, true);
    for (const modifier of [{ meta: true }, { ctrl: true }, { alt: true }]) {
      await page.press("2", modifier);
      mode = await modeState();
      assert.equal(mode.top.candle, "false", "modified shortcuts must be ignored: " + JSON.stringify(modifier));
      assert.equal(mode.top.line, "true");
      assert.equal(mode.storage, "line");
    }

    // Park the pointer off the cards and let the hover transition settle so we measure layout, not :hover transform.
    await page.moveMouse(3, 3);
    await page.sleep(260);
    const beforeFit = await page.evaluate(() => Array.from(document.querySelectorAll("button.card")).map((card) => { const r = card.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => +n.toFixed(2)); }));
    await page.clickSelector('#topbar button[data-scale="fit"]');
    await page.waitFor(() => document.querySelector('#topbar button[data-scale="fit"]').getAttribute("aria-pressed") === "true", { label: "fit button pressed" });
    await page.sleep(220);
    const fit = await page.evaluate(() => ({
      ticks: Array.from(document.querySelectorAll("button.card .spark-axis")).map((node) => node.innerText.replace(/\s+/g, " ").trim()),
      scale: Array.from(document.querySelectorAll("button[data-scale]")).map((b) => [b.dataset.scale, b.getAttribute("aria-pressed")]),
      storage: localStorage.getItem("atoll-astock-scale"),
      rects: Array.from(document.querySelectorAll("button.card")).map((card) => { const r = card.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => +n.toFixed(2)); }),
      heights: Array.from(document.querySelectorAll("button.card .spark")).map((node) => +node.getBoundingClientRect().height.toFixed(2)),
    }));
    assert.deepEqual(fit.ticks, ["09:30 15:00", "09:30 15:00", "09:30 15:00"], "fit axis shows only first and last real times");
    assert.deepEqual(fit.scale, [["fixed", "false"], ["fit", "true"]]);
    assert.equal(fit.storage, "fit");
    assert.deepEqual(fit.rects, beforeFit, "scale toggle must not move or resize cards");
    assert.deepEqual(fit.heights, [76, 76, 76]);

    // Open card 2 by mouse. Inner title/chart/stats clicks must not dismiss the full-screen layer.
    const card2 = await page.rect('button.card[data-code="sh000688"]');
    await page.click(card2.x + card2.w / 2, card2.y + card2.h / 2);
    await waitDetail(page, "科创50");
    for (const selector of ["#detailName", "#detailPlotArea", "#detailStats .stat"]) {
      const inner = await page.rect(selector);
      await page.click(inner.x + inner.w / 2, inner.y + inner.h / 2);
      assert.equal(await page.evaluate(() => document.querySelector("#detail").hidden), false, "clicking " + selector + " must not close the detail");
      assert.equal(await page.text("#detailName"), "科创50");
    }
    const activeInfo = () => page.evaluate(() => {
      const active = document.activeElement;
      const detail = document.querySelector("#detail");
      return { id: active.id, inside: detail.contains(active), mode: active.closest("#detail") ? active.getAttribute("data-mode") : null };
    });
    const describe = (info) => info.id || (info.mode ? "mode-" + info.mode : "other");
    assert.equal((await activeInfo()).id, "detail", "opened via mouse click, focus starts on the dialog");
    await page.press("Tab");
    let active = await activeInfo();
    assert.equal(describe(active), "detailPrev");
    assert.equal(active.inside, true);
    const cycle = [];
    for (let i = 0; i < 5; i += 1) {
      active = await activeInfo();
      assert.equal(active.inside, true, "Tab must never escape the dialog");
      cycle.push(describe(active));
      await page.press("Tab");
    }
    active = await activeInfo();
    cycle.push(describe(active));
    assert.deepEqual(cycle, ["detailPrev", "detailNext", "mode-line", "mode-candle", "detailClose", "detailPrev"], "focus trap cycle must be prev -> next -> 分时 -> K线 -> 关闭 -> prev");
    await page.press("Tab", { shift: true });
    assert.equal(describe(await activeInfo()), "detailClose", "Shift+Tab from first wraps to close");
    await page.press("Tab");
    assert.equal(describe(await activeInfo()), "detailPrev");

    // 1/2 also work within the detail and keep focus + axes/legend in sync.
    await page.press("2");
    await page.waitFor(() => document.querySelector('#detail button[data-mode="candle"]').getAttribute("aria-pressed") === "true" && document.querySelector("#detailPlotArea").getAttribute("aria-label").includes("K线"), { label: "detail K-line via key 2" });
    let inDetail = await page.evaluate(() => ({
      legendCandle: !document.querySelector("#legendCandle").hidden, legendLine: document.querySelector("#legendLine").hidden,
      badge: document.querySelector("button.card .card-badge").textContent, activeId: document.activeElement.id,
      aria: document.querySelector("#detailPlotArea").getAttribute("aria-label"),
      visibleCandles: Array.from(document.querySelectorAll("#detailPlotSvg .layer-candles .candle")).filter((g) => getComputedStyle(g).display !== "none").length,
      timeTicks: Array.from(document.querySelectorAll("#detailAxis .tick")).map((node) => node.textContent.replace(/\s+/g, " ").trim()),
    }));
    assert.equal(inDetail.legendCandle, true);
    assert.equal(inDetail.legendLine, true);
    assert.equal(inDetail.badge, "15M");
    assert.equal(inDetail.activeId, "detailPrev", "keyboard focus must stay on the current button");
    assert.ok(inDetail.aria.includes("15分钟K线") && inDetail.aria.includes("09:30 至 15:00") && inDetail.aria.includes("1320.50"), inDetail.aria);
    assert.equal(inDetail.visibleCandles, 16, "detail fixed K-line renders 16 normalized candles");
    assert.deepEqual(inDetail.timeTicks, ["09:30", "10:30", "11:30 / 13:00", "14:00", "15:00"], "detail stays on the fixed full-day axis even when cards are fit");
    await page.press("1");
    await page.waitFor(() => document.querySelector('#detail button[data-mode="line"]').getAttribute("aria-pressed") === "true", { label: "detail line via key 1" });
    inDetail = await page.evaluate(() => ({ legendCandle: !document.querySelector("#legendCandle").hidden, legendLine: document.querySelector("#legendLine").hidden, badge: document.querySelector("button.card .card-badge").textContent, activeId: document.activeElement.id }));
    assert.equal(inDetail.legendCandle, false);
    assert.equal(inDetail.legendLine, false);
    assert.equal(inDetail.badge, "分时");
    assert.equal(inDetail.activeId, "detailPrev");

    await page.clickSelector("#detailClose");
    await page.waitFor(() => document.querySelector("#detail").hidden === true, { label: "detail closed by ×" });
    const restored = await page.evaluate(() => ({ code: document.activeElement.getAttribute("data-code"), tag: document.activeElement.tagName, inert: document.querySelector("#shell").inert }));
    assert.equal(restored.tag, "BUTTON");
    assert.equal(restored.code, "sh000688", "close must restore focus to the card that opened the detail");
    assert.equal(restored.inert, false);
    await assertClean(page);
    await assertLocalRequestsOnly(page);
  } finally {
    await page.close();
  }
});
