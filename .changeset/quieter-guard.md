---
'archkeeper': patch
---

guard-bash no longer asks about a quoted grep pattern such as `git ls-files | grep -v '^examples/.*/'`, which it mistook for the name of a `.env` file. The pattern passes only when grep does nothing but print; a grep whose output another command may read, such as `ls -a | grep '.*env' | xargs cat`, still asks.
