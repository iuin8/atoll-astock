# Roadmap

This is a working release plan, not a promise of dates.

## v2.0.x — 260pt high-screen terminal (current)

- Stable 638×260 cards + full-screen detail under Atoll host PR #1009.
- Collect feedback on readability, density, refresh behavior and keyboard flow.
- Fix review findings and host regressions found in real use.

## v2.1 — Host-independent shell and larger content

- Work with Atoll host PR #1009 to make the outer NotchShape a root-level invariant (content clipped to shape; window follows shape + shadow).
- Explore raising content above 260pt or variable detail height once the host can grow reliably within its clamp policy.

## v2.2 — Distribution and onboarding

- One-command installer for the Node process and LaunchAgent.
- Tagged releases with checksums and a short installation guide.
- Troubleshooting for Atoll extension settings and localhost permissions.

## Later

- Configurable index slots and ordering.
- Theme options that respect macOS appearance.
- English/Chinese UI toggle.
- Broader automated visual regression baselines.
