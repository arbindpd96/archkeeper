---
'archkeeper': minor
---

The `--json` reports of `init`, `update`, `uninstall` and `doctor` now start with `reportVersion`, which is 1. It goes up when the format changes, so a script can tell.
