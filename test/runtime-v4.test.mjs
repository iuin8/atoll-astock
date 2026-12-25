// v4 adaptive-container acceptance: fluid multi-viewport layout, dynamic resize,
// content-driven shape reporting, detail/search usability and internal list scrolling.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { findChrome, launchBrowser, sleep } from "./support/chrome.mjs";
import { startFixtureServer } from "./support-v3/server.mjs";
import { makeFixture, makeSnapshot, makeManyItems, itemFor } from "./support-v3/fixture.mjs";
import { waitReady, waitDetail, assertClean, assertLocalRequestsOnly, assertNoPageOverflow, waitPutCount, handleCenter, rowCenter } from "./support-v3/ui.mjs";

const chromePath = findChrome();
const skip = chromePath ? false : "未找到本机 Chrome/Chromium（可用 ATOLL_CHROME 指定）；跳过 headless 验收";
let browser = null;
before(async () => { if (!skip) browser = await launchBrowser({ executable: chromePath }); });
after(async () => { if (browser) await browser.close(); });

async function openApp({ width = 638, height = 400, dpr = 2, fixture = makeFixture(), query = "" } = {}) {
  const server = await startFixtureServer({ fixture });
  const page = await browser.newPage({ width, height, dpr, timezoneId: "Asia/Shanghai" });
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

async function settle(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await sleep(60);
}
async function setViewport(page, width, height, dpr = 2) {
  await page.setViewport(width, height, dpr);
  await page.waitFor((w, h) => window.innerWidth === w && window.innerHeight === h, { args: [width, height], label: "viewport " + width + "x" + height });
  await settle(page);
  await page.waitFor(() => {
    const plot = document.querySelector("#focusPlot");
    const svg = document.querySelector("#focusPlotSvg");
    if (!plot || !svg) return false;
    const pr = plot.getBoundingClientRect();
    const sr = svg.getBoundingClientRect();
    return pr.width > 0 && pr.height > 0 && sr.width > 0 && sr.height > 0 && Math.abs(sr.width - pr.width) <= 1.5 && Math.abs(sr.height - pr.height) <= 1.5;
  }, { timeoutMs: 2500, label: "focus chart measured for " + width + "x" + height });
}
async function waitLayoutCount(server, count, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (server.ctx.layoutRequests.length >= count) return server.ctx.layoutRequests[count - 1];
    if (server.ctx.layoutInvalid.length) throw new Error("invalid layout post reached fixture server: " + JSON.stringify(server.ctx.layoutInvalid));
    await sleep(20);
  }
  throw new Error("timed out waiting for layout report #" + count + "; got " + JSON.stringify(server.ctx.layoutRequests.map((r) => r.shape)));
}
async function waitLayoutShape(server, shape, { afterCount = 0, timeoutMs = 6000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = server.ctx.layoutRequests.slice(afterCount).find((r) => r.shape === shape);
    if (found) return found;
    if (server.ctx.layoutInvalid.length) throw new Error("invalid layout post reached fixture server: " + JSON.stringify(server.ctx.layoutInvalid));
    await sleep(20);
  }
  throw new Error("timed out waiting for layout shape " + shape + "; got " + JSON.stringify(server.ctx.layoutRequests.map((r) => ({ shape: r.shape, after: r.viewportHeight }))));
}

const FLUID_MEASURE = () => {
  const box = (selector) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom,
      clientWidth: el.clientWidth, clientHeight: el.clientHeight, scrollWidth: el.scrollWidth, scrollHeight: el.scrollHeight,
      overflowY: cs.overflowY, overflowX: cs.overflowX, display: cs.display, visibility: cs.visibility,
      viewBox: el.getAttribute ? el.getAttribute("viewBox") : null,
      attrW: el.getAttribute ? el.getAttribute("width") : null, attrH: el.getAttribute ? el.getAttribute("height") : null,
    };
  };
  return {
    innerWidth, innerHeight, dpr: devicePixelRatio,
    compact: document.body.classList.contains("compact-focus"),
    scrolling: { w: document.scrollingElement.scrollWidth, h: document.scrollingElement.scrollHeight },
    body: { w: document.body.scrollWidth, h: document.body.scrollHeight },
    topbar: box("#topbar"), footer: box("#footer"), workspace: box("#workspace"),
    watchPane: box("#watchPane"), focusPane: box("#focusPane"),
    listHead: box(".list-head"), watchlist: box("#watchlist"), addRow: box("#addRowBtn"),
    focusHead: box(".focus-head"), focusQuote: box(".focus-quote"), focusLegend: box("#focusLegend"),
    focusChart: box("#focusChart"), focusPlot: box("#focusPlot"), focusPlotSvg: box("#focusPlotSvg"),
    focusVol: box("#focusVolSvg"), focusTimeAxis: box("#focusTimeAxis"), focusStats: box("#focusStats"),
    focusStatsCells: Array.from(document.querySelectorAll("#focusStats .stat")).map((el) => {
      const r = el.getBoundingClientRect();
      const dt = el.querySelector("dt");
      const dd = el.querySelector("dd");
      const dr = dt ? dt.getBoundingClientRect() : null;
      const vr = dd ? dd.getBoundingClientRect() : null;
      return {
        left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height,
        dtTop: dr ? dr.top : null, dtBottom: dr ? dr.bottom : null,
        ddTop: vr ? vr.top : null, ddBottom: vr ? vr.bottom : null,
        ddText: dd ? dd.textContent.trim() : null,
        ddScrollWidth: dd ? dd.scrollWidth : null, ddClientWidth: dd ? dd.clientWidth : null,
        ddScrollHeight: dd ? dd.scrollHeight : null, ddClientHeight: dd ? dd.clientHeight : null,
        cellScrollWidth: el.scrollWidth, cellClientWidth: el.clientWidth,
      };
    }),
    rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => {
      const r = row.getBoundingClientRect();
      return { code: row.dataset.code, x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }),
    plotChildren: document.querySelector("#focusPlotSvg") ? document.querySelector("#focusPlotSvg").querySelectorAll("*").length : 0,
  };
};

function assertIn(box, outer, label, tol = 0.75) {
  assert.ok(box, label + " missing");
  assert.ok(box.left >= outer.left - tol && box.right <= outer.right + tol, label + " horizontally outside parent: " + JSON.stringify({ box: [box.left, box.right], outer: [outer.left, outer.right] }));
  assert.ok(box.top >= outer.top - tol && box.bottom <= outer.bottom + tol, label + " vertically outside parent: " + JSON.stringify({ box: [box.top, box.bottom], outer: [outer.top, outer.bottom] }));
}

function assertFluidLayout(m, vp, label) {
  assert.equal(m.innerWidth, vp.width, label + " innerWidth");
  assert.equal(m.innerHeight, vp.height, label + " innerHeight");
  assert.ok(m.scrolling.w <= m.innerWidth + 1, label + " page horizontal overflow " + m.scrolling.w + " > " + m.innerWidth);
  assert.ok(m.scrolling.h <= m.innerHeight + 1, label + " page vertical overflow " + m.scrolling.h + " > " + m.innerHeight);
  assert.ok(m.body.w <= m.innerWidth + 1 && m.body.h <= m.innerHeight + 1, label + " body overflows " + JSON.stringify(m.body));
  for (const [name, box] of [["topbar", m.topbar], ["footer", m.footer], ["workspace", m.workspace], ["watchPane", m.watchPane], ["focusPane", m.focusPane]]) {
    assert.ok(box && box.w > 0 && box.h > 0, label + " " + name + " has zero size");
    assert.ok(box.left >= -0.5 && box.right <= m.innerWidth + 0.5, label + " " + name + " outside viewport horizontally: " + JSON.stringify([box.left, box.right, m.innerWidth]));
    assert.ok(box.top >= -0.5 && box.bottom <= m.innerHeight + 0.5, label + " " + name + " outside viewport vertically: " + JSON.stringify([box.top, box.bottom, m.innerHeight]));
    assert.notEqual(box.display, "none", label + " " + name + " hidden");
    assert.notEqual(box.visibility, "hidden", label + " " + name + " visibility hidden");
  }
  assert.ok(m.topbar.bottom <= m.workspace.top + 0.75, label + " workspace overlaps topbar: " + JSON.stringify([m.topbar.bottom, m.workspace.top]));
  assert.ok(m.workspace.bottom <= m.footer.top + 0.75, label + " workspace overlaps footer: " + JSON.stringify([m.workspace.bottom, m.footer.top]));
  assert.ok(m.topbar.scrollWidth <= m.topbar.clientWidth + 1, label + " topbar horizontal overflow " + m.topbar.scrollWidth + " > " + m.topbar.clientWidth);
  assert.ok(m.footer.scrollWidth <= m.footer.clientWidth + 1, label + " footer horizontal overflow " + m.footer.scrollWidth + " > " + m.footer.clientWidth);
  for (const [name, box] of [["watchPane", m.watchPane], ["focusPane", m.focusPane]]) {
    assertIn(box, m.workspace, label + " " + name);
    assert.ok(Math.abs(box.top - m.workspace.top) <= 1.5 && Math.abs(box.bottom - m.workspace.bottom) <= 1.5, label + " " + name + " should fill workspace height");
  }
  assert.ok(m.watchPane.w >= 199.5, label + " left pane narrower than 200px: " + m.watchPane.w);
  assert.ok(m.focusPane.w >= 279.5, label + " right pane narrower than 280px: " + m.focusPane.w);
  const gap = m.focusPane.left - m.watchPane.right;
  assert.ok(gap >= 2, label + " panes overlap/touch without gap: " + gap);
  assert.ok(m.watchPane.right <= m.focusPane.left + 0.25, label + " panes overlap");

  assertIn(m.listHead, m.watchPane, label + " list head");
  assertIn(m.watchlist, m.watchPane, label + " watchlist");
  assert.ok(m.watchlist.overflowY === "auto" || m.watchlist.overflowY === "scroll", label + " watchlist must be internally scrollable, overflowY=" + m.watchlist.overflowY);
  assert.ok(m.rows.length >= 3, label + " rows missing");
  let prevBottom = -Infinity;
  for (const [index, row] of m.rows.entries()) {
    assert.ok(Math.abs(row.h - 46) <= 0.75, label + " row " + index + " height should stay 46, got " + row.h);
    assert.ok(row.left >= m.watchPane.left - 0.75 && row.right <= m.watchPane.right + 0.75, label + " row " + index + " outside watch pane");
    assert.ok(row.right - row.left >= Math.min(m.watchlist.clientWidth - 2, 180), label + " row " + index + " does not span the fluid list width");
    assert.ok(row.top >= prevBottom - 0.75, label + " rows overlap at " + index);
    prevBottom = row.bottom;
  }
  assert.ok(m.rows[0].top >= m.watchlist.top - 0.75, label + " first row above list viewport");

  for (const [name, box] of [["focusHead", m.focusHead], ["focusQuote", m.focusQuote], ["focusChart", m.focusChart], ["focusStats", m.focusStats]]) {
    assert.ok(box && box.w > 0 && box.h > 0, label + " " + name + " has zero size");
    assertIn(box, m.focusPane, label + " " + name);
  }
  assert.ok(m.focusHead.bottom <= m.focusQuote.top + 1.5, label + " focus head overlaps quote");
  const legendVisible = Boolean(m.focusLegend && m.focusLegend.w > 0 && m.focusLegend.h > 0);
  if (legendVisible) {
    assertIn(m.focusLegend, m.focusPane, label + " focusLegend");
    assert.ok(m.focusQuote.bottom <= m.focusLegend.top + 1.5, label + " quote overlaps legend");
    assert.ok(m.focusLegend.bottom <= m.focusChart.top + 1.5, label + " legend overlaps chart");
  } else {
    assert.ok(vp.height <= 290, label + " focus legend unexpectedly hidden above the short-viewport breakpoint (height " + vp.height + ")");
    assert.ok(m.focusQuote.bottom <= m.focusChart.top + 1.5, label + " quote overlaps chart while the short-viewport legend is hidden");
  }
  assert.ok(m.focusChart.bottom <= m.focusStats.top + 1.5, label + " chart overlaps stats: " + JSON.stringify([m.focusChart.bottom, m.focusStats.top]));
  assert.ok(m.focusStats.bottom <= m.focusPane.bottom + 0.75, label + " stats overflow the pane");
  assert.ok(m.focusChart.h > 0 && m.focusChart.w > 0, label + " focus chart has no space");
  assert.ok(m.focusChart.scrollHeight <= m.focusChart.clientHeight + 1, label + " #focusChart clips its children: scrollHeight " + m.focusChart.scrollHeight + " > clientHeight " + m.focusChart.clientHeight);
  assert.ok(m.focusPane.scrollWidth <= m.focusPane.clientWidth + 1 && m.focusPane.scrollHeight <= m.focusPane.clientHeight + 1, label + " focus pane overflows: " + JSON.stringify({ sw: m.focusPane.scrollWidth, cw: m.focusPane.clientWidth, sh: m.focusPane.scrollHeight, ch: m.focusPane.clientHeight }));
  for (const [name, box] of [["focusPlot", m.focusPlot], ["focusPlotSvg", m.focusPlotSvg], ["focusVol", m.focusVol], ["focusTimeAxis", m.focusTimeAxis]]) {
    assert.ok(box && box.w > 0 && box.h > 0, label + " " + name + " missing/zero");
    assertIn(box, m.focusChart, label + " " + name, 1.5);
  }
  assert.ok(Math.abs(m.focusPlotSvg.w - m.focusPlot.w) <= 1.5 && Math.abs(m.focusPlotSvg.h - m.focusPlot.h) <= 1.5, label + " focus SVG is not sized to its measured plot container: " + JSON.stringify({ svg: [m.focusPlotSvg.w, m.focusPlotSvg.h], plot: [m.focusPlot.w, m.focusPlot.h] }));
  assert.ok(m.focusPlotSvg.h >= 8, label + " focus plot collapsed below 8px: " + m.focusPlotSvg.h);
  assert.ok(m.focusPlotSvg.scrollWidth <= m.focusPlotSvg.clientWidth + 1 || m.focusPlotSvg.w > 0, "svg sanity");
  assert.ok(m.focusPlotSvg.viewBox, label + " focus plot SVG has no viewBox (chart not measured/drawn)");
  {
    const parts = m.focusPlotSvg.viewBox.trim().split(/\s+/).map(Number);
    assert.ok(parts.length === 4 && parts.every(Number.isFinite), label + " invalid focus viewBox " + m.focusPlotSvg.viewBox);
    assert.ok(parts[2] > 0 && parts[3] > 0, label + " zero focus viewBox " + m.focusPlotSvg.viewBox);
  }
  assert.ok(m.plotChildren > 0, label + " focus plot SVG has no drawn marks");
  // 8 stats cells form a 4-column x 2-row grid; values (including compact stacked cells) must not overflow their cells.
  assert.equal(m.focusStatsCells.length, 8, label + " focus stats should have 8 cells");
  const cellCentersX = [...new Set(m.focusStatsCells.map((cell) => Math.round((cell.left + cell.right) / 2)))];
  const cellCentersY = [...new Set(m.focusStatsCells.map((cell) => Math.round((cell.top + cell.bottom) / 2)))];
  assert.equal(cellCentersX.length, 4, label + " focus stats should have 4 columns, got " + JSON.stringify(cellCentersX));
  assert.equal(cellCentersY.length, 2, label + " focus stats should have 2 rows, got " + JSON.stringify(cellCentersY));
  assert.ok(Math.abs(m.focusStats.h - 48) <= 1, label + " focus stats grid height should stay 48, got " + m.focusStats.h);
  for (const [index, cell] of m.focusStatsCells.entries()) {
    assert.ok(Math.abs(cell.h - 22) <= 0.75, label + " compact/regular stat cell " + index + " height 22, got " + cell.h);
    assert.ok(cell.left >= m.focusStats.left - 0.75 && cell.right <= m.focusStats.right + 0.75 && cell.top >= m.focusStats.top - 0.75 && cell.bottom <= m.focusStats.bottom + 0.75, label + " stat cell " + index + " outside #focusStats");
    assert.ok(cell.ddScrollWidth <= cell.ddClientWidth + 1, label + " stat dd[" + index + "] overflows horizontally: scrollWidth " + cell.ddScrollWidth + " > clientWidth " + cell.ddClientWidth + " text=" + cell.ddText);
    assert.ok(cell.ddScrollHeight <= cell.ddClientHeight + 1, label + " stat dd[" + index + "] overflows vertically: " + cell.ddScrollHeight + " > " + cell.ddClientHeight);
    assert.ok(cell.cellScrollWidth <= cell.cellClientWidth + 1, label + " stat cell " + index + " content overflows: " + cell.cellScrollWidth + " > " + cell.cellClientWidth);
    if (m.compact) {
      assert.ok(cell.ddTop >= cell.dtBottom - 1, label + " compact stat cell " + index + " should stack dt above dd: dtBottom=" + cell.dtBottom + " ddTop=" + cell.ddTop);
      assert.ok(cell.ddBottom <= cell.bottom + 0.75 && cell.dtTop >= cell.top - 0.75, label + " compact stat label/value outside cell " + index);
    }
  }
}

const DETAIL_MEASURE = () => {
  const box = (selector) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom, clientWidth: el.clientWidth, clientHeight: el.clientHeight, scrollWidth: el.scrollWidth, scrollHeight: el.scrollHeight, display: cs.display, visibility: cs.visibility };
  };
  const boxes = (selector) => Array.from(document.querySelectorAll(selector)).map((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { text: el.textContent.trim(), left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height, display: cs.display, visibility: cs.visibility };
  });
  return {
    innerWidth, innerHeight,
    scrolling: { w: document.scrollingElement.scrollWidth, h: document.scrollingElement.scrollHeight },
    body: { w: document.body.scrollWidth, h: document.body.scrollHeight },
    detail: box("#detail"), shell: box(".detail-shell"), head: box(".detail-head"), legend: box("#detailLegend"),
    chart: box("#detailChart"), plot: box(".detail-plot"), plotSvg: box("#detailPlotSvg"), vol: box("#detailVolSvg"),
    priceAxis: box("#detailPriceAxis"), timeAxis: box("#detailTimeAxis"), stats: box("#detailStats"), foot: box("#detailFoot"),
    timeTicks: boxes("#detailTimeAxis .axis-tick").filter((tick) => tick.display !== "none" && tick.visibility !== "hidden" && tick.w > 0 && tick.h > 0),
    priceTicks: boxes("#detailPriceAxis span").filter((tick) => tick.display !== "none" && tick.visibility !== "hidden" && tick.w > 0 && tick.h > 0),
    detailStatCells: Array.from(document.querySelectorAll("#detailStats .stat")).map((el) => {
      const r = el.getBoundingClientRect();
      const dd = el.querySelector("dd");
      const dt = el.querySelector("dt");
      const dr = dt ? dt.getBoundingClientRect() : null;
      const vr = dd ? dd.getBoundingClientRect() : null;
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height, dtTop: dr ? dr.top : null, dtBottom: dr ? dr.bottom : null, ddTop: vr ? vr.top : null, ddBottom: vr ? vr.bottom : null, ddText: dd ? dd.textContent.trim() : null, ddScrollWidth: dd ? dd.scrollWidth : null, ddClientWidth: dd ? dd.clientWidth : null, ddScrollHeight: dd ? dd.scrollHeight : null, ddClientHeight: dd ? dd.clientHeight : null };
    }),
    nameScrollWidth: document.querySelector("#detailName")?.scrollWidth, nameClientWidth: document.querySelector("#detailName")?.clientWidth,
  };
};

function assertDetailFluid(d, vp, label) {
  assert.ok(d.scrolling.w <= d.innerWidth + 1 && d.scrolling.h <= d.innerHeight + 1, label + " page scroll with detail open: " + JSON.stringify(d.scrolling));
  assert.ok(d.body.w <= d.innerWidth + 1 && d.body.h <= d.innerHeight + 1, label + " body overflow with detail open");
  assert.ok(d.detail && Math.abs(d.detail.w - d.innerWidth) <= 0.75 && Math.abs(d.detail.h - d.innerHeight) <= 0.75, label + " detail dialog does not fill viewport: " + JSON.stringify([d.detail.w, d.detail.h, d.innerWidth, d.innerHeight]));
  assert.ok(d.shell.left >= -0.5 && d.shell.right <= d.innerWidth + 0.5 && d.shell.top >= -0.5 && d.shell.bottom <= d.innerHeight + 0.5, label + " detail shell outside viewport");
  for (const [name, box] of [["head", d.head], ["chart", d.chart], ["stats", d.stats], ["foot", d.foot]]) {
    assert.ok(box && box.w > 0 && box.h > 0, label + " detail " + name + " missing/zero");
    assertIn(box, d.shell, label + " detail " + name);
  }
  const detailLegendVisible = Boolean(d.legend && d.legend.w > 0 && d.legend.h > 0 && d.legend.display !== "none" && d.legend.visibility !== "hidden");
  if (detailLegendVisible) {
    assertIn(d.legend, d.shell, label + " detail legend");
    assert.ok(d.head.bottom <= d.legend.top + 1.5, label + " detail header overlaps legend");
    assert.ok(d.legend.bottom <= d.chart.top + 1.5, label + " detail legend overlaps chart");
  } else {
    assert.ok(d.innerHeight <= 290, label + " detail legend unexpectedly hidden above the short-viewport breakpoint (height " + d.innerHeight + ")");
    assert.ok(d.head.bottom <= d.chart.top + 1.5, label + " detail header overlaps chart while short-viewport legend is hidden");
  }
  assert.ok(d.chart.bottom <= d.stats.top + 1.5, label + " detail chart overlaps stats: " + JSON.stringify([d.chart.bottom, d.stats.top]));
  assert.ok(d.stats.bottom <= d.foot.top + 1.5, label + " detail stats overlap footer");
  assert.ok(d.foot.bottom <= d.innerHeight + 0.5, label + " detail footer below viewport");
  assert.ok(d.chart.w > 0 && d.chart.h > 0, label + " detail chart collapsed");
  assert.ok(d.chart.scrollHeight <= d.chart.clientHeight + 1, label + " #detailChart clips its children: scrollHeight " + d.chart.scrollHeight + " > clientHeight " + d.chart.clientHeight);
  for (const [name, box] of [["plot", d.plot], ["plotSvg", d.plotSvg], ["vol", d.vol], ["priceAxis", d.priceAxis], ["timeAxis", d.timeAxis]]) {
    assert.ok(box && box.w > 0 && box.h > 0, label + " detail " + name + " missing/zero");
    assertIn(box, d.chart, label + " detail " + name, 1.5);
  }
  assert.ok(Math.abs(d.plotSvg.w - d.plot.w) <= 1.5 && Math.abs(d.plotSvg.h - d.plot.h) <= 1.5, label + " detail SVG not sized to measured plot: " + JSON.stringify({ svg: [d.plotSvg.w, d.plotSvg.h], plot: [d.plot.w, d.plot.h] }));
  assert.ok(d.plotSvg.h >= 8, label + " detail plot collapsed below 8px: " + d.plotSvg.h);
  assert.ok(d.vol.bottom <= d.timeAxis.top + 1.5, label + " detail volume overlaps the time axis: " + JSON.stringify([d.vol.bottom, d.timeAxis.top]));
  assert.ok(d.timeAxis.bottom <= d.chart.bottom + 0.75, label + " detail time axis extends outside the chart");
  assert.ok(d.priceAxis.scrollHeight <= d.priceAxis.clientHeight + 1, label + " #detailPriceAxis overflows its container: scrollHeight " + d.priceAxis.scrollHeight + " > clientHeight " + d.priceAxis.clientHeight);
  assert.equal(d.detailStatCells.length, 8, label + " detail stats should have 8 cells");
  for (const [index, cell] of d.detailStatCells.entries()) {
    assert.ok(cell.left >= d.stats.left - 0.75 && cell.right <= d.stats.right + 0.75 && cell.top >= d.stats.top - 0.75 && cell.bottom <= d.stats.bottom + 0.75, label + " detail stat cell " + index + " outside #detailStats");
    assert.ok(cell.ddScrollWidth <= cell.ddClientWidth + 1, label + " detail stat dd[" + index + "] overflows horizontally: " + cell.ddScrollWidth + " > " + cell.ddClientWidth + " text=" + cell.ddText);
    assert.ok(cell.ddScrollHeight <= cell.ddClientHeight + 1, label + " detail stat dd[" + index + "] overflows vertically: " + cell.ddScrollHeight + " > " + cell.ddClientHeight);
  }
  assert.ok(d.head.scrollWidth <= d.head.clientWidth + 1, label + " detail head overflows horizontally");
  assert.ok(d.head.left >= d.shell.left - 0.5 && d.head.right <= d.shell.right + 0.5, label + " detail head outside shell");

  // Axis ticks must be laid out inside their own containers (regression: #detailTimeAxis position:static
  // anchored absolute ticks to #detailChart's top, overlapping the price axis top value).
  assert.ok(Array.isArray(d.timeTicks) && d.timeTicks.length >= 3, label + " detail time-axis ticks missing: " + JSON.stringify(d.timeTicks));
  assert.ok(d.timeTicks.some((tick) => tick.text === "09:30") && d.timeTicks.some((tick) => tick.text === "15:00"), label + " detail time-axis ticks lost their labels: " + JSON.stringify(d.timeTicks.map((tick) => tick.text)));
  for (const tick of d.timeTicks) {
    assert.ok(tick.w > 0 && tick.h > 0, label + " time tick '" + tick.text + "' has zero size");
    assert.ok(Math.abs(tick.top - d.timeAxis.top) <= 2, label + " time tick '" + tick.text + "' is not anchored to its own #detailTimeAxis: tick.top=" + tick.top + " timeAxis.top=" + d.timeAxis.top + " chart.top=" + d.chart.top);
    assert.ok(tick.top >= d.timeAxis.top - 1 && tick.bottom <= d.timeAxis.bottom + 1, label + " time tick '" + tick.text + "' vertically outside #detailTimeAxis: tick=[" + tick.top + "," + tick.bottom + "] axis=[" + d.timeAxis.top + "," + d.timeAxis.bottom + "]");
    assert.ok(tick.left >= d.timeAxis.left - 1 && tick.right <= d.timeAxis.right + 1, label + " time tick '" + tick.text + "' horizontally outside #detailTimeAxis: tick=[" + tick.left + "," + tick.right + "] axis=[" + d.timeAxis.left + "," + d.timeAxis.right + "]");
  }
  assert.ok(Array.isArray(d.priceTicks) && d.priceTicks.length >= 2, label + " detail price-axis labels missing: " + JSON.stringify(d.priceTicks));
  for (const tick of d.priceTicks) {
    assert.ok(tick.w > 0 && tick.h > 0, label + " price tick '" + tick.text + "' has zero size");
    assert.ok(tick.left >= d.priceAxis.left - 1 && tick.right <= d.priceAxis.right + 1, label + " price tick '" + tick.text + "' horizontally outside #detailPriceAxis");
    assert.ok(tick.top >= d.priceAxis.top - 1 && tick.bottom <= d.priceAxis.bottom + 1, label + " price tick '" + tick.text + "' vertically outside #detailPriceAxis");
  }
  const axesSeparated = d.priceAxis.bottom <= d.timeAxis.top + 0.75 || d.timeAxis.bottom <= d.priceAxis.top + 0.75 || d.priceAxis.right <= d.timeAxis.left + 0.75 || d.timeAxis.right <= d.priceAxis.left + 0.75;
  assert.ok(axesSeparated, label + " detail price axis overlaps the time-axis region: price=" + JSON.stringify(d.priceAxis) + " time=" + JSON.stringify(d.timeAxis));
  for (const timeTick of d.timeTicks) {
    for (const priceTick of d.priceTicks) {
      const overlaps = timeTick.left < priceTick.right - 0.5 && timeTick.right > priceTick.left + 0.5 && timeTick.top < priceTick.bottom - 0.5 && timeTick.bottom > priceTick.top + 0.5;
      assert.equal(overlaps, false, label + " time tick '" + timeTick.text + "' overlaps price label '" + priceTick.text + "': " + JSON.stringify({ timeTick, priceTick }));
    }
  }
}

test("v4 multi-viewport matrix: no page scroll, topbar/footer in viewport, workspace stacked above footer, panes contained, chart tracks container size; resize never reports a new height", { skip, timeout: 60000 }, async () => {
  const vp = [
    { width: 638, height: 760 }, { width: 638, height: 530 }, { width: 638, height: 400 },
    { width: 638, height: 320 }, { width: 638, height: 300 },
    { width: 560, height: 400 }, { width: 760, height: 650 }, { width: 900, height: 760 },
  ];
  const app = await openApp({ width: 638, height: 760, fixture: makeFixture() });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    const initialLayout = await waitLayoutCount(server, 1);
    assert.equal(initialLayout.shape, 460, "3 rows request the content-driven shape 460 regardless of the 760px viewport");
    assert.equal(initialLayout.desiredShapeHeight, 460);
    const layoutCountAfterInitial = server.ctx.layoutRequests.length;
    await page.waitFor(() => document.querySelector("#focusPlotSvg") && document.querySelector("#focusPlotSvg").querySelectorAll("*").length > 0, { label: "chart drawn" });
    const samples = {};
    for (const size of vp) {
      await setViewport(page, size.width, size.height, 2);
      const label = size.width + "x" + size.height;
      const m = await page.evaluate(FLUID_MEASURE);
      assertFluidLayout(m, size, label);
      assert.ok(m.focusPlotSvg.h > 0, label + " chart height must be positive");
      assert.ok(m.rows.length === 3 && m.rows.every((row) => row.h === 46 || Math.abs(row.h - 46) <= 0.75), label + " row count/height");
      samples[label] = { m, size };
      await assertNoPageOverflow(page);
      await assertClean(page);
    }
    // Chart grows with the container: taller viewport -> taller focus plot; wider viewport -> wider focus plot & panes.
    assert.ok(samples["638x760"].m.focusPlotSvg.h > samples["638x400"].m.focusPlotSvg.h + 4, "focus plot should grow with viewport height: " + JSON.stringify({ tall: samples["638x760"].m.focusPlotSvg.h, short: samples["638x400"].m.focusPlotSvg.h }));
    assert.ok(samples["638x530"].m.focusPlotSvg.h > samples["638x400"].m.focusPlotSvg.h + 2, "530px viewport gives a taller chart than 400px");
    assert.ok(samples["638x320"].m.focusPlotSvg.h < samples["638x400"].m.focusPlotSvg.h, "320px stress viewport shrinks the chart rather than overflowing");
    const narrow = samples["560x400"].m;
    const wide = samples["900x760"].m;
    assert.ok(wide.focusPlotSvg.w > narrow.focusPlotSvg.w + 40, "chart width must follow wider container: " + JSON.stringify({ narrow: narrow.focusPlotSvg.w, wide: wide.focusPlotSvg.w }));
    assert.ok(wide.focusPane.w > narrow.focusPane.w + 40, "right pane expands with viewport width");
    assert.ok(wide.watchPane.w > narrow.watchPane.w, "left pane uses the clamp(200px,37%,280px) fluid width");
    assert.ok(wide.watchPane.w <= 280.5 && narrow.watchPane.w >= 199.5, "left pane stays within clamp bounds");
    // Resizing alone must not trigger layout reports (the page must not derive desired height from innerHeight).
    await sleep(350);
    assert.equal(server.ctx.layoutRequests.length, layoutCountAfterInitial, "window resize must not POST a new desiredShapeHeight");
    assert.deepEqual(server.ctx.layoutRequests.map((r) => r.shape), [460]);
    assert.deepEqual(server.ctx.layoutInvalid, []);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("v4 low-height 638x300 with 16 rows: the list scrolls internally while the page stays fixed; last row and add row are reachable; layout reports shape 760", { skip, timeout: 40000 }, async () => {
  const fixture = makeSnapshot({ items: makeManyItems(16) });
  const app = await openApp({ width: 638, height: 300, fixture });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 16 });
    const layout = await waitLayoutCount(server, 1);
    assert.equal(layout.shape, 760, "16 rows clamp visibleRows to 12 -> desired shape 760");
    const before = await page.evaluate(() => {
      const box = (selector) => { const el = document.querySelector(selector); const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height, clientHeight: el.clientHeight, scrollHeight: el.scrollHeight, scrollTop: el.scrollTop, overflowY: getComputedStyle(el).overflowY }; };
      return { watchlist: box("#watchlist"), watchPane: box("#watchPane"), footer: box("#footer"), topbar: box("#topbar"), first: box('#watchRows .row[data-code="' + document.querySelector("#watchRows .row").dataset.code + '"]'), addRow: box("#addRowBtn"), pageH: document.scrollingElement.scrollHeight, innerHeight };
    });
    assert.ok(before.watchlist.scrollHeight > before.watchlist.clientHeight + 46, "16 rows must overflow the 300px viewport list: " + JSON.stringify({ scrollHeight: before.watchlist.scrollHeight, clientHeight: before.watchlist.clientHeight }));
    assert.ok(before.watchlist.clientHeight > 0, "list viewport must remain usable at 300px height");
    assert.ok(before.watchlist.bottom <= before.watchPane.bottom + 0.75 && before.watchlist.bottom <= before.footer.top + 0.75, "list bottom must stay above footer");
    assert.ok(before.watchlist.scrollHeight + 0 <= 16 * 46 + 46 + 8, "list scrollHeight should contain only rows + add row, not the page: " + before.watchlist.scrollHeight);
    assert.ok(before.pageH <= before.innerHeight + 1, "page must not scroll when the list overflows: " + before.pageH + " > " + before.innerHeight);
    assert.ok(before.addRow.top >= before.watchlist.bottom - 1, "add row is initially below the fold inside the list");
    // Scroll the list (not the page) to the bottom; last row and add row become visible while topbar/footer stay put.
    await page.evaluate(() => { const w = document.querySelector("#watchlist"); w.scrollTop = w.scrollHeight; });
    await page.waitFor(() => { const w = document.querySelector("#watchlist"); const b = document.querySelector("#addRowBtn").getBoundingClientRect(); const r = w.getBoundingClientRect(); return b.bottom <= r.bottom + 1 && b.top >= r.top - 1; }, { timeoutMs: 2000, label: "add row scrolled into view" });
    const after = await page.evaluate(() => {
      const box = (selector) => { const el = document.querySelector(selector); const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height }; };
      const rows = Array.from(document.querySelectorAll("#watchRows .row"));
      const last = rows[rows.length - 1];
      return {
        watchlist: box("#watchlist"), addRow: box("#addRowBtn"), lastRow: box('#watchRows .row[data-code="' + last.dataset.code + '"]'),
        topbar: box("#topbar"), footer: box("#footer"), pageH: document.scrollingElement.scrollHeight, scrollTop: document.scrollingElement.scrollTop, innerHeight,
      };
    });
    assert.ok(after.scrollTop === 0, "the document itself was not scrolled: " + after.scrollTop);
    assert.ok(after.pageH <= after.innerHeight + 1, "scrolling the list does not grow/scroll the document");
    assert.ok(after.lastRow.bottom <= after.watchlist.bottom + 0.75 && after.lastRow.top >= after.watchlist.top - 0.75, "last row is fully reachable inside the list viewport");
    assert.ok(after.addRow.bottom <= after.watchlist.bottom + 1 && after.addRow.top >= after.watchlist.top - 1, "add row is reachable inside the list viewport");
    assert.ok(after.addRow.bottom <= after.footer.top + 1, "add row remains above footer");
    assert.ok(after.footer.bottom <= after.innerHeight + 0.5 && after.topbar.top >= -0.5, "topbar/footer remain in viewport");
    await assertNoPageOverflow(page);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("v4 layout reporting: desiredShapeHeight follows row count (n=3/5/6/10/11 -> 460/484/530/714/760), ignores viewport resize, updates on delete and undo", { skip, timeout: 60000 }, async () => {
  const app = await openApp({ width: 638, height: 300, fixture: makeFixture() });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    const initial = await waitLayoutCount(server, 1);
    assert.equal(initial.shape, 460);
    // Changing the viewport must not alter the report or re-post it.
    await setViewport(page, 638, 760, 2);
    await setViewport(page, 638, 400, 2);
    await sleep(250);
    assert.equal(server.ctx.layoutRequests.length, 1, "viewport resize must not produce a layout report");
    assert.equal(server.ctx.layoutRequests[0].shape, 460);

    const added = [];
    const add = async (index) => {
      const code = "sh" + String(603100 + index);
      const name = "测试股票" + String(index + 1).padStart(2, "0");
      const query = "add" + index;
      server.ctx.searchHandler = async ({ query: q }) => (q === query ? { body: { results: [{ code, name, pinyin: query, type: "GP-A", market: "sh" }] } } : { body: { results: [] } });
      await page.clickSelector("#addBtn");
      await page.waitFor(() => !document.querySelector("#searchOverlay").hidden, { label: "search open for add " + index });
      await page.typeText(query);
      await page.waitFor(() => document.querySelectorAll("#searchResults .search-row[role=option]").length === 1, { label: "search result for " + query });
      const beforeRows = await page.evaluate(() => document.querySelectorAll("#watchRows .row").length);
      await page.press("Enter");
      await page.waitFor((count) => document.querySelectorAll("#watchRows .row").length === count && document.querySelector("#searchOverlay").hidden, { args: [beforeRows + 1], label: "row added " + code });
      await waitPutCount(server, added.length + 1);
      added.push(code);
    };
    // n=4: still visibleRows=5, desired stays 460 (no new height required).
    await add(0);
    // n=5 -> 484
    await add(1);
    await waitLayoutShape(server, 484, { afterCount: 1 });
    // n=6 -> 530 (design's typical value)
    await add(2);
    await waitLayoutShape(server, 530, { afterCount: 1 });
    // n=7..10 -> 576, 622, 668, 714
    await add(3); await waitLayoutShape(server, 576, { afterCount: 1 });
    await add(4); await waitLayoutShape(server, 622, { afterCount: 1 });
    await add(5); await waitLayoutShape(server, 668, { afterCount: 1 });
    await add(6); await waitLayoutShape(server, 714, { afterCount: 1 });
    // n=11 -> clamps visible rows at 12 -> 760
    await add(7);
    const maxReport = await waitLayoutShape(server, 760, { afterCount: 1 });
    assert.equal(maxReport.desiredShapeHeight, 760);
    if (maxReport.payload.rows !== undefined) assert.equal(maxReport.payload.rows, 11, "optional row count metadata, when sent, matches the list");
    const shapes = () => server.ctx.layoutRequests.map((r) => r.shape);
    assert.ok(shapes().includes(460) && shapes().includes(484) && shapes().includes(530) && shapes().includes(760), "all content-driven shapes reported: " + JSON.stringify(shapes()));
    // The initial report was sent at 638x300 (shape 460); later reports were sent at 638x400 and set the same shapes
    // the content formula predicts, proving innerHeight never drives desiredShapeHeight.
    assert.equal(server.ctx.layoutRequests[0].viewportHeight === null || server.ctx.layoutRequests[0].viewportHeight === 300, true, "initial report was sent at the initial 300px viewport height");
    assert.ok(server.ctx.layoutRequests.length > 1, "row-count changes produced reports after the resize");
    assert.ok(server.ctx.layoutRequests.slice(1).every((r) => r.viewportHeight === null || r.viewportHeight === 400), "reports after the resize carry viewportHeight=400 and are not derived from it");
    assert.ok(server.ctx.layoutRequests.every((r) => r.shape === 460 || r.viewportHeight === null || r.shape !== r.viewportHeight - 60), "desiredShapeHeight is never treated as viewport height minus chrome");
    assert.ok(server.ctx.layoutRequests.every((r) => r.rawLength <= 1024), "layout reports stay within the 1024-byte body limit");

    // Delete one row in edit mode: n=10 -> 714; undo restores n=11 -> 760.
    await page.press("e");
    await page.waitFor(() => document.body.classList.contains("is-editing"), { label: "edit mode" });
    const removeTarget = added[added.length - 1];
    await page.evaluate((code) => {
      const row = document.querySelector('#watchRows .row[data-code="' + code + '"]');
      if (row) row.querySelector(".row-remove").click();
    }, removeTarget);
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 10, { label: "row deleted (n=10)" });
    await waitPutCount(server, 9);
    await waitLayoutShape(server, 714, { afterCount: 1 });
    await page.waitFor(() => !document.querySelector("#toastAction").hidden, { label: "undo toast action visible" });
    await page.clickSelector("#toastAction");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 11, { label: "undo restores n=11" });
    await waitPutCount(server, 10);
    const undone = await waitLayoutShape(server, 760, { afterCount: 1 });
    assert.equal(undone.shape, 760);
    // The layout endpoint was never called with a bad/out-of-range body.
    assert.deepEqual(server.ctx.layoutInvalid, []);
    await page.press("Escape");
    await page.waitFor(() => !document.body.classList.contains("is-editing"), { label: "edit mode exited" });
    await assertNoPageOverflow(page);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("v4 detail: full-screen dialog fills viewport, header/legend/chart/stats/footer stack without overlap, SVG follows measured container across resize", { skip, timeout: 50000 }, async () => {
  const app = await openApp({ width: 638, height: 400, fixture: makeSnapshot({ items: [itemFor("sh600519")] }) });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 1 });
    await waitLayoutCount(server, 1);
    await page.clickSelector('#watchRows .row[data-code="sh600519"] .row-pick');
    await page.waitFor(() => document.querySelector("#focused").dataset.code === "sh600519", { label: "moutai focused" });
    await page.press("Enter");
    await waitDetail(page, "贵州茅台");
    for (const size of [{ width: 638, height: 400 }, { width: 560, height: 400 }, { width: 900, height: 760 }, { width: 638, height: 300 }]) {
      await setViewport(page, size.width, size.height, 2);
      await page.waitFor(() => document.querySelector("#detail").hidden === false, { label: "detail still open" });
      const label = "detail " + size.width + "x" + size.height;
      const d = await page.evaluate(DETAIL_MEASURE);
      assertDetailFluid(d, size, label);
      await assertNoPageOverflow(page);
      await assertClean(page);
      await sleep(80);
    }
    // Chart really changes size with container: compare a sample pair again.
    await setViewport(page, 560, 400, 2);
    const small = await page.evaluate(DETAIL_MEASURE);
    await setViewport(page, 900, 760, 2);
    const large = await page.evaluate(DETAIL_MEASURE);
    assert.ok(large.plotSvg.w > small.plotSvg.w + 40, "detail chart width must grow with viewport: " + JSON.stringify([small.plotSvg.w, large.plotSvg.w]));
    assert.ok(large.plotSvg.h > small.plotSvg.h + 10, "detail chart height must grow with viewport: " + JSON.stringify([small.plotSvg.h, large.plotSvg.h]));
    assert.equal(await page.evaluate(() => document.querySelector("#detailName").textContent.trim()), "贵州茅台");
    // Crosshair mapping uses the measured layer width after resize, not a fixed 552px constant.
    const plotBox = await page.evaluate(() => { const p = document.querySelector(".detail-plot").getBoundingClientRect(); return { x: p.x, y: p.y, w: p.width, h: p.height }; });
    await page.moveMouse(plotBox.x + plotBox.w * 0.5, plotBox.y + plotBox.h * 0.5);
    await page.waitFor(() => !document.querySelector("#crosshairLayer").hidden, { label: "crosshair visible at resized layer" });
    const cross = await page.evaluate(() => { const l = document.querySelector("#crosshairLayer").getBoundingClientRect(); const line = document.querySelector("#crosshairLine").getBoundingClientRect(); const tip = document.querySelector("#crosshairTip").getBoundingClientRect(); return { layerW: l.width, lineOffset: line.x - l.x, tipInside: tip.x >= l.x - 1 && tip.y >= l.y - 1 && tip.x + tip.width <= l.x + l.width + 1 && tip.y + tip.height <= l.y + l.height + 1 }; });
    assert.ok(Math.abs(cross.lineOffset - cross.layerW * 0.5) <= 6, "crosshair line is positioned proportionally in the resized layer: " + JSON.stringify(cross));
    assert.equal(cross.tipInside, true, "tooltip stays clamped inside the resized layer");
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#detail").hidden, { label: "detail closed" });
    await assertNoPageOverflow(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("v4 search at low 638x300 and wide 900x760: overlay fills viewport, results scroll internally, footer visible, query/add works", { skip, timeout: 50000 }, async () => {
  for (const size of [{ width: 638, height: 300 }, { width: 900, height: 760 }]) {
    const app = await openApp({ width: size.width, height: size.height, fixture: makeFixture() });
    const { page, server } = app;
    try {
      await waitReady(page, { rows: 3 });
      await waitLayoutCount(server, 1);
      const label = "search " + size.width + "x" + size.height;
      await page.clickSelector("#addBtn");
      await page.waitFor(() => document.querySelector("#searchOverlay").hidden === false, { label: label + " open" });
      await sleep(80);
      const open = await page.evaluate(() => {
        const box = (selector) => { const el = document.querySelector(selector); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom, clientHeight: el.clientHeight, scrollHeight: el.scrollHeight, overflowY: getComputedStyle(el).overflowY }; };
        return { overlay: box("#searchOverlay"), head: box(".search-head"), field: box(".search-field"), input: box("#searchInput"), results: box("#searchResults"), empty: box("#searchEmpty"), foot: box(".search-foot"), scrolling: { w: document.scrollingElement.scrollWidth, h: document.scrollingElement.scrollHeight }, body: { w: document.body.scrollWidth, h: document.body.scrollHeight }, innerWidth, innerHeight };
      });
      assert.ok(open.scrolling.w <= open.innerWidth + 1 && open.scrolling.h <= open.innerHeight + 1, label + " page scroll open: " + JSON.stringify(open.scrolling));
      assert.ok(open.body.w <= open.innerWidth + 1 && open.body.h <= open.innerHeight + 1, label + " body scroll open");
      assert.ok(open.overlay.w >= open.innerWidth - 0.75 && open.overlay.h >= open.innerHeight - 0.75 && open.overlay.left <= 0.75 && open.overlay.top <= 0.75, label + " overlay not filling viewport: " + JSON.stringify(open.overlay));
      for (const [name, box] of [["head", open.head], ["field", open.field], ["input", open.input], ["foot", open.foot]]) {
        assert.ok(box && box.w > 0 && box.h > 0, label + " " + name + " zero size");
        assert.ok(box.left >= open.overlay.left - 0.75 && box.right <= open.overlay.right + 0.75 && box.top >= open.overlay.top - 0.75 && box.bottom <= open.overlay.bottom + 0.75, label + " " + name + " outside overlay: " + JSON.stringify(box));
      }
      assert.ok(open.head.bottom <= open.field.top + 1.5, label + " head overlaps field");
      assert.ok(open.field.bottom <= open.results.top + 1.5, label + " field overlaps results");
      assert.ok(open.results.bottom <= open.foot.top + 1.5, label + " results overlap footer");
      assert.ok(open.foot.bottom <= open.innerHeight + 0.5, label + " search footer below viewport");
      assert.ok(open.results.h >= 20, label + " results viewport too small: " + open.results.h);
      assert.ok(open.field.w >= open.overlay.w - 80, label + " search field does not stretch");

      // 12 results: at 300px height the results area must scroll internally and still leave footer visible.
      await page.typeText("many");
      await page.waitFor(() => document.querySelectorAll("#searchResults .search-row[role=option]").length === 12, { label: label + " 12 results" });
      const many = await page.evaluate(() => {
        const results = document.querySelector("#searchResults");
        const rows = Array.from(results.querySelectorAll(".search-row"));
        const rr = results.getBoundingClientRect();
        const footer = document.querySelector(".search-foot").getBoundingClientRect();
        return { results: { top: rr.top, bottom: rr.bottom, clientHeight: results.clientHeight, scrollHeight: results.scrollHeight, overflowY: getComputedStyle(results).overflowY }, footerTop: footer.top, pageH: document.scrollingElement.scrollHeight, innerHeight, rows: rows.map((row) => { const r = row.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }) };
      });
      assert.ok(many.pageH <= many.innerHeight + 1, label + " page grew when search results opened");
      assert.ok(many.results.overflowY === "auto" || many.results.overflowY === "scroll", label + " results not scrollable: " + many.results.overflowY);
      assert.ok(many.results.bottom <= many.footerTop + 1.5, label + " results overlap footer");
      assert.ok(many.results.clientHeight > 0, label + " results viewport collapsed");
      if (size.height <= 320) {
        assert.ok(many.results.scrollHeight > many.results.clientHeight + 10, label + " 12 results should overflow low viewport: " + JSON.stringify(many.results));
      }
      await page.evaluate(() => { const r = document.querySelector("#searchResults"); r.scrollTop = r.scrollHeight; });
      await page.waitFor(() => { const r = document.querySelector("#searchResults").getBoundingClientRect(); const rows = Array.from(document.querySelectorAll("#searchResults .search-row")); const last = rows[rows.length - 1].getBoundingClientRect(); return last.bottom <= r.bottom + 1 && last.top >= r.top - 1; }, { timeoutMs: 1500, label: label + " last result scrolled into view" });
      const afterScroll = await page.evaluate(() => { const r = document.querySelector("#searchResults").getBoundingClientRect(); const rows = Array.from(document.querySelectorAll("#searchResults .search-row")); const last = rows[rows.length - 1].getBoundingClientRect(); const foot = document.querySelector(".search-foot").getBoundingClientRect(); return { lastBottom: last.bottom, resultsBottom: r.bottom, footBottom: foot.bottom, innerHeight, pageH: document.scrollingElement.scrollHeight, docScroll: document.scrollingElement.scrollTop }; });
      assert.ok(afterScroll.lastBottom <= afterScroll.resultsBottom + 1 && afterScroll.footBottom <= afterScroll.innerHeight + 0.5, label + " last result/footer placement");
      assert.equal(afterScroll.docScroll, 0, label + " document scrolled instead of results");
      assert.ok(afterScroll.pageH <= afterScroll.innerHeight + 1, label + " page scroll after results scroll");
      await page.press("Escape");
      await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: label + " closed" });

      // A real query remains operable: ArrowDown selection + Enter adds the result.
      await page.clickSelector("#addBtn");
      await page.waitFor(() => document.querySelector("#searchOverlay").hidden === false, { label: label + " reopen" });
      await page.typeText("gzmt");
      await page.waitFor(() => document.querySelectorAll("#searchResults .search-row[role=option]").length === 1, { label: label + " gzmt result" });
      await page.press("ArrowDown");
      await page.press("ArrowUp");
      await page.press("Enter");
      await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4 && document.querySelector("#searchOverlay").hidden, { label: label + " added via search" });
      await waitPutCount(server, 1);
      const done = await page.evaluate(() => ({ rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code), toast: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(), scrolling: document.scrollingElement.scrollHeight, innerHeight, footBottom: document.querySelector(".search-foot")?.getBoundingClientRect().bottom ?? null }));
      assert.equal(done.rows[3], "sh600519");
      assert.ok(done.scrolling <= done.innerHeight + 1, label + " page scrolled after adding");
      assert.ok(!/添加失败|保存失败/.test(done.toast), label + " unexpected add failure toast");
      await assertNoPageOverflow(page);
      await assertClean(page);
      await assertLocalRequestsOnly(page, server);
    } finally {
      await closeApp(app);
    }
  }
});

test("v4 reorder across viewports: keyboard lift/move/drop at 900x760, then mouse drag at 638x300; neither reorder causes page scroll or a layout report", { skip, timeout: 50000 }, async () => {
  const app = await openApp({ width: 900, height: 760, fixture: makeFixture() });
  const { page, server } = app;
  const order = () => page.evaluate(() => Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code));
  try {
    await waitReady(page, { rows: 3 });
    await waitLayoutCount(server, 1);
    const layoutCount = server.ctx.layoutRequests.length;
    await page.clickSelector('#watchRows .row[data-code="sh000001"] .row-pick');
    await page.waitFor(() => document.querySelector("#focused").dataset.code === "sh000001", { label: "select first row" });
    await page.press("e");
    await page.waitFor(() => document.body.classList.contains("is-editing"), { label: "edit via e at 900x760" });
    await page.waitFor(() => document.activeElement?.classList?.contains("drag-handle") && document.activeElement.closest(".row")?.dataset.code === "sh000001", { label: "handle focused" });
    await page.press(" ");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row.is-lifted").length === 1, { label: "lift via Space at 900x760" });
    await page.press("ArrowDown");
    await page.waitFor(() => document.querySelector('#watchRows .row[data-code="sh000001"]')?.dataset.index === "1", { label: "moved down one slot at 900x760" });
    await page.press(" ");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row.is-lifted").length === 0, { label: "dropped via Space" });
    await waitPutCount(server, 1);
    assert.deepEqual(await order(), ["sh000688", "sh000001", "sz399006"]);
    assert.deepEqual(server.ctx.puts[0].items.map((item) => item.code), ["sh000688", "sh000001", "sz399006"]);
    assert.equal(await page.evaluate(() => ({ editing: document.body.classList.contains("is-editing"), selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null, focused: document.querySelector("#focused").dataset.code, live: (document.querySelector("#liveAnnouncer").textContent || "").trim() })).then((s) => s.editing && s.selected === "sh000001" && s.focused === "sh000001" && s.live.includes("已放下")), true, "keyboard drop keeps edit mode, selection and focus");
    await assertNoPageOverflow(page);
    await assertClean(page);

    // Leave edit mode, resize to the low 638x300 stress viewport, then re-enter edit and mouse-drag row 1 to row 3.
    await page.press("Escape");
    await page.waitFor(() => !document.body.classList.contains("is-editing"), { label: "edit mode exited" });
    await setViewport(page, 638, 300, 2);
    await assertNoPageOverflow(page);
    await page.clickSelector('#watchRows .row[data-code="sh000688"] .row-pick');
    await page.waitFor(() => document.querySelector("#focused").dataset.code === "sh000688", { label: "select row at low viewport" });
    await page.press("e");
    await page.waitFor(() => document.body.classList.contains("is-editing") && document.activeElement?.classList?.contains("drag-handle"), { label: "edit via e at 638x300" });
    const handle = await handleCenter(page, "sh000688");
    const target = await rowCenter(page, "sz399006");
    await page.mouseDown(handle.x, handle.y);
    await page.mouseMoveButtons(handle.x, handle.y + 8);
    await page.mouseMoveButtons(handle.x, handle.y + 30);
    await page.waitFor(() => document.body.classList.contains("is-dragging") && !document.querySelector("#dragGhost").hidden, { label: "drag started at 638x300" });
    const dragGeom = await page.evaluate(() => {
      const g = document.querySelector("#dragGhost").getBoundingClientRect();
      const l = document.querySelector("#watchlist").getBoundingClientRect();
      const p = document.querySelector(".row.is-placeholder").getBoundingClientRect();
      return { g: { x: g.x, y: g.y, w: g.width, h: g.height, offsetW: document.querySelector("#dragGhost").offsetWidth, offsetH: document.querySelector("#dragGhost").offsetHeight }, l: { x: l.x, y: l.y, w: l.width, h: l.height }, p: { x: p.x, y: p.y, w: p.width, h: p.height } };
    });
    assert.ok(dragGeom.g.offsetH === 46 && dragGeom.g.offsetW > 100 && dragGeom.g.offsetW <= dragGeom.p.w + 2 && dragGeom.g.offsetW >= dragGeom.p.w * 0.5, "ghost keeps the row height and roughly the fluid row width at 638x300: " + JSON.stringify({ ghost: dragGeom.g, placeholder: dragGeom.p }));
    assert.ok(dragGeom.g.x >= dragGeom.l.x - 8 && dragGeom.g.x + dragGeom.g.w <= dragGeom.l.x + dragGeom.l.w + 8, "ghost stays aligned to the fluid list");
    await page.mouseMoveButtons(handle.x, target.y);
    await page.waitFor(() => !document.querySelector("#dropIndicator").hidden, { label: "drop indicator shown at 638x300" });
    await page.mouseUp(handle.x, target.y);
    await waitPutCount(server, 2);
    await page.waitFor(() => JSON.stringify(Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code)) === JSON.stringify(["sh000001", "sz399006", "sh000688"]), { label: "drag order applied at 638x300" });
    assert.deepEqual(server.ctx.puts[1].items.map((item) => item.code), ["sh000001", "sz399006", "sh000688"]);
    assert.equal(await page.evaluate(() => document.body.classList.contains("is-editing")), true, "edit mode stays active after mouse drop");
    const footer = await page.evaluate(() => { const f = document.querySelector("#footer").getBoundingClientRect(); const t = document.querySelector("#topbar").getBoundingClientRect(); return { footerBottom: f.bottom, footerTop: f.top, topbarTop: t.top, innerHeight, dragging: document.body.classList.contains("is-dragging"), ghostHidden: document.querySelector("#dragGhost").hidden }; });
    assert.equal(footer.footerBottom <= footer.innerHeight + 0.5 && footer.topbarTop >= -0.5 && footer.footerTop >= 0, true, "topbar/footer remain visible after drag at 638x300");
    assert.equal(footer.dragging || !footer.ghostHidden, false, "drag ghost/state cleaned up");
    await assertNoPageOverflow(page);
    assert.equal(server.ctx.layoutRequests.length, layoutCount, "reordering rows must not change/post desiredShapeHeight");
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("v4 layout report failure: one silent retry after ~3s, no error toast, then the next row-count change reports again and succeeds", { skip, timeout: 40000 }, async () => {
  const server = await startFixtureServer({ fixture: makeFixture() });
  server.ctx.layoutMode = "error";
  const page = await browser.newPage({ width: 638, height: 400, dpr: 2, timezoneId: "Asia/Shanghai" });
  try {
    await page.navigate(server.url(""));
    await waitReady(page, { rows: 3 });
    const first = await waitLayoutCount(server, 1);
    assert.equal(first.shape, 460);
    // The failed initial report is retried once after ~3s while the row count stays 3.
    const retry = await waitLayoutCount(server, 2, 4500);
    assert.equal(retry.shape, 460, "retry re-sends the same desired height");
    assert.ok(retry.at - first.at >= 2600 && retry.at - first.at <= 4500, "layout retry delay is ~3s: " + (retry.at - first.at));
    await sleep(450);
    assert.equal(server.ctx.layoutRequests.length, 2, "only one automatic retry is made for the same failed report");
    const toast = await page.evaluate(() => ({ hidden: document.querySelector("#toast").hidden, text: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(), focusHidden: document.querySelector("#focusPane").hidden, rows: document.querySelectorAll("#watchRows .row").length, scrolling: { w: document.scrollingElement.scrollWidth, h: document.scrollingElement.scrollHeight }, innerWidth, innerHeight }));
    assert.equal(toast.text.includes("失败"), false, "layout report failure must not surface a failure toast: " + toast.text);
    assert.equal(toast.hidden, true, "no toast is shown for a silent layout failure");
    assert.equal(toast.rows, 3, "the list remains usable after layout report failures");
    assert.ok(toast.scrolling.w <= toast.innerWidth + 1 && toast.scrolling.h <= toast.innerHeight + 1, "page does not scroll after silent layout failure");

    // Recover the endpoint, then change the row count twice; the next report (n=4, same desired 460)
    // resets retry state, and n=5 sends the new content-driven 484.
    server.ctx.layoutMode = "ok";
    const catalog = [["qone", "sh603200", "测试一"], ["qtwo", "sh603201", "测试二"]];
    const add = async ([query, code, name], expectedPuts) => {
      server.ctx.searchHandler = async ({ query: q }) => (q === query ? { body: { results: [{ code, name, pinyin: query, type: "GP-A", market: "sh" }] } } : { body: { results: [] } });
      await page.clickSelector("#addBtn");
      await page.waitFor(() => !document.querySelector("#searchOverlay").hidden, { label: "search open" });
      await page.typeText(query);
      await page.waitFor(() => document.querySelectorAll("#searchResults .search-row[role=option]").length === 1, { label: "search row " + query });
      const before = await page.evaluate(() => document.querySelectorAll("#watchRows .row").length);
      await page.press("Enter");
      await page.waitFor((count) => document.querySelectorAll("#watchRows .row").length === count && document.querySelector("#searchOverlay").hidden, { args: [before + 1], label: "added " + code });
      await waitPutCount(server, expectedPuts);
    };
    await add(catalog[0], 1);
    const third = await waitLayoutCount(server, 3);
    assert.equal(third.shape, 460, "next row-count change reports again even though the desired height is unchanged");
    await add(catalog[1], 2);
    const fourth = await waitLayoutCount(server, 4);
    assert.equal(fourth.shape, 484, "n=5 reports the new desired height 484 after recovery");
    assert.ok(server.ctx.layoutInvalid.length === 0);
    await assertNoPageOverflow(page);
    await assertClean(page, { allowNetworkLog: true });
    await assertLocalRequestsOnly(page, server);
  } finally {
    await page.close().catch(() => {});
    await server.close();
  }
});

test("v4 P1 compact narrow+short matrix: 520/540/560/600x300 and 520/638x280 keep compact stats 4x2 with big values fitting, plot>0, focusChart unclipped, panes stacked and no page scroll", { skip, timeout: 60000 }, async () => {
  const fixture = makeSnapshot({ items: [itemFor("sh600519"), itemFor("sz399006"), itemFor("sh000688")], quoteOverrides: { sh600519: { volume: 6558700, amount: 15187500 } } });
  const app = await openApp({ width: 520, height: 300, fixture });
  const { page, server } = app;
  const sizes = [
    { width: 520, height: 300 }, { width: 540, height: 300 }, { width: 560, height: 300 },
    { width: 600, height: 300 }, { width: 520, height: 280 }, { width: 638, height: 280 },
  ];
  try {
    await waitReady(page, { rows: 3 });
    await waitLayoutCount(server, 1);
    await page.waitFor(() => document.querySelector("#focusPlotSvg") && document.querySelector("#focusPlotSvg").querySelectorAll("*").length > 0, { label: "big-value focus chart drawn" });
    for (const size of sizes) {
      await setViewport(page, size.width, size.height, 2);
      const label = "P1 main " + size.width + "x" + size.height;
      await page.waitFor(() => {
        const pane = document.querySelector("#focusPane");
        const expected = pane.clientWidth < 364;
        return document.body.classList.contains("compact-focus") === expected;
      }, { timeoutMs: 2000, label: label + " compact-focus class settles" });
      const m = await page.evaluate(FLUID_MEASURE);
      assertFluidLayout(m, size, label);
      const expectedCompact = m.focusPane.w < 364;
      assert.equal(m.compact, expectedCompact, label + " compact-focus must match narrow right pane (<364): pane=" + m.focusPane.w);
      if (size.width <= 600) assert.equal(m.compact, true, label + " narrow viewport must have body.compact-focus=true (pane width " + m.focusPane.w + ")");
      else assert.equal(m.compact, false, label + " 638-wide viewport has a non-compact right pane");
      const legendVisible = Boolean(m.focusLegend && m.focusLegend.w > 0 && m.focusLegend.h > 0);
      assert.equal(legendVisible, size.height > 290, label + " focus legend must be hidden only at height<=290");
      // Big statistics values render exactly and fit their 4x2 cells (vertical compact layout when <=600 wide).
      assert.equal(m.focusStatsCells.length, 8, label + " eight stat cells");
      assert.equal(m.focusStatsCells[4].ddText.replace(/\s+/g, ""), "655.87万手", label + " volume value");
      assert.equal(m.focusStatsCells[5].ddText.replace(/\s+/g, ""), "1518.75亿", label + " amount value");
      for (const [index, cell] of m.focusStatsCells.entries()) {
        assert.ok(cell.ddScrollWidth <= cell.ddClientWidth + 1, label + " stat dd[" + index + "] clipped horizontally: " + cell.ddScrollWidth + " > " + cell.ddClientWidth + " text=" + cell.ddText);
        assert.ok(cell.ddScrollHeight <= cell.ddClientHeight + 1, label + " stat dd[" + index + "] clipped vertically");
        assert.ok(cell.cellScrollWidth <= cell.cellClientWidth + 1, label + " stat cell[" + index + "] content overflows: " + cell.cellScrollWidth + " > " + cell.cellClientWidth);
      }
      assert.ok(m.focusPlotSvg.h > 0, label + " #focusPlotSvg height must be > 0, got " + m.focusPlotSvg.h);
      assert.ok(m.focusPlotSvg.viewBox, label + " #focusPlotSvg must carry a measured viewBox");
      assert.ok(m.focusChart.scrollHeight <= m.focusChart.clientHeight + 1, label + " #focusChart clips children: scrollHeight " + m.focusChart.scrollHeight + " > clientHeight " + m.focusChart.clientHeight);
      for (const [name, box] of [["plot", m.focusPlotSvg], ["vol", m.focusVol], ["timeAxis", m.focusTimeAxis], ["stats", m.focusStats]]) {
        assert.ok(box && box.w > 0 && box.h > 0, label + " " + name + " missing/zero");
        assertIn(box, m.focusPane, label + " " + name);
      }
      assert.ok(m.focusPlotSvg.bottom <= m.focusVol.top + 1.5, label + " plot overlaps vol");
      assert.ok(m.focusVol.bottom <= m.focusTimeAxis.top + 1.5, label + " vol overlaps timeAxis");
      assert.ok(m.focusTimeAxis.bottom <= m.focusStats.top + 1.5, label + " timeAxis overlaps focusStats");
      await assertNoPageOverflow(page);
      await assertClean(page);
    }
    // 638x360 v3 parity at the canonical viewport: focus plot stays 74px high; the surrounding legacy boxes remain intact.
    await setViewport(page, 638, 360, 2);
    await page.waitFor(() => {
      const pane = document.querySelector("#focusPane");
      return document.body.classList.contains("compact-focus") === (pane.clientWidth < 364);
    }, { timeoutMs: 2000, label: "638x360 compact state settles" });
    const parity = await page.evaluate(FLUID_MEASURE);
    assertFluidLayout(parity, { width: 638, height: 360 }, "P1 main 638x360 v3 parity");
    const near = (actual, expected, tol, what) => assert.ok(Math.abs(actual - expected) <= tol, what + ": expected " + expected + " ±" + tol + ", got " + actual);
    near(parity.focusPlotSvg.h, 74, 0.75, "638x360 v3 parity focus plot height");
    near(parity.focusVol.top, 231, 0.75, "638x360 v3 parity volume top");
    near(parity.focusTimeAxis.top, 245, 0.75, "638x360 v3 parity time axis top");
    near(parity.focusStats.top, 265, 0.75, "638x360 v3 parity stats top");
    near(parity.focusStats.h, 48, 0.75, "638x360 v3 parity stats height");
    near(parity.footer.bottom, 352, 0.75, "638x360 v3 parity footer bottom");
    assert.equal(parity.compact, false, "638x360 v3 parity keeps the non-compact 4-column stats layout");
    await assertNoPageOverflow(page, 638, 360, 2);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("v4 P1 detail narrow+short: 520x280, 638x280, 520x300 keep plot>0, price-axis labels/scroll within container, vol/timeAxis/stats/foot stacked unclipped, legend hidden only <=290; 638x360 parity intact", { skip, timeout: 50000 }, async () => {
  const fixture = makeSnapshot({ items: [itemFor("sh600519")], quoteOverrides: { sh600519: { volume: 6558700, amount: 15187500 } } });
  const app = await openApp({ width: 520, height: 280, fixture });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 1 });
    await waitLayoutCount(server, 1);
    await page.clickSelector('#watchRows .row[data-code="sh600519"] .row-pick');
    await page.waitFor(() => document.querySelector("#focused").dataset.code === "sh600519", { label: "moutai focused" });
    await page.press("Enter");
    await waitDetail(page, "贵州茅台");
    for (const size of [{ width: 520, height: 280 }, { width: 638, height: 280 }, { width: 520, height: 300 }]) {
      await setViewport(page, size.width, size.height, 2);
      await page.waitFor(() => document.querySelector("#detail").hidden === false, { label: "detail remains open" });
      const label = "P1 detail " + size.width + "x" + size.height;
      const d = await page.evaluate(DETAIL_MEASURE);
      assertDetailFluid(d, size, label);
      assert.ok(d.plotSvg.h > 0 && d.plotSvg.w > 0, label + " plot SVG must have positive size, got " + JSON.stringify(d.plotSvg));
      assert.ok(d.priceAxis.scrollHeight <= d.priceAxis.clientHeight + 1, label + " #detailPriceAxis overflows vertically: scrollHeight " + d.priceAxis.scrollHeight + " > clientHeight " + d.priceAxis.clientHeight);
      assert.ok(d.priceTicks.length >= 2, label + " at least two visible price-axis labels: " + JSON.stringify(d.priceTicks));
      for (const tick of d.priceTicks) {
        assert.ok(tick.left >= d.priceAxis.left - 1 && tick.right <= d.priceAxis.right + 1 && tick.top >= d.priceAxis.top - 1 && tick.bottom <= d.priceAxis.bottom + 1, label + " visible price label '" + tick.text + "' outside #detailPriceAxis: " + JSON.stringify({ tick, axis: d.priceAxis }));
      }
      assert.ok(d.vol.bottom <= d.timeAxis.top + 1.5, label + " vol overlaps timeAxis");
      assert.ok(d.timeAxis.bottom <= d.stats.top + 1.5, label + " timeAxis overlaps stats");
      assert.ok(d.stats.bottom <= d.foot.top + 1.5, label + " stats overlap foot");
      assert.ok(d.detailStatCells[4].ddText.replace(/\s+/g, "") === "655.87万手" && d.detailStatCells[5].ddText.replace(/\s+/g, "") === "1518.75亿", label + " big detail values rendered exactly");
      for (const [index, cell] of d.detailStatCells.entries()) {
        assert.ok(cell.ddScrollWidth <= cell.ddClientWidth + 1, label + " detail stat dd[" + index + "] clipped: " + cell.ddScrollWidth + " > " + cell.ddClientWidth + " text=" + cell.ddText);
        assert.ok(cell.ddScrollHeight <= cell.ddClientHeight + 1, label + " detail stat dd[" + index + "] vertically clipped");
      }
      const legendVisible = Boolean(d.legend && d.legend.w > 0 && d.legend.h > 0 && d.legend.display !== "none");
      assert.equal(legendVisible, size.height > 290, label + " detail legend visibility must follow the <=290 short-viewport rule (height " + size.height + ")");
      await assertNoPageOverflow(page);
      await assertClean(page);
    }
    // 638x360 v3 parity: the fluid layout must still produce the exact legacy detail boxes at the canonical viewport.
    await setViewport(page, 638, 360, 2);
    const parity = await page.evaluate(DETAIL_MEASURE);
    const near = (actual, expected, tol, what) => assert.ok(Math.abs(actual - expected) <= tol, what + ": expected " + expected + " ±" + tol + ", got " + actual);
    near(parity.plotSvg.left, 16, 0.75, "638x360 parity plot x");
    near(parity.plotSvg.top, 94, 0.75, "638x360 parity plot y");
    near(parity.plotSvg.w, 552, 0.75, "638x360 parity plot width");
    near(parity.plotSvg.h, 136, 0.75, "638x360 parity plot height");
    near(parity.vol.top, 232, 0.75, "638x360 parity vol y");
    near(parity.priceAxis.left, 578, 0.75, "638x360 parity price axis x");
    near(parity.priceAxis.w, 44, 0.75, "638x360 parity price axis width");
    near(parity.priceAxis.h, 136, 0.75, "638x360 parity price axis height");
    near(parity.timeAxis.top, 252, 0.75, "638x360 parity time axis y");
    near(parity.stats.top, 274, 0.75, "638x360 parity stats y");
    near(parity.stats.h, 56, 0.75, "638x360 parity stats height");
    near(parity.foot.top, 336, 0.75, "638x360 parity foot y");
    near(parity.foot.h, 16, 0.75, "638x360 parity foot height");
    assert.equal(parity.priceTicks.length, 3, "638x360 parity price axis has 3 labels");
    assert.equal(parity.timeTicks.length, 5, "638x360 parity time axis has 5 ticks");
    assert.ok(parity.legend && parity.legend.w > 0 && parity.legend.h > 0, "638x360 parity detail legend visible");
    await assertNoPageOverflow(page);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});
