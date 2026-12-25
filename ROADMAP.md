# Roadmap

This is a working release plan, not a promise of dates.

## v4.0.x — Adaptive container (current)

- Content-driven notch height, host screen-safe clamp, filling contentOnly web view, fluid multi-viewport layout and dynamic chart measurement.
- Collect feedback on window growth with larger watchlists, compact widths and taller detail charts; fix regressions found in everyday use.

## v4.1 — Faster scanning

- Column-header sort for 涨跌幅 (manual → desc → asc → manual) with explicit mutual exclusion with manual drag order.
- Optional focused/visible chart subset or incremental `/data` to reduce 30-symbol bandwidth below the current ~65 KiB gzip response.
- Color-preview mode setting (red-up / green-up / colorblind) if requested.
- Semantic host sizing policy (fill/range) once AtollExtensionKit exposes one, removing the normalized-validation compatibility layer.

## v4.2 — Distribution and onboarding

- One-command installer for the Node process and LaunchAgent.
- Troubleshooting guide for Atoll extension settings and localhost permissions.

## Later

- Watchlist groups and cloud sync (only if a real multi-device need appears).
- English/Chinese UI toggle.
- Broader automated visual regression baselines.
