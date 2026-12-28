---
'archkeeper': patch
---

guard-bash asks less often about harmless commands. A quoted pattern given to grep, such as `grep -v '^examples/.*/'`, no longer counts as naming a `.env` file, and `gh api` no longer asks when it only reads a quoted path that holds a variable, such as `gh api "repos/$REPO/pulls"`. Reading a `.env` file still asks as before, and so does a variable in `gh api` without quotes, with a method, field, header, input or host option, or beside a write to a file.
