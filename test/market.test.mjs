// Pure market-domain logic tests. Zero dependencies, no network, no UI.
import test from "node:test";
import assert from "node:assert/strict";
import {
  INDICES,
  marketPhase,
  isTradingTime,
  fmtPct,
  shortName,
  directionOf,
  parseMinutePoints,
  parseQuoteMap,
  parseQuoteText,
  emptyQuote,
  buildCandles,
  minuteLabel,
} from "../lib/market.js";

const shanghai = (isoLocal) => new Date("2026-12-18T" + isoLocal + "+08:00");
const saturday = (isoLocal) => new Date("2026-12-19T" + isoLocal + "+08:00");
const sunday = (isoLocal) => new Date("2026-12-20T" + isoLocal + "+08:00");

test("INDICES: the three A-share indices keep their order, codes and labels", () => {
  assert.deepEqual(INDICES, [
    { code: "sh000001", label: "上证" },
    { code: "sh000688", label: "科创50" },
    { code: "sz399006", label: "创业板" },
  ]);
});

test("marketPhase: before open, morning session, lunch, afternoon and close boundaries (Asia/Shanghai)", () => {
  assert.equal(marketPhase(shanghai("09:14:59")), "未开盘");
  assert.equal(marketPhase(shanghai("09:15:00")), "交易中");
  assert.equal(marketPhase(shanghai("10:00:00")), "交易中");
  assert.equal(marketPhase(shanghai("11:35:00")), "交易中");
  assert.equal(marketPhase(shanghai("11:36:00")), "午间休市");
  assert.equal(marketPhase(shanghai("12:54:59")), "午间休市");
  assert.equal(marketPhase(shanghai("12:55:00")), "交易中");
  assert.equal(marketPhase(shanghai("15:05:00")), "交易中");
  assert.equal(marketPhase(shanghai("15:06:00")), "已收盘");
  assert.equal(marketPhase(shanghai("23:59:59")), "已收盘");
});

test("marketPhase: weekends are always 休市 regardless of clock time", () => {
  assert.equal(marketPhase(saturday("10:00:00")), "休市");
  assert.equal(marketPhase(saturday("00:00:00")), "休市");
  assert.equal(marketPhase(sunday("14:30:00")), "休市");
});

test("marketPhase: the same instant is classified in Shanghai time, not process-local time", () => {
  // 2026-12-18 10:00:00 +08:00 === 02:00:00 UTC === 2026-12-17 21:00:00 New York (EST).
  assert.equal(marketPhase(new Date("2026-12-18T02:00:00Z")), "交易中");
  assert.equal(marketPhase(new Date("2026-12-18T04:00:00Z")), "午间休市");
  assert.equal(marketPhase(new Date("2026-12-18T07:06:00Z")), "已收盘");
});

test("isTradingTime mirrors marketPhase === 交易中", () => {
  for (const stamp of ["08:00:00", "09:15:00", "11:36:00", "12:55:00", "15:05:00", "15:06:00"]) {
    const now = shanghai(stamp);
    assert.equal(isTradingTime(now), marketPhase(now) === "交易中", stamp);
  }
  assert.equal(isTradingTime(saturday("10:00:00")), false);
});

test("fmtPct: signed two-decimal percent, zero without plus, non-finite as --", () => {
  assert.equal(fmtPct(0.1), "+0.10%");
  assert.equal(fmtPct(1.234), "+1.23%");
  assert.equal(fmtPct(-1.46), "-1.46%");
  assert.equal(fmtPct(-0.005), "-0.01%");
  assert.equal(fmtPct(0), "0.00%");
  assert.equal(fmtPct(NaN), "--");
  assert.equal(fmtPct(undefined), "--");
  assert.equal(fmtPct(null), "--");
  assert.equal(fmtPct(Infinity), "--");
});

test("fmtPct: negative-zero and sub-cent moves display 0.00% without a minus sign or plus sign", () => {
  assert.equal(fmtPct(-0.004), "0.00%");
  assert.equal(fmtPct(-0.0049), "0.00%");
  assert.equal(fmtPct(0.004), "0.00%");
  assert.equal(fmtPct(-0), "0.00%");
  assert.equal(fmtPct(-0.006), "-0.01%");
  assert.equal(fmtPct(0.006), "+0.01%");
});

test("directionOf: up > 0, down < 0, flat at zero/missing", () => {
  assert.equal(directionOf(0.1), "up");
  assert.equal(directionOf(12), "up");
  assert.equal(directionOf(-1.46), "down");
  assert.equal(directionOf(-0.0001), "down");
  assert.equal(directionOf(0), "flat");
  assert.equal(directionOf(NaN), "flat");
});

test("shortName: strips the 指数 suffix and falls back to the label", () => {
  assert.equal(shortName("上证指数", "上证"), "上证");
  assert.equal(shortName("科创50指数", "科创50"), "科创50");
  assert.equal(shortName("创业板指数", "创业板"), "创业板");
  assert.equal(shortName("", "上证"), "上证");
  assert.equal(shortName(null, "创业板"), "创业板");
  assert.equal(shortName(undefined, undefined), "");
});

test("parseMinutePoints: parses time/price/cumulative volume rows and optional trailing fields", () => {
  const payload = {
    data: {
      sh000001: {
        data: {
          data: [
            "0930 3612.00 100000",
            "0931 3613.50 105000 1.25",
            "0932 3615.25",
            "1129 3620.00 900000",
            "1300 3618.00 950000",
            "1500 3619.74 1200000",
          ],
        },
      },
    },
  };
  assert.deepEqual(parseMinutePoints(payload, "sh000001"), [
    { minute: 570, price: 3612, volume: 100000 },
    { minute: 571, price: 3613.5, volume: 105000 },
    { minute: 572, price: 3615.25, volume: 0 },
    { minute: 689, price: 3620, volume: 900000 },
    { minute: 780, price: 3618, volume: 950000 },
    { minute: 900, price: 3619.74, volume: 1200000 },
  ]);
});

test("parseMinutePoints: bad rows are skipped without throwing or poisoning neighbours", () => {
  const rows = [
    "0930 3612.00 100000",
    "",
    "   ",
    "0930",
    "0931 abc 1000",
    "0932 0 1000",
    "0933 -5 1000",
    "ab34 3610.00 1000",
    "09cd 3610.00 1000",
    "0935 NaN 1000",
    "0936 3610.00 nope",
    "0937 Infinity 1000",
    "0938 3611.00 101000",
  ];
  const payload = { data: { sh000001: { data: { data: rows } } } };
  assert.deepEqual(parseMinutePoints(payload, "sh000001"), [
    { minute: 570, price: 3612, volume: 100000 },
    { minute: 576, price: 3610, volume: 0 },
    { minute: 578, price: 3611, volume: 101000 },
  ]);
});

test("parseMinutePoints: missing/malformed payloads yield an empty list", () => {
  assert.deepEqual(parseMinutePoints(null, "sh000001"), []);
  assert.deepEqual(parseMinutePoints(undefined, "sh000001"), []);
  assert.deepEqual(parseMinutePoints({}, "sh000001"), []);
  assert.deepEqual(parseMinutePoints({ data: {} }, "sh000001"), []);
  assert.deepEqual(parseMinutePoints({ data: { sh000001: { data: { data: "nope" } } } }, "sh000001"), []);
  assert.deepEqual(parseMinutePoints({ data: { sh000001: { data: { data: [] } } } }, "sz399006"), []);
});

test("parseMinutePoints: rejects invalid hhmm (bad length, non-digits, out-of-range hour/minute)", () => {
  const rows = [
    "0930 3612.00 100000",
    "0960 3612.00 100000", // minute 60
    "2400 3612.00 100000", // hour 24
    "2361 3612.00 100000", // minute 61
    "09301 3612.00 100000", // 5 digits
    "930 3612.00 100000", // 3 digits
    "09:30 3612.00 100000", // colon
    "09a0 3612.00 100000",
    "-930 3612.00 100000",
    " 0931 3612.00 100000", // leading space: first field is empty
    "0932\t3612.00 100000", // tab is not the space delimiter
    "0933 3612.00 100000",
  ];
  const payload = { data: { sh000001: { data: { data: rows } } } };
  assert.deepEqual(parseMinutePoints(payload, "sh000001"), [
    { minute: 570, price: 3612, volume: 100000 },
    { minute: 573, price: 3612, volume: 100000 },
  ]);
});

// Build a Tencent qt.gtimg.cn line using the real field positions consumed by parseQuoteText.
function quoteLine(code, overrides = {}) {
  const fields = Array.from({ length: 48 }, () => "");
  fields[0] = "1";
  fields[1] = code === "sh000001" ? "上证指数" : code === "sh000688" ? "科创50指数" : "创业板指数";
  fields[2] = code.slice(2);
  fields[3] = "3619.74"; // price
  fields[4] = "3616.04"; // previousClose
  fields[5] = "3612.00"; // open
  fields[30] = "20261218151537"; // quoteTime
  fields[31] = "3.70"; // change
  fields[32] = "0.10"; // pct
  fields[33] = "3641.24"; // high
  fields[34] = "3605.50"; // low
  fields[36] = "456789000"; // volume
  fields[37] = "5678900"; // amount
  fields[43] = "0.99"; // amplitude
  for (const [index, value] of Object.entries(overrides)) fields[Number(index)] = value;
  return 'v_' + code + '="' + fields.join("~") + '";';
}

test("parseQuoteText: parses normal Tencent lines into all quote fields in INDICES order with labels", () => {
  const text = [
    "garbage line that is not a quote",
    quoteLine("sz399006", { 1: "创业板指数", 3: "2456.78", 4: "2456.78", 31: "0.00", 32: "0.00", 30: "20261218150000", 36: "198765432", 37: "3456789", 43: "1.22" }),
    quoteLine("sh000001"),
    quoteLine("sh000688", { 1: "科创50指数", 3: "1320.50", 4: "1340.00", 5: "1338.00", 31: "-19.50", 32: "-1.46", 33: "1345.00", 34: "1315.20", 36: "123456789", 37: "2345678", 43: "2.22", 30: "20261218145503" }),
  ].join("\n");
  const quotes = parseQuoteText(text);
  assert.equal(quotes.length, 3);
  assert.deepEqual(quotes.map((q) => q.code), ["sh000001", "sh000688", "sz399006"]);
  assert.deepEqual(quotes.map((q) => q.label), ["上证", "科创50", "创业板"]);
  assert.deepEqual(quotes[0], {
    code: "sh000001", name: "上证指数", label: "上证", price: 3619.74, previousClose: 3616.04, open: 3612,
    high: 3641.24, low: 3605.5, volume: 456789000, amount: 5678900, amplitude: 0.99, change: 3.7, pct: 0.1,
    quoteTime: "20261218151537",
  });
  assert.equal(quotes[1].price, 1320.5);
  assert.equal(quotes[1].previousClose, 1340);
  assert.equal(quotes[1].pct, -1.46);
  assert.equal(quotes[1].change, -19.5);
  assert.equal(quotes[1].high, 1345);
  assert.equal(quotes[1].low, 1315.2);
  assert.equal(quotes[1].volume, 123456789);
  assert.equal(quotes[1].amount, 2345678);
  assert.equal(quotes[1].amplitude, 2.22);
  assert.equal(quotes[1].quoteTime, "20261218145503");
  assert.equal(quotes[2].price, 2456.78);
  assert.equal(quotes[2].change, 0);
  assert.equal(quotes[2].pct, 0);
});

test("parseQuoteText: missing/blank/invalid fields stay NaN (JSON null), never fabricated prevClose or flat 0.00%", () => {
  const text = [
    quoteLine("sh000001", { 3: "", 4: "", 5: "", 30: "", 31: "", 32: "", 33: "", 34: "", 36: "", 37: "", 43: "" }),
    quoteLine("sh000688", { 3: "0.00", 4: "abc", 5: "abc", 31: "", 32: "", 43: "NaN", 30: "bad-time" }),
  ].join("\n");
  const quotes = parseQuoteText(text);
  const missing = quotes[0];
  assert.equal(missing.code, "sh000001");
  assert.equal(missing.label, "上证");
  assert.equal(missing.name, "上证指数");
  for (const key of ["price", "previousClose", "open", "high", "low", "volume", "amount", "amplitude", "change", "pct"]) {
    assert.ok(Number.isNaN(missing[key]), key + " must be NaN, got " + missing[key]);
  }
  assert.equal(missing.quoteTime, "");
  const serialized = JSON.parse(JSON.stringify(missing));
  for (const key of ["price", "previousClose", "open", "high", "low", "volume", "amount", "amplitude", "change", "pct"]) {
    assert.equal(serialized[key], null, key + " must serialize as JSON null (not 0 or prevClose)");
  }
  // price 0/negative is invalid; blank pct stays NaN; bad quoteTime is preserved raw here and rejected by the UI formatter.
  assert.ok(Number.isNaN(quotes[1].price));
  assert.ok(Number.isNaN(quotes[1].pct));
  assert.ok(Number.isNaN(quotes[1].previousClose));
  assert.ok(Number.isNaN(quotes[1].open));
  assert.ok(Number.isNaN(quotes[1].amplitude));
  assert.equal(quotes[1].quoteTime, "bad-time");
  // pct "0.00" is a real flat value, while blank pct stays missing.
  const flat = parseQuoteText(quoteLine("sz399006", { 3: "2456.78", 32: "0.00", 31: "0.00" }))[2];
  assert.equal(flat.pct, 0);
  assert.equal(flat.change, 0);
  assert.equal(parseQuoteText(quoteLine("sz399006", { 32: "" }))[2].pct, NaN);
});

test("parseQuoteText: absent index lines become fallback quotes with NaN fields and label-derived name", () => {
  const quotes = parseQuoteText(quoteLine("sh000001"));
  assert.equal(quotes.length, 3);
  assert.deepEqual(quotes.map((q) => [q.code, q.label, q.name]), [["sh000001", "上证", "上证指数"], ["sh000688", "科创50", "科创50"], ["sz399006", "创业板", "创业板"]]);
  for (const fallback of [quotes[1], quotes[2]]) {
    for (const key of ["price", "previousClose", "open", "high", "low", "volume", "amount", "amplitude", "change", "pct"]) {
      assert.ok(Number.isNaN(fallback[key]), key + " of absent quote must be NaN");
    }
    assert.equal(fallback.quoteTime, "");
    assert.deepEqual(JSON.parse(JSON.stringify(fallback)).pct, null);
  }
  for (const input of ["", null, undefined, "v_no_match=\"1~2~3\"", "not a quote"]) {
    const empty = parseQuoteText(input);
    assert.equal(empty.length, 3);
    assert.ok(empty.every((q) => Number.isNaN(q.price) && Number.isNaN(q.pct) && Number.isNaN(q.previousClose)));
  }
});

function pointsOf(rows) {
  return rows.map(([minute, price, volume]) => ({ minute, price, volume }));
}

function fullDayPoints(priceAt, volumeAt) {
  const rows = [];
  for (let minute = 570; minute <= 690; minute += 1) rows.push([minute, priceAt(minute), volumeAt(minute)]);
  for (let minute = 780; minute <= 900; minute += 1) rows.push([minute, priceAt(minute), volumeAt(minute)]);
  return pointsOf(rows);
}

test("minuteLabel: HHmm zero-padded labels used by /data minute rows", () => {
  assert.equal(minuteLabel(570), "0930");
  assert.equal(minuteLabel(780), "1300");
  assert.equal(minuteLabel(900), "1500");
  assert.equal(minuteLabel(545), "0905");
  assert.equal(minuteLabel(5), "0005");
  assert.equal(minuteLabel(0), "0000");
});

test("buildCandles: a full A-share day produces exactly 16 sorted slots (0-15) colouring 11:30 and 15:00 into the last slot", () => {
  const points = fullDayPoints(
    (minute) => 3600 + (minute % 37) * 0.3 + Math.sin(minute) * 2,
    (minute) => minute * 1000,
  );
  const candles = buildCandles(points);
  assert.equal(candles.length, 16, "18 boundary buckets must be merged into 16 fixed slots");
  assert.deepEqual(candles.map((candle) => candle.slot), Array.from({ length: 16 }, (_, i) => i));
  // 11:15-11:30 -> slot 7; 13:00-13:15 -> slot 8; 14:45-15:00 -> slot 15.
  assert.equal(candles[7].slot, 7);
  assert.equal(candles[8].slot, 8);
  assert.equal(candles[15].slot, 15);
});

test("buildCandles: every slot's OHLC and volume delta matches an independent grouping of the minute points", () => {
  const points = fullDayPoints(
    (minute) => 3600 + (minute % 37) * 0.3 + Math.sin(minute) * 2,
    (minute) => minute * 1000,
  );
  const slotOf = (minute) => minute <= 690
    ? Math.min(7, Math.max(0, Math.floor((minute - 570) / 15)))
    : 8 + Math.min(7, Math.max(0, Math.floor((minute - 780) / 15)));

  const expected = new Map();
  let previousVolume = 0;
  for (const point of points) {
    const slot = slotOf(point.minute);
    const delta = Math.max(0, point.volume - previousVolume);
    previousVolume = point.volume;
    const entry = expected.get(slot);
    if (!entry) {
      expected.set(slot, { open: point.price, close: point.price, high: point.price, low: point.price, volume: delta });
    } else {
      entry.close = point.price;
      entry.high = Math.max(entry.high, point.price);
      entry.low = Math.min(entry.low, point.price);
      entry.volume += delta;
    }
  }

  const candles = buildCandles(points);
  assert.equal(candles.length, expected.size);
  for (const candle of candles) {
    const want = expected.get(candle.slot);
    assert.ok(want, "unexpected slot " + candle.slot);
    assert.equal(candle.open, want.open, "open slot " + candle.slot);
    assert.equal(candle.close, want.close, "close slot " + candle.slot);
    assert.equal(candle.high, want.high, "high slot " + candle.slot);
    assert.equal(candle.low, want.low, "low slot " + candle.slot);
    assert.equal(candle.volume, want.volume, "volume slot " + candle.slot);
  }
});

test("buildCandles: session closing minutes 11:30 and 15:00 merge into slots 7 and 15, never 8/16/17", () => {
  const morningBoundary = buildCandles(pointsOf([
    [675, 10.0, 1000],
    [680, 10.5, 1200],
    [689, 10.2, 1500],
    [690, 10.9, 1700],
  ]));
  assert.deepEqual(morningBoundary, [
    { slot: 7, open: 10.0, close: 10.9, high: 10.9, low: 10.0, volume: 1700 },
  ]);

  const afternoonBoundary = buildCandles(pointsOf([
    [690, 19.0, 5000], // baseline cumulative volume carried across lunch
    [885, 20.0, 5000],
    [899, 19.5, 5200],
    [900, 20.4, 5300],
  ]));
  assert.equal(afternoonBoundary.length, 2, "11:30 and 15:00 must stay in their session's final slot only");
  assert.deepEqual(afternoonBoundary.find((candle) => candle.slot === 15), [
    { slot: 15, open: 20.0, close: 20.4, high: 20.4, low: 19.5, volume: 300 },
  ][0]);

  assert.deepEqual(buildCandles(pointsOf([[690, 10.0, 42]])).map((c) => c.slot), [7]);
  assert.deepEqual(buildCandles(pointsOf([[900, 20.0, 42]])).map((c) => c.slot), [15]);
  assert.deepEqual(buildCandles(pointsOf([[780, 20.0, 42]])).map((c) => c.slot), [8]);
  assert.deepEqual(buildCandles(pointsOf([[675, 20.0, 42]])).map((c) => c.slot), [7]);
});

test("buildCandles: OHLC uses first/last/max/min and volume sums non-negative cumulative deltas across lunch", () => {
  const candles = buildCandles(pointsOf([
    [570, 10.0, 100],
    [575, 12.0, 150],
    [580, 9.0, 130], // cumulative volume dropped -> delta 0, not negative
    [582, 11.0, 200],
    [584, 11.5, 220],
    [585, 20.0, 300], // slot 1 opens at 20
    [690, 22.0, 1000], // cumulative 1000 carried across lunch
    [780, 30.0, 1050], // first afternoon delta = 50
    [899, 33.0, 1200],
    [900, 34.0, 1250], // 15:00 joins slot 15 (same as 14:59)
  ]));
  assert.deepEqual(candles, [
    { slot: 0, open: 10.0, close: 11.5, high: 12.0, low: 9.0, volume: 240 },
    { slot: 1, open: 20.0, close: 20.0, high: 20.0, low: 20.0, volume: 80 },
    { slot: 7, open: 22.0, close: 22.0, high: 22.0, low: 22.0, volume: 700 },
    { slot: 8, open: 30.0, close: 30.0, high: 30.0, low: 30.0, volume: 50 },
    { slot: 15, open: 33.0, close: 34.0, high: 34.0, low: 33.0, volume: 200 },
  ]);
});

test("buildCandles: empty input yields no candles and no exceptions", () => {
  assert.deepEqual(buildCandles([]), []);
});

test("emptyQuote: every quote field exists, numerics are NaN (JSON null), label falls back to name or code", () => {
  const plain = emptyQuote("sh600519");
  assert.deepEqual(Object.keys(plain).sort(), ["amount", "amplitude", "change", "code", "high", "label", "low", "name", "open", "pct", "previousClose", "price", "quoteTime", "volume"]);
  assert.equal(plain.code, "sh600519");
  assert.equal(plain.name, "");
  assert.equal(plain.label, "sh600519");
  assert.equal(plain.quoteTime, "");
  for (const key of ["price", "previousClose", "open", "high", "low", "volume", "amount", "amplitude", "change", "pct"]) {
    assert.ok(Number.isNaN(plain[key]), key + " must be NaN");
  }
  const named = emptyQuote("sh600519", "贵州茅台", "茅台");
  assert.equal(named.name, "贵州茅台");
  assert.equal(named.label, "茅台");
  assert.equal(emptyQuote("sh600519", "贵州茅台").label, "贵州茅台");
  const serialized = JSON.parse(JSON.stringify(named));
  assert.equal(serialized.price, null);
  assert.equal(serialized.pct, null);
  assert.equal(serialized.previousClose, null);
});

test("parseQuoteMap: keys quotes by lowercase code, parses real fields, blanks stay NaN and invalid price is NaN", () => {
  const text = [
    "ignored garbage line",
    quoteLine("sh600519", { 1: "贵州茅台", 3: "1234.56", 4: "1222.22", 5: "1225.00", 30: "20261223143200", 31: "12.34", 32: "1.01", 33: "1240.00", 34: "1220.00", 36: "123456", 37: "456789", 43: "1.64" }),
    'v_SZ000001="' + Array.from({ length: 48 }, () => "").join("~") + '";',
    "",
  ].join("\n");
  const map = parseQuoteMap(text);
  assert.deepEqual(Object.keys(map), ["sh600519", "sz000001"], "uppercase market codes are normalized to lowercase keys");
  assert.deepEqual(map.sh600519, {
    code: "sh600519", name: "贵州茅台", price: 1234.56, previousClose: 1222.22, open: 1225, high: 1240, low: 1220,
    volume: 123456, amount: 456789, amplitude: 1.64, change: 12.34, pct: 1.01, quoteTime: "20261223143200",
  });
  const blank = map.sz000001;
  assert.equal(blank.code, "sz000001");
  assert.equal(blank.name, "");
  assert.equal(blank.quoteTime, "");
  for (const key of ["price", "previousClose", "open", "high", "low", "volume", "amount", "amplitude", "change", "pct"]) {
    assert.ok(Number.isNaN(blank[key]), key + " of blank fields must be NaN");
  }
  const zero = parseQuoteMap(quoteLine("sh600000", { 3: "0.00" })).sh600000;
  assert.ok(Number.isNaN(zero.price), "zero price is invalid, not a real quote");
  assert.equal(zero.previousClose, 3616.04);
  assert.ok(Number.isNaN(parseQuoteMap(quoteLine("sh600000", { 3: "-1.5" })).sh600000.price));
  const bad = parseQuoteMap(quoteLine("sh600000", { 3: "abc", 32: "abc" })).sh600000;
  assert.ok(Number.isNaN(bad.price) && Number.isNaN(bad.pct));
  for (const input of ["", null, undefined, 'v_sh600519=""', "no quotes here"]) {
    assert.deepEqual(parseQuoteMap(input), {});
  }
});

test("parseQuoteText(text, codes): accepts code strings or {code,label} entries, follows input order, fills missing with NaN rows", () => {
  const text = [
    quoteLine("sh600519", { 1: "贵州茅台", 3: "1234.56", 4: "1222.22", 5: "1225.00", 30: "20261223143200", 31: "12.34", 32: "1.01", 33: "1240.00", 34: "1220.00", 36: "123456", 37: "456789", 43: "1.64" }),
    quoteLine("sz000001", { 1: "平安银行", 3: "10.50", 4: "10.70", 31: "-0.20", 32: "-1.87" }),
    quoteLine("sh000001"),
  ].join("\n");
  const custom = parseQuoteText(text, [
    { code: "SH600519", label: "茅台" },
    "sz000001",
    { code: " sh000001 " },
    { code: "sz399006", label: "创业板" },
    "sh688981",
  ]);
  assert.deepEqual(custom.map((q) => q.code), ["sh600519", "sz000001", "sh000001", "sz399006", "sh688981"]);
  assert.deepEqual(custom.map((q) => q.label), ["茅台", "sz000001", "sh000001", "创业板", "sh688981"]);
  assert.equal(custom[0].name, "贵州茅台");
  assert.equal(custom[0].price, 1234.56);
  assert.equal(custom[0].label, "茅台", "explicit label wins over the parsed name");
  assert.equal(custom[1].name, "平安银行");
  assert.equal(custom[1].price, 10.5);
  assert.equal(custom[1].pct, -1.87);
  assert.equal(custom[2].name, "上证指数");
  assert.equal(custom[2].price, 3619.74);
  for (const missing of [custom[3], custom[4]]) {
    for (const key of ["price", "previousClose", "open", "high", "low", "volume", "amount", "amplitude", "change", "pct"]) {
      assert.ok(Number.isNaN(missing[key]), missing.code + "." + key + " must be NaN");
    }
    assert.equal(missing.quoteTime, "");
  }
  assert.equal(custom[3].name, "创业板", "missing rows derive name from the label");
  assert.equal(parseQuoteText(text, []).length, 0, "an empty code list yields no rows");
  assert.equal(parseQuoteText(text, ["sz399006"])[0].label, "sz399006");
  assert.equal(parseQuoteText(text, ["sz399006"])[0].code, "sz399006");
});
