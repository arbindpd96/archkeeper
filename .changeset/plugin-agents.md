---
'archkeeper': minor
---

The Claude Code plugin brings five agents: `reviewer`, `security-reviewer` and `planner`, which can only read, `tester`, which writes and runs tests, and `docs`, which has no shell. `init` does not write them into the project, so you get them only with the plugin, whose installation puts their short descriptions into every session. None has the tool that starts other agents. That `tester` changes only tests and `docs` only documents is an instruction to them, not a barrier, and `tester` has a shell, so its other limits are instructions too. A `.claude/agents/reviewer.md` of your own stays yours: `update` and `uninstall` never touch it.
