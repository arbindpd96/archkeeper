---
'archkeeper': patch
---

guard-bash asks when `denyCommands`, `checkCommands` or `checkFolders` has an empty entry, one of more than 200 characters or more than 500 entries, and names the list. While an option or the config cannot be used, it still denies what its built-in rules deny. It also asks about a confirmed check command on a few more lines.
