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

- **Commands** for notes on your work, for decisions and their reasons, and for a map of your code.
- **Five agents** that plan, review, check security, test and write docs.

After the setup you have the commands twice, in the project and from this plugin. To have them once, run `npx {{brand.npmName}} doctor`: it names the line that takes the plugin out. Or keep the plugin for its agents and for other projects.

## What it runs, sends and fetches

- **It runs one program, {{brand.npmName}}.** The skills `setup`, `doctor-fix` and `sync-design` start it with `npx {{brand.npmName}}`, always in this exact version. npm fetches it from the registry your npm settings name and keeps it in its cache.
- **Some skills ask git** about your project, such as its state or its history. The agent `tester` runs your project's tests.
- **The plugin itself fetches nothing else and sends nothing anywhere.** It has no hooks, no servers and no telemetry.
- **It writes only into the project you are in.**

## Help

[Guide](https://github.com/{{repository}}/blob/main/docs/plugin.md) · [Questions and problems](https://github.com/{{repository}}/issues) · MIT licence

{{brand.disclaimer}}
