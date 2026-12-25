// v3 headless acceptance: edit mode, pointer drag & auto-scroll, keyboard reorder, delete/undo and save-failure rollback.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { findChrome, launchBrowser, sleep } from "./support/chrome.mjs";
import { startFixtureServer } from "./support-v3/server.mjs";
import { makeFixture, makeSnapshot, makeManyItems, itemFor, DEFAULT_ITEMS, UPDATED_AT } from "./support-v3/fixture.mjs";
import { waitReady, assertClean, assertLocalRequestsOnly, assertNoPageOverflow, rowOrder, rowData, activeInfo, liveText, toastInfo, waitPutCount, handleCenter, rowCenter } from "./support-v3/ui.mjs";

const chromePath = findChrome();
const skip = chromePath ? false : "未找到本机 Chrome/Chromium（可用 ATOLL_CHROME 指定）；跳过 headless 验收";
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
async function clickRowPick(page, code) {
  const point = await page.evaluate((target) => {
    const r = document.querySelector('#watchRows .row[data-code="' + target + '"] .row-pick').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, code);
  await page.click(point.x, point.y);
}
async function enterEditWithKeyboard(page, code) {
  await clickRowPick(page, code);
  await page.waitFor((target) => document.querySelector("#focused").dataset.code === target, { args: [code], label: "selected " + code });
  await page.press("e");
  await page.waitFor(() => document.body.classList.contains("is-editing"), { label: "editing mode on" });
  await page.waitFor((target) => Boolean(document.activeElement && document.activeElement.classList && document.activeElement.classList.contains("drag-handle") && document.activeElement.closest(".row") && document.activeElement.closest(".row").dataset.code === target), { args: [code], label: "handle focus for " + code });
}
async function dragState(page) {
  return page.evaluate(() => {
    const ghost = document.querySelector("#dragGhost");
    const indicator = document.querySelector("#dropIndicator");
    const placeholder = document.querySelector("#watchRows .row.is-placeholder");
    return {
      dragging: document.body.classList.contains("is-dragging"),
      ghostHidden: ghost.hidden,
      ghostOffset: { w: ghost.offsetWidth, h: ghost.offsetHeight },
      ghostRect: (() => { const r = ghost.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })(),
      ghostY: ghost.style.getPropertyValue("--ghost-y"),
      indicatorHidden: indicator.hidden,
      indicatorTop: indicator.style.top,
      indicatorRect: (() => { const r = indicator.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })(),
      placeholderCode: placeholder ? placeholder.dataset.code : null,
      order: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      activeClass: document.activeElement?.className ?? null,
      scrollTop: document.querySelector("#watchlist").scrollTop,
      innerWidth, innerHeight,
      watchlistRect: (() => { const r = document.querySelector("#watchlist").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })(),
      placeholderRect: placeholder ? (() => { const r = placeholder.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })() : null,
    };
  });
}

test("edit mode: toggle via button/E/Esc, handles 24×36 with 6 dots, remove 28×28, spark hidden, roving tabindex and no PUT", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    const browse = await page.evaluate(() => ({
      editing: document.body.classList.contains("is-editing"),
      editText: document.querySelector("#editBtn").textContent.trim(),
      editPressed: document.querySelector("#editBtn").getAttribute("aria-pressed"),
      handlesHidden: Array.from(document.querySelectorAll("#watchRows .drag-handle")).map((el) => el.hidden),
      removesHidden: Array.from(document.querySelectorAll("#watchRows .row-remove")).map((el) => el.hidden),
      keysHint: document.querySelector("#keysHint").textContent.trim(),
      describedby: document.querySelector("#watchRows").getAttribute("aria-describedby"),
    }));
    assert.equal(browse.editing, false);
    assert.equal(browse.editText, "编辑");
    assert.equal(browse.editPressed, "false");
    assert.deepEqual(browse.handlesHidden, [true, true, true], "handles are hidden in browse mode");
    assert.deepEqual(browse.removesHidden, [true, true, true]);
    assert.equal(browse.describedby, null);
    assert.ok(browse.keysHint.includes("↑↓") && browse.keysHint.includes("Enter"));

    await page.clickSelector("#editBtn");
    await page.waitFor(() => document.body.classList.contains("is-editing"), { label: "edit mode via button" });
    await sleep(60);
    const editing = await page.evaluate(() => {
      const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
      const rows = Array.from(document.querySelectorAll("#watchRows .row"));
      return {
        editText: document.querySelector("#editBtn").textContent.trim(),
        editPressed: document.querySelector("#editBtn").getAttribute("aria-pressed"),
        addRowHidden: document.querySelector("#addRowBtn").hidden,
        keysHint: document.querySelector("#keysHint").textContent.trim(),
        describedby: document.querySelector("#watchRows").getAttribute("aria-describedby"),
        reorderHint: (document.querySelector("#reorderHint")?.textContent || "").trim(),
        rowBoxes: rows.map((row) => ({ code: row.dataset.code, ...rect(row) })),
        handles: rows.map((row) => { const h = row.querySelector(".drag-handle"); return { hidden: h.hidden, tabIndex: h.tabIndex, ...rect(h), dots: h.querySelectorAll("circle").length, label: h.getAttribute("aria-label"), describedby: h.getAttribute("aria-describedby"), touchAction: getComputedStyle(h).touchAction, cursor: getComputedStyle(h).cursor }; }),
        removes: rows.map((row) => { const b = row.querySelector(".row-remove"); return { hidden: b.hidden, tabIndex: b.tabIndex, ...rect(b), label: b.getAttribute("aria-label"), action: b.getAttribute("data-action") }; }),
        picks: rows.map((row) => { const p = row.querySelector(".row-pick"); const name = row.querySelector(".cell-name"); const quote = row.querySelector(".cell-quote"); const spark = row.querySelector(".row-spark"); return { tabIndex: p.tabIndex, ...rect(p), nameWidth: rect(name).w, quoteWidth: rect(quote).w, sparkDisplay: getComputedStyle(spark).display }; }),
        rowsScrollWidth: document.querySelector("#watchRows").scrollWidth,
        rowsClientWidth: document.querySelector("#watchRows").clientWidth,
        rowsTop: document.querySelector("#watchRows").getBoundingClientRect().top,
        watchlistWidth: document.querySelector("#watchlist").getBoundingClientRect().width,
        active: { className: document.activeElement?.className ?? null, id: document.activeElement?.id ?? null },
      };
    });
    assert.equal(editing.editText, "完成");
    assert.equal(editing.editPressed, "true");
    assert.equal(editing.addRowHidden, true, "add row is hidden in edit mode");
    assert.ok(editing.keysHint.includes("Space") || editing.keysHint.includes("空格"), "edit keys hint: " + editing.keysHint);
    assert.ok(/拖动|排序/.test(editing.keysHint), "edit keys hint mentions dragging: " + editing.keysHint);
    assert.equal(editing.describedby, "reorderHint");
    assert.ok(editing.reorderHint.includes("空格") && editing.reorderHint.includes("Esc"), "reorderHint copy: " + editing.reorderHint);
    editing.rowBoxes.forEach((row, index) => {
      assert.ok(Math.abs(row.w - editing.watchlistWidth) <= 0.75 && Math.abs(row.h - 46) <= 0.75, "edit row spans the fluid list width and keeps 46 height: " + JSON.stringify(row));
      assert.ok(Math.abs(row.y - (editing.rowsTop + 46 * index)) <= 0.75, "edit row pitch 46 from the fluid list top");
    });
    editing.handles.forEach((handle, index) => {
      assert.equal(handle.hidden, false);
      assert.ok(Math.abs(handle.w - 24) <= 0.75 && Math.abs(handle.h - 36) <= 0.75, "handle 24×36, got " + handle.w + "×" + handle.h);
      assert.equal(handle.dots, 6, "handle shows six dots");
      assert.ok(handle.label && handle.label.includes("拖动排序") && handle.label.includes("第 " + (index + 1) + " 项") && handle.label.includes("共 3 项"), "handle aria-label: " + handle.label);
      assert.equal(handle.describedby, "reorderHint");
      assert.equal(handle.touchAction, "none", "handle has touch-action:none at rest");
      assert.equal(handle.cursor, "grab");
      assert.equal(handle.tabIndex, index === 0 ? 0 : -1, "roving tabindex on handles for the selected row");
    });
    editing.removes.forEach((remove) => {
      assert.equal(remove.hidden, false);
      assert.ok(Math.abs(remove.w - 28) <= 0.75 && Math.abs(remove.h - 28) <= 0.75, "remove 28×28, got " + remove.w + "×" + remove.h);
      assert.equal(remove.action, "remove");
      assert.ok(remove.label && remove.label.startsWith("从自选删除 "), "remove aria-label: " + remove.label);
    });
    editing.picks.forEach((pick) => {
      assert.equal(pick.tabIndex, -1, "row-pick leaves the tab order in edit mode");
      assert.ok(pick.w > 100 && pick.w <= editing.watchlistWidth, "edit .row-pick keeps a usable fluid width: " + pick.w);
      assert.ok(pick.nameWidth > 40 && pick.nameWidth < pick.w, "edit .cell-name keeps a usable fluid width: " + pick.nameWidth);
      assert.ok(pick.quoteWidth > 30 && pick.quoteWidth < pick.w, "edit .cell-quote keeps a usable width: " + pick.quoteWidth);
      assert.ok(pick.nameWidth + pick.quoteWidth <= pick.w + 1, "edit cells fit inside the pick area");
      assert.equal(pick.sparkDisplay, "none", "row spark is hidden in edit mode");
    });
    assert.ok(editing.rowsScrollWidth <= editing.rowsClientWidth, "edit rows must not overflow horizontally");
    assert.match(editing.active.className, /drag-handle|btn/, "focus stays visible on the edit button or moves to the handle");
    assert.equal(server.ctx.putRequests, 0);

    // Toggle off via the button (now labeled 完成).
    await page.clickSelector("#editBtn");
    await page.waitFor(() => !document.body.classList.contains("is-editing"), { label: "edit mode off via button" });
    const afterOff = await page.evaluate(() => ({
      editText: document.querySelector("#editBtn").textContent.trim(),
      editPressed: document.querySelector("#editBtn").getAttribute("aria-pressed"),
      handlesHidden: Array.from(document.querySelectorAll("#watchRows .drag-handle")).map((el) => el.hidden),
      removesHidden: Array.from(document.querySelectorAll("#watchRows .row-remove")).map((el) => el.hidden),
      pickTabIndex: Array.from(document.querySelectorAll("#watchRows .row-pick")).map((el) => el.tabIndex),
      sparkDisplay: getComputedStyle(document.querySelector("#watchRows .row-spark")).display,
      addRowHidden: document.querySelector("#addRowBtn").hidden,
      describedby: document.querySelector("#watchRows").getAttribute("aria-describedby"),
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
    }));
    assert.equal(afterOff.editText, "编辑");
    assert.equal(afterOff.editPressed, "false");
    assert.deepEqual(afterOff.handlesHidden, [true, true, true]);
    assert.deepEqual(afterOff.removesHidden, [true, true, true]);
    assert.deepEqual(afterOff.pickTabIndex, [0, -1, -1], "browse roving tabindex is restored");
    assert.notEqual(afterOff.sparkDisplay, "none");
    assert.equal(afterOff.addRowHidden, false);
    assert.equal(afterOff.describedby, null);
    assert.ok(afterOff.live.includes("已退出编辑模式"), "exit is announced: " + afterOff.live);
    assert.equal(server.ctx.putRequests, 0, "toggling edit mode never sends PUT");

    // E enters from a focused row (focus moves to that row's handle); E again exits.
    await enterEditWithKeyboard(page, "sh000688");
    const handleFocus = await page.evaluate(() => ({ code: document.activeElement.closest(".row").dataset.code, live: (document.querySelector("#liveAnnouncer").textContent || "").trim() }));
    assert.equal(handleFocus.code, "sh000688");
    assert.ok(handleFocus.live.includes("已进入编辑模式"), "enter announced: " + handleFocus.live);
    await page.press("e");
    await page.waitFor(() => !document.body.classList.contains("is-editing"), { label: "E exits editing" });
    assert.equal(await page.evaluate(() => document.querySelector("#editBtn").getAttribute("aria-pressed")), "false");

    // Esc (not lifted) exits editing and returns focus to #editBtn when focus was inside the list.
    await enterEditWithKeyboard(page, "sh000001");
    await page.press("Escape");
    await page.waitFor(() => !document.body.classList.contains("is-editing"), { label: "Esc exits editing" });
    assert.equal((await activeInfo(page)).id, "editBtn", "Esc returns focus to #editBtn");
    assert.equal(server.ctx.putRequests, 0);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("pointer drag: handle-only start, 4px threshold, ghost/placeholder/indicator, drop reorders + one PUT and focus stays on the handle (down & up)", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await enterEditWithKeyboard(page, "sh000001");

    // 1) Sub-threshold movement: nothing starts, no PUT, order unchanged.
    let handle = await handleCenter(page, "sh000001");
    await page.mouseDown(handle.x, handle.y);
    await page.mouseMoveButtons(handle.x, handle.y + 2);
    let state = await dragState(page);
    assert.equal(state.dragging, false, "movement <= 4px does not start a drag");
    assert.equal(state.ghostHidden, true);
    assert.equal(state.placeholderCode, null);
    assert.deepEqual(state.order, ["sh000001", "sh000688", "sz399006"]);
    await page.mouseUp(handle.x, handle.y + 2);
    await sleep(100);
    assert.deepEqual(await rowOrder(page), ["sh000001", "sh000688", "sz399006"]);
    assert.equal(server.ctx.putRequests, 0, "no reorder PUT after a sub-threshold press");
    assert.equal((await toastInfo(page)).hidden, true);

    // 2) Pressing on the row body (not the handle) must never start a drag.
    const rowBody = await rowCenter(page, "sh000001");
    await page.mouseDown(rowBody.x - 20, rowBody.y);
    await page.mouseMoveButtons(rowBody.x - 20, rowBody.y + 70);
    state = await dragState(page);
    assert.equal(state.ghostHidden, true, "dragging from row body does not create a ghost");
    assert.equal(state.dragging, false);
    await page.mouseUp(rowBody.x - 20, rowBody.y + 70);
    await sleep(100);
    assert.deepEqual(await rowOrder(page), ["sh000001", "sh000688", "sz399006"]);
    assert.equal(server.ctx.putRequests, 0);

    // 3) Real CDP mouse drag from the handle of row 1 to row 3: downward move (0 -> 2).
    handle = await handleCenter(page, "sh000001");
    const target = await rowCenter(page, "sz399006");
    await page.mouseDown(handle.x, handle.y);
    await page.mouseMoveButtons(handle.x, handle.y + 2);
    assert.equal((await dragState(page)).ghostHidden, true, "still below the 4px threshold");
    await page.mouseMoveButtons(handle.x, handle.y + 30);
    state = await dragState(page);
    assert.equal(state.dragging, true, "moving beyond 4px starts the drag");
    assert.equal(state.ghostHidden, false, "ghost appears");
    assert.ok(state.ghostOffset.h === 46 && state.ghostOffset.w > 100 && state.ghostOffset.w <= state.placeholderRect.w + 0.75, "ghost mirrors the row height/width without exceeding the fluid row: " + JSON.stringify(state.ghostOffset) + " row=" + state.placeholderRect.w);
    assert.ok(state.ghostRect.x >= state.watchlistRect.x - 8 && state.ghostRect.x + state.ghostRect.w <= state.watchlistRect.x + state.watchlistRect.w + 8, "ghost stays aligned near the fluid list: " + JSON.stringify({ ghost: state.ghostRect, list: state.watchlistRect }));
    assert.equal(state.placeholderCode, "sh000001", "source row becomes a placeholder");
    assert.equal(state.indicatorHidden, false, "drop indicator appears when toIndex differs");
    assert.ok(state.indicatorRect.w > 100 && state.indicatorRect.w <= state.watchlistRect.w + 0.75 && Math.abs(state.indicatorRect.h - 2) <= 0.75, "indicator spans a usable fluid width at 2px height: " + JSON.stringify(state.indicatorRect));
    assert.ok(state.indicatorRect.x >= state.watchlistRect.x - 0.75 && state.indicatorRect.x + state.indicatorRect.w <= state.watchlistRect.x + state.watchlistRect.w + 0.75, "indicator stays inside the list width: " + JSON.stringify({ indicator: state.indicatorRect, list: state.watchlistRect }));
    assert.ok(state.indicatorRect.y > state.placeholderRect.y + 10, "indicator moves below the source row");
    assert.deepEqual(state.order, ["sh000001", "sh000688", "sz399006"], "DOM order does not change during drag");
    await page.mouseMoveButtons(handle.x, target.y);
    state = await dragState(page);
    assert.equal(state.placeholderCode, "sh000001");
    assert.ok(state.scrollTop === 0);
    const sourceRect = await page.evaluate(() => { const row = document.querySelector('#watchRows .row[data-code="sh000001"]'); const r = row.getBoundingClientRect(); return { h: r.height, opacity: getComputedStyle(row).opacity, cls: row.className }; });
    assert.ok(Math.abs(sourceRect.h - 46) <= 0.75, "placeholder keeps the 46px row slot");
    assert.equal(sourceRect.cls.includes("is-placeholder"), true);
    await page.mouseUp(handle.x, target.y);
    await page.waitFor(() => JSON.stringify(Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code)) === JSON.stringify(["sh000688", "sz399006", "sh000001"]), { label: "downward drop applied" });
    await waitPutCount(server, 1);
    await sleep(120);
    const afterDrop = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("#watchRows .row"));
      const row = document.querySelector('#watchRows .row[data-code="sh000001"]');
      const handle = row.querySelector(".drag-handle");
      return {
        order: rows.map((item) => item.dataset.code),
        indexes: rows.map((item) => item.dataset.index),
        editing: document.body.classList.contains("is-editing"),
        dragging: document.body.classList.contains("is-dragging"),
        ghostHidden: document.querySelector("#dragGhost").hidden,
        indicatorHidden: document.querySelector("#dropIndicator").hidden,
        placeholders: document.querySelectorAll("#watchRows .row.is-placeholder").length,
        activeClass: document.activeElement?.className ?? null,
        activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
        activeIsSameHandle: document.activeElement === handle,
        handleLabel: handle.getAttribute("aria-label"),
        selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
        focused: document.querySelector("#focused").dataset.code,
        focusedName: document.querySelector("#focusedName").textContent.trim(),
        live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
        countSub: document.querySelector("#countSub").textContent.trim(),
      };
    });
    assert.deepEqual(afterDrop.order, ["sh000688", "sz399006", "sh000001"]);
    assert.deepEqual(afterDrop.indexes, ["0", "1", "2"]);
    assert.equal(afterDrop.editing, true, "editing mode persists after drop");
    assert.equal(afterDrop.dragging, false);
    assert.equal(afterDrop.ghostHidden, true);
    assert.equal(afterDrop.indicatorHidden, true);
    assert.equal(afterDrop.placeholders, 0);
    assert.match(afterDrop.activeClass, /drag-handle/);
    assert.equal(afterDrop.activeCode, "sh000001");
    assert.equal(afterDrop.activeIsSameHandle, true, "focus lands on the moved row's handle");
    assert.ok(afterDrop.handleLabel.includes("第 3 项") && afterDrop.handleLabel.includes("共 3 项"), "aria-label position updated: " + afterDrop.handleLabel);
    assert.equal(afterDrop.selected, "sh000001");
    assert.equal(afterDrop.focused, "sh000001", "focused stock stays the same after reorder");
    assert.equal(afterDrop.focusedName, "上证指数");
    assert.ok(afterDrop.live.includes("已移到第 3 项") && afterDrop.live.includes("共 3 只"), "drop announcement: " + afterDrop.live);
    assert.equal(afterDrop.countSub, "自选 3/30");
    assert.equal(server.ctx.puts.length, 1, "exactly one PUT for the drop");
    assert.deepEqual(server.ctx.puts[0].items.map((item) => item.code), ["sh000688", "sz399006", "sh000001"]);
    assert.deepEqual(server.ctx.puts[0].items[0], { code: "sh000688", name: "科创50", type: "ZS" });
    assert.deepEqual(server.ctx.items.map((item) => item.code), ["sh000688", "sz399006", "sh000001"]);

    // 4) Upward drag: row 3 (sh000001) back to row 1 (index 2 -> 0).
    handle = await handleCenter(page, "sh000001");
    const topRow = await rowCenter(page, "sh000688");
    await page.mouseDown(handle.x, handle.y);
    await page.mouseMoveButtons(handle.x, handle.y - 50);
    await page.mouseMoveButtons(handle.x, topRow.y);
    state = await dragState(page);
    assert.equal(state.ghostHidden, false);
    assert.equal(state.placeholderCode, "sh000001");
    assert.equal(state.indicatorHidden, false);
    assert.ok(Math.abs(state.indicatorRect.y - state.watchlistRect.y) <= 1, "upward indicator sits above the first target row at the fluid list top, got " + state.indicatorRect.y + " vs " + state.watchlistRect.y);
    assert.deepEqual(state.order, ["sh000688", "sz399006", "sh000001"], "order untouched until drop");
    await page.mouseUp(handle.x, topRow.y);
    await page.waitFor(() => JSON.stringify(Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code)) === JSON.stringify(["sh000001", "sh000688", "sz399006"]), { label: "upward drop applied" });
    await waitPutCount(server, 2);
    await sleep(120);
    const afterUp = await page.evaluate(() => ({
      order: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      activeClass: document.activeElement?.className ?? null,
      label: document.querySelector('#watchRows .row[data-code="sh000001"] .drag-handle').getAttribute("aria-label"),
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      ghostHidden: document.querySelector("#dragGhost").hidden,
      indicatorHidden: document.querySelector("#dropIndicator").hidden,
    }));
    assert.deepEqual(afterUp.order, ["sh000001", "sh000688", "sz399006"]);
    assert.match(afterUp.activeClass, /drag-handle/);
    assert.equal(afterUp.activeCode, "sh000001");
    assert.ok(afterUp.label.includes("第 1 项"), "label updated to first: " + afterUp.label);
    assert.ok(afterUp.live.includes("已移到第 1 项"));
    assert.equal(afterUp.selected, "sh000001");
    assert.equal(afterUp.ghostHidden, true);
    assert.equal(afterUp.indicatorHidden, true);
    assert.equal(server.ctx.puts.length, 2, "one PUT per real drop, no duplicates");
    assert.deepEqual(server.ctx.puts[1].items.map((item) => item.code), ["sh000001", "sh000688", "sz399006"]);
    assert.equal(server.ctx.items[0].code, "sh000001");
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("drag cancel: Esc, window blur and pointercancel restore the original order with no PUT/toast while staying in edit mode", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await enterEditWithKeyboard(page, "sh000001");
    const original = ["sh000001", "sh000688", "sz399006"];

    // Esc while pointer is still down.
    let handle = await handleCenter(page, "sh000001");
    let target = await rowCenter(page, "sz399006");
    await page.mouseDown(handle.x, handle.y);
    await page.mouseMoveButtons(handle.x, target.y);
    let state = await dragState(page);
    assert.equal(state.ghostHidden, false);
    assert.equal(state.placeholderCode, "sh000001");
    assert.equal(state.indicatorHidden, false);
    await page.press("Escape");
    await sleep(80);
    state = await dragState(page);
    assert.equal(state.dragging, false, "Esc cancels the drag");
    assert.equal(state.ghostHidden, true);
    assert.equal(state.indicatorHidden, true);
    assert.equal(state.placeholderCode, null);
    assert.deepEqual(state.order, original, "DOM order was never changed before the drop");
    await page.mouseUp(handle.x, target.y);
    await sleep(120);
    assert.deepEqual(await rowOrder(page), original);
    assert.equal(server.ctx.putRequests, 0, "cancelled drag sends no PUT");
    assert.equal((await toastInfo(page)).hidden, true, "cancelled drag shows no toast");
    assert.equal(await page.evaluate(() => document.body.classList.contains("is-editing")), true, "Esc during drag stays in edit mode");
    assert.equal(await page.evaluate(() => (document.querySelector("#liveAnnouncer").textContent || "").trim()), "已取消排序");
    let active = await activeInfo(page);
    assert.equal(active.code, "sh000001");
    assert.match(active.className || "", /drag-handle/);

    // Window blur cancels an active drag (row 2 dragged toward row 3).
    handle = await handleCenter(page, "sh000688");
    target = await rowCenter(page, "sz399006");
    await page.mouseDown(handle.x, handle.y);
    await page.mouseMoveButtons(handle.x, target.y);
    state = await dragState(page);
    assert.equal(state.ghostHidden, false);
    assert.equal(state.placeholderCode, "sh000688");
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await sleep(80);
    state = await dragState(page);
    assert.equal(state.ghostHidden, true, "blur cancels the drag");
    assert.equal(state.placeholderCode, null);
    assert.equal(state.indicatorHidden, true);
    await page.mouseUp(handle.x, target.y);
    await sleep(100);
    assert.deepEqual(await rowOrder(page), original);
    assert.equal(server.ctx.putRequests, 0, "blur-cancelled drag sends no PUT");
    assert.equal((await toastInfo(page)).hidden, true);
    active = await activeInfo(page);
    assert.equal(active.code, "sh000688", "focus returns to the source row's handle");
    assert.match(active.className || "", /drag-handle/);

    // pointercancel with the active pointerId also cancels cleanly.
    await page.evaluate(() => { window.__lastPointerId = null; document.addEventListener("pointerdown", (event) => { window.__lastPointerId = event.pointerId; }, { capture: true, once: true }); });
    handle = await handleCenter(page, "sh000001");
    target = await rowCenter(page, "sz399006");
    await page.mouseDown(handle.x, handle.y);
    const pointerId = await page.evaluate(() => window.__lastPointerId);
    await page.mouseMoveButtons(handle.x, target.y);
    state = await dragState(page);
    assert.equal(state.ghostHidden, false);
    await page.evaluate((pid) => {
      const handleEl = document.querySelector('#watchRows .row[data-code="sh000001"] .drag-handle');
      handleEl.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: pid, pointerType: "mouse" }));
    }, pointerId);
    await sleep(80);
    state = await dragState(page);
    assert.equal(state.ghostHidden, true, "pointercancel cancels the drag");
    assert.equal(state.placeholderCode, null);
    assert.equal(state.indicatorHidden, true);
    await page.mouseUp(handle.x, target.y);
    await sleep(100);
    assert.deepEqual(await rowOrder(page), original);
    assert.equal(server.ctx.putRequests, 0);
    assert.equal((await toastInfo(page)).hidden, true);
    assert.equal(await page.evaluate(() => document.body.classList.contains("is-editing")), true);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("keyboard reorder: Space lifts, ↑↓ move DOM + keep focus on the same handle, boundaries announce, Space drops with one PUT, Esc/blur cancel", { skip, timeout: 45000 }, async () => {
  const fixtureItems = [...DEFAULT_ITEMS, itemFor("sh600519")];
  const app = await openApp({ fixture: makeSnapshot({ items: fixtureItems }) });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 4 });
    await enterEditWithKeyboard(page, "sh000001");
    await page.evaluate(() => { window.__handle = document.activeElement; });
    const order = async () => rowOrder(page);
    const active = async () => page.evaluate(() => ({ code: document.activeElement?.closest?.(".row")?.dataset.code ?? null, sameHandle: document.activeElement === window.__handle, className: document.activeElement?.className ?? null }));
    const live = () => liveText(page);

    // Lift row 1.
    await page.press(" ");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row.is-lifted").length === 1, { label: "Space lifts row" });
    let lifted = await page.evaluate(() => ({
      code: document.querySelector(".row.is-lifted")?.dataset.code ?? null,
      attr: document.querySelector("#watchRows").getAttribute("data-lifted-code"),
      sameHandle: document.activeElement === window.__handle,
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      ghostHidden: document.querySelector("#dragGhost").hidden,
    }));
    assert.equal(lifted.code, "sh000001");
    assert.equal(lifted.attr, "sh000001");
    assert.equal(lifted.sameHandle, true);
    assert.ok(lifted.live.includes("已拿起") && lifted.live.includes("上证指数"), "lift announcement: " + lifted.live);
    assert.equal(server.ctx.putRequests, 0, "lifting alone sends no PUT");

    await page.press("ArrowDown");
    await page.waitFor(() => document.querySelector('#watchRows .row[data-code="sh000001"]')?.dataset.index === "1", { label: "first move down" });
    let info = await active();
    assert.equal(info.code, "sh000001");
    assert.equal(info.sameHandle, true, "focus stays on the same handle element after DOM move");
    assert.deepEqual(await order(), ["sh000688", "sh000001", "sz399006", "sh600519"]);
    assert.equal(await page.evaluate(() => document.querySelector('#watchRows .row[data-code="sh000001"] .drag-handle').getAttribute("aria-label")), "拖动排序：上证指数，第 2 项，共 4 项");
    assert.ok((await live()).includes("第 2 项") && (await live()).includes("共 4 项"), "move announcement: " + (await live()));
    assert.equal(server.ctx.putRequests, 0, "moving while lifted sends no PUT yet");

    await page.press("ArrowDown");
    await page.waitFor(() => document.querySelector('#watchRows .row[data-code="sh000001"]')?.dataset.index === "2", { label: "second move down" });
    assert.deepEqual(await order(), ["sh000688", "sz399006", "sh000001", "sh600519"]);
    assert.equal((await active()).sameHandle, true);
    assert.ok((await live()).includes("第 3 项"));
    await page.press("ArrowUp");
    await page.waitFor(() => document.querySelector('#watchRows .row[data-code="sh000001"]')?.dataset.index === "1", { label: "move back up" });
    assert.deepEqual(await order(), ["sh000688", "sh000001", "sz399006", "sh600519"]);
    assert.equal(server.ctx.putRequests, 0);

    // Drop: exactly one PUT with the new order; editing mode persists.
    await page.press(" ");
    await waitPutCount(server, 1);
    await page.waitFor(() => document.querySelectorAll("#watchRows .row.is-lifted").length === 0, { label: "lifted cleared after drop" });
    await sleep(120);
    const dropped = await page.evaluate(() => ({
      order: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      editing: document.body.classList.contains("is-editing"),
      liftedAttr: document.querySelector("#watchRows").getAttribute("data-lifted-code"),
      sameHandle: document.activeElement === window.__handle,
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      focused: document.querySelector("#focused").dataset.code,
    }));
    assert.deepEqual(dropped.order, ["sh000688", "sh000001", "sz399006", "sh600519"]);
    assert.equal(dropped.editing, true);
    assert.equal(dropped.liftedAttr, null);
    assert.equal(dropped.sameHandle, true);
    assert.equal(dropped.activeCode, "sh000001");
    assert.ok(dropped.live.includes("已放下 上证指数") && dropped.live.includes("第 2 项") && dropped.live.includes("共 4 只"), "drop announcement: " + dropped.live);
    assert.equal(dropped.selected, "sh000001");
    assert.equal(dropped.focused, "sh000001");
    assert.equal(server.ctx.puts.length, 1, "one PUT on drop");
    assert.deepEqual(server.ctx.puts[0].items.map((item) => item.code), ["sh000688", "sh000001", "sz399006", "sh600519"]);
    const committedOrder = ["sh000688", "sh000001", "sz399006", "sh600519"];

    // Lift again: move to top, boundary announcements, move to bottom, Esc restores lift-start order without PUT.
    await page.press(" ");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row.is-lifted").length === 1, { label: "second lift" });
    assert.equal((await active()).sameHandle, true, "same handle element re-acquires focus on lift");
    await page.press("ArrowUp");
    await page.waitFor(() => document.querySelector('#watchRows .row[data-code="sh000001"]')?.dataset.index === "0", { label: "moved to top" });
    assert.deepEqual(await order(), ["sh000001", "sh000688", "sz399006", "sh600519"]);
    await page.press("ArrowUp");
    await sleep(70);
    assert.deepEqual(await order(), ["sh000001", "sh000688", "sz399006", "sh600519"], "ArrowUp at the top does not move");
    assert.ok((await live()).includes("已到最前"), "top boundary announcement: " + (await live()));
    for (let i = 0; i < 3; i += 1) await page.press("ArrowDown");
    await page.waitFor(() => document.querySelector('#watchRows .row[data-code="sh000001"]')?.dataset.index === "3", { label: "moved to bottom" });
    assert.deepEqual(await order(), ["sh000688", "sz399006", "sh600519", "sh000001"]);
    await page.press("ArrowDown");
    await sleep(70);
    assert.deepEqual(await order(), ["sh000688", "sz399006", "sh600519", "sh000001"], "ArrowDown at the bottom does not move");
    assert.ok((await live()).includes("已到最后"), "bottom boundary announcement: " + (await live()));
    assert.equal(server.ctx.putRequests, 1, "still only the first drop sent a PUT");
    await page.press("Escape");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row.is-lifted").length === 0, { label: "Esc cancels lift" });
    await sleep(100);
    assert.deepEqual(await rowOrder(page), committedOrder, "Esc restores the lift-start order");
    assert.equal(server.ctx.putRequests, 1, "cancelled lift sends no PUT");
    assert.equal(await page.evaluate(() => document.body.classList.contains("is-editing")), true, "Esc on a lift stays in edit mode");
    assert.equal(await page.evaluate(() => !!document.querySelector('#watchRows .row[data-code="sh000001"] .drag-handle') && document.activeElement === document.querySelector('#watchRows .row[data-code="sh000001"] .drag-handle')), true, "focus returns to the source handle");
    let liveNow = await live();
    assert.ok(liveNow.includes("已取消排序"), "cancel announcement: " + liveNow);

    // Drop without moving: no PUT is sent.
    await page.press(" ");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row.is-lifted").length === 1, { label: "third lift" });
    await page.press(" ");
    await sleep(120);
    assert.deepEqual(await rowOrder(page), committedOrder);
    assert.equal(server.ctx.putRequests, 1, "dropping at the same index sends no PUT");
    assert.equal(await page.evaluate(() => document.querySelectorAll("#watchRows .row.is-lifted").length), 0);

    // Window blur while lifted cancels and restores the lift-start order.
    await page.press(" ");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row.is-lifted").length === 1, { label: "fourth lift" });
    await page.press("ArrowDown");
    await page.waitFor(() => document.querySelector('#watchRows .row[data-code="sh000001"]')?.dataset.index === "2", { label: "local move before blur" });
    assert.deepEqual(await rowOrder(page), ["sh000688", "sz399006", "sh000001", "sh600519"]);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await sleep(120);
    assert.deepEqual(await rowOrder(page), committedOrder, "blur cancels the lift and restores the order");
    assert.equal(await page.evaluate(() => document.querySelectorAll("#watchRows .row.is-lifted").length), 0);
    assert.equal(server.ctx.putRequests, 1, "blur-cancelled lift sends no PUT");
    assert.equal(await page.evaluate(() => document.body.classList.contains("is-editing")), true);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("delete & 5s undo: immediate removal + PUT, focus/selection move to neighbour, toast undo restores original index and selection, expiry prevents undo", { skip, timeout: 45000 }, async () => {
  const fixtureItems = [...DEFAULT_ITEMS, itemFor("sh600519")];
  const app = await openApp({ fixture: makeSnapshot({ items: fixtureItems }) });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 4 });
    await enterEditWithKeyboard(page, "sh600519");
    assert.equal(await page.evaluate(() => document.querySelector("#focused").dataset.code), "sh600519");
    await page.clickSelector('#watchRows .row[data-code="sh600519"] .row-remove');
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 3, { label: "row removed immediately" });
    await waitPutCount(server, 1);
    await page.waitFor(() => !document.querySelector("#toast").hidden, { label: "undo toast shown" });
    const removed = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("#watchRows .row"));
      const toast = document.querySelector("#toast");
      const tr = toast.getBoundingClientRect();
      return {
        rows: rows.map((row) => row.dataset.code),
        selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
        focused: document.querySelector("#focused").dataset.code,
        focusedName: document.querySelector("#focusedName").textContent.trim(),
        focusedPrice: document.querySelector("#focusedPrice").textContent.trim(),
        focusedPct: document.querySelector("#focusedPct").textContent.trim(),
        activeClass: document.activeElement?.className ?? null,
        activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
        editing: document.body.classList.contains("is-editing"),
        countSub: document.querySelector("#countSub").textContent.trim(),
        toastHidden: toast.hidden,
        toastText: toast.textContent.replace(/\s+/g, " ").trim(),
        toastRole: toast.getAttribute("role"),
        toastLive: toast.getAttribute("aria-live"),
        toastRect: { y: tr.y, h: tr.height, bottom: tr.bottom },
        actionHidden: document.querySelector("#toastAction").hidden,
        actionText: document.querySelector("#toastAction").textContent.trim(),
        live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      };
    });
    assert.deepEqual(removed.rows, ["sh000001", "sh000688", "sz399006"]);
    assert.equal(removed.selected, "sz399006", "removing the focused last row selects the previous row");
    assert.equal(removed.focused, "sz399006");
    assert.equal(removed.focusedName, "创业板指");
    assert.equal(removed.focusedPrice, "2456.78");
    assert.equal(removed.focusedPct, "0.00%");
    assert.match(removed.activeClass || "", /drag-handle/);
    assert.equal(removed.activeCode, "sz399006", "focus moves to the neighbour row's handle");
    assert.equal(removed.editing, true);
    assert.equal(removed.countSub, "自选 3/30");
    assert.equal(removed.toastHidden, false);
    assert.ok(removed.toastText.includes("已删除 贵州茅台") && removed.toastText.includes("撤销"), "undo toast text: " + removed.toastText);
    assert.equal(removed.toastRole, "status");
    assert.equal(removed.toastLive, "polite");
    assert.ok(Math.abs(removed.toastRect.h - 32) <= 1.5, "toast height 32, got " + removed.toastRect.h);
    assert.ok(Math.abs(removed.toastRect.bottom - 324) <= 2, "toast bottom sits at y≈324 (bottom:36), got " + removed.toastRect.bottom);
    assert.equal(removed.actionHidden, false);
    assert.equal(removed.actionText, "撤销");
    assert.ok(removed.live.includes("已删除"), "delete announced: " + removed.live);
    assert.notEqual(removed.live, removed.toastText, "delete toast and liveAnnouncer must not broadcast the same sentence");
    assert.equal(server.ctx.puts.length, 1);
    assert.deepEqual(server.ctx.puts[0].items.map((item) => item.code), ["sh000001", "sh000688", "sz399006"]);

    // Undo within 5s via the toast action: row returns at its original index and is selected.
    await page.clickSelector("#toastAction");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 4, { label: "undo restores row" });
    await waitPutCount(server, 2);
    await page.waitFor(() => document.querySelector("#focusedPrice").textContent.trim() === "1688.00", { label: "restored quote fills in" });
    const undone = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      indexes: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.index),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      focused: document.querySelector("#focused").dataset.code,
      focusedName: document.querySelector("#focusedName").textContent.trim(),
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      activeClass: document.activeElement?.className ?? null,
      editing: document.body.classList.contains("is-editing"),
      countSub: document.querySelector("#countSub").textContent.trim(),
      toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
      actionHidden: document.querySelector("#toastAction").hidden,
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
    }));
    assert.deepEqual(undone.rows, ["sh000001", "sh000688", "sz399006", "sh600519"], "undo restores the original index");
    assert.deepEqual(undone.indexes, ["0", "1", "2", "3"]);
    assert.equal(undone.selected, "sh600519", "undo selects the restored item");
    assert.equal(undone.focused, "sh600519");
    assert.equal(undone.focusedName, "贵州茅台");
    assert.equal(undone.activeCode, "sh600519");
    assert.match(undone.activeClass || "", /drag-handle/);
    assert.equal(undone.editing, true);
    assert.equal(undone.countSub, "自选 4/30");
    assert.ok(undone.toastText.includes("已撤销删除 贵州茅台"), "undo toast: " + undone.toastText);
    assert.equal(undone.actionHidden, true, "undo toast has no second undo action");
    assert.ok(undone.live.includes("已撤销删除"), "undo announced: " + undone.live);
    assert.notEqual(undone.live, undone.toastText, "undo toast and liveAnnouncer must not broadcast the same sentence");
    assert.equal(server.ctx.puts.length, 2);
    assert.deepEqual(server.ctx.puts[1].items.map((item) => item.code), ["sh000001", "sh000688", "sz399006", "sh600519"]);
    assert.equal(server.ctx.puts[1].origin, server.origin, "PUT carries the same-origin Origin header");
    await page.waitFor(() => document.querySelector("#toast").hidden, { timeoutMs: 4000, label: "undo confirmation toast fades" });

    // Delete again, then let the undo toast expire: after 5s the deletion stands and Cmd/Ctrl+Z cannot restore it.
    await page.moveMouse(500, 100);
    await page.clickSelector('#watchRows .row[data-code="sh600519"] .row-remove');
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 3 && !document.querySelector("#toast").hidden, { label: "second delete toast" });
    await waitPutCount(server, 3);
    await sleep(250);
    // Hovering pauses the 5s timer.
    const toastRect = await page.evaluate(() => { const r = document.querySelector("#toast").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.moveMouse(toastRect.x, toastRect.y);
    await sleep(1500);
    assert.equal(await page.evaluate(() => document.querySelector("#toast").hidden), false, "toast stays visible while hovered");
    // Moving away resumes the remaining timer, which expires around the 5s mark.
    await page.moveMouse(500, 100);
    await page.waitFor(() => document.querySelector("#toast").hidden, { timeoutMs: 6000, label: "undo toast expires after 5s" });
    assert.deepEqual(await rowOrder(page), ["sh000001", "sh000688", "sz399006"], "deletion remains after the undo window");
    assert.equal(await page.evaluate(() => document.querySelector("#toastAction").hidden), true);
    await page.press("z", { meta: true });
    await page.press("z", { ctrl: true });
    await sleep(150);
    assert.deepEqual(await rowOrder(page), ["sh000001", "sh000688", "sz399006"], "Cmd/Ctrl+Z after expiry does nothing");
    assert.equal(server.ctx.puts.length, 3, "expired undo sends no PUT");
    assert.equal(await page.evaluate(() => document.body.classList.contains("is-editing")), true);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("delete all items: auto-exits edit mode, shows empty states, focuses #emptyAddBtn; undo restores the row and selection", { skip, timeout: 45000 }, async () => {
  const fixtureItems = [itemFor("sh000001")];
  const app = await openApp({ fixture: makeSnapshot({ items: fixtureItems }) });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 1 });
    await enterEditWithKeyboard(page, "sh000001");
    await page.clickSelector('#watchRows .row[data-code="sh000001"] .row-remove');
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 0 && document.querySelector("#watchEmpty").hidden === false, { label: "list emptied" });
    await waitPutCount(server, 1);
    await sleep(100);
    const emptied = await page.evaluate(() => ({
      rows: document.querySelectorAll("#watchRows .row").length,
      watchEmptyHidden: document.querySelector("#watchEmpty").hidden,
      focusEmptyHidden: document.querySelector("#focusEmpty").hidden,
      focusedHidden: document.querySelector("#focused").hidden,
      editing: document.body.classList.contains("is-editing"),
      editDisabled: document.querySelector("#editBtn").disabled,
      editText: document.querySelector("#editBtn").textContent.trim(),
      addRowHidden: document.querySelector("#addRowBtn").hidden,
      countSub: document.querySelector("#countSub").textContent.trim(),
      activeId: document.activeElement ? document.activeElement.id : null,
      toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
      actionHidden: document.querySelector("#toastAction").hidden,
      actionText: document.querySelector("#toastAction").textContent.trim(),
      watchlistBusy: document.querySelector("#watchlist").getAttribute("aria-busy"),
    }));
    assert.equal(emptied.rows, 0);
    assert.equal(emptied.watchEmptyHidden, false);
    assert.equal(emptied.focusEmptyHidden, false);
    assert.equal(emptied.focusedHidden, true);
    assert.equal(emptied.editing, false, "deleting the last row auto-exits edit mode");
    assert.equal(emptied.editDisabled, true);
    assert.equal(emptied.editText, "编辑");
    assert.equal(emptied.addRowHidden, true);
    assert.equal(emptied.countSub, "自选 0/30");
    assert.equal(emptied.activeId, "emptyAddBtn", "focus moves to the empty-state add button");
    assert.ok(emptied.toastText.includes("已删除 上证指数"), "delete toast: " + emptied.toastText);
    assert.equal(emptied.actionHidden, false);
    assert.equal(emptied.actionText, "撤销");
    assert.equal(emptied.watchlistBusy, "false");
    assert.deepEqual(server.ctx.puts[0].items, [], "empty list is persisted");
    assert.deepEqual(server.ctx.items, []);

    // Undo from the empty state restores the row, selection and edit button availability.
    await page.clickSelector("#toastAction");
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 1 && document.querySelector("#focusEmpty").hidden === true, { label: "undo restores row from empty state" });
    await waitPutCount(server, 2);
    await page.waitFor(() => document.querySelector("#focusedPrice").textContent.trim() === "3619.74", { label: "restored quote fills in" });
    const restored = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      focused: document.querySelector("#focused").dataset.code,
      focusedName: document.querySelector("#focusedName").textContent.trim(),
      watchEmptyHidden: document.querySelector("#watchEmpty").hidden,
      focusEmptyHidden: document.querySelector("#focusEmpty").hidden,
      focusedHidden: document.querySelector("#focused").hidden,
      countSub: document.querySelector("#countSub").textContent.trim(),
      editDisabled: document.querySelector("#editBtn").disabled,
      addRowHidden: document.querySelector("#addRowBtn").hidden,
      editing: document.body.classList.contains("is-editing"),
      activeAction: document.activeElement?.dataset?.action ?? null,
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
    }));
    assert.deepEqual(restored.rows, ["sh000001"]);
    assert.equal(restored.selected, "sh000001");
    assert.equal(restored.focused, "sh000001");
    assert.equal(restored.focusedName, "上证指数");
    assert.equal(restored.watchEmptyHidden, true);
    assert.equal(restored.focusEmptyHidden, true);
    assert.equal(restored.focusedHidden, false);
    assert.equal(restored.countSub, "自选 1/30");
    assert.equal(restored.editDisabled, false);
    assert.equal(restored.addRowHidden, false);
    assert.equal(restored.editing, false, "undo from the empty state returns to browse mode");
    assert.equal(restored.activeAction, "pick");
    assert.equal(restored.activeCode, "sh000001", "undo focuses the restored row pick button");
    assert.ok(restored.toastText.includes("已撤销删除 上证指数"));
    assert.deepEqual(server.ctx.puts[1].items.map((item) => item.code), ["sh000001"]);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("save failure rollback: drop and delete revert to committed order/selection with error toast and no lingering undo", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await enterEditWithKeyboard(page, "sh000001");
    server.ctx.putMode = "error";
    server.ctx.putDelayMs = 250;
    // Drop row 1 at row 3: optimistic order changes, then rolls back when PUT returns 500.
    const handle = await handleCenter(page, "sh000001");
    const target = await rowCenter(page, "sz399006");
    await page.mouseDown(handle.x, handle.y);
    await page.mouseMoveButtons(handle.x, target.y);
    await page.mouseUp(handle.x, target.y);
    await page.waitFor(() => JSON.stringify(Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code)) === JSON.stringify(["sh000688", "sz399006", "sh000001"]), { label: "optimistic drop order" });
    await waitPutCount(server, 1);
    await page.waitFor(() => JSON.stringify(Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code)) === JSON.stringify(["sh000001", "sh000688", "sz399006"]) && !document.querySelector("#toast").hidden, { timeoutMs: 4000, label: "reorder rollback" });
    await sleep(100);
    const rollback = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      indexes: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.index),
      editing: document.body.classList.contains("is-editing"),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      focused: document.querySelector("#focused").dataset.code,
      activeClass: document.activeElement?.className ?? null,
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
      actionHidden: document.querySelector("#toastAction").hidden,
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      ghostHidden: document.querySelector("#dragGhost").hidden,
      indicatorHidden: document.querySelector("#dropIndicator").hidden,
      placeholders: document.querySelectorAll("#watchRows .row.is-placeholder").length,
      countSub: document.querySelector("#countSub").textContent.trim(),
    }));
    assert.deepEqual(rollback.rows, ["sh000001", "sh000688", "sz399006"], "failed reorder rolls back to committed order");
    assert.deepEqual(rollback.indexes, ["0", "1", "2"]);
    assert.equal(rollback.editing, true, "edit mode remains after rollback");
    assert.equal(rollback.selected, "sh000001");
    assert.equal(rollback.focused, "sh000001");
    assert.match(rollback.activeClass || "", /drag-handle/);
    assert.equal(rollback.activeCode, "sh000001", "focus returns to the restored row handle");
    assert.ok(rollback.toastText.includes("保存失败，已恢复原顺序"), "rollback toast: " + rollback.toastText);
    assert.equal(rollback.actionHidden, true, "rollback toast has no undo action");
    assert.ok(rollback.live.includes("保存失败"), "rollback announcement: " + rollback.live);
    assert.notEqual(rollback.live, rollback.toastText, "rollback toast and liveAnnouncer must not broadcast the same sentence");
    assert.equal(rollback.ghostHidden, true);
    assert.equal(rollback.indicatorHidden, true);
    assert.equal(rollback.placeholders, 0);
    assert.equal(rollback.countSub, "自选 3/30");
    assert.deepEqual(server.ctx.puts[0].items.map((item) => item.code), ["sh000688", "sz399006", "sh000001"]);
    assert.deepEqual(server.ctx.items.map((item) => item.code), ["sh000001", "sh000688", "sz399006"], "server keeps the last committed order");

    // Delete row 2 with a failing PUT: row returns to its index, selection is restored, undo is invalidated.
    await clickRowPick(page, "sh000688");
    await page.waitFor(() => document.querySelector("#focused").dataset.code === "sh000688", { label: "select row 2 before delete" });
    await page.clickSelector('#watchRows .row[data-code="sh000688"] .row-remove');
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 2, { label: "optimistic delete" });
    await waitPutCount(server, 2);
    await page.waitFor(() => document.querySelectorAll("#watchRows .row").length === 3 && !document.querySelector("#toast").hidden, { timeoutMs: 4000, label: "delete rollback" });
    await sleep(100);
    const deletedRollback = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      indexes: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.index),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      focused: document.querySelector("#focused").dataset.code,
      focusedName: document.querySelector("#focusedName").textContent.trim(),
      activeClass: document.activeElement?.className ?? null,
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      editing: document.body.classList.contains("is-editing"),
      toastText: document.querySelector("#toast").textContent.replace(/\s+/g, " ").trim(),
      actionHidden: document.querySelector("#toastAction").hidden,
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      countSub: document.querySelector("#countSub").textContent.trim(),
    }));
    assert.deepEqual(deletedRollback.rows, ["sh000001", "sh000688", "sz399006"]);
    assert.deepEqual(deletedRollback.indexes, ["0", "1", "2"]);
    assert.equal(deletedRollback.selected, "sh000688");
    assert.equal(deletedRollback.focused, "sh000688");
    assert.equal(deletedRollback.focusedName, "科创50");
    assert.match(deletedRollback.activeClass || "", /drag-handle/);
    assert.equal(deletedRollback.activeCode, "sh000688");
    assert.equal(deletedRollback.editing, true);
    assert.ok(deletedRollback.toastText.includes("保存失败，已恢复原顺序"), "delete rollback toast: " + deletedRollback.toastText);
    assert.equal(deletedRollback.actionHidden, true, "undo action is invalidated after rollback");
    assert.ok(deletedRollback.live.includes("保存失败"));
    assert.notEqual(deletedRollback.live, deletedRollback.toastText, "delete rollback toast and liveAnnouncer must not broadcast the same sentence");
    assert.equal(deletedRollback.countSub, "自选 3/30");
    assert.deepEqual(server.ctx.puts[1].items.map((item) => item.code), ["sh000001", "sz399006"]);
    assert.deepEqual(server.ctx.items.map((item) => item.code), ["sh000001", "sh000688", "sz399006"]);
    // Cmd+Z must not resurrect anything after a failed delete.
    await page.press("z", { meta: true });
    await sleep(100);
    assert.deepEqual(await rowOrder(page), ["sh000001", "sh000688", "sz399006"]);
    assert.equal(server.ctx.putRequests, 2);
    await assertClean(page, { onlyNetworkLog: true });
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("drag during a polling refresh: ghost/focus/DOM survive; a changed server order is deferred and the local drop wins the PUT", { skip, timeout: 45000 }, async () => {
  const fixtureItems = [...DEFAULT_ITEMS, itemFor("sh600519")];
  const app = await openApp({ fixture: makeSnapshot({ items: fixtureItems, phase: "交易中" }) });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 4 });
    await sleep(100);
    await enterEditWithKeyboard(page, "sh000001");
    await page.evaluate(() => { window.__rowRefs = Array.from(document.querySelectorAll("#watchRows .row")); window.__ghostRef = document.querySelector("#dragGhost"); window.__handleRef = document.activeElement; window.__liveBefore = (document.querySelector("#liveAnnouncer").textContent || "").trim(); });
    const handle = await handleCenter(page, "sh000001");
    const target = await rowCenter(page, "sh600519");
    await page.mouseDown(handle.x, handle.y);
    await page.mouseMoveButtons(handle.x, target.y);
    let state = await dragState(page);
    assert.equal(state.ghostHidden, false);
    assert.equal(state.placeholderCode, "sh000001");
    assert.equal(state.indicatorHidden, false);
    // Server externally reorders the watchlist (reversed) with fresh prices while the user is dragging.
    const nextAt = UPDATED_AT + 3000;
    server.ctx.snapshot = makeSnapshot({
      items: [itemFor("sh600519"), itemFor("sz399006"), itemFor("sh000688"), itemFor("sh000001")],
      phase: "交易中",
      updatedAt: nextAt,
      lastSuccessAt: nextAt,
      quoteOverrides: { sh000001: { price: 3650.00, pct: 0.94, change: 33.96 }, sh600519: { price: 1700.00, pct: 1.45, change: 24.34 } },
    });
    const beforePoll = server.ctx.dataRequests;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const waitStart = Date.now();
    while (server.ctx.dataRequests <= beforePoll) { if (Date.now() - waitStart > 2000) throw new Error("poll not issued"); await sleep(15); }
    await page.waitFor(() => document.querySelector('#watchRows .row[data-code="sh000001"] .price').textContent.trim() === "3650.00" && document.querySelector("#focusedPrice").textContent.trim() === "3650.00", { label: "poll data applied during drag" });
    await sleep(80);
    state = await dragState(page);
    assert.equal(state.dragging, true, "drag still active after poll");
    assert.equal(state.ghostHidden, false, "ghost survives the refresh");
    assert.equal(state.placeholderCode, "sh000001");
    assert.equal(state.indicatorHidden, false);
    assert.deepEqual(state.order, ["sh000001", "sh000688", "sz399006", "sh600519"], "server order change is deferred while dragging");
    const during = await page.evaluate(() => ({
      rowsSame: Array.from(document.querySelectorAll("#watchRows .row")).every((row, index) => row === window.__rowRefs[index]),
      ghostSame: document.querySelector("#dragGhost") === window.__ghostRef,
      handleSame: document.activeElement === window.__handleRef,
      activeCode: document.activeElement?.closest?.(".row")?.dataset.code ?? null,
      live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      rowMoutaiPrice: document.querySelector('#watchRows .row[data-code="sh600519"] .price').textContent.trim(),
      focusedPrice: document.querySelector("#focusedPrice").textContent.trim(),
      scrollTop: document.querySelector("#watchlist").scrollTop,
    }));
    assert.equal(during.rowsSame, true, "row nodes are not rebuilt during drag");
    assert.equal(during.ghostSame, true, "the same ghost node stays visible");
    assert.equal(during.handleSame, true, "focus stays on the source handle");
    assert.equal(during.activeCode, "sh000001");
    assert.equal(during.live, await page.evaluate(() => window.__liveBefore), "poll does not announce");
    assert.equal(during.rowMoutaiPrice, "1700.00");
    assert.equal(during.focusedPrice, "3650.00");
    assert.equal(during.scrollTop, 0);

    // Drop initiates the local order; the PUT (with local order) wins over the deferred server order.
    await page.mouseUp(handle.x, target.y);
    await page.waitFor(() => JSON.stringify(Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code)) === JSON.stringify(["sh000688", "sz399006", "sh600519", "sh000001"]), { label: "local drop applied" });
    await waitPutCount(server, 1);
    assert.deepEqual(server.ctx.puts[0].items.map((item) => item.code), ["sh000688", "sz399006", "sh600519", "sh000001"], "drop PUT uses the local new order");
    await sleep(150);
    assert.deepEqual(await rowOrder(page), ["sh000688", "sz399006", "sh600519", "sh000001"], "local drop order stays after PUT snapshot");
    assert.equal(await page.evaluate(() => document.querySelector("#focusedPrice").textContent.trim()), "3650.00", "latest quote survives the drop");
    assert.equal(await page.evaluate(() => document.body.classList.contains("is-editing")), true);
    assert.equal(await page.evaluate(() => document.activeElement?.closest?.(".row")?.dataset.code ?? null), "sh000001");
    assert.equal(await page.evaluate(() => document.body.classList.contains("is-dragging")), false);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("auto-scroll while dragging 30 items: rAF scrolls in the 28px hot zones, ghost/indicator follow, drop to the end reorders and sends one PUT, scrolling stops on release", { skip, timeout: 60000 }, async () => {
  const items = makeManyItems(30);
  const app = await openApp({ fixture: makeSnapshot({ items }) });
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 30, timeoutMs: 9000 });
    await enterEditWithKeyboard(page, "sh605000");
    const metrics = await page.evaluate(() => { const w = document.querySelector("#watchlist"); const r = w.getBoundingClientRect(); const head = document.querySelector(".list-head").getBoundingClientRect(); const footer = document.querySelector("#footer").getBoundingClientRect(); return { scrollHeight: w.scrollHeight, clientHeight: w.clientHeight, top: r.top, bottom: r.bottom, headBottom: head.bottom, footerTop: footer.top, innerHeight }; });
    assert.ok(metrics.clientHeight > 0 && metrics.clientHeight < metrics.scrollHeight, "30 rows make the list internally scrollable in a usable viewport: " + JSON.stringify(metrics));
    assert.ok(metrics.scrollHeight >= 30 * 46, "30 rows make the list scrollable: " + metrics.scrollHeight);
    assert.ok(Math.abs(metrics.top - metrics.headBottom) <= 0.75, "list starts below its head");
    assert.ok(metrics.bottom <= metrics.footerTop + 0.75 && metrics.bottom <= metrics.innerHeight + 0.5, "list ends above the visible footer");
    const handle = await handleCenter(page, "sh605000");
    assert.ok(handle, "first row handle exists");
    const bottomHotY = metrics.bottom - 8; // inside the bottom 28px hot zone
    const exitHotY = metrics.bottom - 32; // above the hot zone, on the last visible row
    await page.mouseDown(handle.x, handle.y);
    // Move into the bottom 28px hot zone.
    await page.mouseMoveButtons(handle.x, bottomHotY);
    await page.waitFor(() => document.querySelector("#watchlist").scrollTop > 20, { timeoutMs: 2500, label: "auto-scroll downward started" });
    let state = await dragState(page);
    assert.equal(state.ghostHidden, false, "ghost visible while auto-scrolling");
    assert.equal(state.placeholderCode, "sh605000");
    assert.equal(state.indicatorHidden, false);
    await page.waitFor(() => { const w = document.querySelector("#watchlist"); return w.scrollTop >= w.scrollHeight - w.clientHeight - 2; }, { timeoutMs: 3000, label: "auto-scroll reached the bottom" });
    // Move out of the hot zone onto the last row (at the bottom of the scrolled viewport) and drop.
    await page.mouseMoveButtons(handle.x, exitHotY);
    await sleep(80);
    state = await dragState(page);
    assert.equal(state.indicatorHidden, false, "indicator shown while dropping near the end");
    await page.mouseUp(handle.x, exitHotY);
    await waitPutCount(server, 1);
    await page.waitFor(() => { const rows = Array.from(document.querySelectorAll("#watchRows .row")); return rows.length === 30 && rows[29].dataset.code === "sh605000"; }, { label: "row moved to the end" });
    const after = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("#watchRows .row"));
      const w = document.querySelector("#watchlist");
      const handle = rows[29].querySelector(".drag-handle");
      return {
        count: rows.length,
        first: rows[0].dataset.code,
        last: rows[29].dataset.code,
        indexes: [rows[0].dataset.index, rows[29].dataset.index],
        editing: document.body.classList.contains("is-editing"),
        dragging: document.body.classList.contains("is-dragging"),
        ghostHidden: document.querySelector("#dragGhost").hidden,
        indicatorHidden: document.querySelector("#dropIndicator").hidden,
        activeIsLastHandle: document.activeElement === handle,
        label: handle.getAttribute("aria-label"),
        selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
        focused: document.querySelector("#focused").dataset.code,
        scrollTopAfterDrop: w.scrollTop,
        live: (document.querySelector("#liveAnnouncer").textContent || "").trim(),
      };
    });
    assert.equal(after.count, 30);
    assert.equal(after.first, "sh605001");
    assert.equal(after.last, "sh605000");
    assert.deepEqual(after.indexes, ["0", "29"]);
    assert.equal(after.editing, true);
    assert.equal(after.dragging, false);
    assert.equal(after.ghostHidden, true);
    assert.equal(after.indicatorHidden, true);
    assert.equal(after.activeIsLastHandle, true, "focus follows the moved row to the end");
    assert.ok(after.label.includes("第 30 项") && after.label.includes("共 30 项"), "handle label updated: " + after.label);
    assert.equal(after.selected, "sh605000");
    assert.equal(after.focused, "sh605000");
    assert.ok(after.live.includes("已移到第 30 项"), "move announcement: " + after.live);
    const payload = server.ctx.puts[0].items;
    assert.equal(payload.length, 30);
    assert.equal(payload[0].code, "sh605001");
    assert.equal(payload[29].code, "sh605000");
    const heldScroll = after.scrollTopAfterDrop;
    await sleep(250);
    assert.equal(await page.evaluate(() => document.querySelector("#watchlist").scrollTop), heldScroll, "auto-scroll stops after release");
    assert.equal(server.ctx.puts.length, 1);
    await assertNoPageOverflow(page);
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});

test("persistence: drag order is PUT to the server, survives page reload and a fresh server instance; watchlist is not stored in localStorage", { skip, timeout: 45000 }, async () => {
  const app = await openApp();
  const { page, server } = app;
  try {
    await waitReady(page, { rows: 3 });
    await enterEditWithKeyboard(page, "sh000001");
    const handle = await handleCenter(page, "sh000001");
    const target = await rowCenter(page, "sz399006");
    await page.mouseDown(handle.x, handle.y);
    await page.mouseMoveButtons(handle.x, target.y);
    await page.mouseUp(handle.x, target.y);
    await page.waitFor(() => JSON.stringify(Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code)) === JSON.stringify(["sh000688", "sz399006", "sh000001"]), { label: "reordered before reload" });
    await waitPutCount(server, 1);
    await sleep(150);
    assert.deepEqual(server.ctx.items.map((item) => item.code), ["sh000688", "sz399006", "sh000001"]);

    // Reload the page: the server order (updated by the PUT snapshot) is loaded fresh.
    await page.reload();
    await waitReady(page, { rows: 3 });
    const reloaded = await page.evaluate(() => ({
      order: Array.from(document.querySelectorAll("#watchRows .row")).map((row) => row.dataset.code),
      names: Array.from(document.querySelectorAll("#watchRows .row .name")).map((el) => el.textContent.trim()),
      prices: Array.from(document.querySelectorAll("#watchRows .row .price")).map((el) => el.textContent.trim()),
      selected: document.querySelector("#watchRows .row.is-active")?.dataset.code ?? null,
      focused: document.querySelector("#focusedName").textContent.trim(),
      editing: document.body.classList.contains("is-editing"),
      storageKeys: Object.keys(localStorage),
      watchlistStored: Object.keys(localStorage).some((key) => /watchlist|items/i.test(key)),
    }));
    assert.deepEqual(reloaded.order, ["sh000688", "sz399006", "sh000001"], "order persists across reload");
    assert.deepEqual(reloaded.names, ["科创50", "创业板指", "上证指数"]);
    assert.deepEqual(reloaded.prices, ["1320.50", "2456.78", "3619.74"]);
    assert.equal(reloaded.selected, "sh000688", "fresh page selects the first item in the persisted order");
    assert.equal(reloaded.focused, "科创50");
    assert.equal(reloaded.editing, false, "edit mode is not persisted");
    assert.equal(reloaded.watchlistStored, false, "watchlist must not be stored in localStorage");
    assert.deepEqual(reloaded.storageKeys.filter((key) => key !== "atoll-astock-mode"), []);
    assert.equal(server.ctx.puts.length, 1, "reloading does not send another PUT");

    // A fresh server instance started from the persisted items serves the same order (server restart).
    const restarted = await startFixtureServer({ fixture: makeSnapshot({ items: server.ctx.items.map((item) => ({ ...item })) }) });
    const page2 = await browser.newPage({ width: 638, height: 360, dpr: 2, timezoneId: "Asia/Shanghai" });
    try {
      await page2.navigate(restarted.url(""));
      await waitReady(page2, { rows: 3 });
      const restartedOrder = await rowOrder(page2);
      assert.deepEqual(restartedOrder, ["sh000688", "sz399006", "sh000001"], "new server instance keeps the persisted order");
      assert.equal(await page2.evaluate(() => document.querySelector("#focusedName").textContent.trim()), "科创50");
      await assertClean(page2);
      await assertLocalRequestsOnly(page2, restarted);
    } finally {
      await page2.close().catch(() => {});
      await restarted.close();
    }
    await assertClean(page);
    await assertLocalRequestsOnly(page, server);
  } finally {
    await closeApp(app);
  }
});
