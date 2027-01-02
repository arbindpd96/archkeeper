## Feature memory

Each feature's memory is `docs/features/<feature>/MEMORY.md`. The active feature is the one named in `{{brand.stateDir}}/local/active-feature`, else, of those that say `Status: in progress`, the only one whose `Branch:` names the current git branch, else the only one, but in a second worktree not another branch's.

- Before changing code, read the active feature's MEMORY.md fully, unless the session start says the rest can wait. With none in progress, do what the user asks; for work over several sessions, offer once, afterwards, to start one from `docs/features/_template/MEMORY.md` (in Claude Code, `/{{slash.start}} <name>`). With several, take the one that fits and say so, or ask once.
- Append each important decision to **Decisions** with date and reason.
- Before ending a session or when the context grows large, update **Done** and **Next step** (in Claude Code, `/{{slash.save}}`).
- Never contradict a recorded decision without asking the user first.
- Record failed approaches in `docs/mistakes.md`.
