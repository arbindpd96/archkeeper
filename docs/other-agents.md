# Other coding agents

archkeeper is built for Claude Code. Codex, Cursor, GitHub Copilot and Gemini CLI can share the same rules, feature memory and decisions, because these are plain Markdown files.

<p align="center"><img src="media/adapters.gif" alt="archkeeper setup --yes --agents codex,cursor,copilot,gemini lists what each agent reads by its own documentation and says not to count on the guards there; then the GEMINI.md it wrote, which imports AGENTS.md" width="100%"></p>

Where your project has files of one of them, the first `setup` asks whether to set it up too. Otherwise it sets up only Claude Code. To add one yourself, in a script or later, use a flag:

```bash
npx archkeeper setup --yes --agents codex,cursor,copilot,gemini
```

Name only the ones you use. Two of them get files of their own:

- **Gemini CLI** gets a `GEMINI.md` that imports `AGENTS.md`. Text you already have in it stays.
- **Codex and Gemini CLI** get each skill, which is the file behind a slash command, but `/resolve`, `/fix` and `/sync-design` in `.agents/skills/` too, the same file as in `.claude/skills/`. Those three settle the conflicts of an update, draft fixes for what `check` finds and import design tokens, in Claude Code only. A skill of yours with the same name stays as it is.

`update` and `remove` treat these files like every other file of archkeeper.

**Your agent is not here?** [Add your agent](add-your-agent.md) says what works for it already, and how to add it.

## What works where

| Agent          | Rules in `AGENTS.md`                             | archkeeper's skills                               | Guards and memory hooks | Checked               |
| -------------- | ------------------------------------------------ | ------------------------------------------------- | ----------------------- | --------------------- |
| Claude Code    | Yes, through `CLAUDE.md`                         | Yes                                               | Yes                     | Tested                |
| Codex          | Yes                                              | Yes, in `.agents/skills/`, with `--agents codex`  | No                      | Per its documentation |
| GitHub Copilot | Yes, in its cloud agent, its CLI and VS Code     | Yes                                               | Do not count on them    | Per its documentation |
| Cursor         | Yes                                              | Yes                                               | Do not count on them    | Per its documentation |
| Gemini CLI     | Yes, through `GEMINI.md`, with `--agents gemini` | Yes, in `.agents/skills/`, with `--agents gemini` | No                      | Per its documentation |

"Per its documentation" means that we read it in the tool's own documentation on 2026-12-28 and have not run it ourselves. [What other coding agents read](research/other-agents.md) has the sources and the open questions.

## Known limits

- **Untested.** Nobody has tried archkeeper in Codex, Cursor, GitHub Copilot or Gemini CLI yet.
- **No plugin.** Only Claude Code can load archkeeper's [plugin](plugin.md), so the other agents have neither `/archkeeper:setup` nor the plugin's five agents. The commands are files in the project, and they don't need the plugin.
- **No guards.** Without the hooks, an agent is only asked to be careful and to keep the memory up to date. Nothing from archkeeper stops a dangerous command there; only the tool's own approvals do.
- **Cursor** says that it loads Claude Code's hooks. Do not count on archkeeper's there.
- **GitHub Copilot may be blocked by the hooks.** Its CLI and VS Code say that they read `.claude/settings.json`, where the hooks are registered. By its documentation, a hook that fails there denies the action, so the hooks may block Copilot's commands and edits. Its cloud agent does not read that file.
