---
'archkeeper': minor
---

archkeeper's new Claude Code plugin also brings five agents: `reviewer`, `security-reviewer` and `planner`, which can only read, `tester`, which writes and runs tests, and `docs`, which has no shell. You get them only with the plugin, since `init` does not write them into the project. While it is installed, their short descriptions are in every session. None has the tool that starts other agents. That `tester` changes only tests and `docs` only documents is an instruction to them, not a barrier, and `tester` has a shell. A `.claude/agents/reviewer.md` of your own stays yours: `update` and `uninstall` never touch it.
