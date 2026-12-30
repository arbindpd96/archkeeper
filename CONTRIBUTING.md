# Contributing to archkeeper

Thanks for helping. This guide is short on purpose: most rules are enforced by tooling, so CI will tell you when something is off.

## Setup

```bash
git clone https://github.com/arbindpd96/archkeeper.git
cd archkeeper
npm install        # Node ^22.22.2 or >= 24.15; also installs the git hooks
npm run check      # everything CI runs
```

## Workflow

1. Open or pick an issue. For anything non-trivial, agree on the approach in the issue first.
2. Branch from `main`: `feat/<short-name>`, `fix/<short-name>`, `docs/<short-name>`.
3. Make small, atomic commits with [Conventional Commits](https://www.conventionalcommits.org) messages: `feat(core): add module loader`.
4. Open a PR using the template. The PR title must also be a conventional commit (it becomes the squash-merge message).
5. CI must be green. PRs merge by **rebase** (to keep atomic commits) or **squash** (for noisy histories). `main` has a linear history.

To add coding rules for a framework or a language, follow [Write a standards pack](docs/packs.md): it needs no code.

Commits are authored by people. Do not add AI co-author trailers or "generated with" lines. commitlint rejects them.

The `Commit authors` CI job checks every commit in a PR. It fails on a bot author or co-author, an AI coding tool's address, or an AI attribution line. Human contributors keep their own authorship. Dependabot is the one bot exception: its dependency bumps keep `dependabot[bot]` authorship, but only on its own PRs, which merge by rebase once `CI passed` is green.

## What CI checks

| Gate           | Command                      | What it enforces                                                                                                     |
| -------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Formatting     | `npm run format:check`       | Prettier, 110 columns, single quotes                                                                                 |
| Lint           | `npm run lint`               | typescript-eslint strict, readability limits, JSDoc, layer boundaries (ADR-0011)                                     |
| Types          | `npm run typecheck`          | TypeScript strict, `noUncheckedIndexedAccess`                                                                        |
| Comment policy | `npm run comments`           | See [Comments](#comments)                                                                                            |
| Brand          | `npm run brand`              | The product slug appears only in `src/core/brand.ts`; `package.json` `name` and `bin` match it                       |
| Schemas        | `npm run schema:check`       | `schema/*.json` match the zod schemas in `src/core`; `npm run schema` rewrites them                                  |
| Demo GIFs      | `npm run demos`              | GIFs come from tapes within 2 MB and 20 s (30 s hero or live); each module and command declares a demo or internal   |
| Tests          | `npm test`                   | Vitest: Linux on Node 22/24/26, macOS (Intel) + Windows on 24                                                        |
| Build          | `npm run build`              | tsdown bundle in `dist/`, licenses of inlined code; CI checks that two builds are identical                          |
| Context budget | `npm run context`            | Each preset's always-on context and the warm `init` time, from the built CLI, stay within `budgets.json`             |
| Hook latency   | `npm run latency`            | Each built hook's p95 time on its sample payloads, against `budgets.json`; gated on ubuntu CI, reported on every OS  |
| Package        | `npm run package`            | publint, pack snapshot, 0 runtime deps, no install scripts, budgets; CI adds publish dry run                         |
| End-to-end     | `npm run e2e`                | The packed tarball from init to uninstall, offline, updating to a synthetic next kit; not in `npm run check`         |
| Dogfood        | `npm run dogfood`            | CI fails on a pending kit change, a `doctor` error or a kit file edited by hand; the command applies what is pending |
| Benchmark      | `npm run bench`              | Not a CI job. Plays the benchmark's recorded sessions; no key, no cost                                               |
| Release        | CI only                      | Dry run: release guards (reported), prepare strip, release package checks, `npm stage publish`                       |
| Install smoke  | CI only                      | The packed tarball installs under a path with a space and runs on ubuntu, macOS (Intel) and Windows                  |
| Node.js gate   | CI only                      | The built bin rejects Node.js 18, 20, 22.17.0 and 23 and runs on 22.17.1                                             |
| Commits        | commitlint                   | Conventional Commits, no AI attribution trailers                                                                     |
| Commit authors | CI only                      | No bot or AI-tool authors or co-authors (Dependabot only on its own PRs), no AI attribution                          |
| Changeset      | CI only                      | A PR touching a published folder adds a changeset, unless it is labelled `no-release`                                |
| PR title       | action-semantic-pull-request | Conventional Commits title (it becomes the squash message)                                                           |
| Security       | CodeQL, dependency review    | Code scanning; no new dependency with a known vulnerability of moderate severity or higher                           |

**macOS.** GitHub sometimes has no macOS machine for hours, so on a normal PR `CI passed` does not depend on getting one ([ADR-0009's note](docs/adr/0009-toolchain-and-quality-gates.md#notes)):

- `macOS result` starts once Linux and Windows have passed. A macOS job that ran must have passed. One without a machine after 15 more minutes is excused, and a warning on the run names it, unless it failed in an earlier attempt of the same run and has not passed since.
- An excused job can still get its machine later. Before you merge, look at the `macOS when available` jobs too: a red one is a real failure, even beside a green `CI passed`. Don't use auto-merge on such a PR: it would merge before anyone sees the red job.
- macOS stays required on a push to `main`, before a release is staged, and on a PR that changes the `version` in `package.json`, the CI or release workflows, `scripts/macos-*.mjs` or `scripts/lib.mjs`. The PR is compared with `main`, so a stacked PR counts what its base branch changes too. Title, labels and branch name play no part. If such a PR got no machine, re-run the failed jobs later.
- A draft PR runs no macOS tests, so its `CI passed` is always red: mark it as ready for review, which starts a new run with them.
- `macOS nightly` tests `main` every night, on Apple chips; every other macOS job runs on Intel. It is red when a job failed or got no machine.

The pre-commit hook runs Prettier, ESLint and the comment check on staged files, and commit-msg runs commitlint. Types and tests run in CI (and in `npm run check`), not in the hook, to keep commits fast.

## Code style

**Readable code over clever code.** A reader should understand a function from its name, its parameters and its body, without comments.

- Small functions with descriptive names. Limits (enforced): function ≤ 50 lines, cyclomatic complexity ≤ 10, ≤ 4 parameters, nesting depth ≤ 3, file ≤ 300 lines.
- Strict TypeScript and ESM. No `any`; use `unknown` and narrow. Exported functions declare their types.
- Validate external input (files, CLI args, network) at the boundary. Trust types inside.
- Never swallow errors. Throw errors whose message tells the user what to do next.
- No runtime dependencies (ADR-0011). Every library is a devDependency that tsdown inlines, and `budgets.json` caps the size (ADR-0017).
- Simplicity first: no speculative options, abstractions or "for later" code.

## Comments

We keep comments few and useful. The rules:

1. **Exported functions, classes and types get a one-line JSDoc summary** of what they do or guarantee.
   Add `@param` and `@returns` only when the name and type do not already say it.
2. **Inside code, comment only a non-obvious _why_**: a constraint, a workaround, a surprising decision. Never the _what_.
3. **Not allowed** (CI fails):
   - JSDoc that only restates the symbol's name (`jsdoc/informative-docs`); plain `//` comments that restate code are caught in review
   - trailing inline comments (`no-inline-comments`), except tool pragmas such as `// archkeeper:allow-secret`
   - commented-out code
   - decorative divider lines
   - `TODO` / `FIXME` without an issue: write `TODO(#123): ...`
   - in files with 20+ code lines: non-JSDoc comment lines above 15% of code lines (tool directives such as `eslint-disable` don't count)
   - `eslint-disable` without a `-- reason`

```ts
// ✗ restates the code
// increment the retry counter
retries += 1;

// ✓ explains a non-obvious why
// GitHub returns 202 while computing stats; retrying is the documented behaviour.
retries += 1;
```

```ts
/** Resolves enabled modules and their dependencies in install order. */
export function resolveModules(config: KitConfig): Module[] { ... }
```

## Pragmas

`// archkeeper:allow-secret` on the same line tells the secret guard that a line which looks like a credential is a deliberate fixture.
Use it only in tests, and never on real secrets.
The guard honours it only on a line that is already in the file, so an agent that writes a new marked line, or edits the secret on one, through the Write, Edit, MultiEdit or NotebookEdit tools has to ask you first.
Shell writes are not checked for secrets, so review fixtures that a command adds.

## Tests

- Vitest. Test behaviour through public functions.
- Code that writes files is tested in a temp directory. Assert the resulting tree, then run it again to prove it is idempotent.
- No network, no real home directory, no dependence on test order.

## Docs

- Added a package, module or shared util? Update `docs/architecture.md` in the same PR.
- Made a project-wide decision? Add an ADR (`docs/adr/`, copy the template) and a row in `docs/decisions.md`.
- Shipped a user-facing feature? Add it to the README, with a section there or a page under `docs/` that the README links to, and a demo GIF (`docs/media/tapes/<feature>.tape`, see [Demo GIFs](#demo-gifs)).

## Demo GIFs

Every user-facing feature ships a section, in the README or on a page under `docs/` that the README links to, and a GIF recorded with [VHS](https://github.com/charmbracelet/vhs) from `docs/media/tapes/<feature>.tape`.

- **Brand placeholders.** Write commands as `Type "{{brand.binName}} init"`, never with the product name. `scripts/render-tapes.mjs` fills `{{brand.*}}` from `src/core/brand.ts` into a temp copy, so a tape never runs through `vhs` directly and GIFs always show the current command.
- **Tape header.** A `# fixture: <name>` line names the `examples/` project the tape runs in. A `# repo` line makes the fixture copy a git repository with one commit, as a real project is: made without your `GIT_*` variables, git config or templates, and with an empty `core.hooksPath` folder of its own, so none of your global git hooks run in it. Font, size and theme come from `docs/media/tapes/_settings.tape`, and the script adds the output path, so tapes contain no `Output`, `Source` or settings other than `Set TypingSpeed` and, where a command prints more than 22 rows, `Set Height`.
- **Tapes are shell scripts.** The script refuses `Env`, `Hide`, `Screenshot`, `Copy` and `Paste` anywhere on a line. It gives the tape's shell only `PATH`, terminal and locale variables, and, except for live tapes, a throwaway `HOME`.
- **CI tapes.** The `demo-gifs` workflow renders every tape not marked `# live` against the packed CLI and uploads the GIFs as the `demo-gifs` artifact. It never commits: the maintainer runs `npm run gifs:pull -- <run-id>` and commits the GIFs. `gifs:pull` accepts only a successful run of this repository that neither a fork nor Dependabot started, and prints the run's commit and branch.
- **Live tapes.** A tape marked `# live` needs a real Claude Code session, so the maintainer records it with `node scripts/render-tapes.mjs --live <feature>` after `npm run build`. It runs in your real shell with your real `HOME`, so record only tapes you wrote or reviewed, preferably in a throwaway VM or container (VHS ships a Docker image, `ghcr.io/charmbracelet/vhs`) that holds only a narrowly scoped key. `--live` refuses a tape when anyone but you (the repo-local `git config user.email`) committed to it, to `_settings.tape` or to its fixture. Before it records, it opens Claude Code in the new example folder: choose Yes when it asks whether you trust the folder, then type `/exit`. It also refuses any VHS other than the 0.12.1 that CI pins. Homebrew has only 2.x, a new renderer our tapes have not been tried with, so take 0.12.1 from its [release page](https://github.com/charmbracelet/vhs/releases/tag/v0.12.1), and install ttyd, ffmpeg and JetBrains Mono too.
- **Limits.** A GIF is at most 2 MB and 20 s, or 30 s for a tape marked `# hero` or `# live`, since a live GIF also records the wait for Claude's answers. `npm run demos` checks committed GIFs, and the workflow checks rendered ones.
- **Modules.** Every `modules/<id>/module.json` declares `demo: {tape, section}` or `internal: true`. A demo needs `docs/media/tapes/<tape>.tape`, a committed `docs/media/<tape>.gif` and a heading named `section`, in the README or on a page under `docs/` that the README links to, whose section shows the GIF; `npm run demos` checks all three.
- **New workflow files.** Pushing `.github/workflows/*` over HTTPS needs the `workflow` scope: `gh auth refresh -h github.com -s workflow`.

## Changesets

The maintainer versions releases locally with [changesets](https://github.com/changesets/changesets) (ADR-0013). No bot opens version PRs or commits.

- Every user-facing PR adds a changeset: run `npm run changeset`, pick the bump, and write the changelog line. Commit the generated `.changeset/*.md` with the change.
- CI fails a PR that changes `src/`, `modules/`, `packs/` or `schema/` without a changeset. If the change needs no release, the maintainer labels the PR `no-release` and re-runs the failed `Changeset` job.
- Before tagging, the maintainer runs `npm run version-packages`, which applies the changesets to `package.json` and `CHANGELOG.md`.
- Release candidates use pre mode: `npx changeset pre enter rc` first, and `npx changeset pre exit` before the final release.
- Tagging, the staged publish and its 2FA approval are in the maintainer runbook, [docs/releasing.md](docs/releasing.md).

## Working with AI agents

This repo dogfoods its own Claude Code setup: the built CLI writes the kit's parts of `CLAUDE.md`, `AGENTS.md` and `.claude/`. AI-assisted contributions are welcome
and are held to exactly the same standards. You are the author and you are responsible for every line.

After a change to `src/hooks/`, `modules/` or the kit version, run `npm run dogfood`, review what it changed and commit that in the same PR. The `Dogfood` CI job fails until you do. Restart Claude Code when hooks or settings changed.

Every release updates this repo first: right after `npm run version-packages`, run `npm run dogfood` and commit both together, since the lock and the config name the kit version.
