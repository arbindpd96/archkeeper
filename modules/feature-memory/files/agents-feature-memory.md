## Feature memory

Each feature keeps its working memory in `docs/features/<feature>/MEMORY.md`: the goal, decisions, progress and next step. The active feature is the one named in `{{brand.stateDir}}/local/active-feature`, else the only MEMORY.md that says `Status: in progress`.

- Before changing code, read the active feature's MEMORY.md, unless the session began with it. With none in progress, do what the user asks; for work over several sessions, offer once, afterwards, to start one from `docs/features/_template/MEMORY.md` (in Claude Code, `/{{skills.prefix}}{{slash.start}} <name>`). With several, take the one that fits and say so, or ask once.
- After an important decision, append it to **Decisions** with the date and the reason.
- Before ending a session, or when the context grows large, update **Done** and **Next step** (in Claude Code, `/{{skills.prefix}}{{slash.save}}`).
- Never contradict a recorded decision without asking the user first.
- Record failed approaches in `docs/mistakes.md`.
