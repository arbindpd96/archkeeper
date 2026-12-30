---
'archkeeper': minor
---

A new hook, `design-values`, tells Claude when an edit of a style sheet or component writes out a value that equals one of the project's design tokens in `docs/design/design.tokens.json`, such as `#3b82f6` for `color.brand.primary`. It compares colours (hex, `rgb()`, `hsl()`), sizes in px and rem, durations and font names, gives three hints at most, and never blocks an edit. It only compares values, so a match can be chance. It leaves out a file that is written over an older one as a whole, the fallback in `var(--name, …)`, and tokens whose names hold anything but letters, digits, `-`, `_` and dots. The `design-system` module turns it on.
