# Roadmap

This is a working release plan, not a promise of dates. Priorities may change after host changes and user feedback.

## v1.13.x — Stable notch geometry (current)

- Keep the 228pt NotchShape request (48 bar + 168 content + 12 bottom padding), 256pt open window and full bottom shadow stable on stock Atoll.
- Keep compact cards and compact detail stable.
- Collect feedback on tab height, readability and refresh behavior.

## v1.14.0 — Host-independent shell and larger content

- Work with Atoll host PR [#1009](https://github.com/Ebullioscopic/Atoll/pull/1009) to enforce the outer NotchShape as a root-level invariant: content is clipped to the shape and the window follows shape + shadow, independent of child content height.
- Once the host can grow reliably, raise content above 168pt while keeping the full bottom shadow.
- Keep the current 228/168 fallback for stock Atoll.

## v1.15.0 — Distribution and onboarding

- One-command installer for the Node process and LaunchAgent.
- Publish a tagged GitHub release with checksums and a short installation guide.
- Add a troubleshooting section for Atoll extension settings and localhost permissions.

## Later

- Configurable index slots and ordering.
- Light/dark accent options that respect macOS appearance.
- English/Chinese UI toggle.
- Minimal automated checks for the data endpoints and HTML smoke tests.
