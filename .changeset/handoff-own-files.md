---
'archkeeper': patch
---

Claude is no longer asked to run `/handoff` when only files that archkeeper writes have changed, such as after `update`. These are everything in `.claude/` and `.agents/`, `.gitignore`, `.gitattributes` and files that end in `.archkeeper-new`. Your own changes to them don't count either.
