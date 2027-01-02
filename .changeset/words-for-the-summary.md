---
'archkeeper': minor
---

When Claude Code shortens a conversation, archkeeper now says what the summary must keep: the next step, the decisions, what failed, uncommitted files and what you still have to do. If you type words of your own after `/compact`, it adds only the next step. A subagent whose own conversation is shortened no longer gets the main feature's next step. Afterwards it counts whether the next step of the feature in progress was kept, and `check` tells you when some were lost on your computer. Nothing leaves your computer.
