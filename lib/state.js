// Pure state transitions + snapshot shaping for the local dashboard.

export function createMarketState() {
  return {
    quotes: null,
    candles: null,
    minute: null,
    updatedAt: 0,
    lastSuccessAt: 0,
    phase: "未开盘",
    online: false,
    lastError: "",
  };
}

export function dataSnapshot(state) {
  return {
    phase: state.phase,
    updatedAt: state.updatedAt,
    lastSuccessAt: state.lastSuccessAt,
    online: state.online,
    lastError: state.lastError || null,
    quotes: state.quotes || [],
    candles: state.candles || [],
    minute: state.minute || [],
  };
}

// Keep the last good chart when one minute request fails; only a successful
// response may replace that index's candles/minute arrays.
export function mergeMinuteData(previousCandles, previousMinute, minuteData, count) {
  const prevC = previousCandles || Array.from({ length: count }, () => []);
  const prevM = previousMinute || Array.from({ length: count }, () => []);
  return {
    candles: minuteData.map((item, index) => (item.ok ? item.candles : prevC[index] || [])),
    minute: minuteData.map((item, index) => (item.ok ? item.minute : prevM[index] || [])),
  };
}

export function applyQuotesSuccess(state, quotes, now, phase) {
  state.quotes = quotes;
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
