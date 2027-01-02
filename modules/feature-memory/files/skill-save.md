---
name: {{slash.save}}
description: Save this session's progress to the active feature's MEMORY.md so the next session resumes where this one stopped. Use before ending a session or compacting, or when a hook asks for a memory update.
---

Save this session's progress in the active feature's memory, editing only its MEMORY.md and `docs/mistakes.md`.

1. Find the active feature. It is the one named in `{{brand.stateDir}}/local/active-feature`, if that file holds one feature name (lowercase letters and digits joined by single hyphens or single dots, not starting with a Windows device name and a dot, such as `con.`) and its `docs/features/<name>/MEMORY.md` says `Status: in progress`. Otherwise look at each MEMORY.md in a folder of `docs/features/` with such a name that says so, which leaves out `docs/features/_template/`: it is the only one whose `Branch:` names the current git branch, else the only one. If this is a second worktree, where `.git` is a file that names a `worktrees` folder, and every one names another branch, they belong to other sessions: take one only if the user wants that, else go on as if there were none. If several could be meant, ask which one. If none does, offer `/{{slash.start}} <name>` and stop. Unless the user chose or confirmed that feature in this session, confirm it with them before you edit its memory, since a commit can set the pointer or the status too.
2. Read the file fully, then update it:
   - **Done**: tick what is finished, add new finished items as `- [x]` and keep open ones as `- [ ]`.
   - **Next step**: the single exact next action, naming the file, function or command, so a new session starts without asking.
   - **Decisions**: append each decision made this session as `- YYYY-MM-DD: <decision>. Why: <reason>.` Never change or drop an earlier one.
   - **Gotchas / don't try again**: what failed and why. If others could hit it too, add it to `docs/mistakes.md` as well.
   - **Open questions**: add new ones and remove the ones answered.
3. Keep the file at 80 lines or fewer by merging old Done items into one line each.
4. When the goal is met, set `Status: done`, and say once that `/code-review` in Claude Code looks for bugs in the change before it ships.
5. Show the user three lines: what was done, what is next, and any open question. In a second worktree, add that these notes are only in this folder until they are committed.
