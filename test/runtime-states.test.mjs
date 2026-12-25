// v3 headless acceptance: loading skeleton, empty watchlist, missing quote/chart states (F.5).
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { findChrome, launchBrowser, sleep } from "./support/chrome.mjs";
import { startFixtureServer } from "./support-v3/server.mjs";
import { makeSnapshot, makeFixture, DEFAULT_ITEMS, itemFor, EXPECTED_BY_CODE, UPDATED_AT } from "./support-v3/fixture.mjs";
import { waitReady, waitRows, waitDetail, assertClean, assertLocalRequestsOnly, assertNoPageOverflow, rowData, activeInfo, toastInfo, liveText } from "./support-v3/ui.mjs";

const chromePath = findChrome();
const skip = chromePath ? false : "未找到本机 Chrome/Chromium（可用 ATOLL_CHROME 指定）；跳过 headless 验收";
let browser = null;
before(async () => { if (!skip) browser = await launchBrowser({ executable: chromePath }); });
after(async () => { if (browser) await browser.close(); });

async function openApp({ fixture = makeFixture(), query = "", delayMs = 0 } = {}) {
  const server = await startFixtureServer({ fixture, delayMs });
  const page = await browser.newPage({ width: 638, height: 360, dpr: 2, timezoneId: "Asia/Shanghai" });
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

test("loading state: skeleton fills final geometry with aria-busy, then first payload swaps in without layout shift", { skip, timeout: 45000 }, async () => {
  const app = await openApp({ delayMs: 700 });
  const { page, server } = app;
  try {
    await page.waitFor(() => !document.querySelector("#watchSkeleton").hidden && document.querySelector("#watchSkeleton").hidden === false && !document.querySelector("#focusSkeleton").hidden, { timeoutMs: 650, label: "loading skeleton visible" });
    const loading = await page.evaluate(() => {
      const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
      const skRows = Array.from(document.querySelectorAll("#watchSkeleton .sk-row")).map((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
      return {
        watchSkeletonHidden: document.querySelector("#watchSkeleton").hidden,
        focusSkeletonHidden: document.querySelector("#focusSkeleton").hidden,
        watchlistBusy: document.querySelector("#watchlist").getAttribute("aria-busy"),
        focusBusy: document.querySelector("#focusPane").getAttribute("aria-busy"),
        focusEmptyBusy: document.querySelector("#focusEmpty").getAttribute("aria-busy"),
        rows: document.querySelectorAll("#watchRows .row").length,
        skRows,
        fskChart: rect(".fsk-chart"), fskStats: rect(".fsk-stats"),
        focusedHidden: document.querySelector("#focused").hidden,
        focusEmptyHidden: document.querySelector("#focusEmpty").hidden,
        watchlist: rect("#watchlist"), watchPane: rect("#watchPane"), focusPane: rect("#focusPane"), listHead: rect(".list-head"),
        marketText: document.querySelector("#marketText").textContent.trim(),
        clock: document.querySelector("#clock").textContent.trim(),
        updated: document.querySelector("#updated").textContent.trim(),
        countSub: document.querySelector("#countSub").textContent.trim(),
        editDisabled: document.querySelector("#editBtn").disabled,
        addRowHidden: document.querySelector("#addRowBtn").hidden,
        addBtnDisabled: document.querySelector("#addBtn").disabled,
        shimmerAnimation: getComputedStyle(document.querySelector("#watchSkeleton .sk")).animationName,
      };
    });
    assert.equal(loading.watchSkeletonHidden, false);
    assert.equal(loading.focusSkeletonHidden, false);
    assert.equal(loading.watchlistBusy, "true");
    assert.equal(loading.focusBusy, "true");
    assert.equal(loading.focusEmptyBusy, "true");
    assert.equal(loading.rows, 0, "skeleton rows are not .row elements");
    assert.equal(loading.skRows.length, 4, "watch skeleton has 4 rows");
    // Skeleton uses the same fluid track widths as the loaded list (no fixed 236/344/102 boxes).
    assert.ok(Math.abs(loading.watchlist.x - loading.watchPane.x) <= 0.75 && Math.abs(loading.watchlist.w - loading.watchPane.w) <= 0.75, "fluid watchlist fills the pane width: " + JSON.stringify({ watchlist: loading.watchlist, watchPane: loading.watchPane }));
    assert.ok(loading.listHead && Math.abs(loading.watchlist.y - (loading.listHead.y + loading.listHead.h)) <= 0.75, "watchlist starts below the list head");
    loading.skRows.forEach((row, index) => {
      assert.ok(Math.abs(row.h - 46) <= 0.6, "skeleton row height 46, got " + row.h);
      assert.ok(Math.abs(row.y - (loading.watchlist.y + 46 * index)) <= 0.75, "skeleton row " + index + " at final row y, got " + row.y);
      assert.ok(Math.abs(row.w - loading.watchlist.w) <= 0.75, "skeleton row spans the fluid list width, got " + row.w + " vs " + loading.watchlist.w);
    });
    assert.equal(loading.focusedHidden, true, "#focused stays hidden while loading");
    assert.equal(loading.focusEmptyHidden, true);
    assert.ok(loading.fskChart && loading.fskChart.w > 0 && loading.fskChart.h > 0, "focus skeleton chart has measured size: " + JSON.stringify(loading.fskChart));
    assert.ok(loading.fskChart.w >= loading.focusPane.w - 40 && loading.fskChart.w <= loading.focusPane.w, "focus skeleton chart tracks the fluid pane width: " + JSON.stringify({ chart: loading.fskChart, pane: loading.focusPane }));
    assert.ok(loading.fskChart.x >= loading.focusPane.x && loading.fskChart.x + loading.fskChart.w <= loading.focusPane.x + loading.focusPane.w + 0.75, "focus skeleton chart stays inside the pane");
    assert.ok(loading.watchlist.h > 0 && loading.watchlist.w > 0, "watchlist skeleton has fluid size");
    assert.equal(loading.marketText, "加载中");
    assert.equal(loading.clock, "--:--");
    assert.equal(loading.updated, "等待数据");
    assert.equal(loading.countSub, "自选 --/30");
    assert.equal(loading.editDisabled, true);
    assert.equal(loading.addRowHidden, true);
    assert.notEqual(loading.shimmerAnimation, "none", "skeleton shimmer is running");

    await waitReady(page, { rows: 3, timeoutMs: 5000 });
    const loaded = await page.evaluate(() => {
      const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
      return {
        watchSkeletonHidden: document.querySelector("#watchSkeleton").hidden,
        focusSkeletonHidden: document.querySelector("#focusSkeleton").hidden,
        watchlistBusy: document.querySelector("#watchlist").getAttribute("aria-busy"),
        focusBusy: document.querySelector("#focusPane").getAttribute("aria-busy"),
        focusEmptyBusy: document.querySelector("#focusEmpty").getAttribute("aria-busy"),
        rows: Array.from(document.querySelectorAll("#watchRows .row")).map((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }),
        watchlist: rect("#watchlist"), watchPane: rect("#watchPane"), focusPane: rect("#focusPane"),
        marketText: document.querySelector("#marketText").textContent.trim(),
        countSub: document.querySelector("#countSub").textContent.trim(),
        editDisabled: document.querySelector("#editBtn").disabled,
        addRowHidden: document.querySelector("#addRowBtn").hidden,
        updated: document.querySelector("#updated").textContent.trim(),
      };
    });
    assert.equal(loaded.watchSkeletonHidden, true);
    assert.equal(loaded.focusSkeletonHidden, true);
    assert.equal(loaded.watchlistBusy, "false");
    assert.equal(loaded.focusBusy, "false");
    assert.equal(loaded.focusEmptyBusy, "false");
    assert.deepEqual(loaded.watchlist, loading.watchlist, "watchlist box must not shift after load");
    assert.deepEqual(loaded.watchPane, loading.watchPane);
    assert.deepEqual(loaded.focusPane, loading.focusPane);
    loaded.rows.forEach((row, index) => {
      assert.ok(Math.abs(row.h - loading.skRows[index].h) <= 0.75, "row height matches skeleton (no CLS)");
      assert.ok(Math.abs(row.y - loading.skRows[index].y) <= 0.75, "row " + index + " lands on its skeleton box");
    });
    assert.equal(loaded.marketText, "已收盘");
    assert.equal(loaded.countSub, "自选 3/30");
    assert.equal(loaded.editDisabled, false);
    assert.equal(loaded.addRowHidden, false);
    assert.equal(loaded.updated, "更新于 15:15:37");
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("empty watchlist: #watchEmpty + #focusEmpty, disabled edit, E no-op; adding the first item from the empty state recovers the table", { skip, timeout: 45000 }, async () => {
  const app = await openApp({ fixture: makeSnapshot({ items: [] }) });
  const { page, server } = app;
  try {
    await page.waitFor(() => document.querySelector("#watchEmpty").hidden === false && document.querySelector("#focusEmpty").hidden === false && document.querySelector("#marketText").textContent.trim() !== "加载中", { label: "empty state visible" });
    const empty = await page.evaluate(() => ({
      rows: document.querySelectorAll("#watchRows .row").length,
      watchRowsHidden: document.querySelector("#watchRows").hidden,
      addRowHidden: document.querySelector("#addRowBtn").hidden,
      watchEmptyHidden: document.querySelector("#watchEmpty").hidden,
      watchEmptyText: document.querySelector("#watchEmpty").textContent.replace(/\s+/g, " ").trim(),
      emptyAddVisible: !document.querySelector("#emptyAddBtn").hidden && document.querySelector("#emptyAddBtn").getBoundingClientRect().width > 0,
      focusEmptyHidden: document.querySelector("#focusEmpty").hidden,
      focusEmptyText: document.querySelector("#focusEmpty").textContent.replace(/\s+/g, " ").trim(),
      focusedHidden: document.querySelector("#focused").hidden,
      countSub: document.querySelector("#countSub").textContent.trim(),
      editDisabled: document.querySelector("#editBtn").disabled,
      market: document.querySelector("#marketText").textContent.trim(),
      updated: document.querySelector("#updated").textContent.trim(),
      watchlistBusy: document.querySelector("#watchlist").getAttribute("aria-busy"),
      watchSkeletonHidden: document.querySelector("#watchSkeleton").hidden,
      focusDir: document.querySelector("#focusPane").dataset.dir,
    }));
    assert.equal(empty.rows, 0);
    assert.equal(empty.watchRowsHidden, true);
    assert.equal(empty.addRowHidden, true);
    assert.equal(empty.watchEmptyHidden, false);
    assert.ok(empty.watchEmptyText.includes("自选列表为空") && empty.watchEmptyText.includes("添加指数、股票或 ETF，最多 30 只"), "empty copy: " + empty.watchEmptyText);
    assert.equal(empty.emptyAddVisible, true, "#emptyAddBtn is visible in the empty state");
    assert.equal(empty.focusEmptyHidden, false);
    assert.ok(empty.focusEmptyText.includes("暂无聚焦行情") && empty.focusEmptyText.includes("从左侧选择一只自选，或按 / 添加"), "focus empty copy: " + empty.focusEmptyText);
    assert.equal(empty.focusedHidden, true);
    assert.equal(empty.countSub, "自选 0/30");
    assert.equal(empty.editDisabled, true);
    assert.equal(empty.market, "已收盘");
    assert.equal(empty.updated, "更新于 15:15:37");
    assert.equal(empty.watchlistBusy, "false");
    assert.equal(empty.watchSkeletonHidden, true);
    assert.equal(empty.focusDir, "empty");

    // E, arrows and Enter are no-ops on an empty list.
    await page.evaluate(() => document.body.focus());
    await page.press("e");
    await page.press("ArrowDown");
    await page.press("Enter");
    await sleep(80);
    assert.equal(await page.evaluate(() => document.body.classList.contains("is-editing")), false);
    assert.equal(await page.evaluate(() => document.querySelector("#detail").hidden), true);
    assert.equal(await page.evaluate(() => document.querySelector("#editBtn").disabled), true);

    // The empty-state button opens the same search overlay and closing restores focus to it.
    await page.clickSelector("#emptyAddBtn");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden === false, { label: "search opened from empty state" });
    assert.equal(await activeInfo(page).then((info) => info.id), "searchInput");
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "search closed" });
    assert.equal((await activeInfo(page)).id, "emptyAddBtn");

    // Add the first item from the empty state.
    await page.clickSelector("#emptyAddBtn");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden === false, { label: "search reopened" });
    await page.typeText("gzmt");
    await page.waitFor(() => document.querySelectorAll("#searchResults .search-row").length === 1, { label: "search result" });
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 1 && document.querySelector("#searchOverlay").hidden, { label: "first item added" });
    await page.waitFor(() => document.querySelector("#focusedPrice").textContent.trim() === "1688.00" && document.querySelector("#focused").hidden === false, { label: "first quote fills in" });
    const added = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      watchEmptyHidden: document.querySelector("#watchEmpty").hidden,
      focusEmptyHidden: document.querySelector("#focusEmpty").hidden,
      focusedHidden: document.querySelector("#focused").hidden,
      focusedName: document.querySelector("#focusedName").textContent.trim(),
      focusedPrice: document.querySelector("#focusedPrice").textContent.trim(),
      focusedCode: document.querySelector("#focusedCode").textContent.trim(),
      countSub: document.querySelector("#countSub").textContent.trim(),
      addRowHidden: document.querySelector("#addRowBtn").hidden,
      editDisabled: document.querySelector("#editBtn").disabled,
      activeAction: document.activeElement?.dataset?.action ?? null,
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      toast: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
    }));
    assert.deepEqual(added.rows, ["sh600519"]);
    assert.equal(added.watchEmptyHidden, true);
    assert.equal(added.focusEmptyHidden, true);
    assert.equal(added.focusedHidden, false);
    assert.equal(added.focusedName, "贵州茅台");
    assert.equal(added.focusedPrice, "1688.00");
    assert.equal(added.focusedCode, "SH · 600519");
    assert.equal(added.countSub, "自选 1/30");
    assert.equal(added.addRowHidden, false);
    assert.equal(added.editDisabled, false);
    assert.equal(added.activeAction, "pick");
    assert.equal(added.activeCode, "sh600519");
    assert.ok(added.toast.includes("已添加") && added.toast.includes("贵州茅台"), "toast: " + added.toast);
    await sleep(80);
    const puts = server.ctx.puts;
    assert.equal(puts.length, 1);
    assert.deepEqual(puts[0].items, [{ code: "sh600519", name: "贵州茅台", type: "GP-A" }]);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("missing quote/chart states (F.5): '--' rows, hidden sparks, 图表加载中… for absent charts, 暂无分时/K线数据 for empty arrays", { skip, timeout: 45000 }, async () => {
  const items = [...DEFAULT_ITEMS, itemFor("sh600519"), itemFor("sz000002")];
  const fixture = makeSnapshot({
    items,
    missingQuotes: ["sh000688"],
    missingCharts: ["sz399006"],
    quoteOverrides: {
      sh000001: { price: null, previousClose: null, open: null, high: null, low: null, volume: null, amount: null, amplitude: null, change: null, pct: null, quoteTime: "" },
    },
    chartOverrides: { sh600519: { candles: [], minute: [] } },
  });
  const app = await openApp({ fixture });
  const { page, server } = app;
  try {
    await waitRows(page, 5);
    await page.waitFor(() => document.querySelector("#marketText").textContent.trim() !== "加载中" && document.querySelector("#focusSkeleton").hidden === true && document.querySelector("#focused").hidden === false, { label: "partial data rendered" });
    const rows = await rowData(page);
    assert.deepEqual(rows.map((row) => row.code), ["sh000001", "sh000688", "sz399006", "sh600519", "sz000002"]);
    assert.equal(rows[0].price, "--", "null quote fields render as --");
    assert.equal(rows[0].pct.replace(/\s+/g, ""), "--");
    assert.ok(rows[0].priceClass.includes("is-empty"), "missing price gets .is-empty: " + rows[0].priceClass);
    assert.equal(rows[1].price, "--", "missing quote object renders as --");
    assert.equal(rows[1].pct.replace(/\s+/g, ""), "--");
    assert.equal(rows[2].price, "2456.78");
    assert.equal(rows[3].price, "1688.00");
    const details = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("#watchRows .row"));
      const sparkInfo = rows.map((row) => {
        const spark = row.querySelector(".row-spark");
        const cs = getComputedStyle(spark);
        return { code: row.dataset.code, visibility: cs.visibility, marks: spark.querySelectorAll("path, polyline, line").length };
      });
      const priceColors = rows.map((row) => getComputedStyle(row.querySelector(".price")).color);
      return { sparkInfo, priceColors };
    });
    assert.equal(details.sparkInfo[0].visibility, "visible", "chart present → spark visible even when quote fields are null (dir-none grey line)");
    assert.equal(details.sparkInfo[1].visibility, "visible", "missing quote object still shows the spark when the chart is present");
    assert.equal(details.sparkInfo[2].visibility, "hidden", "charts[code] missing key hides the row spark");
    assert.equal(details.sparkInfo[3].visibility, "hidden", "empty chart arrays hide the row spark");
    assert.equal(details.sparkInfo[4].visibility, "visible", "quote + chart present → spark visible");
    assert.ok(details.sparkInfo[0].marks >= 1, "visible spark has a drawn path");
    assert.ok(details.sparkInfo[4].marks >= 1, "visible spark has a drawn path");
    assert.equal(details.priceColors[0], "rgb(147, 163, 184)", "missing quote price uses --text-3, not a direction colour");
    assert.equal(details.priceColors[2], EXPECTED_BY_CODE.sz399006.color);

    // Focused row 1: all quote fields missing → -- price/change/stats, chart still drawn.
    const focus0 = await page.evaluate(() => ({
      price: document.querySelector("#focusedPrice").textContent.trim(),
      priceColor: getComputedStyle(document.querySelector("#focusedPrice")).color,
      change: document.querySelector("#focusedChange").textContent.replace(/\s+/g, " ").trim(),
      pct: document.querySelector("#focusedPct").textContent.trim(),
      stats: Array.from(document.querySelectorAll("#focusStats dd")).map((el) => el.textContent.trim()),
      chartEmptyHidden: document.querySelector("#focusChartEmpty").hidden,
      chartEmptyText: document.querySelector("#focusChartEmpty").textContent.trim(),
      marks: document.querySelectorAll("#focusPlotSvg path, #focusPlotSvg rect").length,
      dir: document.querySelector("#focusPane").dataset.dir,
      label: document.querySelector("#focusChart").getAttribute("aria-label"),
    }));
    assert.equal(focus0.price, "--");
    assert.equal(focus0.priceColor, "rgb(147, 163, 184)", "missing focus price uses --text-3 (dir-none), not flat colour");
    assert.ok(["--", "— --", "— 0.00"].includes(focus0.change), "missing change text: " + focus0.change);
    assert.ok(["--", "— 0.00", "0.00%"].includes(focus0.pct), "missing pct text: " + focus0.pct);
    assert.deepEqual(focus0.stats, ["--", "--", "--", "--", "--", "--", "--", "--"]);
    assert.equal(focus0.chartEmptyHidden, true, "chart exists → no empty overlay for row 1");
    assert.ok(focus0.marks >= 2, "focus chart still draws when quote fields are missing");
    assert.ok(!["up", "down"].includes(focus0.dir), "missing quote must not claim an up/down direction");

    // Row 2: missing quote object; selecting it shows -- with its chart present.
    await page.clickSelector('#watchRows .row[data-code="sh000688"] .row-pick');
    await page.waitFor(() => document.querySelector("#focused").dataset.code === "sh000688", { label: "focus missing-quote row" });
    const focus1 = await page.evaluate(() => ({
      price: document.querySelector("#focusedPrice").textContent.trim(),
      stats: Array.from(document.querySelectorAll("#focusStats dd")).map((el) => el.textContent.trim()),
      label: document.querySelector("#focusChart").getAttribute("aria-label"),
      chartEmptyHidden: document.querySelector("#focusChartEmpty").hidden,
    }));
    assert.equal(focus1.price, "--");
    assert.deepEqual(focus1.stats, ["--", "--", "--", "--", "--", "--", "--", "--"]);
    assert.equal(focus1.chartEmptyHidden, true);

    // Row 3: quote present, charts[code] key absent → pending placeholder 图表加载中… in focus + detail.
    await page.clickSelector('#watchRows .row[data-code="sz399006"] .row-pick');
    await page.waitFor(() => document.querySelector("#focused").dataset.code === "sz399006", { label: "focus missing-chart row" });
    const focus2 = await page.evaluate(() => ({
      price: document.querySelector("#focusedPrice").textContent.trim(),
      pct: document.querySelector("#focusedPct").textContent.trim(),
      chartEmptyHidden: document.querySelector("#focusChartEmpty").hidden,
      chartEmptyText: document.querySelector("#focusChartEmpty").textContent.trim(),
      label: document.querySelector("#focusChart").getAttribute("aria-label"),
      ticks: document.querySelectorAll("#focusTimeAxis .axis-tick").length,
      marks: Array.from(document.querySelectorAll("#focusPlotSvg path, #focusPlotSvg rect, #focusVolSvg rect")).filter((el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { if (getComputedStyle(n).display === "none") return false; } return true; }).length,
      stats: Array.from(document.querySelectorAll("#focusStats dd")).map((el) => el.textContent.trim().replace(/\s+/g, "")),
    }));
    assert.equal(focus2.price, "2456.78");
    assert.equal(focus2.pct, "0.00%");
    assert.equal(focus2.chartEmptyHidden, false, "absent chart key shows the pending placeholder");
    assert.equal(focus2.chartEmptyText, "图表加载中…");
    assert.ok(/图表加载中/.test(focus2.label), "aria-label mentions pending chart: " + focus2.label);
    assert.equal(focus2.ticks, 5, "time axis stays drawn");
    assert.equal(focus2.marks, 0, "no fake chart marks while pending");
    assert.deepEqual(focus2.stats, EXPECTED_BY_CODE.sz399006.focusStats);
    await page.press("2");
    await page.waitFor(() => document.querySelector("#focusModeCandle").getAttribute("aria-pressed") === "true", { label: "candle mode" });
    assert.equal(await page.evaluate(() => document.querySelector("#focusChartEmpty").textContent.trim()), "图表加载中…", "missing chart stays pending in candle mode too");
    await page.press("1");

    // Detail on the missing-chart code keeps price/stats and shows the pending overlay; ←/→ to empty-array chart shows 暂无分时数据.
    await page.press("Enter");
    await waitDetail(page, "创业板指");
    const detailPending = await page.evaluate(() => ({
      emptyHidden: document.querySelector("#detailEmpty").hidden,
      emptyText: document.querySelector("#detailEmpty").textContent.trim(),
      price: document.querySelector("#detailPrice").textContent.trim(),
      stats: Array.from(document.querySelectorAll("#detailStats dd")).map((el) => el.textContent.trim().replace(/\s+/g, "")),
      marks: Array.from(document.querySelectorAll("#detailPlotSvg path, #detailPlotSvg rect")).filter((el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { if (getComputedStyle(n).display === "none") return false; } return true; }).length,
      label: document.querySelector("#detailChart").getAttribute("aria-label"),
    }));
    assert.equal(detailPending.emptyHidden, false);
    assert.equal(detailPending.emptyText, "图表加载中…");
    assert.equal(detailPending.price, "2456.78");
    assert.deepEqual(detailPending.stats, EXPECTED_BY_CODE.sz399006.detailStats);
    assert.equal(detailPending.marks, 0);
    assert.ok(/图表加载中/.test(detailPending.label));
    await page.press("ArrowRight");
    await page.waitFor(() => document.querySelector("#detailName").textContent.trim() === "贵州茅台" && document.querySelector("#detailPrice").textContent.trim() === "1688.00", { label: "detail cycles to empty-array chart code" });
    const detailEmpty = await page.evaluate(() => ({
      hidden: document.querySelector("#detail").hidden,
      emptyHidden: document.querySelector("#detailEmpty").hidden,
      emptyText: document.querySelector("#detailEmpty").textContent.trim(),
      label: document.querySelector("#detailChart").getAttribute("aria-label"),
      marks: Array.from(document.querySelectorAll("#detailPlotSvg path, #detailPlotSvg rect")).filter((el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { if (getComputedStyle(n).display === "none") return false; } return true; }).length,
      ticks: document.querySelectorAll("#detailTimeAxis .axis-tick").length,
    }));
    assert.equal(detailEmpty.hidden, false, "detail stays open when switching to a code with empty chart arrays");
    assert.equal(detailEmpty.emptyHidden, false);
    assert.equal(detailEmpty.emptyText, "暂无分时数据");
    assert.ok(/暂无分时数据/.test(detailEmpty.label));
    assert.equal(detailEmpty.marks, 0);
    assert.equal(detailEmpty.ticks, 5, "detail time axis still drawn");
    await page.press("2");
    await page.waitFor(() => document.querySelector("#detailModeCandle").getAttribute("aria-pressed") === "true", { label: "detail candle mode" });
    assert.equal(await page.evaluate(() => document.querySelector("#detailEmpty").textContent.trim()), "暂无K线数据");
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#detail").hidden, { label: "detail closed" });

    // Row 4: quote present, charts[code] exists with empty arrays → 暂无分时数据 / 暂无K线数据.
    await page.clickSelector('#watchRows .row[data-code="sh600519"] .row-pick');
    await page.waitFor(() => document.querySelector("#focused").dataset.code === "sh600519", { label: "focus empty-chart row" });
    const focus3 = await page.evaluate(() => ({
      price: document.querySelector("#focusedPrice").textContent.trim(),
      pct: document.querySelector("#focusedPct").textContent.trim(),
      emptyHidden: document.querySelector("#focusChartEmpty").hidden,
      emptyText: document.querySelector("#focusChartEmpty").textContent.trim(),
      label: document.querySelector("#focusChart").getAttribute("aria-label"),
      marks: Array.from(document.querySelectorAll("#focusPlotSvg path, #focusPlotSvg rect, #focusVolSvg rect")).filter((el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { if (getComputedStyle(n).display === "none") return false; } return true; }).length,
      stats: Array.from(document.querySelectorAll("#focusStats dd")).map((el) => el.textContent.trim().replace(/\s+/g, "")),
      mode: document.querySelector("#focusModeCandle").getAttribute("aria-pressed"),
    }));
    assert.equal(focus3.price, "1688.00");
    assert.equal(focus3.pct, "+0.74%");
    assert.equal(focus3.emptyHidden, false);
    assert.equal(focus3.marks, 0, "empty arrays must not draw a fake flat line");
    assert.ok(["暂无K线数据", "暂无分时数据"].includes(focus3.emptyText), "empty chart text: " + focus3.emptyText);
    assert.deepEqual(focus3.stats, EXPECTED_BY_CODE.sh600519.focusStats);
    await page.press("1");
    await page.waitFor(() => document.querySelector("#focusModeLine").getAttribute("aria-pressed") === "true", { label: "line mode" });
    assert.equal(await page.evaluate(() => document.querySelector("#focusChartEmpty").textContent.trim()), "暂无分时数据");
    await page.press("2");
    await page.waitFor(() => document.querySelector("#focusModeCandle").getAttribute("aria-pressed") === "true", { label: "candle mode" });
    assert.equal(await page.evaluate(() => document.querySelector("#focusChartEmpty").textContent.trim()), "暂无K线数据");

    const bodyText = await page.evaluate(() => document.body.innerText);
    assert.doesNotMatch(bodyText, /NaN|undefined|Infinity/);
    await assertNoPageOverflow(page);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("data band layout: long numeric values (120.00 万手 / 9876.54 亿) fit without clipping, ellipsis or dt/dd overlap in focus & detail", { skip, timeout: 30000 }, async () => {
  const fixture = makeSnapshot({
    items: [itemFor("sh600519")],
    quoteOverrides: { sh600519: { volume: 1200000, amount: 98765400 } },
  });
  const app = await openApp({ fixture });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 1 });
    const measure = (selector) => page.evaluate((sel) => {
      const dl = document.querySelector(sel);
      const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; };
      return {
        dt: Array.from(dl.querySelectorAll("dt")).map((el) => el.textContent.trim()),
        dd: Array.from(dl.querySelectorAll("dd")).map((el) => ({
          text: el.textContent.replace(/\s+/g, ""),
          scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
          scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
          rect: box(el), overflow: getComputedStyle(el).overflow, textOverflow: getComputedStyle(el).textOverflow,
        })),
        cells: Array.from(dl.querySelectorAll(".stat")).map((el) => ({
          scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, rect: box(el),
          dtRect: box(el.querySelector("dt")), ddRect: box(el.querySelector("dd")),
        })),
        box: { scrollWidth: dl.scrollWidth, clientWidth: dl.clientWidth, rect: box(dl) },
      };
    }, selector);
    const assertFits = (label, data) => {
      assert.deepEqual(data.dt, ["今开", "最高", "最低", "昨收", "成交量", "成交额", "振幅", "时间"], label + " labels");
      assert.equal(data.dd[4].text, "120.00万手", label + " volume text");
      assert.equal(data.dd[5].text, "9876.54亿", label + " amount text");
      data.dd.forEach((dd, index) => {
        assert.ok(dd.scrollWidth <= dd.clientWidth + 1, label + " dd[" + data.dt[index] + "] clipped: scrollWidth " + dd.scrollWidth + " > clientWidth " + dd.clientWidth);
        assert.ok(dd.scrollHeight <= dd.clientHeight + 1, label + " dd[" + data.dt[index] + "] vertically clipped");
        assert.ok(dd.rect.right <= data.box.rect.right + 0.75 && dd.rect.x >= data.box.rect.x - 0.75, label + " dd outside data band");
      });
      data.cells.forEach((cell, index) => {
        assert.ok(cell.scrollWidth <= cell.clientWidth + 1, label + " cell[" + data.dt[index] + "] overflows: " + cell.scrollWidth + " > " + cell.clientWidth);
        const separated = cell.dtRect.right <= cell.ddRect.x + 0.5 || cell.ddRect.right <= cell.dtRect.x + 0.5;
        assert.equal(separated, true, label + " dt/dd overlap in cell " + data.dt[index] + ": " + JSON.stringify({ dt: cell.dtRect, dd: cell.ddRect }));
        assert.ok(cell.ddRect.right <= cell.rect.right + 0.75, label + " dd overruns its cell " + data.dt[index]);
      });
      assert.ok(data.box.scrollWidth <= data.box.clientWidth + 1, label + " overflows horizontally");
    };
    const focus = await measure("#focusStats");
    assertFits("focusStats", focus);
    await page.clickSelector("#openDetail");
    await waitDetail(page, "贵州茅台");
    const detail = await measure("#detailStats");
    assertFits("detailStats", detail);
    assert.equal(await page.evaluate(() => document.querySelector("#detailPrice").textContent.trim()), "1688.00");
    await assertNoPageOverflow(page);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});
