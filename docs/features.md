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

| Part               | What it does                                                                                                                  | Details                                           |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Safety guards      | Block or ask before dangerous commands and leaked secrets                                                                     | [Guards](guards.md)                               |
| Permission presets | `strict` asks before a push or a release; `relaxed` lets the checks you confirmed run without asking                          | [Presets](guards.md#permission-presets)           |
| Proof report       | Asks what changed, what was run and what you can check yourself                                                               | [Proof](proof.md)                                 |
| Format on edit     | Formats and lints each file Claude edits, with your own tools                                                                 | [Formatting](format-and-tests.md#format-on-edit)  |
| Standards          | Short rules for TypeScript, JavaScript and Python, loaded only with matching files                                            | [Standards](standards.md)                         |
| Tests before done  | Runs the test command you agreed to before Claude finishes, and sends a failure back up to three times; off until you say yes | [Tests](format-and-tests.md#tests-before-done)    |
| Duplicate check    | Tells Claude when a function it just wrote already exists (59% found in our test); a hint that never blocks, in `full` only   | [Duplicates](format-and-tests.md#duplicate-check) |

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

<p align="center"><img src="media/guided.gif" alt="archkeeper init --guided sets the project up and says to open Claude Code and say start; then the four steps Claude will follow" width="100%"></p>

## Set up inside Claude Code

You can also start from our [Claude Code plugin](plugin.md). Type these two lines in Claude Code, in your project:

```text
/plugin install archkeeper --marketplace arbindpd96/archkeeper
/archkeeper:setup
```

Claude shows what would be new, asks which [size](../README.md#pick-a-preset) you want, and writes only after your yes. Then restart Claude Code, since the guards work only after that. You need Node.js, as for `init`.

Then commit the new files. In a team, the others only pull: they get everything, the commands too, such as `/new-feature`, and need nothing but Node.js.

You yourself now have the commands twice, in the project and from the plugin. To have them once, run `npx archkeeper doctor`: it names the line that takes the plugin out. Or keep the plugin for its five agents and for setting up other projects.

## Choose parts in a script

For a new project, `init` takes the preset with `--preset small|medium|full`, and adds or leaves out single parts with `--modules=+knowledge,-format-on-edit`. In a project that is set up, use [`modules enable` and `modules disable`](update-and-uninstall.md#turn-parts-on-or-off). Format on edit needs a formatter or linter in your project. Add `--dry-run` to only look: it prints the plan and what would change in the files you have.

## Agents

The [Claude Code plugin](plugin.md) brings five agents. `init` does not write them into your project, so install the plugin yourself. These two commands install it for you alone, in this project:

```bash
claude plugin marketplace add arbindpd96/archkeeper
claude plugin install archkeeper@archkeeper --scope local
```

Then start a session as one of them, and tell it what to look at:

```bash
claude --agent archkeeper:reviewer
```

| Agent               | What it does                                                 | What it can use                   |
| ------------------- | ------------------------------------------------------------ | --------------------------------- |
| `planner`           | Plans a change that spans several files, before any code     | Reads only                        |
| `reviewer`          | Looks for bugs, missing tests and changes nobody asked for   | Reads only                        |
| `security-reviewer` | Looks for security holes in a change                         | Reads only                        |
| `tester`            | Writes missing tests, runs them and explains failures        | Reads, edits and runs commands    |
| `docs`              | Brings the README and guides in line with what the code does | Reads and edits, but has no shell |

- **Give the reviewer the goal and the change.** It cannot run git, so it knows only what it is given and the files as they are now.
- **Some limits are only instructions.** `tester` is told to change only tests, and `docs` only documents. Nothing stops them.

## Team settings

If your project takes its skills from the plugin, you can offer the plugin to everyone who works on it:

```bash
npx archkeeper init --skills plugin --offer-plugin
```

This writes the offer into `.claude/settings.json`; commit that file. **Claude Code shows your teammates no question.** Once they trust the folder, it adds the plugin's marketplace, and each of them still runs one command:

```bash
claude plugin install archkeeper@archkeeper --scope project
```

`init --no-offer-plugin` takes the offer back. The plugin alone has no guards, hooks, rules or settings: [more about it](plugin.md).

<p align="center"><img src="media/team-settings.gif" alt="archkeeper init --skills plugin --offer-plugin names the file to commit, then shows the two entries it wrote" width="100%"></p>

## Design tokens

A design token is a design value with a name, such as `color.brand` for `#3366ff`. archkeeper reads them from `docs/design/design.tokens.json`, in the open [DTCG format](https://www.designtokens.org/).

```bash
npx archkeeper tokens validate
npx archkeeper tokens import export.json
```

- **`validate`** names the file and line of each mistake, and changes nothing.
- **`import`** takes an export from your design tool in the same format. It shows what it would add, change and keep, asks, and saves a backup before it writes. It never removes a token, and it lists what it does not understand. We have not tried a real export from Figma yet.

<p align="center"><img src="media/design-tokens.gif" alt="archkeeper tokens validate names the line of a mistyped token; tokens import lists what it adds, changes and keeps" width="100%"></p>

To let Claude use the tokens, turn the module on. It is in no preset, and adds at most 60 tokens to every session:

```bash
npx archkeeper modules enable design-system
```

You get a table of your tokens in `docs/design/DESIGN.md`, a rule for user interface files, the hint below, and `/sync-design`, which imports an export together with you. The token file starts empty. If you write tokens by hand, run `npx archkeeper update` afterwards to renew the table. To turn it all off: `npx archkeeper modules disable design-system`.

## Hardcoded design values

With the `design-system` module on, a hook looks at what Claude adds to a style sheet or a component. When a colour, size, duration or font equals one of your tokens, it tells Claude the token's name:

```text
"#3366ff" in "button.css:2" equals the token "color.brand"
```

- **It only advises.** It blocks nothing, and Claude decides.
- **It misses some.** On edits we wrote ourselves, it found the right token for 45 of 59 fixed values, and never named a wrong one. It gave a needless hint on 1 of 100 ordinary edits.
- **It gives no hint** when Claude writes an existing file again as a whole, in `.css.ts` files, for the fallback in `var(--name, …)`, or for a token whose name holds a space or an accent.
- **It compares only the same notation.** A size in `px` does not match a token in `rem`, for example.

## Files

The default setup of a TypeScript project:

```text
your-project/
├── CLAUDE.md                        Claude Code's entry point; imports AGENTS.md
├── AGENTS.md                        one set of rules for AI tools, with your project's commands
├── eslint.config.mjs                only without a linter; ruff.toml in a Python project
├── .gitignore, .gitattributes       a marked block in each
├── .prettierignore                  a marked block, only where you use Prettier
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
