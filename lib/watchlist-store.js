// JSON persistence for the watchlist: ~/.atoll-astock/watchlist.json by default.
import { chmodSync, closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { DEFAULT_WATCHLIST, validateWatchlist } from "./watchlist.js";

export const WATCHLIST_FILE = "watchlist.json";
export const CORRUPT_WATCHLIST_FILE = "watchlist.corrupt.json";

export function defaultWatchlistDir() {
  return process.env.ATOLL_ASTOCK_HOME || join(homedir(), ".atoll-astock");
}

function defaultItems() {
  return DEFAULT_WATCHLIST.map((item) => ({ ...item }));
}

// Never overwrite an earlier corrupt backup: first use watchlist.corrupt.json,
// then watchlist.corrupt-2.json, -3.json, ... for subsequent recoveries.
function nextCorruptBackupPath(dir) {
  const first = join(dir, CORRUPT_WATCHLIST_FILE);
  if (!existsSync(first)) return first;
  const stem = CORRUPT_WATCHLIST_FILE.replace(/\.json$/, "");
  for (let index = 2; ; index += 1) {
    const candidate = join(dir, stem + "-" + index + ".json");
    if (!existsSync(candidate)) return candidate;
  }
}

function recover(dir, file) {
  const backup = nextCorruptBackupPath(dir);
  try {
    renameSync(file, backup);
  } catch {
    try {
      copyFileSync(file, backup);
      unlinkSync(file);
    } catch {}
  }
  return { items: defaultItems(), source: "recovered" };
}

export function loadWatchlist(dir = defaultWatchlistDir()) {
  const file = join(dir, WATCHLIST_FILE);
  let raw;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { items: defaultItems(), source: "default" };
    return recover(dir, file);
  }
  try {
    const checked = validateWatchlist(JSON.parse(raw));
    if (checked.ok) return { items: checked.items, source: "file" };
  } catch {}
  return recover(dir, file);
}

export function saveWatchlist(dir, items) {
  const checked = validateWatchlist(items);
  if (!checked.ok) throw new Error(checked.error);

  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);

  const target = join(dir, WATCHLIST_FILE);
  const temp = join(dir, "." + WATCHLIST_FILE + "." + process.pid + "." + Date.now() + "." + Math.random().toString(36).slice(2) + ".tmp");
  const payload = JSON.stringify({ items: checked.items }, null, 2) + "\n";
  let fd;
  try {
    fd = openSync(temp, "wx", 0o600);
    writeFileSync(fd, payload, "utf8");
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(temp, target);
  } catch (error) {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
    try { unlinkSync(temp); } catch {}
    throw error;
  }
  return checked.items;
}
