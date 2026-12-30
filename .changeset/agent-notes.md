---
'archkeeper': minor
---

Notes that your own Claude Code agents keep between sessions now stay out of git. `update` adds `.claude/agent-memory/` and `.claude/agent-memory-local/` to archkeeper's block in `.gitignore`. If your team shares the notes in `.claude/agent-memory/` on purpose, add the line `!.claude/agent-memory/` below the block; `update` leaves it alone. Where git already tracks such notes and that line is missing or stands above the block, `init` and `update` warn you, because git would then ignore new notes. `doctor` has a new note, INS-18, where git shares such notes and you did not say so. `uninstall` leaves the notes and tells you. archkeeper's own agents keep none.
