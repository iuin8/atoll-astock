# Changelog

All notable changes to `atoll-astock` are documented here. Versions follow [Semantic Versioning](https://semver.org/).

## [3.0.0] - 2026-12-23

### Changed — Tonghuashun-inspired watchlist terminal
- **Breaking:** replaces the fixed three-index card dashboard with a 638×360 two-pane terminal: 236pt watchlist ledger + 368pt focused quote workspace; no 260pt fallback.
- Visual system moves from Obsidian Tape cards to **Obsidian Ledger**: one continuous dark surface, hairline column/row rules, 46pt rows, warm-gold selection rail, 34px focused price, 344×74 focused chart, 4×2 stats band.
- Full-screen detail redesigned to 638×360: 42px price, 552×136 intraday/K-line plot, 552×18 volume, price axis, 4×2 stats (今开/最高/最低/昨收 · 成交量/成交额/振幅/时间), crosshair tooltip.
- Tab requests `preferredHeight=420` / `webContent.preferredHeight=360`; host opens ~442pt (physical notch) or 444pt (Dynamic Island). Requires Atoll host PR #1009 plus its `extensionTabMaxPreferredHeight=420` commit.

### Added
- **Add watchlist**: header button, trailing add row, or `/` opens a full-stage search combobox; debounced/cancellable `/api/search` (Tencent smartbox), Chinese/code/pinyin queries, IME-safe, keyboard ↑↓/Enter/Esc, already-added state, 30-item cap, skeleton/empty/error-retry states.
- **Drag to reorder**: edit mode drag only from a 6-dot handle using Pointer Events + pointer capture, 4px threshold, ghost/placeholder/insertion indicator, hot-zone auto-scroll, Esc/blur/pointercancel cancels without saving; keyboard Space/Enter lift → arrows move → Space/Enter drop.
- **Delete with undo**: edit-mode remove button / Delete key; immediate optimistic delete with a single 5s undo toast (⌘Z supported); PUT failure rolls back list, focus and announcement.
- **Persistent watchlist**: `~/.atoll-astock/watchlist.json` (atomic temp+rename, 0600 file / 0700 dir, quarantine corrupt file, default three indices); `ATOLL_ASTOCK_HOME` overrides the directory.
- Pure `lib/watchlist.js`, `lib/watchlist-store.js`, `lib/search.js`; v3 `lib/state.js` keyed quotes/charts; `PUT /api/watchlist`, `GET /api/search`, `GET/PUT /api/watchlist` same-origin guard, 32KiB body limit, strict validation.
- gzip JSON responses (Vary: Accept-Encoding); quote-first refresh with background per-code chart queue capped at 3 concurrent requests, dedupe, failure backoff and 5s minute timeout.
- New docs: `docs/RESEARCH-v3.md` (first-principles research + sources), `docs/DESIGN-v3.md` (500-line spec + DOM/ARIA contract), `docs/REVIEW-v3.md`.

### Fixed
- Arbitrary A-share/ETF/index quotes and minute charts supported through dynamic watchlist codes instead of hardcoded three indices.
- Quote refresh is no longer blocked behind minute-chart fetches when many symbols are followed.
- Search timeout inversion: server upstream timeout 3500ms, client 5500ms.
- Missing quote fields remain null/`--`; absent chart key shows a neutral loading placeholder, while an empty array shows 暂无数据.
- K-line 16-slot normalisation retained; 30-item order and partial failures are covered by state/API/CDP tests.

## [2.0.0] - 2026-12-18

### Changed — 260pt high-screen redesign
- **Breaking:** removes the 168pt compromise layout and all height media queries. Requires Atoll host PR #1009 for adaptive extension windows; no legacy fallback.
- Redesigned for the real 638×260 viewport: 32px header, three 198×176 cards with 30px prices and 76px chart blocks, 22px footer.
- Full-height 638×260 detail layer: 36px price, 552×86 main chart, 552×18 volume, five time ticks, price axis, 4×2 stats, crosshair tooltip.
- Fixed full-session intraday mapping and K-line 16-slot layout; server `lib/market.js` aggregates 0–15 slots (11:30 → 7, 15:00 → 15).
- Complete keyboard/focus contract: native card buttons, dialog focus trap/restore, `1/2`, `←/→` index switching, `Esc`, live announcer.
- Full states: skeleton, trading, lunch break, closed, pre-open/holiday, empty/partial data, offline retention/retry, reduced motion.
- Requested NotchShape height is now 320pt (`webContent.preferredHeight=260`). Host window follows adaptively (standard shadow 18pt + screen bleed; ~342pt default / 344pt Dynamic Island).

### Added
- `lib/market.js` pure domain helpers with `node:test` coverage.
- `docs/DESIGN.md` (Obsidian Tape spec + acceptance checklist), `docs/REVIEW.md` independent review.
- TDD suite: market/static/server/runtime tests run by `npm test` (Chrome runtime tests skip gracefully if Chrome is unavailable).

### Fixed
- K-line candle aggregation no longer creates 18 boundary buckets; no legacy 16-slot mismatch.
- Market text is updated with `textContent`/DOM APIs only; no `innerHTML` market-data writes.

## [1.13.1] - 2026-12-18

### Fixed
- Restored the notch bottom shadow by requesting the correct NotchShape height (`tab.preferredHeight=228`) instead of 200; 168pt page fits 228 shape.
- Historical note: the 28pt shadow / 256pt window figures in the original v1.13.1 notes were incorrect. Host code uses 18pt standard shadow plus a 4pt/6pt screen adjustment; see v2.0.0's corrected geometry.

## [1.13.0] - 2026-12-18

- Initial public preview; rounded corners at 168pt page with known bottom-shadow limitation.