# Roadmap

This is a working release plan, not a promise of dates. Priorities may change after host changes and user feedback.

## v1.13.x — Stable notch geometry (current)

- Keep the 168pt content, compact cards and compact detail stable on stock Atoll.
- Document the bottom-shadow limitation and the host PR that removes it.
- Collect feedback on tab height, readability and refresh behavior.

## v1.14.0 — Full shadow and larger content (host-dependent)

- Land Atoll host PR [#1009](https://github.com/Ebullioscopic/Atoll/pull/1009): AppKit container mask for WKWebView plus window resize when the extension payload arrives.
- Once the host window can grow with shadow padding, raise the content height and restore the full bottom shadow.
- Keep a compatibility fallback for stock Atoll (168pt, rounded corners, no bottom shadow).

## v1.15.0 — Distribution and onboarding

- One-command installer for the Node process and LaunchAgent.
- Publish a tagged GitHub release with checksums and a short installation guide.
- Add a troubleshooting section for Atoll extension settings and localhost permissions.

## Later

- Configurable index slots and ordering.
- Light/dark accent options that respect macOS appearance.
- English/Chinese UI toggle.
- Minimal automated checks for the data endpoints and HTML smoke tests.
