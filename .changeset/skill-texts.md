---
'archkeeper': patch
---

`update` brings small text changes to `/new-feature`, `/handoff`, `/adr` and `/why`, and merges them where you changed the skill. When `update` or `init` removes one of archkeeper's files, the newer version that an earlier run saved beside it (`.archkeeper-new`) goes too, unless you edited it.
