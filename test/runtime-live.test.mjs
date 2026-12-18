// Headless live/state batch C: data.online=false snapshot retention + recovery polling stability, and prefers-reduced-motion.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { findChrome, launchBrowser } from "./support/chrome.mjs";
import { startFixtureServer } from "./support/server.mjs";
import { makeFixture, EXPECTED_BY_CODE, QUERY, UPDATED_AT } from "./support/fixture.mjs";
import { waitCards, waitDetail, assertClean, assertLocalRequestsOnly } from "./support/ui.mjs";

const chromePath = findChrome();
const skip = chromePath ? false : "未找到本机 Chrome/Chromium（可用 ATOLL_CHROME 指定）；跳过 headless 验收";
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
const cloneFixture = () => JSON.parse(JSON.stringify(baselineFixture));
function resetFixture() {
  if (!server) return;
  server.ctx.fixture = cloneFixture();
  server.ctx.delayMs = 0;
  server.ctx.mode = "ok";
  server.ctx.failFromRequest = 0;
}

test("existing-data offline via data.online=false: old quotes/charts retained, footer frozen, focus + crosshair + DOM identity preserved; recovery updates in place without re-announcing", { skip, timeout: 40000 }, async () => {
  resetFixture();
  const page = await browser.newPage();
  try {
    await page.navigate(server.url(QUERY.detailSh));
    await waitCards(page);
    await waitDetail(page, "上证", { crosshair: true });
    await page.sleep(240);
    await page.evaluate(() => {
      window.__keep = {
        cards: Array.from(document.querySelectorAll("button.card")),
        detail: document.querySelector("#detail"), detailName: document.querySelector("#detailName"), detailPrice: document.querySelector("#detailPrice"),
        detailHead: document.querySelector(".detail-head"), detailStats: document.querySelector("#detailStats"), detailSvg: document.querySelector("#detailPlotSvg"), detailVolSvg: document.querySelector("#detailVolSvg"),
        tip: document.querySelector("#crosshairTip"), active: document.activeElement,
        childCounts: [document.querySelectorAll("#detailPlotSvg .layer-line path").length, document.querySelectorAll("#detailPlotSvg .layer-candles .candle").length, document.querySelectorAll("#detailVolSvg .layer-vol-line rect").length],
      };
    });
    const before = await page.evaluate(() => {
      const r = document.querySelector("#crosshairLine").getBoundingClientRect();
      return { price: document.querySelector("#detailPrice").textContent, crosshairX: r.x + r.width / 2, tipText: document.querySelector("#crosshairTip").innerText.replace(/\s+/g, " ").trim(), childCounts: window.__keep.childCounts };
    });
    assert.equal(before.price, "3619.74");
    assert.ok(before.childCounts[0] === 2 && before.childCounts[1] === 16 && before.childCounts[2] > 0);

    // Local /data stays 200 but the upstream quote fetch failed: snapshot has online=false, lastError set, and old quotes/timestamps.
    const offlineSnapshot = cloneFixture();
    offlineSnapshot.online = false;
    offlineSnapshot.lastError = "行情接口 HTTP 502";
    server.ctx.fixture = offlineSnapshot;
    await page.waitFor(() => document.querySelector("#market").textContent === "离线" && document.querySelector("#updated").textContent === "连接中断 · 显示 15:15:37 数据", { timeoutMs: 8000, label: "data.online=false offline snapshot" });
    await page.sleep(100);
    const offline = await page.evaluate(() => {
      const q = (sel) => document.querySelector(sel);
      const keep = window.__keep;
      const cards = Array.from(document.querySelectorAll("button.card"));
      const line = q("#crosshairLine").getBoundingClientRect();
      const layer = q("#crosshairLayer");
      return {
        market: q("#market").textContent, updated: q("#updated").textContent, clock: q("#clock").textContent, modeSub: q("#modeSub").textContent, announcer: q("#liveAnnouncer").textContent,
        cardsSame: cards.length === 3 && cards.every((c, i) => c === keep.cards[i]), cardPrices: cards.map((c) => c.querySelector(".card-price").textContent), cardDisabled: cards.map((c) => c.disabled),
        detailSame: q("#detail") === keep.detail && !q("#detail").hidden, nameSame: q("#detailName") === keep.detailName, priceSameNode: q("#detailPrice") === keep.detailPrice,
        headSame: q(".detail-head") === keep.detailHead, statsSame: q("#detailStats") === keep.detailStats, svgSame: q("#detailPlotSvg") === keep.detailSvg, volSame: q("#detailVolSvg") === keep.detailVolSvg, tipSame: q("#crosshairTip") === keep.tip,
        title: q("#detailName").textContent, detailPrice: q("#detailPrice").textContent, stats: Array.from(document.querySelectorAll("#detailStats dd")).map((d) => d.textContent.replace(/\s+/g, "").trim()),
        crosshairVisible: !layer.hidden && layer.classList.contains("visible"), crosshairX: line.x + line.width / 2, tipText: q("#crosshairTip").innerText.replace(/\s+/g, " ").trim(),
        activeSame: document.activeElement === keep.active, activeId: document.activeElement.id, insideDetail: q("#detail").contains(document.activeElement),
        childCounts: [q("#detailPlotSvg").querySelectorAll(".layer-line path").length, q("#detailPlotSvg").querySelectorAll(".layer-candles .candle").length, q("#detailVolSvg").querySelectorAll(".layer-vol-line rect").length],
        skeletonHidden: cards.every((c) => c.querySelector(".card-skeleton").hidden), bodyShown: cards.every((c) => !c.querySelector(".card-body").hidden),
        detailEmptyHidden: q("#detailEmpty").hidden,
      };
    });
    assert.equal(offline.market, "离线");
    assert.equal(offline.updated, "连接中断 · 显示 15:15:37 数据", "offline footer freezes the last successful timestamp");
    assert.equal(offline.clock, "15:15");
    assert.equal(offline.modeSub, "12/18 · 分时");
    assert.equal(offline.announcer, "", "an already-loaded page going offline must not re-announce loading/retry");
    assert.equal(offline.cardsSame, true);
    assert.deepEqual(offline.cardPrices, ["3619.74", "1320.50", "2456.78"], "old prices are retained while offline");
    assert.deepEqual(offline.cardDisabled, [false, false, false]);
    assert.equal(offline.detailSame, true);
    assert.equal(offline.nameSame, true);
    assert.equal(offline.priceSameNode, true);
    assert.equal(offline.headSame, true);
    assert.equal(offline.statsSame, true);
    assert.equal(offline.svgSame, true);
    assert.equal(offline.volSame, true);
    assert.equal(offline.tipSame, true, "tooltip node identity must survive polling");
    assert.equal(offline.title, "上证");
    assert.equal(offline.detailPrice, "3619.74");
    assert.deepEqual(offline.stats, EXPECTED_BY_CODE.sh000001.stats);
    assert.equal(offline.crosshairVisible, true, "crosshair stays while offline; only the data is stale");
    assert.ok(Math.abs(offline.crosshairX - before.crosshairX) <= 0.6, "crosshair x stays at the same ratio after polling");
    assert.equal(offline.tipText, before.tipText, "tooltip content stays based on existing chart data");
    assert.equal(offline.activeSame, true, "polling must not steal focus from the dialog");
    assert.equal(offline.insideDetail, true);
    assert.deepEqual(offline.childCounts, before.childCounts, "polling must not append duplicate SVG layers");
    assert.equal(offline.skeletonHidden, true);
    assert.equal(offline.bodyShown, true);
    assert.equal(offline.detailEmptyHidden, true);
    await assertClean(page);

    // Recovery: online=true again with a new quote and timestamp; update in place, keep all DOM/focus/crosshair state.
    const recoveredFixture = cloneFixture();
    recoveredFixture.updatedAt = UPDATED_AT + 3000;
    recoveredFixture.lastSuccessAt = UPDATED_AT + 3000;
    recoveredFixture.online = true;
    recoveredFixture.lastError = null;
    recoveredFixture.quotes[0] = { ...recoveredFixture.quotes[0], price: 3620.0, change: 3.96, pct: 0.11 };
    server.ctx.fixture = recoveredFixture;
    await page.waitFor(() => document.querySelector("#market").textContent === "已收盘" && document.querySelector("#detailPrice").textContent === "3620.00" && document.querySelector("#updated").textContent.includes("15:15:40"), { timeoutMs: 8000, label: "recovery after offline snapshot" });
    await page.sleep(120);
    const recovered = await page.evaluate(() => {
      const q = (sel) => document.querySelector(sel);
      const keep = window.__keep;
      const cards = Array.from(document.querySelectorAll("button.card"));
      const line = q("#crosshairLine").getBoundingClientRect();
      const layer = q("#crosshairLayer");
      const price = q("#detailPrice");
      return {
        market: q("#market").textContent, updated: q("#updated").textContent, clock: q("#clock").textContent, announcer: q("#liveAnnouncer").textContent,
        cardsSame: cards.every((c, i) => c === keep.cards[i]),
        cardPrices: cards.map((c) => c.querySelector(".card-price").textContent), cardAria: cards[0].getAttribute("aria-label"),
        detailSame: q("#detail") === keep.detail && !q("#detail").hidden, nameSame: q("#detailName") === keep.detailName, priceSameNode: price === keep.detailPrice,
        headSame: q(".detail-head") === keep.detailHead, statsSame: q("#detailStats") === keep.detailStats, svgSame: q("#detailPlotSvg") === keep.detailSvg, volSame: q("#detailVolSvg") === keep.detailVolSvg, tipSame: q("#crosshairTip") === keep.tip,
        title: q("#detailName").textContent, detailPrice: price.textContent, priceColor: getComputedStyle(price).color, delta: q("#detailDelta").innerText.replace(/\s+/g, " ").trim(),
        stats: Array.from(document.querySelectorAll("#detailStats dd")).map((d) => d.textContent.replace(/\s+/g, "").trim()),
        crosshairVisible: !layer.hidden && layer.classList.contains("visible"), crosshairX: line.x + line.width / 2,
        activeSame: document.activeElement === keep.active, activeId: document.activeElement.id, insideDetail: q("#detail").contains(document.activeElement),
        childCounts: [q("#detailPlotSvg").querySelectorAll(".layer-line path").length, q("#detailPlotSvg").querySelectorAll(".layer-candles .candle").length, q("#detailVolSvg").querySelectorAll(".layer-vol-line rect").length],
        skeletonHidden: cards.every((c) => c.querySelector(".card-skeleton").hidden), bodyShown: cards.every((c) => !c.querySelector(".card-body").hidden),
        detailEmptyHidden: q("#detailEmpty").hidden, modeSub: q("#modeSub").textContent,
      };
    });
    assert.equal(recovered.market, "已收盘");
    assert.equal(recovered.updated, "更新于 15:15:40");
    assert.equal(recovered.clock, "15:15");
    assert.equal(recovered.modeSub, "12/18 · 分时");
    assert.equal(recovered.announcer, "", "polling quote updates must not write the live announcer");
    assert.equal(recovered.cardsSame, true);
    assert.deepEqual(recovered.cardPrices, ["3620.00", "1320.50", "2456.78"]);
    assert.ok(recovered.cardAria.includes("现价 3620.00") && recovered.cardAria.includes("上涨 0.11%"), recovered.cardAria);
    assert.equal(recovered.detailSame, true);
    assert.equal(recovered.nameSame, true);
    assert.equal(recovered.priceSameNode, true);
    assert.equal(recovered.headSame, true);
    assert.equal(recovered.statsSame, true);
    assert.equal(recovered.svgSame, true);
    assert.equal(recovered.volSame, true);
    assert.equal(recovered.tipSame, true);
    assert.equal(recovered.title, "上证");
    assert.equal(recovered.detailPrice, "3620.00");
    assert.equal(recovered.priceColor, "rgb(255, 101, 106)");
    assert.equal(recovered.delta, "▲ +3.96 +0.11%");
    assert.deepEqual(recovered.stats, EXPECTED_BY_CODE.sh000001.stats, "quote stats unchanged; recovery only updates the quote price/pct");
    assert.equal(recovered.crosshairVisible, true, "crosshair survives a recovery poll at the same ratio");
    assert.ok(Math.abs(recovered.crosshairX - before.crosshairX) <= 0.6, "crosshair x must not jump after recovery");
    assert.equal(recovered.activeSame, true, "recovery poll keeps focus on the dialog");
    assert.equal(recovered.insideDetail, true);
    assert.deepEqual(recovered.childCounts, before.childCounts, "SVG layers must not duplicate across polls");
    assert.equal(recovered.skeletonHidden, true);
    assert.equal(recovered.bodyShown, true);
    assert.equal(recovered.detailEmptyHidden, true);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await page.close();
    resetFixture();
  }
});

test("prefers-reduced-motion: no shimmer/pulse/panel animation or hover lift, while data, crosshair and focus rings remain visible", { skip, timeout: 30000 }, async () => {
  resetFixture();
  const page = await browser.newPage({ reducedMotion: true });
  try {
    await page.navigate(server.url(QUERY.line));
    await waitCards(page);
    await page.sleep(120);
    const initial = await page.evaluate(() => {
      const card = document.querySelector('button.card[data-code="sh000001"]');
      const seg = document.querySelector("#topbar button[data-mode]");
      return { matches: matchMedia("(prefers-reduced-motion: reduce)").matches, cardTransitionProperty: getComputedStyle(card).transitionProperty, cardTransitionDuration: getComputedStyle(card).transitionDuration, segTransitionProperty: getComputedStyle(seg).transitionProperty, segAnimationName: getComputedStyle(seg).animationName };
    });
    assert.equal(initial.matches, true, "emulated reduce media query must be active");
    assert.equal(initial.cardTransitionProperty, "none");
    assert.equal(initial.cardTransitionDuration, "0s");
    assert.equal(initial.segTransitionProperty, "none");
    const cardRect = await page.rect('button.card[data-code="sh000001"]');
    await page.moveMouse(3, 3);
    await page.sleep(80);
    await page.moveMouse(cardRect.x + cardRect.w / 2, cardRect.y + cardRect.h / 2);
    await page.sleep(240);
    const hoverTransform = await page.evaluate(() => getComputedStyle(document.querySelector('button.card[data-code="sh000001"]')).transform);
    assert.ok(hoverTransform === "none" || /^matrix\(1, 0, 0, 1, 0, 0\)$/.test(hoverTransform), "card hover must not translate in reduced motion, got " + hoverTransform);
    await page.click(cardRect.x + cardRect.w / 2, cardRect.y + cardRect.h / 2);
    await waitDetail(page, "上证");
    await page.sleep(40);
    const detail = await page.evaluate(() => {
      const q = (sel) => document.querySelector(sel);
      const s = getComputedStyle(q("#detail"));
      return { animationName: s.animationName, animationDuration: s.animationDuration, transitionProperty: s.transitionProperty, opacity: s.opacity, price: q("#detailPrice").textContent, title: q("#detailName").textContent, stats: q("#detailStats").querySelectorAll(".stat").length, lines: q("#detailPlotSvg").querySelectorAll(".layer-line path").length };
    });
    assert.equal(detail.animationName, "none");
    assert.equal(detail.animationDuration, "0s");
    assert.equal(detail.transitionProperty, "none");
    assert.equal(detail.opacity, "1");
    assert.equal(detail.price, "3619.74");
    assert.equal(detail.title, "上证");
    assert.equal(detail.stats, 8);
    assert.equal(detail.lines, 2);
    await page.press("Tab");
    const focus = await page.evaluate(() => {
      const active = document.activeElement;
      const s = getComputedStyle(active);
      return { id: active.id, outlineStyle: s.outlineStyle, outlineWidth: s.outlineWidth, outlineColor: s.outlineColor, outlineOffset: s.outlineOffset };
    });
    assert.equal(focus.id, "detailPrev");
    assert.equal(focus.outlineStyle, "solid");
    assert.equal(focus.outlineWidth, "2px");
    assert.equal(focus.outlineColor, "rgb(242, 246, 255)");
    assert.equal(focus.outlineOffset, "2px");
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await page.close();
  }

  // Skeleton shimmer is disabled under reduced motion too.
  resetFixture();
  server.ctx.fixture = cloneFixture();
  server.ctx.delayMs = 700;
  const skeletonPage = await browser.newPage({ reducedMotion: true });
  try {
    await skeletonPage.navigate(server.url(QUERY.line));
    await skeletonPage.waitFor(() => document.querySelectorAll("button.card").length === 3 && document.querySelector("#market").textContent === "加载中", { timeoutMs: 1200, label: "reduced-motion skeleton" });
    const skeleton = await skeletonPage.evaluate(() => {
      const sk = document.querySelector(".sk");
      const cs = getComputedStyle(sk);
      return { matches: matchMedia("(prefers-reduced-motion: reduce)").matches, animationName: cs.animationName, animationDuration: cs.animationDuration, transitionProperty: cs.transitionProperty, text: document.querySelector("#marketText").textContent };
    });
    assert.equal(skeleton.matches, true);
    assert.equal(skeleton.animationName, "none");
    assert.equal(skeleton.animationDuration, "0s");
    assert.equal(skeleton.text, "加载中");
    await waitCards(skeletonPage, { timeoutMs: 5000 });
    await assertClean(skeletonPage);
  } finally {
    server.ctx.delayMs = 0;
    await skeletonPage.close();
  }
});
