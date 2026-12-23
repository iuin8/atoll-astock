// Tencent smartbox search-response parsing and URL construction.

const MARKET_PREFIXES = new Set(["sh", "sz"]);
const ALLOWED_TYPES = new Set(["GP-A", "ZS", "ETF"]);
const MAX_RESULTS = 12;

export function smartboxUrl(query) {
  return "https://smartbox.gtimg.cn/s3/?v=2&q=" + encodeURIComponent(query) + "&t=all&c=1";
}

export function parseSmartbox(text) {
  try {
    const match = /v_hint\s*=\s*"([^"]*)"/.exec(String(text ?? ""));
    if (!match) return [];
    const decoded = match[1].replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const results = [];
    const seen = new Set();
    for (const entry of decoded.split("^")) {
      const fields = entry.split("~");
      if (fields.length < 5) continue;
      const market = fields[0].trim().toLowerCase();
      const symbol = fields[1].trim();
      // Watchlist names are capped at 24 code points; keep search results
      // addable by normalizing the label here rather than rejecting on PUT.
      const name = Array.from(fields[2].trim()).slice(0, 24).join("");
      const pinyin = fields[3].trim();
      const type = fields[4].trim();
      if (!MARKET_PREFIXES.has(market) || !/^\d{6}$/.test(symbol)) continue;
      if (!ALLOWED_TYPES.has(type) || !name) continue;
      const code = market + symbol;
      if (seen.has(code)) continue;
      seen.add(code);
      results.push({ code, name, pinyin, type, market });
      if (results.length >= MAX_RESULTS) break;
    }
    return results;
  } catch {
    return [];
  }
}
