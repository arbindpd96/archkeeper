---
'archkeeper': patch
---

`scan` names archkeeper's own hooks in one quiet row, so a hook of somebody else is easy to find. Only a hook that is the same, byte for byte, as in the version you run goes into that row. `--verbose` still lists each.
