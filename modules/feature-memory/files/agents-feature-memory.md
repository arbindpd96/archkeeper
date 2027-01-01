## Feature memory

Each feature keeps its working memory in `docs/features/<feature>/MEMORY.md`: the goal, decisions, progress and next step, so any session can resume it. The active feature is the one named in `{{brand.stateDir}}/local/active-feature`, else the only MEMORY.md that says `Status: in progress`.

- When a session starts, and before changing code, read the active feature's MEMORY.md fully. If you do not know which feature is active, ask, and offer to start one from `docs/features/_template/MEMORY.md` (in Claude Code, `/{{skills.prefix}}{{slash.start}} <name>`).
- After an important decision, append it to **Decisions** with the date and the reason.
- Before ending a session, or when the context grows large, update **Done** and **Next step** (in Claude Code, `/{{skills.prefix}}{{slash.save}}`).
- Never contradict a recorded decision without asking the user first.
- Record approaches that failed in `docs/mistakes.md`, so nobody tries them again.
