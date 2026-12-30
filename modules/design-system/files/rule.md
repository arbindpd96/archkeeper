---
# prettier-ignore
paths:
  - "**/*.{css,scss,sass,less,styl,pcss,jsx,tsx,vue,svelte,astro,html}"
---

# Design rules

The project's own rules, and code that differs on purpose, come first.

- UI code takes its colours, sizes and fonts from `docs/design/design.tokens.json`, through its variable or class where there is one.
- If a value is missing, propose a new token instead of writing a fixed value. Once the user agrees, add it and run `npx {{brand.npmName}} tokens validate`.
