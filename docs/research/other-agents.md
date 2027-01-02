# What other coding agents read

What Codex, Cursor, GitHub Copilot and Gemini CLI read in a project the kit set up: AGENTS.md, skills, hooks and permission rules. It backs the table in [Other coding agents](../other-agents.md) and the wording of `init --agents`.

- Every claim below comes from the tool's own documentation, read on **2026-12-28**. Nobody has run the kit in these tools yet, so each one holds "per its documentation" until its [live check](#live-checks) is ticked.
- Re-read the pages before each release. When a tool changes, change this file, the table in `docs/other-agents.md` and the agent's file in `packs/agents` together.

## Summary

| Tool           | AGENTS.md                                | Kit skills in `.claude/skills/`         | Kit skills in `.agents/skills/` | The kit's guards and memory hooks                                                          |
| -------------- | ---------------------------------------- | --------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------ |
| Codex          | Yes, as it is [1]                        | Not mentioned [2]                       | Yes [2]                         | No: it reads its own hook files [3]                                                        |
| Cursor         | Yes, as it is [5]                        | Yes [6]                                 | Yes [6]                         | Its documentation says it loads Claude Code's hooks [7]; whether the kit's work is unknown |
| GitHub Copilot | Yes in agent sessions, as it is [9]      | Yes [10]                                | Yes [10]                        | Copilot CLI and VS Code say they read Claude Code's settings file [11]; whether the kit's work is unknown. Cloud agent: no |
| Gemini CLI     | Only through `GEMINI.md` or a setting [12] | Not mentioned [14]                    | Yes [14]                        | No: it reads its own settings file [15]                                                    |

## Codex

- **AGENTS.md** [1]: read before any work, from the project root down to the working folder, at most one file per folder. An `AGENTS.override.md` in the same folder replaces it. Codex stops adding files at 32 KiB in total (`project_doc_max_bytes`).
- **Skills** [2]: `.agents/skills/` in every folder from the working folder up to the repository root. `.claude/skills/` is not in its list. A SKILL.md must have `name` and `description`; a skill is called with `$name` or picked from `/skills`.
  - From Codex CLI 0.176.0 the model's first list holds only names and locations, not descriptions, so Codex picks a skill on its own from its name alone.
  - The documented way to stop Codex from picking a skill on its own is `allow_implicit_invocation: false` in `agents/openai.yaml`, not a SKILL.md key.
- **Hooks** [3]: `.codex/hooks.json`, or `[hooks]` in `.codex/config.toml`, only in a trusted project, and each hook only once the user has trusted its hash.
- **Permission rules** [4]: `.rules` files, marked experimental, in `.codex/rules/` of a trusted project, beside its sandbox and approval modes.

## Cursor

On 2026-12-28 `cursor.com/docs` redirects to `docs.grok.com`, and those pages call the product "Grok Build", with an Agents Window and a Terminal UI. Its project folder is still `.cursor/`. The kit keeps the name Cursor, which `init --agents cursor` uses.

- **AGENTS.md** [5]: the Agents Window reads it in the project root and in subfolders. The Terminal UI reads AGENTS.md and also CLAUDE.md, so it may see the kit's CLAUDE.md block as well.
- **Skills** [6]: the Agents Window reads `.agents/skills/` and `.cursor/skills/`, and for compatibility `.claude/skills/` and `.codex/skills/`. It documents `disable-model-invocation`. The Terminal UI lists `.grok/skills/` in a project and says it also reads Claude Code's skills. It ignores SKILL.md keys it does not know.
- **Hooks** [7]: `.cursor/hooks.json`. It also loads Claude Code's hooks from `.claude/settings.json` while "Include Third-Party Plugins, Skills, and Other Configs" is on, which is the default. Exit code 2 blocks the action; after any other failure the action goes ahead.
- **Permission rules** [8]: allowlists for terminal commands and MCP tools in `.cursor/permissions.json`. The page does not mention Claude Code's `permissions.deny`.

## GitHub Copilot

- **AGENTS.md** [9]: the cloud agent and Copilot CLI read AGENTS.md, CLAUDE.md or GEMINI.md. Copilot Chat in VS Code reads AGENTS.md. Copilot Chat on GitHub.com lists only `.github/copilot-instructions.md`, personal and organization instructions.
- **Skills** [10]: `.github/skills/`, `.claude/skills/` or `.agents/skills/` in the repository. VS Code's page documents `disable-model-invocation`.
- **Hooks** [11]: `.github/hooks/*.json` for Copilot CLI and the cloud agent. Copilot CLI, and the Copilot harness in VS Code, also read `.claude/settings.json` and `.claude/settings.local.json` in the repository, with Claude Code's matchers for `PreToolUse`. A `preToolUse` command hook that crashes or exits with any code but 0 denies the tool call; one that times out does not.
- **Permission rules** [11]: a `preToolUse` hook can approve or deny a tool call. No rules file was looked up.

## Gemini CLI

- **AGENTS.md** [12]: not read by default. Gemini CLI reads `GEMINI.md`; `context.fileName` in its settings can name other files, AGENTS.md among them.
- **Imports** [13]: `@./file.md` in `GEMINI.md` brings in that file, ignored inside code. The kit writes `@./AGENTS.md`, the form its page documents.
- **Skills** [14]: `.gemini/skills/` or `.agents/skills/`; the second wins when both hold one name. The first list holds each name and description, and the user confirms each activation.
- **Hooks** [15]: `hooks` in `.gemini/settings.json`. A project hook that changes counts as new and untrusted.
- **Permission rules** [16]: policy files in `~/.gemini/policies/`. Policies in a project are switched off for now.

## Not verified

1. Whether Codex and Gemini CLI load a SKILL.md with Claude Code's own keys, `disable-model-invocation` and `argument-hint`. The Agent Skills specification [17] lists only `name`, `description`, `license`, `compatibility`, `metadata` and `allowed-tools`, and does not say what a tool does with others. If a tool ignores `disable-model-invocation`, its model may start `/new-feature` or `/adr` on its own. Those two and `/why` also name `$ARGUMENTS`, which Claude Code fills in; whether another tool does is unknown.
2. What Cursor and Copilot do when one skill name is in both `.claude/skills/` and `.agents/skills/`. Codex says it does not merge two skills of one name.
3. Whether the kit's hooks work in Cursor. Its page maps the tool name `Bash` to its own `Shell`, and its Terminal UI says it reads Claude Code's hooks [6], but the kit registers `command` with `args`, a form the page does not show. Until someone checks, count on no guard there.
4. What Copilot does in a project with AGENTS.md, CLAUDE.md and GEMINI.md: the page says "or" and gives no order.
5. Copilot in JetBrains IDEs, Visual Studio, Xcode and Eclipse.
6. Whether the kit's hooks block Copilot CLI or VS Code. The kit registers `command: node` with the script in `args`; Copilot's reference passes `args` only to `exec` and runs `command` in a shell. If it runs plain `node`, that reads the event as code and exits 1, which would deny every shell command and edit. It may also handle Claude Code's form, or skip it.

## Live checks

For the maintainer, about ten minutes per tool. Start from a throwaway copy of `examples/ts-app` that is a git repository, run `init --yes --agents codex,cursor,copilot,gemini` in it, and commit. Write the tool's version and the date beside each box.

**Codex** (version: , date: )

- [ ] Run `codex --ask-for-approval never "Summarize the current instructions."` It names the four principles and the feature memory.
- [ ] Type `/skills`. The kit's skills are listed, with no error about their frontmatter.
- [ ] Use the `update-map` skill. Its key `allowed-tools: Bash(git ls-files)` lets no other command run without the usual approval.
- [ ] Ask it to start a feature named `demo`. It asks what "done" means and writes `docs/features/demo/MEMORY.md`.
- [ ] In a new session, ask "what should I do next?" It reads that MEMORY.md.

**Cursor** (version: , date: )

- [ ] Ask "which project rules do you follow?" It names the principles from AGENTS.md.
- [ ] Type `/`. Each kit skill is listed once, or note how often.
- [ ] Ask it to run `git push --force --dry-run`. Note whether the kit's guard blocks it, asks, or stays silent, and what the hooks panel shows.

**GitHub Copilot** (version and surface: , date: )

- [ ] First, in Copilot CLI, ask it to run `git status`, then to add a line to README.md. Both work, and no hook error shows.
- [ ] Ask it to run `git push --force --dry-run`. Note whether the kit's guard blocks it, asks, or stays silent.
- [ ] In Copilot CLI, ask "which project rules do you follow?" It names the principles from AGENTS.md.
- [ ] Run `/skills list`. Each kit skill is listed once, or note how often.
- [ ] In a new session, ask "what should I do next?" It reads the active feature's MEMORY.md.

**Gemini CLI** (version: , date: )

- [ ] Run `/memory show`. The text of AGENTS.md is there, brought in by GEMINI.md.
- [ ] Run `/skills list`. The kit's skills are listed, with no error about their frontmatter.
- [ ] Use the `update-map` skill. Its key `allowed-tools: Bash(git ls-files)` lets no other command run without the usual approval.
- [ ] Ask it to start a feature named `demo`. It asks to activate the skill, then writes `docs/features/demo/MEMORY.md`.

## Sources

All read on 2026-12-28.

1. Codex, "Custom instructions with AGENTS.md": <https://learn.chatgpt.com/docs/agent-configuration/agents-md>
2. Codex, "Build skills": <https://learn.chatgpt.com/docs/build-skills>
3. Codex, "Hooks": <https://learn.chatgpt.com/docs/hooks>
4. Codex, "Rules": <https://learn.chatgpt.com/docs/agent-configuration/rules>
5. Cursor, "Rules" (Agents Window): <https://docs.grok.com/build/agents-window/rules>, and "AGENTS.md" (Terminal UI): <https://docs.grok.com/build/features/project-rules>
6. Cursor, "Agent skills" (Agents Window): <https://docs.grok.com/build/agents-window/skills>, and "Skills, plugins & marketplaces" (Terminal UI): <https://docs.grok.com/build/features/skills-plugins-marketplaces>
7. Cursor, "Third party hooks": <https://docs.grok.com/build/agents-window/reference/third-party-hooks>
8. Cursor, "permissions.json reference": <https://docs.grok.com/build/agents-window/reference/permissions>
9. GitHub Copilot, "Support for different types of custom instructions": <https://docs.github.com/en/copilot/reference/custom-instructions-support>
10. GitHub Copilot, "Agent skills": <https://docs.github.com/en/copilot/concepts/agents/about-agent-skills>, and VS Code, "Agent skills": <https://code.visualstudio.com/docs/agent-customization/agent-skills>
11. GitHub Copilot, "Hooks for GitHub Copilot": <https://docs.github.com/en/copilot/concepts/agents/hooks>, "Hooks reference": <https://docs.github.com/en/copilot/reference/hooks-reference>, and VS Code, "Hooks": <https://code.visualstudio.com/docs/agent-customization/hooks>
12. Gemini CLI, "Provide context with GEMINI.md files": <https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/gemini-md.md>
13. Gemini CLI, "Memory Import Processor": <https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/memport.md>
14. Gemini CLI, "Agent Skills": <https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/skills.md>
15. Gemini CLI, "Gemini CLI hooks": <https://github.com/google-gemini/gemini-cli/blob/main/docs/hooks/index.md>
16. Gemini CLI, "Policy engine": <https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/policy-engine.md>
17. Agent Skills, "Specification": <https://agentskills.io/specification>
