---
'archkeeper': minor
---

Notes that your own agents keep between sessions stay out of git. The kit's `.gitignore` block now has `.claude/agent-memory/` and `.claude/agent-memory-local/`; to share the first with your team, add `!.claude/agent-memory/` below the block, and `update` leaves that line alone. `doctor` has a new note, INS-18, where git shares such notes and you did not say so, and `uninstall` leaves them and tells you. The kit's own agents keep no notes.
