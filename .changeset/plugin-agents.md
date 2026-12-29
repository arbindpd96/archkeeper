---
'archkeeper': minor
---

Add five agents for the Claude Code plugin: `reviewer`, `security-reviewer` and `planner`, which can only read, `tester`, which runs the project's tests, and `docs`, which has no shell. None has the tool that starts other agents. That `tester` changes only tests and `docs` only documents is an instruction to them, not a barrier, and `tester` has a shell, so all its limits are instructions. `init` does not write them and says that they come with the plugin. A `.claude/agents/reviewer.md` of your own stays yours: `update` and `uninstall` never touch it.
