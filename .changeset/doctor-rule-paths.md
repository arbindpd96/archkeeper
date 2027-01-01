---
'archkeeper': patch
---

`doctor` now gives one answer to whether a rule loads in every session. It counted a rule with `"paths":` in quotes for every session, and left out one whose `paths:` is empty or is invalid YAML, such as `paths: [*.py]`, which Claude Code loads every time.
