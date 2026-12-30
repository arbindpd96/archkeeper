---
'archkeeper': minor
---

New commands for design tokens, which are design values with a name, such as a colour called `color.brand`. They live in `docs/design/design.tokens.json`, in the open DTCG format (2025.10). `tokens validate` prints each problem with its file, line and token, and exits 1 when there is an error. `tokens import <file>` adds and changes tokens from a design tool's export in that format: it shows the plan, asks, and writes with a backup. It never removes a token, it keeps and reports a value it does not understand, and it leaves out and lists what would give a token another type. It also lists the tokens whose value moves with one it changes. It exits 2 when something is left for you to look at. Both work offline and take `--json`. A real export from Figma has not been tried yet.
