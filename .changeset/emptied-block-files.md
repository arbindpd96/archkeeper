---
'archkeeper': patch
---

When `modules disable` or `update` takes archkeeper's last block out of a file and nothing else is in it, the file now goes too. Before, an empty file stayed, which `uninstall` did not find later.
