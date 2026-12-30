---
'archkeeper': minor
---

New commands `tokens validate` and `tokens import <file>`, for the design tokens in `docs/design/design.tokens.json`. `tokens validate` checks them against the DTCG format 2025.10, prints each problem with its file, line and token, and exits 1 when there is an error. `tokens import` adds and changes tokens from a design tool's export: it shows the plan, asks, and writes with a backup. It never removes a token, it keeps and reports a value it does not understand, and it leaves out and lists what would give a token another type. Both work offline.
