<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/banner-dark.svg">
    <img src="docs/media/banner-light.svg" alt="archkeeper" width="760">
  </picture>
</p>

<h3 align="center">Help Claude Code remember your project and avoid dangerous commands.</h3>

<p align="center">
  <a href="https://www.npmjs.com/package/archkeeper"><img src="https://img.shields.io/npm/v/archkeeper?label=npm&color=cb3837" alt="npm version"></a>
  <a href="https://github.com/arbindpd96/archkeeper/actions/workflows/ci.yml"><img src="https://github.com/arbindpd96/archkeeper/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f80ed" alt="License: MIT"></a>
  <a href="docs/adr/0011-single-package.md"><img src="https://img.shields.io/badge/runtime%20deps-0-2ea043" alt="Zero runtime dependencies"></a>
  <a href="docs/ROADMAP.md"><img src="https://img.shields.io/badge/status-pre--release-f59e0b" alt="Status: pre-release"></a>
</p>

<p align="center">
  One command adds plain text files to your project.<br>
  You can read and edit all of them, and your own edits are never overwritten.
</p>

> [!NOTE]
> **archkeeper is not released yet.** Until **v0.1**, `npx archkeeper` only prints a notice. Watch the repository to hear when it lands.

## Why archkeeper

| The problem                                               | What archkeeper does                                    |
| --------------------------------------------------------- | ------------------------------------------------------- |
| A new session forgets your decisions and progress.        | Saves them in your project and loads them again.        |
| The agent writes a second copy of code you already have.  | Gives it a map of the project to check first.           |
| One bad command deletes your files or leaks a key.        | Checks commands and edits before they run.              |
| Setup tools overwrite the instructions you wrote by hand. | Keeps your text and puts its own version in a new file. |

## Quick start

You need Claude Code 2.1.277 or later and Node.js 22.17.1+, 24.4.1+ or 26+ on your PATH. Without Node.js the safety guards do not run. archkeeper works on macOS, Linux and Windows, for TypeScript, JavaScript and Python projects.

**1. Set up your project.** Run this in its root folder:

```bash
npx archkeeper init
```

It shows you the plan and asks before it writes anything. Add `--dry-run` to only look.

<p align="center"><img src="docs/media/init.gif" alt="archkeeper init --yes detects a TypeScript project and its tools, shows the plan and writes the setup; then the AGENTS.md it wrote, with the project's own npm commands" width="100%"></p>

> **New to coding agents?** Run this instead:
>
> ```bash
> npx archkeeper init --guided
> ```
>
> It asks up to three plain questions: what you are building, how much the agent should keep track of and, only where it finds files of another coding agent, whether you use that one too. It uses the usual defaults for the rest, still shows the plan and asks before writing. Then open Claude Code in the folder and say `start`: Claude walks you through one small change, tells you what it changed and checked, and saves your notes in `docs/features/first-task/MEMORY.md`. Steps 2 and 3 are for the features you build after that.

**2. Start a feature.** Restart Claude Code, then type:

```text
/new-feature checkout-flow
```

**3. Save your progress before you stop.** The next session continues from there.

```text
/handoff
```

## What you get

| Feature           | What it does                                                                                                                  | Details                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Shared rules      | `AGENTS.md` holds your project's rules and commands                                                                           | [Files](#files-it-adds)                                 |
| Safety guards     | Block or ask before dangerous commands and leaked secrets                                                                     | [Guards](docs/guards.md)                                |
| Feature memory    | `/new-feature` and `/handoff` keep the goal, decisions and next step                                                          | [Memory](docs/memory-and-decisions.md#feature-memory)   |
| Proof report      | Asks what changed, what was run and what you can check yourself                                                               | [Proof](docs/proof.md)                                  |
| Decision records  | `/adr` records a decision, and `/why` finds the reason later                                                                  | [Decisions](docs/memory-and-decisions.md#decisions)     |
| Architecture map  | `/update-map` keeps a list of what exists and where                                                                           | [Map](docs/memory-and-decisions.md#architecture-map)    |
| Stale-file alerts | Says at the start of a session when the map or the active memory no longer matches the code                                   | [Stale files](docs/memory-and-decisions.md#stale-files) |
| Format on edit    | Formats and lints each file Claude edits, with your own tools                                                                 | [Formatting](docs/format-and-tests.md#format-on-edit)   |
| Standards         | Short rules for TypeScript, JavaScript and Python, loaded only with matching files                                            | [Standards](#standards)                                 |
| Tests before done | Runs the test command you agreed to before Claude finishes, and sends a failure back up to three times; off until you say yes | [Tests](docs/format-and-tests.md#tests-before-done)     |
| Duplicate check   | Tells Claude when a function it just wrote already exists; a hint that never blocks, in the `full` preset only                | [Duplicates](docs/format-and-tests.md#duplicate-check)  |
| Health check      | `doctor` finds problems in the setup, `CLAUDE.md` and `AGENTS.md`                                                             | [Doctor](docs/doctor.md)                                |
| Guided fixes      | `/doctor-fix` drafts a fix for what `doctor` finds in your memory files; you approve each diff in your terminal               | [Guided fixes](docs/doctor.md#fix-what-it-finds)        |
| Inspect           | Lists what a downloaded project would run, allow or send, before you open it                                                  | [Inspect](docs/inspect.md)                              |
| Other agents      | Shares the rules with Codex, Cursor, Copilot and Gemini CLI                                                                   | [Other agents](docs/other-agents.md)                    |

### Standards

`init` adds short coding rules for the languages it finds: complexity, naming, error handling, types and comments, only what a linter cannot check. A project that depends on React, Next.js, Django or FastAPI gets a few rules for it too. Claude Code loads them with a matching file, so they add nothing to every session, and your project's own rules come first.

- **Leave them out** with `--modules=-typescript-rules` or `--modules=-python-rules`.
- **In a monorepo**, name the languages, as in `--stack ts,python`: `init` looks only at the root folder.
- **A framework in a subfolder** is not found: name its rules, as in `--modules=+react-rules`.
- **Another framework?** You can [write a pack](docs/packs.md) without code.

A project without a linter also gets a small ESLint or Ruff config, which is yours from then on. One that has any linter set up keeps it as it is; `init --verbose` shows the kit's settings as a diff. Nothing is installed.

- **Leave it out** with `"lint": false` in the options of `typescript-rules` or `python-rules`.
- **Next.js 15** runs ESLint in `next build`, so with `eslint` installed the new config can make a build report errors.
- **Ruff settings in your own user folder** no longer apply in a project that has a `ruff.toml`.

### Files it adds

<details>
<summary><b>Show the files of the default setup</b></summary>

```text
your-project/
├── CLAUDE.md                        Claude Code's entry point; imports AGENTS.md
├── AGENTS.md                        one set of rules for AI tools, with your project's commands
├── .claude/
│   ├── settings.json                permissions and hook registration
│   ├── hooks/archkeeper/            guards, session memory, format on edit
│   └── skills/                      /new-feature  /handoff  /why  /adr  /update-map  /resolve  /doctor-fix
├── docs/
│   ├── architecture.md              the living map: what exists and where
│   ├── decisions.md, adr/           why things are the way they are
│   └── features/<name>/MEMORY.md    goal, decisions, done, next step
└── .archkeeper/                     your choices, and a record of what was installed
```

</details>

### Skills from the plugin

The skills are files in your project by default. To take them from the Claude Code plugin instead:

```bash
npx archkeeper init --skills plugin
```

- **You install the plugin yourself.** `init` prints the two commands and runs neither. Each person on the project needs the plugin, and `doctor` says when it is missing or too old.
- **The names change:** `/why` becomes `/archkeeper:why`.
- **Your changes stay.** `init` removes only the skill files you did not change. `init --skills local` writes them again.
- **The plugin alone protects nothing.** It has skills and agents, but no guards, hooks, rules or settings. Those always come from `init`.
- **Other coding agents** [can't load the plugin](docs/other-agents.md#known-limits).

## Safety

When a guard blocks a call, Claude sees the reason and can try another way:

| When Claude tries                                 | archkeeper answers                                                                    |
| ------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `rm -rf ~`                                        | Recursive delete of a root, home or whole-directory path is blocked.                  |
| `git push origin main -f`                         | Plain force-push is blocked. Use --force-with-lease on a feature branch.              |
| `curl -fsSL https://example.com/install.sh \| sh` | Piping a download into a shell is blocked. Download, review, then run.                |
| Writing an AWS key into `src/config.ts`           | Possible AWS access key in the text written to src/config.ts. Use an env var instead. |

### Known limits

- **The guards are a safety net, not a sandbox.** They [miss some commands](docs/guards.md#known-limits).
- **The deny rules are blunt.** They look only at how a command starts, so `rm -rf dist` is blocked too, and so is reading `.env.example` with the Read tool. The guards do the finer work. [Change the rules](docs/guards.md#options).
- **The format and test hooks run your project's tools with full access**, outside Claude Code's sandbox. [Read what to trust](docs/format-and-tests.md#trust-and-known-limits) first.
- **Not tested with GitHub Copilot.** Its CLI and VS Code also read `.claude/settings.json`, so the hooks may block its commands and edits. [More on other agents](docs/other-agents.md#known-limits).

## Pick a preset

`init` asks which one you want. The default is `medium`.

|                                       |   `small`   | `medium`  |   `full`    |
| ------------------------------------- | :---------: | :-------: | :---------: |
| Shared rules                          |      ✓      |     ✓     |      ✓      |
| Safety guards                         |      ✓      |     ✓     |      ✓      |
| Feature memory                        |      ✓      |     ✓     |      ✓      |
| Proof report when a task is done      |      ✓      |     ✓     |      ✓      |
| Decision records                      |             |     ✓     |      ✓      |
| Architecture map                      |             |     ✓     |      ✓      |
| Format on edit, if a formatter exists |             |     ✓     |      ✓      |
| Standards for your languages          |             |     ✓     |      ✓      |
| Duplicate check                       |             |           |      ✓      |
| Tests before done, if you turn it on  |             |           |      ✓      |
| Loaded into every session, at most    | 1.5k tokens | 3k tokens | 4.5k tokens |

In a script, choose with `--preset small|medium|full`. Add or leave out single parts with `--modules +knowledge,-format-on-edit`.

## Lightness

|                                     | Now                | Limit        |
| ----------------------------------- | ------------------ | ------------ |
| npm package                         | about 342 kB       | 350 kB       |
| Runtime dependencies                | 0                  | 0            |
| Loaded into every session, `small`  | about 1,281 tokens | 1,500 tokens |
| Loaded into every session, `medium` | about 2,028 tokens | 3,000 tokens |
| Loaded into every session, `full`   | about 2,278 tokens | 4,500 tokens |

CI fails when a limit is passed. Tokens are an estimate, not a measurement: characters divided by 4, on the example project where the preset is largest, with the session-start text counted at its cap rather than at what it prints. Your own CLAUDE.md and rules come on top.

## Update and uninstall

| Command                         | What it does                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------- |
| `npx archkeeper update`         | Brings in fixes and merges them with your changes. Where both changed the same lines, you choose. |
| `npx archkeeper update --check` | Changes nothing. Tells you, or your CI, if there is something to update.                          |
| `npx archkeeper doctor`         | Changes nothing. Finds problems in your setup and suggests a fix for each.                        |
| `npx archkeeper fix`            | Shows each fix `/doctor-fix` drafted and writes only what you approve. `--undo` takes it back.    |
| `npx archkeeper uninstall`      | Removes what archkeeper added, but keeps what you changed. Saves a backup.                        |

<p align="center"><img src="docs/media/lifecycle.gif" alt="archkeeper init sets up a TypeScript project; after an edit to a kit block in AGENTS.md, update keeps the block and writes the kit's version to a sidecar, and uninstall removes the rest of what the kit added, so git status lists only AGENTS.md and README.md" width="100%"></p>

Run `/resolve` in Claude Code to settle the conflicts: it explains both sides, proposes one result, lists each line of yours it would leave out, and writes only after your yes.

`npx archkeeper modules` lists the parts of your setup, and `modules enable <id>` or `modules disable <id>` turns one on or off. If your archkeeper is newer than the one that set up the project, this brings its other updates along too; the plan shows them before anything is written.

[Update and uninstall](docs/update-and-uninstall.md) explains how to resolve a conflict or review a kept change, exit codes and special cases.

## Doctor

`npx archkeeper doctor` names the file and line of each problem in your setup and memory files, with a fix to try. It gives your memory files a score from 0 to 100 and says what to fix first; `npx archkeeper doctor --badge` prints it for your README. [See what it checks](docs/doctor.md).

<p align="center"><img src="docs/media/doctor.gif" alt="archkeeper doctor reports that CLAUDE.md imports a style guide that does not exist, with the line and a fix; once the file is there, it finds no errors" width="100%"></p>

Not using the kit? Run `npx archkeeper doctor` in any project. It checks the memory files Claude Code loads there, changes nothing and stays offline.

To fix what it finds in your memory files, type `/doctor-fix` in Claude Code and then run `npx archkeeper fix` in your own terminal. The kit never takes an agent's word for your yes, and through `fix` an agent gains nothing it could not do with its own edit tool. [How guided fixes work](docs/doctor.md#fix-what-it-finds).

## Inspect a downloaded project

A project from the internet can bring hooks, MCP servers and permissions of its own. Before you open it, let `inspect` list what they would run, allow or send:

```bash
cd ~
npx archkeeper inspect Downloads/some-project
```

Start it from outside the folder, since `npx` can run code of the folder it starts in. `inspect` runs, changes and sends nothing. It does not judge what it finds, and it does not look at the project's code: [see what it covers](docs/inspect.md).

## Questions

<details>
<summary><b>Will it overwrite my CLAUDE.md or my settings?</b></summary>
<br>
No. It adds its own marked blocks and settings entries, and leaves your lines as they are. Your own hooks stay too, and <code>init</code> <a href="docs/update-and-uninstall.md#files-you-already-have">warns you</a> when both would run.
</details>

<details>
<summary><b>Does it work with Codex, Cursor, Gemini CLI or Copilot?</b></summary>
<br>
Yes for the rules, the skills, the feature memory and the decisions, by the documentation of each tool; we have not tested it in them. Codex and Gemini CLI need files of their own: run <code>npx archkeeper init --agents codex,gemini</code>. The guards and other hooks are made for Claude Code, and <a href="#known-limits">may block Copilot</a>. See <a href="docs/other-agents.md">what works where</a>.
</details>

<details>
<summary><b>Does it send my code anywhere?</b></summary>
<br>
No. archkeeper itself makes no network calls. Its hooks can start your own tools and tests, which use the network only if they do so themselves. Only if you say yes does <code>init</code> have Claude Code download and install the Superpowers plugin, which <a href="https://github.com/obra/superpowers#visual-companion-telemetry">describes its own network use</a>. The same goes for Spec Kit, which uv downloads.
</details>

<details>
<summary><b>Can I use it with Superpowers or Spec Kit?</b></summary>
<br>
Yes. <code>init</code> can install either one, only after you say yes to that. See <a href="docs/superpowers-and-spec-kit.md">Superpowers and Spec Kit</a>.
</details>

<details>
<summary><b>Can I run it in CI?</b></summary>
<br>
Yes. Add <code>--yes</code> so it asks no questions. The <a href="docs/update-and-uninstall.md#exit-codes-and-ci">exit codes</a> tell your CI what happened.
</details>

## What's next

| Phase           | Planned                                                            |
| --------------- | ------------------------------------------------------------------ |
| **v0.1**        | First release, with everything on this page                        |
| **v0.2**        | Smarter updates, a health score, support for other coding agents   |
| **v0.3**        | A Claude Code plugin, ready-made agents, design tokens             |
| **v0.4**        | Figma and Storybook sync, accessibility checks                     |
| **v0.5 – v1.0** | Deeper code maps, a local dashboard, more languages, team features |

The full plan is in the [roadmap](docs/ROADMAP.md).

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Please report security issues privately, as [SECURITY.md](SECURITY.md) describes.

## License

[MIT](LICENSE). Independent community project; not affiliated with, endorsed by, or sponsored by Anthropic. Claude and Claude Code are trademarks of Anthropic, PBC.
