---
'archkeeper': minor
---

archkeeper now has a Claude Code plugin with its skills. `init --skills plugin` takes them from there instead of from files in the project; `--skills local` stays the default. Changing `skills` in `.archkeeper/config.json` and running `update` does the same. Both remove only the skill files that are still exactly as the kit wrote them. A file you changed stays and is reported, and switching back writes the others again. `init` prints the two commands that install the plugin and runs neither: each person on the project runs them.

With the plugin, the skills have longer names, such as `/archkeeper:handoff`, and the project's texts and hooks use them. The plugin alone protects nothing: the guards, hooks, rules and settings still come from `init`. Other coding agents cannot load the plugin, so they lose the skills. In a project without the kit, the plugin's skills work too, and `/archkeeper:adr` then creates the files it needs.

`doctor` warns when a kit skill is there twice, from the project and from the plugin, and, in a project that takes its skills from the plugin, when this machine has no plugin or one older than archkeeper (INS-16). For that it reads Claude Code's own list of installed plugins. `uninstall` says how to remove the plugin.

**In a team, update together.** Once one person has updated a project with 0.3.0 and shared it, an older archkeeper stops there with an error and changes nothing. Everyone then uses `npx archkeeper@latest`. This holds with and without the plugin.

In every project, `update` brings small text changes to `/new-feature`, `/handoff`, `/adr` and `/why`, and merges them where you changed the skill. When `update` or `init` removes a kit file, a sidecar beside it that you did not edit goes too.
