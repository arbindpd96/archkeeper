---
'archkeeper': minor
---

`init` can now install Spec Kit for you, only after a clear yes. When you choose Spec Kit on a terminal and have uv, the program that installs it, `init` asks whether to run `uv tool install specify-cli==1.2.1` and `specify init --here --integration claude`. The default is no, which prints the commands as before. Spec Kit stops in a folder that is not empty, so `init` then asks a second time, with a warning, before it lets Spec Kit replace files with `--force`. No flag answers either question, so a script gets the commands as before. What Spec Kit writes is yours: `update` and `uninstall` never touch it. A failure never fails `init`: it prints the reason and the commands. `init` starts nothing where a link in `.claude/` would lead Spec Kit's files somewhere else.
