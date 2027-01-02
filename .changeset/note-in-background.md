---
'archkeeper': patch
---

Claude no longer waits for the note of which checks ran after a shell command that passed. The note is written in the background, and the end of a turn waits for one that is still being written. `update` changes that one line in your `.claude/settings.json`.
