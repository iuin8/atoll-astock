// Pure state transitions + snapshot shaping for the local dashboard (v3).
// quotes is keyed by code; charts is keyed by code -> { candles, minute, updatedAt }.
import { emptyQuote, shortName } from "./market.js";

export function createMarketState(watchlist = []) {
  return {
    watchlist: watchlist.map(({ code, name, type }) => ({ code, name, type })),
    quotes: {},
    charts: {},
    updatedAt: 0,
    lastSuccessAt: 0,
    phase: "未开盘",
    online: false,
    lastError: "",
  };
}

export function dataSnapshot(state) {
  if (!state) throw new TypeError("dataSnapshot requires a market state");
  const watchlist = (state.watchlist || []).map(({ code, name, type }) => ({ code, name, type }));
  const quotes = watchlist.map((item) => {
    const stored = state.quotes?.[item.code];
    if (!stored) return emptyQuote(item.code, item.name, shortName(item.name, item.name));
    const quote = { ...emptyQuote(item.code, item.name), ...stored, code: item.code, name: stored.name || item.name };
    quote.label = shortName(quote.name, item.name);
    return quote;
  });
  const charts = {};
  for (const [code, chart] of Object.entries(state.charts || {})) {
    charts[code] = {
      candles: chart?.candles || [],
      minute: chart?.minute || [],
      updatedAt: chart?.updatedAt || 0,
    };
  }
  return {
    phase: state.phase,
    updatedAt: state.updatedAt,
    lastSuccessAt: state.lastSuccessAt,
    online: state.online,
    lastError: state.lastError || null,
    watchlist,
    quotes,
    charts,
  };
}

// Successful results replace a code's chart and take result.updatedAt when the
// caller supplies it; failed or absent results keep the previous chart (or an
// empty one). Codes no longer present are dropped.
export function mergeCharts(previousCharts, results, codes = []) {
  const previous = previousCharts || {};
  const byCode = new Map();
  for (const result of results || []) {
    if (result && typeof result.code === "string") byCode.set(result.code, result);
  }
  const merged = {};
  for (const entry of codes) {
    const code = typeof entry === "string" ? entry : entry?.code;
    if (!code) continue;
    const before = previous[code];
    const result = byCode.get(code);
    if (result?.ok) {
      merged[code] = {
        candles: Array.isArray(result.candles) ? result.candles : [],
        minute: Array.isArray(result.minute) ? result.minute : [],
        updatedAt: Number.isFinite(result.updatedAt) ? result.updatedAt : before?.updatedAt ?? 0,
      };
    } else if (before) {
      merged[code] = {
        candles: before.candles || [],
        minute: before.minute || [],
        updatedAt: before.updatedAt || 0,
      };
    } else {
      merged[code] = { candles: [], minute: [], updatedAt: 0 };
    }
  }
  return merged;
}

export function applyQuotesSuccess(state, quotesByCode, now, phase) {
  state.quotes = { ...(quotesByCode || {}) };
  state.updatedAt = now;
  state.lastSuccessAt = now;
  state.phase = phase;
  state.online = true;
  state.lastError = "";
}

export function markOffline(state, error) {
  state.online = false;
  state.lastError = error?.message ?? String(error);
}

// Drop quote and chart entries whose code is no longer in state.watchlist.
export function pruneStateToWatchlist(state) {
  const codes = new Set((state.watchlist || []).map((item) => item.code));
  for (const code of Object.keys(state.quotes || {})) {
    if (!codes.has(code)) delete state.quotes[code];
  }
  for (const code of Object.keys(state.charts || {})) {
    if (!codes.has(code)) delete state.charts[code];
  }
  return state;
}
