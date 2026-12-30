---
'archkeeper': minor
---

`doctor` gives the memory files of a project with the kit the same checks as those of a project without it, so the same files have the same score in both. The checks of the install and the exit codes stay as they are, but a new warning can make `doctor --strict` exit 1 where it exited 0 before. A fix for text the kit wrote names `update`, as before.
