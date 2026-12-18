// Static source contracts from docs/DESIGN.md section 7.1 + acceptance checklist.
// These are deliberately read-only checks against dashboard.html and package.json.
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
const jsCode = scriptBlocks.filter((block) => !/\btype\s*=\s*["'](?:application\/json|application\/ld\+json)["']/i.test(block.attrs)).map((block) => block.code).join("\n");

function attrRegex(name, value) {
  return new RegExp("\\b" + name + "\\s*=\\s*[\"']" + value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[\"']");
}

function hasAttr(name, value) {
  return attrRegex(name, value).test(htmlWithoutComments);
}

test("dashboard.html exists and is a self-contained zh-CN dark document", () => {
  assert.ok(html.length > 1000, "dashboard.html is missing or empty");
  assert.match(htmlWithoutComments, /<!doctype html>/i);
  assert.match(htmlWithoutComments, /<html\b[^>]*\blang\s*=\s*["']zh-CN["']/i);
  assert.match(htmlWithoutComments, /<title>\s*A股 · 实时\s*<\/title>/);
  assert.match(htmlWithoutComments + css, /color-scheme\s*[:=]\s*["']?dark/i);
});

test("no height-based media queries or legacy 168/180/200/240 compact hacks remain", () => {
  assert.ok(css.length > 0, "no <style> block found");
  const preludes = [...css.matchAll(/@media\b([^{]+)\{/gi)].map((match) => match[1].trim());
  for (const prelude of preludes) {
    assert.doesNotMatch(prelude, /height/i, "height media query is forbidden: @media " + prelude);
    assert.doesNotMatch(prelude, /\b(?:168|180|200|240)px\b/, "legacy compact height breakpoint: @media " + prelude);
  }
  assert.doesNotMatch(css, /max-height\s*:\s*(?:168|180|200|240)px/i, "legacy max-height compromise remains");
  assert.doesNotMatch(htmlWithoutComments, /@media[^{]*max-height/i);
  assert.doesNotMatch(htmlWithoutComments, /\.detail-card\b/, "old centered detail-card popup must be gone");
  assert.doesNotMatch(css, /height\s*:\s*154px\b/, "old fixed detail-chart:154px patch must be gone");
  assert.doesNotMatch(css, /height\s*:\s*74px\b/, "old compressed detail chart height:74px must be gone");
});

test("min-height is never used to force page/card/chart height (only min-height:0 is allowed)", () => {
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

test("font-size floor is 10px everywhere; tabular numerals, no legacy 6.5-9px labels, no uppercase codes", () => {
  const offenders = [];
  for (const match of css.matchAll(/font-size\s*:\s*([^;}]+)/gi)) {
    for (const size of match[1].matchAll(/(\d+(?:\.\d+)?)px/g)) {
      if (Number(size[1]) < 10) offenders.push(match[0].trim());
    }
  }
  for (const match of css.matchAll(/--fs-[\w-]+\s*:\s*([^;}]+)/gi)) {
    for (const size of match[1].matchAll(/(\d+(?:\.\d+)?)px/g)) {
      if (Number(size[1]) < 10) offenders.push(match[0].trim());
    }
  }
  assert.deepEqual(offenders, [], "font sizes below 10px: " + offenders.join(" | "));
  assert.match(css, /font-variant-numeric\s*:[^;}]*tabular-nums/i, "global tabular numerals are required");
  assert.doesNotMatch(css, /text-transform\s*:\s*uppercase/i, "never uppercase exchange codes");
});

test("no external fonts/scripts/styles/images, @import, remote url() or non-local fetch targets", () => {
  const links = htmlWithoutComments.match(/<link\b[^>]*>/gi) || [];
  for (const tag of links) {
    // Only an inline data: favicon is tolerated; no stylesheets, preloads, preconnect or remote icons.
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
  const fetchTargets = [...jsCode.matchAll(/\bfetch\s*\(\s*(["'`])([^"'`]+)\1/g)].map((match) => match[2]);
  for (const target of fetchTargets) {
    assert.match(target, /^\/(?!\/)/, "fetch must target same-origin relative paths: " + target);
    assert.match(target.split("?")[0], /^\/(?:data|viewport)$/, "only local /data and /viewport endpoints may be fetched: " + target);
  }
  assert.ok(fetchTargets.includes("/data") || jsCode.includes("/data"), "the dashboard must fetch its data from /data");
});

test("no role=tablist/aria-selected mixed semantics; mode and scale are role=group + aria-pressed", () => {
  assert.doesNotMatch(htmlWithoutComments, /\brole\s*=\s*["'](?:tablist|tab)["']/i);
  assert.doesNotMatch(htmlWithoutComments, /\baria-selected\s*=/i);
  const tags = htmlWithoutComments.match(/<[a-zA-Z][^>]*>/g) || [];
  const group = (label) => tags.find((tag) => /\brole\s*=\s*["']group["']/i.test(tag) && new RegExp("\\baria-label\\s*=\\s*[\"']" + label + "[\"']").test(tag));
  assert.ok(group("图表类型"), "missing role=group aria-label=图表类型");
  assert.ok(group("卡片时间轴"), "missing role=group aria-label=卡片时间轴");
  assert.ok(hasAttr("aria-pressed", "true") && hasAttr("aria-pressed", "false"), "segmented buttons need aria-pressed state");
  for (const selector of ["data-mode", "data-scale"]) {
    assert.match(htmlWithoutComments, new RegExp("\\b" + selector + "\\s*=\\s*[\"']"), "missing " + selector + " controls");
  }
  assert.match(htmlWithoutComments, /aria-keyshortcuts\s*=\s*["']1["']/, "mode button needs aria-keyshortcuts=1");
  assert.match(htmlWithoutComments, /aria-keyshortcuts\s*=\s*["']2["']/, "mode button needs aria-keyshortcuts=2");
});

test("key accessibility hooks and live regions are present in the markup", () => {
  for (const id of ["modeSub", "modeHint", "updated", "clock", "market", "liveAnnouncer", "detail", "detailName", "detailQuoteSummary", "detailStats"]) {
    assert.ok(hasAttr("id", id), "missing #" + id);
  }
  for (const [name, value] of [
    ["role", "dialog"], ["aria-modal", "true"], ["aria-labelledby", "detailName"], ["aria-describedby", "detailQuoteSummary"],
    ["role", "status"], ["aria-live", "polite"], ["aria-atomic", "true"],
  ]) {
    assert.ok(hasAttr(name, value), `missing ${name}="${value}"`);
  }
  // Cards are created from JS, so the dialog-popup attribute is allowed to be set programmatically.
  assert.ok(
    hasAttr("aria-haspopup", "dialog") || /setAttribute\(\s*["']aria-haspopup["']\s*,\s*["']dialog["']\s*\)/.test(jsCode),
    "missing aria-haspopup=dialog on cards",
  );
  assert.match(htmlWithoutComments, /<h1\b[^>]*>\s*A股\s*<\/h1>/, "topbar needs <h1>A股</h1>");
  assert.match(htmlWithoutComments, /<h2\b[^>]*\bid\s*=\s*["']detailName["'][^>]*>/, "detail name must be an h2#detailName");
  assert.match(htmlWithoutComments, /<dl\b[^>]*\bclass\s*=\s*["'][^"']*\bdetail-stats\b/, "stats need <dl class=\"detail-stats\">");
  assert.match(htmlWithoutComments, /<footer\b/i, "footer landmark required");
  assert.match(htmlWithoutComments, /<header\b/i, "header landmark required");
  assert.match(htmlWithoutComments, /<main\b/i, "main landmark required");
  assert.ok(hasAttr("class", "stage"), "missing .stage");
});

test("inline scripts are syntactically valid JavaScript (no execution)", () => {
  const jsBlocks = scriptBlocks.filter((block) => !/\btype\s*=\s*["'](?:application\/json|application\/ld\+json)["']/i.test(block.attrs));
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

test("scripts use text/DOM APIs rather than HTML string injection sinks for market data", () => {
  assert.ok(jsCode.length > 100);
  assert.doesNotMatch(jsCode, /\.innerHTML\s*=/, "innerHTML assignment forbidden by DESIGN §7.1");
  assert.doesNotMatch(jsCode, /\.outerHTML\s*=/);
  assert.doesNotMatch(jsCode, /\binsertAdjacentHTML\s*\(/);
  assert.doesNotMatch(jsCode, /\bdocument\.write\s*\(/);
  assert.match(jsCode, /textContent/, "dynamic text should be written with textContent");
});

test("no new npm runtime dependencies; package stays ESM with node:test on Node >= 22", () => {
  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.type, "module");
  assert.ok(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0, "runtime dependencies are not allowed");
  assert.ok(!pkg.devDependencies || Object.keys(pkg.devDependencies).length === 0, "devDependencies are not allowed");
});
