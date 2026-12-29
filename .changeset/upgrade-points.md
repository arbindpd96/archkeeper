---
'archkeeper': minor
---

A skill of your own with the name of one of the kit's stays yours. `update` no longer marks conflicts in it but writes each new kit version beside it, once, and `uninstall --force` keeps it and says why. A Markdown file counts as yours while fewer than half of the lines of the kit's version are left in it, however much you added; headings, the lines between the `---` at the top and lines of fewer than four words don't count. With `--force`, a changed file whose base copy is missing or damaged stays too, since the kit then cannot tell.

`doctor` has a new note, INS-17: the config has the stop check run a command, and you have not agreed to it in this folder, so it runs nothing. If you used the stop check in 0.1.0, that is so after the update until you run `update` in a terminal and agree. `init` and `update` now say this in one warning; before, a second one said that the command runs.
