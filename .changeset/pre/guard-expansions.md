---
'archkeeper': patch
---

guard-bash now also judges arrays and functions by the words they stand for, as the command itself or among its arguments, so a forbidden command is denied as if typed out. It still asks before an array or `"$@"` runs as a command. It asks before a `git checkout` that takes a list of paths from a file or an array.
