---
'archkeeper': patch
---

When a run deletes the last file the kit wrote in a folder, such as a skill's folder under `.claude/skills/`, the folder goes too, once the lock is written; a folder that holds anything else, the project root and the kit's backups always stay.
