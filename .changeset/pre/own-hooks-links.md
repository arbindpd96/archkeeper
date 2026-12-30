---
'archkeeper': patch
---

`init` now also warns about your own hooks when `.claude/settings.json` is a symlink, saying the kit's hooks on the same events wait in the sidecar, and no longer warns while `disableAllHooks` is on, when neither would run.
