// Fixed /data fixtures for headless acceptance tests (no live Tencent network).
import { INDICES, buildCandles, minuteLabel } from "../../lib/market.js";

// 2026-12-18 15:15:37 Asia/Shanghai (Friday).
export const UPDATED_AT = Date.UTC(2026, 11, 18, 7, 15, 37);

function minutesOfDay() {
  const result = [];
  for (let minute = 9 * 60 + 30; minute <= 11 * 60 + 30; minute += 1) result.push(minute);
  for (let minute = 13 * 60; minute <= 15 * 60; minute += 1) result.push(minute);
  return result;
}

function interpolate(anchors, index) {
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const [leftIndex, leftPrice] = anchors[i];
    const [rightIndex, rightPrice] = anchors[i + 1];
    if (index >= leftIndex && index <= rightIndex) {
      const ratio = (index - leftIndex) / (rightIndex - leftIndex);
      return Number((leftPrice + (rightPrice - leftPrice) * ratio).toFixed(2));
    }
  }
  return anchors[anchors.length - 1][1];
}

function buildSeries(anchors, seed) {
  const minutes = minutesOfDay();
  const points = [];
  let cumulative = 0;
  minutes.forEach((minute, index) => {
    const price = interpolate(anchors, index);
    cumulative += 100000 + ((index * 7919 + seed * 104729) % 90000);
    points.push({ minute, price, volume: cumulative });
  });
  return {
    minute: points.map((point) => [minuteLabel(point.minute), point.price, point.volume]),
    candles: buildCandles(points),
    points,
  };
}

const DEFINITIONS = [
  {
    code: "sh000001",
    name: "上证指数",
    label: "上证",
    price: 3619.74,
    previousClose: 3616.04,
    open: 3612.0,
    high: 3641.24,
    low: 3605.5,
    volume: 456789000,
    amount: 5678900,
    change: 3.7,
    pct: 0.1,
    quoteTime: "20261218151537",
    anchors: [[0, 3612.0], [24, 3641.24], [62, 3628.1], [100, 3605.5], [120, 3615.0], [160, 3630.0], [200, 3618.0], [241, 3619.74]],
  },
  {
    code: "sh000688",
    name: "科创50指数",
    label: "科创50",
    price: 1320.5,
    previousClose: 1340.0,
    open: 1338.0,
    high: 1345.0,
    low: 1315.2,
    volume: 123456789,
    amount: 2345678,
    change: -19.5,
    pct: -1.46,
    quoteTime: "20261218145503",
    anchors: [[0, 1338.0], [18, 1345.0], [55, 1332.0], [112, 1315.2], [130, 1322.0], [170, 1328.5], [210, 1324.0], [241, 1320.5]],
  },
  {
    code: "sz399006",
    name: "创业板指数",
    label: "创业板",
    price: 2456.78,
    previousClose: 2456.78,
    open: 2450.0,
    high: 2470.0,
    low: 2440.0,
    volume: 198765432,
    amount: 3456789,
    change: 0,
    pct: 0,
    quoteTime: "20261218150000",
    anchors: [[0, 2450.0], [22, 2470.0], [70, 2458.0], [118, 2440.0], [150, 2460.0], [200, 2452.0], [241, 2456.78]],
  },
];

function amplitudeOf(definition) {
  return Number((((definition.high - definition.low) / definition.previousClose) * 100).toFixed(2));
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

function quoteTimeText(value) {
  const text = String(value || "");
  return text.length >= 14 ? text.slice(8, 10) + ":" + text.slice(10, 12) + ":" + text.slice(12, 14) : "--";
}

function makeQuote(definition) {
  return {
    code: definition.code,
    name: definition.name,
    label: definition.label,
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
}

export function makeFixture(overrides = {}) {
  const quotes = [];
  const candles = [];
  const minute = [];
  DEFINITIONS.forEach((definition, index) => {
    const series = buildSeries(definition.anchors, index + 1);
    quotes.push(makeQuote(definition));
    candles.push(series.candles);
    minute.push(series.minute);
  });
  return { phase: "已收盘", updatedAt: UPDATED_AT, lastSuccessAt: UPDATED_AT, online: true, lastError: null, quotes, candles, minute, ...overrides };
}

export function emptyFixture(phase = "未开盘") {
  return { phase, updatedAt: 0, lastSuccessAt: 0, online: true, lastError: null, quotes: [], candles: [], minute: [] };
}

function directionOfPct(pct) {
  if (pct > 0) return { name: "up", word: "上涨", color: "rgb(255, 101, 106)" };
  if (pct < 0) return { name: "down", word: "下跌", color: "rgb(59, 212, 131)" };
  return { name: "flat", word: "平盘", color: "rgb(166, 178, 195)" };
}

export const EXPECTED = DEFINITIONS.map((definition, definitionIndex) => {
  const series = buildSeries(definition.anchors, definitionIndex + 1);
  const direction = directionOfPct(definition.pct);
  const sign = definition.change > 0 ? "+" : "";
  const pctSign = definition.pct > 0 ? "+" : "";
  const symbol = definition.change > 0 ? "▲" : definition.change < 0 ? "▼" : "—";
  const points = series.points;
  const half = Math.max(Math.abs(definition.high - definition.previousClose), Math.abs(definition.low - definition.previousClose), definition.previousClose * 0.005) * 1.08;
  return {
    code: definition.code,
    label: definition.label,
    name: definition.name,
    exchangeCode: (definition.code.startsWith("sh") ? "SH" : "SZ") + " · " + definition.code.slice(2),
    price: definition.price,
    priceText: definition.price.toFixed(2),
    previousClose: definition.previousClose,
    previousCloseText: definition.previousClose.toFixed(2),
    openText: definition.open.toFixed(2),
    highText: definition.high.toFixed(2),
    lowText: definition.low.toFixed(2),
    changeText: sign + definition.change.toFixed(2),
    pctText: pctSign + definition.pct.toFixed(2) + "%",
    deltaText: symbol + " " + sign + definition.change.toFixed(2),
    symbol,
    direction: direction.name,
    directionWord: direction.word,
    color: direction.color,
    volume: definition.volume,
    amount: definition.amount,
    amplitude: amplitudeOf(definition).toFixed(2),
    amplitudeText: amplitudeOf(definition).toFixed(2) + "%",
    timeText: quoteTimeText(definition.quoteTime),
    volumeText: fmtVolume(definition.volume).replace(/\s+/g, ""),
    amountText: fmtAmount(definition.amount).replace(/\s+/g, ""),
    stats: [
      definition.open.toFixed(2),
      definition.previousClose.toFixed(2),
      definition.high.toFixed(2),
      definition.low.toFixed(2),
      fmtVolume(definition.volume).replace(/\s+/g, ""),
      fmtAmount(definition.amount).replace(/\s+/g, ""),
      amplitudeOf(definition).toFixed(2) + "%",
      quoteTimeText(definition.quoteTime),
    ],
    minute: points.map((point) => [minuteLabel(point.minute), point.price, point.volume]),
    candles: series.candles,
    half,
    axisTicks: [
      (definition.previousClose + half).toFixed(2),
      definition.previousClose.toFixed(2),
      (definition.previousClose - half).toFixed(2),
    ],
  };
});

export const EXPECTED_BY_CODE = Object.fromEntries(EXPECTED.map((item) => [item.code, item]));

// Crosshair preview at ratio 0.2 over the 552px plot: t = 0.2 * 240 = 48 -> 10:18.
export const CROSSHAIR_20 = (() => {
  const item = EXPECTED_BY_CODE.sh000001;
  const point = item.minute[48];
  const price = point[1];
  const pct = ((price - item.previousClose) / item.previousClose) * 100;
  return { ratio: 0.2, time: "10:18", priceText: price.toFixed(2), pct, pctText: (pct > 0 ? "+" : "") + pct.toFixed(2) + "%", plotX: 14 + 0.2 * 552 };
})();

export const QUERY = {
  line: "?preview=1&mode=line",
  candle: "?preview=1&mode=candle",
  detailSh: "?preview=1&detail=sh000001&crosshair=0.2",
  detailSz: "?preview=1&detail=sz399006",
  combined: "?preview=1&mode=candle&scale=fit&detail=sh000688&crosshair=0.5",
};

export { INDICES };
