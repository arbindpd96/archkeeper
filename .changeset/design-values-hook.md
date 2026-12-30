---
'archkeeper': minor
---

With the `design-system` module comes a hint for fixed design values. When Claude edits a style sheet or component and writes a value that equals one of your design tokens, such as `#3b82f6` for `color.brand.primary`, a hook names the token. It never blocks an edit, gives three hints at most, and says how many more there are. A match can still be chance.

- **It compares** colours (hex, `rgb()`, `hsl()`), sizes in px and rem, durations and font names.
- **A size** gets a hint only where the property fits the token's name: padding, margin and gap for spacing, `border-radius` for a radius, `font-size` for a text size, in CSS, style objects and Tailwind classes.
- **In components and HTML,** a colour or duration counts only in styles, classes and attributes that take one, never in the text a visitor reads.
- **It says nothing** about a file that is written over an older one as a whole, the fallback in `var(--name, …)`, files in an `email` or `emails` folder, and tokens whose names hold anything but letters, digits, `-`, `_` and dots or are longer than 80 characters.
