# Everything archkeeper adds

archkeeper sets up your project for Claude Code with rules, notes and safety checks. You can leave most parts out: `npx archkeeper parts` lists them. The [size](../README.md#pick-a-size) decides which ones you start with.

## The start screen

`npx archkeeper` looks at the folder you are in and asks what you would like to do. It never writes before your yes.

| Your project              | You see                                                                   | You choose from                                                                  |
| ------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| is not set up yet         | The languages and tools it found, and whether you use git here            | Set up this project · Look first, change nothing · Scan a project you downloaded |
| is set up with archkeeper | The version, the size, how many parts are on, and files that wait for you | Check · Update · Turn parts on or off · Remove                                   |

In the older Windows console, the arch and the signs are drawn with plain characters such as `#` and `V`. Windows Terminal and VS Code show the full ones.

`npx archkeeper help` lists the commands, and `npx archkeeper help all` says everything.

If you use a screen reader, set `NO_COLOR=1`. The pages are then text only, and nothing moves.

## Your project's memory

| Part              | What it does                                                                                                                                              | Details                                            |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Shared rules      | `AGENTS.md` holds your project's rules and commands                                                                                                       | [Files](#files)                                    |
| Feature memory    | `/start` and `/save` keep the goal, decisions and next step; when Claude Code shortens a long conversation, archkeeper asks for a summary that keeps them | [Memory](memory-and-decisions.md#feature-memory)   |
| Decision records  | `/decide` records a decision, and `/why` finds the reason later                                                                                           | [Decisions](memory-and-decisions.md#decisions)     |
| Architecture map  | `/map` keeps a list of what exists and where                                                                                                              | [Map](memory-and-decisions.md#architecture-map)    |
| Stale-file alerts | Says at the start of a session when the map or the active memory no longer matches the code                                                               | [Stale files](memory-and-decisions.md#stale-files) |

## Safety and quality

| Part               | What it does                                                                                                                                                     | Details                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Safety checks      | Block many dangerous commands and likely secrets, and ask before others, such as one that deletes a database; also called guards                                 | [Guards](guards.md)                               |
| Permission presets | `strict` asks before a push or a release; `relaxed` lets the checks you confirmed run without asking                                                             | [Presets](guards.md#permission-presets)           |
| Proof              | Asks Claude to run a check before it stops, and to say what changed, what ran and what you can check yourself                                                    | [Proof](proof.md)                                 |
| Format on edit     | Formats and lints each file Claude edits, with your own tools                                                                                                    | [Formatting](format-and-tests.md#format-on-edit)  |
| Standards          | Short rules for TypeScript, JavaScript and Python, loaded only with matching files                                                                               | [Standards](standards.md)                         |
| Tests before done  | Runs the test command you agreed to before Claude finishes, and sends a failure back up to three times; off until you say yes                                    | [Tests](format-and-tests.md#tests-before-done)    |
| Duplicate check    | Gives Claude a list of your functions, classes and types, and a hint when one it just wrote already exists (59% found in our test); never blocks, in `full` only | [Duplicates](format-and-tests.md#duplicate-check) |

## Commands and other tools

| Part         | What it does                                                                                            | Details                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Check        | `check` finds problems in the setup, `CLAUDE.md` and `AGENTS.md`                                        | [Check](check.md)                                                |
| Guided fixes | `/fix` drafts a fix for what `check` finds in your memory files; you approve each diff in your terminal | [Guided fixes](check.md#fix-what-it-finds)                       |
| Conflicts    | `/resolve` settles the conflicts an update left, one file at a time, and writes only after your yes     | [Updates](update-and-remove.md#when-both-changed-the-same-lines) |
| Scan         | `scan` lists what a downloaded project would run, allow or send, before you open it                     | [Scan](scan.md)                                                  |
| Other agents | Shares the rules with Codex, Cursor, Copilot and Gemini CLI                                             | [Other agents](other-agents.md)                                  |

## The guided start

`npx archkeeper setup --guided` is for people new to coding agents. It asks what you are building, how much the agent should keep track of and, only where it finds files of another coding agent, whether you use that one too. It uses the usual defaults for the rest.

When you then type the plain word `start` in Claude Code, without a slash, Claude walks you through one small change, tells you what it changed and checked, and saves your notes in `docs/features/first-task/MEMORY.md`.

<p align="center"><img src="media/guided.gif" alt="archkeeper setup --guided sets the project up and says to open Claude Code and say start; then the four steps Claude will follow" width="100%"></p>

## Set up inside Claude Code

You can also start from our [Claude Code plugin](plugin.md). Type these two lines in Claude Code, in your project:

```text
/plugin install archkeeper --marketplace arbindpd96/archkeeper
/archkeeper:setup
```

Before version 2.1.339, Claude Code asks you to confirm the install. Then Claude shows what would be new, asks which [size](../README.md#pick-a-size) you want, and writes only after your yes. Then restart Claude Code, since the guards work only after that. You need Node.js, as for `npx archkeeper`.

Then commit the new files. In a team, the others only pull: they get everything, the commands too, such as `/start`, and need nothing but Node.js.

Keep the plugin for its [five agents](#agents) and for setting up other projects, or take it out again: the project works without it.

## Choose parts in a script

For a new project, `setup` takes the size with `--preset small|medium|full`, and adds or leaves out single parts with `--parts=+knowledge,-format-on-edit`. In a project that is set up, use [`parts on` and `parts off`](update-and-remove.md#turn-parts-on-or-off). Format on edit needs Prettier, Biome, Ruff or Go in your project. Add `--dry-run` to only look: it prints the plan and what would change in the files you have.

## Agents

The [Claude Code plugin](plugin.md) brings five agents. `setup` does not write them into your project, so install the plugin yourself. These two commands install it for you alone, in this project:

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

## Design tokens

A design token is a design value with a name, such as `color.brand` for `#3366ff`. archkeeper reads them from `docs/design/design.tokens.json`, in the open [DTCG format](https://www.designtokens.org/).

```bash
npx archkeeper design check
npx archkeeper design import export.json
```

- **`design check`** names the file and line of each mistake, and changes nothing.
- **`design import`** takes an export from your design tool in the same format. It shows what it would add, change and keep, asks, and saves a backup before it writes. It never removes a token, and it lists what it does not understand. We have not tried a real export from Figma yet.

<p align="center"><img src="media/design.gif" alt="archkeeper design check names the line of a mistyped token; design import lists what it adds, changes and keeps" width="100%"></p>

To let Claude use the design tokens, turn the part on. No size includes it, and Claude then reads at most 60 tokens more in every session:

```bash
npx archkeeper parts on design-system
```

You get a table of your tokens in `docs/design/DESIGN.md`, a rule for user interface files, the hint below, and `/sync-design`, which imports an export together with you. The token file starts empty. If you write tokens by hand, run `npx archkeeper update` afterwards to renew the table. To turn it all off: `npx archkeeper parts off design-system`.

## Hardcoded design values

With the part `design-system` on, a hook looks at what Claude adds to a style sheet or a component. When a colour, size, duration or font equals one of your tokens, it tells Claude the token's name:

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
│   ├── hooks/archkeeper/            guards, session memory, format on edit, end of a turn
│   ├── rules/archkeeper/            the standards for your languages
│   └── skills/                      /start  /save  /why  /decide  /map  /resolve  /fix
├── docs/
│   ├── architecture.md              a first map of your folders, which /map completes
│   ├── decisions.md, adr/           why things are the way they are
│   ├── glossary.md, mistakes.md     your project's terms, and what not to try again
│   └── features/<name>/MEMORY.md    goal, decisions, done, next step
└── .archkeeper/                     your choices, and a record of what was installed
```

The commands in `AGENTS.md` come from your project's own files: build, test, lint, format and type check, for TypeScript, JavaScript, Python, Rust, Go, .NET, Java, Zig, Ruby and PHP, and from a `Makefile`, `justfile` or `Taskfile.yml`. It looks only in the main folder of your project, and names only what the files there show. A target in a `Makefile` to test, lint or format that has the name of a file or folder beside it counts only where `.PHONY` lists it, since `make` runs nothing otherwise. In an npm, pnpm or Yarn workspace where two or more packages have tests, one more line can say how to test a single one, and Claude then reads about 30 tokens more in every session.

| Your project has                                                | `AGENTS.md` names                           | Why                                                 |
| --------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------- |
| `go.mod` and a `main.go`                                        | `go build ./...`, `go test ./...`           | The files of the language show both                 |
| The same, and a `Makefile` with `test`                          | `go build ./...`, `make test`               | Your own target comes before our guess              |
| A `test` script in `package.json`, and a `Makefile` with `test` | `npm run test`                              | Your script comes before both                       |
| A `test` script, and a `Cargo.toml`                             | `npm run test`                              | Nothing shows that you run the Rust tests           |
| The same, and `cargo test` in the README                        | `npm run test`, `cargo build`, `cargo test` | Now something does, and each row names its language |
| `pytest`, and a `Cargo.toml` that maturin builds                | `pytest`                                    | The Rust code is the inside of the Python package   |

Commit them all, so that your team gets the same setup. Git ignores the parts that are only for your computer. With `--agents`, Codex and Gemini CLI get [files of their own](other-agents.md) too.
