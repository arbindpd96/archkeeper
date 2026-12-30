---
'archkeeper': minor
---

A skill of your own with the name of one of the kit's stays yours. `update` never merges into it: it writes each new kit version beside it, once, and `uninstall --force` keeps it and says why. A Markdown file counts as yours while fewer than half of the lines of the kit's version are left in it, however much you added; headings, the lines between the `---` at the top and lines of fewer than four words don't count. With `--force`, a changed file whose base copy is missing or damaged stays too, since the kit then cannot tell.

`doctor` has a new note, INS-17, while the stop check has a command that you have not agreed to in this folder, so that it runs nothing.
