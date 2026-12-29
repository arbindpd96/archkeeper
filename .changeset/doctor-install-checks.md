---
'archkeeper': minor
---

`doctor` now gives the memory files of a project with the kit every check that a project without it gets, MEM-20 to MEM-37 included, so the same files have the same score in both. The checks of the install and the exit codes stay as they are, but a new warning can make `doctor --strict` exit 1 where it exited 0 before. A fix for text the kit wrote names `update`, as before. The note on a line that is only a platitude is now also given right above or below a kit block.
