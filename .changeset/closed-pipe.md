---
'archkeeper': patch
---

A command whose output is cut off, as by `| head` or by leaving `less` early, now finishes its work quietly and exits with the code of that work. Before, it ended with a stack trace (`write EPIPE`) and exit code 1.
