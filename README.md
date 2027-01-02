<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/banner-dark.svg">
    <img src="docs/media/banner-light.svg" alt="archkeeper" width="760">
  </picture>
</p>

<h3 align="center">Claude Code starts with the notes from your last session,<br>and many dangerous commands are blocked. One command sets it up.</h3>

<p align="center">It adds notes, rules and safety checks to your project, as files you can read and change.<br>The notes are in your project, so your team gets them too. Claude Code's own notes stay in your home folder by default.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/archkeeper"><img src="https://img.shields.io/npm/v/archkeeper?label=npm&color=cb3837" alt="npm version"></a>
  <a href="https://github.com/arbindpd96/archkeeper/actions/workflows/ci.yml"><img src="https://github.com/arbindpd96/archkeeper/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f80ed" alt="License: MIT"></a>
</p>

<p align="center"><img src="docs/media/start.gif" alt="npx archkeeper shows what it found in the project and asks: set up this project, look first and change nothing, or scan a project you downloaded" width="100%"></p>

| What happens                            | Without archkeeper                        | With archkeeper                                                                                           |
| --------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| You come back the next day              | You may explain it all again              | Claude starts with the goal, decisions and next step you saved                                            |
| Claude tries to delete your home folder | Only Claude Code's own checks can stop it | [One more check](#what-the-safety-checks-stop) blocks it                                                  |
| Claude writes a secret key into code    | You may notice it too late                | Blocked, if archkeeper recognizes the key                                                                 |
| Claude says "Done"                      | You find out yourself whether it works    | After a larger change that no test or other check has passed, Claude is [asked to run one](docs/proof.md) |

**Something else is bothering you?** [Find your trouble, and what helps](docs/problems.md).

## How it works

It adds three kinds of files:

- **Rules:** `AGENTS.md` and `CLAUDE.md`, which Claude reads at every start. They name the build and test commands that archkeeper finds in your project, for [ten programming languages](docs/features.md#files).
- **Notes:** your goal, decisions and next step, in `docs/`.
- **Commands and small scripts,** in `.claude/`. You type the commands. Claude Code starts the scripts, which load your notes and check what Claude is about to do.

You can change all of it, [your own edits are never overwritten](docs/update-and-remove.md#files-you-already-have), and [one command takes it out again](docs/update-and-remove.md#remove). It sends your code nowhere, and what Claude reads more at every start [is measured](#measured): about 1% of a session.

**You work in Claude Code as before.** For work that takes more than one session, type `/start` with a short name, and `/save` before you stop. Claude writes the notes. Two sessions in [two worktrees](docs/problems.md) each start with their own.

## Quick start

**You need** Claude Code 2.1.277 or later, and Node.js 22.17.1+, 24.4.1+ or 26+. **Without Node.js the safety checks do not run.** It works on macOS, Linux and [Windows](#good-to-know), in any project.

**1. Commit your work,** so that git can undo any change. No git yet? Run `git init` and commit your files. Then run this in your project's root folder:

```bash
npx archkeeper
```

Choose **Set up this project**, pick a [size](#pick-a-size), read the plan and say yes. Nothing is written before that. To see only the plan, choose **Look first, change nothing**.

- **New to coding agents?** Run `npx archkeeper setup --guided`: it asks [up to three plain questions](docs/features.md#the-guided-start).
- **In a script or CI?** Run `npx archkeeper setup --yes`, which asks nothing.
- **Rather inside Claude Code?** Type `/plugin install archkeeper --marketplace arbindpd96/archkeeper`, then [`/archkeeper:setup`](docs/features.md#set-up-inside-claude-code).

A real run with `--yes`:

<p align="center"><img src="docs/media/setup.gif" alt="archkeeper setup --yes shows a short plan, writes the files and names the next steps: commit, start Claude Code, type /start; then the commands it wrote into AGENTS.md" width="100%"></p>

**2. Commit [the files it wrote](docs/features.md#files).** Your team gets the same setup when they pull. Then start Claude Code, or restart it, and ask for what you want.

## Pick a size

`medium` is picked already. You can [turn single parts on or off](docs/update-and-remove.md#turn-parts-on-or-off) later.

|                                                                          | `small` | `medium` | `full` |
| ------------------------------------------------------------------------ | :-----: | :------: | :----: |
| Rules, safety checks, notes, asking Claude for proof                     |    ✓    |    ✓     |   ✓    |
| Decisions, map, standards, format on edit                                |         |    ✓     |   ✓    |
| List of your code, duplicate check, and tests before done if you say yes |         |          |   ✓    |

Decisions keep your reasons, and the map lists what exists and where. Standards are short rules, with [a config for a linter](docs/standards.md#linter-config) (a tool that finds mistakes in code) if you have none. The list says [where each function is](docs/format-and-tests.md#duplicate-check). Both know TypeScript, JavaScript and Python. Format on edit needs Prettier, Biome, Ruff or Go in your project.

## What the safety checks stop

They are [a safety net, not full protection](docs/guards.md): they read commands and edits, but not what a program then does. On its screens, archkeeper calls them guards.

- **Blocked:** deleting your home folder or the whole project, a plain force-push, a download piped straight into a shell, and edits that seem to hold a secret key. Also some harmless commands, such as `rm -rf dist` ([change that](docs/guards.md#options)).
- **Asks you first:** `git reset --hard`, `sudo`, `npm publish`, edits to `.env` files, and [commands that delete a database, cloud resources or a container's data](docs/guards.md#databases-cloud-and-containers), such as `terraform destroy` or `docker volume rm`.
- **Missed:** what a script does once it runs, a delete that sits in an SQL file or a migration, a delete written as Python code, commands inside containers, aliases from your git config, and a secret key that a shell command writes into a file. [All known limits](docs/guards.md#known-limits).

## Good to know

- **It has no telemetry.** Its scripts can start your own tools and tests, which may use the network.
- **On Windows, install Git Bash.** Without it, Claude Code runs commands through PowerShell, and archkeeper checks none of them. Our automatic tests run on Windows, but nobody has tried it in Claude Code there yet.
- **Formatting and tests run your project's tools with full access to your computer,** outside Claude Code's sandbox. [Read what to trust](docs/format-and-tests.md#trust-and-known-limits) first.
- **It is made for Claude Code.** Sharing the rules with Codex, Cursor, GitHub Copilot and Gemini CLI is untested, and in Copilot the scripts may block commands and edits. [What works where](docs/other-agents.md).
- **Too long to type?** Put `alias ak='npx archkeeper'` into `~/.zshrc` or `~/.bashrc`, open a new terminal, and type `ak`.

## Check

`npx archkeeper check` finds problems in your setup and in the files Claude reads at every start, such as `CLAUDE.md`. It names the line, suggests a fix and changes nothing. [What it checks](docs/check.md).

<p align="center"><img src="docs/media/check.gif" alt="archkeeper check gives the notes 80 of 100, names the line in CLAUDE.md that imports a missing file, and says how to fix it" width="100%"></p>

## Update and remove

Once your project is set up, `npx archkeeper` offers both.

`npx archkeeper update` merges a new version with your changes. Where both changed the same lines of a text, it marks them and you choose. `npx archkeeper remove` takes out what it added and keeps what you changed. [More on both](docs/update-and-remove.md).

**Used a version before 0.4.0?** `update` gives the slash commands [shorter names](docs/update-and-remove.md#the-shorter-names-of-040). If you installed the plugin, [update the project first, then the plugin](docs/plugin.md#if-your-project-had-its-commands-from-the-plugin).

<p align="center"><img src="docs/media/lifecycle.gif" alt="archkeeper setup, then an update that merges into an edited block, then remove" width="100%"></p>

## More it can do

- **[Scan a downloaded project](docs/scan.md)** before you open it: `npx archkeeper scan <folder>`, started outside it, lists what its Claude Code setup would run, allow or send. It does not check its code or install scripts.
- **[Choose how often Claude asks](docs/guards.md#permission-presets):** `setup --permissions strict` asks before a push or a release, and `relaxed` lets the tests and checks you confirm run without asking.
- **[Agents](docs/features.md#agents):** five helpers that plan, review, test and document. They come with the plugin.
- **[Design tokens](docs/features.md#design-tokens):** keep your colours, sizes and fonts in one file. Off until you turn it on.
- **[Superpowers and Spec Kit](docs/superpowers-and-spec-kit.md),** two tools by other people: planning, testing and review skills, and a way to write a spec before the code.

[Everything it adds, with every command](docs/features.md).

## Measured

<!-- measured:begin -->
<!-- prettier-ignore-start -->

**A script writes these numbers, and the bad ones stay in.** Version 0.4.0, 2 January 2027. [How we measure](benchmarks/README.md#the-numbers-in-the-readme) · [All numbers](benchmarks/results/numbers.json)

| What we measured | Result | What it means for you |
| --- | ---: | --- |
| Commands from public reports of accidents, stopped | **35 of 56** | Other people reported them, after they lost work or nearly did. We chose which ones to count. 10 are blocked, before 25 you are asked, and 21 pass. On our first count 21 were stopped. Then we read the list and changed the guard. We count texts: in at least 21 the damage happened where the guard cannot look, inside a program or in PowerShell. [Where they come from](benchmarks/accidents/README.md). |
| Everyday commands left alone | **1,559 of 1,599** | Build, test and other scripts of 17 public projects. You are asked before 7, and 33 are blocked: 31 of those delete a folder with `rm -rf`, which [you can allow](docs/guards.md#options). |
| Commands Claude Code typed, left alone | **0.3.2: 1,861 of 2,000 · 0.4.0: 1,912 of 2,000** | From its sessions in 15 public projects, most of them of one company, mostly in Go. In 0.4.0 you are asked before 61, and 27 are blocked. 25 of those only for words such as `rm -rf`, which [you can allow](docs/guards.md#options). [How they were drawn](benchmarks/agent-commands/README.md). |
| Projects the same after you remove it | **24 of 25** | Set up in 25 public projects, then removed. It edited 81 files of theirs; 1 came back different, by 1 byte in all. Only a backup stays, in a folder that git ignores. |
| Read by Claude at every start | **2,244 tokens** | About 1.1% of a session that holds 200,000. The smallest setup takes 1,498, the largest 2,494. Estimated: four characters are one token. |
| Wait before each command Claude runs | **55 ms** | A second has 1,000. Node.js alone needs 38 of them to start. Timed on a computer with macOS (arm64), Node.js 26.5.1. |
| Download | **360 kB** | No other package comes with it. It adds 57 files to a small project; 29 are its own records, for updates and removal. |

**Does Claude work better with it?** Not measured yet. [The rule that decides](benchmarks/scenarios/README.md#how-the-arms-are-compared) is public, and so are all tasks but one. That one becomes public with its first run. Three of those who worked on this version knew it. We will publish the result, whatever it shows.

<!-- prettier-ignore-end -->
<!-- measured:end -->

## Read more

[How archkeeper works](https://arbindprasad.dev/blogs/how-archkeeper-works) · [Roadmap](docs/ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Report a security issue privately](SECURITY.md)

## License

[MIT](LICENSE). Independent community project; not affiliated with, endorsed by, or sponsored by Anthropic. Claude and Claude Code are trademarks of Anthropic, PBC.
