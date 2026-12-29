# Skills from the plugin

The skills are files in your project by default. To take them from the Claude Code plugin instead:

```bash
npx archkeeper init --skills plugin
```

- **You install the plugin yourself.** `init` prints the two commands and runs neither. Each person on the project needs the plugin, and `doctor` says when it is missing or too old.
- **The names change:** `/why` becomes `/archkeeper:why`.
- **Your changes stay.** `init` removes only the skill files you did not change. `init --skills local` writes them again.
- **The plugin alone protects nothing.** It has skills and agents, but no guards, hooks, rules or settings. Those always come from `init`.
- **Other coding agents** [can't load the plugin](other-agents.md#known-limits).
