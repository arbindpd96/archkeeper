---
'archkeeper': minor
---

The commands now always live in your project, as `/why` and not `/archkeeper:why`. If your project had them from the Claude Code plugin, the next `update` writes them as files and says so. Update the project first and the plugin after it, since the plugin has no commands any more. `update` also takes the kit's offer of the plugin out of `.claude/settings.json`; `update` then names the two commands that bring the plugin's five agents back.
