// Pure tests for lib/watchlist.js, lib/watchlist-store.js and lib/search.js.
// Every filesystem test uses a fresh os.tmpdir() directory; ~/.atoll-astock is never touched.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  MAX_WATCHLIST,
  WATCHLIST_TYPES,
  DEFAULT_WATCHLIST,
  normalizeCode,
  validateWatchlist,
} from "../lib/watchlist.js";
import {
  WATCHLIST_FILE,
  CORRUPT_WATCHLIST_FILE,
  defaultWatchlistDir,
  loadWatchlist,
  saveWatchlist,
} from "../lib/watchlist-store.js";
import { parseSmartbox, smartboxUrl } from "../lib/search.js";

const tempRoot = mkdtempSync(join(tmpdir(), "atoll-watchlist-test-"));
let dirCounter = 0;
function freshDir(label = "case") {
  dirCounter += 1;
  const dir = mkdtempSync(join(tempRoot, label + "-" + dirCounter + "-"));
  return dir;
}
after(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

const ITEMS = [
  { code: "sh600519", name: "贵州茅台", type: "GP-A" },
  { code: "sz000001", name: "平安银行", type: "GP-A" },
  { code: "sh000001", name: "上证指数", type: "ZS" },
];
function stockItem(index) {
  return { code: "sh" + String(600000 + index).padStart(6, "0"), name: "股票" + index, type: "GP-A" };
}

test("constants: MAX_WATCHLIST=30, allowed types, DEFAULT_WATCHLIST defaults are valid", () => {
  assert.equal(MAX_WATCHLIST, 30);
  assert.deepEqual(WATCHLIST_TYPES, ["GP-A", "ZS", "ETF"]);
  assert.deepEqual(DEFAULT_WATCHLIST, [
    { code: "sh000001", name: "上证指数", type: "ZS" },
    { code: "sh000688", name: "科创50", type: "ZS" },
    { code: "sz399006", name: "创业板指", type: "ZS" },
  ]);
  assert.deepEqual(validateWatchlist(DEFAULT_WATCHLIST), { ok: true, items: DEFAULT_WATCHLIST });
});

test("normalizeCode: accepts sh/sz + 6 digits with optional whitespace and uppercase, returns lowercase", () => {
  const valid = [
    ["sh600519", "sh600519"],
    ["sz000001", "sz000001"],
    [" SH600519 ", "sh600519"],
    ["\tsz399006\n", "sz399006"],
    ["Sh000688", "sh000688"],
    ["sZ000001", "sz000001"],
  ];
  for (const [input, expected] of valid) assert.equal(normalizeCode(input), expected, JSON.stringify(input));
  const invalid = [
    "", "   ", null, undefined, 600519, {}, [],
    "600519", "600519.SH", "sh60051", "sh6005199", "sh 600519", "sh60051a", "sh600519x",
    "hk00700", "bj430047", "sh-00001", "sz00001", "sh６００５１９",
  ];
  for (const input of invalid) assert.equal(normalizeCode(input), null, JSON.stringify(input));
});

test("validateWatchlist: accepts arrays and { items }, normalizes code/name and preserves order", () => {
  const checked = validateWatchlist(ITEMS);
  assert.deepEqual(checked, { ok: true, items: ITEMS });
  assert.notEqual(checked.items, ITEMS, "returns a fresh array");
  assert.notEqual(checked.items[0], ITEMS[0], "returns fresh item objects");
  assert.deepEqual(validateWatchlist({ items: ITEMS }), { ok: true, items: ITEMS });
  const normalized = validateWatchlist({
    items: [
      { code: " SH600519 ", name: "  贵州茅台  ", type: "GP-A", extra: "dropped" },
      { code: "SZ000001", name: "平安银行", type: "GP-A" },
    ],
  });
  assert.deepEqual(normalized, {
    ok: true,
    items: [
      { code: "sh600519", name: "贵州茅台", type: "GP-A" },
      { code: "sz000001", name: "平安银行", type: "GP-A" },
    ],
  });
  assert.deepEqual(validateWatchlist([]), { ok: true, items: [] });
  assert.deepEqual(validateWatchlist({ items: [] }), { ok: true, items: [] });
  for (const type of WATCHLIST_TYPES) {
    const result = validateWatchlist([{ code: "sh600519", name: "X", type }]);
    assert.equal(result.ok, true, type);
    assert.equal(result.items[0].type, type);
  }
});

test("validateWatchlist: rejects non-array roots, { items } of the wrong type, and non-object entries", () => {
  for (const input of [null, undefined, "items", 42, true, {}, { items: null }, { items: "sh600519" }, { items: {} }, { items: 3 }]) {
    const result = validateWatchlist(input);
    assert.equal(result.ok, false, JSON.stringify(input));
    assert.equal(typeof result.error, "string");
    assert.ok(result.error.length > 0);
    assert.equal("items" in result, false);
  }
  for (const bad of [null, undefined, "sh600519", 42, [], ["sh600519"], true, {}]) {
    const result = validateWatchlist([bad]);
    assert.equal(result.ok, false, JSON.stringify(bad));
    assert.match(result.error, /第 1 项/);
  }
});

test("validateWatchlist: rejects invalid code/type/name with position-aware errors", () => {
  const cases = [
    [{ code: "sh60051", name: "X", type: "GP-A" }, /代码/],
    [{ code: "hk00700", name: "X", type: "GP-A" }, /代码/],
    [{ code: 600519, name: "X", type: "GP-A" }, /代码/],
    [{ name: "X", type: "GP-A" }, /代码/],
    [{ code: "sh600519", name: "X", type: "GP" }, /类型/],
    [{ code: "sh600519", name: "X", type: "KJ" }, /类型/],
    [{ code: "sh600519", name: "X", type: "gp-a" }, /类型/],
    [{ code: "sh600519", name: "X", type: "FJ" }, /类型/],
    [{ code: "sh600519", name: "X" }, /类型/],
    [{ code: "sh600519", name: "X", type: 1 }, /类型/],
    [{ code: "sh600519", name: "", type: "GP-A" }, /名称/],
    [{ code: "sh600519", name: "   ", type: "GP-A" }, /名称/],
    [{ code: "sh600519", name: 123, type: "GP-A" }, /名称/],
    [{ code: "sh600519", type: "GP-A" }, /名称/],
    [{ code: "sh600519", name: "长".repeat(25), type: "GP-A" }, /名称/],
  ];
  for (const [entry, pattern] of cases) {
    const result = validateWatchlist([entry]);
    assert.equal(result.ok, false, JSON.stringify(entry));
    assert.match(result.error, pattern);
    assert.match(result.error, /第 1 项/);
  }
  const secondBad = validateWatchlist([ITEMS[0], { code: "bad", name: "X", type: "GP-A" }]);
  assert.equal(secondBad.ok, false);
  assert.match(secondBad.error, /第 2 项/);
  assert.match(secondBad.error, /代码/);
});

test("validateWatchlist: name length counts code points, trims whitespace and accepts 24/25 boundary", () => {
  const max24 = validateWatchlist([{ code: "sh600519", name: "长".repeat(24), type: "GP-A" }]);
  assert.equal(max24.ok, true);
  assert.equal(max24.items[0].name.length, 24);
  const padded = validateWatchlist([{ code: "sh600519", name: "  " + "长".repeat(24) + "  ", type: "GP-A" }]);
  assert.equal(padded.ok, true);
  assert.equal(padded.items[0].name, "长".repeat(24));
  assert.equal(validateWatchlist([{ code: "sh600519", name: "长".repeat(25), type: "GP-A" }]).ok, false);
  assert.equal(validateWatchlist([{ code: "sh600519", name: "😀".repeat(24), type: "GP-A" }]).ok, true, "emoji count as one code point each");
  assert.equal(validateWatchlist([{ code: "sh600519", name: "😀".repeat(25), type: "GP-A" }]).ok, false);
});

test("validateWatchlist: rejects duplicate normalized codes but allows the same digits on different exchanges", () => {
  const duplicate = validateWatchlist([ITEMS[0], { code: " SH600519 ", name: "重复", type: "GP-A" }]);
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.error, /重复/);
  assert.match(duplicate.error, /sh600519/);
  const sameDigits = validateWatchlist([
    { code: "sh000001", name: "上证指数", type: "ZS" },
    { code: "sz000001", name: "平安银行", type: "GP-A" },
  ]);
  assert.equal(sameDigits.ok, true);
  assert.deepEqual(sameDigits.items.map((item) => item.code), ["sh000001", "sz000001"]);
});

test("validateWatchlist: 30 items accepted, 31 rejected with a limit error, order preserved", () => {
  const thirty = Array.from({ length: 30 }, (_, index) => stockItem(index));
  const ok30 = validateWatchlist(thirty);
  assert.equal(ok30.ok, true);
  assert.equal(ok30.items.length, 30);
  assert.deepEqual(ok30.items.map((item) => item.code), thirty.map((item) => item.code));
  const thirtyOne = [...thirty, stockItem(30)];
  for (const input of [thirtyOne, { items: thirtyOne }]) {
    const result = validateWatchlist(input);
    assert.equal(result.ok, false);
    assert.match(result.error, /30/);
    assert.match(result.error, /31/);
  }
  assert.equal(validateWatchlist(Array.from({ length: 31 }, () => ({ code: "bad" }))).ok, false, "length is checked before per-item validation");
  assert.equal(validateWatchlist(Array.from({ length: 30 }, (_, index) => stockItem(index))).items[29].code, "sh600029");
});

test("loadWatchlist: a missing directory/file returns defaults with source default and creates nothing", () => {
  const dir = freshDir("default");
  const missing = join(dir, "nested");
  const loaded = loadWatchlist(missing);
  assert.deepEqual(loaded, { items: DEFAULT_WATCHLIST, source: "default" });
  assert.notEqual(loaded.items, DEFAULT_WATCHLIST);
  assert.notEqual(loaded.items[0], DEFAULT_WATCHLIST[0]);
  loaded.items[0].name = "mutated";
  assert.equal(DEFAULT_WATCHLIST[0].name, "上证指数");
  assert.equal(existsSync(missing), false, "loading defaults must not create the directory");
});

test("saveWatchlist: creates 0700 dir, writes 0600 JSON without temp leftovers, loadWatchlist reads it back", () => {
  const dir = join(freshDir("save"), "home");
  mkdirSync(dir, { recursive: true, mode: 0o755 });
  const returned = saveWatchlist(dir, ITEMS.map((item) => ({ ...item })));
  assert.deepEqual(returned, ITEMS);
  assert.equal(statSync(dir).mode & 0o777, 0o700, "existing directory is tightened to 0700");
  const file = join(dir, WATCHLIST_FILE);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(dir), [WATCHLIST_FILE], "no temporary files remain after rename");
  const raw = readFileSync(file, "utf8");
  assert.ok(raw.endsWith("\n"));
  assert.deepEqual(JSON.parse(raw), { items: ITEMS });
  assert.deepEqual(loadWatchlist(dir), { items: ITEMS, source: "file" });
  // Overwriting normalizes the input, keeps permissions and leaves no temp files.
  const changed = [{ code: "SZ000001", name: " 平安银行 ", type: "GP-A" }];
  saveWatchlist(dir, { items: changed });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { items: [{ code: "sz000001", name: "平安银行", type: "GP-A" }] });
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.deepEqual(readdirSync(dir), [WATCHLIST_FILE]);
  // An empty list is a valid persisted value.
  assert.deepEqual(saveWatchlist(dir, []), []);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { items: [] });
  assert.deepEqual(loadWatchlist(dir), { items: [], source: "file" });
});

test("saveWatchlist: invalid input throws before touching disk and leaves an existing file intact", () => {
  const dir = join(freshDir("reject"), "home");
  assert.throws(() => saveWatchlist(dir, [{ code: "bad", name: "X", type: "GP-A" }]), /代码/);
  assert.throws(() => saveWatchlist(dir, Array.from({ length: 31 }, (_, index) => stockItem(index))), /30/);
  assert.equal(existsSync(dir), false, "invalid input must not create the directory");
  saveWatchlist(dir, ITEMS);
  const file = join(dir, WATCHLIST_FILE);
  const before = readFileSync(file, "utf8");
  assert.throws(() => saveWatchlist(dir, ITEMS.concat(ITEMS[0])), /重复/);
  assert.throws(() => saveWatchlist(dir, null), /格式/);
  assert.throws(() => saveWatchlist(dir, [{ code: "sh600519", name: "X", type: "FJ" }]), /类型/);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.deepEqual(readdirSync(dir), [WATCHLIST_FILE]);
});

test("saveWatchlist: a failing rename cleans up the temp file and leaves the old target untouched", () => {
  const dir = freshDir("rename-fail");
  const target = join(dir, WATCHLIST_FILE);
  // A directory at the target path makes renameSync fail while preserving on-disk evidence.
  mkdirSync(target);
  writeFileSync(join(target, "sentinel.txt"), "keep");
  assert.throws(() => saveWatchlist(dir, ITEMS));
  assert.deepEqual(readdirSync(dir).sort(), [WATCHLIST_FILE], "temporary file must be cleaned up");
  assert.equal(readFileSync(join(target, "sentinel.txt"), "utf8"), "keep");
});

test("loadWatchlist: corrupt JSON is quarantined to watchlist.corrupt.json and defaults are returned as recovered", () => {
  const dir = freshDir("corrupt-json");
  const file = join(dir, WATCHLIST_FILE);
  const backup = join(dir, CORRUPT_WATCHLIST_FILE);
  const garbage = "{not json";
  writeFileSync(file, garbage, { mode: 0o600 });
  const loaded = loadWatchlist(dir);
  assert.deepEqual(loaded, { items: DEFAULT_WATCHLIST, source: "recovered" });
  assert.notEqual(loaded.items, DEFAULT_WATCHLIST);
  assert.equal(existsSync(file), false);
  assert.equal(readFileSync(backup, "utf8"), garbage);
  // Saving afterwards restores a healthy file while the corrupt backup stays for the user.
  saveWatchlist(dir, ITEMS);
  assert.deepEqual(loadWatchlist(dir), { items: ITEMS, source: "file" });
  assert.equal(readFileSync(backup, "utf8"), garbage);
});

test("loadWatchlist: schema-invalid files are quarantined byte-for-byte and defaulted", () => {
  const badPayloads = [
    JSON.stringify({ items: [{ code: "bad", name: "X", type: "GP-A" }] }),
    JSON.stringify({ items: [{ code: "sh600519", name: "X", type: "GP" }] }),
    JSON.stringify({ items: [ITEMS[0], ITEMS[0]] }),
    JSON.stringify({ items: Array.from({ length: 31 }, (_, index) => stockItem(index)) }),
    JSON.stringify({ symbols: ["sh600519"] }),
    JSON.stringify({ items: { code: "sh600519" } }),
    "null",
    "{}",
  ];
  for (const payload of badPayloads) {
    const dir = freshDir("corrupt-schema");
    const file = join(dir, WATCHLIST_FILE);
    writeFileSync(file, payload, { mode: 0o600 });
    const loaded = loadWatchlist(dir);
    assert.deepEqual(loaded, { items: DEFAULT_WATCHLIST, source: "recovered" }, payload.slice(0, 60));
    assert.equal(existsSync(file), false, "corrupt file is renamed away");
    assert.equal(readFileSync(join(dir, CORRUPT_WATCHLIST_FILE), "utf8"), payload, "original bytes preserved in backup");
    assert.deepEqual(readdirSync(dir), [CORRUPT_WATCHLIST_FILE]);
  }
});

test("loadWatchlist: repeated corruption never overwrites older backups (watchlist.corrupt.json, -2, -3)", () => {
  const dir = freshDir("multi-corrupt");
  const file = join(dir, WATCHLIST_FILE);
  const payloads = ["first broken", '{"items":[{"code":"bad","name":"X","type":"GP-A"}]}', "third broken"];
  for (const payload of payloads) {
    writeFileSync(file, payload, { mode: 0o600 });
    assert.deepEqual(loadWatchlist(dir), { items: DEFAULT_WATCHLIST, source: "recovered" }, payload);
  }
  assert.equal(existsSync(file), false, "every corrupt file is moved away");
  assert.equal(readFileSync(join(dir, CORRUPT_WATCHLIST_FILE), "utf8"), payloads[0], "first backup is preserved");
  assert.equal(readFileSync(join(dir, "watchlist.corrupt-2.json"), "utf8"), payloads[1], "second corruption gets its own backup");
  assert.equal(readFileSync(join(dir, "watchlist.corrupt-3.json"), "utf8"), payloads[2], "third corruption gets its own backup");
  assert.deepEqual(readdirSync(dir).sort(), [CORRUPT_WATCHLIST_FILE, "watchlist.corrupt-2.json", "watchlist.corrupt-3.json"].sort());
  // A fourth corruption continues the sequence without clobbering earlier evidence.
  writeFileSync(file, "fourth broken", { mode: 0o600 });
  assert.deepEqual(loadWatchlist(dir), { items: DEFAULT_WATCHLIST, source: "recovered" });
  assert.equal(readFileSync(join(dir, "watchlist.corrupt-4.json"), "utf8"), "fourth broken");
  assert.equal(readFileSync(join(dir, CORRUPT_WATCHLIST_FILE), "utf8"), payloads[0]);
  assert.equal(readFileSync(join(dir, "watchlist.corrupt-2.json"), "utf8"), payloads[1]);
  assert.equal(readFileSync(join(dir, "watchlist.corrupt-3.json"), "utf8"), payloads[2]);
});

test("defaultWatchlistDir: ATOLL_ASTOCK_HOME overrides ~/.atoll-astock and becomes the default store dir", () => {
  const dir = freshDir("env-home");
  saveWatchlist(dir, ITEMS);
  const previous = process.env.ATOLL_ASTOCK_HOME;
  try {
    process.env.ATOLL_ASTOCK_HOME = dir;
    assert.equal(defaultWatchlistDir(), dir);
    assert.deepEqual(loadWatchlist(), { items: ITEMS, source: "file" });
    saveWatchlist(defaultWatchlistDir(), [{ code: "sh600519", name: "贵州茅台", type: "GP-A" }]);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, WATCHLIST_FILE), "utf8")), { items: [{ code: "sh600519", name: "贵州茅台", type: "GP-A" }] });
  } finally {
    if (previous === undefined) delete process.env.ATOLL_ASTOCK_HOME;
    else process.env.ATOLL_ASTOCK_HOME = previous;
  }
  if (!process.env.ATOLL_ASTOCK_HOME) assert.equal(defaultWatchlistDir(), join(homedir(), ".atoll-astock"));
});

test("smartboxUrl: encodes the query into the Tencent smartbox endpoint", () => {
  assert.equal(smartboxUrl("gzmt"), "https://smartbox.gtimg.cn/s3/?v=2&q=gzmt&t=all&c=1");
  assert.equal(smartboxUrl("贵州茅台"), "https://smartbox.gtimg.cn/s3/?v=2&q=" + encodeURIComponent("贵州茅台") + "&t=all&c=1");
  assert.equal(smartboxUrl("a&b c"), "https://smartbox.gtimg.cn/s3/?v=2&q=a%26b%20c&t=all&c=1");
});

test("parseSmartbox: decodes \\uXXXX names, splits ^ entries and keeps sh/sz GP-A/ZS/ETF rows", () => {
  const sample = 'v_hint="sh~600519~\\u8d35\\u5dde\\u8305\\u53f0~gzmt~GP-A^sz~000001~\\u5e73\\u5b89\\u94f6\\u884c~payh~GP-A^hk~00700~x~x~GP"';
  assert.deepEqual(parseSmartbox(sample), [
    { code: "sh600519", name: "贵州茅台", pinyin: "gzmt", type: "GP-A", market: "sh" },
    { code: "sz000001", name: "平安银行", pinyin: "payh", type: "GP-A", market: "sz" },
  ]);
  assert.deepEqual(parseSmartbox('v_hint = "sz~399006~\\u521b\\u4e1a\\u677f\\u6307~cybz~ZS";'), [
    { code: "sz399006", name: "创业板指", pinyin: "cybz", type: "ZS", market: "sz" },
  ]);
});

test("parseSmartbox: filters markets, types, bad symbols and blank names; trims fields and lowercases market", () => {
  const entries = [
    "hk~00700~腾讯控股~txkg~GP-A",
    "bj~430047~诺思兰德~nss~GP-A",
    "sh~600519~贵州茅台~gzmt~GP",
    "sh~600520~某基金~mj~KJ",
    "sh~600521~某REIT~reit~FJ",
    "sh~600522~某LOF~lof~LOF",
    "sh~60052~短代码~x~GP-A",
    "sh~60052A~非数字~x~GP-A",
    "sz~000001~~payh~GP-A",
    "sh~510300~沪深300ETF~hs300~ETF",
    "sh~000001~上证指数~szzs~ZS",
    "sz~399006~创业板指~cybz~ZS",
    " sh ~ 600036 ~ 招商银行 ~ zsyh ~ GP-A ",
    "SH~600000~浦发银行~pfyh~GP-A",
    "sh~000001~上证指数重复~szzs2~ZS",
    "sz~000002~万科A~wka~GP-A~extra~fields",
    "incomplete~entry",
    "",
  ];
  const results = parseSmartbox('v_hint="' + entries.join("^") + '"');
  assert.deepEqual(results.map((item) => item.code), ["sh510300", "sh000001", "sz399006", "sh600036", "sh600000", "sz000002"]);
  assert.deepEqual(results.map((item) => item.type), ["ETF", "ZS", "ZS", "GP-A", "GP-A", "GP-A"]);
  assert.deepEqual(results[0], { code: "sh510300", name: "沪深300ETF", pinyin: "hs300", type: "ETF", market: "sh" });
  assert.deepEqual(results[3], { code: "sh600036", name: "招商银行", pinyin: "zsyh", type: "GP-A", market: "sh" });
  assert.equal(results[4].market, "sh");
  assert.equal(results[4].name, "浦发银行");
  assert.ok(!results.some((item) => /腾讯|诺思兰德|某基金|某REIT|某LOF/.test(item.name)));
});

test("parseSmartbox: dedupes by code keeping the first row and caps the list at 12 results", () => {
  const entries = ["sh~600519~贵州茅台~gzmt~GP-A", "sh~600519~重复~cf~GP-A"];
  for (let index = 0; index < 15; index += 1) {
    entries.push("sz~" + String(2000 + index).padStart(6, "0") + "~股票" + index + "~gp" + index + "~GP-A");
  }
  const results = parseSmartbox('v_hint="' + entries.join("^") + '"');
  assert.equal(results.length, 12);
  assert.equal(results[0].name, "贵州茅台", "a duplicate never overwrites the first occurrence");
  assert.deepEqual(results.map((item) => item.code), [
    "sh600519",
    ...Array.from({ length: 11 }, (_, index) => "sz" + String(2000 + index).padStart(6, "0")),
  ]);
  assert.ok(!results.some((item) => item.name === "重复"));
  assert.equal(new Set(results.map((item) => item.code)).size, 12);
  // Duplicate filtering happens before results can consume the cap.
  const dupOnly = Array.from({ length: 20 }, (_, index) => (index % 2 ? "sz" : "sh") + "~600519~duplicate~dup~GP-A");
  assert.equal(parseSmartbox('v_hint="' + dupOnly.join("^") + '"').length, 2, "sh600519 and sz600519 are distinct codes");
});

test("parseSmartbox: N/empty/missing/malformed payloads yield an empty array without throwing", () => {
  const malformed = [
    'v_hint="N"',
    'v_hint=""',
    'v_hint="^^^"',
    "garbage",
    "",
    null,
    undefined,
    12345,
    "v_hint=",
    'v_hint="sh~600519~贵州茅台~gzmt~GP-A',
    "v_hint='sh~600519~贵州茅台~gzmt~GP-A'",
  ];
  for (const input of malformed) {
    assert.deepEqual(parseSmartbox(input), [], JSON.stringify(input));
  }
  assert.deepEqual(parseSmartbox('prefix v_hint="sz~000001~平安银行~payh~GP-A"; suffix'), [
    { code: "sz000001", name: "平安银行", pinyin: "payh", type: "GP-A", market: "sz" },
  ]);
});

test("parseSmartbox: names longer than 24 code points are truncated so every result stays addable", () => {
  const longA = "超".repeat(30);
  const longB = "长".repeat(25);
  const results = parseSmartbox('v_hint="sh~600519~' + longA + '~gzmt~GP-A^sz~000001~' + longB + '~payh~GP-A"');
  assert.equal(results.length, 2);
  assert.equal(results[0].name, "超".repeat(24));
  assert.equal(results[1].name, "长".repeat(24));
  for (const result of results) {
    assert.ok(Array.from(result.name).length >= 1 && Array.from(result.name).length <= 24, "name length within 1..24 code points");
  }
  const checked = validateWatchlist(results.map((item) => ({ code: item.code, name: item.name, type: item.type })));
  assert.equal(checked.ok, true, "every parsed search result passes the watchlist validator");
  const emoji = parseSmartbox('v_hint="sh~600519~' + "😀".repeat(30) + '~gzmt~GP-A"')[0];
  assert.equal(Array.from(emoji.name).length, 24, "truncation counts code points, not UTF-16 units");
  assert.equal(emoji.name, "😀".repeat(24));
  assert.equal(validateWatchlist([{ code: emoji.code, name: emoji.name, type: emoji.type }]).ok, true);
  assert.equal(parseSmartbox('v_hint="sh~600519~' + "长".repeat(24) + '~gzmt~GP-A"')[0].name, "长".repeat(24), "24 code points are kept intact");
});

test("search results map onto valid watchlist items for the add flow", () => {
  const text = 'v_hint="sh~600519~\\u8d35\\u5dde\\u8305\\u53f0~gzmt~GP-A^sh~000001~\\u4e0a\\u8bc1\\u6307\\u6570~szzs~ZS^sh~510300~\\u6caa\\u6df1300ETF~hs300~ETF"';
  const results = parseSmartbox(text);
  assert.equal(results.length, 3);
  const checked = validateWatchlist(results.map((item) => ({ code: item.code, name: item.name, type: item.type })));
  assert.equal(checked.ok, true);
  assert.deepEqual(checked.items.map((item) => item.code), ["sh600519", "sh000001", "sh510300"]);
  assert.deepEqual(checked.items.map((item) => item.type), ["GP-A", "ZS", "ETF"]);
  assert.equal(checked.items[2].name, "沪深300ETF");
});
