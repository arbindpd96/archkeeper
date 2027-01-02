# archkeeper for Claude Code

Sets up your project for Claude Code with one command: rules it reads at every start, notes the next session starts from, and safety checks that block many dangerous commands. You see the plan first.

Install the plugin inside Claude Code, then start the setup:

```text
/plugin install archkeeper --marketplace arbindpd96/archkeeper
/archkeeper:setup
```

It shows what it would add, asks which size you want, and writes only after your yes. Then restart Claude Code: the safety checks, which archkeeper calls guards on its screens, work only after that. They also block edits that seem to hold a secret key. They are a safety net, not full protection.

**In a team, one person does this and commits the new files.** The others only pull. They get everything, the commands too, with short names such as `/start`. They need Node.js, but not this plugin.

**The plugin alone protects nothing.** The safety checks, the rules and the settings are files in your project, and only the setup writes them. To take them out again, run `npx archkeeper@0.4.0 remove` in a terminal. It keeps what you changed.

## What is in the plugin

- **The command `/archkeeper:setup`.** It brings all other commands into your project: for notes on your work, for decisions and their reasons, and for a map of your code.
- **Five agents** that plan, review, check security, test and write docs.

Keep the plugin for its agents and for setting up other projects. Your project works without it.

## What it runs, sends and fetches

- **It runs one program, archkeeper.** The skill `setup` starts it with `npx archkeeper@0.4.0`, always in this exact version. npm fetches it from the registry your npm settings name and keeps it in its cache.
- **The setup asks git** whether it could undo the change. The agent `tester` runs your project's tests.
- **The plugin itself fetches nothing else and sends nothing anywhere.** It has no hooks, no servers and no telemetry.
- **It writes only into the project you are in.**

## Help

[Guide](https://github.com/arbindpd96/archkeeper/blob/main/docs/plugin.md) · [Questions and problems](https://github.com/arbindpd96/archkeeper/issues) · MIT licence

Independent community project; not affiliated with, endorsed by, or sponsored by Anthropic. Claude and Claude Code are trademarks of Anthropic, PBC.
