# Changelog

All notable changes to `atoll-astock` are documented here. Versions follow [Semantic Versioning](https://semver.org/).

## [4.0.1] - 2026-12-28

### Changed — host fork + kit fork, no compatibility bypass
- **Removed the v4 host workaround.** No more height-normalized descriptor copy. `ExtensionDescriptorValidator` calls `AtollExtensionKit`'s `isValid` directly; height validity comes from the kit itself.
- **Forked kit:** `iuin8/AtollExtensionKit` main `c5958c2` removes the hardcoded 160–420 tab height range (any positive finite `preferredHeight` is valid) and the 40–420 / 640 clamps in `AtollWidgetWebContentDescriptor.init`. Kit tests: 9/9 pass, including new `NotchAdaptiveHeightTests`.
- **User-controlled max height:** Atoll fork Settings → Extensions → `Limit extension tab height` (default off), with `Maximum tab height` slider 360–1200pt step 20 (default 760pt) when on. Effective cap = `min(screen safe area, user limit)`, never below the base height; both toggle and slider resize the currently open extension tab live. Host defaults keys `extensionTabHeightLimitEnabled` / `extensionTabHeightLimit`.
- **Our fork installed locally, official archived:** `/Applications/Atoll.app` is now the signed fork (Apple Development, Team `WF6KJR6KXT`), built from `/tmp/Atoll-Prod-V5` with kit pin `c5958c2`; official Developer ID app and old `Atoll-Fix.app` are in `~/.Trash/atoll-official-backup-20261228-130837/`. Fork TCC permissions reset; optional Downloads/Bluetooth/Apple Music prompts were denied; Accessibility must be re-granted for features that need it, not for the A-share tab.
- **Real-device v5:** 6 rows, limit off → 690×552; limit on at default 760 → 552; slider 460 → 690×482; live slider 600 → 552, 400 → 422, 760 → 552; toggle off → 552. Settings screenshots: `docs/live-v5-settings-off.png`, `docs/live-v5-settings-on.png`, `docs/live-v5-limited-460.png`. Record: `docs/LIVE-VALIDATION-v5.md`.
- **Fork PR note:** host/Atoll PR branch `fix/extension-web-content-rounded-corners` now resolves `AtollExtensionKit` from `iuin8/AtollExtensionKit`; upstream PR #1009 therefore depends on the fork unless the dependency is retargeted.
- **Extension tests:** host-source contract updated for v5 (fork pin, direct `isValid`, no normalized copy, user limit). No extension runtime code changed in 4.0.1.

## [4.0.0] - 2026-12-25

### Changed — Adaptive container
- **Breaking:** removes the fixed 638×360 page and the 420pt extension ceiling. The host now clamps an extension tab only to the shortest screen's safe height (`visibleFrame.height − 18 shadow − topInset`); `extensionTabMaxPreferredHeight` is deleted. `contentOnly` WKWebView content fills the height the host actually allocates instead of being fixed to `webContent.preferredHeight`; screen/Dock changes recompute the window.
- **Host validation:** `ExtensionDescriptorValidator` accepts tab `preferredHeight > 420` by validating a copy normalized to 420 through `AtollExtensionKit` (title, sections, webContent, icon, footnote, appearance, durationHint rules all remain enforced), then keeps the original descriptor. Upstream kit pin is unchanged; this host policy override is explicitly documented.
- **Content-driven height:** the page computes `desiredShapeHeight = 460 + max(0, 26 + clamp(n+1,5,12)×46 + 38 − 316)` from the watchlist count and POSTs it to new `POST /api/layout`; the backend throttles (120ms, single-flight, latest-wins pending) `atoll.updateNotchExperience` calls and retries the latest value after 3s on failure. `INITIAL_SHAPE_HEIGHT = 420` is only first-frame bootstrap, not a cap.
- **Fluid UI:** root fills the real viewport (`100dvh`), topbar/footer auto, workspace grid `clamp(200px,37%,280px) minmax(0,1fr)` with `min-height:0`, internal list scroll, right focus chart flexes; detail dialog, search overlay and crosshair reflow at any viewport. Charts measure containers at render/ResizeObserver+rAF (no fixed 344×74/552×136 viewBox), volume bin count and candle width scale with width.
- **Responsive details:** narrow right panes (<364px) switch stats/skeleton to a 4-column × 2-row vertical-label grid (still 48px tall; label 9px explicit exception, value 10px); viewports ≤290px hide non-essential legends and tighten chrome so the chart stays visible; widths <600px use a two-row detail header and compact price; detail time axis ticks anchor to their own container (`position: relative`) with regression coverage.
- **Real-device v4:** 8 watchlist rows → shape 622 → CGWindow 690×644 (previously 442 max); deleting one row → 690×598; searching and adding it back → 690×644; LaunchAgent restart restores 644; live detail fills 638×562 page. Full record in `docs/LIVE-VALIDATION-v4.md`.
- **Tests:** **147 / 147 pass, 0 fail, 0 skip** in the local workspace (host checkout present; public clones skip the 1 host-source-contract case). `runtime-v4.test.mjs` adds 9 tests: multi-viewport matrix (incl. compact 520–600×300 and 520/638×280), low-height internal scroll, content-driven reports 460..760 + delete/undo, fluid detail + axis containment + short viewport price-axis containment, low/wide search, cross-viewport keyboard+mouse reorder, report failure 3s retry and next-count-change recovery (the stale-retry-timer cleanup is a source fix verified independently by the reviewer, not a dedicated repository assertion); `/api/layout` + dynamic `updateNotchExperience` stub coverage (single-flight/pending coalescing/3s failure retry/pre-present/duplicate suppression). 120ms spacing is a source-contract assertion, not a timing test; socket reconnect reset is code-inspected only. Host source invariants and static fluid contracts are included (host test skips on public clones without `host/Atoll`).
- **Docs/previews:** new `docs/DESIGN-v4.md`, `docs/LIVE-VALIDATION-v4.md`, `docs/REVIEW-v4.md`, `docs/live-v4-*.png`; `preview*.png` regenerated at v4 638×562 (8 rows).

### Fixed
- Detail time ticks no longer jump to the top of the chart / collide with the price axis after the grid refactor.
- Drag ghost/placeholder widths and auto-scroll hot zones follow the fluid list width/height instead of fixed 228/216/252px constants.
- Removed old fixed v3 dimensions from SVG markup and chart render constants.

### Known boundaries
- Requires Atoll host v4 changes on PR #1009 (not stock Atoll / v3 build). Upstream AtollExtensionKit still carries the ≤420 convenience validator; host policy bypass is disclosed above.
- Width remains host-notch-preference controlled; extension height is driven by row count up to 12 visible rows. Compact widths use a 4×2 vertical-label stats grid (label 9px explicit exception, value 10px) that keeps the band 48px; viewports ≤290px hide non-essential legends. 300/320 and 280 are stress floors (300-high plot ≈14px, recommended page ≥400; real host minimum page is 400). Swift NotchSizingTests compile but were not executed in this run; Dynamic Island branch not physically verified.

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