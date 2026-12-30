---
'archkeeper': patch
---

`doctor` warns in more cases when one of archkeeper's skills was edited so that it runs a command as soon as Claude Code loads it (INS-09). So `doctor --strict` can fail where it passed before.
