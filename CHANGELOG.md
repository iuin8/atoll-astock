# Changelog

All notable changes to `atoll-astock` are documented here. Versions follow [Semantic Versioning](https://semver.org/).

## [1.13.0] - 2026-12-18

### Fixed

- Bottom corners and footer on stock Atoll: content is exactly 168pt (228pt window − ~48pt tab bar − 12pt notch bottom padding). At 180pt the footer fit but the notch's rounded bottom sat 12pt below the window and was clipped square.
- Compact cards at `max-height: 200px` keep the full sparkline, axis labels and footer inside 168pt.
- Compact detail at `max-height: 240px`: 74pt chart plus all eight statistics and crosshair.

### Added

- LaunchAgent documentation for keeping the local extension process alive.
- Public repository metadata and roadmap.

### Known issues

- The notch's bottom shadow is clipped on stock Atoll: the 168pt page consumes the 228pt window, leaving no space for the shadow padding. Host PR [#1009](https://github.com/Ebullioscopic/Atoll/pull/1009) tracks the proper window sizing.

## [1.12.0] - 2026-12-18

- Fit the page to the actual 638pt tab width and measured 180pt viewport; footer and compact details render completely.
- Earlier height experiments (296/304/320pt) documented during the rounded-corner investigation.

## [1.11.0] - 2026-12-18

- Compact detail layout and 200pt page experiments; native-height research.

## [1.10.0] - 2026-12-18

- 304pt tab/web alignment and host container mask investigation.

## [1.9.0] - 2026-12-18

- 304pt web surface and measured 304pt viewport diagnostics.
