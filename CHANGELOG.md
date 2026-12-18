# Changelog

All notable changes to `atoll-astock` are documented here. Versions follow [Semantic Versioning](https://semver.org/).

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
