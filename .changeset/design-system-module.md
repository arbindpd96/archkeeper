---
'archkeeper': minor
---

New module `design-system`, which lets Claude use your design tokens. It is in no preset: turn it on with `modules enable design-system`, and off with `modules disable design-system`. It creates an empty `docs/design/design.tokens.json` once, keeps a table of the tokens in a marked block of `docs/design/DESIGN.md`, and tells agents to take colours, sizes and fonts from the tokens instead of writing fixed values. `/sync-design` walks you through `tokens import` and asks you before it writes. `tokens import` renews the table; after you edit the token file by hand, run `update`. Tokens that do not pass the check are not in the table: it counts them and names the first ten. While there are no tokens, `DESIGN.md` and the last lines of `init`, `update` and `modules enable` show how to add a first one, and agents write values as the project does.
