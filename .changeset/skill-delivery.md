---
'archkeeper': minor
---

`init --skills plugin` takes the kit's skills from the Claude Code plugin instead of from files in the project; `--skills local` stays the default. The choice is in the config, so changing it there and running `update` does the same. Both remove only the skill files that are still exactly as the kit wrote them, in `.claude/skills/` and `.agents/skills/`. A file you changed stays and is reported, and switching back writes the others again. `init` prints the two commands that install the plugin, which each person on the project runs, and starts neither. The project's texts and the hooks then name the skills as the plugin does, such as `/archkeeper:handoff`. The guards, hooks, rules and settings stay in the project in both forms. Other coding agents cannot load the plugin, so they lose the skills.

`doctor` warns about each kit skill that is there twice, from the project and from the installed plugin, and, in a project that uses the plugin, when this machine does not have it or has one older than archkeeper (INS-16). For that it reads Claude Code's own list of installed plugins. `init` prints the two commands again where the plugin is missing, and `uninstall` says how to remove it.

The skills now also work for someone who has only the plugin: `/adr` goes on without the template or `docs/decisions.md`, and `/new-feature` does not write the active-feature file where git would pick it up. The skill that drafts fixes for `fix` comes with the plugin too, as `/archkeeper:doctor-fix`.

Only a project that uses the plugin gets a new format of `.archkeeper/config.json`, version 2 with the key `skills`, and an older archkeeper refuses that project. Every other project keeps version 1. `init --skills local` takes the key out and goes back to version 1.

When `update` or `init` removes a kit file, a sidecar beside it that you did not edit goes too, a folder that one of your links leads to stays, and a skill of your own that archkeeper never wrote stays yours after you delete its sidecar.
