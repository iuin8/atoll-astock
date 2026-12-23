// Static contracts for dashboard.html v3 (docs/DESIGN-v3.md §H DOM/ARIA + §I.1).
// Read-only checks against dashboard.html and package.json; no browser needed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const HTML_PATH = resolve(ROOT, "dashboard.html");
const html = existsSync(HTML_PATH) ? readFileSync(HTML_PATH, "utf8") : "";
const htmlWithoutComments = html.replace(/<!--[\s\S]*?-->/g, "");
const styleBlocks = [...htmlWithoutComments.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1]);
const css = styleBlocks.join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
const scriptBlocks = [...htmlWithoutComments.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].map((match) => ({ attrs: match[1], code: match[2] }));
const jsBlocks = scriptBlocks.filter((block) => !/\btype\s*=\s*["'](?:application\/json|application\/ld\+json)["']/i.test(block.attrs));
const jsCode = jsBlocks.map((block) => block.code).join("\n");

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasAttr(name, value) {
  return new RegExp("\\b" + name + "\\s*=\\s*[\"']" + escapeRegExp(value) + "[\"']").test(htmlWithoutComments);
}

function hasId(id) {
  const pattern = new RegExp("\\bid\\s*=\\s*[\"']" + escapeRegExp(id) + "[\"']");
  if (pattern.test(htmlWithoutComments)) return true;
  const setAttr = new RegExp("setAttribute\\(\\s*[\"']id[\"']\\s*,\\s*[\"']" + escapeRegExp(id) + "[\"']\\s*\\)");
  if (setAttr.test(jsCode)) return true;
  return new RegExp("\\.id\\s*=\\s*[\"']" + escapeRegExp(id) + "[\"']").test(jsCode);
}

function tagWithId(id) {
  const tags = htmlWithoutComments.match(/<[a-zA-Z][^>]*>/g) || [];
  return tags.find((tag) => new RegExp("\\bid\\s*=\\s*[\"']" + escapeRegExp(id) + "[\"']").test(tag)) || null;
}

function lastTagWithId(id) {
  const tags = htmlWithoutComments.match(/<[a-zA-Z][^>]*>/g) || [];
  const matches = tags.filter((tag) => new RegExp("\\bid\\s*=\\s*[\"']" + escapeRegExp(id) + "[\"']").test(tag));
  return matches[matches.length - 1] || null;
}

test("dashboard.html exists and is a self-contained zh-CN v3 document", () => {
  assert.ok(html.length > 1000, "dashboard.html is missing or empty");
  assert.match(htmlWithoutComments, /<!doctype html>/i);
  assert.match(htmlWithoutComments, /<html\b[^>]*\blang\s*=\s*["']zh-CN["']/i);
  assert.match(htmlWithoutComments, /<title>\s*A股\s*·\s*自选行情\s*<\/title>/);
  assert.match(htmlWithoutComments + css, /color-scheme\s*[:=]\s*["']?dark/i);
  assert.match(htmlWithoutComments, /<meta\b[^>]*\bcharset\s*=\s*["']?utf-8/i);
});

test("no height-based media queries, legacy compact heights or v2 three-card remnants", () => {
  assert.ok(css.length > 0, "no <style> block found");
  const preludes = [...css.matchAll(/@media\b([^{]+)\{/gi)].map((match) => match[1].trim());
  for (const prelude of preludes) {
    assert.doesNotMatch(prelude, /height/i, "height media query is forbidden: @media " + prelude);
    assert.doesNotMatch(prelude, /\b(?:168|180|200|228|240|260)px\b/, "legacy compact height breakpoint: @media " + prelude);
  }
  assert.doesNotMatch(htmlWithoutComments, /@media[^{]*max-height/i);
  assert.doesNotMatch(css, /max-height\s*:\s*(?:168|180|200|228|240|260)px/i, "legacy max-height compromise remains");
  assert.doesNotMatch(css, /\.card(?:s)?\b/, "v2 card classes must not remain");
  assert.doesNotMatch(htmlWithoutComments, /\bclass\s*=\s*["'][^"']*\bcard(?:s)?\b/i, "v2 card markup must not remain");
  assert.doesNotMatch(htmlWithoutComments, /\bclass\s*=\s*["'][^"']*\bgrid\b/i, "v2 card grid markup must not remain");
  assert.match(css, /\.stage\b/, ".stage is required");
  assert.match(css, /#watchPane\b/, "#watchPane is required");
  assert.match(css, /#focusPane\b/, "#focusPane is required");
  assert.match(css, /#detail\b/, "#detail is required");
  assert.match(css, /#searchOverlay\b/, "#searchOverlay is required");
  assert.doesNotMatch(htmlWithoutComments, /\.detail-card\b/);
});

test("min-height is never used to force page/panel/chart height (only min-height:0 is allowed)", () => {
  const scopes = [css, ...[...htmlWithoutComments.matchAll(/\bstyle\s*=\s*("[^"]*"|'[^']*')/gi)].map((match) => match[1])];
  const bad = [];
  for (const source of scopes) {
    for (const match of source.matchAll(/min-height\s*:\s*([^;}"'\\]+)/gi)) {
      const value = match[1].trim();
      if (!/^0(?:px)?(?:\s*!important)?$/i.test(value)) bad.push(match[0].trim());
    }
  }
  assert.deepEqual(bad, [], "forced min-height rules found: " + bad.join(" | "));
});

test("font-size floor is 10px everywhere; tabular numerals; no uppercase transforms or legacy tokens", () => {
  const offenders = [];
  for (const match of css.matchAll(/font-size\s*:\s*([^;}]+)/gi)) {
    for (const size of match[1].matchAll(/(\d+(?:\.\d+)?)px/g)) {
      if (Number(size[1]) < 10) offenders.push(match[0].trim());
    }
  }
  for (const match of css.matchAll(/--(?:fs|font)[\w-]*\s*:\s*([^;}]+)/gi)) {
    for (const size of match[1].matchAll(/(\d+(?:\.\d+)?)px/g)) {
      if (Number(size[1]) < 10) offenders.push(match[0].trim());
    }
  }
  assert.deepEqual(offenders, [], "font sizes below 10px: " + offenders.join(" | "));
  assert.match(css, /font-variant-numeric\s*:[^;}]*tabular-nums/i, "tabular numerals are required");
  assert.doesNotMatch(css, /text-transform\s*:\s*uppercase/i, "never uppercase exchange codes");
  assert.doesNotMatch(css, /#ff656a|#a6b2c3/i, "legacy v2 up/flat tokens must be replaced");
  assert.match(css, /prefers-reduced-motion\s*:\s*reduce/i, "reduced-motion overrides are required");
  assert.match(css, /touch-action\s*:\s*none/i, "drag handles need touch-action:none");
  assert.match(css, /focus-visible/i, "focus-visible rings are required");
});

test("no external fonts/scripts/styles/images, @import, remote url() or non-local fetch targets", () => {
  const links = htmlWithoutComments.match(/<link\b[^>]*>/gi) || [];
  for (const tag of links) {
    assert.match(tag, /\brel\s*=\s*["']icon["']/i, "only rel=icon links are allowed: " + tag);
    assert.match(tag, /\bhref\s*=\s*["']data:/i, "link resources must be inline data: URIs: " + tag);
  }
  assert.doesNotMatch(htmlWithoutComments, /<script\b[^>]*\bsrc\s*=/i, "no external <script src> allowed");
  assert.doesNotMatch(htmlWithoutComments, /<img\b/i, "no raster/remote images allowed");
  assert.doesNotMatch(htmlWithoutComments, /<(?:iframe|object|embed)\b/i);
  assert.doesNotMatch(css, /@import\b/i);
  assert.doesNotMatch(css, /url\(\s*["']?\s*(?:https?:)?\/\//i);
  assert.doesNotMatch(htmlWithoutComments, /\b(?:src|href)\s*=\s*["'](?:https?:)?\/\//i);
  assert.doesNotMatch(jsCode, /\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b/);
  assert.doesNotMatch(jsCode, /\bfetch\s*\(\s*["'`]\s*(?:https?:)?\/\//, "fetch must target same-origin relative paths");
  assert.doesNotMatch(jsCode, /["'`]https?:\/\//, "no remote URLs may be embedded in the dashboard script");
  assert.match(jsCode, /\/data\b/, "the dashboard must fetch /data");
  assert.match(jsCode, /\/api\/watchlist\b/, "the dashboard must PUT /api/watchlist");
  assert.match(jsCode, /\/api\/search\b/, "the dashboard must call /api/search");
  assert.doesNotMatch(jsCode, /localStorage[^\n;]*(?:watchlist|items)/i, "watchlist must not be stored in localStorage");
});

test("DOM structure: all v3 contract ids exist in markup or script-created nodes", () => {
  const requiredIds = [
    "shell", "topbar", "countSub", "addBtn", "editBtn", "market", "marketText", "clock",
    "workspace", "watchPane", "watchlist", "watchSkeleton", "watchRows", "watchEmpty", "emptyAddBtn", "addRowBtn", "addRowCount",
    "focusPane", "focused", "focusedName", "focusedCode", "focusedType", "focusModeLine", "focusModeCandle", "openDetail",
    "focusedPrice", "focusedChange", "focusedPct", "focusLegend", "focusLegendMode", "focusChart", "focusPlot", "focusPlotSvg",
    "focusVolSvg", "focusTimeAxis", "focusStats", "focusEmpty",
    "footer", "modeHint", "updated", "keysHint",
    "searchOverlay", "searchTitle", "searchClose", "searchInput", "searchClear", "searchStatus", "searchKeys",
    "searchResults", "searchEmpty", "searchEmptyTitle", "searchEmptyDesc", "searchRetry",
    "dropIndicator", "dragGhost", "toast", "toastAction", "liveAnnouncer", "reorderHint",
    "detail", "detailPrev", "detailName", "detailCode", "detailNext", "detailQuoteSummary", "detailPrice", "detailDelta",
    "detailPct", "detailModeLine", "detailModeCandle", "detailClose", "detailLegend", "detailChart", "detailPlotSvg",
    "detailVolSvg", "detailPriceAxis", "detailTimeAxis", "crosshairLayer", "detailStats", "detailFoot", "detailPosition",
  ];
  const missing = requiredIds.filter((id) => !hasId(id));
  assert.deepEqual(missing, [], "missing required ids: " + missing.join(", "));
  // Duplicate ids in static markup are invalid.
  const ids = [...htmlWithoutComments.matchAll(/<[a-zA-Z][^>]*\bid\s*=\s*["']([^"']+)["']/g)].map((match) => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert.deepEqual([...new Set(duplicates)], [], "duplicate static ids");
});

test("ARIA semantics: dialogs, combobox/listbox, landmarks, live regions, chart image roles", () => {
  assert.doesNotMatch(htmlWithoutComments, /\brole\s*=\s*["'](?:tablist|tab)["']/i, "no tablist/tab roles");
  for (const id of ["searchOverlay", "detail"]) {
    const tag = lastTagWithId(id);
    assert.ok(tag, id + " element missing");
    assert.match(tag, /\brole\s*=\s*["']dialog["']/i, id + " must be role=dialog");
    assert.match(tag, /\baria-modal\s*=\s*["']true["']/i, id + " must be aria-modal=true");
    assert.match(tag, /\bhidden\b/i, id + " must start hidden");
  }
  const searchOverlayTag = lastTagWithId("searchOverlay");
  assert.match(searchOverlayTag, /\baria-labelledby\s*=\s*["']searchTitle["']/i);
  const detailTag = lastTagWithId("detail");
  assert.match(detailTag, /\baria-labelledby\s*=\s*["']detailName["']/i);
  assert.match(detailTag, /\baria-describedby\s*=\s*["']detailQuoteSummary["']/i);
  assert.match(detailTag, /\btabindex\s*=\s*["']-1["']/i);
  const inputTag = tagWithId("searchInput");
  assert.ok(inputTag, "#searchInput missing");
  assert.match(inputTag, /^<input\b/i);
  assert.match(inputTag, /\btype\s*=\s*["']text["']/i, "search input must be type=text");
  for (const [name, value] of [["role", "combobox"], ["aria-autocomplete", "list"], ["aria-controls", "searchResults"], ["aria-label", "搜索股票、指数或 ETF"], ["maxlength", "32"], ["autocomplete", "off"], ["spellcheck", "false"]]) {
    assert.match(inputTag, new RegExp("\\b" + name + "\\s*=\\s*[\"']" + escapeRegExp(value) + "[\"']", "i"), "#searchInput needs " + name + "=" + value);
  }
  assert.match(lastTagWithId("searchResults") || "", /\brole\s*=\s*["']listbox["']/i);
  assert.match(lastTagWithId("searchResults") || "", /\baria-label\s*=\s*["']搜索结果["']/i);
  assert.match(htmlWithoutComments + jsCode, /role\s*=\s*["']option["']|setAttribute\(\s*["']role["']\s*,\s*["']option["']/, "search rows need role=option");
  assert.match(lastTagWithId("watchRows") || "", /\brole\s*=\s*["']list["']/i);
  assert.match(lastTagWithId("watchRows") || "", /\baria-label\s*=\s*["']自选["']/i);
  for (const [id, label] of [["watchPane", "自选列表"], ["focusPane", "聚焦行情"]]) {
    const tag = lastTagWithId(id);
    assert.ok(tag && /\baria-label\s*=\s*["']/.test(tag), id + " needs an aria-label");
    assert.ok(tag.includes(label), id + " aria-label should be " + label);
  }
  // Focused chart and detail chart are images with dynamic labels; their internals are aria-hidden.
  for (const id of ["focusChart", "detailChart"]) {
    const tag = tagWithId(id);
    assert.ok(tag, "#" + id + " missing");
    assert.match(tag, /\brole\s*=\s*["']img["']/i, id + " must be role=img");
    assert.match(tag, /\baria-label\s*=\s*["'][^"']+["']/i, id + " needs an aria-label");
  }
  // Live regions.
  const marketTag = lastTagWithId("market");
  assert.match(marketTag || "", /\brole\s*=\s*["']status["']/i);
  assert.match(marketTag || "", /\baria-live\s*=\s*["']polite["']/i);
  assert.match(lastTagWithId("toast") || "", /\brole\s*=\s*["']status["']/i);
  assert.match(lastTagWithId("toast") || "", /\baria-live\s*=\s*["']polite["']/i);
  const liveTag = lastTagWithId("liveAnnouncer");
  assert.match(liveTag || "", /\brole\s*=\s*["']status["']/i);
  assert.match(liveTag || "", /\baria-live\s*=\s*["']polite["']/i);
  assert.match(liveTag || "", /\baria-atomic\s*=\s*["']true["']/i);
  assert.match(liveTag || "", /\bsr-only\b/i);
  assert.match(lastTagWithId("searchStatus") || "", /\brole\s*=\s*["']status["']/i);
  // Landmarks and headings.
  assert.match(htmlWithoutComments, /<header\b/i);
  assert.match(htmlWithoutComments, /<main\b/i);
  assert.match(htmlWithoutComments, /<footer\b/i);
  assert.match(htmlWithoutComments, /<h1\b[^>]*>\s*A股\s*<\/h1>/);
  assert.match(htmlWithoutComments, /<h2\b[^>]*\bid\s*=\s*["']searchTitle["'][^>]*>/);
  assert.match(htmlWithoutComments, /<h2\b[^>]*\bid\s*=\s*["']detailName["'][^>]*>/);
  assert.match(htmlWithoutComments, /<dl\b[^>]*\bclass\s*=\s*["'][^"']*\bfocus-stats\b/);
  assert.match(htmlWithoutComments, /<dl\b[^>]*\bclass\s*=\s*["'][^"']*\bdetail-stats\b/);
  assert.match(lastTagWithId("addBtn") || "", /\baria-haspopup\s*=\s*["']dialog["']/i);
  assert.match(lastTagWithId("addBtn") || "", /\baria-expanded\s*=\s*["']false["']/i);
  assert.match(lastTagWithId("addBtn") || "", /\baria-keyshortcuts\s*=\s*["']\/["']/i);
  assert.match(lastTagWithId("editBtn") || "", /\baria-pressed\s*=\s*["']false["']/i);
  assert.match(lastTagWithId("openDetail") || "", /\baria-haspopup\s*=\s*["']dialog["']/i);
  const groupTags = (htmlWithoutComments.match(/<[a-zA-Z][^>]*>/g) || []).filter((tag) => /\brole\s*=\s*["']group["']/i.test(tag) && /\baria-label\s*=\s*["']图表类型["']/.test(tag));
  assert.ok(groupTags.length >= 1, "missing role=group aria-label=图表类型");
  assert.match(htmlWithoutComments, /\baria-pressed\s*=\s*["']true["']/i, "segmented buttons need aria-pressed state");
  assert.match(htmlWithoutComments, /\bdata-mode\s*=\s*["']line["']/);
  assert.match(htmlWithoutComments, /\bdata-mode\s*=\s*["']candle["']/);
  // Buttons must be native buttons with explicit type=button where declared in markup.
  const buttons = (htmlWithoutComments.match(/<button\b[^>]*>/g) || []);
  assert.ok(buttons.length >= 15, "expected static v3 buttons in the markup");
  for (const button of buttons) assert.match(button, /\btype\s*=\s*["']button["']/i, "button without explicit type: " + button);
});

test("inline scripts are syntactically valid JavaScript (no execution)", () => {
  assert.ok(jsBlocks.length >= 1 && jsBlocks.some((block) => block.code.trim().length > 100), "missing inline dashboard script");
  for (const [index, block] of jsBlocks.entries()) {
    const isModule = /\btype\s*=\s*["']module["']/i.test(block.attrs);
    if (isModule) {
      const result = spawnSync(process.execPath, ["--input-type=module", "--check"], { input: block.code, encoding: "utf8" });
      assert.equal(result.status, 0, "module script #" + index + " failed to parse: " + result.stderr);
    } else {
      assert.doesNotThrow(() => new vm.Script(block.code, { filename: "dashboard.html#script-" + index }), "inline script #" + index + " failed to parse");
    }
  }
});

test("scripts use text/DOM APIs, Pointer Events and guarded search/IME primitives", () => {
  assert.ok(jsCode.length > 100);
  assert.doesNotMatch(jsCode, /\.innerHTML\s*=/, "innerHTML assignment forbidden");
  assert.doesNotMatch(jsCode, /\.outerHTML\s*=/);
  assert.doesNotMatch(jsCode, /\binsertAdjacentHTML\s*\(/);
  assert.doesNotMatch(jsCode, /\bdocument\.write\s*\(/);
  assert.match(jsCode, /textContent/, "dynamic text should be written with textContent");
  // Pointer Events (no HTML5 drag-and-drop).
  assert.match(jsCode, /pointerdown/, "drag must use Pointer Events");
  assert.match(jsCode, /pointermove/);
  assert.match(jsCode, /pointerup/);
  assert.doesNotMatch(jsCode, /\bdragstart\b|\bonDragStart\b/, "HTML5 drag-and-drop is forbidden");
  assert.doesNotMatch(htmlWithoutComments, /\bdraggable\s*=\s*["']true["']/i);
  // Search debounce constant and request guards.
  const debounce = /\bSEARCH_DEBOUNCE_MS\s*=\s*(\d+)/.exec(jsCode);
  assert.ok(debounce, "SEARCH_DEBOUNCE_MS constant is required");
  const debounceMs = Number(debounce[1]);
  assert.ok(debounceMs >= 180 && debounceMs <= 300, "SEARCH_DEBOUNCE_MS must be within 180..300, got " + debounceMs);
  assert.match(jsCode, /AbortController/, "search requests must be abortable");
  assert.match(jsCode, /encodeURIComponent/, "search queries must be URL-encoded");
  assert.match(jsCode, /compositionstart/, "IME compositionstart must be handled");
  assert.match(jsCode, /compositionend/, "IME compositionend must be handled");
  assert.match(jsCode, /isComposing|keyCode\s*===?\s*229/, "IME keydown events must be ignored");
  // Only chart mode may live in localStorage.
  assert.match(jsCode, /atoll-astock-mode/, "chart mode key atoll-astock-mode expected");
  const storageKeys = [...jsCode.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(\s*["']([^"']+)["']/g)].map((match) => match[1]);
  for (const key of storageKeys) assert.equal(key, "atoll-astock-mode", "unexpected localStorage key: " + key);
  assert.match(jsCode, /5000|UNDO_\w*\s*=\s*5_?000|TOAST_\w*\s*=\s*5_?000/, "undo/toast TTL of 5000ms expected");
  const putTimeout = /\bPUT_TIMEOUT_MS\s*=\s*(\d+)/.exec(jsCode);
  assert.ok(putTimeout, "PUT_TIMEOUT_MS constant is required");
  assert.ok(Number(putTimeout[1]) >= 12000, "PUT timeout must stay above the server worst-case PUT budget (currently 12000ms), got " + putTimeout[1]);
  const searchTimeout = /\bSEARCH_TIMEOUT_MS\s*=\s*(\d+)/.exec(jsCode);
  assert.ok(searchTimeout && Number(searchTimeout[1]) >= 3500, "client search timeout must leave room above the server's 3500ms search upstream timeout");
  // Timeout / abort is an unknown write outcome: reconcile via /data (at most two follow-up polls) before rolling back.
  assert.match(jsCode, /function\s+handlePutUncertain\s*\(/, "timeout/abort must enter the uncertain-put reconciliation path");
  assert.match(jsCode, /else\s+if\s*\(\s*timedOut\s*\)\s*\{\s*handlePutUncertain\s*\(\s*sent\s*\)\s*;/, "timedOut responses call handlePutUncertain instead of immediate rollback");
  assert.match(jsCode, /uncertainPut\s*=\s*true/, "uncertainPut is set while the write outcome is unknown");
  assert.match(jsCode, /uncertainTries\s*<\s*2/, "uncertain writes confirm through at most two extra /data reconciliations");
  assert.match(jsCode, /handlePutFailure\s*\(\s*sentCopy\s*\|\|\s*copyItems\(\s*items\s*\)\s*\)/, "only after the confirmation polls fail does the uncertain write roll back");
  assert.match(jsCode, /prefers-reduced-motion|reducedMotion/, "reduced motion must be respected");
});

test("no new npm runtime dependencies; package stays ESM with node:test on Node >= 22", () => {
  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.type, "module");
  assert.ok(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0, "runtime dependencies are not allowed");
  assert.ok(!pkg.devDependencies || Object.keys(pkg.devDependencies).length === 0, "devDependencies are not allowed");
});
