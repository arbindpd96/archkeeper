---
'archkeeper': minor
---

New module `design-system`, in no preset: turn it on with `modules enable design-system` or `init --modules=+design-system`. It creates an empty `docs/design/design.tokens.json` once, keeps a table of the tokens in a managed block of `docs/design/DESIGN.md`, and tells agents to take colours, sizes and fonts from the tokens instead of writing fixed values. `/sync-design` walks you through `tokens import` and asks you before it writes. `update` and `tokens import` renew the table; tokens that do not pass the check are counted there, the first ten by name, without a value.
