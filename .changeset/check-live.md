---
'archkeeper': minor
---

`npx archkeeper check --live` says whether the Claude Code on your computer really calls the hooks. It starts Claude Code once in a made-up project, without a conversation, so it costs nothing and you need not be signed in. It tries the hooks that run at the start of a session, and names those it cannot try. Without `--live`, `check` starts nothing new.
