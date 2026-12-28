---
'archkeeper': patch
---

`init` now warns when your project already has hooks of its own, in `.claude/settings.json` or `.claude/settings.local.json`, on events the kit adds hooks to, since Claude Code would run both. The warning names the events and the files, never a command, and does not come back on a second run.
