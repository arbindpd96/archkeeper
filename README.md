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
</p>

<p align="center">
  One command adds rules, notes, skills and safety hooks to your project.<br>
  The rules, notes and skills are plain text you can read and edit, and your own edits are never overwritten.
</p>

## Why archkeeper

| The problem                                               | What archkeeper does                                  |
| --------------------------------------------------------- | ----------------------------------------------------- |
| A new session forgets your decisions and progress.        | Saves them in your project and loads them again.      |
| The agent writes a second copy of code you already have.  | Gives it a map of the project to check first.         |
| One bad command deletes your files or leaks a key.        | Checks commands and edits before they run.            |
| Setup tools overwrite the instructions you wrote by hand. | Keeps your text and merges its own changes around it. |

Read the story in three parts: [why AI coding agents forget](https://arbindprasad.dev/blogs/why-ai-coding-agents-forget), [how archkeeper works](https://arbindprasad.dev/blogs/how-archkeeper-works) and [the thinking behind it](https://arbindprasad.dev/blogs/the-architecture-behind-archkeeper).

## Quick start

You need Claude Code 2.1.277 or later and Node.js 22.17.1+, 24.4.1+ or 26+ on your PATH. **Without Node.js the safety guards do not run.** The [strict permission preset](docs/guards.md#permission-presets) needs Claude Code 2.1.295 or later. archkeeper works on macOS, Linux and Windows, for TypeScript, JavaScript and Python.

**1. Set up your project.** Run this in its root folder:

```bash
npx archkeeper init
```

It shows the plan and asks before it writes anything. Add `--dry-run` to only look: it prints the plan and what would change in the files you have. Commit what it wrote, so your team gets it too.

<p align="center"><img src="docs/media/init.gif" alt="archkeeper init --yes detects a TypeScript project, shows the plan and writes the setup, then the AGENTS.md it wrote" width="100%"></p>

**2. Start a feature.** Restart Claude Code, then type:

```text
/new-feature checkout-flow
```

**3. Save your progress before you stop.** The next session continues from there.

```text
/handoff
```

### New to coding agents?

In a new folder, run `git init` first, so you can undo any change. Then run `npx archkeeper init --guided` instead. It asks [up to three plain questions](docs/features.md#the-guided-start), shows the plan and asks before writing.

Then open Claude Code in the folder and say `start`. Claude walks you through one small change and saves your notes. Steps 2 and 3 come after that.

## What you get

| Part            | What it does                                                                                                                                                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared rules    | `AGENTS.md` holds your project's rules and commands                                                                                                                                                                        |
| Safety guards   | [Block or ask](docs/guards.md) before dangerous commands and leaked secrets                                                                                                                                                |
| Project memory  | [Keeps](docs/memory-and-decisions.md) goals, decisions, next steps and a map of the code                                                                                                                                   |
| Proof and tests | Asks for [proof](docs/proof.md) that a task is done; can [run your tests](docs/format-and-tests.md#tests-before-done) first                                                                                                |
| Clean code      | [Formats and lints](docs/format-and-tests.md) each edit, with your own tools and short [standards](docs/standards.md); `full` also [hints at duplicates](docs/format-and-tests.md#duplicate-check) (59% found in our test) |
| Health checks   | [Finds problems](docs/doctor.md) in your setup, and [lists](docs/inspect.md) what a downloaded project would run                                                                                                           |

[Everything it adds](docs/features.md) lists all the parts and files. The skills can also come [from a Claude Code plugin](docs/plugin.md), but the plugin alone has no guards, hooks, rules or settings.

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
- **Not tested with GitHub Copilot.** The hooks [may block its commands and edits](docs/other-agents.md#known-limits).

## Pick a preset

`init` asks which one you want; the default is `medium`.

|                                                       |   `small`   | `medium`  |   `full`    |
| ----------------------------------------------------- | :---------: | :-------: | :---------: |
| Shared rules, safety guards, feature memory, proof    |      ✓      |     ✓     |      ✓      |
| Decisions, map, standards, format on edit             |             |     ✓     |      ✓      |
| Duplicate check, and tests before done if you say yes |             |           |      ✓      |
| Loaded into every session, at most                    | 1.5k tokens | 3k tokens | 4.5k tokens |

Every preset also has `/resolve`, `/doctor-fix` and the [permission presets](docs/guards.md#permission-presets). Format on edit needs a formatter in your project.

In a script, choose with `--preset small|medium|full`. Add or leave out single parts with `--modules=+knowledge,-format-on-edit`.

## Lightness

|                                     | Now                | Limit        |
| ----------------------------------- | ------------------ | ------------ |
| npm package                         | about 346 kB       | 350 kB       |
| Runtime dependencies                | 0                  | 0            |
| Loaded into every session, `small`  | about 1,480 tokens | 1,500 tokens |
| Loaded into every session, `medium` | about 2,228 tokens | 3,000 tokens |
| Loaded into every session, `full`   | about 2,478 tokens | 4,500 tokens |

CI fails when a limit is passed. Tokens are an estimate, not a measurement: characters divided by 4, on the example project where the preset is largest, with the session-start text counted at its cap. The descriptions of the plugin's agents count too, though only the plugin loads them. Your own CLAUDE.md and rules come on top.

## Update and uninstall

| Command                         | What it does                                                                                 |
| ------------------------------- | -------------------------------------------------------------------------------------------- |
| `npx archkeeper update`         | Merges fixes with your changes. Where both changed the same lines, you choose.               |
| `npx archkeeper update --check` | Changes nothing. Tells you, or your CI, if there is something to update.                     |
| `npx archkeeper modules`        | Lists the parts of your setup. `modules enable <id>` or `modules disable <id>` switches one. |
| `npx archkeeper uninstall`      | Removes what archkeeper added, but keeps what you changed. Saves a backup.                   |

<p align="center"><img src="docs/media/lifecycle.gif" alt="archkeeper init sets up a project; update merges the kit's change into an edited kit block; uninstall removes the rest" width="100%"></p>

To settle conflicts an update left, run `/resolve` in Claude Code: it proposes a result and writes only after your yes. [More on updates, files you already had and exit codes](docs/update-and-uninstall.md).

## Doctor

```bash
npx archkeeper doctor
```

It names the file and line of each problem in your setup and memory files, suggests a fix, and scores the memory files from 0 to 100. It works in any project, changes nothing and stays offline. [See what it checks](docs/doctor.md).

**To fix what it finds** in your memory files, type `/doctor-fix` in Claude Code, then run `npx archkeeper fix` in your own terminal. It writes only the diffs you approve, and `--undo` takes them back.

Without a terminal, in CI or in Claude Code's shell, `fix` only shows the diffs, and an agent gains nothing through it that it could not do with its own edit tool. [How guided fixes work](docs/doctor.md#fix-what-it-finds).

## Inspect a downloaded project

A project from the internet can bring its own hooks, MCP servers and permissions. List what they would run, allow or send before you open it:

```bash
cd ~
npx archkeeper inspect Downloads/some-project
```

Start it from outside, since `npx` can run code of the folder it starts in. `inspect` runs, changes and sends nothing. It judges nothing and skips the code: [see what it covers](docs/inspect.md).

## Questions

<details>
<summary><b>Will it overwrite my CLAUDE.md or my settings?</b></summary>
<br>
No. It adds its own marked blocks and settings entries, and leaves your lines as they are. Your hooks stay too, and <code>init</code> <a href="docs/update-and-uninstall.md#files-you-already-have">warns you</a> when both would run.
</details>

<details>
<summary><b>Does it work with Codex, Cursor, Gemini CLI or Copilot?</b></summary>
<br>
The rules, skills, feature memory and decisions should, by each tool's documentation; we have not tested it. For Codex and Gemini CLI, run <code>npx archkeeper init --agents codex,gemini</code>. The guards and other hooks are made for Claude Code. See <a href="docs/other-agents.md">what works where</a>.
</details>

<details>
<summary><b>Does it send my code anywhere?</b></summary>
<br>
No. archkeeper itself makes no network calls. Its hooks can start your own tools and tests, which may. Superpowers (<a href="https://github.com/obra/superpowers#visual-companion-telemetry">its network use</a>) and Spec Kit are downloaded only if you say yes.
</details>

<details>
<summary><b>Can I use it with Superpowers or Spec Kit?</b></summary>
<br>
Yes, <code>init</code> offers to install either one. See <a href="docs/superpowers-and-spec-kit.md">Superpowers and Spec Kit</a>.
</details>

<details>
<summary><b>Can I run it in CI?</b></summary>
<br>
Yes. Add <code>--yes</code> so it asks no questions. The <a href="docs/update-and-uninstall.md#exit-codes-and-ci">exit codes</a> tell your CI what happened.
</details>

## What's next

- **v0.1 to v0.3:** the first releases, which bring what this page describes, and design tokens.
- **v0.4:** Figma and Storybook sync, accessibility checks.
- **v0.5 to v1.0:** deeper code maps, a local dashboard, more languages, team features.

The full plan is in the [roadmap](docs/ROADMAP.md).

## Contributing

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Please report security issues privately, as [SECURITY.md](SECURITY.md) describes.

## License

[MIT](LICENSE). Independent community project; not affiliated with, endorsed by, or sponsored by Anthropic. Claude and Claude Code are trademarks of Anthropic, PBC.
