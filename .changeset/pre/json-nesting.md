---
'archkeeper': patch
---

JSON that nests more than 500 levels deep, in the settings files, `.mcp.json`, `package.json` or the kit's own config and lock, no longer crashes a command with "Maximum call stack size exceeded". The command names the file and stops before it writes anything; a `package.json` like that is skipped with a warning.
