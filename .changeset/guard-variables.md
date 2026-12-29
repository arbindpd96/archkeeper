---
'archkeeper': patch
---

guard-bash now asks before a `gh api` call when any word of its own comes from a variable or command output, and before a command line that sets a variable to a `.env`, `.env.*` or `.envrc` file, templates aside. A `gh api` call that spells out DELETE is still denied. A variable set for one command only, as in `ENV_FILE=.env npm test`, still passes, and so do variables in `--jq` and `-f` values.
