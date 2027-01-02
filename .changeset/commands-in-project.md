---
'archkeeper': minor
---

The commands now always live in your project, as `/why` and not `/archkeeper:why`. If your project had them from the Claude Code plugin, the next `update` writes them as files and says so. It also takes archkeeper's offer of the plugin out of `.claude/settings.json`, and names the two commands that bring the plugin's five agents back.

The plugin no longer brings the commands. If you installed it, update it after the project; `check` prints the two commands. The options `--skills`, `--offer-plugin` and `--no-offer-plugin` are gone: `setup` stops with "unknown option" and writes nothing.
