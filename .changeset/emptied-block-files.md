---
'archkeeper': patch
---

`modules disable` and `update` now remove a file once they took the last block of the kit out of it and nothing else is in it. Until now an empty file stayed, which `uninstall` did not find later.
