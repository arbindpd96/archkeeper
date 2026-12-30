---
'archkeeper': minor
---

Guided fixes for what `doctor` finds in your memory files. The new skill `/doctor-fix`, in every preset, explains each finding in Claude Code, asks where it takes your judgement and drafts the smallest change. The new command `fix` then shows you each draft as a diff in your own terminal and asks; only what you say yes to is written, in one go and after a backup. `fix --undo` takes the last run back. A fix changes only your own text in `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, rules and the Markdown files they import: never a kit block, a settings file or a skill, and never a line with a likely secret. Your yes counts only in your own terminal: the kit never takes an agent's word for it. `fix` also works in a project without the kit, while the skill comes with `init`. Only you can start the skill.

`init`, `update`, `uninstall` and `modules` now read each file again just before they write it. If someone saved it during the run, they stop, put back what they changed and keep the saved file.
