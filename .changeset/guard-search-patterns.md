---
'archkeeper': patch
---

On macOS and Linux, guard-bash asks less often about a quoted search pattern of `grep`, `egrep` or `rg`, such as `'^examples/.*/'`, which it used to take for the name of a `.env` file. A pattern that is such a name still asks.
