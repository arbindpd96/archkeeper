---
'archkeeper': minor
---

A new hook, `design-values`, tells Claude when an edit of a style sheet or component writes out a value that is one of the project's design tokens in `docs/design/design.tokens.json`, such as `#3b82f6` for `color.brand.primary`. It compares colours (hex, `rgb()`, `hsl()`, `oklch()`, `color()`), sizes in px and rem, durations and font names, gives three hints at most, and never blocks an edit. It only compares values, so a match can be chance. No module registers it yet.
