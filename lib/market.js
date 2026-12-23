// Pure market-domain helpers shared by the local server and node:test suites.

export const INDICES = [
  { code: "sh000001", label: "上证" },
  { code: "sh000688", label: "科创50" },
  { code: "sz399006", label: "创业板" },
];

const cnTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Shanghai",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function marketPhase(now = new Date()) {
  const parts = Object.fromEntries(cnTime.formatToParts(now).map((p) => [p.type, p.value]));
  if (parts.weekday === "Sat" || parts.weekday === "Sun") return "休市";
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  if (minutes < 9 * 60 + 15) return "未开盘";
  if (minutes <= 11 * 60 + 35) return "交易中";
  if (minutes < 12 * 60 + 55) return "午间休市";
  if (minutes <= 15 * 60 + 5) return "交易中";
  return "已收盘";
}

export function isTradingTime(now = new Date()) {
  return marketPhase(now) === "交易中";
}

export function fmtPct(pct) {
  if (!Number.isFinite(pct)) return "--";
  const rounded = Math.abs(pct) < 0.005 ? 0 : pct;
  return (rounded > 0 ? "+" : "") + rounded.toFixed(2) + "%";
}

export function shortName(name, fallback) {
  return (name || fallback || "").replace(/指数$/, "");
}

export function directionOf(pct) {
  return pct > 0 ? "up" : pct < 0 ? "down" : "flat";
}

export function parseMinutePoints(payload, code) {
  const rows = payload?.data?.[code]?.data?.data;
  if (!Array.isArray(rows)) return [];

  const points = [];
  for (const row of rows) {
    const fields = row.split(" ");
    if (fields.length < 2) continue;
    const hhmm = fields[0];
    if (!/^\d{4}$/.test(hhmm)) continue;
    const price = Number(fields[1]);
    const volume = Number(fields[2]);
    const hour = Number(hhmm.slice(0, 2));
    const minute = Number(hhmm.slice(2, 4));
    if (!Number.isFinite(price) || price <= 0) continue;
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) continue;
    if (hour > 23 || minute > 59) continue;
    points.push({ minute: hour * 60 + minute, price, volume: Number.isFinite(volume) ? volume : 0 });
  }
  return points;
}

// A-share trading day has exactly 16 quarter-hour slots: 0-7 morning
// (09:30..11:30) and 8-15 afternoon (13:00..15:00). The closing minute of
// each session belongs to its last slot, never to a 17th/18th boundary slot.
export function buildCandles(points, bucketMinutes = 15) {
  const slotsPerSession = Math.round(120 / bucketMinutes);
  const buckets = new Map();
  let previousVolume = 0;
  for (const point of points) {
    const volumeDelta = Math.max(0, point.volume - previousVolume);
    previousVolume = point.volume;
    const morning = point.minute <= 11 * 60 + 30;
    const sessionStart = morning ? 9 * 60 + 30 : 13 * 60;
    const rawSlot = Math.floor((point.minute - sessionStart) / bucketMinutes);
    const localSlot = Math.min(Math.max(rawSlot, 0), slotsPerSession - 1);
    const slot = morning ? localSlot : slotsPerSession + localSlot;
    const key = "s" + slot;
    const candle = buckets.get(key);
    if (!candle) {
      buckets.set(key, { slot, open: point.price, close: point.price, high: point.price, low: point.price, volume: volumeDelta });
      continue;
    }
    candle.close = point.price;
    if (point.price > candle.high) candle.high = point.price;
    if (point.price < candle.low) candle.low = point.price;
    candle.volume += volumeDelta;
  }
  return Array.from(buckets.values()).sort((a, b) => a.slot - b.slot);
}

export function minuteLabel(minute) {
  return String(Math.floor(minute / 60)).padStart(2, "0") + String(minute % 60).padStart(2, "0");
}
// Placeholder with every quote field present so missing codes serialize as NaN
// (JSON null) and the UI renders `--` instead of a fabricated flat move.
export function emptyQuote(code, name = "", label = name || code) {
  return {
    code,
    name,
    label,
    price: NaN,
    previousClose: NaN,
    open: NaN,
    high: NaN,
    low: NaN,
    volume: NaN,
    amount: NaN,
    amplitude: NaN,
    change: NaN,
    pct: NaN,
    quoteTime: "",
  };
}

// Parse Tencent's GBK-decoded qt.gtimg.cn payload into a code-keyed map. Fields
// that are missing or invalid stay NaN so the UI shows `--` instead of a
// fabricated previous-close price or a flat 0.00% move.
export function parseQuoteMap(text) {
  const quotes = {};
  for (const line of String(text || "").split("\n")) {
    const match = line.match(/v_([A-Za-z0-9]+)="([^"]*)"/);
    if (!match || !match[2].trim()) continue;
    const code = match[1].toLowerCase();
    const fields = match[2].split("~");
    // Number("") is 0: treat blank Tencent fields as missing, not flat/zero.
    const num = (value) => (value === undefined || value === null || String(value).trim() === "" ? NaN : Number(value));
    const price = num(fields[3]);
    const previousClose = num(fields[4]);
    const open = num(fields[5]);
    const change = num(fields[31]);
    const pct = num(fields[32]);
    const high = num(fields[33]);
    const low = num(fields[34]);
    const volume = num(fields[36]);
    const amount = num(fields[37]);
    const amplitude = num(fields[43]);
    quotes[code] = {
      code,
      name: fields[1] ?? "",
      price: Number.isFinite(price) && price > 0 ? price : NaN,
      previousClose: Number.isFinite(previousClose) ? previousClose : NaN,
      open: Number.isFinite(open) ? open : NaN,
      high: Number.isFinite(high) ? high : NaN,
      low: Number.isFinite(low) ? low : NaN,
      volume: Number.isFinite(volume) ? volume : NaN,
      amount: Number.isFinite(amount) ? amount : NaN,
      amplitude: Number.isFinite(amplitude) ? amplitude : NaN,
      change: Number.isFinite(change) ? change : NaN,
      pct: Number.isFinite(pct) ? pct : NaN,
      quoteTime: fields[30] || "",
    };
  }
  return quotes;
}

// codes: array of code strings or { code, label } entries; defaults to the
// legacy fixed indices. Output order follows codes, missing codes get a NaN row.
export function parseQuoteText(text, codes = INDICES) {
  const quotes = parseQuoteMap(text);
  return (codes || []).map((entry) => {
    const spec = typeof entry === "string" ? { code: entry } : entry || {};
    const code = String(spec.code || "").trim().toLowerCase();
    const label = spec.label || code;
    const quote = quotes[code];
    return quote ? { ...quote, code, label } : emptyQuote(code, label, label);
  });
}
