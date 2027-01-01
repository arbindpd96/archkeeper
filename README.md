<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/banner-dark.svg">
    <img src="docs/media/banner-light.svg" alt="archkeeper" width="760">
  </picture>
</p>

<h3 align="center">Help Claude Code remember your project and avoid dangerous commands.</h3>

<p align="center">One command adds rules, notes and safety checks to your project.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/archkeeper"><img src="https://img.shields.io/npm/v/archkeeper?label=npm&color=cb3837" alt="npm version"></a>
  <a href="https://github.com/arbindpd96/archkeeper/actions/workflows/ci.yml"><img src="https://github.com/arbindpd96/archkeeper/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f80ed" alt="License: MIT"></a>
</p>

- **It remembers.** Your goals, decisions and next step stay in the project, and a new session starts with them.
- **It guards.** It blocks many dangerous commands, such as `rm -rf ~` or a plain force-push, which can erase your team's work, and edits that seem to put a secret key into your code. It is [a safety net, not full protection](docs/guards.md#known-limits).
- **It asks for proof.** archkeeper asks Claude to end each change with a short report: what it changed, what it ran and what you can check yourself.
- **It keeps your words.** Rules and notes are plain text that you can read and change, and [your own edits are never overwritten](docs/update-and-uninstall.md#files-you-already-have).

## Quick start

**You need** Claude Code 2.1.277 or later, and Node.js 22.17.1+, 24.4.1+ or 26+ installed. **Without Node.js the safety guards do not run.** It works on macOS, Linux and [Windows](#good-to-know), in any project.

Run this in your project's root folder. It shows the plan and asks before it writes anything:

```bash
npx archkeeper init
```

**New to coding agents?** Run `npx archkeeper init --guided` instead. It asks [up to three plain questions](docs/features.md#the-guided-start). In a new folder, run `git init` first, so that you can undo any change.

**Just looking?** `npx archkeeper init --dry-run` shows the plan and writes nothing.

The recording shows a real run. `--yes` skips the questions:

<p align="center"><img src="docs/media/init.gif" alt="archkeeper init --yes shows the plan and writes the setup, then the AGENTS.md it wrote" width="100%"></p>

**Commit all the files it wrote,** so that your team gets the same setup ([full list](docs/features.md#files)).

Start Claude Code, or restart it. Type `/new-feature` and a short name for what you want to build, such as `/new-feature checkout-flow`. Type `/handoff` before you stop, and the next session continues from there.

## Doctor

`npx archkeeper doctor` finds problems in your setup and in the memory files, which Claude reads at every start, such as `CLAUDE.md`. It names the line and suggests a fix. It works in any project and changes nothing. [What it checks, and how to fix it](docs/doctor.md).

<p align="center"><img src="docs/media/doctor.gif" alt="archkeeper doctor names the line in CLAUDE.md that imports a missing file, and a fix; with the file there, it finds no errors" width="100%"></p>

## Update and uninstall

`npx archkeeper update` merges a new version with your changes. Where you and the new version changed the same lines of a text, it marks both in the file, and you choose. `npx archkeeper uninstall` removes what it added and keeps what you changed. [More on both](docs/update-and-uninstall.md).

<p align="center"><img src="docs/media/lifecycle.gif" alt="archkeeper init, then an update that merges into an edited block, then uninstall" width="100%"></p>

## Pick a preset

A preset decides how much archkeeper adds. `init` asks which one you want; the default is `medium`. You can [turn single parts on or off](docs/update-and-uninstall.md#turn-parts-on-or-off) later.

|                                                       | `small` | `medium` | `full` |
| ----------------------------------------------------- | :-----: | :------: | :----: |
| Shared rules, safety guards, feature memory, proof    |    ✓    |    ✓     |   ✓    |
| Decisions, map, standards, format on edit             |         |    ✓     |   ✓    |
| Duplicate check, and tests before done if you say yes |         |          |   ✓    |

Decisions keep your reasons, the map lists what exists and where, and standards are short rules for TypeScript, JavaScript and Python: [everything it adds](docs/features.md). Format on edit needs Prettier, Biome or Ruff. A linter is a tool that finds mistakes in code. If your project has none, the standards add [a small config for one](docs/standards.md#linter-config).

## More it can do

- **[Check a downloaded project](docs/inspect.md)** before you open it: `npx archkeeper inspect <folder>`, started outside it, lists what its Claude Code setup would run, allow or send. It does not check the code itself or its install scripts.
- **[Commands](docs/features.md#commands-and-other-tools):** `/adr` and `/why` for decisions (from `medium`), `/doctor-fix` for memory files, `/resolve` for update conflicts.
- **[Agents](docs/features.md#agents):** five helpers that plan, review, test and document, in a separate Claude Code plugin. You can [offer it to your team](docs/features.md#team-settings).
- **[Design tokens](docs/features.md#design-tokens):** keep your colours, sizes and fonts in one file, and Claude gets [a hint](docs/features.md#hardcoded-design-values) to use them.
- **[Superpowers and Spec Kit](docs/superpowers-and-spec-kit.md),** two other tools for working with coding agents: `init` can install them after a yes. You need neither.

## Lightness

|                                     | Now                | Limit        |
| ----------------------------------- | ------------------ | ------------ |
| npm package                         | about 344 kB       | 350 kB       |
| Runtime dependencies                | 0                  | 0            |
| Loaded into every session, `small`  | about 1,482 tokens | 1,500 tokens |
| Loaded into every session, `medium` | about 2,229 tokens | 3,000 tokens |
| Loaded into every session, `full`   | about 2,479 tokens | 4,500 tokens |

Our tests fail above a limit. A token is about four characters. About 125 of the tokens are for the plugin's agents, which you have only with the plugin. Your own rules come on top.

## Good to know

- **The guards miss some commands,** and block some harmless ones, such as `rm -rf dist`. [What they see, and how to change them](docs/guards.md).
- **On Windows, install Git Bash.** Without it, Claude Code runs commands through PowerShell, and archkeeper checks none of them. Our automatic tests run on Windows, but nobody has tried it in Claude Code there yet.
- **Formatting and tests run your project's tools with full access to your computer.** archkeeper's scripts (hooks) start them, and Claude Code runs hooks outside its sandbox. [Read what to trust](docs/format-and-tests.md#trust-and-known-limits) first.
- **The guards are made for Claude Code.** Sharing the rules with Codex, Cursor, GitHub Copilot and Gemini CLI is untested, and in Copilot the hooks may block commands and edits. [What works where](docs/other-agents.md).

## Questions

<details>
<summary><b>Does it send my code anywhere?</b></summary>
<br>
No, and it has no telemetry. <code>npx</code> downloads it from npm; Superpowers and Spec Kit come only if you say yes. Its hooks can start your own tools and tests, which may use the network.
</details>

<details>
<summary><b>Does it make Claude's work better?</b></summary>
<br>
Not measured yet. The <a href="benchmarks/README.md">benchmark</a> is built, and we will publish its result, whatever it shows.
</details>

## Read more

- **The story:** [how archkeeper works](https://arbindprasad.dev/blogs/how-archkeeper-works).
- **What comes next:** the [roadmap](docs/ROADMAP.md).
- **Help out:** [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately: [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Independent community project; not affiliated with, endorsed by, or sponsored by Anthropic. Claude and Claude Code are trademarks of Anthropic, PBC.
