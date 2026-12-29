---
'archkeeper': minor
---

`init --skills plugin` takes the kit's skills from the Claude Code plugin instead of from files in the project; `--skills local` stays the default. The choice is in the config, so changing it there and running `update` does the same. Both remove only the skill files that are still exactly as the kit wrote them, in `.claude/skills/` and `.agents/skills/`. A file you changed stays and is reported, and switching back writes the others again. `init` prints the two commands that install the plugin, which each person on the project runs, and starts neither. The project's texts and the hooks then name the skills as the plugin does, such as `/archkeeper:handoff`. The guards, hooks, rules and settings stay in the project in both forms. Other coding agents cannot load the plugin, so they lose the skills.

`doctor` warns about each kit skill that is there twice, from the project and from the installed plugin (INS-16). For that it reads Claude Code's own list of installed plugins.

The skills now also work for someone who has only the plugin: `/adr` goes on without the template or `docs/decisions.md`, and `/new-feature` does not write the active-feature file where git would pick it up.

`.archkeeper/config.json` moves to format 2, which adds the key `skills`. A config without it means `local`, and `init` or `update` moves it. An older archkeeper then refuses the project. The way back is git, or the backup the run made.
