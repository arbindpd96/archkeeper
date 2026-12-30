---
'archkeeper': patch
---

guard-bash can now know the check commands a person confirmed, in the new `options.safety` lists `checkCommands` and `checkFolders`. It asks before one of them when the command line may run it outside the project folder and the confirmed package folders, through `xargs`, or on a line that sets a variable, a function or an alias, or reads in a script other than a virtual environment's usual `activate`. Both lists are empty by default, and then nothing changes. No allow rule is written yet.
