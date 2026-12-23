// Fixed v3 /data snapshots + search catalog for headless acceptance tests.
// Pure local fixtures: no live Tencent network, no real ~/.atoll-astock access.
import { DEFAULT_WATCHLIST } from "../../lib/watchlist.js";
import { buildCandles, minuteLabel, shortName } from "../../lib/market.js";

// 2026-12-18 15:15:37 Asia/Shanghai (Friday, after close).
export const UPDATED_AT = Date.UTC(2026, 11, 18, 7, 15, 37);
export const PHASE = "已收盘";
export const DEFAULT_ITEMS = DEFAULT_WATCHLIST.map((item) => ({ ...item }));

export const TYPE_LABELS = { "GP-A": "股票", ZS: "指数", ETF: "ETF" };
export const COLORS = { up: "rgb(255, 102, 107)", down: "rgb(59, 212, 131)", flat: "rgb(168, 180, 197)" };
export const WORDS = { up: "上涨", down: "下跌", flat: "平盘" };

const DEFINITIONS = [
  {
    code: "sh000001", name: "上证指数", type: "ZS", pinyin: "szzs", price: 3619.74, previousClose: 3616.04, open: 3612.00,
    high: 3641.24, low: 3605.50, volume: 456789000, amount: 5678900, change: 3.70, pct: 0.10, quoteTime: "20261218151537",
    anchors: [[0, 3612.0], [24, 3641.24], [62, 3628.1], [100, 3605.5], [120, 3615.0], [160, 3630.0], [200, 3618.0], [241, 3619.74]],
  },
  {
    code: "sh000688", name: "科创50", type: "ZS", pinyin: "kc50", price: 1320.50, previousClose: 1340.00, open: 1338.00,
    high: 1345.00, low: 1315.20, volume: 123456789, amount: 2345678, change: -19.50, pct: -1.46, quoteTime: "20261218145503",
    anchors: [[0, 1338.0], [18, 1345.0], [55, 1332.0], [112, 1315.2], [130, 1322.0], [170, 1328.5], [210, 1324.0], [241, 1320.5]],
  },
  {
    code: "sz399006", name: "创业板指", type: "ZS", pinyin: "cybz", price: 2456.78, previousClose: 2456.78, open: 2450.00,
    high: 2470.00, low: 2440.00, volume: 198765432, amount: 3456789, change: 0.00, pct: 0.00, quoteTime: "20261218150000",
    anchors: [[0, 2450.0], [22, 2470.0], [70, 2458.0], [118, 2440.0], [150, 2460.0], [200, 2452.0], [241, 2456.78]],
  },
  {
    code: "sh600519", name: "贵州茅台", type: "GP-A", pinyin: "gzmt", price: 1688.00, previousClose: 1675.66, open: 1680.00,
    high: 1695.00, low: 1670.00, volume: 423000000, amount: 62042700, change: 12.34, pct: 0.74, quoteTime: "20261218145500",
    anchors: [[0, 1680.0], [16, 1695.0], [52, 1684.0], [96, 1672.5], [122, 1670.0], [170, 1682.0], [210, 1690.0], [241, 1688.0]],
  },
  {
    code: "sz000001", name: "平安银行", type: "GP-A", pinyin: "payh", price: 10.50, previousClose: 10.70, open: 10.65,
    high: 10.72, low: 10.42, volume: 123456789, amount: 2345678, change: -0.20, pct: -1.87, quoteTime: "20261218145503",
    anchors: [[0, 10.65], [20, 10.72], [70, 10.58], [120, 10.42], [160, 10.48], [210, 10.53], [241, 10.50]],
  },
  {
    code: "sh600688", name: "中国石化", type: "GP-A", pinyin: "zgsh", price: 3.20, previousClose: 3.10, open: 3.12,
    high: 3.25, low: 3.08, volume: 500000000, amount: 1600000, change: 0.10, pct: 3.23, quoteTime: "20261218150000",
    anchors: [[0, 3.12], [20, 3.25], [80, 3.17], [130, 3.08], [190, 3.16], [241, 3.20]],
  },
  {
    code: "sz000002", name: "万科A", type: "GP-A", pinyin: "wka", price: 8.80, previousClose: 8.60, open: 8.65,
    high: 8.90, low: 8.55, volume: 234567890, amount: 3456789, change: 0.20, pct: 2.33, quoteTime: "20261218145400",
    anchors: [[0, 8.65], [30, 8.90], [90, 8.70], [140, 8.55], [200, 8.76], [241, 8.80]],
  },
  {
    code: "sh510300", name: "沪深300ETF", type: "ETF", pinyin: "hs300etf", price: 4.12, previousClose: 4.08, open: 4.09,
    high: 4.15, low: 4.06, volume: 345678901, amount: 4567890, change: 0.04, pct: 0.98, quoteTime: "20261218145500",
    anchors: [[0, 4.09], [25, 4.15], [95, 4.10], [145, 4.06], [205, 4.11], [241, 4.12]],
  },
  {
    code: "sh588000", name: "科创50ETF", type: "ETF", pinyin: "kc50etf", price: 1.05, previousClose: 1.04, open: 1.04,
    high: 1.06, low: 1.03, volume: 98765432, amount: 1234567, change: 0.01, pct: 0.96, quoteTime: "20261218145500",
    anchors: [[0, 1.04], [30, 1.06], [100, 1.045], [150, 1.03], [210, 1.048], [241, 1.05]],
  },
  {
    code: "sz000858", name: "五粮液", type: "GP-A", pinyin: "wly", price: 138.50, previousClose: 136.80, open: 137.00,
    high: 139.20, low: 136.50, volume: 23456789, amount: 3456789, change: 1.70, pct: 1.24, quoteTime: "20261218145500",
    anchors: [[0, 137.0], [28, 139.2], [88, 137.8], [136, 136.5], [200, 138.0], [241, 138.5]],
  },
  {
    code: "sh601318", name: "中国平安", type: "GP-A", pinyin: "zgpa", price: 52.30, previousClose: 53.10, open: 52.90,
    high: 53.00, low: 52.10, volume: 34567890, amount: 4567890, change: -0.80, pct: -1.51, quoteTime: "20261218145500",
    anchors: [[0, 52.9], [25, 53.0], [90, 52.6], [145, 52.1], [205, 52.4], [241, 52.3]],
  },
  {
    code: "sz300750", name: "宁德时代", type: "GP-A", pinyin: "ndsd", price: 266.00, previousClose: 260.00, open: 261.00,
    high: 268.00, low: 259.00, volume: 45678901, amount: 5678901, change: 6.00, pct: 2.31, quoteTime: "20261218145500",
    anchors: [[0, 261.0], [22, 268.0], [90, 264.0], [140, 259.0], [205, 265.0], [241, 266.0]],
  },
];

const BY_CODE = new Map(DEFINITIONS.map((definition) => [definition.code, definition]));

export function itemFor(code, overrides = {}) {
  const definition = BY_CODE.get(code);
  return {
    code,
    name: overrides.name ?? definition?.name ?? code,
    type: overrides.type ?? definition?.type ?? "GP-A",
  };
}

export const CATALOG = DEFINITIONS.map((definition) => itemFor(definition.code));

export function amplitudeOf(definition) {
  return Number((((definition.high - definition.low) / definition.previousClose) * 100).toFixed(2));
}

function defaultDefinition(code, overrides = {}) {
  const match = /^(sh|sz)(\d{6})$/.exec(code);
  const digits = match ? Number(match[2]) : 1;
  const base = Number((10 + (digits % 90) * 0.37).toFixed(2));
  const sign = digits % 3 === 0 ? -1 : 1;
  const pct = Number(((sign * (0.2 + (digits % 7) * 0.21))).toFixed(2));
  const change = Number(((base * pct) / 100).toFixed(2));
  const previousClose = Number((base - change).toFixed(2));
  return {
    code, name: overrides.name ?? code, type: overrides.type ?? "GP-A", pinyin: "",
    price: base, previousClose, open: previousClose, high: Number((Math.max(base, previousClose) * 1.01).toFixed(2)), low: Number((Math.min(base, previousClose) * 0.99).toFixed(2)),
    volume: 1000000 + (digits % 900) * 1000, amount: 2000000 + (digits % 500) * 100, change, pct, quoteTime: "20261218150000",
    anchors: [[0, previousClose], [40, base * 1.005], [100, previousClose * 0.995], [150, base], [241, base]].map(([index, price]) => [index, Number(price.toFixed(2))]),
  };
}

function definitionFor(code, overrides = {}) {
  const definition = BY_CODE.get(code);
  if (definition) return definition;
  return defaultDefinition(code, overrides);
}

export function quoteFor(code, overrides = {}) {
  const definition = definitionFor(code, overrides);
  const base = {
    code,
    name: definition.name,
    label: shortName(definition.name, definition.name),
    price: definition.price,
    previousClose: definition.previousClose,
    open: definition.open,
    high: definition.high,
    low: definition.low,
    volume: definition.volume,
    amount: definition.amount,
    amplitude: amplitudeOf(definition),
    change: definition.change,
    pct: definition.pct,
    quoteTime: definition.quoteTime,
  };
  const merged = { ...base, ...overrides };
  if (overrides.label === undefined) merged.label = shortName(merged.name ?? "", definition.name);
  return merged;
}

export function placeholderQuote(item) {
  return {
    code: item.code,
    name: item.name,
    label: shortName(item.name, item.name),
    price: null, previousClose: null, open: null, high: null, low: null,
    volume: null, amount: null, amplitude: null, change: null, pct: null, quoteTime: "",
  };
}

const MINUTES = (() => {
  const list = [];
  for (let minute = 9 * 60 + 30; minute <= 11 * 60 + 30; minute += 1) list.push(minute);
  for (let minute = 13 * 60; minute <= 15 * 60; minute += 1) list.push(minute);
  return list;
})();

function interpolate(anchors, index) {
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const [leftIndex, leftPrice] = anchors[i];
    const [rightIndex, rightPrice] = anchors[i + 1];
    if (index >= leftIndex && index <= rightIndex) {
      const ratio = (index - leftIndex) / (rightIndex - leftIndex);
      return Number((leftPrice + (rightPrice - leftPrice) * ratio).toFixed(3));
    }
  }
  return anchors[anchors.length - 1][1];
}

const SERIES_CACHE = new Map();
function seriesFor(code) {
  if (SERIES_CACHE.has(code)) return SERIES_CACHE.get(code);
  const definition = definitionFor(code);
  const seed = Number(code.slice(-3)) || 1;
  const points = [];
  let cumulative = 0;
  MINUTES.forEach((minute, index) => {
    const price = interpolate(definition.anchors, index);
    cumulative += 100000 + ((index * 7919 + seed * 104729) % 90000);
    points.push({ minute, price, volume: cumulative });
  });
  const series = {
    candles: buildCandles(points),
    minute: points.map((point) => [minuteLabel(point.minute), point.price, point.volume]),
    points,
  };
  SERIES_CACHE.set(code, series);
  return series;
}

export function chartFor(code, { updatedAt = UPDATED_AT } = {}) {
  const series = seriesFor(code);
  return {
    candles: series.candles.map((candle) => ({ ...candle })),
    minute: series.minute.map((row) => [...row]),
    updatedAt,
  };
}

export function makeSnapshot(options = {}) {
  const {
    items = DEFAULT_ITEMS,
    phase = PHASE,
    online = true,
    updatedAt = UPDATED_AT,
    lastSuccessAt = updatedAt,
    lastError = null,
    quoteOverrides = {},
    chartOverrides = {},
    missingQuotes = [],
    missingCharts = [],
    charts: chartsOverride = null,
  } = options;
  const watchlist = items.map(({ code, name, type }) => ({ code, name, type }));
  const missingQuoteSet = new Set(missingQuotes);
  const missingChartSet = new Set(missingCharts);
  const quotes = watchlist.map((item) => {
    if (missingQuoteSet.has(item.code)) return placeholderQuote(item);
    const overrides = quoteOverrides[item.code] || {};
    return quoteFor(item.code, { name: item.name, ...overrides });
  });
  let charts = {};
  if (chartsOverride) {
    for (const [code, chart] of Object.entries(chartsOverride)) charts[code] = chart;
  } else {
    for (const item of watchlist) {
      if (missingChartSet.has(item.code)) continue;
      const base = chartFor(item.code);
      const overrides = chartOverrides[item.code] || {};
      charts[item.code] = { ...base, ...overrides };
    }
  }
  return { phase, updatedAt, lastSuccessAt, online, lastError, watchlist, quotes, charts };
}

export function makeFixture(overrides = {}) {
  return makeSnapshot(overrides);
}

export function emptyFixture(phase = "未开盘") {
  return { phase, updatedAt: 0, lastSuccessAt: 0, online: true, lastError: null, watchlist: [], quotes: [], charts: {} };
}

export function makeManyItems(count = 30) {
  const items = [];
  for (let index = 0; index < count; index += 1) {
    items.push({ code: "sh" + String(605000 + index), name: "测试股票" + String(index + 1).padStart(2, "0"), type: "GP-A" });
  }
  return items;
}

function quoteTimeText(value) {
  const text = String(value || "");
  return text.length >= 14 ? text.slice(8, 10) + ":" + text.slice(10, 12) + ":" + text.slice(12, 14) : "--";
}

export function fmtVolume(value) {
  if (!Number.isFinite(value) || value <= 0) return "--";
  if (value >= 100000000) return (value / 100000000).toFixed(2) + " 亿手";
  if (value >= 10000) return (value / 10000).toFixed(2) + " 万手";
  return value.toFixed(0) + " 手";
}

export function fmtAmount(value) {
  if (!Number.isFinite(value) || value <= 0) return "--";
  if (value >= 10000) return (value / 10000).toFixed(2) + " 亿";
  return value.toFixed(0) + " 万";
}

function expectedFor(code) {
  const definition = definitionFor(code);
  const quote = quoteFor(code);
  const direction = quote.pct > 0 ? "up" : quote.pct < 0 ? "down" : "flat";
  const sign = quote.change > 0 ? "+" : "";
  const pctSign = quote.pct > 0 ? "+" : "";
  const symbol = quote.change > 0 ? "▲" : quote.change < 0 ? "▼" : "—";
  const price = quote.price;
  const amplitude = amplitudeOf(definition);
  const half = Math.max(Math.abs(definition.high - definition.previousClose), Math.abs(definition.low - definition.previousClose), definition.previousClose * 0.005) * 1.08;
  return {
    code,
    name: definition.name,
    label: shortName(definition.name, definition.name),
    type: definition.type,
    typeLabel: TYPE_LABELS[definition.type] || "股票",
    marketPrefix: code.startsWith("sh") ? "SH" : "SZ",
    digits: code.slice(2),
    codeText: (code.startsWith("sh") ? "SH" : "SZ") + " · " + code.slice(2),
    price,
    priceText: price.toFixed(2),
    previousClose: definition.previousClose,
    previousCloseText: definition.previousClose.toFixed(2),
    openText: definition.open.toFixed(2),
    highText: definition.high.toFixed(2),
    lowText: definition.low.toFixed(2),
    change: definition.change,
    pct: definition.pct,
    changeText: sign + definition.change.toFixed(2),
    pctText: pctSign + definition.pct.toFixed(2) + "%",
    deltaText: symbol + " " + sign + definition.change.toFixed(2),
    symbol,
    direction,
    directionWord: WORDS[direction],
    color: COLORS[direction],
    volume: definition.volume,
    amount: definition.amount,
    amplitude: amplitude.toFixed(2),
    amplitudeText: amplitude.toFixed(2) + "%",
    timeText: quoteTimeText(definition.quoteTime),
    timeShort: quoteTimeText(definition.quoteTime).slice(0, 5),
    volumeText: fmtVolume(definition.volume).replace(/\s+/g, ""),
    amountText: fmtAmount(definition.amount).replace(/\s+/g, ""),
    stats: [
      definition.open.toFixed(2),
      definition.previousClose.toFixed(2),
      definition.high.toFixed(2),
      definition.low.toFixed(2),
      fmtVolume(definition.volume).replace(/\s+/g, ""),
      fmtAmount(definition.amount).replace(/\s+/g, ""),
      amplitude.toFixed(2) + "%",
      quoteTimeText(definition.quoteTime),
    ],
    focusStats: [
      definition.open.toFixed(2),
      definition.high.toFixed(2),
      definition.low.toFixed(2),
      definition.previousClose.toFixed(2),
      fmtVolume(definition.volume).replace(/\s+/g, ""),
      fmtAmount(definition.amount).replace(/\s+/g, ""),
      amplitude.toFixed(2) + "%",
      quoteTimeText(definition.quoteTime).slice(0, 5),
    ],
    detailStats: [
      definition.open.toFixed(2),
      definition.high.toFixed(2),
      definition.low.toFixed(2),
      definition.previousClose.toFixed(2),
      fmtVolume(definition.volume).replace(/\s+/g, ""),
      fmtAmount(definition.amount).replace(/\s+/g, ""),
      amplitude.toFixed(2) + "%",
      quoteTimeText(definition.quoteTime),
    ],
    half,
    axisTicks: [
      (definition.previousClose + half).toFixed(2),
      definition.previousClose.toFixed(2),
      (definition.previousClose - half).toFixed(2),
    ],
  };
}

export const EXPECTED = DEFINITIONS.map((definition) => expectedFor(definition.code));
export const EXPECTED_BY_CODE = Object.fromEntries(EXPECTED.map((item) => [item.code, item]));
export function expectedForCode(code) { return EXPECTED_BY_CODE[code] || expectedFor(code); }

// ?crosshair=0.2 preview over the 552px detail plot: t = 0.2 * 240 = 48 -> 10:18.
export const CROSSHAIR_20 = (() => {
  const item = EXPECTED_BY_CODE.sh000001;
  const series = seriesFor("sh000001");
  const point = series.minute[48];
  const price = point[1];
  const pct = ((price - item.previousClose) / item.previousClose) * 100;
  return { ratio: 0.2, time: "10:18", priceText: price.toFixed(2), pct, pctText: (pct > 0 ? "+" : "") + pct.toFixed(2) + "%", plotX: 16 + 0.2 * 552 };
})();

export const QUERY = {
  line: "?preview=1&mode=line",
  candle: "?preview=1&mode=candle",
  detailSh: "?preview=1&detail=sh000001&crosshair=0.2",
  detailMoutai: "?preview=1&detail=sh600519&crosshair=0.2",
  detailSz: "?preview=1&detail=sz399006",
  combined: "?preview=1&mode=candle&detail=sh000688&crosshair=0.5",
  missingDetail: "?preview=1&detail=sh600000",
};

const SEARCH_MOUTAI = { code: "sh600519", name: "贵州茅台", pinyin: "gzmt", type: "GP-A", market: "sh" };
const SEARCH_PINGAN = { code: "sz000001", name: "平安银行", pinyin: "payh", type: "GP-A", market: "sz" };
const SEARCH_SH_INDEX = { code: "sh000001", name: "上证指数", pinyin: "szzs", type: "ZS", market: "sh" };
const SEARCH_HS300 = { code: "sh510300", name: "沪深300ETF", pinyin: "hs300etf", type: "ETF", market: "sh" };
const SEARCH_KC50ETF = { code: "sh588000", name: "科创50ETF", pinyin: "kc50etf", type: "ETF", market: "sh" };
const SEARCH_WULIANGYE = { code: "sz000858", name: "五粮液", pinyin: "wly", type: "GP-A", market: "sz" };
const SEARCH_PINGAN_INS = { code: "sh601318", name: "中国平安", pinyin: "zgpa", type: "GP-A", market: "sh" };

function fillSearchResults(results) {
  const seen = new Set();
  const unique = [];
  for (const item of results) {
    if (seen.has(item.code)) continue;
    seen.add(item.code);
    unique.push({ ...item });
  }
  return unique.slice(0, 12);
}

export function searchResultsFor(query) {
  const raw = String(query ?? "").trim();
  const key = raw.toLowerCase();
  if (!key) return [];
  if (key === "many") {
    return fillSearchResults(Array.from({ length: 14 }, (_, index) => ({
      code: "sh" + String(603000 + index),
      name: "测试股票" + String(index + 1).padStart(2, "0"),
      pinyin: "csgp" + String(index + 1).padStart(2, "0"),
      type: index % 3 === 1 ? "ETF" : index % 3 === 2 ? "ZS" : "GP-A",
      market: "sh",
    })));
  }
  const table = {
    gzmt: [SEARCH_MOUTAI],
    mt: [SEARCH_MOUTAI],
    "600519": [SEARCH_MOUTAI],
    sh600519: [SEARCH_MOUTAI],
    "贵州茅台": [SEARCH_MOUTAI],
    "茅台": [SEARCH_MOUTAI],
    "000001": [SEARCH_SH_INDEX, SEARCH_PINGAN],
    payh: [SEARCH_PINGAN],
    "平安银行": [SEARCH_PINGAN],
    "平安": [SEARCH_PINGAN, SEARCH_PINGAN_INS],
    "中国平安": [SEARCH_PINGAN_INS],
    zgpa: [SEARCH_PINGAN_INS],
    hs300: [SEARCH_HS300],
    "510300": [SEARCH_HS300],
    "沪深300": [SEARCH_HS300],
    hs300etf: [SEARCH_HS300],
    kc50etf: [SEARCH_KC50ETF],
    "588000": [SEARCH_KC50ETF],
    wly: [SEARCH_WULIANGYE],
    "五粮液": [SEARCH_WULIANGYE],
    "000858": [SEARCH_WULIANGYE],
    etf: [SEARCH_HS300, SEARCH_KC50ETF],
    "指数": [SEARCH_SH_INDEX, { code: "sh000688", name: "科创50", pinyin: "kc50", type: "ZS", market: "sh" }, { code: "sz399006", name: "创业板指", pinyin: "cybz", type: "ZS", market: "sz" }],
    zs: [SEARCH_SH_INDEX, { code: "sh000688", name: "科创50", pinyin: "kc50", type: "ZS", market: "sh" }, { code: "sz399006", name: "创业板指", pinyin: "cybz", type: "ZS", market: "sz" }],
    zzqqq: [],
    none: [],
    "不存在": [],
  };
  return fillSearchResults(table[key] || []);
}
