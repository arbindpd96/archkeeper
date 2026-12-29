---
'archkeeper': minor
---

`init` can now install Spec Kit for you, only after a clear yes. When you choose Spec Kit on a terminal and have uv, `init` asks before it plans its own files whether to run `uv tool install specify-cli==1.2.1` and `specify init --here --integration claude`; the default is no, which prints the commands as before. Spec Kit stops in a folder that is not empty, so `init` then asks a second time, with a warning, before it passes `--force`; no flag answers that question. The new `--install-spec-kit` flag, with `--yes`, is the yes to the first question for a script. What Spec Kit writes is yours: `update` and `uninstall` never touch it. A failure never fails `init`: it prints one line with the reason and the commands. In the `--json` output, the new field `specKit` says how it ended. `doctor` has a new check, INS-15: a skill of the kit with a name that Superpowers or Spec Kit, if you chose it, uses too.
