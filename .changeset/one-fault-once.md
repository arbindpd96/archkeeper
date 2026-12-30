---
'archkeeper': patch
---

`doctor` counts one fault once, so some projects get a higher score. An `AGENTS.md` that never reaches Claude lowers the score once, not twice, and the scripts and commands inside an unresolved git conflict are not checked until it is resolved. Where a git conflict repeats one of archkeeper's blocks, `doctor` says to resolve the conflict, not to remove a marker line. Don't compare scores of the two versions: the score's own `version` in `--json` is now 2.
