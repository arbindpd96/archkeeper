---
'archkeeper': patch
---

When an earlier `update` left a conflict open, `init` with nothing to change now names it and says how to settle it, as `update --check` does. Its exit code stays the same.

Where you chose Superpowers in `init` and the project turns it on, the plan of `uninstall` says that this plugin stays on, and how to turn it off.
