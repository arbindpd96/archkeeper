---
'archkeeper': patch
---

guard-bash no longer takes a quoted search pattern of `grep`, `egrep` or `rg`, such as `'^examples/.*/'`, for the name of a `.env` file. This holds only for a plain command with common options and no variables, and never on Windows. A pattern that contains `.env` still asks, and so does every other word that may name such a file.
