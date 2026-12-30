---
'archkeeper': minor
---

`init` can now install Superpowers for you, only after a clear yes. When you choose Superpowers on a terminal, `init` writes its files and then asks whether to run `claude plugin install superpowers@claude-plugins-official --scope project`, naming the command, where the plugin comes from and the version checked last (7.1.0); the default is no, which prints the command as before. You get the version that the marketplace offers that day. The new `--install-superpowers` flag is the yes for a script; the plan then names the download, also with `--dry-run`. `--yes`, `--with`, `--json` and CI install nothing without it, and a choice that came with the config never leads to the question. If Claude Code's own record shows the plugin is installed, `init` says so and starts nothing. A failed install never fails `init`: it prints one line with the reason and the command to run by hand.
