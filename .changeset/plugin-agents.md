---
'archkeeper': minor
---

Add five agents for the Claude Code plugin: `reviewer`, `security-reviewer` and `planner`, which can only read, `tester`, which runs the project's tests, and `docs`, which has no shell. None of them can start other agents. `init` does not write them and says that they come with the plugin. A `.claude/agents/reviewer.md` of your own stays yours: `update` and `uninstall` never touch it.
