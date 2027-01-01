# Skills from the plugin

The skills are files in your project by default. To take them from the Claude Code plugin instead:

```bash
npx archkeeper init --skills plugin
```

- **You install the plugin yourself.** `init` prints the two commands and runs neither. They install it for you alone (`--scope local`), unless the project offers the plugin. Each person on the project needs it, and `doctor` says when it is missing or too old.
- **The names change:** `/why` becomes `/archkeeper:why`.
- **Your changes stay.** `init` removes only the skill files you did not change. `init --skills local` writes them again.
- **The plugin alone protects nothing.** It has skills and agents, but no guards, hooks, rules or settings. Those always come from `init`, which you can also [start inside Claude Code](features.md#set-up-inside-claude-code) with `/archkeeper:setup`.
- **Other coding agents** [can't load the plugin](other-agents.md#known-limits).

## Offer it to everyone on the project

`init` asks once whether to offer the plugin to everyone who works on the project. Without a terminal, a flag says yes; `--yes` alone never does:

```bash
npx archkeeper init --skills plugin --offer-plugin
```

It adds the plugin's marketplace to `extraKnownMarketplaces` and the plugin to `enabledPlugins` in `.claude/settings.json`. Commit that file. A marketplace is a list of plugins that Claude Code can install from; ours is our GitHub repository.

- **What a teammate gets:** once they have trusted the folder, not before, Claude Code adds the marketplace for them. To install the plugin they run one command, `claude plugin install archkeeper@archkeeper --scope project`. Without it, `/reload-plugins` loads the plugin for that session, and a `claude -p` or CI run in a trusted folder can load it too. By Claude Code's documentation it may also load in the first session after the trust, once the marketplace is fetched; we have not tried that. Until they install it, `/plugin` shows a line under Errors that says so.
- **Which version:** the last released one at the time they install. It stays until they update the plugin, unless they turn on automatic updates for the marketplace in `/plugin`. That switch also writes to `.claude/settings.json`, so if you commit it, it counts for the whole team.
- **Whom you trust:** the plugin comes from the main branch of our GitHub repository, and no version is pinned. Whoever controls that repository decides what your teammates install or update to, and a plugin can run programs on their machines. Whoever can change `.claude/settings.json` in your project can name another source, and Claude Code then fetches from there. Look at changes to that file; `doctor` warns when the name `archkeeper` leads elsewhere.
- **One person does not want it:** they set `"archkeeper@archkeeper": false` under `enabledPlugins` in their `.claude/settings.local.json`. In `~/.claude/settings.json` it does not help, since the project's settings win.
- **Take it back:** run `init --no-offer-plugin`, or set `offerPlugin` to `false` in `.archkeeper/config.json` and run `update`. `init --skills local` and `uninstall` take it out too. Only what `init` wrote goes; an entry you changed stays, and the command says so. The plugin then goes off for everyone who installed it with `--scope project`, so they run the commands that `init` prints again. The marketplace and the plugin's files stay on machines that have them.
- **Your own entries stay.** When the project's settings name another source for the marketplace `archkeeper`, or switch the plugin off, `init` leaves that as it is, adds nothing, and says so. `doctor` says it too. Don't install the plugin before you know who keeps that other source.
