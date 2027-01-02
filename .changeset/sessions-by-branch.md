---
'archkeeper': minor
---

Two sessions at once, each in a folder of its own, now each start with their own feature. The start reads which branch the folder is on and takes the notes that name it. A new folder is no longer given the notes of other branches' features: Claude hears only that they are in progress there. `/save` finds the notes in the same way, and `/start` asks before it goes on with another branch's feature there.

`.gitignore` now names `.claude/worktrees/`, where `claude --worktree` makes those folders, so that `git add -A` never takes one in.
