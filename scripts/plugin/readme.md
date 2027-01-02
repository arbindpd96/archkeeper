# {{brand.displayName}} for Claude Code

A setup tool for your project. Install the plugin inside Claude Code, then start the setup:

```text
/plugin install {{brand.pluginName}} --marketplace {{repository}}
/{{brand.pluginName}}:setup
```

It shows what it would add, asks which size you want, and writes only after your yes. Then restart Claude Code. Your project has rules that Claude reads at every start, notes that the next session starts from, and guards that block many dangerous commands and edits that seem to hold a secret key. They are a safety net, not full protection.

**In a team, one person does this and commits the new files.** The others only pull. They get everything, the commands too, with short names such as `/new-feature`. They need Node.js, but not this plugin.

**The plugin alone protects nothing.** The guards, the rules and the settings are files in your project, and only the setup writes them. To take them out again, run `npx {{brand.npmName}} uninstall` in a terminal. It keeps what you changed.

## What is in the plugin

- **The command `/{{brand.pluginName}}:setup`.** It brings all other commands into your project: for notes on your work, for decisions and their reasons, and for a map of your code.
- **Five agents** that plan, review, check security, test and write docs.

Keep the plugin for its agents and for setting up other projects. Your project works without it.

## What it runs, sends and fetches

- **It runs one program, {{brand.npmName}}.** The skill `setup` starts it with `npx {{brand.npmName}}`, always in this exact version. npm fetches it from the registry your npm settings name and keeps it in its cache.
- **The setup asks git** whether it could undo the change. The agent `tester` runs your project's tests.
- **The plugin itself fetches nothing else and sends nothing anywhere.** It has no hooks, no servers and no telemetry.
- **It writes only into the project you are in.**

## Help

[Guide](https://github.com/{{repository}}/blob/main/docs/plugin.md) · [Questions and problems](https://github.com/{{repository}}/issues) · MIT licence

{{brand.disclaimer}}
