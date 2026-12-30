---
'archkeeper': minor
---

Notes that your own agents keep between sessions now stay out of git. `update` adds `.claude/agent-memory/` and `.claude/agent-memory-local/` to the kit's block in `.gitignore`. If your team shares the first on purpose, add `!.claude/agent-memory/` below the block; `update` leaves that line alone. If git already tracks such notes and the line is missing or stands above the block, `init` and `update` warn you, because git then ignores new notes. `doctor` has a new note, INS-18, where git shares such notes and you did not say so. `uninstall` leaves the notes and tells you. The kit's own agents keep none.
