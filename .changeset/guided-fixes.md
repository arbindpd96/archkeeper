---
'archkeeper': minor
---

Guided fixes for what `doctor` finds in your memory files. The new skill `/doctor-fix`, in every preset, explains each finding in Claude Code, asks where it takes your judgement and drafts the smallest change. The new command `fix` then shows you each draft as a diff in your own terminal and asks; only what you say yes to is written, in one go and after a backup. `fix --undo` takes the last run back. A fix changes only your own text in `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, rules and the Markdown files they import: never a kit block, a settings file or a skill, and never a line with a likely secret. The kit never takes an agent's word for your yes, and through `fix` an agent gains nothing it could not do with its own edit tool. `fix` also works in a project without the kit, while the skill comes with `init`. Only you can start the skill, so it adds nothing to the context Claude loads in every session.

`init`, `update`, `uninstall` and `modules` now read each file again just before they write it. If someone saved it during the run, they stop, put back what they changed and keep the saved file.

`doctor` also reports an import of `.git/config`, `.ssh/config`, `.aws/config`, `.kube/config`, `.docker/config.json` or a `*.tfstate` file as an import of a private file (MEM-21), which can lower a score.
