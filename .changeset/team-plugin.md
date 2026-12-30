---
'archkeeper': minor
---

A project that takes its skills from the plugin can now offer the plugin to everyone who works on it. `init` asks once, `--offer-plugin` says yes from a script, and `--yes` alone never does. It adds the marketplace and the plugin to `.claude/settings.json`. Once a teammate has trusted the folder, Claude Code adds the marketplace for them. They install the plugin with one command, and `/reload-plugins` loads it for one session without that. Whoever controls our repository decides what they get. The choice is `offerPlugin` in `.archkeeper/config.json`. `--no-offer-plugin`, `--skills local` and `uninstall` take out exactly what `init` wrote.

An entry of yours is never overwritten: where the project's settings name another source for the marketplace `archkeeper`, or switch the plugin off, the offer stays out. `init`, `update` and `doctor` (INS-19) say so.

Without the offer, the install command that `init` and `doctor` print is now for one person only (`--scope local`), so it no longer writes to the settings the team shares.
