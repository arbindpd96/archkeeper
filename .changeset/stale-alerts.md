---
'archkeeper': minor
---

session-start now says in one line when `docs/architecture.md` or the active feature's MEMORY.md no longer matches the code: the map names a path that a commit deleted since it was last committed, or lacks a new folder with code in it; the memory's Next step names a deleted path, or at least 20 commits changed code since it was saved. It goes by git's history, never by age, reads at most 300 commits within one second, and says nothing when nothing is stale, after compaction, about a file that was never committed, or when git cannot tell. Set `"options": { "feature-memory": { "staleAlerts": false } }` in `.archkeeper/config.json` to turn it off.
