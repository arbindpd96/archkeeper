---
'archkeeper': patch
---

A hook of your own that stands in the same group as one of the kit's in `.claude/settings.json` now stays when you run `uninstall`, with `--force` too: only the kit's entry goes. While it stands there, `update` and `doctor` say that the guard runs and that your hook is better off in a group of its own. `update` and `update --check` now name a file with a kit block in which git left a conflict, change nothing in that file and exit 2 until you resolve it. The plan of `uninstall` says that the backup keeps your `.archkeeper/config.json`.
