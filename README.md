<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/banner-dark.svg">
    <img src="docs/media/banner-light.svg" alt="archkeeper" width="760">
  </picture>
</p>

<h3 align="center">Your AI coding agent never forgets your architecture, your decisions, or your design system.</h3>

<p align="center">
  <a href="https://www.npmjs.com/package/archkeeper"><img src="https://img.shields.io/npm/v/archkeeper?label=npm&color=cb3837" alt="npm version"></a>
  <a href="https://github.com/arbindpd96/archkeeper/actions/workflows/ci.yml"><img src="https://github.com/arbindpd96/archkeeper/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f80ed" alt="License: MIT"></a>
  <a href="docs/adr/0011-single-package.md"><img src="https://img.shields.io/badge/runtime%20deps-0-2ea043" alt="Zero runtime dependencies"></a>
  <a href="docs/ROADMAP.md"><img src="https://img.shields.io/badge/status-pre--release-f59e0b" alt="Status: pre-release"></a>
</p>

<p align="center">
  One command sets up Claude Code to <b>know your codebase</b>, <b>remember your decisions</b> and <b>refuse the commands that ruin your day</b>.<br>
  Everything it adds is a plain file you can read, and your own edits are never overwritten.
</p>

> [!NOTE]
> **archkeeper is in pre-release and built in the open.** `npx archkeeper` prints a notice until **v0.1**, the first usable release. Star or watch the repository to hear when it lands, and follow the [roadmap](docs/ROADMAP.md).

## Why archkeeper

AI coding agents are fast, but they forget. Every new session, and every `/compact`, starts from a blank page.

| Without archkeeper                                                                        | With archkeeper                                                                                |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Duplicate code.** The agent writes a second copy of a helper you already have.          | **A living map.** It sees what already exists, and extends it.                                 |
| **Amnesia.** After `/compact` or a new session, your decisions and progress are gone.     | **Memory.** Every session starts with the feature's goal, its decisions and the next step.     |
| **One bad command.** `rm -rf ~`, a force-push to `main`, an API key pasted into the code. | **Guard hooks.** Dangerous commands and leaked secrets are stopped before they happen.         |
| **Clobbered files.** Setup tools overwrite the instructions you wrote by hand.            | **Your edits stay yours.** Nothing you wrote is overwritten, and `uninstall` puts it all back. |

## Quick start

<p align="center"><img src="docs/media/init.gif" alt="archkeeper init --yes detects a TypeScript project and its tools, shows the plan and writes the setup; then the AGENTS.md it wrote, with the project's own npm commands" width="100%"></p>

**1. Set up your repository.** In your project's root folder, run:

```bash
npx archkeeper init
```

archkeeper detects your stack and tools, shows a short plan of what it will write, and asks before writing anything. Add `--verbose` to list every file, or `--dry-run` to see the plan without writing.

**2. Start a feature.** Restart Claude Code so it loads the new setup, then type:

```text
/new-feature checkout-flow
```

Claude writes the feature's goal and plan to `docs/features/checkout-flow/MEMORY.md`, and every later session starts from there.

**3. Hand off when you stop.**

```text
/handoff
```

Claude records what is done and what comes next. Your next session, or the first turn after `/compact`, picks up right where you left off.

> [!TIP]
> Ask `/why <topic>` to find the decision behind anything, and run `/update-map` after adding code so the agent knows it exists.

## What you get

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.svg">
    <img src="docs/media/hero-light.svg" alt="What archkeeper sets up: a project map linking the architecture map, feature memory, decisions, standards, guard hooks and design tokens, all loaded into every agent session" width="100%">
  </picture>
</p>

A handful of small, readable files. Here is the default setup:

```text
your-project/
├── CLAUDE.md                        Claude Code's entry point; imports AGENTS.md
├── AGENTS.md                        one set of rules for every AI tool, with your project's commands
├── .claude/
│   ├── settings.json                permissions and hook registration
│   ├── hooks/archkeeper/            guards, session memory, format on edit
│   └── skills/                      /new-feature  /handoff  /why  /adr  /update-map
├── docs/
│   ├── architecture.md              the living map: what exists and where
│   ├── decisions.md, adr/           why things are the way they are
│   └── features/<name>/MEMORY.md    goal, decisions, done, next step
└── .archkeeper/                     your choices, and a record of what was installed
```

Edit any of it. `update` brings in new versions without touching your changes, and `uninstall` removes what it added, keeping what you changed.

## Safety

Two guard hooks check Claude's shell commands and file edits before they happen. When one blocks a call, Claude sees why and takes another route:

| When Claude tries                                 | archkeeper answers                                                                    |
| ------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `rm -rf ~`                                        | Recursive delete of a root, home or whole-directory path is blocked.                  |
| `git push origin main -f`                         | Plain force-push is blocked. Use --force-with-lease on a feature branch.              |
| `curl -fsSL https://example.com/install.sh \| sh` | Piping a download into a shell is blocked. Download, review, then run.                |
| Writing an AWS key into `src/config.ts`           | Possible AWS access key in the text written to src/config.ts. Use an env var instead. |

Built-in deny rules back the hooks up, so the worst commands stay blocked even where a hook cannot run. Options and known limits are in [docs/guards.md](docs/guards.md).

## Feature memory

Each feature you start gets a `MEMORY.md` in `docs/features/<name>/` with its goal, its decisions, what is done and the next step. Hooks put it in front of Claude, so a new session, or the first turn after `/compact` or an automatic compaction, resumes at the next step:

| When                              | What happens                                                                                                                                                                           |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| You type `/new-feature <name>`    | Claude asks what "done" means, starts the feature's MEMORY.md from the template and makes it the active feature.                                                                       |
| A session starts                  | Claude gets the active feature's next step, goal and last five decisions, and checks with you once that it is the right feature. With no active feature, it asks which one you are on. |
| The conversation is compacted     | A hook first saves the branch and the list of uncommitted files. After `/compact` or an automatic compaction, Claude gets them back with the memory and resumes at the next step.      |
| Claude finishes with code changed | When files git tracks, other than docs, changed after the memory was last saved, a hook asks Claude to run `/handoff`, once for each set of changes.                                   |
| You or Claude run `/handoff`      | Claude records what is done, the next step, new decisions and what failed, and keeps the file short.                                                                                   |

The memory is plain Markdown: read it, edit it and commit it with your code. Every preset includes it, and what a session start adds is capped at 1,200, 3,000 or 4,000 characters in small, medium and full.

## Decisions

The medium and full presets keep a decision log, so Claude can say why your code is the way it is instead of guessing. `docs/decisions.md` lists the decisions, `docs/adr/` holds a short record (an ADR) of each one, and `docs/glossary.md` defines your project's terms:

| You type       | What Claude does                                                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/why <topic>` | Searches the decision log, the ADRs, the decisions in feature memories and the mistakes log, then answers in a few sentences, citing each source as `path:line`.     |
| `/adr <title>` | Writes the next numbered ADR from the template and adds it to the decision log. It sets `accepted` only once you agree, and marks any ADR it replaces as superseded. |

When the records have no answer, `/why` searches the commit history and cites the commit, or says that nothing is recorded and offers `/adr`. Claude can also use `/why` on its own before it changes an established pattern; `/adr` runs only when you ask.

## Architecture map

The medium and full presets add `docs/architecture.md`, a map of your project that Claude checks before it creates anything. `init` seeds it with the detected stack, a table of the folders git tracks for Claude to describe, and the entry points in `package.json` and `pyproject.toml`, and never changes it once it exists. After a module, package, command or shared util is added or removed, `/update-map` brings the map up to date, and each session with an active feature starts with the map's Overview.

## Format on edit

Where `init` finds prettier, biome or ruff, the medium and full presets format and lint every file Claude edits with your project's own tools: prettier or biome plus eslint for TS/JS, and ruff for Python. Formatting happens silently; lint errors that remain go straight back to Claude, which fixes them before moving on. The tools load your project's configs and plugins with your full access, outside Claude Code's sandbox, so leave the module out with `--modules -format-on-edit` if that matters to you. Options and known limits are in [docs/format-and-tests.md](docs/format-and-tests.md).

## Tests before done

The full preset can run your tests before Claude says a task is done. The check is off until you turn it on: `init` shows the test command it found, such as `npm run test` or `pytest`, and sets it only if you say yes, or when you pass `--stop-check`. Once it is on, the check runs when your uncommitted work differs from the last commit, and a failure goes back to Claude once for each set of changes. Your tests then run with your full access, outside Claude Code's sandbox, which is why the check waits for your yes. Options and known limits are in [docs/format-and-tests.md](docs/format-and-tests.md).

## Works with Superpowers and Spec Kit

<p align="center"><img src="docs/media/compose.gif" alt="archkeeper init --yes --with superpowers,speckit records the choice and prints the Superpowers and Spec Kit install commands, then the warning to commit first; nothing is installed" width="100%"></p>

`init` offers [Superpowers](https://github.com/obra/superpowers), a Claude Code plugin of planning, TDD and code review skills, and [Spec Kit](https://github.com/github/spec-kit), for spec-driven development. After the preset it asks whether you want either or both, defaulting to no; `--with superpowers,speckit` answers in a scripted run. A yes is recorded in `.archkeeper/config.json`, and `init` prints the exact install commands, Spec Kit's pinned to the version we checked, with a warning to commit first, since `specify init` may replace files. Nothing is installed or downloaded, and none of archkeeper's skills shares a name with theirs.

## Works with other coding agents

<p align="center"><img src="docs/media/adapters.gif" alt="archkeeper init --yes --agents codex,cursor,copilot,gemini lists what each agent reads by its own documentation and says not to count on the guards there; then the GEMINI.md it wrote, which imports AGENTS.md" width="100%"></p>

archkeeper is built for Claude Code, and Codex, Cursor, GitHub Copilot and Gemini CLI can share the same rules, feature memory and decisions, which are plain Markdown. `init` asks whether you use one of them and suggests those your project has files of; `--agents codex,cursor,copilot,gemini` answers in a scripted run. Gemini CLI gets a `GEMINI.md` that imports `AGENTS.md`; text you already have there stays. For Codex and Gemini CLI, `init` also writes each skill to `.agents/skills/`, the same file as in `.claude/skills/`; a skill of yours with the same name stays as it is. `update` and `uninstall` treat these files like every other kit file.

| Agent          | Your rules in `AGENTS.md`                        | The kit's skills                                  | Guards and memory hooks                                      | Checked               |
| -------------- | ------------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------ | --------------------- |
| Claude Code    | Yes, through `CLAUDE.md`                         | Yes                                               | Yes                                                          | Tested                |
| Codex          | Yes                                              | Yes, in `.agents/skills/`, with `--agents codex`  | No                                                           | Per its documentation |
| Cursor         | Yes                                              | Yes                                               | Do not count on them: it says it loads them, nobody tried it | Per its documentation |
| GitHub Copilot | Yes, in its cloud agent, its CLI and VS Code     | Yes                                               | Do not count on them: see the note below                     | Per its documentation |
| Gemini CLI     | Yes, through `GEMINI.md`, with `--agents gemini` | Yes, in `.agents/skills/`, with `--agents gemini` | No                                                           | Per its documentation |

"Per its documentation" means we read it in the tool's own documentation on 2026-12-28 and have not run it ourselves; the sources and what is still open are in [docs/research/other-agents.md](docs/research/other-agents.md). Without the hooks, an agent is only asked to be careful and to keep the memory up to date: nothing from archkeeper stops a dangerous command or reminds it, only the tool's own approvals do.

Copilot's CLI and VS Code say they read `.claude/settings.json`, where the hooks are registered, and its cloud agent does not. The hooks are written for Claude Code, and by Copilot's documentation a hook that fails there denies the tool call, so they may block Copilot's commands and edits. Nobody has tried it yet.

## Update and uninstall

<p align="center"><img src="docs/media/lifecycle.gif" alt="archkeeper init sets up a TypeScript project; after an edit to a kit block in AGENTS.md, update keeps the block and writes the kit's version to a sidecar, and uninstall removes the rest of what the kit added, so git status lists only AGENTS.md and README.md" width="100%"></p>

`npx archkeeper update` brings in a newer kit's fixes and your config changes, and never overwrites an edit: where you changed a kit file or block, it keeps yours, writes the kit's version beside it as a sidecar for you to review, and exits 2. Take what you want from the sidecar, delete it, run `npx archkeeper update` once more, which records your choice in `.archkeeper/lock.json`, and commit. Where `.claude/settings.json` is a symlink or not a UTF-8 text file, the kit's entries wait in a sidecar: replace it with a regular UTF-8 file, delete the sidecar and run `update`, or keep the sidecar. `update --check` writes nothing and exits non-zero while anything is left to update or a file or block sidecar waits for review, so CI can keep a project current, and `update --restore <path>` puts the kit's content back at one path, such as a block you deleted. `npx archkeeper uninstall` removes what the kit added and you left as it wrote it, keeps and lists what you changed, and leaves a backup of everything it touched in `.archkeeper/local/backup/`.

## Pick a preset

`init` asks which preset you want; `medium` is the default.

|                                                      |   `small`   | `medium`  |   `full`    |
| ---------------------------------------------------- | :---------: | :-------: | :---------: |
| Rules for every AI tool: `CLAUDE.md` and `AGENTS.md` |      ✓      |     ✓     |      ✓      |
| Safety guards for commands and secrets               |      ✓      |     ✓     |      ✓      |
| Feature memory: `/new-feature`, `/handoff`           |      ✓      |     ✓     |      ✓      |
| Decision records: `/why`, `/adr`                     |             |     ✓     |      ✓      |
| Architecture map: `/update-map`                      |             |     ✓     |      ✓      |
| Format and lint edits where a formatter is found     |             |     ✓     |      ✓      |
| Opt-in test run before Claude calls a task done      |             |           |      ✓      |
| Loaded into every session, at most                   | 1.5k tokens | 3k tokens | 4.5k tokens |

Choose one with `--preset small|medium|full`, or add and remove single parts with `--modules +knowledge,-format-on-edit`.

## Questions

<details>
<summary><b>Will it overwrite my CLAUDE.md or my settings?</b></summary>
<br>
No. archkeeper writes only its own marked blocks and leaves every line you wrote exactly as it is. When it would have to replace a file you changed, it writes its version beside yours for you to review instead. If your project already has hooks of its own, they stay and run beside archkeeper's, and <code>init</code> warns you, naming each event both use and the settings file.
</details>

<details>
<summary><b>How do I remove it?</b></summary>
<br>
Run <code>npx archkeeper uninstall</code>. It removes everything it added that you left as it wrote it, so a file it only added blocks or settings to comes back with just your own content and comments, as before <code>init</code> (a file that ended without a newline keeps the one the kit added, and an empty file, list or object the kit added to goes with its entries). What you changed stays, and uninstall lists it. So does the kit's <code>.gitignore</code> block while a file it ignores, such as <code>CLAUDE.local.md</code> or <code>.claude/settings.local.json</code>, is there, so that file never shows in <code>git status</code>: delete the block once you ignore the file elsewhere. A backup of every file it touched stays in <code>.archkeeper/local/backup/</code>.
</details>

<details>
<summary><b>Does it work with Codex, Cursor, Gemini CLI or Copilot?</b></summary>
<br>
Yes, for the rules, the feature memory and the decisions, which they read from <code>AGENTS.md</code> and <code>docs/</code>; for Gemini CLI, run <code>npx archkeeper init --agents gemini</code>. The guards and the other hooks are for Claude Code. <a href="#works-with-other-coding-agents">What works where</a> has the details.
</details>

<details>
<summary><b>Does archkeeper send my code anywhere?</b></summary>
<br>
No. It has no runtime dependencies, and archkeeper itself makes no network calls: <code>init</code> and every other command work offline. The hooks run git only on your local repository and otherwise start only the project tools and tests you configure, which reach the network only if they do so themselves.
</details>

<details>
<summary><b>Does it replace Superpowers or Spec Kit?</b></summary>
<br>
No, it works alongside them. <code>init</code> offers both <a href="https://github.com/obra/superpowers">Superpowers</a> and <a href="https://github.com/github/spec-kit">Spec Kit</a>, off by default, and prints how to add them, as <a href="#works-with-superpowers-and-spec-kit">Works with Superpowers and Spec Kit</a> shows.
</details>

<details>
<summary><b>What do I need?</b></summary>
<br>
Node.js 22.17+, 24.4+ or 26+ on your PATH, and Claude Code. It works on macOS, Linux and Windows, for TypeScript, JavaScript and Python projects.
</details>

<details>
<summary><b>Can I run it in CI?</b></summary>
<br>
Yes. With <code>--yes</code>, <code>init</code>, <code>update</code> and <code>uninstall</code> ask no questions, and none of them waits for input without a terminal. Each exits 0 when it is done, 1 on an error or when cancelled, and 2 when it left something for you to review: a copy of the kit's version beside a file you changed, or, from <code>uninstall</code>, what it kept and lists. <code>npx archkeeper update --check</code> writes nothing and exits 1 when there is anything to update, 2 while a copy of a kit file or block waits for review, and 0 when the project is current.
</details>

## What's coming

| Phase                       | You get                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **v0.1** Foundation         | `init` for TS/JS and Python, guard hooks, feature memory, the architecture map, safe `update` and `uninstall` |
| **v0.2** Trust and proof    | 3-way updates, a `doctor` health score, standards packs, a test guard, benchmarks                             |
| **v0.3** Public launch      | The Claude Code plugin and marketplace, ready-made agents, design tokens                                      |
| **v0.4** Design-system sync | Live Figma and Storybook sync, accessibility and dark-mode checks                                             |
| **v0.5 – v1.0**             | Codebase intelligence, workflow skills, a local dashboard, more languages, team features                      |

Each feature gets a short demo in this README when it ships. The full plan is in [docs/ROADMAP.md](docs/ROADMAP.md).

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); the architecture map is in [docs/architecture.md](docs/architecture.md) and the decisions behind it are in [docs/decisions.md](docs/decisions.md). Please report security issues privately, as [SECURITY.md](SECURITY.md) describes.

## License

[MIT](LICENSE). Independent community project; not affiliated with, endorsed by, or sponsored by Anthropic. Claude and Claude Code are trademarks of Anthropic, PBC.
