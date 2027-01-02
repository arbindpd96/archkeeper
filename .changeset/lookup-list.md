---
'archkeeper': minor
---

In `full`, Claude gets a lookup list of the project's functions, classes and types in TypeScript, JavaScript and Python, with their files, lines and arguments, so it can find what exists before it writes it again. The list stays on your computer. A few lines in `CLAUDE.md` tell Claude about it. `"codeList": false` turns it off.
