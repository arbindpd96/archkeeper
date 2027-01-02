# The Claude Code plugin

The plugin has two things: the command `/archkeeper:setup`, which [sets a project up inside Claude Code](features.md#set-up-inside-claude-code), and [five agents](features.md#agents). You don't need it: `npx archkeeper` sets up the same project, without the agents.

- **The commands are not in the plugin.** `/why`, `/start` and the others are files in your project, whichever way you set it up. Your team gets them with the repository.
- **The plugin alone protects nothing.** It has no guards, hooks, rules or settings. Those are files in your project too.
- **Each person installs it for themselves,** if they want the agents. Nothing in the project asks them to.
- **Other coding agents** [can't load it](other-agents.md#known-limits).

## Whom you trust

The plugin comes from the main branch of our GitHub repository. Whoever controls that repository decides what you install or update to, and a plugin can run programs on your computer. You get the last released version, and it stays until you update the plugin, unless you turn on automatic updates for it in `/plugin`.

Someone who can change `.claude/settings.json` in your project can give the name `archkeeper` to another source. `setup`, `update` and `check` warn about that. Don't install the plugin there before you know who keeps that source.

## If your project had its commands from the plugin

Up to version 0.3, a project could take its commands from the plugin and offer the plugin to the team. That is gone. **Update the project first, then the plugin:** from version 0.4.0 the plugin has no commands, so a project that still waits for them from there has none. Run `npx archkeeper update` once, and commit the result:

- **The commands become files in your project,** and their names get shorter: `/archkeeper:why` is now `/why`.
- **The offer leaves `.claude/settings.json`.** An entry you changed stays, and `update` names it. For everyone who installed the plugin with `--scope project`, it goes off, and the five agents with it. To have them again, each person runs the two commands that `update` prints.
- **`--skills`, `--offer-plugin` and `--no-offer-plugin` are unknown options now.** A run that passes one stops and writes nothing, so take them out of your scripts.

If you still have an older plugin, you see each command twice. `check` says so and names the two commands that update it. It also says when a project still waits for its commands from the plugin.
