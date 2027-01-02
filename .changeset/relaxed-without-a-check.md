---
'archkeeper': patch
---

`setup --permissions relaxed` in a project that has none of the checks it may let run, such as one in Go, now says that it changes nothing there. Before, it told you to run the same command again.
