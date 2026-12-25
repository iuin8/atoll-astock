// v3 headless acceptance: full-screen detail overlay, focus trap, crosshair and deep links.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { findChrome, launchBrowser, sleep } from "./support/chrome.mjs";
import { startFixtureServer } from "./support-v3/server.mjs";
import { makeFixture, makeSnapshot, itemFor, EXPECTED_BY_CODE, CROSSHAIR_20, QUERY } from "./support-v3/fixture.mjs";
import { waitReady, waitDetail, assertClean, assertLocalRequestsOnly, assertNoPageOverflow, visibleTextFonts, rowOrder, activeInfo } from "./support-v3/ui.mjs";
import { artifactDirFromEnv, saveScreenshot, pngSize } from "./support/artifacts.mjs";

const chromePath = findChrome();
const skip = chromePath ? false : "未找到本机 Chrome/Chromium（可用 ATOLL_CHROME 指定）；跳过 headless 验收";
const artifacts = artifactDirFromEnv();
let browser = null;
before(async () => { if (!skip) browser = await launchBrowser({ executable: chromePath }); });
after(async () => { if (browser) await browser.close(); });

async function openApp({ fixture = makeFixture(), query = "" } = {}) {
  const server = await startFixtureServer({ fixture });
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

test("detail overlay: dialog geometry & typography, inert shell, focus trap, ←→ cycle, Esc restores trigger focus", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await page.clickSelector("#openDetail");
    await waitDetail(page, "上证指数");
    const g = await page.evaluate(() => {
      const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      const style = (sel) => getComputedStyle(document.querySelector(sel));
      const detail = document.querySelector("#detail");
      const shell = document.querySelector("#shell");
      return {
        innerWidth, innerHeight,
        detail: rect("#detail"), chart: rect("#detailChart"), plotBox: rect(".detail-plot"), legendBox: rect("#detailLegend"),
        hidden: detail.hidden, role: detail.getAttribute("role"), modal: detail.getAttribute("aria-modal"),
        labelledby: detail.getAttribute("aria-labelledby"), describedby: detail.getAttribute("aria-describedby"), tabindex: detail.getAttribute("tabindex"),
        shellInert: shell.inert === true || shell.hasAttribute("inert"), shellAriaHidden: shell.getAttribute("aria-hidden"),
        active: document.activeElement ? document.activeElement.id : null,
        name: document.querySelector("#detailName").textContent.trim(), code: document.querySelector("#detailCode").textContent.trim(),
        nameStyle: { fontSize: style("#detailName").fontSize, fontWeight: style("#detailName").fontWeight },
        price: document.querySelector("#detailPrice").textContent.trim(),
        priceStyle: { fontSize: style("#detailPrice").fontSize, fontWeight: style("#detailPrice").fontWeight, lineHeight: style("#detailPrice").lineHeight, color: style("#detailPrice").color },
        delta: document.querySelector("#detailDelta").textContent.replace(/\s+/g, ""), pct: document.querySelector("#detailPct").textContent.trim(),
        plot: rect("#detailPlotSvg"), vol: rect("#detailVolSvg"), axis: rect("#detailPriceAxis"), timeAxis: rect("#detailTimeAxis"), stats: rect("#detailStats"), foot: rect("#detailFoot"),
        dt: Array.from(document.querySelectorAll("#detailStats dt")).map((el) => el.textContent.trim()),
        dd: Array.from(document.querySelectorAll("#detailStats dd")).map((el) => el.textContent.trim().replace(/\s+/g, "")),
        axisTicks: Array.from(document.querySelectorAll("#detailPriceAxis *")).map((el) => el.textContent.trim()).filter(Boolean),
        footText: document.querySelector("#detailFoot").textContent.replace(/\s+/g, " ").trim(),
        position: document.querySelector("#detailPosition").textContent.trim(),
        legend: document.querySelector("#detailLegend").textContent.replace(/\s+/g, " ").trim(),
        legendMode: document.querySelector("#detailLegendMode")?.textContent.trim() ?? null,
        chartRole: document.querySelector("#detailChart").getAttribute("role"),
        chartLabel: document.querySelector("#detailChart").getAttribute("aria-label"),
        linePressed: document.querySelector("#detailModeLine").getAttribute("aria-pressed"),
        candlePressed: document.querySelector("#detailModeCandle").getAttribute("aria-pressed"),
        statCount: document.querySelectorAll("#detailStats .stat").length,
        bodyView: document.body.dataset.view,
        crosshairHidden: document.querySelector("#crosshairLayer").hidden,
      };
    });
    assert.ok(Math.abs(g.detail.x) <= 0.75 && Math.abs(g.detail.y) <= 0.75 && Math.abs(g.detail.w - g.innerWidth) <= 0.75 && Math.abs(g.detail.h - g.innerHeight) <= 0.75, "detail dialog fills the viewport: " + JSON.stringify({ detail: g.detail, innerWidth: g.innerWidth, innerHeight: g.innerHeight }));
    assert.equal(g.hidden, false);
    assert.equal(g.role, "dialog");
    assert.equal(g.modal, "true");
    assert.equal(g.labelledby, "detailName");
    assert.equal(g.describedby, "detailQuoteSummary");
    assert.equal(g.tabindex, "-1");
    assert.equal(g.shellInert, true, "#shell must be inert while detail is open");
    assert.equal(g.shellAriaHidden, "true");
    assert.equal(g.active, "detail", "initial focus belongs to the detail dialog");
    assert.equal(g.name, "上证指数");
    assert.equal(g.code, "SH · 000001");
    assert.deepEqual(g.nameStyle, { fontSize: "18px", fontWeight: "700" });
    assert.equal(g.price, "3619.74");
    assert.deepEqual(g.priceStyle, { fontSize: "42px", fontWeight: "800", lineHeight: "42px", color: EXPECTED_BY_CODE.sh000001.color });
    assert.equal(g.delta, "▲+3.70");
    assert.equal(g.pct, "+0.10%");
    // Fluid detail geometry: SVG follows the measured plot box, parts stack without overlap, footer stays in the dialog.
    assert.ok(g.plotBox.w > 0 && g.plotBox.h > 0 && Math.abs(g.plot.w - g.plotBox.w) <= 1.5 && Math.abs(g.plot.h - g.plotBox.h) <= 1.5, "detail SVG matches its measured .detail-plot container: " + JSON.stringify({ svg: g.plot, container: g.plotBox }));
    assert.ok(g.vol.w > 0 && Math.abs(g.vol.w - g.plot.w) <= 1.5 && g.vol.h > 0 && g.vol.y >= g.plot.y + g.plot.h - 0.75, "volume SVG sits below the plot and shares its measured width");
    assert.ok(g.axis.w > 0 && g.axis.h > 0 && g.axis.x >= g.plot.x + g.plot.w - 0.75 && Math.abs(g.axis.h - g.plot.h) <= 1.5, "price axis sits to the right of the plot");
    assert.ok(g.timeAxis.w > 0 && g.timeAxis.h > 0 && g.timeAxis.y >= g.vol.y + g.vol.h - 0.75, "time axis sits below the volume SVG");
    assert.ok(Math.abs(g.axis.x + g.axis.w - (g.chart.x + g.chart.w)) <= 1.5 || g.axis.x + g.axis.w <= g.chart.x + g.chart.w + 0.75, "price axis stays inside the detail chart");
    assert.ok(g.legendBox.bottom <= g.chart.top + 1.5, "detail legend overlaps the chart: " + JSON.stringify({ legend: g.legendBox, chart: g.chart }));
    assert.ok(g.chart.bottom <= g.stats.y + 1.5, "detail chart overlaps stats");
    assert.ok(g.stats.w > 0 && g.stats.h > 0 && g.stats.x >= 0 && g.stats.x + g.stats.w <= g.innerWidth + 0.75, "detail stats stay inside viewport width");
    assert.ok(g.stats.y + g.stats.h <= g.foot.y + 1.5, "detail stats overlap footer");
    assert.ok(g.foot.h > 0 && g.foot.y >= 0 && g.foot.y + g.foot.h <= g.innerHeight + 0.5, "#detailFoot stays inside the viewport bottom");
    assert.ok(g.plot.h >= 8, "detail plot has usable height: " + g.plot.h);
    assert.deepEqual(g.dt, ["今开", "最高", "最低", "昨收", "成交量", "成交额", "振幅", "时间"]);
    assert.deepEqual(g.dd, EXPECTED_BY_CODE.sh000001.detailStats);
    assert.equal(g.statCount, 8);
    assert.deepEqual(g.axisTicks, EXPECTED_BY_CODE.sh000001.axisTicks);
    assert.ok(g.footText.includes("Esc") && g.footText.includes("切换自选"), "detail footer hints: " + g.footText);
    assert.equal(g.position, "1 / 3");
    assert.ok(g.legend.includes("价格") && g.legend.includes("均价") && g.legend.includes("昨收"), "detail legend: " + g.legend);
    assert.equal(g.chartRole, "img");
    assert.ok(/上证指数/.test(g.chartLabel) && /分时/.test(g.chartLabel), "detail chart label: " + g.chartLabel);
    assert.equal(g.linePressed, "true");
    assert.equal(g.candlePressed, "false");
    assert.equal(g.crosshairHidden, true);
    assert.equal(g.bodyView, "detail");
    const fonts = await visibleTextFonts(page);
    assert.deepEqual(fonts.offenders, []);
    await assertNoPageOverflow(page);

    // Focus trap: Tab/Shift+Tab stay within [prev, next, line, candle, close].
    const seen = [];
    for (let index = 0; index < 5; index += 1) {
      await page.press("Tab");
      seen.push(await page.evaluate(() => document.activeElement ? document.activeElement.id : null));
    }
    assert.deepEqual([...new Set(seen)].sort(), ["detailClose", "detailModeCandle", "detailModeLine", "detailNext", "detailPrev"], "Tab cycles through the five detail controls: " + JSON.stringify(seen));
    await page.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.id), seen[0], "Tab wraps inside the detail dialog");
    await page.press("Tab", { shift: true });
    assert.equal(await page.evaluate(() => document.activeElement.id), seen[4], "Shift+Tab wraps backwards");
    assert.equal(seen[0], "detailPrev", "first Tab from #detail lands on #detailPrev");

    // ArrowRight cycles by the live watchlist order and keeps focus inside the dialog.
    await page.press("ArrowRight");
    await page.waitFor(() => document.querySelector("#detailName").textContent.trim() === "科创50", { label: "ArrowRight selects 科创50" });
    let state = await page.evaluate(() => ({
      name: document.querySelector("#detailName").textContent.trim(),
      code: document.querySelector("#detailCode").textContent.trim(),
      price: document.querySelector("#detailPrice").textContent.trim(),
      priceColor: getComputedStyle(document.querySelector("#detailPrice")).color,
      delta: document.querySelector("#detailDelta").textContent.replace(/\s+/g, ""),
      pct: document.querySelector("#detailPct").textContent.trim(),
      position: document.querySelector("#detailPosition").textContent.trim(),
      focused: document.querySelector("#focused").dataset.code,
      current: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.querySelector(".row-pick").getAttribute("aria-current")),
      activeInsideDetail: Boolean(document.activeElement && document.activeElement.closest("#detail")),
      label: document.querySelector("#detailChart").getAttribute("aria-label"),
      stats: Array.from(document.querySelectorAll("#detailStats dd")).map((el) => el.textContent.trim().replace(/\s+/g, "")),
      axisTicks: Array.from(document.querySelectorAll("#detailPriceAxis *")).map((el) => el.textContent.trim()).filter(Boolean),
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      closeLabel: document.querySelector("#detailNext").getAttribute("aria-label"),
    }));
    assert.equal(state.name, "科创50");
    assert.equal(state.code, "SH · 000688");
    assert.equal(state.price, "1320.50");
    assert.equal(state.priceColor, EXPECTED_BY_CODE.sh000688.color);
    assert.equal(state.delta, "▼-19.50");
    assert.equal(state.pct, "-1.46%");
    assert.equal(state.position, "2 / 3");
    assert.equal(state.focused, "sh000688");
    assert.deepEqual(state.current, [null, "true", null]);
    assert.equal(state.activeInsideDetail, true, "focus must stay inside detail when cycling stocks");
    assert.match(state.label, /科创50/);
    assert.deepEqual(state.stats, EXPECTED_BY_CODE.sh000688.detailStats);
    assert.deepEqual(state.axisTicks, EXPECTED_BY_CODE.sh000688.axisTicks);
    assert.ok(state.live.length > 0, "cycling stocks announces the new focus");
    assert.ok(state.closeLabel && /创业板指/.test(state.closeLabel), "next arrow label previews the next stock: " + state.closeLabel);
    if (artifacts) {
      const buffer = await page.screenshot();
      assert.deepEqual(pngSize(buffer), { width: 1276, height: 720 });
      saveScreenshot(artifacts, "v3-detail", buffer);
    }
    await page.press("ArrowRight");
    await page.waitFor(() => document.querySelector("#detailName").textContent.trim() === "创业板指", { label: "ArrowRight selects 创业板指" });
    assert.equal(await page.evaluate(() => document.querySelector("#detailPosition").textContent.trim()), "3 / 3");
    await page.press("ArrowRight");
    await page.waitFor(() => document.querySelector("#detailName").textContent.trim() === "上证指数", { label: "ArrowRight wraps to 上证指数" });
    assert.equal(await page.evaluate(() => document.querySelector("#detailPosition").textContent.trim()), "1 / 3");
    await page.press("ArrowLeft");
    await page.waitFor(() => document.querySelector("#detailName").textContent.trim() === "创业板指", { label: "ArrowLeft wraps backwards to 创业板指" });
    assert.equal(await page.evaluate(() => document.querySelector("#detailPosition").textContent.trim()), "3 / 3");

    // 1/2 inside detail switch both legend groups; 16 candle bodies drawn.
    await page.press("2");
    await page.waitFor(() => document.querySelector("#detailModeCandle").getAttribute("aria-pressed") === "true", { label: "detail candle mode" });
    const candle = await page.evaluate(() => ({
      detailCandle: document.querySelector("#detailModeCandle").getAttribute("aria-pressed"),
      focusCandle: document.querySelector("#focusModeCandle").getAttribute("aria-pressed"),
      focusLine: document.querySelector("#focusModeLine").getAttribute("aria-pressed"),
      detailLine: document.querySelector("#detailModeLine").getAttribute("aria-pressed"),
      legend: document.querySelector("#detailLegend").textContent.replace(/\s+/g, " ").trim(),
      label: document.querySelector("#detailChart").getAttribute("aria-label"),
      rects: document.querySelectorAll("#detailPlotSvg rect").length,
      plot: (() => { const r = document.querySelector("#detailPlotSvg").getBoundingClientRect(); return { w: r.width, h: r.height }; })(),
      plotBox: (() => { const r = document.querySelector(".detail-plot").getBoundingClientRect(); return { w: r.width, h: r.height }; })(),
      storage: localStorage.getItem("atoll-astock-mode"),
      modeHint: document.querySelector("#modeHint").textContent.trim(),
    }));
    assert.equal(candle.detailCandle, "true");
    assert.equal(candle.focusCandle, "true");
    assert.equal(candle.focusLine, "false");
    assert.equal(candle.detailLine, "false");
    assert.ok(candle.legend.includes("红涨") && candle.legend.includes("绿跌"), "candle detail legend: " + candle.legend);
    assert.match(candle.label, /K\s*线/);
    assert.ok(candle.rects >= 16, "detail candle chart draws 16 bodies, got " + candle.rects);
    assert.ok(candle.plotBox.w > 0 && candle.plotBox.h > 0 && Math.abs(candle.plot.w - candle.plotBox.w) <= 1.5 && Math.abs(candle.plot.h - candle.plotBox.h) <= 1.5, "candle detail SVG follows the measured container: " + JSON.stringify({ svg: candle.plot, container: candle.plotBox }));
    assert.equal(candle.storage, "candle");

    // Esc closes, removes inert/aria-hidden and returns focus to #openDetail (the trigger).
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#detail").hidden, { label: "detail closed" });
    const closed = await page.evaluate(() => ({
      shellInert: document.querySelector("#shell").inert === true || document.querySelector("#shell").hasAttribute("inert"),
      shellAriaHidden: document.querySelector("#shell").getAttribute("aria-hidden"),
      activeId: document.activeElement ? document.activeElement.id : null,
      bodyView: document.body.dataset.view,
      focused: document.querySelector("#focused").dataset.code,
      focusMode: document.querySelector("#focusModeCandle").getAttribute("aria-pressed"),
      focusedPct: document.querySelector("#focusedPct").textContent.trim(),
    }));
    assert.equal(closed.shellInert, false);
    assert.equal(closed.shellAriaHidden, null);
    assert.equal(closed.activeId, "openDetail", "Esc restores focus to the #openDetail trigger");
    assert.equal(closed.bodyView, "main");
    assert.equal(closed.focused, "sz399006", "the stock cycled to inside detail stays selected in the list");
    assert.equal(closed.focusMode, "true", "candle mode chosen inside detail stays active");
    assert.equal(closed.focusedPct, "0.00%");
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("detail crosshair: ?detail&crosshair=0.2 shows clamped tooltip at 10:18; pointer moves track and pointerleave hides", { skip, timeout: 45000 }, async () => {
  const app = await openApp({ query: QUERY.detailSh });
  const { page, server } = app;
  try {
    await waitDetail(page, "上证指数");
    await page.waitFor(() => !document.querySelector("#crosshairLayer").hidden, { label: "preview crosshair shown" });
    const tip = await page.evaluate(() => {
      const layer = document.querySelector("#crosshairLayer");
      const line = document.querySelector("#crosshairLine");
      const tipEl = document.querySelector("#crosshairTip");
      const layerRect = layer.getBoundingClientRect();
      const tipRect = tipEl.getBoundingClientRect();
      const lineRect = line.getBoundingClientRect();
      return {
        hidden: layer.hidden,
        text: tipEl.textContent.replace(/\s+/g, " ").trim(),
        lineLeft: parseFloat(line.style.left),
        linePageX: lineRect.x + lineRect.width / 2,
        tipLeft: parseFloat(tipEl.style.left), tipTop: parseFloat(tipEl.style.top),
        tipInside: tipRect.left >= layerRect.left - 1 && tipRect.right <= layerRect.right + 1 && tipRect.top >= layerRect.top - 1 && tipRect.bottom <= layerRect.bottom + 1,
        layer: { x: layerRect.x, y: layerRect.y, w: layerRect.width, h: layerRect.height },
        innerWidth, innerHeight,
        rows: document.querySelectorAll("#watchRows .row").length,
      };
    });
    assert.equal(tip.hidden, false);
    assert.ok(tip.text.includes(CROSSHAIR_20.time), "tooltip shows 10:18 at ratio 0.2: " + tip.text);
    assert.ok(tip.text.includes(CROSSHAIR_20.priceText), "tooltip shows the point price: " + tip.text);
    assert.ok(tip.layer.w > 0 && tip.layer.h > 0, "crosshair layer has measured size");
    assert.ok(Math.abs(tip.lineLeft - 0.2 * tip.layer.w) <= 4, "crosshair x at 20% of the measured layer width: " + JSON.stringify({ lineLeft: tip.lineLeft, layerW: tip.layer.w }));
    assert.ok(Math.abs(tip.linePageX - (tip.layer.x + 0.2 * tip.layer.w)) <= 4, "crosshair page x matches layer.x + 20%: " + tip.linePageX);
    assert.equal(tip.tipInside, true, "tooltip is clamped inside the measured crosshair layer");
    assert.ok(tip.tipLeft >= 0 && tip.tipTop >= 0);
    assert.ok(tip.layer.x >= 0 && tip.layer.y >= 0 && tip.layer.x + tip.layer.w <= tip.innerWidth + 0.75 && tip.layer.y + tip.layer.h <= tip.innerHeight + 0.75, "crosshair layer stays inside the viewport");
    assert.equal(tip.rows, 3);

    // Move the real pointer to the middle of the plot: tooltip updates to the 11:30 boundary.
    await page.moveMouse(tip.layer.x + 0.5 * tip.layer.w, tip.layer.y + tip.layer.h * 0.5);
    await page.waitFor((layerW) => { const line = document.querySelector("#crosshairLine"); return Math.abs(parseFloat(line.style.left) - layerW * 0.5) < 10; }, { args: [tip.layer.w], label: "pointer move updates crosshair" });
    const moved = await page.evaluate(() => ({
      text: document.querySelector("#crosshairTip").textContent.replace(/\s+/g, " ").trim(),
      lineLeft: parseFloat(document.querySelector("#crosshairLine").style.left),
      hidden: document.querySelector("#crosshairLayer").hidden,
      tip: (() => { const t = document.querySelector("#crosshairTip").getBoundingClientRect(); const l = document.querySelector("#crosshairLayer").getBoundingClientRect(); return { inside: t.left >= l.left - 1 && t.right <= l.right + 1 && t.top >= l.top - 1 && t.bottom <= l.bottom + 1 }; })(),
    }));
    assert.equal(moved.hidden, false);
    assert.notEqual(moved.text, tip.text);
    assert.ok(/11:30|13:00/.test(moved.text), "tooltip at 50% snaps to the 11:30/13:00 boundary: " + moved.text);
    assert.ok(Math.abs(moved.lineLeft - tip.layer.w * 0.5) <= 10, "crosshair at 50% of the measured layer width: " + JSON.stringify({ lineLeft: moved.lineLeft, layerW: tip.layer.w }));
    assert.equal(moved.tip.inside, true);

    // Real pointer leaving the chart hides the crosshair.
    await page.moveMouse(320, 370);
    await page.waitFor(() => document.querySelector("#crosshairLayer").hidden, { label: "pointerleave hides crosshair" });
    // Mode switch does not crash and detail remains intact.
    await page.press("1");
    assert.equal(await page.evaluate(() => document.querySelector("#detailModeLine").getAttribute("aria-pressed")), "true");
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("deep links: unknown ?detail is ignored; combined ?mode=candle&detail=sh000688&crosshair=0.5 opens with both states", { skip, timeout: 45000 }, async () => {
  const ignored = await openApp({ query: QUERY.missingDetail });
  try {
    await waitReady(ignored.page, { rows: 3 });
    await sleep(120);
    const state = await ignored.page.evaluate(() => ({
      detailHidden: document.querySelector("#detail").hidden,
      shellInert: document.querySelector("#shell").inert === true,
      focused: document.querySelector("#focused").dataset.code,
      focusedName: document.querySelector("#focusedName").textContent.trim(),
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      crosshairHidden: document.querySelector("#crosshairLayer").hidden,
    }));
    assert.equal(state.detailHidden, true, "?detail for a code outside the watchlist must be ignored");
    assert.equal(state.shellInert, false);
    assert.equal(state.focused, "sh000001");
    assert.equal(state.focusedName, "上证指数");
    assert.deepEqual(state.rows, ["sh000001", "sh000688", "sz399006"]);
    assert.equal(state.crosshairHidden, true);
    await assertClean(ignored.page);
  } finally {
    await closeApp(ignored);
  }

  const combined = await openApp({ query: QUERY.combined });
  try {
    await waitDetail(combined.page, "科创50");
    await combined.page.waitFor(() => !document.querySelector("#crosshairLayer").hidden, { label: "combined preview crosshair" });
    const state = await combined.page.evaluate(() => ({
      detail: document.querySelector("#detail").hidden,
      position: document.querySelector("#detailPosition").textContent.trim(),
      detailCandle: document.querySelector("#detailModeCandle").getAttribute("aria-pressed"),
      focusCandle: document.querySelector("#focusModeCandle").getAttribute("aria-pressed"),
      detailLine: document.querySelector("#detailModeLine").getAttribute("aria-pressed"),
      plotRects: document.querySelectorAll("#detailPlotSvg rect").length,
      lineLeft: parseFloat(document.querySelector("#crosshairLine").style.left),
      layerW: document.querySelector("#crosshairLayer").getBoundingClientRect().width,
      tip: document.querySelector("#crosshairTip").textContent.replace(/\s+/g, " ").trim(),
      storage: localStorage.getItem("atoll-astock-mode"),
      focused: document.querySelector("#focused").dataset.code,
      current: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.querySelector(".row-pick").getAttribute("aria-current")),
    }));
    assert.equal(state.detail, false);
    assert.equal(state.position, "2 / 3");
    assert.equal(state.detailCandle, "true");
    assert.equal(state.focusCandle, "true");
    assert.equal(state.detailLine, "false");
    assert.ok(state.plotRects >= 16, "combined URL draws candle bodies, got " + state.plotRects);
    // Candle crosshair snaps to slot centres: ratio 0.5 selects slot 8 -> (8 + 0.5) / 16 * 552 = 293.25.
    assert.ok(Math.abs(state.lineLeft - ((8 + 0.5) / 16) * state.layerW) <= 8, "candle crosshair snaps to a slot centre in the measured layer: " + JSON.stringify({ lineLeft: state.lineLeft, layerW: state.layerW }));
    assert.ok(/11:30|13:00/.test(state.tip), "tooltip at 50%: " + state.tip);
    assert.equal(state.focused, "sh000688");
    assert.deepEqual(state.current, [null, "true", null]);
    await assertClean(combined.page);
  } finally {
    await closeApp(combined);
  }
});

test("detail header: 贵州茅台 and 沪深300ETF are shown in full (no ellipsis/clipping), head row has no overflow and controls stay inside the viewport", { skip, timeout: 30000 }, async () => {
  const app = await openApp({ fixture: makeSnapshot({ items: [itemFor("sh600519"), itemFor("sh510300")] }) });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 2 });
    const measureHead = () => page.evaluate(() => {
      const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; };
      const name = document.querySelector("#detailName");
      const title = document.querySelector(".detail-title");
      const head = document.querySelector(".detail-head");
      const nameStyle = getComputedStyle(name);
      const titleStyle = getComputedStyle(title);
      const headRect = rect(head);
      const children = Array.from(head.children).map((el) => ({ cls: el.className || el.id, rect: rect(el), right: rect(el).right }));
      return {
        innerWidth,
        name: name.textContent.trim(),
        nameScrollWidth: name.scrollWidth, nameClientWidth: name.clientWidth,
        nameScrollHeight: name.scrollHeight, nameClientHeight: name.clientHeight,
        nameRect: rect(name), nameOverflow: nameStyle.overflow, nameTextOverflow: nameStyle.textOverflow,
        titleMaxWidth: titleStyle.maxWidth, nameMaxWidth: nameStyle.maxWidth,
        titleScrollWidth: title.scrollWidth, titleClientWidth: title.clientWidth,
        headRect, headScrollWidth: head.scrollWidth, headClientWidth: head.clientWidth,
        children,
        price: document.querySelector("#detailPrice").textContent.trim(),
        priceRect: rect(document.querySelector("#detailPrice")),
        code: document.querySelector("#detailCode").textContent.trim(),
        closeRect: rect(document.querySelector("#detailClose")),
        segRect: rect(document.querySelector(".detail-head .seg")),
      };
    });
    await page.clickSelector('#watchRows .row[data-code="sh600519"] .row-pick');
    await page.waitFor(() => document.querySelector("#focused").dataset.code === "sh600519", { label: "茅台 selected" });
    await page.press("Enter");
    await waitDetail(page, "贵州茅台");
    let m = await measureHead();
    assert.equal(m.name, "贵州茅台");
    assert.equal(m.price, "1688.00");
    assert.equal(m.code, "SH · 600519");
    assert.ok(m.nameScrollWidth <= m.nameClientWidth + 1, "贵州茅台 must not be clipped: scrollWidth " + m.nameScrollWidth + " > clientWidth " + m.nameClientWidth);
    assert.ok(m.titleScrollWidth <= m.titleClientWidth + 1, "detail title box must not clip 贵州茅台");
    assert.ok(m.headScrollWidth <= m.headClientWidth + 1, "detail head must not overflow horizontally");
    for (const child of m.children) assert.ok(child.rect.right <= m.headRect.right + 0.75, "head child overflows the head row: " + child.cls + " right=" + child.right);
    assert.ok(m.headRect.right <= m.innerWidth + 0.75 && m.closeRect.x >= m.headRect.x - 0.75 && m.closeRect.right <= m.headRect.right + 0.75, "close button stays inside the fluid detail head/viewport, got " + JSON.stringify({ close: m.closeRect, head: m.headRect, innerWidth: m.innerWidth }));
    assert.ok(m.priceRect.right <= m.segRect.x + 0.5, "price does not overlap the mode seg control");
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#detail").hidden, { label: "detail closed" });

    await page.clickSelector('#watchRows .row[data-code="sh510300"] .row-pick');
    await page.waitFor(() => document.querySelector("#focused").dataset.code === "sh510300", { label: "ETF selected" });
    // The second row is the last row; Enter opens detail for the selected ETF.
    await page.press("Enter");
    await waitDetail(page, "沪深300ETF");
    m = await measureHead();
    assert.equal(m.name, "沪深300ETF");
    assert.equal(m.code, "SH · 510300");
    assert.equal(m.price, "4.12");
    assert.ok(m.nameScrollWidth <= m.nameClientWidth + 1, "沪深300ETF must not be ellipsized: scrollWidth " + m.nameScrollWidth + " > clientWidth " + m.nameClientWidth);
    assert.ok(m.nameMaxWidth === "none" || parseFloat(m.nameMaxWidth) > 0, "detail title has a valid fluid/max width constraint: " + m.nameMaxWidth);
    assert.ok(m.titleScrollWidth <= m.titleClientWidth + 1, "detail title box must not clip 沪深300ETF");
    assert.ok(m.headScrollWidth <= m.headClientWidth + 1, "ETF detail head must not overflow horizontally");
    for (const child of m.children) assert.ok(child.rect.right <= m.headRect.right + 0.75, "head child overflows the head row: " + child.cls + " right=" + child.right);
    assert.ok(m.headRect.right <= m.innerWidth + 0.75 && m.closeRect.x >= m.headRect.x - 0.75 && m.closeRect.right <= m.headRect.right + 0.75, "close button stays inside the fluid detail head with the ETF header");
    assert.ok(m.priceRect.right <= m.segRect.x + 0.5, "ETF price does not overlap the mode seg control");
    const headerText = await page.evaluate(() => document.querySelector(".detail-head").innerText.replace(/\s+/g, " ").trim());
    assert.ok(headerText.includes("沪深300ETF") && headerText.includes("SH · 510300") && headerText.includes("4.12"), "ETF header text: " + headerText);
    await assertNoPageOverflow(page);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});
