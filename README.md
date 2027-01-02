<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/banner-dark.svg">
    <img src="docs/media/banner-light.svg" alt="archkeeper" width="760">
  </picture>
</p>

<h3 align="center">A setup tool for Claude Code that you run once in a project.</h3>

<p align="center">For anyone who codes with Claude Code. It adds notes, rules and safety checks to your project, as files.<br>It is not a library you import, and not an app you keep open.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/archkeeper"><img src="https://img.shields.io/npm/v/archkeeper?label=npm&color=cb3837" alt="npm version"></a>
  <a href="https://github.com/arbindpd96/archkeeper/actions/workflows/ci.yml"><img src="https://github.com/arbindpd96/archkeeper/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f80ed" alt="License: MIT"></a>
</p>

<p align="center"><img src="docs/media/start.gif" alt="npx archkeeper shows what it found in the project and asks: set up this project, look first and change nothing, or scan a project you downloaded" width="100%"></p>

**The problem:** a new Claude Code session often doesn't know where the last one stopped. One wrong command can erase work. And "Done" doesn't tell you what was done.

| What happens                            | Without archkeeper                        | With archkeeper                                                |
| --------------------------------------- | ----------------------------------------- | -------------------------------------------------------------- |
| You come back the next day              | You explain your work again               | Claude starts with the goal, decisions and next step you saved |
| Claude tries to delete your home folder | Only Claude Code's own checks can stop it | [One more check](#what-the-safety-checks-stop) blocks it       |
| Claude writes a secret key into code    | You may notice it too late                | Blocked, if archkeeper recognizes the key                      |
| Claude says "Done"                      | You ask what it did                       | A rule tells it to list its changes and the checks it ran      |

**That is not all.** Depending on the [size](#pick-a-size) you pick, it also adds commands that record your decisions and map your code, formats what Claude edits with your own formatter, can point out a function that exists already, and runs your tests before Claude finishes, if you say yes to that. Two more commands: `check` finds problems in your setup, and `scan` lists what the Claude Code setup of a downloaded project would run, allow or send. [Everything it does](docs/features.md).

## How it works

1. **You run one command** in your project's folder. It shows what it will add, and asks first.
2. **It adds files to your project.** `AGENTS.md` and `CLAUDE.md` hold rules that Claude reads at every start. `docs/` holds the notes: your goal, decisions and next step. `.claude/` holds new commands for you to type, and small scripts that Claude Code starts by itself, to load your notes and to check what Claude is about to do. You can change all of it, and [your own edits are never overwritten](docs/update-and-remove.md#files-you-already-have).
3. **You work in Claude Code as before.** Ask for what you want; nothing else is needed. For work that takes more than one session, type `/start` with a short name, and `/save` before you stop. Claude writes the notes, and the next session continues from there.

## Quick start

**You need** Claude Code 2.1.277 or later, and Node.js 22.17.1+, 24.4.1+ or 26+. **Without Node.js the safety checks do not run.** It works on macOS, Linux and [Windows](#good-to-know), in any project.

**1. Commit your work,** so that git can undo any change. No git yet? Run `git init` and commit your files. Then run this in your project's root folder:

```bash
npx archkeeper
```

It looks at your project, says what it found, and asks what you want to do. Nothing is written before your yes. Choose **Set up this project**, pick a size, read the plan and say yes.

- **Just looking?** Choose **Look first, change nothing**. It shows the plan and writes nothing.
- **New to coding agents?** Run `npx archkeeper setup --guided`: it asks [up to three plain questions](docs/features.md#the-guided-start).
- **In a script or CI?** Run `npx archkeeper setup --yes`, which asks nothing. Without a terminal, `npx archkeeper` alone only prints the help.
- **Or inside Claude Code:** `/plugin install archkeeper --marketplace arbindpd96/archkeeper`, then [`/archkeeper:setup`](docs/features.md#set-up-inside-claude-code). Commit the result, and your team only has to pull.

A real run of the setup; `--yes` skips the questions:

<p align="center"><img src="docs/media/setup.gif" alt="archkeeper setup --yes shows the plan and writes the setup, then the AGENTS.md it wrote" width="100%"></p>

**2. Commit all the files it wrote,** so that your team gets the same setup ([full list](docs/features.md#files)). Then start Claude Code, or start it again if it is open, and ask for what you want. When the work looks larger, Claude offers once to keep notes. You can also type `/start checkout-flow` yourself, with a short name of your own.

## Pick a size

A size decides how much archkeeper adds. The setup asks which one you want, and `medium` is picked already. You can [turn single parts on or off](docs/update-and-remove.md#turn-parts-on-or-off) later.

|                                                           | `small` | `medium` | `full` |
| --------------------------------------------------------- | :-----: | :------: | :----: |
| Rules, safety checks, notes, a report when Claude is done |    ✓    |    ✓     |   ✓    |
| Decisions, map, standards, format on edit                 |         |    ✓     |   ✓    |
| Duplicate check, and tests before done if you say yes     |         |          |   ✓    |

Decisions keep your reasons, the map lists what exists and where, and standards are short rules for TypeScript, JavaScript and Python. Format on edit needs Prettier, Biome or Ruff in your project. If you have no linter (a tool that finds mistakes in code), the standards add [a small config for one](docs/standards.md#linter-config). [Everything it adds](docs/features.md).

## What the safety checks stop

They are [a safety net, not full protection](docs/guards.md): they read commands and edits, but not what a program then does. On its screens and pages, archkeeper calls them guards.

- **Blocked:** deleting your home folder or the whole project, a plain force-push, a download piped straight into a shell, and edits that seem to hold a secret key. Also some harmless commands, such as `rm -rf dist` ([change that](docs/guards.md#options)).
- **Asks you first:** `git reset --hard`, `sudo`, `npm publish`, edits to `.env` files, and [commands that delete a database, cloud resources or a container's data](docs/guards.md#databases-cloud-and-containers), such as `terraform destroy` or `docker volume rm`.
- **Missed:** what a script does once it runs, a delete that sits in an SQL file or a migration, a delete written as Python code, commands inside containers, aliases from your git config, and a secret key that a shell command writes into a file. [All known limits](docs/guards.md#known-limits).

## Good to know

- **On Windows, install Git Bash.** Without it, Claude Code runs commands through PowerShell, and archkeeper checks none of them. Our automatic tests run on Windows, but nobody has tried it in Claude Code there yet.
- **Formatting and tests run your project's tools with full access to your computer,** outside Claude Code's sandbox. [Read what to trust](docs/format-and-tests.md#trust-and-known-limits) first.
- **It is made for Claude Code.** Sharing the rules with Codex, Cursor, GitHub Copilot and Gemini CLI is untested, and in Copilot the scripts may block commands and edits. [What works where](docs/other-agents.md).
- **Your project has its own `/start` or `/save`?** Yours stays, and archkeeper's command gets [another name](docs/update-and-remove.md#the-shorter-names-of-040) there. The setup says which.
- **Too long to type?** Put `alias ak='npx archkeeper'` into `~/.zshrc` or `~/.bashrc`, open a new terminal, and type `ak`.

## Check

`npx archkeeper check` finds problems in your setup and in the files Claude reads at every start, such as `CLAUDE.md`. It names the line and suggests a fix. It works in any project and changes nothing. [What it checks](docs/check.md).

<p align="center"><img src="docs/media/check.gif" alt="archkeeper check names the line in CLAUDE.md that imports a missing file, and a fix" width="100%"></p>

## Update and remove

In a project that is set up, `npx archkeeper` shows the version, the size, and any file that waits for your decision. It offers to check, update, turn parts on or off, or remove.

`npx archkeeper update` merges a new version with your changes. Where both changed the same lines of a text, it marks them and you choose. `npx archkeeper remove` takes out what it added and keeps what you changed. [More on both](docs/update-and-remove.md).

**Used an earlier version?** The old commands still work, and the slash commands get [shorter names](docs/update-and-remove.md#the-shorter-names-of-040). If you installed the plugin, update the project first, then the plugin.

<p align="center"><img src="docs/media/lifecycle.gif" alt="archkeeper setup, then an update that merges into an edited block, then remove" width="100%"></p>

## More it can do

- **[Scan a downloaded project](docs/scan.md)** before you open it: `npx archkeeper scan <folder>`, started outside it, lists what its Claude Code setup would run, allow or send. It does not check the code itself or its install scripts.
- **[Choose how often Claude asks](docs/guards.md#permission-presets):** `setup --permissions strict` asks before a push or a release, and `relaxed` lets the tests and checks you confirm run without asking.
- **[Long conversations](docs/memory-and-decisions.md#feature-memory):** when Claude Code shortens one, archkeeper asks for a summary that keeps your next step, your decisions and what failed. `check` tells you when a next step was lost anyway.
- **[More commands](docs/features.md#commands-and-other-tools),** such as `/why` (from `medium`), which finds the reason for a decision.
- **[Agents](docs/features.md#agents):** five helpers that plan, review, test and document, in a separate plugin.
- **[Design tokens](docs/features.md#design-tokens):** keep your colours, sizes and fonts in one file for Claude to use. Off until you turn it on.
- **[Superpowers and Spec Kit](docs/superpowers-and-spec-kit.md),** two tools by other people, which you don't need: a plugin with planning, testing and code review skills, and a tool for writing a spec before the code. The setup names them once at the end; `npx archkeeper setup --with superpowers,speckit` adds them, after a question for each.

## Measured

<!-- measured:begin -->
<!-- prettier-ignore-start -->

**A script writes these numbers, and the bad ones stay in.** Version 0.3.2, 1 January 2027. [How we measure](benchmarks/README.md#the-numbers-in-the-readme) · [All numbers](benchmarks/results/numbers.json)

| What we measured | Result | What it means for you |
| --- | ---: | --- |
| Everyday commands left alone | **1,559 of 1,599** | Build, test and other scripts of 17 public projects. You are asked before 7, and 33 are blocked: 31 of those delete a folder with `rm -rf`, which [you can allow](docs/guards.md#options). |
| Projects the same after you remove it | **24 of 25** | Set up in 25 public projects, then removed. It edited 81 files of theirs; 1 came back different, by 1 byte in all. Only a backup stays, in a folder that git ignores. |
| Read by Claude at every start | **2,229 tokens** | About 1.1% of a session that holds 200,000. The smallest setup takes 1,482, the largest 2,479. Estimated: four characters are one token. |
| Wait before each command Claude runs | **48 ms** | A second has 1,000. Node.js alone needs 38 of them to start. Timed on a computer with macOS (arm64), Node.js 26.5.1. |
| Download | **346 kB** | No other package comes with it. It adds 57 files to a small project; 29 are its own records, for updates and removal. |

**Does Claude work better with it?** Not measured yet. [The rule that decides](benchmarks/scenarios/README.md#how-the-arms-are-compared) is public, and so are all tasks but one. That one is kept from those who work on this project, so that nobody can build for it. We will publish the result, whatever it shows.

<!-- prettier-ignore-end -->
<!-- measured:end -->

## Questions

**Does it send my code anywhere?** No, and it has no telemetry. Its scripts can start your own tools and tests, which may use the network. So may other tools you add, such as Superpowers.

## Read more

[How archkeeper works](https://arbindprasad.dev/blogs/how-archkeeper-works) · [Roadmap](docs/ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Report a security issue privately](SECURITY.md)

## License

[MIT](LICENSE). Independent community project; not affiliated with, endorsed by, or sponsored by Anthropic. Claude and Claude Code are trademarks of Anthropic, PBC.
