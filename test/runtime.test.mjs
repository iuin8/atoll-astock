// v4 headless acceptance: fluid layout invariants, visual semantics, charts and modes.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { findChrome, launchBrowser, sleep } from "./support/chrome.mjs";
import { startFixtureServer } from "./support-v3/server.mjs";
import { makeFixture, makeSnapshot, EXPECTED_BY_CODE, QUERY, UPDATED_AT } from "./support-v3/fixture.mjs";
import {
  waitReady, waitDetail, assertClean, assertLocalRequestsOnly, assertNoPageOverflow, visibleTextFonts,
  expectRect, expectXYWH, rowData, activeInfo, liveText,
} from "./support-v3/ui.mjs";
import { artifactDirFromEnv, saveScreenshot, pngSize } from "./support/artifacts.mjs";

const chromePath = findChrome();
const skip = chromePath ? false : "未找到本机 Chrome/Chromium（可用 ATOLL_CHROME 指定）；跳过 headless 验收";
const artifacts = artifactDirFromEnv();
let browser = null;

before(async () => { if (!skip) browser = await launchBrowser({ executable: chromePath }); });
after(async () => { if (browser) await browser.close(); });

async function openApp({ fixture = makeFixture(), query = "", dpr = 2, reducedMotion = false } = {}) {
  const server = await startFixtureServer({ fixture });
  const page = await browser.newPage({ width: 638, height: 360, dpr, timezoneId: "Asia/Shanghai", reducedMotion });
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

test("layout invariants: stage fills the viewport, topbar/workspace/footer stack, panes contain 46px rows, and focused chart boxes match measured containers", { skip, timeout: 40000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await page.waitFor(() => {
      const plot = document.querySelector("#focusPlot");
      const svg = document.querySelector("#focusPlotSvg");
      if (!plot || !svg) return false;
      const pr = plot.getBoundingClientRect();
      const sr = svg.getBoundingClientRect();
      return pr.width > 0 && pr.height > 0 && sr.width > 0 && sr.height > 0 && Math.abs(sr.width - pr.width) <= 1.5 && Math.abs(sr.height - pr.height) <= 1.5;
    }, { timeoutMs: 2500, label: "focus chart measured" });
    const g = await page.evaluate(() => {
      const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      const style = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el) : null; };
      const watchlist = document.querySelector("#watchlist");
      return {
        innerWidth, innerHeight, dpr: devicePixelRatio,
        scrolling: { w: document.scrollingElement.scrollWidth, h: document.scrollingElement.scrollHeight },
        stage: rect(".stage"), shell: rect("#shell"), topbar: rect("#topbar"), workspace: rect("#workspace"),
        watchPane: rect("#watchPane"), focusPane: rect("#focusPane"), footer: rect("#footer"),
        listHead: rect(".list-head"), watchlist: rect("#watchlist"), focusPlot: rect("#focusPlot"), focusChart: rect("#focusChart"),
        rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => { const r = row.getBoundingClientRect(); return { code: row.dataset.code, index: row.dataset.index, x: r.x, y: r.y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }),
        addRow: rect("#addRowBtn"),
        stageRadius: style(".stage").borderRadius, watchRadius: style("#watchPane").borderRadius, focusRadius: style("#focusPane").borderRadius,
        watchOverflowY: style("#watchlist").overflowY,
        watchScrollbarWidth: style("#watchlist").scrollbarWidth,
        watchScrollHeight: watchlist.scrollHeight, watchClientWidth: watchlist.clientWidth, watchScrollWidth: watchlist.scrollWidth,
        bodyView: document.body.dataset.view, bodyMode: document.body.dataset.mode, bodyConnection: document.body.dataset.connection,
        focusPlotSvg: rect("#focusPlotSvg"), focusVolSvg: rect("#focusVolSvg"), focusTimeAxis: rect("#focusTimeAxis"), focusStats: rect("#focusStats"),
        focusedName: rect("#focusedName"), focusedPrice: rect("#focusedPrice"),
        activeRow: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
        activeBeforeWidth: getComputedStyle(document.querySelector("#watchRows .row.is-active"), "::before").width,
      };
    });
    assert.equal(g.dpr, 2);
    assert.ok(g.scrolling.w <= g.innerWidth + 1 && g.scrolling.h <= g.innerHeight + 1, "page must not scroll at the test viewport");
    // Stage fills the viewport; topbar/workspace/footer stack vertically inside it.
    assert.ok(g.stage && Math.abs(g.stage.w - g.innerWidth) <= 0.75 && Math.abs(g.stage.h - g.innerHeight) <= 0.75, ".stage must fill viewport exactly: " + JSON.stringify(g.stage));
    assert.equal(g.stageRadius, "22px");
    for (const [name, box] of [["topbar", g.topbar], ["workspace", g.workspace], ["watchPane", g.watchPane], ["focusPane", g.focusPane], ["footer", g.footer]]) {
      assert.ok(box && box.w > 0 && box.h > 0, name + " has no size");
      assert.ok(box.left >= -0.5 && box.right <= g.innerWidth + 0.5 && box.top >= -0.5 && box.bottom <= g.innerHeight + 0.5, name + " outside viewport");
    }
    assert.equal(g.focusRadius, "14px");
    assert.equal(g.watchRadius, "14px");
    assert.ok(g.topbar.bottom <= g.workspace.top + 0.75, "topbar overlaps workspace");
    assert.ok(g.workspace.bottom <= g.footer.top + 0.75, "workspace overlaps footer");
    assert.ok(g.focusPane.left - g.watchPane.right >= 2, "panes must have a gap");
    assert.ok(g.watchPane.left >= g.workspace.left - 0.75 && g.focusPane.right <= g.workspace.right + 0.75, "panes must stay within workspace");
    assert.ok(g.watchPane.w >= 199.5 && g.focusPane.w >= 279.5, "pane minimum widths");
    assert.ok(Math.abs(g.watchPane.top - g.workspace.top) <= 1.5 && Math.abs(g.watchPane.bottom - g.workspace.bottom) <= 1.5, "panes fill workspace height");
    assert.ok(Math.abs(g.focusPane.top - g.workspace.top) <= 1.5 && Math.abs(g.focusPane.bottom - g.workspace.bottom) <= 1.5, "focus pane fills workspace height");
    // List head + internal list + rows + add row.
    assert.ok(Math.abs(g.listHead.h - 26) <= 0.6, "list head height 26");
    assert.ok(Math.abs(g.listHead.w - g.watchPane.w) <= 0.75, "list head spans watch pane");
    assert.ok(Math.abs(g.watchlist.top - g.listHead.bottom) <= 0.75, "watchlist starts below the list head");
    assert.ok(Math.abs(g.watchlist.w - g.watchPane.w) <= 0.75, "watchlist spans watch pane width");
    assert.ok(g.watchlist.bottom <= g.watchPane.bottom + 0.75, "watchlist extends outside watch pane");
    assert.equal(g.watchOverflowY, "auto");
    assert.equal(g.watchScrollbarWidth, "none", "watchlist hides its scrollbar");
    assert.ok(g.watchScrollWidth <= g.watchClientWidth, "watchlist must not scroll horizontally");
    assert.deepEqual(g.rows.map((row) => row.code), ["sh000001", "sh000688", "sz399006"]);
    assert.deepEqual(g.rows.map((row) => row.index), ["0", "1", "2"]);
    g.rows.forEach((row, index) => {
      assert.ok(Math.abs(row.h - 46) <= 0.6, ".row[" + row.code + "] height 46, got " + row.h);
      assert.ok(Math.abs(row.w - g.watchClientWidth) <= 1, ".row[" + row.code + "] spans the fluid list width");
      assert.ok(Math.abs(row.top - (g.watchlist.top + 46 * index)) <= 1, ".row[" + row.code + "] stacked at 46px pitch");
      assert.ok(row.left >= g.watchPane.left - 0.75 && row.right <= g.watchPane.right + 0.75, ".row inside watch pane: " + JSON.stringify({ row: { left: row.left, right: row.right }, pane: { left: g.watchPane.left, right: g.watchPane.right } }));
    });
    assert.ok(Math.abs(g.addRow.h - 38) <= 0.75, "add row height follows --add-row-h (38), got " + g.addRow.h);
    assert.ok(Math.abs(g.addRow.w - g.watchClientWidth) <= 1, "add row spans the fluid list width");
    assert.ok(Math.abs(g.addRow.top - g.rows[g.rows.length - 1].bottom) <= 1, "add row follows the last row");
    assert.equal(g.bodyView, "main");
    assert.equal(g.bodyMode, "line");
    assert.equal(g.bodyConnection, "online");
    // Focused chart geometry: measured to the container, stacked without overlap above stats.
    assert.ok(g.focusPlotSvg && g.focusPlotSvg.w > 0 && g.focusPlotSvg.h > 0, "focus price SVG visible size");
    assert.ok(Math.abs(g.focusPlotSvg.w - g.focusPlot.w) <= 1.5 && Math.abs(g.focusPlotSvg.h - g.focusPlot.h) <= 1.5, "focus SVG matches #focusPlot measured container");
    assert.ok(g.focusVolSvg && Math.abs(g.focusVolSvg.w - g.focusPlotSvg.w) <= 1.5 && g.focusVolSvg.h > 0, "volume SVG shares measured plot width");
    assert.ok(g.focusTimeAxis && Math.abs(g.focusTimeAxis.w - g.focusPlotSvg.w) <= 1.5 && g.focusTimeAxis.h > 0, "time axis shares measured plot width");
    assert.ok(g.focusPlotSvg.bottom <= g.focusVolSvg.top + 1.5, "plot overlaps volume");
    assert.ok(g.focusVolSvg.bottom <= g.focusTimeAxis.top + 1.5, "volume overlaps time axis");
    assert.ok(g.focusTimeAxis.bottom <= g.focusStats.top + 1.5, "time axis overlaps stats");
    assert.ok(g.focusStats.h > 0 && g.focusStats.w > 0, "stats visible");
    assert.ok(g.focusStats.bottom <= g.focusPane.bottom + 0.75, "stats overflow focus pane");
    assert.ok(g.focusChart.bottom <= g.focusStats.top + 1.5, "focus chart overlaps stats");
    assert.equal(g.activeRow, "sh000001", "first row is selected by default");
    assert.ok(parseFloat(g.activeBeforeWidth) >= 2, "selected row shows a warm-gold rail (>=2px), got " + g.activeBeforeWidth);
    await assertNoPageOverflow(page, 638, 360, 2);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("visual semantics: row/focus typography, direction colours, stats and aria labels; 1276×720 screenshot", { skip, timeout: 40000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    const data = await rowData(page);
    const expected = [EXPECTED_BY_CODE.sh000001, EXPECTED_BY_CODE.sh000688, EXPECTED_BY_CODE.sz399006];
    data.forEach((row, index) => {
      const want = expected[index];
      assert.equal(row.name, want.name);
      assert.equal(row.codeText, want.codeText);
      assert.equal(row.price, want.priceText);
      assert.equal(row.pct.replace(/\s+/g, ""), (want.symbol + want.pctText).replace(/\s+/g, ""), "row pct text for " + row.code);
      assert.equal(row.ariaCurrent, index === 0 ? "true" : null);
      assert.ok(row.ariaLabel && row.ariaLabel.includes(want.name), "aria-label names the row");
      assert.ok(row.ariaLabel.includes(want.priceText), "aria-label includes price " + want.priceText);
      assert.ok(row.ariaLabel.includes("第 " + (index + 1) + " 项"), "aria-label includes position: " + row.ariaLabel);
      assert.ok(row.ariaLabel.includes("共 3 只"), "aria-label includes total count");
      assert.ok(row.ariaLabel.includes(want.directionWord), "aria-label includes direction word " + want.directionWord);
      assert.equal(row.tabIndex, index === 0 ? 0 : -1, "roving tabindex on .row-pick");
      assert.equal(row.handleHidden, true, "drag handle hidden in browse mode");
      assert.equal(row.removeHidden, true, "remove button hidden in browse mode");
    });
    assert.ok(data[0].ariaLabel.includes("已选中"));

    const v = await page.evaluate(() => {
      const style = (sel) => getComputedStyle(document.querySelector(sel));
      const rect = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
      const row0 = document.querySelector('#watchRows .row[data-code="sh000001"]');
      const row1 = document.querySelector('#watchRows .row[data-code="sh000688"]');
      const row2 = document.querySelector('#watchRows .row[data-code="sz399006"]');
      return {
        nameStyle: { fontSize: style('#watchRows .row .name').fontSize, fontWeight: style('#watchRows .row .name').fontWeight, lineHeight: style('#watchRows .row .name').lineHeight },
        codeStyle: { fontSize: style('#watchRows .row .code').fontSize, lineHeight: style('#watchRows .row .code').lineHeight },
        priceStyle: { fontSize: style('#watchRows .row .price').fontSize, fontWeight: style('#watchRows .row .price').fontWeight, lineHeight: style('#watchRows .row .price').lineHeight },
        pctStyle: { fontSize: style('#watchRows .row .pct').fontSize, fontWeight: style('#watchRows .row .pct').fontWeight },
        priceColors: [row0, row1, row2].map((row) => getComputedStyle(row.querySelector(".price")).color),
        pctColors: [row0, row1, row2].map((row) => getComputedStyle(row.querySelector(".pct")).color),
        rowPick: rect('#watchRows .row .row-pick'), cellName: rect('#watchRows .row .cell-name'), rowSpark: rect('#watchRows .row .row-spark'), cellQuote: rect('#watchRows .row .cell-quote'),
        quoteAlign: getComputedStyle(document.querySelector('#watchRows .row .cell-quote')).textAlign,
        priceRight: (() => { const p = row0.querySelector('.price').getBoundingClientRect(); const q = row0.querySelector('.cell-quote').getBoundingClientRect(); return q.right - p.right; })(),
        sparkVisible: getComputedStyle(document.querySelector('#watchRows .row .row-spark')).visibility,
        focusedName: { text: document.querySelector("#focusedName").textContent.trim(), fontSize: style("#focusedName").fontSize, fontWeight: style("#focusedName").fontWeight },
        focusedCode: document.querySelector("#focusedCode").textContent.trim(),
        focusedType: document.querySelector("#focusedType").textContent.trim(),
        focusedPrice: { text: document.querySelector("#focusedPrice").textContent.trim(), fontSize: style("#focusedPrice").fontSize, lineHeight: style("#focusedPrice").lineHeight, fontWeight: style("#focusedPrice").fontWeight, color: style("#focusedPrice").color },
        focusedChange: document.querySelector("#focusedChange").textContent.replace(/\s+/g, " ").trim(),
        focusedPct: document.querySelector("#focusedPct").textContent.trim(),
        focusDir: document.querySelector("#focusPane").dataset.dir,
        focusStatsDt: Array.from(document.querySelectorAll("#focusStats dt")).map((el) => el.textContent.trim()),
        focusStatsDd: Array.from(document.querySelectorAll("#focusStats dd")).map((el) => el.textContent.trim().replace(/\s+/g, "")),
        focusLegendMode: document.querySelector("#focusLegendMode").textContent.trim(),
        focusLegend: document.querySelector("#focusLegend").textContent.replace(/\s+/g, " ").trim(),
        focusChartLabel: document.querySelector("#focusChart").getAttribute("aria-label"),
        focusChartRole: document.querySelector("#focusChart").getAttribute("role"),
        timeTicks: Array.from(document.querySelectorAll("#focusTimeAxis *")).map((el) => el.textContent.trim()).filter(Boolean),
        footer: { updated: document.querySelector("#updated").textContent.trim(), modeHint: document.querySelector("#modeHint").textContent.trim(), clock: document.querySelector("#clock").textContent.trim(), market: document.querySelector("#marketText").textContent.trim(), count: document.querySelector("#countSub").textContent.trim(), keys: document.querySelector("#keysHint").textContent.trim() },
        priceTabular: style("#focusedPrice").fontVariantNumeric,
      };
    });
    assert.deepEqual(v.nameStyle, { fontSize: "13px", fontWeight: "600", lineHeight: "17px" });
    assert.deepEqual(v.codeStyle, { fontSize: "10px", lineHeight: "13px" });
    assert.deepEqual(v.priceStyle, { fontSize: "13px", fontWeight: "600", lineHeight: "17px" });
    assert.deepEqual(v.pctStyle, { fontSize: "11px", fontWeight: "600" });
    assert.deepEqual(v.priceColors, expected.map((item) => item.color), "row price colours use v3 direction tokens");
    assert.deepEqual(v.pctColors, expected.map((item) => item.color), "row pct colours use v3 direction tokens");
    // Fluid row grid: name takes the remaining width; spark and quote keep their fixed control columns without overlap.
    assert.ok(v.cellName.w > 40 && v.cellName.w < v.rowPick.w, "name block keeps a usable fluid width: " + v.cellName.w);
    assert.ok(v.cellName.x + v.cellName.w <= v.rowSpark.x + 1, "name column does not overlap spark: " + JSON.stringify({ name: v.cellName, spark: v.rowSpark }));
    assert.ok(Math.abs(v.rowSpark.w - 44) <= 1 && Math.abs(v.rowSpark.h - 18) <= 1, "row spark 44×18, got " + v.rowSpark.w + "×" + v.rowSpark.h);
    assert.ok(v.rowSpark.x + v.rowSpark.w <= v.cellQuote.x + 1, "spark column does not overlap quote");
    assert.ok(Math.abs(v.cellQuote.w - 60) <= 1, "quote block width ~60, got " + v.cellQuote.w);
    assert.ok(v.cellQuote.x + v.cellQuote.w <= v.rowPick.x + v.rowPick.w + 0.75, "quote column stays inside the fluid row pick area");
    assert.equal(v.quoteAlign, "right");
    assert.ok(Math.abs(v.priceRight) <= 1.5, "row price is right-aligned inside the quote cell");
    assert.equal(v.sparkVisible, "visible");
    assert.equal(v.focusedName.text, "上证指数");
    assert.deepEqual(v.focusedName.fontSize, "15px");
    assert.equal(v.focusedName.fontWeight, "700");
    assert.equal(v.focusedCode, "SH · 000001");
    assert.equal(v.focusedType, "指数");
    assert.deepEqual({ text: v.focusedPrice.text, fontSize: v.focusedPrice.fontSize, lineHeight: v.focusedPrice.lineHeight, fontWeight: v.focusedPrice.fontWeight, color: v.focusedPrice.color }, { text: "3619.74", fontSize: "34px", lineHeight: "40px", fontWeight: "800", color: expected[0].color });
    assert.equal(v.focusedChange.replace(/\s+/g, ""), "▲+3.70");
    assert.equal(v.focusedPct, "+0.10%");
    assert.equal(v.focusDir, "up");
    assert.deepEqual(v.focusStatsDt, ["今开", "最高", "最低", "昨收", "成交量", "成交额", "振幅", "时间"]);
    assert.deepEqual(v.focusStatsDd, EXPECTED_BY_CODE.sh000001.focusStats);
    assert.equal(v.focusLegendMode, "分时 · 全天");
    assert.ok(v.focusLegend.includes("价格") && v.focusLegend.includes("均价") && v.focusLegend.includes("昨收"));
    assert.equal(v.focusChartRole, "img");
    assert.ok(/上证指数/.test(v.focusChartLabel) && /分时/.test(v.focusChartLabel), "focus chart aria-label: " + v.focusChartLabel);
    const flatTicks = v.timeTicks.join(" ").replace(/\s+/g, "");
    for (const tick of ["09:30", "10:30", "11:30", "13:00", "14:00", "15:00"]) assert.ok(flatTicks.includes(tick), "missing time tick " + tick + " in " + v.timeTicks.join("|"));
    assert.equal(v.timeTicks.length, 5, "focus time axis has 5 tick labels, got " + JSON.stringify(v.timeTicks));
    assert.equal(v.footer.updated, "更新于 15:15:37");
    assert.equal(v.footer.modeHint, "实时分时");
    assert.match(v.footer.clock, /^\d{2}:\d{2}$/);
    assert.equal(v.footer.market, "已收盘");
    assert.equal(v.footer.count, "自选 3/30");
    assert.ok(v.footer.keys.includes("↑↓") && v.footer.keys.includes("Enter") && v.footer.keys.includes("/"));
    assert.match(v.priceTabular, /tabular-nums/);
    const fonts = await visibleTextFonts(page);
    assert.deepEqual(fonts.offenders, [], "no visible text below 10px");
    assert.ok(fonts.min >= 10);
    // No NaN / undefined / Infinity leaks into visible text.
    const bodyText = await page.evaluate(() => document.body.innerText);
    assert.doesNotMatch(bodyText, /NaN|undefined|Infinity/);
    if (artifacts) {
      const buffer = await page.screenshot();
      assert.deepEqual(pngSize(buffer), { width: 1276, height: 720 });
      saveScreenshot(artifacts, "v3-main", buffer);
    }
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("charts & modes: line default, 1/2 keys switch 16-slot candles, localStorage persists and row sparks stay untouched", { skip, timeout: 40000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    const initial = await page.evaluate(() => {
      const count = (sel) => document.querySelectorAll(sel).length;
      const svgRect = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { w: r.width, h: r.height }; };
      window.__rowRefs = Array.from(document.querySelectorAll("#watchRows .row"));
      window.__priceRef = document.querySelector("#focusedPrice");
      window.__sparks = Array.from(document.querySelectorAll("#watchRows .row .row-spark")).map((el) => el.innerHTML);
      return {
        plotMarks: count("#focusPlotSvg path") + count("#focusPlotSvg polyline") + count("#focusPlotSvg line"),
        volBars: count("#focusVolSvg rect") + count("#focusVolSvg path") + count("#focusVolSvg line"),
        plotSize: svgRect("#focusPlotSvg"), volSize: svgRect("#focusVolSvg"), timeSize: svgRect("#focusTimeAxis"),
        plotRect: svgRect("#focusPlot"),
        linePressed: document.querySelector("#focusModeLine").getAttribute("aria-pressed"),
        candlePressed: document.querySelector("#focusModeCandle").getAttribute("aria-pressed"),
        legendMode: document.querySelector("#focusLegendMode").textContent.trim(),
        modeHint: document.querySelector("#modeHint").textContent.trim(),
        storageMode: localStorage.getItem("atoll-astock-mode"),
        sparkCount: count("#watchRows .row .row-spark"),
        sparksVisible: Array.from(document.querySelectorAll("#watchRows .row .row-spark")).every((el) => getComputedStyle(el).visibility === "visible" && (el.querySelector("path, polyline, line") !== null)),
      };
    });
    assert.ok(initial.plotMarks >= 3, "line chart draws price, average and baseline marks, got " + initial.plotMarks);
    assert.ok(initial.volBars >= 1, "volume marks rendered");
    assert.ok(initial.plotRect.w > 0 && initial.plotRect.h > 0, "measured focus plot container has size");
    assert.ok(Math.abs(initial.plotSize.w - initial.plotRect.w) <= 1.5 && Math.abs(initial.plotSize.h - initial.plotRect.h) <= 1.5, "focus SVG follows the measured container: " + JSON.stringify({ svg: initial.plotSize, container: initial.plotRect }));
    assert.ok(initial.plotSize.h > 0 && initial.plotSize.w > 0, "focus SVG has positive size");
    assert.ok(Math.abs(initial.volSize.w - initial.plotSize.w) <= 1.5 && initial.volSize.h > 0, "volume SVG shares measured width");
    assert.ok(Math.abs(initial.timeSize.w - initial.plotSize.w) <= 1.5 && initial.timeSize.h > 0, "time axis shares measured width");
    assert.equal(initial.linePressed, "true");
    assert.equal(initial.candlePressed, "false");
    assert.equal(initial.legendMode, "分时 · 全天");
    assert.equal(initial.modeHint, "实时分时");
    assert.equal(initial.sparkCount, 3);
    assert.equal(initial.sparksVisible, true);

    await page.press("2");
    await page.waitFor(() => document.querySelector("#focusModeCandle").getAttribute("aria-pressed") === "true" && /K线/.test(document.querySelector("#modeHint").textContent), { label: "candle mode via 2" });
    const candle = await page.evaluate(() => {
      const count = (sel) => document.querySelectorAll(sel).length;
      const svgRect = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { w: r.width, h: r.height }; };
      return {
        linePressed: document.querySelector("#focusModeLine").getAttribute("aria-pressed"),
        candlePressed: document.querySelector("#focusModeCandle").getAttribute("aria-pressed"),
        legendMode: document.querySelector("#focusLegendMode").textContent.trim(),
        legend: document.querySelector("#focusLegend").textContent.replace(/\s+/g, " ").trim(),
        modeHint: document.querySelector("#modeHint").textContent.trim(),
        chartLabel: document.querySelector("#focusChart").getAttribute("aria-label"),
        rects: count("#focusPlotSvg rect"),
        plotSize: svgRect("#focusPlotSvg"),
        plotRect: svgRect("#focusPlot"),
        storageMode: localStorage.getItem("atoll-astock-mode"),
        rowsSame: Array.from(document.querySelectorAll("#watchRows .row")).every((row, index) => row === window.__rowRefs[index]),
        priceSame: document.querySelector("#focusedPrice") === window.__priceRef,
        sparksSame: Array.from(document.querySelectorAll("#watchRows .row .row-spark")).every((el, index) => el.innerHTML === window.__sparks[index]),
        bodyMode: document.body.dataset.mode,
      };
    });
    assert.equal(candle.linePressed, "false");
    assert.equal(candle.candlePressed, "true");
    assert.equal(candle.legendMode, "15分K · 16槽");
    assert.ok(candle.legend.includes("15分K") && candle.legend.includes("红涨") && candle.legend.includes("绿跌"), "candle legend: " + candle.legend);
    assert.match(candle.modeHint, /15分钟K线/);
    assert.match(candle.chartLabel, /K\s*线/);
    assert.ok(candle.rects >= 16, "16 candle bodies expected, got " + candle.rects);
    assert.ok(candle.plotRect.w > 0 && candle.plotRect.h > 0 && Math.abs(candle.plotSize.w - candle.plotRect.w) <= 1.5 && Math.abs(candle.plotSize.h - candle.plotRect.h) <= 1.5, "candle SVG follows the measured container");
    assert.ok(Math.abs(candle.plotSize.w - initial.plotSize.w) <= 1.5 && Math.abs(candle.plotSize.h - initial.plotSize.h) <= 1.5, "mode switch keeps the same measured chart size");
    assert.equal(candle.storageMode, "candle");
    assert.equal(candle.rowsSame, true, "mode switch must not rebuild rows");
    assert.equal(candle.priceSame, true, "mode switch must not rebuild #focusedPrice");
    assert.equal(candle.sparksSame, true, "row sparklines do not change with 1/2 mode");
    assert.equal(candle.bodyMode, "candle");

    // Reload keeps the candle mode from localStorage even without ?mode=.
    await page.reload();
    await waitReady(page, { rows: 3 });
    const afterReload = await page.evaluate(() => ({
      line: document.querySelector("#focusModeLine").getAttribute("aria-pressed"),
      candle: document.querySelector("#focusModeCandle").getAttribute("aria-pressed"),
      storage: localStorage.getItem("atoll-astock-mode"),
      legendMode: document.querySelector("#focusLegendMode").textContent.trim(),
    }));
    assert.deepEqual(afterReload, { line: "false", candle: "true", storage: "candle", legendMode: "15分K · 16槽" });
    await page.press("1");
    await page.waitFor(() => document.querySelector("#focusModeLine").getAttribute("aria-pressed") === "true", { label: "line mode via 1" });
    assert.equal(await page.evaluate(() => localStorage.getItem("atoll-astock-mode")), "line");
    assert.equal(await page.text("#modeHint"), "实时分时");

    // Modifier chords are ignored.
    await page.press("2", { ctrl: true });
    await page.press("2", { meta: true });
    await page.press("2", { alt: true });
    assert.equal(await page.evaluate(() => document.querySelector("#focusModeLine").getAttribute("aria-pressed")), "true", "ctrl/meta/alt chords must not switch modes");
    // 1/2 inside the search input must not switch modes.
    await page.clickSelector("#addBtn");
    await page.waitFor(() => !document.querySelector("#searchOverlay").hidden, { label: "search overlay open" });
    await page.typeText("gzmt");
    await page.press("2");
    assert.equal(await page.evaluate(() => document.querySelector("#focusModeLine").getAttribute("aria-pressed")), "true", "typing 2 in search input must not switch chart mode");
    assert.equal(await page.evaluate(() => document.querySelector("#searchInput").value), "gzmt2", "the 2 is typed into the search input, not treated as a mode shortcut");
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "search overlay closed" });
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("selection and keyboard: click selects without opening detail; ↑↓/Space move selection; Enter opens detail; dblclick opens detail", { skip, timeout: 40000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    const second = await page.evaluate(() => { const r = document.querySelector('#watchRows .row[data-code="sh000688"] .row-pick').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.click(second.x, second.y);
    await page.waitFor(() => document.querySelector("#focusedName").textContent.trim() === "科创50", { label: "focus switched to 科创50" });
    const clicked = await page.evaluate(() => ({
      detailHidden: document.querySelector("#detail").hidden,
      active: document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.action : null,
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      current: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.querySelector(".row-pick").getAttribute("aria-current")),
      focusedCode: document.querySelector("#focused").dataset.code,
      price: document.querySelector("#focusedPrice").textContent.trim(),
      priceColor: getComputedStyle(document.querySelector("#focusedPrice")).color,
      focusDir: document.querySelector("#focusPane").dataset.dir,
      change: document.querySelector("#focusedChange").textContent.replace(/\s+/g, ""),
      pct: document.querySelector("#focusedPct").textContent.trim(),
    }));
    assert.equal(clicked.detailHidden, true, "single click only selects");
    assert.equal(clicked.active, "pick", "clicking a row focuses its pick button");
    assert.equal(clicked.activeCode, "sh000688");
    assert.deepEqual(clicked.current, [null, "true", null]);
    assert.equal(clicked.focusedCode, "sh000688");
    assert.equal(clicked.price, "1320.50");
    assert.equal(clicked.priceColor, EXPECTED_BY_CODE.sh000688.color);
    assert.equal(clicked.focusDir, "down");
    assert.equal(clicked.change, "▼-19.50");
    assert.equal(clicked.pct, "-1.46%");
    assert.equal(await page.evaluate(() => document.querySelector("#focusedCode").textContent.trim()), "SH · 000688");
    assert.equal(await page.evaluate(() => document.querySelector("#focusedType").textContent.trim()), "指数");
    assert.equal(await page.evaluate(() => document.querySelector("#focusLegendMode").textContent.trim()), "分时 · 全天");
    const ann1 = await liveText(page);
    assert.ok(ann1.includes("科创50") || ann1.includes("已选择"), "selection is announced: " + ann1);

    // Click selects without detail; now ArrowDown moves selection to the third row.
    await page.press("ArrowDown");
    await page.waitFor(() => document.querySelector("#focusedName").textContent.trim() === "创业板指", { label: "ArrowDown selects 创业板指" });
    assert.equal(await page.evaluate(() => document.querySelector("#detail").hidden), true);
    assert.equal(await page.evaluate(() => document.querySelector("#focusedPct").textContent.trim()), "0.00%");
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#focusedPrice")).color), EXPECTED_BY_CODE.sz399006.color);
    assert.equal(await page.evaluate(() => document.querySelector("#focusPane").dataset.dir), "flat");
    await page.press("ArrowDown");
    await sleep(60);
    assert.equal(await page.evaluate(() => document.querySelector("#focused").dataset.code), "sz399006", "ArrowDown stops at the last row");
    await page.press("ArrowUp");
    await page.press("ArrowUp");
    await page.press("ArrowUp");
    await sleep(60);
    assert.equal(await page.evaluate(() => document.querySelector("#focused").dataset.code), "sh000001", "ArrowUp stops at the first row");

    // Space on a focused row only selects (native click semantics), never opens detail.
    const first = await page.evaluate(() => { const r = document.querySelector('#watchRows .row[data-code="sh000001"] .row-pick').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.click(first.x, first.y);
    await page.press(" ");
    await sleep(80);
    assert.equal(await page.evaluate(() => document.querySelector("#detail").hidden), true, "Space selects and must not open detail");
    assert.equal(await page.evaluate(() => document.querySelector("#focused").dataset.code), "sh000001");

    // Enter on a focused .row-pick opens detail in one press; Esc closes and restores focus to the row.
    await page.press("Enter");
    await waitDetail(page, "上证指数");
    assert.equal(await page.evaluate(() => document.querySelector("#detail").getAttribute("role")), "dialog");
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#detail").hidden, { label: "detail closed by Escape" });
    const restored = await activeInfo(page);
    assert.equal(restored.code, "sh000001");
    assert.equal(restored.action, "pick");

    // Double-click anywhere on a row opens detail; Esc returns focus to the focused row.
    const third = await page.evaluate(() => { const r = document.querySelector('#watchRows .row[data-code="sz399006"] .row-pick').getBoundingClientRect(); return { x: r.x + 30, y: r.y + r.height / 2 }; });
    await page.click(third.x, third.y, { clickCount: 1 });
    await page.click(third.x, third.y, { clickCount: 2 });
    await waitDetail(page, "创业板指");
    assert.equal(await page.evaluate(() => document.querySelector("#focused").dataset.code), "sz399006");
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#detail").hidden, { label: "detail closed by Escape after dblclick" });
    const restored2 = await activeInfo(page);
    assert.equal(restored2.code, "sz399006", "focus returns to the focused row after closing detail");
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});
