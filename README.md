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
</p>

- **It remembers.** Your goals, decisions and next step stay in the project, and every new session starts with them.
- **It guards.** It stops commands such as `rm -rf ~` or a plain force-push, and edits that would write a key into your code. It is [a safety net, not a sandbox](docs/guards.md#known-limits).
- **It asks for proof.** When a task is done, Claude is asked what it changed, what it ran and what you can check yourself.
- **It keeps your words.** Rules and notes are plain text in your project, and your own edits are never overwritten.

## Quick start

Run this in your project's root folder. It shows the plan and asks before it writes anything:

```bash
npx archkeeper init
```

<p align="center"><img src="docs/media/init.gif" alt="archkeeper init --yes detects a TypeScript project, shows the plan and writes the setup, then the AGENTS.md it wrote" width="100%"></p>

Then restart Claude Code. Start a feature with `/new-feature checkout-flow`, and type `/handoff` before you stop. The next session continues from there.

**You need** Claude Code 2.1.277 or later and Node.js 22.17.1+, 24.4.1+ or 26+ on your PATH. **Without Node.js the safety guards do not run.** It works on macOS, Linux and Windows, for TypeScript, JavaScript and Python.

**New to coding agents?** Run `npx archkeeper init --guided` instead. It asks [up to three plain questions](docs/features.md#the-guided-start).

## Doctor

`npx archkeeper doctor` finds problems in your setup and memory files, names the line and suggests a fix. It works in any project and changes nothing. [See what it checks, and how to fix what it finds](docs/doctor.md).

<p align="center"><img src="docs/media/doctor.gif" alt="archkeeper doctor reports that CLAUDE.md imports a style guide that does not exist, with the line and a fix; once the file is there, it finds no errors" width="100%"></p>

## Update and uninstall

`npx archkeeper update` merges a new version with your changes. Where both changed the same lines, you choose. `npx archkeeper uninstall` removes what it added and keeps what you changed. [More on both](docs/update-and-uninstall.md).

<p align="center"><img src="docs/media/lifecycle.gif" alt="archkeeper init sets up a project; update merges the kit's change into an edited kit block; uninstall removes the rest" width="100%"></p>

## Pick a preset

`init` asks which one you want; the default is `medium`. You can [turn single parts on or off](docs/update-and-uninstall.md#turn-parts-on-or-off) later.

|                                                       |   `small`   | `medium`  |   `full`    |
| ----------------------------------------------------- | :---------: | :-------: | :---------: |
| Shared rules, safety guards, feature memory, proof    |      ✓      |     ✓     |      ✓      |
| Decisions, map, standards, format on edit             |             |     ✓     |      ✓      |
| Duplicate check, and tests before done if you say yes |             |           |      ✓      |
| Loaded into every session, at most                    | 1.5k tokens | 3k tokens | 4.5k tokens |

## More it can do

- **[Check a downloaded project](docs/inspect.md)** before you open it: `inspect`, started from outside its folder, lists what its Claude Code setup would run, allow or send.
- **[Agents](docs/features.md#agents):** five helpers that plan, review, test and document, from the Claude Code plugin.
- **[Team settings](docs/features.md#team-settings):** offer that plugin to everyone who works on the project.
- **[Design tokens](docs/features.md#design-tokens):** keep your colours, sizes and fonts in one file, then check it or import an export.
- **[Hardcoded design values](docs/features.md#hardcoded-design-values):** Claude gets a hint when it types a value that already has a name.
- **[Superpowers and Spec Kit](docs/superpowers-and-spec-kit.md):** it works with both, and `init` offers to install them.

[Everything it adds](docs/features.md) lists all the parts and files.

## Lightness

|                                     | Now                | Limit        |
| ----------------------------------- | ------------------ | ------------ |
| npm package                         | about 332 kB       | 350 kB       |
| Runtime dependencies                | 0                  | 0            |
| Loaded into every session, `small`  | about 1,405 tokens | 1,500 tokens |
| Loaded into every session, `medium` | about 2,153 tokens | 3,000 tokens |
| Loaded into every session, `full`   | about 2,403 tokens | 4,500 tokens |

Measured on 30 December 2026, without extra modules. CI fails when a limit is passed. Tokens are an estimate: characters divided by 4. Your own CLAUDE.md and rules come on top.

<!-- [benchmark]: the chart goes here after the first real run. -->

## Good to know

- **The guards miss some commands,** and block some harmless ones, such as `rm -rf dist`. [What they see, and how to change them](docs/guards.md).
- **The format and test hooks run your project's tools with full access,** outside Claude Code's sandbox. [Read what to trust](docs/format-and-tests.md#trust-and-known-limits) first.
- **The guards are made for Claude Code.** Codex, Cursor and Gemini CLI should be able to share the rules and notes, but we have not tested it. GitHub Copilot's commands and edits may be blocked by the hooks. [What works where](docs/other-agents.md).

## Questions

<details>
<summary><b>Will it overwrite my CLAUDE.md or my settings?</b></summary>
<br>
No. It adds its own marked blocks and settings entries, and leaves your lines and hooks as they are. See <a href="docs/update-and-uninstall.md#files-you-already-have">files you already have</a>.
</details>

<details>
<summary><b>Does it send my code anywhere?</b></summary>
<br>
No. archkeeper itself makes no network calls. Its hooks can start your own tools and tests, which may. Superpowers (<a href="https://github.com/obra/superpowers#visual-companion-telemetry">its network use</a>) and Spec Kit are downloaded only if you say yes.
</details>

<details>
<summary><b>Does it make Claude's work better?</b></summary>
<br>
We have not measured that yet. The <a href="benchmarks/README.md">benchmark</a> is built, and we will publish its result, whatever it shows.
</details>

<details>
<summary><b>Can I run it in CI?</b></summary>
<br>
Yes. Add <code>--yes</code> so it asks no questions. The <a href="docs/update-and-uninstall.md#exit-codes-and-ci">exit codes</a> tell your CI what happened.
</details>

## Read more

- **The story:** [why AI coding agents forget](https://arbindprasad.dev/blogs/why-ai-coding-agents-forget), [how archkeeper works](https://arbindprasad.dev/blogs/how-archkeeper-works) and [the thinking behind it](https://arbindprasad.dev/blogs/the-architecture-behind-archkeeper).
- **What comes next:** Figma and Storybook sync, and accessibility checks. See the [roadmap](docs/ROADMAP.md).
- **Help out:** read [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately, as [SECURITY.md](SECURITY.md) describes.

## License

[MIT](LICENSE). Independent community project; not affiliated with, endorsed by, or sponsored by Anthropic. Claude and Claude Code are trademarks of Anthropic, PBC.
