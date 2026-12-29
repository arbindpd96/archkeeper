---
'archkeeper': minor
---

The `--json` reports of `init`, `update`, `uninstall` and `doctor` now have `reportVersion` 2. The report of `update` has a new field, `conflicts`, and its plan two new operations, `merge` and `conflict`. The report of `init` has a new field, `agents`: each other coding agent you named, with a note on what it reads.
