---
'archkeeper': minor
---

`update` now merges. Where you and a newer kit both changed a skill or a block, such as one in `AGENTS.md`, it combines the two from the base copy the lock records, after a backup, and no longer leaves a second copy to compare. Where both changed the same lines, it marks a conflict in the file with your lines, the old ones and the kit's; with `--conflict rej` the file keeps your lines and the kit's go to a `.rej` file beside it. `update` exits 2 while a conflict or a `.rej` file waits, as it does for a sidecar, and lists it on every run and under `conflicts` in `--json`. A sidecar is still what you get for hook scripts and JSON files, when the base copy is missing or damaged, when the text already holds a line that reads as a conflict marker, and for a conflict in `.gitignore` or `.gitattributes`, where git would read the markers. `doctor` names what waits, and `uninstall` keeps and lists it.
