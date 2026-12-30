---
'archkeeper': patch
---

`init --dry-run` prints the plan after the diffs, so a long diff no longer pushes it off the screen. When findings that follow each other share the same `Why` and `Try`, `inspect` says both once, under the last of them, instead of under each one. `--json` stays as it was.
