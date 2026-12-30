---
'archkeeper': minor
---

The `--json` reports of `init`, `update`, `uninstall` and `doctor` now have `reportVersion` 2. The report of `update` has a new field, `conflicts`, and its plan two new operations, `merge` and `conflict`. The report of `init` has two new fields: `agents`, each other coding agent you named with a note on what it reads, and `superpowers`, what came of the offer to install that plugin: `installed`, `already-installed`, `failed`, `printed`, or null when there was nothing to offer. The report of `doctor` has two new fields: `mode`, `install` when it checked an install and `audit` when it checked only the memory files of a project without one, and `score`, with the version of its weights. The new command `modules` prints a report of its own with `--json`, in version 2 as well.
