# Roadmap

This is a working release plan, not a promise of dates.

## v3.0.x — 638×360 watchlist terminal (current)

- Two-pane watchlist ledger + focused quote workspace; search-add, drag/keyboard reorder, delete with undo, persisted order.
- Collect feedback on everyday watchlist use, drag ergonomics, search relevance and readability.
- Fix review findings and host regressions found in real use.

## v3.1 — Faster scanning

- Column-header sort for 涨跌幅 (manual → desc → asc → manual) with explicit mutual exclusion with manual drag order.
- Optional focused/visible chart subset or incremental `/data` to reduce 30-symbol bandwidth below the current ~65 KiB gzip response.
- Color-preview mode setting (red-up / green-up / colorblind) if requested.

## v3.2 — Distribution and onboarding

- One-command installer for the Node process and LaunchAgent.
- Troubleshooting guide for Atoll extension settings and localhost permissions.

## Later

- Watchlist groups and cloud sync (only if a real multi-device need appears).
- English/Chinese UI toggle.
- Broader automated visual regression baselines.
