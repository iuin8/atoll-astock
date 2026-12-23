// Watchlist validation rules shared by the HTTP API and the JSON store.

export const MAX_WATCHLIST = 30;
export const WATCHLIST_TYPES = ["GP-A", "ZS", "ETF"];
export const DEFAULT_WATCHLIST = [
  { code: "sh000001", name: "上证指数", type: "ZS" },
  { code: "sh000688", name: "科创50", type: "ZS" },
  { code: "sz399006", name: "创业板指", type: "ZS" },
];

const ALLOWED_TYPES = new Set(WATCHLIST_TYPES);
const MAX_NAME_LENGTH = 24;

// Accepts "sh600519" / " SH600519 " and returns the canonical lowercase form.
export function normalizeCode(raw) {
  if (typeof raw !== "string") return null;
  const match = /^\s*(sh|sz)(\d{6})\s*$/i.exec(raw);
  return match ? match[1].toLowerCase() + match[2] : null;
}

export function validateWatchlist(input) {
  const list = Array.isArray(input)
    ? input
    : input && typeof input === "object" && Array.isArray(input.items) ? input.items : null;
  if (!list) return { ok: false, error: "自选列表格式无效：应为数组或 { items: [...] }" };
  if (list.length > MAX_WATCHLIST) {
    return { ok: false, error: "自选列表最多 " + MAX_WATCHLIST + " 只，当前 " + list.length + " 只" };
  }

  const items = [];
  const seen = new Set();
  for (let index = 0; index < list.length; index += 1) {
    const raw = list[index];
    const position = "第 " + (index + 1) + " 项";
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, error: position + "格式无效" };
    }
    const code = normalizeCode(raw.code);
    if (!code) {
      return { ok: false, error: position + "代码无效：" + String(raw.code ?? "") + "（应为 sh/sz 加 6 位数字）" };
    }
    if (typeof raw.type !== "string" || !ALLOWED_TYPES.has(raw.type)) {
      return { ok: false, error: position + "类型无效：" + String(raw.type ?? "") + "（仅支持 GP-A、ZS、ETF）" };
    }
    if (typeof raw.name !== "string") {
      return { ok: false, error: position + "名称无效（需为 1-24 个字符）" };
    }
    const name = raw.name.trim();
    const length = Array.from(name).length;
    if (length < 1) return { ok: false, error: position + "名称不能为空" };
    if (length > MAX_NAME_LENGTH) {
      return { ok: false, error: position + "名称过长（最多 " + MAX_NAME_LENGTH + " 个字符）" };
    }
    if (seen.has(code)) return { ok: false, error: "自选列表存在重复代码：" + code };
    seen.add(code);
    items.push({ code, name, type: raw.type });
  }
  return { ok: true, items };
}
