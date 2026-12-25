// v3 headless acceptance: search overlay, debounce/race/IME, add/duplicate/limit, error & rollback.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { findChrome, launchBrowser, sleep } from "./support/chrome.mjs";
import { startFixtureServer } from "./support-v3/server.mjs";
import { makeFixture, makeSnapshot, makeManyItems, searchResultsFor, EXPECTED_BY_CODE } from "./support-v3/fixture.mjs";
import { waitReady, assertClean, assertLocalRequestsOnly, assertNoPageOverflow, rowOrder, activeInfo, liveText, toastInfo, waitPutCount } from "./support-v3/ui.mjs";

const chromePath = findChrome();
const skip = chromePath ? false : "未找到本机 Chrome/Chromium（可用 ATOLL_CHROME 指定）；跳过 headless 验收";
let browser = null;
before(async () => { if (!skip) browser = await launchBrowser({ executable: chromePath }); });
after(async () => { if (browser) await browser.close(); });

async function openApp({ fixture = makeFixture(), query = "", beforeNavigate = null } = {}) {
  const server = await startFixtureServer({ fixture });
  if (beforeNavigate) beforeNavigate(server);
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
async function openSearch(page, entry = "addBtn") {
  if (entry === "slash") await page.press("/");
  else await page.clickSelector("#" + entry);
  await page.waitFor(() => document.querySelector("#searchOverlay").hidden === false, { label: "search overlay open" });
  await sleep(30);
}
async function waitSearchRows(page, count, timeoutMs = 5000) {
  await page.waitFor((expected) => document.querySelectorAll("#searchResults .search-row[role=option]").length === expected, { timeoutMs, args: [count], label: "search rows = " + count });
}
async function searchRowData(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll("#searchResults .search-row")).map((row) => ({
    code: row.dataset.code,
    id: row.id,
    role: row.getAttribute("role"),
    state: row.dataset.state,
    selected: row.getAttribute("aria-selected"),
    active: row.classList.contains("is-active"),
    name: row.querySelector(".sr-name")?.textContent.trim() ?? null,
    sub: row.querySelector(".sr-sub")?.textContent.trim() ?? null,
    stateText: row.querySelector(".sr-state")?.textContent.trim() ?? null,
    height: row.getBoundingClientRect().height,
  })));
}
async function searchState(page) {
  return page.evaluate(() => ({
    overlayHidden: document.querySelector("#searchOverlay").hidden,
    input: document.querySelector("#searchInput").value,
    status: document.querySelector("#searchStatus").textContent.trim(),
    activeDescendant: document.querySelector("#searchInput").getAttribute("aria-activedescendant"),
    emptyHidden: document.querySelector("#searchEmpty").hidden,
    emptyTitle: document.querySelector("#searchEmptyTitle").textContent.trim(),
    emptyDesc: document.querySelector("#searchEmptyDesc").textContent.trim(),
    retryHidden: document.querySelector("#searchRetry").hidden,
    clearHidden: document.querySelector("#searchClear").hidden,
    busy: document.querySelector("#searchResults").getAttribute("aria-busy"),
    options: document.querySelectorAll("#searchResults .search-row").length,
    skeletonRows: document.querySelectorAll("#searchResults .search-sk").length,
  }));
}
async function clearSearch(page) {
  await page.evaluate(() => { const b = document.querySelector("#searchClear"); if (!b.hidden) b.click(); });
  await sleep(30);
}

test("search entry points & dialog contract: addBtn/addRowBtn/slash open a viewport-filling fluid modal, Esc/close restore focus, Tab trap", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    assert.equal(await page.evaluate(() => document.querySelector("#addBtn").getAttribute("aria-expanded")), "false");
    await openSearch(page, "addBtn");
    const opened = await page.evaluate(() => {
      const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
      const shell = document.querySelector("#shell");
      const overlay = document.querySelector("#searchOverlay");
      const input = document.querySelector("#searchInput");
      return {
        innerWidth, innerHeight,
        overlay: rect("#searchOverlay"), field: rect(".search-field"), input: rect("#searchInput"), results: rect("#searchResults"), empty: rect("#searchEmpty"), foot: rect(".search-foot"),
        shellInert: shell.inert === true || shell.hasAttribute("inert"), shellAriaHidden: shell.getAttribute("aria-hidden"),
        addExpanded: document.querySelector("#addBtn").getAttribute("aria-expanded"),
        activeId: document.activeElement ? document.activeElement.id : null,
        overlayRole: overlay.getAttribute("role"), modal: overlay.getAttribute("aria-modal"), labelledby: overlay.getAttribute("aria-labelledby"),
        inputRole: input.getAttribute("role"), controls: input.getAttribute("aria-controls"), maxlength: input.getAttribute("maxlength"),
        resultsRole: document.querySelector("#searchResults").getAttribute("role"), resultsLabel: document.querySelector("#searchResults").getAttribute("aria-label"),
        bodyView: document.body.dataset.view,
      };
    });
    // Fluid search dialog: fills the current viewport, field/results/footer stack inside it.
    assert.ok(Math.abs(opened.overlay.x) <= 0.75 && Math.abs(opened.overlay.y) <= 0.75 && Math.abs(opened.overlay.w - opened.innerWidth) <= 0.75 && Math.abs(opened.overlay.h - opened.innerHeight) <= 0.75, "search overlay fills viewport: " + JSON.stringify({ overlay: opened.overlay, innerWidth: opened.innerWidth, innerHeight: opened.innerHeight }));
    assert.ok(opened.field.w > 0 && opened.field.h > 0 && opened.field.x >= opened.overlay.x && opened.field.x + opened.field.w <= opened.overlay.x + opened.overlay.w + 0.75 && opened.field.y >= opened.overlay.y - 0.75, "search field inside overlay");
    assert.ok(opened.input.h > 0 && opened.input.h <= opened.field.h + 0.75 && opened.input.w > opened.input.h, "search input fills the field height/width");
    for (const [name, box] of [["results", opened.results], ["empty", opened.empty]]) {
      assert.ok(box.w > 0 && box.h > 0, name + " has size");
      assert.ok(Math.abs(box.w - opened.field.w) <= 1.5 && Math.abs(box.x - opened.field.x) <= 0.75, name + " spans the search field width");
      assert.ok(box.y >= opened.field.y + opened.field.h - 0.75, name + " overlaps the search field");
      assert.ok(box.y + box.h <= opened.foot.y + 0.75, name + " overlaps the search footer");
    }
    assert.ok(opened.foot.h > 0 && opened.foot.y >= 0 && opened.foot.y + opened.foot.h <= opened.innerHeight + 0.5, "search footer stays inside viewport: " + JSON.stringify(opened.foot));
    assert.ok(opened.foot.x >= opened.overlay.x && opened.foot.x + opened.foot.w <= opened.overlay.x + opened.overlay.w + 0.75, "search footer stays inside overlay width");
    assert.equal(opened.shellInert, true);
    assert.equal(opened.shellAriaHidden, "true");
    assert.equal(opened.addExpanded, "true");
    assert.equal(opened.activeId, "searchInput", "opening search focuses the input");
    assert.equal(opened.overlayRole, "dialog");
    assert.equal(opened.modal, "true");
    assert.equal(opened.labelledby, "searchTitle");
    assert.equal(opened.inputRole, "combobox");
    assert.equal(opened.controls, "searchResults");
    assert.equal(opened.maxlength, "32");
    assert.equal(opened.resultsRole, "listbox");
    assert.equal(opened.resultsLabel, "搜索结果");
    const idle = await searchState(page);
    assert.equal(idle.emptyHidden, false);
    assert.equal(idle.emptyTitle, "搜索 A 股、指数与 ETF");
    assert.ok(idle.emptyDesc.includes("输入名称、6 位代码或拼音首字母"), "idle desc: " + idle.emptyDesc);
    assert.equal(idle.status, "输入名称、代码或拼音首字母");
    assert.equal(idle.retryHidden, true);
    assert.equal(idle.clearHidden, true);
    assert.equal(idle.activeDescendant, null);
    assert.equal(idle.options, 0);
    assert.equal(server.ctx.searchRequests.length, 0, "opening search with an empty query sends no request");

    // Tab trap with empty input: [input, searchClose].
    await page.press("Tab");
    assert.equal((await activeInfo(page)).id, "searchClose");
    await page.press("Tab");
    assert.equal((await activeInfo(page)).id, "searchInput", "Tab wraps within the dialog");
    await page.press("Tab", { shift: true });
    assert.equal((await activeInfo(page)).id, "searchClose", "Shift+Tab wraps backwards");

    // Esc closes and restores focus + aria-expanded + inert.
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "search closed by Escape" });
    const closed = await page.evaluate(() => ({
      inert: document.querySelector("#shell").inert === true || document.querySelector("#shell").hasAttribute("inert"),
      ariaHidden: document.querySelector("#shell").getAttribute("aria-hidden"),
      expanded: document.querySelector("#addBtn").getAttribute("aria-expanded"),
      activeId: document.activeElement.id,
    }));
    assert.deepEqual(closed, { inert: false, ariaHidden: null, expanded: "false", activeId: "addBtn" });

    // #addRowBtn entry: closing via the × button returns focus to the add row.
    await openSearch(page, "addRowBtn");
    await page.clickSelector("#searchClose");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "search closed by ×" });
    assert.equal((await activeInfo(page)).id, "addRowBtn");

    // Slash opens from a focused row; Esc returns focus to that row pick.
    const row2 = await page.evaluate(() => { const r = document.querySelector('#watchRows .row[data-code="sh000688"] .row-pick').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.click(row2.x, row2.y);
    assert.equal((await activeInfo(page)).code, "sh000688");
    await page.press("/");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden === false, { label: "slash opened search" });
    assert.equal((await activeInfo(page)).id, "searchInput");
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "search closed after slash" });
    const restored = await activeInfo(page);
    assert.equal(restored.action, "pick");
    assert.equal(restored.code, "sh000688", "Esc returns focus to the slash trigger row");

    // While detail is open, slash is ignored.
    await page.press("Enter");
    await page.waitFor(() => document.querySelector("#detail").hidden === false, { label: "detail open" });
    await page.press("/");
    await sleep(80);
    assert.equal(await page.evaluate(() => document.querySelector("#searchOverlay").hidden), true, "slash must not open search over detail");
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#detail").hidden, { label: "detail closed" });
    await assertNoPageOverflow(page);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("search debounce, query variants, clear, highlighting and stale-response race", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await openSearch(page, "addBtn");

    // Fast typing coalesces into a single request for the final query.
    for (const ch of "gzmt") { await page.typeText(ch); await sleep(35); }
    assert.equal(server.ctx.searchRequests.length, 0, "no request before the 250ms debounce elapses");
    await sleep(90);
    assert.equal(server.ctx.searchRequests.length, 0, "debounce resets on every keystroke");
    await waitSearchRows(page, 1);
    assert.equal(server.ctx.searchRequests.length, 1, "fast typing sends exactly one request");
    assert.equal(server.ctx.searchRequests[0].query, "gzmt");
    let rows = await searchRowData(page);
    assert.equal(rows.length, 1);
    assert.deepEqual({ code: rows[0].code, id: rows[0].id, role: rows[0].role, state: rows[0].state, selected: rows[0].selected, active: rows[0].active, name: rows[0].name, sub: rows[0].sub, stateText: rows[0].stateText }, {
      code: "sh600519", id: "search-opt-sh600519", role: "option", state: "idle", selected: "true", active: true, name: "贵州茅台", sub: "SH · 600519 · 股票", stateText: "＋ 添加",
    });
    assert.ok(!/1688\.00|现价/.test(rows[0].sub + rows[0].stateText), "search results do not show prices");
    let state = await searchState(page);
    assert.equal(state.status, "找到 1 个结果");
    assert.equal(state.activeDescendant, "search-opt-sh600519");
    assert.equal(state.emptyHidden, true);
    assert.equal(state.clearHidden, false);
    assert.equal(state.busy, "false");
    // With a value, Tab trap goes [input, clear, close].
    await page.press("Tab");
    assert.equal((await activeInfo(page)).id, "searchClear");
    await page.press("Tab");
    assert.equal((await activeInfo(page)).id, "searchClose");
    await page.press("Tab");
    assert.equal((await activeInfo(page)).id, "searchInput");

    // Clear returns to idle without issuing another request.
    await clearSearch(page);
    const requestsAfterClear = server.ctx.searchRequests.length;
    state = await searchState(page);
    assert.equal(state.input, "");
    assert.equal(state.emptyHidden, false);
    assert.equal(state.emptyTitle, "搜索 A 股、指数与 ETF");
    assert.equal(state.clearHidden, true);
    assert.equal(state.options, 0);
    assert.equal(state.activeDescendant, null);
    assert.equal(server.ctx.searchRequests.length, requestsAfterClear);

    // Chinese name, 6-digit code and pinyin all reach the API and render results.
    for (const query of ["贵州茅台", "600519", "mt"]) {
      await page.typeText(query);
      await waitSearchRows(page, 1);
      rows = await searchRowData(page);
      assert.equal(rows[0].name, "贵州茅台", query + " -> 贵州茅台");
      assert.equal(rows[0].code, "sh600519");
      const last = server.ctx.searchRequests[server.ctx.searchRequests.length - 1];
      assert.equal(last.query, query);
      assert.equal(last.url, "/api/search?q=" + encodeURIComponent(query));
      await clearSearch(page);
    }

    // "000001" returns two distinct symbols; the first addable row is highlighted by default.
    await page.typeText("000001");
    await waitSearchRows(page, 2);
    rows = await searchRowData(page);
    assert.deepEqual(rows.map((row) => [row.code, row.name, row.sub, row.state, row.stateText]), [
      ["sh000001", "上证指数", "SH · 000001 · 指数", "added", "✓ 已添加"],
      ["sz000001", "平安银行", "SZ · 000001 · 股票", "idle", "＋ 添加"],
    ]);
    assert.deepEqual(rows.map((row) => row.selected), ["false", "true"], "first addable row is highlighted when the first result is already added");
    assert.equal(rows[1].active, true);
    state = await searchState(page);
    assert.equal(state.activeDescendant, "search-opt-sz000001");
    assert.equal(state.status, "找到 2 个结果");
    await page.press("ArrowUp");
    rows = await searchRowData(page);
    assert.deepEqual(rows.map((row) => row.selected), ["true", "false"]);
    assert.equal((await searchState(page)).activeDescendant, "search-opt-sh000001");
    await page.press("ArrowUp");
    assert.equal((await searchState(page)).activeDescendant, "search-opt-sh000001", "ArrowUp stops at the first option");
    await page.press("ArrowDown");
    await page.press("ArrowDown");
    assert.equal((await searchState(page)).activeDescendant, "search-opt-sz000001", "ArrowDown stops at the last option");
    await clearSearch(page);

    // Stale-response race: slow A (old query) must not overwrite fast B (current query).
    server.ctx.searchHandler = async ({ query }) => {
      if (query === "gzmt") return { delayMs: 420, body: { results: [{ code: "sh600688", name: "中国石化", pinyin: "zgsh", type: "GP-A", market: "sh" }] } };
      if (query === "600519") return { delayMs: 10, body: { results: [{ code: "sh600519", name: "贵州茅台", pinyin: "gzmt", type: "GP-A", market: "sh" }] } };
      return { delayMs: 0, body: { results: [] } };
    };
    await page.typeText("gzmt");
    await sleep(280);
    assert.ok(server.ctx.searchRequests.some((entry) => entry.query === "gzmt"), "slow query A was sent");
    await clearSearch(page);
    await page.typeText("600519");
    await waitSearchRows(page, 1);
    await sleep(500);
    rows = await searchRowData(page);
    assert.equal(rows.length, 1, "the stale slow response must be discarded");
    assert.equal(rows[0].name, "贵州茅台");
    state = await searchState(page);
    assert.equal(state.emptyHidden, true, "AbortError from the superseded request does not enter the error state");
    assert.equal(state.status, "找到 1 个结果");
    server.ctx.searchHandler = null;
    await clearSearch(page);

    // Empty results state echoes the query as plain text.
    await page.typeText("zzqqq");
    await page.waitFor(() => document.querySelector("#searchEmpty").hidden === false && document.querySelector("#searchEmptyTitle").textContent.includes("zzqqq"), { label: "empty search state" });
    state = await searchState(page);
    assert.equal(state.emptyTitle, "未找到「zzqqq」");
    assert.ok(state.emptyDesc.includes("支持 A 股、指数与 ETF"), "empty desc: " + state.emptyDesc);
    assert.equal(state.status, "未找到「zzqqq」相关的 A 股、指数或 ETF");
    assert.equal(state.retryHidden, true);
    assert.equal(state.options, 0);
    assert.equal(state.activeDescendant, null);
    assert.equal(state.input, "zzqqq", "the query is preserved in the input");
    await clearSearch(page);
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "search closed" });
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("search error & retry: 502 / network failure show fixed copy, clear stale options, and retry re-runs the current query", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await openSearch(page, "addBtn");
    // First a successful query so we can prove the error state clears stale options.
    await page.typeText("gzmt");
    await waitSearchRows(page, 1);
    assert.equal((await searchState(page)).activeDescendant, "search-opt-sh600519");
    server.ctx.searchMode = "error";
    await clearSearch(page);
    await page.typeText("600519");
    await page.waitFor(() => document.querySelector("#searchEmpty").hidden === false && document.querySelector("#searchEmptyTitle").textContent.includes("搜索服务暂时不可用"), { label: "502 error state" });
    let state = await searchState(page);
    assert.equal(state.emptyTitle, "搜索服务暂时不可用，请稍后重试");
    assert.ok(state.emptyDesc.includes("可稍后重试或修改关键词"), "error desc: " + state.emptyDesc);
    assert.equal(state.status, "搜索服务暂时不可用，请稍后重试");
    assert.equal(state.retryHidden, false, "retry button is offered in the error state");
    assert.equal(state.options, 0, "stale option rows are removed on error");
    assert.equal(state.activeDescendant, null, "aria-activedescendant is cleared on error");
    assert.equal(state.busy, "false");
    assert.equal(state.input, "600519", "the query is kept for retry");

    // Retry with the server healthy again: same query is re-sent and results appear.
    server.ctx.searchMode = "ok";
    const requestsBeforeRetry = server.ctx.searchRequests.length;
    await page.clickSelector("#searchRetry");
    await waitSearchRows(page, 1);
    state = await searchState(page);
    assert.equal(state.emptyHidden, true, "empty/error pane is replaced by results");
    const retryVisible = await page.evaluate(() => { const btn = document.querySelector("#searchRetry"); return !btn.hidden && btn.getClientRects().length > 0; });
    assert.equal(retryVisible, false, "retry is no longer visible after a successful retry");
    assert.equal(state.status, "找到 1 个结果");
    assert.equal(server.ctx.searchRequests.length, requestsBeforeRetry + 1);
    assert.equal(server.ctx.searchRequests[server.ctx.searchRequests.length - 1].query, "600519");
    assert.equal((await searchRowData(page))[0].code, "sh600519");

    // Editing the query after an error automatically re-searches.
    server.ctx.searchMode = "error";
    await clearSearch(page);
    await page.typeText("gzmt");
    await page.waitFor(() => document.querySelector("#searchEmptyTitle").textContent.includes("搜索服务暂时不可用"), { label: "second 502 error" });
    server.ctx.searchMode = "ok";
    await clearSearch(page);
    await page.typeText("mt");
    await waitSearchRows(page, 1);
    assert.equal((await searchState(page)).emptyHidden, true);
    assert.equal((await searchRowData(page))[0].name, "贵州茅台");

    // Network failure (connection dropped) also maps to the same error state.
    server.ctx.searchMode = "network";
    await clearSearch(page);
    await page.typeText("payh");
    await page.waitFor(() => document.querySelector("#searchEmpty").hidden === false && document.querySelector("#searchEmptyTitle").textContent.includes("搜索服务暂时不可用"), { timeoutMs: 4000, label: "network failure error state" });
    state = await searchState(page);
    assert.equal(state.emptyTitle, "搜索服务暂时不可用，请稍后重试");
    assert.equal(state.retryHidden, false);
    assert.equal(state.options, 0);
    assert.equal(state.activeDescendant, null);
    server.ctx.searchMode = "ok";
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "search closed" });
    await assertClean(page, { onlyNetworkLog: true });
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("IME composition: no requests or Enter/Esc/Arrow actions during composition; commit triggers one debounced query", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await openSearch(page, "addBtn");
    await page.imeSetComposition("贵州");
    assert.equal(await page.evaluate(() => document.querySelector("#searchInput").value), "贵州");
    await sleep(360);
    assert.equal(server.ctx.searchRequests.length, 0, "no request while composing, even after the debounce window");
    await page.imeSetComposition("贵州茅台");
    await sleep(300);
    assert.equal(server.ctx.searchRequests.length, 0, "composition updates still do not query");

    // Keys pressed while composing must not trigger application actions (no add/close/move/no navigation).
    await page.evaluate(() => {
      const input = document.querySelector("#searchInput");
      const fire = (key, extra = {}) => {
        const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra });
        Object.defineProperty(event, "keyCode", { get: () => 229 });
        input.dispatchEvent(event);
      };
      fire("Enter");
      fire("Escape");
      fire("ArrowDown");
    });
    await sleep(60);
    assert.equal(await page.evaluate(() => document.querySelector("#searchOverlay").hidden), false, "Enter/Escape while composing must not close or add");
    assert.equal(server.ctx.puts.length, 0, "Enter while composing must not add");
    assert.equal((await searchState(page)).options, 0);

    // Commit the IME text: compositionend schedules the normal debounce.
    const requestsBefore = server.ctx.searchRequests.length;
    await page.imeCommit("贵州茅台");
    assert.equal(await page.evaluate(() => document.querySelector("#searchInput").value), "贵州茅台");
    await sleep(80);
    assert.equal(server.ctx.searchRequests.length, requestsBefore, "commit waits for the debounce timer");
    await waitSearchRows(page, 1);
    assert.equal(server.ctx.searchRequests.length, requestsBefore + 1);
    assert.equal(server.ctx.searchRequests[server.ctx.searchRequests.length - 1].query, "贵州茅台");
    assert.equal((await searchRowData(page))[0].name, "贵州茅台");

    // Enter after the composition is committed adds the highlighted result.
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4 && document.querySelector("#searchOverlay").hidden, { label: "IME-searched item added" });
    await waitPutCount(server, 1);
    assert.deepEqual(server.ctx.puts[0].items.map((item) => item.code), ["sh000001", "sh000688", "sz399006", "sh600519"]);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("add via keyboard and click: optimistic row + pending quote, PUT fills quote, duplicate rows locate existing without PUT", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    server.ctx.putDelayMs = 350;
    await openSearch(page, "addBtn");
    await page.typeText("gzmt");
    await waitSearchRows(page, 1);
    const requestAtEnter = server.ctx.putRequests;
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4 && document.querySelector("#searchOverlay").hidden, { label: "optimistic row added" });
    await page.waitFor(() => (document.querySelector("#liveAnnouncer").textContent || "").includes("已添加"), { timeoutMs: 1500, label: "add announcement" });
    const optimistic = await page.evaluate(() => {
      const row = document.querySelector('#watchRows .row[data-code="sh600519"]');
      return {
        rows: Array.from(document.querySelectorAll("#watchRows .row")).map((el) => el.dataset.code),
        selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
        pickCurrent: row && row.querySelector(".row-pick").getAttribute("aria-current"),
        price: row ? row.querySelector(".price").textContent.trim() : null,
        priceClass: row ? row.querySelector(".price").className : null,
        pct: row ? row.querySelector(".pct").textContent.replace(/\s+/g, "") : null,
        isNew: row ? row.classList.contains("is-new") : false,
        activeAction: document.activeElement?.dataset?.action ?? null,
        activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
        focused: document.querySelector("#focused").dataset.code,
        focusedName: document.querySelector("#focusedName").textContent.trim(),
        focusedPrice: document.querySelector("#focusedPrice").textContent.trim(),
        countSub: document.querySelector("#countSub").textContent.trim(),
        toast: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
        live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      };
    });
    assert.deepEqual(optimistic.rows, ["sh000001", "sh000688", "sz399006", "sh600519"]);
    assert.equal(optimistic.selected, "sh600519");
    assert.equal(optimistic.pickCurrent, "true");
    assert.equal(optimistic.price, "--", "new row shows -- until the first quote arrives");
    assert.ok(optimistic.priceClass.includes("is-empty"), "pending price is is-empty: " + optimistic.priceClass);
    assert.equal(optimistic.pct, "--");
    assert.equal(optimistic.isNew, true, "new row gets the .is-new highlight");
    assert.equal(optimistic.activeAction, "pick");
    assert.equal(optimistic.activeCode, "sh600519", "focus moves to the new row pick button");
    assert.equal(optimistic.focused, "sh600519");
    assert.equal(optimistic.focusedName, "贵州茅台");
    assert.equal(optimistic.focusedPrice, "--");
    assert.equal(optimistic.countSub, "自选 4/30");
    assert.ok(optimistic.toast.includes("已添加 贵州茅台") && optimistic.toast.includes("自选 4/30"), "toast: " + optimistic.toast);
    assert.ok(optimistic.live.includes("已添加") && optimistic.live.includes("贵州茅台"), "live: " + optimistic.live);
    assert.notEqual(optimistic.live, optimistic.toast, "toast and #liveAnnouncer must not broadcast the same sentence (double announcement)");
    await waitPutCount(server, 1);
    await page.waitFor(() => document.querySelector("#focusedPrice").textContent.trim() === "1688.00", { label: "PUT snapshot fills the new quote" });
    const filled = await page.evaluate(() => {
      const row = document.querySelector('#watchRows .row[data-code="sh600519"]');
      return {
        rowPrice: row.querySelector(".price").textContent.trim(),
        rowPriceClass: row.querySelector(".price").className,
        rowPriceColor: getComputedStyle(row.querySelector(".price")).color,
        rowPct: row.querySelector(".pct").textContent.replace(/\s+/g, ""),
        focusedPrice: document.querySelector("#focusedPrice").textContent.trim(),
        focusedPct: document.querySelector("#focusedPct").textContent.trim(),
        focusedName: document.querySelector("#focusedName").textContent.trim(),
        focusedType: document.querySelector("#focusedType").textContent.trim(),
        focusedCode: document.querySelector("#focusedCode").textContent.trim(),
      };
    });
    assert.deepEqual(filled, { rowPrice: "1688.00", rowPriceClass: filled.rowPriceClass, rowPriceColor: EXPECTED_BY_CODE.sh600519.color, rowPct: "▲+0.74%", focusedPrice: "1688.00", focusedPct: "+0.74%", focusedName: "贵州茅台", focusedType: "股票", focusedCode: "SH · 600519" });
    assert.ok(filled.rowPriceClass.includes("is-empty") === false, "is-empty is removed once the quote arrives");
    assert.equal(server.ctx.putRequests, requestAtEnter + 1);
    assert.deepEqual(server.ctx.puts[0].raw, { items: [
      { code: "sh000001", name: "上证指数", type: "ZS" },
      { code: "sh000688", name: "科创50", type: "ZS" },
      { code: "sz399006", name: "创业板指", type: "ZS" },
      { code: "sh600519", name: "贵州茅台", type: "GP-A" },
    ] }, "PUT body is the full { items } array");

    // Re-open search for the same stock: row shows ✓ 已添加 and activating it locates the existing row without a PUT.
    server.ctx.putDelayMs = 0;
    await openSearch(page, "addRowBtn");
    await page.typeText("gzmt");
    await waitSearchRows(page, 1);
    let rows = await searchRowData(page);
    assert.equal(rows[0].state, "added");
    assert.equal(rows[0].stateText, "✓ 已添加");
    await page.clickSelector("#searchResults .search-row");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "added result closes search" });
    await sleep(120);
    let afterDup = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      focused: document.querySelector("#focused").dataset.code,
      activeAction: document.activeElement?.dataset?.action ?? null,
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
    }));
    assert.deepEqual(afterDup.rows, ["sh000001", "sh000688", "sz399006", "sh600519"], "no duplicate row is created");
    assert.equal(afterDup.activeAction, "pick");
    assert.equal(afterDup.activeCode, "sh600519", "existing row receives focus");
    assert.equal(afterDup.focused, "sh600519");
    await page.waitFor(() => (document.querySelector("#liveAnnouncer").textContent || "").includes("已在自选"), { timeoutMs: 1500, label: "already-added announcement" });
    afterDup = { live: await page.evaluate(() => (document.querySelector("#liveAnnouncer").textContent || "").trim()) };
    assert.ok(afterDup.live.includes("已在自选"), "announcement: " + afterDup.live);
    assert.equal(server.ctx.putRequests, 1, "duplicate activation must not send a PUT");

    // Click-add a new stock (平安银行): closes search, appends, selects and persists.
    await openSearch(page, "addBtn");
    await page.typeText("payh");
    await waitSearchRows(page, 1);
    rows = await searchRowData(page);
    assert.equal(rows[0].name, "平安银行");
    assert.equal(rows[0].state, "idle");
    await page.clickSelector("#searchResults .search-row");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 5 && document.querySelector("#searchOverlay").hidden, { label: "click-add appends row" });
    await waitPutCount(server, 2);
    await page.waitFor(() => document.querySelector("#focusedPrice").textContent.trim() === "10.50", { label: "click-added quote arrives" });
    const clickAdded = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      focusedName: document.querySelector("#focusedName").textContent.trim(),
      focusedType: document.querySelector("#focusedType").textContent.trim(),
      focusedPct: document.querySelector("#focusedPct").textContent.trim(),
      focusedColor: getComputedStyle(document.querySelector("#focusedPrice")).color,
      countSub: document.querySelector("#countSub").textContent.trim(),
      activeAction: document.activeElement?.dataset?.action ?? null,
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
    }));
    assert.deepEqual(clickAdded.rows, ["sh000001", "sh000688", "sz399006", "sh600519", "sz000001"]);
    assert.equal(clickAdded.selected, "sz000001");
    assert.equal(clickAdded.focusedName, "平安银行");
    assert.equal(clickAdded.focusedType, "股票");
    assert.equal(clickAdded.focusedPct, "-1.87%");
    assert.equal(clickAdded.focusedColor, EXPECTED_BY_CODE.sz000001.color);
    assert.equal(clickAdded.countSub, "自选 5/30");
    assert.equal(clickAdded.activeAction, "pick");
    assert.equal(clickAdded.activeCode, "sz000001");
    assert.deepEqual(server.ctx.puts[1].items.map((item) => item.code), ["sh000001", "sh000688", "sz399006", "sh600519", "sz000001"]);

    // "000001" now has both symbols already added: first row is highlighted (all added) and Enter only locates.
    await openSearch(page, "addBtn");
    await page.typeText("000001");
    await waitSearchRows(page, 2);
    rows = await searchRowData(page);
    assert.deepEqual(rows.map((row) => row.state), ["added", "added"]);
    assert.deepEqual(rows.map((row) => row.selected), ["true", "false"]);
    await page.press("Enter");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "all-added activation closes search" });
    await sleep(120);
    assert.equal(server.ctx.putRequests, 2, "locating an already-added stock sends no PUT");
    const located = await page.evaluate(() => ({ focused: document.querySelector("#focused").dataset.code, activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null, rows: document.querySelectorAll("#watchRows .row").length }));
    assert.equal(located.focused, "sh000001");
    assert.equal(located.activeCode, "sh000001");
    assert.equal(located.rows, 5);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("add failure rollback: HTTP 500 and network errors remove the optimistic row, restore order/focus and announce; retry succeeds", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    const row2 = await page.evaluate(() => { const r = document.querySelector('#watchRows .row[data-code="sh000688"] .row-pick').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.click(row2.x, row2.y);
    await page.waitFor(() => document.querySelector("#focused").dataset.code === "sh000688", { label: "select sh000688 before add" });
    server.ctx.putMode = "error";
    server.ctx.putDelayMs = 300;
    await openSearch(page, "addBtn");
    await page.typeText("gzmt");
    await waitSearchRows(page, 1);
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4 && document.querySelector("#searchOverlay").hidden, { label: "optimistic row shown" });
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 3 && !document.querySelector("#toast").hidden, { timeoutMs: 4000, label: "add rolled back after 500" });
    await page.waitFor(() => (document.querySelector("#liveAnnouncer").textContent || "").includes("添加失败"), { timeoutMs: 1500, label: "add failure announcement" });
    const rolled = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      focused: document.querySelector("#focused").dataset.code,
      focusedName: document.querySelector("#focusedName").textContent.trim(),
      focusedPrice: document.querySelector("#focusedPrice").textContent.trim(),
      countSub: document.querySelector("#countSub").textContent.trim(),
      activeId: document.activeElement ? document.activeElement.id : null,
      isNewRows: document.querySelectorAll("#watchRows .row.is-new").length,
      toastHidden: document.querySelector("#toast").hidden,
      toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
      toastActionHidden: document.querySelector("#toastAction").hidden,
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      searchHidden: document.querySelector("#searchOverlay").hidden,
    }));
    assert.deepEqual(rolled.rows, ["sh000001", "sh000688", "sz399006"]);
    assert.equal(rolled.selected, "sh000688", "previous selection is restored");
    assert.equal(rolled.focused, "sh000688");
    assert.equal(rolled.focusedName, "科创50");
    assert.equal(rolled.focusedPrice, "1320.50");
    assert.equal(rolled.countSub, "自选 3/30");
    assert.equal(rolled.activeId, "addBtn", "focus returns to #addBtn after an add failure");
    assert.equal(rolled.isNewRows, 0, "no lingering is-new highlight remains");
    assert.equal(rolled.toastHidden, false);
    assert.ok(rolled.toastText.includes("添加失败，请重试"), "error toast: " + rolled.toastText);
    assert.equal(rolled.toastActionHidden, true, "add failure toast has no undo action");
    assert.ok(rolled.live.includes("添加失败"), "live failure announcement: " + rolled.live);
    assert.notEqual(rolled.live, rolled.toastText, "failure toast and live announcement use different wording");
    assert.equal(rolled.searchHidden, true, "search does not reopen automatically after failure");
    assert.equal(server.ctx.puts.length, 1);
    assert.deepEqual(server.ctx.puts[0].items.map((item) => item.code), ["sh000001", "sh000688", "sz399006", "sh600519"]);
    assert.deepEqual(server.ctx.items.map((item) => item.code), ["sh000001", "sh000688", "sz399006"], "server state is untouched by the failed PUT");

    // Retrying with a healthy server succeeds.
    server.ctx.putMode = "ok";
    server.ctx.putDelayMs = 0;
    server.ctx.puts.length = 0;
    await openSearch(page, "addBtn");
    await page.typeText("gzmt");
    await waitSearchRows(page, 1);
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4 && document.querySelector("#searchOverlay").hidden, { label: "retry optimistic row" });
    await waitPutCount(server, 1);
    assert.equal(server.ctx.puts.length, 1, "successful retry sends exactly one PUT");
    assert.deepEqual(server.ctx.puts[0].items.map((item) => item.code), ["sh000001", "sh000688", "sz399006", "sh600519"]);
    await page.waitFor(() => document.querySelector("#focusedPrice").textContent.trim() === "1688.00", { label: "retry quote arrives" });
    assert.deepEqual(await rowOrder(page), ["sh000001", "sh000688", "sz399006", "sh600519"]);
    assert.equal(await page.evaluate(() => document.querySelector("#focused").dataset.code), "sh600519");
    assert.equal(await page.evaluate(() => document.querySelector("#countSub").textContent.trim()), "自选 4/30");

    // Network-level PUT failure (connection dropped) rolls back the same way.
    // (undici may transparently retry an idempotent PUT after a socket reset, so count attempts >= 1.)
    const putsBeforeNetwork = server.ctx.puts.length;
    server.ctx.putMode = "network";
    server.ctx.putDelayMs = 300;
    await openSearch(page, "addRowBtn");
    await page.typeText("payh");
    await waitSearchRows(page, 1);
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 5 && document.querySelector("#searchOverlay").hidden, { label: "second optimistic row" });
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4, { timeoutMs: 4000, label: "network failure rolls back" });
    await sleep(80);
    const rolled2 = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      focused: document.querySelector("#focused").dataset.code,
      toast: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
      countSub: document.querySelector("#countSub").textContent.trim(),
      activeId: document.activeElement ? document.activeElement.id : null,
    }));
    assert.deepEqual(rolled2.rows, ["sh000001", "sh000688", "sz399006", "sh600519"]);
    assert.equal(rolled2.focused, "sh600519", "selection reverts to the stock focused before the failed add");
    assert.ok(rolled2.toast.includes("添加失败，请重试"), "network error toast: " + rolled2.toast);
    assert.equal(rolled2.countSub, "自选 4/30");
    assert.equal(rolled2.activeId, "addBtn");
    const networkAttempts = server.ctx.puts.slice(putsBeforeNetwork);
    assert.ok(networkAttempts.length >= 1, "the failed add attempted at least one PUT");
    for (const attempt of networkAttempts) assert.deepEqual(attempt.items.map((item) => item.code), ["sh000001", "sh000688", "sz399006", "sh600519", "sz000001"]);
    assert.deepEqual(server.ctx.items.map((item) => item.code), ["sh000001", "sh000688", "sz399006", "sh600519"], "server state stays at the last committed list");
    server.ctx.putMode = "ok";
    server.ctx.putDelayMs = 0;
    await assertClean(page, { onlyNetworkLog: true });
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("30 limit: blocked add buttons show a toast without opening search or sending PUT; deleting one re-enables adding", { skip, timeout: 45000 }, async () => {
  const app = await openApp({ fixture: makeSnapshot({ items: makeManyItems(29) }) });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 29, timeoutMs: 8000 });
    assert.equal(await page.evaluate(() => document.querySelector("#countSub").textContent.trim()), "自选 29/30");
    await openSearch(page, "addBtn");
    await page.typeText("gzmt");
    await waitSearchRows(page, 1);
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 30 && document.querySelector("#searchOverlay").hidden, { label: "30th row added" });
    await waitPutCount(server, 1);
    await page.waitFor(() => document.querySelector("#countSub").textContent.trim() === "自选 30/30", { label: "count reaches 30/30" });
    const full = await page.evaluate(() => ({
      countSub: document.querySelector("#countSub").textContent.trim(),
      addRowText: document.querySelector("#addRowBtn").textContent.replace(/\s+/g, " ").trim(),
      addRowAriaDisabled: document.querySelector("#addRowBtn").getAttribute("aria-disabled"),
      addRowDisabled: document.querySelector("#addRowBtn").disabled,
      addBtnDisabled: document.querySelector("#addBtn").disabled,
      editDisabled: document.querySelector("#editBtn").disabled,
    }));
    assert.equal(full.countSub, "自选 30/30");
    assert.ok(full.addRowText.includes("已达 30 只上限"), "add row explains the limit: " + full.addRowText);
    assert.equal(full.addRowAriaDisabled, "true");
    assert.equal(full.addRowDisabled, false, "add row stays focusable (no disabled attribute)");
    assert.equal(full.addBtnDisabled, false, "#addBtn stays focusable and explains the limit via toast");
    assert.equal(full.editDisabled, false);

    // #addBtn at the limit only shows the toast; no search overlay and no PUT.
    await page.clickSelector("#addBtn");
    await sleep(120);
    let blocked = await page.evaluate(() => ({ hidden: document.querySelector("#searchOverlay").hidden, toastHidden: document.querySelector("#toast").hidden, toast: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(), live: (document.querySelector("#liveAnnouncer").textContent || "").trim() }));
    assert.equal(blocked.hidden, true, "search must not open at 30 items");
    assert.equal(blocked.toastHidden, false);
    assert.ok(blocked.toast.includes("自选已达 30 只上限，请先删除一只"), "limit toast: " + blocked.toast);
    assert.equal(server.ctx.puts.length, 1);
    // Slash does not open search either.
    await page.press("/");
    await sleep(100);
    assert.equal(await page.evaluate(() => document.querySelector("#searchOverlay").hidden), true, "slash is blocked at 30 items");
    // Add row at the end of the scrolled list also only toasts.
    await page.evaluate(() => { const w = document.querySelector("#watchlist"); w.scrollTop = w.scrollHeight; });
    await sleep(60);
    await page.clickSelector("#addRowBtn");
    await sleep(100);
    blocked = await page.evaluate(() => ({ hidden: document.querySelector("#searchOverlay").hidden, toast: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim() }));
    assert.equal(blocked.hidden, true);
    assert.ok(blocked.toast.includes("上限"));
    assert.equal(server.ctx.puts.length, 1, "blocked attempts never send PUT");

    // Delete one row in edit mode: count drops to 29 and adding is available again.
    await page.press("e");
    await page.waitFor(() => document.body.classList.contains("is-editing"), { label: "editing at 30 items" });
    await page.evaluate(() => { const w = document.querySelector("#watchlist"); w.scrollTop = w.scrollHeight; });
    await sleep(60);
    await page.clickSelector('#watchRows .row[data-code="sh600519"] .row-remove');
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 29, { label: "30th row deleted" });
    await waitPutCount(server, 2);
    assert.equal(server.ctx.puts[1].items.length, 29);
    const freed = await page.evaluate(() => ({
      countSub: document.querySelector("#countSub").textContent.trim(),
      addRowText: document.querySelector("#addRowBtn").textContent.replace(/\s+/g, " ").trim(),
      addRowAriaDisabled: document.querySelector("#addRowBtn").getAttribute("aria-disabled"),
      toast: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
      action: document.querySelector("#toastAction").textContent.trim(),
    }));
    assert.equal(freed.countSub, "自选 29/30");
    assert.ok(freed.addRowText.includes("添加自选") && !freed.addRowText.includes("上限"), "add row is restored: " + freed.addRowText);
    assert.equal(freed.addRowAriaDisabled, null);
    assert.ok(freed.toast.includes("已删除 贵州茅台"), "undo toast: " + freed.toast);
    assert.equal(freed.action, "撤销");
    // Leave edit mode and confirm search opens again.
    await page.press("Escape");
    await page.waitFor(() => !document.body.classList.contains("is-editing"), { label: "editing exited" });
    await openSearch(page, "addBtn");
    assert.equal(await page.evaluate(() => document.querySelector("#searchOverlay").hidden), false, "search reopens after freeing a slot");
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "search closed" });
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("search results overflow & all-added state: 12 results scroll inside the fluid results viewport; all-added query highlights first and locates", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await openSearch(page, "addBtn");
    await page.typeText("many");
    await waitSearchRows(page, 12);
    const many = await page.evaluate(() => {
      const results = document.querySelector("#searchResults");
      const rr = results.getBoundingClientRect();
      const rows = Array.from(document.querySelectorAll("#searchResults .search-row"));
      const rects = rows.map((row, index) => { const r = row.getBoundingClientRect(); return { index, code: row.dataset.code, top: r.top, bottom: r.bottom, height: r.height, id: row.id, role: row.getAttribute("role"), selected: row.getAttribute("aria-selected"), name: row.querySelector(".sr-name").textContent.trim(), state: row.querySelector(".sr-state").textContent.trim() }; });
      return {
        innerWidth, innerHeight,
        status: document.querySelector("#searchStatus").textContent.trim(),
        activeDescendant: document.querySelector("#searchInput").getAttribute("aria-activedescendant"),
        viewport: { x: rr.x, y: rr.y, w: rr.width, h: rr.height },
        scrollHeight: results.scrollHeight, clientHeight: results.clientHeight,
        overflowY: getComputedStyle(results).overflowY,
        rects,
        styles: getComputedStyle(results).scrollbarWidth,
      };
    });
    assert.equal(many.status, "找到 12 个结果");
    assert.ok(many.viewport.w > 0 && many.viewport.h > 0, "results viewport has size");
    assert.ok(many.viewport.x >= 0 && many.viewport.x + many.viewport.w <= many.innerWidth + 0.75 && many.viewport.y >= 0 && many.viewport.y + many.viewport.h <= many.innerHeight + 0.75, "results viewport stays inside window");
    assert.equal(many.rects.length, 12, "server caps results at 12");
    assert.ok(many.rects.every((row) => row.height > 20 && row.height <= 60), "result rows have a usable, consistent height");
    assert.ok(Math.abs(many.rects[0].height - many.rects[11].height) <= 1, "all result rows share one height");
    assert.ok(many.scrollHeight >= 12 * many.rects[0].height - 1, "scrollHeight covers all 12 rows: " + many.scrollHeight);
    assert.ok(many.clientHeight > 0 && many.clientHeight <= many.viewport.h + 0.75, "results clientHeight matches the fluid viewport");
    assert.equal(many.overflowY, "auto");
    assert.equal(many.styles, "none", "result list hides its scrollbar");
    many.rects.forEach((row, index) => {
      assert.equal(row.role, "option");
      assert.equal(row.id, "search-opt-" + row.code);
    });
    // The fluid results viewport shows whole rows from the top and clips the next row only below the fold.
    const fullyVisible = many.rects.filter((row) => row.top >= many.viewport.y - 0.75 && row.bottom <= many.viewport.y + many.viewport.h + 0.75).length;
    assert.ok(fullyVisible >= 2, "at least two full result rows visible, got " + fullyVisible);
    assert.ok(fullyVisible < 12, "12 rows should overflow this viewport so the list scrolls internally");
    assert.ok(many.rects[0].top >= many.viewport.y - 0.75, "first row starts inside the viewport");
    if (many.rects[fullyVisible]) assert.ok(many.rects[fullyVisible].top >= many.viewport.y + many.viewport.h - 0.75, "next row starts at/below the fold, got " + many.rects[fullyVisible].top);
    assert.equal(many.activeDescendant, "search-opt-sh603000");
    assert.deepEqual(many.rects[0].selected, "true");
    assert.ok(many.rects[0].state.includes("添加"));
    // ArrowDown scrolls the active option into view and the list can reach the last option.
    for (let i = 0; i < 11; i += 1) await page.press("ArrowDown");
    const end = await page.evaluate(() => {
      const results = document.querySelector("#searchResults");
      const rows = Array.from(results.querySelectorAll(".search-row"));
      const last = rows[rows.length - 1];
      const rr = results.getBoundingClientRect(); const lr = last.getBoundingClientRect();
      return { activeDescendant: document.querySelector("#searchInput").getAttribute("aria-activedescendant"), selectedIndex: rows.findIndex((row) => row.getAttribute("aria-selected") === "true"), scrollTop: results.scrollTop, lastVisible: lr.top >= rr.top - 1 && lr.bottom <= rr.bottom + 1 };
    });
    assert.equal(end.selectedIndex, 11);
    assert.equal(end.activeDescendant, "search-opt-sh603011");
    assert.ok(end.scrollTop > 0, "ArrowDown scrolls the result list");
    assert.equal(end.lastVisible, true, "last option is scrolled into view");
    await page.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.querySelector("#searchInput").getAttribute("aria-activedescendant")), "search-opt-sh603011", "ArrowDown stops at the last option");
    await clearSearch(page);

    // "zs" returns three indices, all already in the default watchlist.
    await page.typeText("zs");
    await waitSearchRows(page, 3);
    const added = await searchRowData(page);
    assert.deepEqual(added.map((row) => row.code), ["sh000001", "sh000688", "sz399006"]);
    assert.deepEqual(added.map((row) => row.stateText), ["✓ 已添加", "✓ 已添加", "✓ 已添加"]);
    assert.deepEqual(added.map((row) => row.selected), ["true", "false", "false"], "when all results are added the first row is highlighted");
    assert.equal((await searchState(page)).activeDescendant, "search-opt-sh000001");
    await page.press("Enter");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "all-added Enter closes search" });
    await sleep(120);
    assert.equal(server.ctx.puts.length, 0, "activating an added result never sends PUT");
    const loc = await page.evaluate(() => ({ focused: document.querySelector("#focused").dataset.code, activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null, rows: document.querySelectorAll("#watchRows .row").length }));
    assert.equal(loc.focused, "sh000001");
    assert.equal(loc.activeCode, "sh000001");
    assert.equal(loc.rows, 3);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("search query text is rendered safely: markup in the empty-state query stays literal text", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await openSearch(page, "addBtn");
    const payload = "<img src=x onerror=alert(1)>";
    await page.typeText(payload);
    await page.waitFor(() => document.querySelector("#searchEmptyTitle").textContent.includes("<img"), { label: "empty title echoes markup literally" });
    const safe = await page.evaluate(() => ({
      title: document.querySelector("#searchEmptyTitle").textContent.trim(),
      desc: document.querySelector("#searchEmptyDesc").textContent.trim(),
      inputs: document.querySelector("#searchEmpty").querySelectorAll("img, script, svg[onload]").length,
      status: document.querySelector("#searchStatus").textContent.trim(),
      inputValue: document.querySelector("#searchInput").value,
    }));
    assert.equal(safe.title, "未找到「" + payload + "」");
    assert.equal(safe.inputs, 0, "markup in the query is never parsed as HTML");
    assert.equal(safe.status, "未找到「" + payload + "」相关的 A 股、指数或 ETF");
    assert.equal(safe.inputValue, payload);
    assert.equal(await page.evaluate(() => typeof window.__xss), "undefined");
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "search closed" });
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("slow PUT under the 12s timeout: putDelayMs=6500 keeps the optimistic row, never rolls back or shows a failure toast, then settles into server state", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    server.ctx.putDelayMs = 6500;
    await openSearch(page, "addBtn");
    await page.typeText("gzmt");
    await waitSearchRows(page, 1);
    const started = Date.now();
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4 && document.querySelector("#searchOverlay").hidden, { label: "optimistic row shown before slow PUT" });
    await page.waitFor(() => (document.querySelector("#liveAnnouncer").textContent || "").includes("已添加"), { timeoutMs: 1500, label: "add announcement" });
    await sleep(700);
    const early = await page.evaluate(() => {
      const row = document.querySelector('#watchRows .row[data-code="sh600519"]');
      return {
        rows: Array.from(document.querySelectorAll("#watchRows .row")).map((el) => el.dataset.code),
        selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
        price: row ? row.querySelector(".price").textContent.trim() : null,
        priceClass: row ? row.querySelector(".price").className : null,
        countSub: document.querySelector("#countSub").textContent.trim(),
        toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
        live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      };
    });
    assert.deepEqual(early.rows, ["sh000001", "sh000688", "sz399006", "sh600519"], "optimistic row stays while the server is still saving");
    assert.equal(early.selected, "sh600519");
    assert.equal(early.price, "--", "pending quote shows -- until the PUT snapshot arrives");
    assert.ok(early.priceClass.includes("is-empty"));
    assert.equal(early.countSub, "自选 4/30");
    assert.ok(!/添加失败|保存失败|已恢复原顺序/.test(early.toastText), "no failure toast while the PUT is still in flight: " + early.toastText);
    assert.ok(!early.live.includes("添加失败") && !early.live.includes("保存失败"));
    assert.equal(server.ctx.putRequests, 1, "exactly one PUT is in flight");
    assert.equal(server.ctx.puts.length, 1);

    // Sample again around 3s: still pending, still no rollback/toast, row remains selected and focus is intact.
    await sleep(2200);
    const mid = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((el) => el.dataset.code),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      countSub: document.querySelector("#countSub").textContent.trim(),
      toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      searchHidden: document.querySelector("#searchOverlay").hidden,
    }));
    assert.deepEqual(mid.rows, ["sh000001", "sh000688", "sz399006", "sh600519"], "row is not rolled back at 3s while server is still committing");
    assert.equal(mid.selected, "sh600519");
    assert.equal(mid.countSub, "自选 4/30");
    assert.ok(!/添加失败|保存失败|已恢复原顺序/.test(mid.toastText), "no failure toast at 3s: " + mid.toastText);
    assert.ok(!mid.live.includes("添加失败") && !mid.live.includes("保存失败"));
    assert.equal(mid.activeCode, "sh600519", "focus stays on the new row pick button while pending");
    assert.equal(mid.searchHidden, true);
    assert.equal(server.ctx.putRequests, 1, "no retry PUT is sent while waiting for the slow response");

    // The server responds after ~6.5s; the UI applies the snapshot without any rollback or failure toast.
    await page.waitFor(() => document.querySelector("#focusedPrice").textContent.trim() === "1688.00", { timeoutMs: 7000, label: "slow PUT snapshot applied" });
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 6000, "the slow PUT really was held for ~6.5s, elapsed=" + elapsed);
    assert.equal(server.ctx.putRequests, 1, "slow PUT was sent exactly once (under the 12s timeout)");
    assert.equal(server.ctx.puts.length, 1);
    assert.deepEqual(server.ctx.puts[0].items.map((item) => item.code), ["sh000001", "sh000688", "sz399006", "sh600519"]);
    const settled = await page.evaluate(() => {
      const row = document.querySelector('#watchRows .row[data-code="sh600519"]');
      return {
        rows: Array.from(document.querySelectorAll("#watchRows .row")).map((el) => el.dataset.code),
        selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
        focused: document.querySelector("#focused").dataset.code,
        focusedPrice: document.querySelector("#focusedPrice").textContent.trim(),
        rowPrice: row.querySelector(".price").textContent.trim(),
        rowPriceColor: getComputedStyle(row.querySelector(".price")).color,
        rowPct: row.querySelector(".pct").textContent.replace(/\s+/g, ""),
        countSub: document.querySelector("#countSub").textContent.trim(),
        toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
        live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
        activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
        editing: document.body.classList.contains("is-editing"),
      };
    });
    assert.deepEqual(settled.rows, ["sh000001", "sh000688", "sz399006", "sh600519"]);
    assert.equal(settled.selected, "sh600519");
    assert.equal(settled.focused, "sh600519");
    assert.equal(settled.focusedPrice, "1688.00");
    assert.equal(settled.rowPrice, "1688.00");
    assert.equal(settled.rowPriceColor, "rgb(255, 102, 107)");
    assert.equal(settled.rowPct, "▲+0.74%");
    assert.equal(settled.countSub, "自选 4/30");
    assert.ok(!/添加失败|保存失败|已恢复原顺序/.test(settled.toastText), "no failure toast ever appears for the slow but successful PUT: " + settled.toastText);
    assert.ok(settled.live.includes("已添加"));
    assert.equal(settled.activeCode, "sh600519");
    assert.equal(settled.editing, false);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("search result validation loop: upstream names longer than 24 code points are filtered/truncated client-side so adding succeeds and never sends a 400-causing PUT", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    const longName = "长".repeat(25);
    server.ctx.searchHandler = async ({ query }) => {
      if (query === "onlylong") {
        return { body: { results: [{ code: "sh600519", name: longName, pinyin: "x", type: "GP-A", market: "sh" }] } };
      }
      return {
        body: {
          results: [
            { code: "sh600519", name: longName, pinyin: "x", type: "GP-A", market: "sh" },
            { code: "sz000001", name: "平安银行", pinyin: "payh", type: "GP-A", market: "sz" },
          ],
        },
      };
    };
    await openSearch(page, "addBtn");
    await page.typeText("long");
    await page.waitFor(() => {
      const status = document.querySelector("#searchStatus").textContent || "";
      const title = document.querySelector("#searchEmptyTitle").textContent || "";
      return status.includes("找到") || title.includes("未找到");
    }, { label: "search long-name response rendered" });
    const rows = await searchRowData(page);
    assert.ok(rows.length >= 1, "the valid result remains addable alongside the long-name entry");
    for (const row of rows) {
      assert.ok(Array.from(row.name).length >= 1 && Array.from(row.name).length <= 24, "rendered result name must be 1..24 code points, got " + Array.from(row.name).length + " for " + row.code);
    }
    assert.ok(rows.some((row) => row.name === "平安银行"), "valid result is shown");
    const chosen = rows[0];
    const expectedCode = chosen.code;
    const expectedPrice = expectedCode === "sh600519" ? "1688.00" : "10.50";
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4 && document.querySelector("#searchOverlay").hidden, { label: "long-name search result added" });
    await waitPutCount(server, 1);
    await page.waitFor((price) => document.querySelector("#focusedPrice").textContent.trim() === price, { args: [expectedPrice], label: "added quote fills in" });
    const added = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      focused: document.querySelector("#focused").dataset.code,
      toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
      names: Array.from(document.querySelectorAll("#watchRows .row .name")).map((el) => el.textContent.trim()),
    }));
    assert.equal(added.rows.length, 4);
    assert.equal(added.rows[3], expectedCode);
    assert.equal(added.selected, expectedCode);
    assert.equal(added.focused, expectedCode);
    assert.ok(!/添加失败|保存失败/.test(added.toastText), "no failure toast: " + added.toastText);
    const payloadItems = server.ctx.puts[0].items;
    assert.equal(payloadItems.length, 4);
    for (const item of payloadItems) {
      assert.ok(Array.from(item.name).length >= 1 && Array.from(item.name).length <= 24, "PUT payload names stay within 1..24 code points: " + item.name);
    }
    assert.equal(payloadItems[3].code, expectedCode);
    for (const name of added.names) assert.ok(Array.from(name).length <= 24);

    // A response containing only an over-long name must not present an unaddable option.
    server.ctx.puts.length = 0;
    await openSearch(page, "addBtn");
    await page.typeText("onlylong");
    await page.waitFor(() => {
      const status = document.querySelector("#searchStatus").textContent || "";
      const title = document.querySelector("#searchEmptyTitle").textContent || "";
      return status.includes("找到") || title.includes("未找到");
    }, { label: "only-long response rendered" });
    const onlyRows = await searchRowData(page);
    if (onlyRows.length === 0) {
      const empty = await searchState(page);
      assert.equal(empty.emptyHidden, false);
      assert.ok(empty.emptyTitle.includes("未找到「onlylong」"), "over-long-only result becomes an empty state: " + empty.emptyTitle);
    } else {
      assert.equal(onlyRows.length, 1);
      assert.ok(Array.from(onlyRows[0].name).length <= 24, "if shown, the name is truncated to 24 code points");
      assert.equal(onlyRows[0].code, "sh600519");
    }
    await page.press("Escape");
    await page.waitFor(() => document.querySelector("#searchOverlay").hidden, { label: "search closed" });
    assert.equal(server.ctx.puts.length, 0, "opening the over-long-only result sends no PUT");
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("PUT timeout uncertain path: with the 12s timeout shortened via preload, a late server commit is confirmed through /data without rollback or failure toast", { skip, timeout: 30000 }, async () => {
  const server = await startFixtureServer({ fixture: makeFixture() });
  const page = await browser.newPage({ width: 638, height: 360, dpr: 2, timezoneId: "Asia/Shanghai" });
  try {
    // Compress only the 12000ms PUT timeout to 450ms so the uncertain-put reconciliation path can be exercised quickly.
    await page.send("Page.addScriptToEvaluateOnNewDocument", { source: "(function(){var orig=window.setTimeout;window.setTimeout=function(fn,ms){if(ms===12000)ms=450;return orig.apply(this,[fn,ms].concat(Array.prototype.slice.call(arguments,2)));};})();" });
    await page.navigate(server.url(""));
    await waitReady(page, { rows: 3 });
    server.ctx.putDelayMs = 900;
    await openSearch(page, "addBtn");
    await page.typeText("gzmt");
    await waitSearchRows(page, 1);
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4 && document.querySelector("#searchOverlay").hidden, { label: "optimistic add before timeout" });
    await page.waitFor(() => (document.querySelector("#liveAnnouncer").textContent || "").includes("已添加"), { timeoutMs: 1500, label: "add announced" });
    // After the shortened timeout (450ms) but before the server commits (900ms): result is uncertain → no rollback, no failure toast.
    await sleep(200);
    const during = await page.evaluate(() => {
      const row = document.querySelector('#watchRows .row[data-code="sh600519"]');
      return {
        rows: Array.from(document.querySelectorAll("#watchRows .row")).map((el) => el.dataset.code),
        selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
        price: row ? row.querySelector(".price").textContent.trim() : null,
        countSub: document.querySelector("#countSub").textContent.trim(),
        toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
        live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
        activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      };
    });
    assert.deepEqual(during.rows, ["sh000001", "sh000688", "sz399006", "sh600519"], "timeout before server confirmation must not roll back the optimistic row");
    assert.equal(during.selected, "sh600519");
    assert.equal(during.price, "--", "server has not committed yet");
    assert.equal(during.countSub, "自选 4/30");
    assert.ok(!/添加失败|保存失败|已恢复原顺序/.test(during.toastText), "no failure toast while the PUT result is uncertain: " + during.toastText);
    assert.ok(!during.live.includes("添加失败") && !during.live.includes("保存失败"));
    assert.equal(during.activeCode, "sh600519");
    assert.equal(server.ctx.putRequests, 1, "one PUT was attempted");
    // The server commits at ~900ms; the uncertain-path /data reconciliation confirms it and fills the quote without any rollback.
    await page.waitFor(() => document.querySelector("#focusedPrice").textContent.trim() === "1688.00", { timeoutMs: 4000, label: "late server commit confirmed via /data" });
    await sleep(200);
    const after = await page.evaluate(() => {
      const row = document.querySelector('#watchRows .row[data-code="sh600519"]');
      return {
        rows: Array.from(document.querySelectorAll("#watchRows .row")).map((el) => el.dataset.code),
        selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
        focused: document.querySelector("#focused").dataset.code,
        focusedPrice: document.querySelector("#focusedPrice").textContent.trim(),
        rowPrice: row ? row.querySelector(".price").textContent.trim() : null,
        rowPct: row ? row.querySelector(".pct").textContent.replace(/\s+/g, "") : null,
        countSub: document.querySelector("#countSub").textContent.trim(),
        toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
        toastHidden: document.querySelector("#toast").hidden,
        live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
        activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
        editing: document.body.classList.contains("is-editing"),
      };
    });
    assert.deepEqual(after.rows, ["sh000001", "sh000688", "sz399006", "sh600519"]);
    assert.equal(after.selected, "sh600519");
    assert.equal(after.focused, "sh600519");
    assert.equal(after.focusedPrice, "1688.00");
    assert.equal(after.rowPrice, "1688.00");
    assert.equal(after.rowPct, "▲+0.74%");
    assert.equal(after.countSub, "自选 4/30");
    assert.ok(!/添加失败|保存失败|已恢复原顺序/.test(after.toastText), "confirmed-late success must not show a failure toast: " + after.toastText);
    assert.ok(!after.live.includes("添加失败") && !after.live.includes("保存失败"));
    assert.ok(after.live.includes("已添加"));
    assert.equal(after.activeCode, "sh600519");
    assert.equal(after.editing, false);
    assert.equal(server.ctx.putRequests, 1, "the timed-out PUT is not retried");
    assert.equal(server.ctx.puts.length, 1);
    assert.deepEqual(server.ctx.puts[0].items.map((item) => item.code), ["sh000001", "sh000688", "sz399006", "sh600519"]);
    assert.deepEqual(server.ctx.items.map((item) => item.code), ["sh000001", "sh000688", "sz399006", "sh600519"]);
    await assertClean(page, { onlyNetworkLog: true });
    await assertLocalRequestsOnly(page, server);
  } finally {
    await page.close().catch(() => {});
    await server.close();
  }
});

test("PUT timeout uncertain path: when the server never commits, two extra /data reconciliations fail and the optimistic add rolls back with a failure toast", { skip, timeout: 30000 }, async () => {
  const server = await startFixtureServer({ fixture: makeFixture() });
  const page = await browser.newPage({ width: 638, height: 360, dpr: 2, timezoneId: "Asia/Shanghai" });
  try {
    await page.send("Page.addScriptToEvaluateOnNewDocument", { source: "(function(){var orig=window.setTimeout;window.setTimeout=function(fn,ms){if(ms===12000)ms=450;return orig.apply(this,[fn,ms].concat(Array.prototype.slice.call(arguments,2)));};})();" });
    await page.navigate(server.url(""));
    await waitReady(page, { rows: 3 });
    server.ctx.putDelayMs = 5000; // server holds the response/receipt far beyond the confirmation window
    await openSearch(page, "addBtn");
    await page.typeText("gzmt");
    await waitSearchRows(page, 1);
    await page.press("Enter");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4 && document.querySelector("#searchOverlay").hidden, { label: "optimistic add" });
    await sleep(650);
    let state = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((el) => el.dataset.code),
      toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
    }));
    assert.equal(state.rows.length, 4, "not rolled back immediately at the timeout");
    assert.ok(!/添加失败|保存失败/.test(state.toastText), "no immediate failure toast at timeout: " + state.toastText);
    // After the two follow-up reconciliation polls fail, the add rolls back.
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 3 && !document.querySelector("#toast").hidden && document.querySelector("#toast").textContent.includes("添加失败"), { timeoutMs: 5000, label: "rollback after exhausted uncertain confirmations" });
    await page.waitFor(() => (document.querySelector("#liveAnnouncer").textContent || "").includes("添加失败"), { timeoutMs: 1500, label: "uncertain rollback announcement" });
    const after = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((el) => el.dataset.code),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      focused: document.querySelector("#focused").dataset.code,
      focusedName: document.querySelector("#focusedName").textContent.trim(),
      countSub: document.querySelector("#countSub").textContent.trim(),
      toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      activeId: document.activeElement ? document.activeElement.id : null,
      searchHidden: document.querySelector("#searchOverlay").hidden,
    }));
    assert.deepEqual(after.rows, ["sh000001", "sh000688", "sz399006"], "the optimistic row is rolled back after the final failed confirmation");
    assert.equal(after.selected, "sh000001", "selection returns to the pre-add row");
    assert.equal(after.focused, "sh000001");
    assert.equal(after.focusedName, "上证指数");
    assert.equal(after.countSub, "自选 3/30");
    assert.ok(after.toastText.includes("添加失败，请重试"), "failure toast after exhausted confirmation: " + after.toastText);
    assert.ok(after.live.includes("添加失败"));
    assert.notEqual(after.live, after.toastText, "failure toast and live announcement use different wording");
    assert.equal(after.activeId, "addBtn");
    assert.equal(after.searchHidden, true);
    assert.equal(server.ctx.putRequests, 1, "the timed-out PUT was attempted once");
    assert.deepEqual(server.ctx.items.map((item) => item.code), ["sh000001", "sh000688", "sz399006"], "server has not committed the slow add yet");
    await assertClean(page, { onlyNetworkLog: true });
    await assertLocalRequestsOnly(page, server);
  } finally {
    await page.close().catch(() => {});
    await server.close();
  }
});
