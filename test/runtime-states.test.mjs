// Headless states batch A: loading skeleton -> success, empty/partial data, first-load offline + recovery.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { findChrome, launchBrowser } from "./support/chrome.mjs";
import { startFixtureServer } from "./support/server.mjs";
import { makeFixture, emptyFixture, EXPECTED, EXPECTED_BY_CODE } from "./support/fixture.mjs";
import { expectRect, expectXYWH, waitCards, waitDetail, assertClean, assertLocalRequestsOnly, visibleTextFonts } from "./support/ui.mjs";

const chromePath = findChrome();
const skip = chromePath ? false : "未找到本机 Chrome/Chromium（可用 ATOLL_CHROME 指定）；跳过 headless 状态验收";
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
async function installRect(page) {
  await page.evaluate(() => {
    window.__rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom, cx: r.x + r.width / 2, cy: r.y + r.height / 2 };
    };
  });
}

test("loading: skeleton fills final card boxes, aria-busy=true and disabled cards, then first payload swaps in place with zero layout shift", { skip, timeout: 30000 }, async () => {
  resetFixture();
  server.ctx.fixture = cloneFixture();
  server.ctx.delayMs = 900;
  const page = await browser.newPage();
  try {
    await page.navigate(server.url("?preview=1&mode=line"));
    await installRect(page);
    await page.waitFor(() => document.querySelectorAll("button.card").length === 3 && document.querySelector("#market").textContent === "加载中", { timeoutMs: 1500, label: "loading skeleton visible" });
    const loading = await page.evaluate(() => {
      const rect = window.__rect;
      const q = (sel) => document.querySelector(sel);
      const cards = Array.from(document.querySelectorAll("button.card"));
      return {
        market: q("#market").textContent, clock: q("#clock").textContent, updated: q("#updated").textContent, modeSub: q("#modeSub").textContent,
        busy: q("#grid").getAttribute("aria-busy"), liveAnnouncer: q("#liveAnnouncer").textContent,
        cards: cards.map((card) => ({
          rect: rect(card), tag: card.tagName, disabled: card.disabled, haspopup: card.getAttribute("aria-haspopup"), aria: card.getAttribute("aria-label"),
          skeletonHidden: card.querySelector(".card-skeleton").hidden, skeletonAriaHidden: card.querySelector(".card-skeleton").getAttribute("aria-hidden"),
          bodyHidden: card.querySelector(".card-body").hidden, price: card.querySelector(".card-price").textContent,
          skName: rect(card.querySelector(".sk-name")), skCode: rect(card.querySelector(".sk-code")), skBadge: rect(card.querySelector(".sk-badge")),
          skPrice: rect(card.querySelector(".sk-price")), skDelta: rect(card.querySelector(".sk-delta")), skChart: rect(card.querySelector(".sk-chart")),
          skAxisTicks: Array.from(card.querySelectorAll(".sk-axis span")).map((node) => node.textContent),
        })),
      };
    });
    assert.equal(loading.market, "加载中");
    assert.equal(loading.clock, "--:--");
    assert.equal(loading.updated, "等待数据");
    assert.equal(loading.modeSub, "--/-- · 分时");
    assert.equal(loading.busy, "true");
    assert.equal(loading.liveAnnouncer, "正在加载行情");
    loading.cards.forEach((card, index) => {
      expectXYWH(card.rect, [12, 220, 428][index], 46, 198, 176, "loading card[" + index + "]");
      assert.equal(card.tag, "BUTTON");
      assert.equal(card.disabled, true, "cards are disabled while loading");
      assert.equal(card.haspopup, "dialog");
      assert.match(card.aria, /暂无行情/);
      assert.equal(card.skeletonHidden, false);
      assert.equal(card.skeletonAriaHidden, "true");
      assert.equal(card.bodyHidden, true);
      assert.equal(card.price, "--");
      const left = [25, 233, 441][index];
      const cardInner = { left: left - 0.5, right: left + 172.5, top: 57 - 0.5, bottom: 210 + 0.5 };
      // DESIGN 4 skeleton sizes, laid out inside the same 172x153 real card box.
      expectRect(card.skName, { w: 56, h: 12 }, "sk-name size", 0.7);
      expectRect(card.skCode, { w: 48, h: 13 }, "sk-code size", 0.7);
      expectRect(card.skBadge, { w: 30, h: 16 }, "sk-badge size", 0.7);
      expectRect(card.skPrice, { w: 124, h: 28 }, "sk-price size", 0.7);
      expectRect(card.skDelta, { w: 86, h: 14 }, "sk-delta size", 0.7);
      expectXYWH(card.skChart, left, 134, 172, 76, "sk-chart", 0.7);
      for (const [key, block] of Object.entries({ skName: card.skName, skCode: card.skCode, skBadge: card.skBadge, skPrice: card.skPrice, skDelta: card.skDelta, skChart: card.skChart })) {
        assert.ok(block.left >= cardInner.left && block.right <= cardInner.right + 0.6 && block.top >= cardInner.top && block.bottom <= cardInner.bottom, key + " escapes the 172x153 card content box");
      }
      assert.ok(Math.abs(card.skName.x - left) <= 0.7, "sk-name starts the header row at the left inner edge");
      assert.equal(card.skName.y, 60, "12px sk-name centered in the 18px header row");
      assert.ok(Math.abs(card.skPrice.x - left) <= 0.7, "sk-price left-aligned");
      assert.ok(Math.abs(card.skDelta.x - left) <= 0.7, "sk-delta left-aligned");
      assert.deepEqual(card.skAxisTicks, ["09:30", "11:30/13:00", "15:00"]);
    });
    const fonts = await visibleTextFonts(page);
    assert.deepEqual(fonts.offenders, [], "skeleton text below 10px: " + JSON.stringify(fonts.offenders));
    await page.evaluate(() => {
      window.__loadingCards = Array.from(document.querySelectorAll("button.card"));
      window.__loadingRects = Array.from(document.querySelectorAll("button.card")).map((c) => { const r = c.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => +n.toFixed(2)); });
    });
    await waitCards(page, { timeoutMs: 5000 });
    await page.sleep(140);
    const loaded = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll("button.card"));
      const rects = cards.map((c) => { const r = c.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => +n.toFixed(2)); });
      return {
        market: document.querySelector("#market").textContent, busy: document.querySelector("#grid").getAttribute("aria-busy"), liveAnnouncer: document.querySelector("#liveAnnouncer").textContent,
        sameCards: cards.length === window.__loadingCards.length && cards.every((c, i) => c === window.__loadingCards[i]),
        rects, sameRects: JSON.stringify(rects) === JSON.stringify(window.__loadingRects),
        cards: cards.map((c) => ({ disabled: c.disabled, skeletonHidden: c.querySelector(".card-skeleton").hidden, bodyHidden: c.querySelector(".card-body").hidden, price: c.querySelector(".card-price").textContent })),
      };
    });
    assert.equal(loaded.market, "已收盘");
    assert.equal(loaded.busy, "false");
    assert.equal(loaded.liveAnnouncer, "", "loading announcement is cleared when the first payload arrives");
    assert.equal(loaded.sameCards, true, "first payload must replace content in the same card nodes (no skeleton rebuild)");
    assert.equal(loaded.sameRects, true, "no layout shift between skeleton and loaded cards");
    loaded.cards.forEach((card, index) => {
      assert.equal(card.disabled, false);
      assert.equal(card.skeletonHidden, true);
      assert.equal(card.bodyHidden, false);
      assert.equal(card.price, EXPECTED[index].priceText);
    });
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    server.ctx.delayMs = 0;
    await page.close();
  }
});

test("empty and partial data: all-empty shows 暂无数据; missing chart keeps quote stats; invalid quote card disabled; partial detail opens safely", { skip, timeout: 30000 }, async () => {
  resetFixture();
  server.ctx.fixture = emptyFixture("未开盘");
  let page = await browser.newPage();
  try {
    await page.navigate(server.url("?preview=1&mode=line"));
    await installRect(page);
    await page.waitFor(() => document.querySelectorAll("button.card").length === 3 && document.querySelector("#market").textContent === "暂无数据", { timeoutMs: 3000, label: "all-empty state" });
    await page.sleep(80);
    const empty = await page.evaluate(() => {
      const rect = window.__rect;
      const q = (sel) => document.querySelector(sel);
      return {
        market: q("#market").textContent, updated: q("#updated").textContent, clock: q("#clock").textContent, modeSub: q("#modeSub").textContent, busy: q("#grid").getAttribute("aria-busy"),
        live: q("#market").classList.contains("live"),
        cards: Array.from(document.querySelectorAll("button.card")).map((card) => ({
          rect: rect(card), disabled: card.disabled, cls: card.className, price: card.querySelector(".card-price").textContent, pts: card.querySelector(".pts").textContent, chip: card.querySelector(".pct-chip").textContent,
          empty: card.querySelector(".spark-empty").hidden ? null : card.querySelector(".spark-empty").textContent, aria: card.getAttribute("aria-label"), plotAria: card.querySelector(".spark-plot").getAttribute("aria-label"),
          bodyHidden: card.querySelector(".card-body").hidden, skeletonHidden: card.querySelector(".card-skeleton").hidden, lineVisible: getComputedStyle(card.querySelector(".layer-line")).display !== "none",
        })),
        detailHidden: q("#detail").hidden,
      };
    });
    assert.equal(empty.market, "暂无数据");
    assert.equal(empty.updated, "等待数据");
    assert.equal(empty.clock, "--:--");
    assert.equal(empty.modeSub, "--/-- · 分时");
    assert.equal(empty.busy, "false");
    assert.equal(empty.live, false);
    empty.cards.forEach((card, index) => {
      expectXYWH(card.rect, [12, 220, 428][index], 46, 198, 176, "empty card");
      assert.equal(card.disabled, true);
      assert.match(card.cls, /\bdir-none\b/);
      assert.equal(card.price, "--");
      assert.equal(card.pts, "--");
      assert.equal(card.chip, "--");
      assert.equal(card.empty, "暂无数据");
      assert.match(card.aria, /^查看.+详情，暂无行情$/);
      assert.match(card.plotAria, /暂无行情$/);
      assert.equal(card.bodyHidden, false);
      assert.equal(card.skeletonHidden, true);
      assert.equal(card.lineVisible, false, "empty cards must not draw a fake flat line");
    });
    const firstCard = await page.rect('button.card[data-code="sh000001"]');
    await page.click(firstCard.x + firstCard.w / 2, firstCard.y + firstCard.h / 2);
    await page.sleep(80);
    assert.equal(await page.evaluate(() => document.querySelector("#detail").hidden), true, "disabled empty cards do not open a detail");
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await page.close();
  }

  const partial = cloneFixture();
  partial.minute[0] = [];
  partial.candles[0] = [];
  partial.quotes[1] = { ...partial.quotes[1], name: "科创50指数", price: null, previousClose: null, open: null, high: null, low: null, volume: null, amount: null, amplitude: null, change: null, pct: null, quoteTime: "" };
  server.ctx.fixture = partial;
  page = await browser.newPage();
  try {
    await page.navigate(server.url("?preview=1&mode=line"));
    await page.waitFor(() => document.querySelectorAll("button.card").length === 3 && document.querySelector("#market").textContent === "已收盘" && document.querySelector('button.card[data-code="sz399006"] .card-price').textContent === "2456.78", { timeoutMs: 3000, label: "partial data rendered" });
    await page.sleep(90);
    const info = await page.evaluate(() => {
      const q = (sel) => document.querySelector(sel);
      const card = (code) => {
        const el = q('button.card[data-code="' + code + '"]');
        return {
          disabled: el.disabled, cls: el.className, price: el.querySelector(".card-price").textContent, pts: el.querySelector(".pts").textContent, chip: el.querySelector(".pct-chip").textContent,
          empty: el.querySelector(".spark-empty").hidden ? null : el.querySelector(".spark-empty").textContent, aria: el.getAttribute("aria-label"), plotAria: el.querySelector(".spark-plot").getAttribute("aria-label"),
          lineVisible: getComputedStyle(el.querySelector(".layer-line")).display !== "none", axisTicks: Array.from(el.querySelectorAll(".spark-axis .axis-tick")).map((n) => n.textContent),
        };
      };
      return { market: q("#market").textContent, updated: q("#updated").textContent, clock: q("#clock").textContent, cards: { sh000001: card("sh000001"), sh000688: card("sh000688"), sz399006: card("sz399006") } };
    });
    assert.equal(info.market, "已收盘");
    assert.equal(info.updated, "更新于 15:15:37");
    assert.equal(info.clock, "15:15");
    assert.equal(info.cards.sh000001.disabled, false);
    assert.equal(info.cards.sh000001.price, "3619.74");
    assert.equal(info.cards.sh000001.pts, "▲ +3.70");
    assert.equal(info.cards.sh000001.chip, "+0.10%");
    assert.equal(info.cards.sh000001.empty, "暂无分时数据");
    assert.equal(info.cards.sh000001.lineVisible, false);
    assert.ok(info.cards.sh000001.plotAria.includes("暂无分时数据"), info.cards.sh000001.plotAria);
    assert.deepEqual(info.cards.sh000001.axisTicks, ["09:30", "11:30/13:00", "15:00"]);
    assert.equal(info.cards.sh000688.disabled, true);
    assert.match(info.cards.sh000688.cls, /\bdir-none\b/);
    assert.equal(info.cards.sh000688.price, "--");
    assert.equal(info.cards.sh000688.pts, "--");
    assert.equal(info.cards.sh000688.chip, "--");
    assert.equal(info.cards.sh000688.empty, "暂无数据");
    assert.equal(info.cards.sh000688.aria, "查看科创50详情，暂无行情");
    assert.equal(info.cards.sh000688.lineVisible, false);
    assert.equal(info.cards.sz399006.disabled, false);
    assert.equal(info.cards.sz399006.price, "2456.78");
    assert.equal(info.cards.sz399006.empty, null);
    assert.equal(info.cards.sz399006.lineVisible, true);

    const zero = await page.rect('button.card[data-code="sh000001"]');
    await page.click(zero.x + zero.w / 2, zero.y + zero.h / 2);
    await waitDetail(page, "上证");
    await page.sleep(220);
    const detail = await page.evaluate(() => {
      const q = (sel) => document.querySelector(sel);
      const norm = (v) => String(v || "").replace(/\s+/g, " ").trim();
      return {
        price: q("#detailPrice").textContent, delta: norm(q("#detailDelta").innerText), emptyHidden: q("#detailEmpty").hidden, emptyText: norm(q("#detailEmpty").innerText),
        lineVisible: getComputedStyle(q("#detailPlotSvg .layer-line")).display !== "none",
        volVisible: Array.from(document.querySelectorAll("#detailVolSvg .layer-vol-line rect")).some((r) => getComputedStyle(r).display !== "none"),
        priceTicks: Array.from(document.querySelectorAll("#detailPriceAxis span")).map((n) => n.textContent),
        stats: Array.from(document.querySelectorAll("#detailStats dd")).map((d) => norm(d.textContent).replace(/\s+/g, "")),
        aria: q("#detailPlotArea").getAttribute("aria-label"),
        timeTicks: Array.from(document.querySelectorAll("#detailAxis .tick")).map((n) => n.textContent.replace(/\s+/g, " ").trim()),
      };
    });
    assert.equal(detail.price, "3619.74");
    assert.equal(detail.delta, "▲ +3.70 +0.10%");
    assert.equal(detail.emptyHidden, false);
    assert.equal(detail.emptyText, "暂无分时数据");
    assert.equal(detail.lineVisible, false, "detail must not draw a fake flat line when minute data is missing");
    assert.equal(detail.volVisible, false);
    assert.deepEqual(detail.priceTicks, ["--", "--", "--"]);
    assert.deepEqual(detail.stats, EXPECTED_BY_CODE.sh000001.stats, "quote stats stay readable even when the chart is missing");
    assert.ok(detail.aria.includes("暂无分时数据") && detail.aria.includes("现价 3619.74") && detail.aria.includes("上涨 0.10%"), detail.aria);
    assert.deepEqual(detail.timeTicks, ["09:30", "10:30", "11:30 / 13:00", "14:00", "15:00"]);
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#detail").hidden === true, { label: "detail closed" });
    const bad = await page.rect('button.card[data-code="sh000688"]');
    await page.click(bad.x + bad.w / 2, bad.y + bad.h / 2);
    await page.sleep(80);
    assert.equal(await page.evaluate(() => document.querySelector("#detail").hidden), true);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await page.close();
    resetFixture();
  }
});

test("first-load offline (HTTP 503): skeleton becomes 暂时无法获取行情 with retry copy and disabled cards, then recovers in place on the next poll", { skip, timeout: 30000 }, async () => {
  resetFixture();
  server.ctx.fixture = cloneFixture();
  server.ctx.mode = "error";
  const page = await browser.newPage();
  try {
    await page.navigate(server.url("?preview=1&mode=line"));
    await installRect(page);
    await page.waitFor(() => document.querySelector("#market").textContent === "离线" && Array.from(document.querySelectorAll(".spark-empty")).length === 3 && Array.from(document.querySelectorAll(".spark-empty")).every((node) => !node.hidden && node.textContent === "暂时无法获取行情"), { timeoutMs: 3000, label: "first-load offline state" });
    await page.sleep(80);
    const offline = await page.evaluate(() => {
      const rect = window.__rect;
      const q = (sel) => document.querySelector(sel);
      return {
        market: q("#market").textContent, updated: q("#updated").textContent, clock: q("#clock").textContent, modeSub: q("#modeSub").textContent, busy: q("#grid").getAttribute("aria-busy"), announcer: q("#liveAnnouncer").textContent,
        cards: Array.from(document.querySelectorAll("button.card")).map((card) => ({
          rect: rect(card), disabled: card.disabled, price: card.querySelector(".card-price").textContent, pts: card.querySelector(".pts").textContent, chip: card.querySelector(".pct-chip").textContent,
          empty: card.querySelector(".spark-empty").textContent, aria: card.getAttribute("aria-label"), plotAria: card.querySelector(".spark-plot").getAttribute("aria-label"),
          bodyHidden: card.querySelector(".card-body").hidden, skeletonHidden: card.querySelector(".card-skeleton").hidden,
        })),
      };
    });
    assert.equal(offline.market, "离线");
    assert.equal(offline.updated, "连接中断 · 正在重试");
    assert.equal(offline.clock, "--:--");
    assert.equal(offline.modeSub, "--/-- · 分时");
    assert.equal(offline.busy, "false");
    assert.equal(offline.announcer, "行情连接中断，正在重试");
    offline.cards.forEach((card, index) => {
      expectXYWH(card.rect, [12, 220, 428][index], 46, 198, 176, "offline card");
      assert.equal(card.disabled, true);
      assert.equal(card.price, "--");
      assert.equal(card.pts, "--");
      assert.equal(card.chip, "--");
      assert.equal(card.empty, "暂时无法获取行情");
      assert.match(card.aria, /^查看.+详情，暂无行情$/);
      assert.match(card.plotAria, /暂时无法获取行情$/);
      assert.equal(card.bodyHidden, false);
      assert.equal(card.skeletonHidden, true);
    });
    await page.evaluate(() => { window.__offlineCards = Array.from(document.querySelectorAll("button.card")); });
    await assertClean(page, { onlyNetworkLog: true });

    server.ctx.mode = "ok";
    await waitCards(page, { timeoutMs: 6000 });
    await page.sleep(120);
    const recovered = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll("button.card"));
      return {
        market: document.querySelector("#market").textContent, updated: document.querySelector("#updated").textContent, clock: document.querySelector("#clock").textContent,
        announcer: document.querySelector("#liveAnnouncer").textContent, busy: document.querySelector("#grid").getAttribute("aria-busy"),
        sameCards: cards.length === 3 && cards.every((c, i) => c === window.__offlineCards[i]),
        cards: cards.map((c) => ({ disabled: c.disabled, price: c.querySelector(".card-price").textContent, emptyHidden: c.querySelector(".spark-empty").hidden, bodyHidden: c.querySelector(".card-body").hidden, skeletonHidden: c.querySelector(".card-skeleton").hidden })),
      };
    });
    assert.equal(recovered.market, "已收盘");
    assert.equal(recovered.updated, "更新于 15:15:37");
    assert.equal(recovered.clock, "15:15");
    assert.equal(recovered.busy, "false");
    assert.equal(recovered.announcer, "", "recovery clears the offline announcement");
    assert.equal(recovered.sameCards, true, "recovery reuses the same card button nodes");
    recovered.cards.forEach((card, index) => {
      assert.equal(card.disabled, false);
      assert.equal(card.price, EXPECTED[index].priceText);
      assert.equal(card.emptyHidden, true);
      assert.equal(card.bodyHidden, false);
      assert.equal(card.skeletonHidden, true);
    });
    await assertClean(page, { allowNetworkLog: true });
    await assertLocalRequestsOnly(page, server);
  } finally {
    server.ctx.mode = "ok";
    await page.close();
  }
});
