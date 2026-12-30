---
'archkeeper': patch
---

On Windows, `doctor` no longer confuses two files whose internal file numbers are almost the same. Before, it could very rarely read a file from outside the project as if it were the project's own, and only if a folder was replaced at the very moment `doctor` was reading it.
