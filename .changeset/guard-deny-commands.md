---
'archkeeper': patch
---

Your `denyCommands` list may now have at most 500 entries of at most 200 characters each. While it is longer, guard-bash asks before every command and names the list, so shorten it before you update. While the config has such a mistake, commands that the built-in rules deny are still denied.
