---
'archkeeper': minor
---

Feature folders may now have single dots in their names, such as `docs/features/v0.1-login/`. Session start and the memory reminder ignored such features without a word, and `/new-feature` turned `v0.1-login` into `v0-1-login`. A name is lowercase letters and digits joined by single hyphens or single dots; names that worked before work the same way.
