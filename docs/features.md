# Everything archkeeper adds

Most parts are modules you can leave out: `npx archkeeper modules` lists them. The [presets](../README.md#pick-a-preset) decide which ones you start with.

## Your project's memory

| Part              | What it does                                                                                | Details                                            |
| ----------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Shared rules      | `AGENTS.md` holds your project's rules and commands                                         | [Files](#files)                                    |
| Feature memory    | `/new-feature` and `/handoff` keep the goal, decisions and next step                        | [Memory](memory-and-decisions.md#feature-memory)   |
| Decision records  | `/adr` records a decision, and `/why` finds the reason later                                | [Decisions](memory-and-decisions.md#decisions)     |
| Architecture map  | `/update-map` keeps a list of what exists and where                                         | [Map](memory-and-decisions.md#architecture-map)    |
| Stale-file alerts | Says at the start of a session when the map or the active memory no longer matches the code | [Stale files](memory-and-decisions.md#stale-files) |

## Safety and quality

| Part              | What it does                                                                                                                  | Details                                           |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Safety guards     | Block or ask before dangerous commands and leaked secrets                                                                     | [Guards](guards.md)                               |
| Proof report      | Asks what changed, what was run and what you can check yourself                                                               | [Proof](proof.md)                                 |
| Format on edit    | Formats and lints each file Claude edits, with your own tools                                                                 | [Formatting](format-and-tests.md#format-on-edit)  |
| Standards         | Short rules for TypeScript, JavaScript and Python, loaded only with matching files                                            | [Standards](standards.md)                         |
| Tests before done | Runs the test command you agreed to before Claude finishes, and sends a failure back up to three times; off until you say yes | [Tests](format-and-tests.md#tests-before-done)    |
| Duplicate check   | Tells Claude when a function it just wrote already exists; a hint that never blocks, in the `full` preset only                | [Duplicates](format-and-tests.md#duplicate-check) |

## Commands and other tools

| Part         | What it does                                                                                                    | Details                                                             |
| ------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Health check | `doctor` finds problems in the setup, `CLAUDE.md` and `AGENTS.md`                                               | [Doctor](doctor.md)                                                 |
| Guided fixes | `/doctor-fix` drafts a fix for what `doctor` finds in your memory files; you approve each diff in your terminal | [Guided fixes](doctor.md#fix-what-it-finds)                         |
| Conflicts    | `/resolve` settles the conflicts an update left, one file at a time, and writes only after your yes             | [Updates](update-and-uninstall.md#when-both-changed-the-same-lines) |
| Inspect      | Lists what a downloaded project would run, allow or send, before you open it                                    | [Inspect](inspect.md)                                               |
| Other agents | Shares the rules with Codex, Cursor, Copilot and Gemini CLI                                                     | [Other agents](other-agents.md)                                     |

## The guided start

`npx archkeeper init --guided` is for people new to coding agents. It asks what you are building, how much the agent should keep track of and, only where it finds files of another coding agent, whether you use that one too. It uses the usual defaults for the rest.

When you then say `start` in Claude Code, Claude walks you through one small change, tells you what it changed and checked, and saves your notes in `docs/features/first-task/MEMORY.md`.

## Files

The default setup of a TypeScript project:

```text
your-project/
├── CLAUDE.md                        Claude Code's entry point; imports AGENTS.md
├── AGENTS.md                        one set of rules for AI tools, with your project's commands
├── eslint.config.mjs                only without a linter; ruff.toml in a Python project
├── .gitignore, .gitattributes       a marked block in each
├── .claude/
│   ├── settings.json                permissions and hook registration
│   ├── hooks/archkeeper/            guards, session memory, format on edit
│   ├── rules/archkeeper/            the standards for your languages
│   └── skills/                      /new-feature  /handoff  /why  /adr  /update-map  /resolve  /doctor-fix
├── docs/
│   ├── architecture.md              the living map: what exists and where
│   ├── decisions.md, adr/           why things are the way they are
│   ├── glossary.md, mistakes.md     your project's terms, and what not to try again
│   └── features/<name>/MEMORY.md    goal, decisions, done, next step
└── .archkeeper/                     your choices, and a record of what was installed
```

Commit them all, so that your team gets the same setup. Git ignores the parts that are only for your computer. With `--agents`, Codex and Gemini CLI get [files of their own](other-agents.md) too.
