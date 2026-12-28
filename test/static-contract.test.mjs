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

test("no legacy height-based layout queries or v2 three-card remnants; only the explicit <=290px short-viewport chrome fallback is allowed", () => {
  assert.ok(css.length > 0, "no <style> block found");
  const preludes = [...css.matchAll(/@media\b([^{]+)\{/gi)].map((match) => match[1].trim());
  const heightPreludes = [];
  for (const prelude of preludes) {
    const normalized = prelude.replace(/\s+/g, " ").trim();
    if (/height/i.test(prelude)) heightPreludes.push(normalized);
    assert.doesNotMatch(prelude, /\b(?:168|180|200|228|240|260)px\b/, "legacy compact height breakpoint: @media " + prelude);
  }
  for (const prelude of heightPreludes) {
    assert.equal(prelude, "(max-height: 290px)", "only the explicit <=290px short-viewport fallback may use a height media query: @media " + prelude);
  }
  assert.ok(heightPreludes.length <= 1, "at most one short-viewport height query is allowed, got " + JSON.stringify(heightPreludes));
  if (heightPreludes.length) {
    const start = css.search(/@media\s*\(\s*max-height\s*:\s*290px\s*\)/i);
    const open = css.indexOf("{", start);
    let depth = 0;
    let end = -1;
    for (let i = open; i < css.length; i += 1) {
      if (css[i] === "{") depth += 1;
      else if (css[i] === "}") { depth -= 1; if (depth === 0) { end = i; break; } }
    }
    assert.ok(start >= 0 && open > start && end > open, "short-viewport media block is malformed");
    const shortBlock = css.slice(open + 1, end);
    // The short-viewport rule may only shed non-essential chrome / tighten spacing; it must never hide or re-layout the chart, stats or price chart.
    for (const essential of ["#focusPlot", "#focusPlotSvg", "#focusChart", "#focusStats", ".focus-quote", ".detail-plot", "#detailPlotSvg", "#detailChart", "#detailStats"]) {
      assert.ok(!shortBlock.includes(essential), "short-viewport fallback must not touch essential content " + essential);
    }
    assert.match(shortBlock, /\.focus-legend\s*\{[^}]*display\s*:\s*none/i, "short viewport hides the non-essential focus legend to give the chart room");
    assert.match(shortBlock, /\.detail-legend\s*\{[^}]*display\s*:\s*none/i, "short detail viewport hides the non-essential legend to give the chart room");
  }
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

test("font-size floor is 10px everywhere except the documented compact-focus dt 9px exception; tabular numerals; no uppercase transforms or legacy tokens", () => {
  const offenders = [];
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = rule[1].replace(/\s+/g, " ").trim();
    for (const match of rule[2].matchAll(/font-size\s*:\s*([^;}]+)/gi)) {
      for (const size of match[1].matchAll(/(\d+(?:\.\d+)?)px/g)) {
        const px = Number(size[1]);
        if (px >= 10) continue;
        const compactStatLabel = /(?:^|,)\s*\.compact-focus \.focus-stats dt\s*(?:$|,)/.test(selector);
        if (compactStatLabel && px >= 9) continue;
        offenders.push(selector + " { " + match[0].trim() + " }");
      }
    }
  }
  for (const match of css.matchAll(/--(?:fs|font)[\w-]*\s*:\s*([^;}]+)/gi)) {
    for (const size of match[1].matchAll(/(\d+(?:\.\d+)?)px/g)) {
      if (Number(size[1]) < 10) offenders.push(match[0].trim());
    }
  }
  assert.deepEqual(offenders, [], "font sizes below 10px outside the compact-focus dt exception: " + offenders.join(" | "));
  assert.match(css, /\.compact-focus \.focus-stats dt\s*\{[^}]*font-size\s*:\s*9px/i, "the compact-focus stat label uses the documented 9px exception");
  const compactRules = [...css.matchAll(/\.compact-focus \.focus-stats[^}]*\}/g)].map((m) => m[0]).join("\n");
  assert.doesNotMatch(compactRules, /font-size\s*:\s*[0-8](?:\.\d+)?px/i, "compact stat text never drops below 9px");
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

const HOST_ROOT = resolve(HERE, "../../../host/Atoll");
const KIT_CANDIDATES = [
  resolve(HERE, "../../../kit/AtollExtensionKit"),
  resolve(ROOT, "../kit/AtollExtensionKit"),
  resolve(HERE, "../../../../kit/AtollExtensionKit"),
];
const KIT_ROOT = KIT_CANDIDATES.find((candidate) => existsSync(candidate)) || KIT_CANDIDATES[0];
const hostFile = (rel) => {
  const path = resolve(HOST_ROOT, rel);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
};
const kitFile = (rel) => {
  const path = resolve(KIT_ROOT, rel);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
};

test("v4 dashboard static contract: design tokens, fluid shell/workspace, no fixed 638/360/278/552/136/74 layout, no 420 cap, layout reporting + ResizeObserver", () => {
  for (const [token, value] of [
    ["--tab-chrome", "60px"], ["--page-min", "400px"], ["--workspace-min", "316px"], ["--row-h", "46px"],
    ["--list-head-h", "26px"], ["--add-row-h", "38px"], ["--visible-rows-max", "12"],
  ]) {
    assert.match(css, new RegExp(escapeRegExp(token) + "\\s*:\\s*" + escapeRegExp(value) + "\\b"), "missing v4 token " + token + ": " + value);
  }
  const rule = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(escaped + "\\s*\\{([^}]*)\\}", "s").exec(css);
    return match ? match[1] : "";
  };
  const shellRule = rule(".shell");
  assert.ok(shellRule.length > 0, ".shell rule missing");
  assert.match(shellRule, /(?:height|min-height)\s*:\s*(?:100vh|100dvh|100%)/i, ".shell fills the viewport height");
  assert.match(shellRule, /display\s*:\s*(?:flex|grid)/i);
  assert.match(shellRule, /flex-direction\s*:\s*column/i, ".shell stacks topbar/workspace/footer vertically");
  const workspaceRule = rule("#workspace");
  assert.ok(workspaceRule.length > 0, "#workspace rule missing");
  assert.match(workspaceRule, /display\s*:\s*grid/i, "#workspace uses a grid");
  assert.match(workspaceRule, /grid-template-columns\s*:[^;]*clamp\(\s*200px\s*,\s*37%\s*,\s*280px\s*\)[^;]*minmax\(\s*0\s*,\s*1fr\s*\)/is, "#workspace columns use clamp(200px,37%,280px) minmax(0,1fr)");
  assert.match(workspaceRule, /min-height\s*:\s*0/, "#workspace can shrink inside the flex column");
  assert.doesNotMatch(workspaceRule, /(?:^|;)\s*(?:height|flex)\s*:\s*(?:0\s+0\s+)?(?:278|360|420)px/i, "#workspace is not fixed to a magic height");
  const watchlistRule = rule("#watchlist");
  assert.match(watchlistRule, /overflow-y\s*:\s*(?:auto|scroll)/i, "#watchlist scrolls internally");
  assert.match(watchlistRule, /(?:^|;)\s*min-height\s*:\s*0/, "#watchlist is allowed to shrink");
  assert.doesNotMatch(watchlistRule, /(?:^|;)\s*(?:flex\s*:\s*0\s+0|height\s*:)\s*(?:252|360|278)px/i, "#watchlist no longer has a fixed 252/360/278 height");

  // No fixed v3 layout/chart pixel sizes anywhere in CSS layout declarations or markup attributes.
  const forbiddenPx = /\b(?:638|360|278|552|136|74)px\b/;
  const badDeclarations = [];
  for (const match of css.matchAll(/(?:^|[;{\s])(width|height|min-width|min-height|max-height|flex|flex-basis|grid-template-columns|grid-template-rows)\s*:\s*([^;}]+)/gi)) {
    if (forbiddenPx.test(match[2])) badDeclarations.push(match[0].trim());
  }
  for (const match of css.matchAll(/(?:^|})\s*([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (/(?:#shell|#workspace|#watchPane|#focusPane|#detail|#searchOverlay|#searchDialog|\.shell|\.stage)\b/.test(match[1]) && /\b(?:max-width|width)\s*:\s*[^;]*(?:638|360|278|552|136|74)px/.test(match[2])) badDeclarations.push(match[1].trim() + " { " + match[2].replace(/\s+/g, " ").trim() + " }");
  }
  assert.deepEqual(badDeclarations, [], "fixed v3 layout/chart sizes remain in CSS: " + badDeclarations.join(" | "));
  const fixedAttrs = [];
  for (const dim of ["638", "360", "278", "552", "136", "74", "344", "606", "236"]) {
    if (new RegExp("\\b(?:width|height)\\s*=\\s*[\"']" + dim + "[\"']", "i").test(htmlWithoutComments)) fixedAttrs.push(dim);
  }
  assert.deepEqual(fixedAttrs, [], "fixed v3 svg/markup dimensions remain: " + fixedAttrs.join(", "));
  assert.doesNotMatch(htmlWithoutComments, /viewBox\s*=\s*["']0 0 (?:344 74|552 136)["']/i, "no fixed chart viewBox remains");
  assert.doesNotMatch(jsCode, /\b(?:W|H|VH|rectW|rectH|layerW|layerH)\s*:\s*(?:344|552|74|136|156)\b/, "no fixed chart render constants are passed to buildChartKit");
  assert.doesNotMatch(jsCode, /\b(?:var|let|const)\s+(?:W|H|rectW|rectH|layerW|layerH)\s*=\s*(?:344|552|74|136|156)\b/, "no fixed chart module constants remain");
  assert.doesNotMatch(jsCode, /\b420\b/, "dashboard must not carry the old 420 height cap constant");
  assert.match(jsCode, /\/api\/layout\b/, "dashboard reports layout to POST /api/layout");
  assert.match(jsCode, /fetch\(\s*["']\/api\/layout["']\s*,\s*\{[^}]*method\s*:\s*["']POST["']/s, "layout report uses POST /api/layout");
  assert.match(jsCode, /desiredShapeHeight/, "layout report sends desiredShapeHeight");
  assert.match(jsCode, /ResizeObserver/, "charts re-measure via ResizeObserver");
  assert.match(jsCode, /requestAnimationFrame/, "ResizeObserver redraws are rAF-debounced");
  assert.match(jsCode, /clientWidth|getBoundingClientRect/, "chart sizing reads measured container dimensions");
});

test("v5 host/kit source contract: fork kit pin, direct descriptor.isValid without normalization, height limit defaults + settings 360...1200/step 20, user cap narrowed by screen, Defaults publishers, contentOnly fill", (t) => {
  if (!existsSync(HOST_ROOT) || !existsSync(KIT_ROOT)) {
    t.skip("host/Atoll or kit/AtollExtensionKit checkout is not part of the public extension repository; v5 host/kit source contract skipped");
    return;
  }
  const notchSize = hostFile("DynamicIsland/sizing/NotchTabSize.swift");
  const validator = hostFile("DynamicIsland/managers/Extensions/ExtensionDescriptorValidator.swift");
  const liveViews = hostFile("DynamicIsland/components/Extensions/ExtensionLiveActivityViews.swift");
  const app = hostFile("DynamicIsland/DynamicIslandApp.swift");
  const notchTests = hostFile("DynamicIslandTests/NotchSizingTests.swift");
  const defaultsSwift = hostFile("DynamicIsland/models/Constants.swift");
  const extensionsSettings = hostFile("DynamicIsland/components/Settings/ExtensionsSettings.swift");
  const pbxproj = hostFile("DynamicIsland.xcodeproj/project.pbxproj");
  const packageResolved = hostFile("DynamicIsland.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved");
  const kitNotch = kitFile("Sources/AtollExtensionKit/Models/AtollNotchExperienceDescriptor.swift");
  const kitLock = kitFile("Sources/AtollExtensionKit/Models/AtollLockScreenWidgetDescriptor.swift");
  for (const [name, text] of [
    ["NotchTabSize.swift", notchSize], ["ExtensionDescriptorValidator.swift", validator], ["ExtensionLiveActivityViews.swift", liveViews],
    ["DynamicIslandApp.swift", app], ["NotchSizingTests.swift", notchTests], ["Constants.swift", defaultsSwift],
    ["ExtensionsSettings.swift", extensionsSettings], ["project.pbxproj", pbxproj], ["Package.resolved", packageResolved],
    ["kit AtollNotchExperienceDescriptor.swift", kitNotch], ["kit AtollLockScreenWidgetDescriptor.swift", kitLock],
  ]) {
    assert.ok(text.length > 500, name + " missing/empty under host=" + HOST_ROOT + " kit=" + KIT_ROOT);
  }

  // 1) v5 dependency: host project points at the fork, pinned to the fork commit that removes hard-coded ceilings.
  assert.match(pbxproj, /XCRemoteSwiftPackageReference\s+"AtollExtensionKit"[\s\S]{0,260}?repositoryURL\s*=\s*"https:\/\/github\.com\/iuin8\/AtollExtensionKit"/, "host Xcode project must reference the iuin8 AtollExtensionKit fork");
  assert.doesNotMatch(pbxproj, /repositoryURL\s*=\s*"https:\/\/github\.com\/(?:TheBoredTeam|tibetgao)\/AtollExtensionKit/i, "AtollExtensionKit must not still point at the upstream org/repo");
  let resolvedPackage;
  try { resolvedPackage = JSON.parse(packageResolved); } catch (error) { assert.fail("Package.resolved is not valid JSON: " + error.message); }
  const kitPin = (resolvedPackage.pins || []).find((pin) => String(pin.identity || "").toLowerCase() === "atollextensionkit");
  assert.ok(kitPin, "Package.resolved must contain the atollextensionkit pin");
  assert.equal(kitPin.location, "https://github.com/iuin8/AtollExtensionKit", "Package.resolved kit location is the fork");
  assert.equal(kitPin.state?.revision, "c5958c258fab8285654d94f51e1e59e11f826d28", "Package.resolved pins the fork's no-ceiling revision");
  assert.equal(kitPin.state?.branch, "main", "Package.resolved tracks the fork's main branch");

  // 2) v5 validator: direct kit descriptor.isValid only; the v4 normalization/420 bypass is completely gone.
  assert.match(validator, /static\s+func\s+validate\s*\(\s*_\s+descriptor:\s*AtollNotchExperienceDescriptor\s*\)\s*throws\s*\{\s*guard\s+descriptor\.isValid\s+else\s*\{\s*throw\s+ExtensionValidationError\.invalidDescriptor\(\s*"Missing mandatory fields"\s*\)/, "validator starts with a direct descriptor.isValid guard");
  assert.match(validator, /guard\s+durationHint\s*>\s*0\s*,\s*durationHint\s*<=\s*21_600\s+else/, "validator keeps the durationHint bounds");
  assert.doesNotMatch(validator, /normalized|validated|preferredHeight\s*>\s*420|preferredHeight\s*:\s*420|preferredHeight\.isFinite/, "validator must not normalize, clamp or bypass descriptor heights anymore");
  assert.doesNotMatch(validator, /\b420\b/, "the v4 420 compatibility constant is removed from the validator");

  // 3) v5 Defaults + Settings: off/760 defaults, Toggle gated under extension tabs, Slider 360...1200 step 20 with pt readout.
  assert.match(defaultsSwift, /static\s+let\s+extensionTabHeightLimitEnabled\s*=\s*Key<Bool>\(\s*"extensionTabHeightLimitEnabled"\s*,\s*default:\s*false\s*\)/, "extensionTabHeightLimitEnabled defaults to false");
  assert.match(defaultsSwift, /static\s+let\s+extensionTabHeightLimit\s*=\s*Key<Double>\(\s*"extensionTabHeightLimit"\s*,\s*default:\s*760\s*\)/, "extensionTabHeightLimit defaults to 760");
  assert.match(extensionsSettings, /@Default\(\.extensionTabHeightLimitEnabled\)\s+private\s+var\s+extensionTabHeightLimitEnabled/, "settings binds the height-limit toggle default");
  assert.match(extensionsSettings, /@Default\(\.extensionTabHeightLimit\)\s+private\s+var\s+extensionTabHeightLimit/, "settings binds the height-limit value default");
  assert.match(extensionsSettings, /Defaults\.Toggle\(\s*String\(localized:\s*"Limit extension tab height"\s*\)\s*,\s*key:\s*\.extensionTabHeightLimitEnabled\s*\)/, "settings has the Limit extension tab height Toggle");
  assert.match(extensionsSettings, /Slider\(\s*value:\s*\$extensionTabHeightLimit\s*,\s*in:\s*360\.\.\.1200\s*,\s*step:\s*20\s*\)/, "settings height Slider ranges 360...1200 step 20");
  assert.match(extensionsSettings, /Text\(\s*"Maximum tab height"\s*\)/, "settings Slider label is Maximum tab height");
  assert.match(extensionsSettings, /Text\(\s*"\\\(Int\(extensionTabHeightLimit\)\) pt"\s*\)/, "settings displays the selected height in pt");
  const toggleAt = extensionsSettings.indexOf("Limit extension tab height");
  const sliderAt = extensionsSettings.indexOf("Slider(value: $extensionTabHeightLimit");
  assert.ok(toggleAt > 0 && sliderAt > toggleAt, "Toggle precedes the Slider in settings");
  const gateAt = extensionsSettings.lastIndexOf("if extensionTabHeightLimitEnabled {", sliderAt);
  assert.ok(gateAt > toggleAt && gateAt < sliderAt, "Slider is only shown when extensionTabHeightLimitEnabled is true");
  const notchTabsGateAt = extensionsSettings.lastIndexOf("if enableExtensionNotchTabs {", toggleAt);
  assert.ok(notchTabsGateAt > 0 && notchTabsGateAt < toggleAt, "the height limit Toggle lives under the Show extension tabs gate");

  // 4) v5 NotchTabSize: no fixed content ceiling; user max narrows the screen ceiling; screen always wins.
  assert.doesNotMatch(notchSize, /extensionTabMaxPreferredHeight/, "the fixed extensionTabMaxPreferredHeight ceiling is removed");
  assert.doesNotMatch(notchSize, /let\s+availableHeight\s*=|let\s+maxHeight\s*=\s*max\(\s*minHeight\s*,\s*availableHeight\s*\)/, "the v4 screen-only clamp is replaced by the v5 effectiveMax form");
  assert.match(notchSize, /NSScreen\.screens\.map\(\\\.visibleFrame\.height\)\.min\(\)/, "height uses the shortest safe visibleFrame.height");
  assert.match(notchSize, /let\s+userMaxHeight:\s*CGFloat\?\s*=\s*Defaults\[\.extensionTabHeightLimitEnabled\]\s*\?\s*CGFloat\(Defaults\[\.extensionTabHeightLimit\]\)\s*:\s*nil/, "extensionTabPreferredHeight reads the toggle and 760/desktop slider value into an optional userMaxHeight");
  assert.match(notchSize, /extensionTabClampedPreferredHeight\([\s\S]{0,500}?userMaxHeight:\s*userMaxHeight/, "extensionTabPreferredHeight passes userMaxHeight into the clamp");
  assert.match(notchSize, /userMaxHeight:\s*CGFloat\?\s*=\s*nil/, "clamp accepts an optional userMaxHeight (nil keeps the v4 screen-only behavior)");
  assert.match(notchSize, /let\s+screenAvailable\s*=\s*screenHeight\s*-\s*notchShadowPaddingStandard\s*-\s*topInset/, "screenAvailable = screen - shadow - topInset");
  assert.match(notchSize, /let\s+effectiveMax\s*=\s*max\(\s*minHeight\s*,\s*min\(\s*screenAvailable\s*,\s*userMaxHeight\s*\?\?\s*screenAvailable\s*\)\s*\)/, "effectiveMax = max(minHeight, min(screenAvailable, userMaxHeight ?? screenAvailable))");
  assert.match(notchSize, /return\s+min\(\s*max\(\s*preferred\s*,\s*minHeight\s*\)\s*,\s*effectiveMax\s*\)/, "clamp preferred between base floor and effectiveMax");
  assert.doesNotMatch(notchSize, /let\s+extensionTabMaxPreferredHeight|min\([^\n]*\b420\b/, "no fixed 420 host ceiling remains");

  // 5) v5 app wiring: screen parameters and both height-limit Defaults publishers recompute only extension tabs.
  assert.match(app, /NSApplication\.didChangeScreenParametersNotification/, "host observes screen parameter changes");
  assert.match(app, /currentView\s*==\s*\.extensionExperience[\s\S]{0,220}updateWindowSizeForTabSwitch\(\)/, "screen changes re-run window sizing for extension tabs");
  assert.match(app, /enableMinimalisticUI[\s\S]{0,160}updateWindowSizeForTabSwitch\(\)/, "screen changes re-run window sizing for minimalistic home");
  assert.match(app, /Defaults\.publisher\(\.extensionTabHeightLimitEnabled,\s*options:\s*\[\]\)/, "host subscribes to the height-limit toggle Defaults publisher");
  assert.match(app, /Defaults\.publisher\(\.extensionTabHeightLimit,\s*options:\s*\[\]\)/, "host subscribes to the height-limit value Defaults publisher");
  const prefsStart = app.indexOf("let extensionTabHeightLimitPreferences");
  const prefsEnd = app.indexOf("extensionTabHeightLimitPreferences", app.indexOf("Publishers.MergeMany(extensionTabHeightLimitPreferences)")) + 500;
  assert.ok(prefsStart > 0 && app.includes("Publishers.MergeMany(extensionTabHeightLimitPreferences)"), "both Defaults publishers are merged");
  const prefsBlock = app.slice(prefsStart, Math.min(app.length, prefsEnd));
  assert.match(prefsBlock, /Publishers\.MergeMany\(extensionTabHeightLimitPreferences\)[\s\S]{0,420}?currentView\s*==\s*\.extensionExperience[\s\S]{0,180}?updateWindowSizeForTabSwitch\(\)/, "toggle/slider changes recompute the window only while an extension tab is current");

  // 6) v4 contentOnly fill behavior must remain intact.
  assert.match(liveViews, /if\s+tabConfiguration\.contentLayout\s*==\s*\.contentOnly/, "contentOnly has its own layout path");
  assert.match(liveViews, /fillsAvailableHeight\s*:\s*true/, "contentOnly fills available height");
  assert.match(liveViews, /fillsAvailableHeight\s*:\s*false/, "standard layout keeps fixed fallback height");
  assert.match(liveViews, /maxHeight\s*:\s*\.infinity/, "contentOnly web view stretches vertically");
  const contentStack = liveViews.slice(liveViews.indexOf("private func contentStack"), liveViews.indexOf("private func webContentView"));
  assert.match(contentStack, /if\s+fillsAvailableHeight\s*\{[\s\S]*?maxHeight\s*:\s*\.infinity/, "contentOnly branch stretches the web view instead of using preferredHeight");
  const fixedFrameInElse = /\}\s*else\s*\{[\s\S]*?\.frame\(\s*height:\s*webDescriptor\.preferredHeight\s*\)/.test(contentStack);
  assert.ok(fixedFrameInElse, "standard layout branch retains the descriptor's fixed height");

  // 7) Fork kit: notch preferredHeight is positive+finite only; lock-screen web content drops the 40..420 / 40..640 clamps.
  assert.match(kitNotch, /if\s+!preferredHeight\.isFinite\s*\|\|\s*preferredHeight\s*<=\s*0\s*\{[\s\S]{0,80}?return\s+false/, "kit notch accepts any positive finite preferredHeight");
  assert.doesNotMatch(kitNotch, /preferredHeight\s*<\s*160\s*\|\|\s*preferredHeight\s*>\s*420/, "kit notch no longer clamps preferredHeight to 160...420");
  assert.doesNotMatch(kitNotch, /preferredHeight\s*>\s*420/, "kit notch has no 420 limit");
  assert.match(kitLock, /self\.preferredHeight\s*=\s*preferredHeight\.isFinite\s*&&\s*preferredHeight\s*>\s*0\s*\?\s*preferredHeight\s*:\s*140/, "kit webContent keeps only a positive-finite fallback (140), no upper clamp");
  assert.doesNotMatch(kitLock, /preferredHeight\s*=\s*min\(\s*max\(\s*preferredHeight/, "kit webContent no longer clamps preferredHeight to 40...420");
  assert.match(kitLock, /self\.maximumContentWidth\s*=\s*width\.isFinite\s*&&\s*width\s*>\s*0\s*\?\s*width\s*:\s*nil/, "kit webContent accepts any positive finite maximumContentWidth without a 640 cap");
  assert.doesNotMatch(kitLock, /maximumContentWidth\s*=\s*max\(\s*40\s*,\s*min\(\s*width\s*,\s*640\s*\)\s*\)/, "kit webContent 40...640 width clamp is removed");

  // Host unit tests are text-checked only here; running xcodebuild is outside this extension test scope.
  assert.match(notchTests, /extensionTabClampedPreferredHeight\(\s*600\b/, "NotchSizingTests covers a 600pt request");
  assert.match(notchTests, /extensionTabClampedPreferredHeight\(\s*900\b/, "NotchSizingTests covers a 900pt request");
  assert.match(notchTests, /userMaxHeight:\s*600\b/, "NotchSizingTests covers a user-narrowed height");
  assert.match(notchTests, /userMaxHeight:\s*1400\b/, "NotchSizingTests covers screen ceiling beating a larger user limit");
  assert.match(notchTests, /Defaults\.Keys\.extensionTabHeightLimitEnabled\.defaultValue/, "NotchSizingTests checks the toggle default");
  assert.match(notchTests, /Defaults\.Keys\.extensionTabHeightLimit\.defaultValue,\s*760/, "NotchSizingTests checks the 760 default");
});

