// Headless responsive batch: 560/760 width geometry + no overflow, and full combination URL state.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { findChrome, launchBrowser } from "./support/chrome.mjs";
import { startFixtureServer } from "./support/server.mjs";
import { makeFixture, EXPECTED, EXPECTED_BY_CODE, QUERY } from "./support/fixture.mjs";
import { artifactDirFromEnv, saveScreenshot, pngSize } from "./support/artifacts.mjs";
import { expectXYWH, waitCards, waitDetail, assertClean, assertLocalRequestsOnly, assertNoPageOverflow, visibleTextFonts } from "./support/ui.mjs";

const chromePath = findChrome();
const skip = chromePath ? false : "未找到本机 Chrome/Chromium（可用 ATOLL_CHROME 指定）；跳过 headless 验收";
const artifacts = artifactDirFromEnv();
let browser = null;
let server = null;

before(async () => {
  if (skip) return;
  server = await startFixtureServer({ fixture: makeFixture() });
  browser = await launchBrowser({ executable: chromePath });
});
after(async () => {
  if (browser) await browser.close();
  if (server) await server.close();
});
async function installRect(page) {
  await page.evaluate(() => {
    window.__rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom, cx: r.x + r.width / 2, cy: r.y + r.height / 2 };
    };
  });
}

test("responsive 560/760: no overflow, equal cards, single-line header, detail plot/price-axis/stats widths and tooltip clamp; clean console", { skip, timeout: 30000 }, async () => {
  for (const width of [560, 760]) {
    const page = await browser.newPage({ width, height: 260, dpr: 2 });
    try {
      await page.navigate(server.url(QUERY.line));
      await waitCards(page);
      await page.sleep(120);
      await assertNoPageOverflow(page, width);
      await installRect(page);
      const main = await page.evaluate(() => {
        const rect = window.__rect;
        const q = (sel) => document.querySelector(sel);
        const header = q("header");
        const footer = q("footer");
        const cards = Array.from(document.querySelectorAll("button.card"));
        const headerButtons = Array.from(document.querySelectorAll("#topbar button"));
        return {
          stage: rect(q(".stage")), shell: rect(q(".shell")), header: rect(header), footer: rect(footer), footerScroll: [footer.scrollWidth, footer.clientWidth],
          topbarScroll: [header.scrollWidth, header.clientWidth], modeSub: q("#modeSub").textContent, clock: rect(q("#clock")), h1: rect(q("h1")),
          cards: cards.map((card) => ({ rect: rect(card), scroll: [card.scrollWidth, card.clientWidth, card.scrollHeight, card.clientHeight], price: card.querySelector(".card-price").textContent, name: card.querySelector(".card-name").textContent })),
          buttons: headerButtons.map((b) => ({ rect: rect(b), tag: b.tagName, top: b.getBoundingClientRect().top })),
          priceFont: getComputedStyle(q("button.card .card-price")).fontSize,
        };
      });
      expectXYWH(main.stage, 0, 0, width, 260, "stage@" + width);
      expectXYWH(main.shell, 0, 0, width, 260, "shell@" + width);
      expectXYWH(main.header, 12, 8, width - 24, 32, "header@" + width);
      expectXYWH(main.footer, 12, 228, width - 24, 22, "footer@" + width);
      const cardW = (width - 44) / 3;
      main.cards.forEach((card, index) => {
        expectXYWH(card.rect, 12 + index * (cardW + 10), 46, cardW, 176, "card[" + index + "]@" + width, 0.7);
        assert.ok(card.scroll[0] <= card.scroll[1] + 1 && card.scroll[2] <= card.scroll[3] + 1, "card content overflows at " + width);
        assert.equal(card.price, EXPECTED[index].priceText);
        assert.equal(card.name, EXPECTED[index].label);
      });
      assert.ok(main.footerScroll[0] <= main.footerScroll[1] + 1, "footer must not overflow at " + width);
      assert.ok(main.topbarScroll[0] <= main.topbarScroll[1] + 1, "topbar must not overflow at " + width);
      assert.equal(main.buttons.length, 4);
      for (const button of main.buttons) {
        assert.equal(button.tag, "BUTTON");
        assert.equal(button.rect.h, 26);
        assert.ok(button.rect.x >= 12 - 0.5 && button.rect.right <= width - 12 + 0.6, "header button escapes horizontally at " + width);
        assert.ok(button.top >= 8 - 0.5 && button.rect.bottom <= 40 + 0.6, "header button escapes vertically at " + width);
      }
      const tops = main.buttons.map((b) => +b.top.toFixed(2));
      assert.ok(tops.every((top) => Math.abs(top - tops[0]) <= 0.1), "header controls must stay on one line at " + width);
      assert.ok(main.clock.right >= width - 12 - 1.5 && main.clock.right <= width - 12 + 0.6, "clock stays right-aligned");
      assert.equal(main.priceFont, "30px", "font sizes must not shrink with width");
      const fonts = await visibleTextFonts(page);
      assert.deepEqual(fonts.offenders, [], "text below 10px at " + width + ": " + JSON.stringify(fonts.offenders));
      const shot = await page.screenshot();
      assert.deepEqual(pngSize(shot), { width: width * 2, height: 520 });
      saveScreenshot(artifacts, "05-line-" + width + "x260@2x.png", shot);

      await page.navigate(server.url(QUERY.detailSh));
      await waitCards(page);
      await waitDetail(page, "上证", { crosshair: true });
      await page.sleep(220);
      await installRect(page);
      await assertNoPageOverflow(page, width);
      const detail = await page.evaluate(() => {
        const rect = window.__rect;
        const q = (sel) => document.querySelector(sel);
        const stats = Array.from(document.querySelectorAll("#detailStats .stat")).map((cell) => ({ rect: rect(cell), overflow: [cell.scrollWidth, cell.clientWidth, cell.scrollHeight, cell.clientHeight] }));
        return {
          detail: rect(q("#detail")), shell: rect(q(".detail-shell")), chart: rect(q("#detailChart")), plotStack: rect(q("#plotStack")), plotArea: rect(q("#detailPlotArea")),
          plotSvg: rect(q("#detailPlotSvg")), volSvg: rect(q("#detailVolSvg")), priceAxis: rect(q("#detailPriceAxis")), axis: rect(q("#detailAxis")), legend: rect(q("#detailLegend")),
          stats: rect(q("#detailStats")), statCells: stats, cross: rect(q("#crosshairLine")), tip: rect(q("#crosshairTip")),
          tipLines: Array.from(document.querySelectorAll("#crosshairTip .tip-line")).map((n) => n.innerText.replace(/\s+/g, " ").trim()),
          tickTexts: Array.from(document.querySelectorAll("#detailAxis .tick")).map((n) => n.textContent.replace(/\s+/g, " ").trim()),
          priceTicks: Array.from(document.querySelectorAll("#detailPriceAxis span")).map((n) => n.textContent),
          aria: q("#detailPlotArea").getAttribute("aria-label"),
        };
      });
      const plotW = width - 86;
      expectXYWH(detail.detail, 0, 0, width, 260, "detail@" + width);
      expectXYWH(detail.shell, 0, 0, width, 260, "detail-shell@" + width);
      expectXYWH(detail.chart, 14, 66, width - 28, 136, "detailChart@" + width);
      expectXYWH(detail.legend, 14, 66, plotW, 14, "legend@" + width);
      expectXYWH(detail.plotStack, 14, 82, plotW, 106, "plotStack@" + width);
      expectXYWH(detail.plotArea, 14, 82, plotW, 86, "plotArea@" + width);
      expectXYWH(detail.plotSvg, 14, 82, plotW, 86, "plotSvg@" + width);
      expectXYWH(detail.volSvg, 14, 170, plotW, 18, "volSvg@" + width);
      expectXYWH(detail.priceAxis, width - 60, 82, 46, 86, "priceAxis@" + width);
      expectXYWH(detail.axis, 14, 188, plotW, 14, "timeAxis@" + width);
      expectXYWH(detail.stats, 14, 208, width - 28, 44, "stats@" + width);
      assert.deepEqual(detail.tickTexts, ["09:30", "10:30", "11:30 / 13:00", "14:00", "15:00"]);
      assert.deepEqual(detail.priceTicks, EXPECTED_BY_CODE.sh000001.axisTicks);
      const cellW = (width - 46) / 4;
      detail.statCells.forEach((cell, index) => {
        const col = index % 4, row = Math.floor(index / 4);
        expectXYWH(cell.rect, 14 + col * (cellW + 6), 208 + row * 24, cellW, 20, "stat[" + index + "]@" + width, 0.7);
        assert.ok(cell.overflow[0] <= cell.overflow[1] + 1 && cell.overflow[2] <= cell.overflow[3] + 1, "stat cell overflows at " + width);
      });
      assert.ok(Math.abs(detail.cross.cx - (14 + 0.2 * plotW)) <= 1.5, "crosshair x at width " + width + ": got " + detail.cross.cx);
      assert.equal(detail.cross.h, 106);
      assert.ok(detail.tip.left >= 14 - 0.7 && detail.tip.right <= 14 + plotW + 0.7, "tooltip must stay inside plot width " + plotW + " at viewport " + width + ": " + JSON.stringify(detail.tip));
      assert.ok(detail.tip.top >= 82 - 0.7 && detail.tip.bottom <= 188 + 0.7, "tooltip must stay inside plot stack height");
      assert.equal(detail.tipLines.length, 2);
      assert.match(detail.tipLines[0], /10:18\s+3632\.94\s+\+0\.47%/);
      assert.equal(detail.aria, "上证分时图，09:30 至 15:00，现价 3619.74，上涨 0.10%");
      const detailShot = await page.screenshot();
      assert.deepEqual(pngSize(detailShot), { width: width * 2, height: 520 });
      saveScreenshot(artifacts, "06-detail-sh000001-" + width + "x260@2x.png", detailShot);
      await assertClean(page);
      await assertLocalRequestsOnly(page, server);
    } finally {
      await page.close();
    }
  }
});

test("combination URL ?preview=1&mode=candle&scale=fit&detail=sh000688&crosshair=0.5 enters the full state: fit cards, fixed detail, 16 candles, 3-line tooltip", { skip, timeout: 30000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.navigate(server.url(QUERY.combined));
    await waitCards(page);
    await waitDetail(page, "科创50", { crosshair: true });
    await page.sleep(240);
    await installRect(page);
    await assertNoPageOverflow(page, 638);
    const info = await page.evaluate(() => {
      const rect = window.__rect;
      const q = (sel) => document.querySelector(sel);
      const norm = (v) => String(v || "").replace(/\s+/g, " ").trim();
      const modePressed = (root) => Object.fromEntries(Array.from(root.querySelectorAll("button[data-mode]")).map((b) => [b.dataset.mode, b.getAttribute("aria-pressed")]));
      const candleGroups = Array.from(document.querySelectorAll("#detailPlotSvg .layer-candles .candle")).filter((g) => getComputedStyle(g).display !== "none");
      const candleBody = candleGroups.map((g) => g.querySelector("rect"));
      const volBars = Array.from(document.querySelectorAll("#detailVolSvg .layer-vol-candles rect")).filter((r) => getComputedStyle(r).display !== "none");
      return {
        modeSub: q("#modeSub").textContent, hint: q("#modeHint").textContent, badges: Array.from(document.querySelectorAll("button.card .card-badge")).map((n) => n.textContent),
        topMode: modePressed(q("#topbar")), detailMode: modePressed(q("#detail")), detailScaleButtons: q("#detail").querySelectorAll("[data-scale]").length,
        scaleTop: Object.fromEntries(Array.from(document.querySelectorAll("#topbar button[data-scale]")).map((b) => [b.dataset.scale, b.getAttribute("aria-pressed")])),
        storageMode: localStorage.getItem("atoll-astock-mode"), storageScale: localStorage.getItem("atoll-astock-scale"),
        cardRects: Array.from(document.querySelectorAll("button.card")).map((c) => rect(c)),
        cardAxes: Array.from(document.querySelectorAll("button.card .spark-axis")).map((e) => norm(e.innerText)),
        cardCandleCounts: Array.from(document.querySelectorAll("button.card .layer-candles")).map((g) => Array.from(g.querySelectorAll(".candle")).filter((c) => getComputedStyle(c).display !== "none").length),
        detailName: q("#detailName").textContent, detailCode: q("#detailCode").textContent, detailPrice: q("#detailPrice").textContent, detailPriceColor: getComputedStyle(q("#detailPrice")).color,
        summary: norm(q("#detailQuoteSummary").innerText), delta: norm(q("#detailDelta").innerText),
        stats: Array.from(document.querySelectorAll("#detailStats dd")).map((d) => norm(d.textContent).replace(/\s+/g, "")),
        legendLineHidden: q("#legendLine").hidden, legendCandleHidden: q("#legendCandle").hidden, legendCandleText: norm(q("#legendCandle").innerText),
        timeTicks: Array.from(document.querySelectorAll("#detailAxis .tick")).map((n) => norm(n.textContent)),
        priceTicks: Array.from(document.querySelectorAll("#detailPriceAxis span")).map((n) => n.textContent),
        plotAria: q("#detailPlotArea").getAttribute("aria-label"),
        plotSvgCandleLayer: getComputedStyle(q("#detailPlotSvg .layer-candles")).display,
        plotSvgLineLayer: getComputedStyle(q("#detailPlotSvg .layer-line")).display,
        areaDisplay: getComputedStyle(q("#detailPlotSvg .area-path")).display,
        candleCount: candleGroups.length,
        wickXs: candleGroups.map((g) => Number(g.querySelector("line").getAttribute("x1"))),
        bodyWidths: candleBody.map((b) => Number(b.getAttribute("width"))),
        bodyHeights: candleBody.map((b) => Number(b.getAttribute("height"))),
        bodyFills: candleBody.map((b) => getComputedStyle(b).fill),
        wickStrokes: candleGroups.map((g) => getComputedStyle(g.querySelector("line")).stroke),
        wickOpacity: getComputedStyle(candleGroups[0].querySelector("line")).opacity,
        wickWidth: getComputedStyle(candleGroups[0].querySelector("line")).strokeWidth,
        wickVector: candleGroups[0].querySelector("line").getAttribute("vector-effect"),
        volCount: volBars.length, volFills: volBars.map((b) => getComputedStyle(b).fill), volOpacity: getComputedStyle(volBars[0]).opacity,
        noonLine: (() => { const lines = Array.from(document.querySelectorAll("#detailPlotSvg .grid-layer line")); const l = lines.find((n) => n.getAttribute("x1") === "276.00" && n.getAttribute("x2") === "276.00"); return l ? { dash: l.getAttribute("stroke-dasharray") } : null; })(),
        cross: { hidden: q("#crosshairLayer").hidden, visibleClass: q("#crosshairLayer").classList.contains("visible"), line: rect(q("#crosshairLine")), hline: rect(q("#crosshairH")), dot: rect(q("#crosshairDot")), tip: rect(q("#crosshairTip")), lines: Array.from(document.querySelectorAll("#crosshairTip .tip-line")).map((n) => norm(n.innerText)), stack: rect(q("#plotStack")) },
        activeId: document.activeElement.id,
      };
    });
    assert.equal(info.modeSub, "12/18 · 15M");
    assert.equal(info.hint, "15分钟K线");
    assert.deepEqual(info.badges, ["15M", "15M", "15M"]);
    assert.deepEqual(info.topMode, { line: "false", candle: "true" });
    assert.deepEqual(info.detailMode, { line: "false", candle: "true" });
    assert.deepEqual(info.scaleTop, { fixed: "false", fit: "true" });
    assert.equal(info.detailScaleButtons, 0, "detail remains fixed and exposes no scale control");
    // URL params take effect without requiring a prior user gesture; localStorage is written on explicit switches (covered in interactions test).
    assert.ok(info.storageMode === null || info.storageMode === "candle", "unexpected stored mode: " + info.storageMode);
    assert.ok(info.storageScale === null || info.storageScale === "fit", "unexpected stored scale: " + info.storageScale);
    assert.deepEqual(info.cardAxes, ["09:30 15:00", "09:30 15:00", "09:30 15:00"], "fit only changes card axes");
    assert.deepEqual(info.cardCandleCounts, [16, 16, 16]);
    info.cardRects.forEach((r, i) => expectXYWH(r, [12, 220, 428][i], 46, 198, 176, "fit card"));
    assert.equal(info.detailName, "科创50");
    assert.equal(info.detailCode, "SH · 000688");
    assert.equal(info.detailPrice, "1320.50");
    assert.equal(info.detailPriceColor, EXPECTED_BY_CODE.sh000688.color);
    assert.equal(info.summary, "1320.50 ▼ -19.50 -1.46%");
    assert.equal(info.delta, "▼ -19.50 -1.46%");
    assert.deepEqual(info.stats, EXPECTED_BY_CODE.sh000688.stats);
    assert.equal(info.legendLineHidden, true);
    assert.equal(info.legendCandleHidden, false);
    assert.equal(info.legendCandleText, "15分钟K线 红涨 绿跌 昨收");
    assert.deepEqual(info.timeTicks, ["09:30", "10:30", "11:30 / 13:00", "14:00", "15:00"], "detail keeps the fixed full-day axis while cards are fit");
    assert.deepEqual(info.priceTicks, EXPECTED_BY_CODE.sh000688.axisTicks);
    assert.ok(info.plotAria.includes("科创50") && info.plotAria.includes("15分钟K线图") && info.plotAria.includes("09:30 至 15:00") && info.plotAria.includes("现价 1320.50") && info.plotAria.includes("下跌 1.46%"), info.plotAria);
    assert.notEqual(info.plotSvgCandleLayer, "none");
    assert.equal(info.plotSvgLineLayer, "none");
    assert.equal(info.areaDisplay, "none");
    assert.equal(info.candleCount, 16, "fixed detail K-line draws exactly 16 normalized candles");
    for (let slot = 0; slot < 16; slot += 1) {
      const expectedX = ((slot + 0.5) / 16) * 552;
      assert.ok(Math.abs(info.wickXs[slot] - expectedX) <= 0.05, "detail candle slot " + slot + ": expected x " + expectedX + ", got " + info.wickXs[slot]);
    }
    for (const width of info.bodyWidths) assert.ok(width >= 5 - 0.01 && width <= 12 + 0.01, "detail candle body width outside clamp(5, step*.36, 12): " + width);
    for (const height of info.bodyHeights) assert.ok(height >= 2 - 0.01, "doji body must be at least 2px: " + height);
    assert.ok(info.bodyFills.includes("rgb(255, 101, 106)") && info.bodyFills.includes("rgb(59, 212, 131)"), "K-line bodies need red-up and green-down");
    assert.ok(info.wickStrokes.includes("rgb(255, 101, 106)") && info.wickStrokes.includes("rgb(59, 212, 131)"));
    assert.ok(Math.abs(Number(info.wickOpacity) - 0.9) <= 0.02, "wick opacity .9");
    assert.equal(info.wickWidth, "1px");
    assert.equal(info.wickVector, "non-scaling-stroke");
    assert.equal(info.volCount, 16);
    assert.ok(info.volFills.includes("rgb(255, 101, 106)") && info.volFills.includes("rgb(59, 212, 131)"), "volume bars share candle direction colours");
    assert.ok(Math.abs(Number(info.volOpacity) - 0.72) <= 0.03);
    assert.ok(info.noonLine && info.noonLine.dash && info.noonLine.dash !== "none", "noon boundary dashed at 50%");
    assert.equal(info.activeId, "detail");
    assert.equal(info.cross.hidden, false);
    assert.equal(info.cross.visibleClass, true);
    const slot7X = 14 + (7.5 / 16) * 552;
    const slot8X = 14 + (8.5 / 16) * 552;
    const snapped = Math.abs(info.cross.line.cx - slot7X) <= 1 || Math.abs(info.cross.line.cx - slot8X) <= 1;
    assert.ok(snapped, "crosshair must snap to slot 7 or 8 at 50%, got cx " + info.cross.line.cx);
    assert.ok(Math.abs(info.cross.line.top - 82) <= 0.7 && Math.abs(info.cross.line.h - 106) <= 0.7, "vertical crosshair spans main+volume");
    assert.ok(Math.abs(info.cross.hline.left - 14) <= 0.7 && Math.abs(info.cross.hline.w - 552) <= 0.7 && info.cross.hline.top >= 82 - 0.7 && info.cross.hline.top <= 168 + 0.7, "horizontal crosshair inside main plot");
    assert.ok(Math.abs(info.cross.dot.w - 5) <= 0.7 && Math.abs(info.cross.dot.h - 5) <= 0.7);
    assert.equal(info.cross.lines.length, 3, "K-line tooltip has three rows");
    assert.match(info.cross.lines[0], /^(13:00|11:15)\s+收\s+\d+\.\d{2}\s+[+-]?\d+\.\d{2}%$/, info.cross.lines[0]);
    assert.match(info.cross.lines[1], /^开\s+\d+\.\d{2}\s+高\s+\d+\.\d{2}\s+低\s+\d+\.\d{2}$/, info.cross.lines[1]);
    assert.match(info.cross.lines[2], /^量\s+.+手$/, info.cross.lines[2]);
    assert.ok(info.cross.tip.left >= info.cross.stack.left - 0.7 && info.cross.tip.right <= info.cross.stack.right + 0.7, "tooltip stays inside plot width");
    assert.ok(info.cross.tip.top >= info.cross.stack.top - 0.7 && info.cross.tip.bottom <= info.cross.stack.bottom + 0.7, "tooltip stays inside plot+volume height");
    const shot = await page.screenshot();
    assert.deepEqual(pngSize(shot), { width: 1276, height: 520 });
    saveScreenshot(artifacts, "07-combined-candle-fit-detail-638x260@2x.png", shot);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await page.close();
  }
});
