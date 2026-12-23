// v3 headless acceptance: live polling in place, offline retention/recovery, first-load failure, reduced motion, stale snapshots.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { findChrome, launchBrowser, sleep } from "./support/chrome.mjs";
import { startFixtureServer } from "./support-v3/server.mjs";
import { makeFixture, makeSnapshot, EXPECTED_BY_CODE, UPDATED_AT } from "./support-v3/fixture.mjs";
import { waitReady, assertClean, assertLocalRequestsOnly, assertNoPageOverflow, rowOrder, rowData, liveText, toastInfo, waitPutCount } from "./support-v3/ui.mjs";

const chromePath = findChrome();
const skip = chromePath ? false : "未找到本机 Chrome/Chromium（可用 ATOLL_CHROME 指定）；跳过 headless 验收";
let browser = null;
before(async () => { if (!skip) browser = await launchBrowser({ executable: chromePath }); });
after(async () => { if (browser) await browser.close(); });

async function openApp({ fixture = makeFixture(), query = "", reducedMotion = false, beforeNavigate = null } = {}) {
  const server = await startFixtureServer({ fixture });
  if (beforeNavigate) beforeNavigate(server);
  const page = await browser.newPage({ width: 638, height: 360, dpr: 2, timezoneId: "Asia/Shanghai", reducedMotion });
  try {
    await page.navigate(server.url(query));
    return { server, page };
  } catch (error) {
    await page.close().catch(() => {});
    await server.close();
    throw error;
  }
}
async function closeApp({ server, page }) {
  await page.close().catch(() => {});
  await server.close();
}
async function triggerPoll(page) {
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await sleep(40);
}

test("live polling: new quotes update rows/focus/detail in place without rebuilding nodes, aria-busy stays false and quotes are not announced", { skip, timeout: 45000 }, async () => {
  const app = await openApp({ fixture: makeSnapshot({ phase: "交易中" }) });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await sleep(120);
    const before = await page.evaluate(() => {
      window.__rowRefs = Array.from(document.querySelectorAll("#watchRows .row"));
      window.__pickRefs = Array.from(document.querySelectorAll("#watchRows .row .row-pick"));
      window.__focusRef = document.querySelector("#focused");
      window.__priceRef = document.querySelector("#focusedPrice");
      window.__plotRef = document.querySelector("#focusPlotSvg");
      window.__chartRef = document.querySelector("#focusChart");
      return {
        prices: Array.from(document.querySelectorAll("#watchRows .row .price")).map((el) => el.textContent.trim()),
        live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
        updated: document.querySelector("#updated").textContent.trim(),
        market: document.querySelector("#marketText").textContent.trim(),
        connection: document.body.dataset.connection,
      };
    });
    assert.equal(before.market, "交易中");
    assert.equal(before.connection, "online");
    assert.equal(before.updated, "更新于 15:15:37");

    const nextAt = UPDATED_AT + 3000;
    server.ctx.snapshot = makeSnapshot({
      phase: "交易中",
      updatedAt: nextAt,
      lastSuccessAt: nextAt,
      quoteOverrides: {
        sh000001: { price: 3625.00, pct: 0.30, change: 8.96 },
        sh000688: { price: 1333.33, pct: -0.50, change: -6.67 },
      },
    });
    await triggerPoll(page);
    await page.waitFor(() => document.querySelector("#focusedPrice").textContent.trim() === "3625.00", { label: "focus price updated in place" });
    assert.equal(await page.evaluate(() => document.querySelector("#updated").textContent.trim()), "更新于 15:15:40");

    const after = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("#watchRows .row"));
      return {
        rowsSame: rows.length === window.__rowRefs.length && rows.every((row, index) => row === window.__rowRefs[index]),
        picksSame: rows.every((row, index) => row.querySelector(".row-pick") === window.__pickRefs[index]),
        focusSame: document.querySelector("#focused") === window.__focusRef,
        priceSame: document.querySelector("#focusedPrice") === window.__priceRef,
        chartSame: document.querySelector("#focusChart") === window.__chartRef,
        plotSame: document.querySelector("#focusPlotSvg") === window.__plotRef,
        rowPrices: rows.map((row) => row.querySelector(".price").textContent.trim()),
        rowPct: rows.map((row) => row.querySelector(".pct").textContent.replace(/\s+/g, "")),
        rowPriceColors: rows.map((row) => getComputedStyle(row.querySelector(".price")).color),
        rowPctColors: rows.map((row) => getComputedStyle(row.querySelector(".pct")).color),
        focusedPrice: document.querySelector("#focusedPrice").textContent.trim(),
        focusedChange: document.querySelector("#focusedChange").textContent.replace(/\s+/g, ""),
        focusedPct: document.querySelector("#focusedPct").textContent.trim(),
        focusedColor: getComputedStyle(document.querySelector("#focusedPrice")).color,
        stats: Array.from(document.querySelectorAll("#focusStats dd")).map((el) => el.textContent.trim().replace(/\s+/g, "")),
        live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
        watchlistBusy: document.querySelector("#watchlist").getAttribute("aria-busy"),
        focusBusy: document.querySelector("#focusPane").getAttribute("aria-busy"),
        market: document.querySelector("#marketText").textContent.trim(),
        selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      };
    });
    assert.equal(after.rowsSame, true, ".row nodes must be reused across polls");
    assert.equal(after.picksSame, true);
    assert.equal(after.focusSame, true, "#focused must not be rebuilt");
    assert.equal(after.priceSame, true, "#focusedPrice node identity retained");
    assert.equal(after.chartSame, true);
    assert.equal(after.plotSame, true);
    assert.deepEqual(after.rowPrices, ["3625.00", "1333.33", "2456.78"]);
    assert.deepEqual(after.rowPct, ["▲+0.30%", "▼-0.50%", "—0.00%"]);
    assert.deepEqual(after.rowPriceColors, [EXPECTED_BY_CODE.sh000001.color, EXPECTED_BY_CODE.sh000688.color, EXPECTED_BY_CODE.sz399006.color]);
    assert.deepEqual(after.rowPctColors, after.rowPriceColors);
    assert.equal(after.focusedPrice, "3625.00");
    assert.equal(after.focusedChange, "▲+8.96");
    assert.equal(after.focusedPct, "+0.30%");
    assert.equal(after.focusedColor, EXPECTED_BY_CODE.sh000001.color);
    assert.equal(after.stats[0], "3612.00", "unchanged stat values stay intact");
    assert.equal(after.live, before.live, "price polls must not re-announce quotes");
    assert.equal(after.watchlistBusy, "false", "aria-busy is not set during polling");
    assert.equal(after.focusBusy, "false");
    assert.equal(after.selected, "sh000001");

    // Detail open during the next poll: node identity and focus stay, text updates in place.
    await page.clickSelector("#openDetail");
    await page.waitFor(() => document.querySelector("#detail").hidden === false && document.querySelector("#detailName").textContent.trim() === "上证指数", { label: "detail open" });
    const detailRef = await page.evaluate(() => {
      window.__detailRef = document.querySelector("#detail");
      window.__detailPriceRef = document.querySelector("#detailPrice");
      return { price: document.querySelector("#detailPrice").textContent.trim(), focusId: document.activeElement.id };
    });
    assert.equal(detailRef.price, "3625.00");
    assert.equal(detailRef.focusId, "detail");
    const thirdAt = nextAt + 3000;
    server.ctx.snapshot = makeSnapshot({
      phase: "交易中",
      updatedAt: thirdAt,
      lastSuccessAt: thirdAt,
      quoteOverrides: { sh000001: { price: 3630.00, pct: 0.39, change: 13.96 } },
    });
    await triggerPoll(page);
    await page.waitFor(() => document.querySelector("#detailPrice").textContent.trim() === "3630.00", { label: "detail price updates live" });
    const detailAfter = await page.evaluate(() => ({
      sameDetail: document.querySelector("#detail") === window.__detailRef,
      samePrice: document.querySelector("#detailPrice") === window.__detailPriceRef,
      detailHidden: document.querySelector("#detail").hidden,
      focusId: document.activeElement.id,
      detailPct: document.querySelector("#detailPct").textContent.trim(),
      detailDelta: document.querySelector("#detailDelta").textContent.replace(/\s+/g, ""),
      listPrice: document.querySelector('#watchRows .row[data-code="sh000001"] .price').textContent.trim(),
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
    }));
    assert.equal(detailAfter.sameDetail, true, "#detail stays the same node");
    assert.equal(detailAfter.samePrice, true, "#detailPrice stays the same node");
    assert.equal(detailAfter.detailHidden, false);
    assert.equal(detailAfter.focusId, "detail");
    assert.equal(detailAfter.detailPct, "+0.39%");
    assert.equal(detailAfter.detailDelta, "▲+13.96");
    assert.equal(detailAfter.listPrice, "3630.00");
    assert.equal(detailAfter.live, before.live, "live poll while detail is open does not announce");
    await assertNoPageOverflow(page, 638, 360, 2);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("offline retention & recovery: online:false and HTTP 503 keep rows/prices/focus, pill shows 离线, recovery updates in place and announces once", { skip, timeout: 45000 }, async () => {
  const original = makeSnapshot({ phase: "交易中" });
  const app = await openApp({ fixture: original });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await sleep(120);
    const baseline = await page.evaluate(() => {
      window.__rowRefs = Array.from(document.querySelectorAll("#watchRows .row"));
      window.__priceRef = document.querySelector("#focusedPrice");
      window.__plotRef = document.querySelector("#focusPlotSvg");
      return {
        prices: Array.from(document.querySelectorAll("#watchRows .row .price")).map((el) => el.textContent.trim()),
        focusPrice: document.querySelector("#focusedPrice").textContent.trim(),
        updated: document.querySelector("#updated").textContent.trim(),
        live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      };
    });

    // 1) 200 but online:false with a different price: must keep last good data, no overwrite.
    server.ctx.snapshot = makeSnapshot({
      phase: "交易中",
      online: false,
      lastError: "行情接口 HTTP 502",
      quoteOverrides: { sh000001: { price: 9999.99, pct: 99.99 } },
    });
    await triggerPoll(page);
    await page.waitFor(() => document.querySelector("#marketText").textContent.trim() === "离线", { label: "offline pill" });
    const offline1 = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      rowsSame: Array.from(document.querySelectorAll("#watchRows .row")).every((row, index) => row === window.__rowRefs[index]),
      prices: Array.from(document.querySelectorAll("#watchRows .row .price")).map((el) => el.textContent.trim()),
      focusPrice: document.querySelector("#focusedPrice").textContent.trim(),
      samePriceNode: document.querySelector("#focusedPrice") === window.__priceRef,
      samePlot: document.querySelector("#focusPlotSvg") === window.__plotRef,
      updated: document.querySelector("#updated").textContent.trim(),
      market: document.querySelector("#marketText").textContent.trim(),
      clock: document.querySelector("#clock").textContent.trim(),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      connection: document.body.dataset.connection,
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      detailHidden: document.querySelector("#detail").hidden,
    }));
    assert.deepEqual(offline1.rows, ["sh000001", "sh000688", "sz399006"]);
    assert.equal(offline1.rowsSame, true, "offline must not rebuild rows");
    assert.deepEqual(offline1.prices, baseline.prices, "online:false payload never overwrites last good prices");
    assert.equal(offline1.focusPrice, baseline.focusPrice);
    assert.equal(offline1.samePriceNode, true);
    assert.equal(offline1.samePlot, true, "last good chart is retained");
    assert.equal(offline1.market, "离线");
    assert.equal(offline1.connection, "offline");
    assert.match(offline1.updated, /^连接中断 · 显示 15:15:37 数据$/);
    assert.match(offline1.clock, /^\d{2}:\d{2}$/);
    assert.equal(offline1.selected, "sh000001");
    assert.equal(offline1.live, baseline.live, "going offline is not announced as a selection");

    // 2) Network/503 failure after data: still retained, footer switches to retrying copy (no stale timestamp loss).
    server.ctx.dataMode = "error";
    server.ctx.dataStatus = 503;
    await triggerPoll(page);
    await sleep(120);
    const offline2 = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      rowsSame: Array.from(document.querySelectorAll("#watchRows .row")).every((row, index) => row === window.__rowRefs[index]),
      prices: Array.from(document.querySelectorAll("#watchRows .row .price")).map((el) => el.textContent.trim()),
      focusPrice: document.querySelector("#focusedPrice").textContent.trim(),
      market: document.querySelector("#marketText").textContent.trim(),
      updated: document.querySelector("#updated").textContent.trim(),
      watchlistBusy: document.querySelector("#watchlist").getAttribute("aria-busy"),
      skeletonHidden: document.querySelector("#watchSkeleton").hidden,
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
    }));
    assert.deepEqual(offline2.rows, ["sh000001", "sh000688", "sz399006"]);
    assert.equal(offline2.rowsSame, true);
    assert.deepEqual(offline2.prices, baseline.prices);
    assert.equal(offline2.focusPrice, baseline.focusPrice);
    assert.equal(offline2.market, "离线");
    assert.match(offline2.updated, /^连接中断 · 显示 15:15:37 数据$/);
    assert.equal(offline2.watchlistBusy, "false", "offline must not revert to the loading skeleton");
    assert.equal(offline2.skeletonHidden, true);
    assert.equal(offline2.live, baseline.live, "lockstep failures do not spam the live region");

    // 3) Recovery: data returns online; prices update in place and recovery is announced once.
    server.ctx.dataMode = "ok";
    const recoveryAt = UPDATED_AT + 6000;
    server.ctx.snapshot = makeSnapshot({
      phase: "交易中",
      updatedAt: recoveryAt,
      lastSuccessAt: recoveryAt,
      quoteOverrides: { sh000001: { price: 3622.00, pct: 0.16, change: 5.96 } },
    });
    await triggerPoll(page);
    await page.waitFor(() => document.querySelector("#marketText").textContent.trim() === "交易中" && document.querySelector("#focusedPrice").textContent.trim() === "3622.00", { label: "recovered online" });
    await sleep(80);
    const online = await page.evaluate(() => ({
      market: document.querySelector("#marketText").textContent.trim(),
      updated: document.querySelector("#updated").textContent.trim(),
      price: document.querySelector("#focusedPrice").textContent.trim(),
      rowsSame: Array.from(document.querySelectorAll("#watchRows .row")).every((row, index) => row === window.__rowRefs[index]),
      samePriceNode: document.querySelector("#focusedPrice") === window.__priceRef,
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      connection: document.body.dataset.connection,
    }));
    assert.equal(online.market, "交易中");
    assert.equal(online.updated, "更新于 15:15:43");
    assert.equal(online.price, "3622.00");
    assert.equal(online.rowsSame, true, "recovery updates in place, no row rebuild");
    assert.equal(online.samePriceNode, true);
    assert.equal(online.connection, "online");
    assert.ok(online.live.includes("恢复"), "recovery is announced: " + online.live);
    // Another poll with the same online data must not re-announce recovery.
    await triggerPoll(page);
    await sleep(120);
    const liveAfter = await page.evaluate(() => (document.querySelector("#liveAnnouncer").textContent || "").trim());
    assert.equal(liveAfter, online.live, "recovery announcement happens once, not on every poll");
    await assertLocalRequestsOnly(page, server);
    await assertClean(page, { onlyNetworkLog: true });
  } finally {
    await closeApp(app);
  }
});

test("first-load failure: skeleton becomes 暂时无法获取行情 + 正在重试…, pill 离线; retry recovers automatically into the normal table", { skip, timeout: 45000 }, async () => {
  const app = await openApp({ fixture: makeSnapshot({ phase: "交易中" }), beforeNavigate(server) { server.ctx.dataMode = "error"; server.ctx.dataStatus = 503; } });
  const { page, server } = app;
  try {
    await page.waitFor(() => document.querySelector("#marketText").textContent.trim() === "离线" && document.querySelector("#watchOffline") && document.querySelector("#watchOffline").hidden === false, { label: "first-load offline state" });
    const failed = await page.evaluate(() => ({
      rows: document.querySelectorAll("#watchRows .row").length,
      skeletonHidden: document.querySelector("#watchSkeleton").hidden,
      watchlistBusy: document.querySelector("#watchlist").getAttribute("aria-busy"),
      watchOfflineHidden: document.querySelector("#watchOffline").hidden,
      watchOfflineText: document.querySelector("#watchOffline").textContent.replace(/\s+/g, " ").trim(),
      watchEmptyHidden: document.querySelector("#watchEmpty").hidden,
      addRowHidden: document.querySelector("#addRowBtn").hidden,
      focusSkeletonHidden: document.querySelector("#focusSkeleton").hidden,
      focusEmptyHidden: document.querySelector("#focusEmpty").hidden,
      focusEmptyText: document.querySelector("#focusEmpty").textContent.replace(/\s+/g, " ").trim(),
      focusedHidden: document.querySelector("#focused").hidden,
      market: document.querySelector("#marketText").textContent.trim(),
      updated: document.querySelector("#updated").textContent.trim(),
      countSub: document.querySelector("#countSub").textContent.trim(),
      editDisabled: document.querySelector("#editBtn").disabled,
      connection: document.body.dataset.connection,
      focusDir: document.querySelector("#focusPane").dataset.dir,
    }));
    assert.equal(failed.rows, 0);
    assert.equal(failed.skeletonHidden, true, "skeleton is replaced after first failure");
    assert.equal(failed.watchlistBusy, "false");
    assert.equal(failed.watchOfflineHidden, false);
    assert.ok(failed.watchOfflineText.includes("暂时无法获取行情") && failed.watchOfflineText.includes("正在重试…"), "watch offline copy: " + failed.watchOfflineText);
    assert.equal(failed.watchEmptyHidden, true, "failure is not the empty-list state");
    assert.equal(failed.addRowHidden, true);
    assert.equal(failed.focusSkeletonHidden, true);
    assert.equal(failed.focusEmptyHidden, false);
    assert.ok(failed.focusEmptyText.includes("暂时无法获取行情") && failed.focusEmptyText.includes("正在重试…"), "focus offline copy: " + failed.focusEmptyText);
    assert.equal(failed.focusedHidden, true);
    assert.equal(failed.market, "离线");
    assert.equal(failed.updated, "连接中断 · 正在重试");
    assert.match(failed.countSub, /^自选 (?:0|--)\/30$/);
    assert.equal(failed.editDisabled, true);
    assert.equal(failed.connection, "offline");
    assert.equal(failed.focusDir, "empty");
    assert.equal(await page.evaluate(() => document.querySelector("#detail").hidden), true);

    // Server recovers; the next poll (simulated by a visibilitychange tick) restores the full table.
    server.ctx.dataMode = "ok";
    server.ctx.snapshot = makeSnapshot({ phase: "已收盘" });
    await triggerPoll(page);
    await waitReady(page, { rows: 3 });
    const recovered = await page.evaluate(() => ({
      watchOfflineHidden: document.querySelector("#watchOffline").hidden,
      skeletonHidden: document.querySelector("#watchSkeleton").hidden,
      focusEmptyHidden: document.querySelector("#focusEmpty").hidden,
      focusSkeletonHidden: document.querySelector("#focusSkeleton").hidden,
      focusedHidden: document.querySelector("#focused").hidden,
      countSub: document.querySelector("#countSub").textContent.trim(),
      editDisabled: document.querySelector("#editBtn").disabled,
      addRowHidden: document.querySelector("#addRowBtn").hidden,
      updated: document.querySelector("#updated").textContent.trim(),
      market: document.querySelector("#marketText").textContent.trim(),
      connection: document.body.dataset.connection,
      prices: Array.from(document.querySelectorAll("#watchRows .row .price")).map((el) => el.textContent.trim()),
    }));
    assert.equal(recovered.watchOfflineHidden, true);
    assert.equal(recovered.skeletonHidden, true);
    assert.equal(recovered.focusEmptyHidden, true);
    assert.equal(recovered.focusSkeletonHidden, true);
    assert.equal(recovered.focusedHidden, false);
    assert.equal(recovered.countSub, "自选 3/30");
    assert.equal(recovered.editDisabled, false);
    assert.equal(recovered.addRowHidden, false);
    assert.equal(recovered.updated, "更新于 15:15:37");
    assert.equal(recovered.market, "已收盘");
    assert.equal(recovered.connection, "online");
    assert.deepEqual(recovered.prices, ["3619.74", "1320.50", "2456.78"]);
    await assertNoPageOverflow(page, 638, 360, 2);
    await assertLocalRequestsOnly(page, server);
    await assertClean(page, { onlyNetworkLog: true });
  } finally {
    await closeApp(app);
  }
});

test("prefers-reduced-motion: shimmer/pulse/overlays are instant while search add, detail and keyboard reorder still work", { skip, timeout: 45000 }, async () => {
  const app = await openApp({ fixture: makeSnapshot({ phase: "交易中" }), reducedMotion: true });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    const motion = await page.evaluate(() => {
      const cs = (sel) => getComputedStyle(document.querySelector(sel));
      return {
        skAnimation: cs("#watchSkeleton .sk").animationName,
        skDuration: cs("#watchSkeleton .sk").animationDuration,
        searchAnimation: cs("#searchOverlay").animationName,
        detailAnimation: cs("#detail").animationName,
        rowTransition: cs("#watchRows .row-pick").transitionDuration,
        buttonTransition: cs("#addBtn").transitionDuration,
        pulseAnimation: cs("#market i").animationName,
      };
    });
    assert.equal(motion.skAnimation, "none", "skeleton shimmer is stopped under reduced motion");
    assert.equal(motion.searchAnimation, "none", "search overlay entrance is instant");
    assert.equal(motion.detailAnimation, "none", "detail overlay entrance is instant");
    const maxSeconds = (value) => Math.max(...String(value).split(",").map((part) => parseFloat(part) || 0));
    assert.ok(maxSeconds(motion.rowTransition) < 0.01, "row transitions are effectively disabled: " + motion.rowTransition);
    assert.ok(maxSeconds(motion.buttonTransition) < 0.01, "button transitions are effectively disabled: " + motion.buttonTransition);
    assert.equal(motion.pulseAnimation, "none", "status dot pulse is stopped under reduced motion");

    // Searching + adding still works and skips animations; the new row keeps its static highlight class only briefly.
    await page.clickSelector("#addBtn");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden === false, { label: "search open (reduced motion)" });
    const overlayAnim = await page.evaluate(() => getComputedStyle(document.querySelector("#searchOverlay")).animationName);
    assert.equal(overlayAnim, "none");
    await page.typeText("gzmt");
    await page.waitFor(() => document.querySelectorAll("#searchResults .search-row").length === 1, { label: "search result (reduced motion)" });
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4 && document.querySelector("#searchOverlay").hidden, { label: "added row (reduced motion)" });
    await page.waitFor(() => document.querySelector("#focusedPrice").textContent.trim() === "1688.00", { label: "quote ready (reduced motion)" });
    await waitPutCount(server, 1);
    assert.deepEqual(await rowOrder(page), ["sh000001", "sh000688", "sz399006", "sh600519"]);
    assert.equal(await page.evaluate(() => document.querySelector("#focused").dataset.code), "sh600519");
    assert.equal(await page.evaluate(() => document.body.classList.contains("is-dragging")), false);

    // Detail opens without animation and still cycles.
    await page.press("Enter");
    await page.waitFor(() => document.querySelector("#detail").hidden === false && document.querySelector("#detailName").textContent.trim() === "贵州茅台", { label: "detail open (reduced motion)" });
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#detail")).animationName), "none");
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#detail").hidden, { label: "detail closed (reduced motion)" });

    // Edit mode keyboard lift/move/drop works without animations and persists.
    await page.press("e");
    await page.waitFor(() => document.body.classList.contains("is-editing"), { label: "editing (reduced motion)" });
    const activeOnEnterEdit = await page.evaluate(() => ({ className: document.activeElement?.className ?? "", code: document.activeElement?.closest?.(".row")?.dataset.code ?? null }));
    assert.match(activeOnEnterEdit.className, /drag-handle/);
    assert.equal(activeOnEnterEdit.code, "sh600519");
    await page.press(" ");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row.is-lifted").length === 1, { label: "lifted (reduced motion)" });
    await page.press("ArrowUp");
    await page.waitFor(() => JSON.stringify(Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code)) === JSON.stringify(["sh000001", "sh000688", "sh600519", "sz399006"]), { label: "moved up (reduced motion)" });
    await page.press(" ");
    await waitPutCount(server, 2);
    await page.waitFor(() => document.querySelectorAll("#watchRows .row.is-lifted").length === 0, { label: "dropped (reduced motion)" });
    assert.deepEqual(server.ctx.puts[1].items.map((item) => item.code), ["sh000001", "sh000688", "sh600519", "sz399006"]);
    await page.waitFor(() => { const text = document.querySelector("#liveAnnouncer").textContent || ""; return text.includes("已放下") || text.includes("贵州茅台"); }, { timeoutMs: 1500, label: "drop announcement" });
    const live = await liveText(page);
    assert.ok(live.includes("已放下") || live.includes("贵州茅台"), "drop announcement present: " + live);
    await assertNoPageOverflow(page, 638, 360, 2);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("stale snapshot protection: an old /data response that lands after an optimistic add + PUT must not swallow the new row", { skip, timeout: 45000 }, async () => {
  const app = await openApp({ fixture: makeSnapshot({ phase: "交易中" }) });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await page.clickSelector("#addBtn");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden === false, { label: "search open" });
    await page.typeText("gzmt");
    await page.waitFor(() => document.querySelectorAll("#searchResults .search-row").length === 1, { label: "search result ready" });
    const oldSnapshot = JSON.parse(JSON.stringify(server.ctx.snapshot));
    const requestsBefore = server.ctx.dataRequests;
    server.ctx.dataQueue.push({ snapshot: oldSnapshot, delayMs: 700 });
    await triggerPoll(page);
    const waitStarted = Date.now();
    while (server.ctx.dataRequests < requestsBefore + 1) {
      if (Date.now() - waitStarted > 2000) throw new Error("old /data request was never issued");
      await sleep(15);
    }
    // Add the stock while the stale GET is pending; PUT succeeds first and bumps the client epoch.
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4 && document.querySelector("#searchOverlay").hidden, { label: "optimistic row added" });
    await waitPutCount(server, 1);
    assert.deepEqual(server.ctx.puts[0].items.map((item) => item.code), ["sh000001", "sh000688", "sz399006", "sh600519"]);
    // Give the stale /data response time to arrive and be discarded.
    await sleep(900);
    const after = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      focused: document.querySelector("#focused").dataset.code,
      focusedName: document.querySelector("#focusedName").textContent.trim(),
      focusedPrice: document.querySelector("#focusedPrice").textContent.trim(),
      countSub: document.querySelector("#countSub").textContent.trim(),
    }));
    assert.deepEqual(after.rows, ["sh000001", "sh000688", "sz399006", "sh600519"], "stale snapshot must not remove the new row");
    assert.equal(after.selected, "sh600519");
    assert.equal(after.focused, "sh600519");
    assert.equal(after.focusedName, "贵州茅台");
    assert.equal(after.focusedPrice, "1688.00");
    assert.equal(after.countSub, "自选 4/30");
    // A fresh poll with the latest server snapshot (4 items) keeps everything stable.
    await triggerPoll(page);
    await sleep(150);
    assert.deepEqual(await rowOrder(page), ["sh000001", "sh000688", "sz399006", "sh600519"]);
    assert.equal(server.ctx.puts.length, 1, "only one PUT was sent for the add");
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});
