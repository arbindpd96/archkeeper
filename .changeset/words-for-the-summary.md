---
'archkeeper': minor
---

When Claude Code compacts a conversation, the kit now says what the summary must keep: the next step, the decisions, what failed, uncommitted files and what you still have to do. If you type words of your own after `/compact`, it adds only the next step. A subagent whose own conversation is compacted no longer gets the main feature's next step. Afterwards the kit counts whether the next step of the active feature survived, and `doctor` tells you when some were lost on your computer. Nothing leaves your computer.
