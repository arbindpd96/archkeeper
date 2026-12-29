---
'archkeeper': patch
---

The output uses plainer words. In the plans of `init` and `update`, a file of yours that stays, with the kit's version saved beside it, is marked `yours stays`; `conflict` now means only that both sides changed the same lines. `init`, `update` and `doctor` say what a sidecar is, the kit's lock and base copies are "its own records", and `inspect` says that it found nothing in the project's Claude Code setup, not in the whole project.

In a git project, `init` ends with one more step after it created files: commit them. `--json` lists it in `nextSteps`.
