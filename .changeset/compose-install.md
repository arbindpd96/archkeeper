---
'archkeeper': minor
---

`init` can now install Superpowers for you, only after a clear yes. When you choose Superpowers on a terminal, `init` writes its files and then asks whether to run `claude plugin install superpowers@claude-plugins-official --scope project`, naming the command, where the plugin comes from and the version checked last, from which yours may differ; the default is no, which prints the command as before. The new `--install-superpowers` flag is the yes for a script. `--yes`, `--with`, `--json` and CI install nothing without it, and a choice that came with the config never leads to the question. If Claude Code's own record shows the plugin is installed, `init` says so and starts nothing. A failed install never fails `init`: it prints one line with the reason and the command to run by hand. In the `--json` output, `superpowers` says how it ended: `installed`, `already-installed`, `failed`, `printed`, or null when there was nothing to offer.
