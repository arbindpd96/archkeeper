---
'archkeeper': patch
---

`--dry-run` is short enough to read. `init`, `update` and `uninstall` now show what would change in the files you already have. New files, which the plan names, and the kit's own generated files are only counted in one line. Add `--verbose` to print every diff as before.
