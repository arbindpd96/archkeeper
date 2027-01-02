# Contributing to archkeeper

Thanks for helping. Most rules are enforced by tooling, so CI will tell you when something is off.

## Your first contribution

You need git and Node.js 22.22.2, 24.15 or 26, or a later release of these. Pick a [good first issue](https://github.com/arbindpd96/archkeeper/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) and say in it that you take it. Fork this repository on GitHub, then get your fork and see what the kit does to a copy of an example project:

```bash
git clone https://github.com/<you>/archkeeper.git
cd archkeeper
npm install
git switch -c fix/my-change
npm run build
cp -r examples/ts-app ../try-app
node dist/cli.mjs setup --yes --cwd ../try-app
```

Setup warns that `try-app` is not a git repository. That is expected. If npm names vulnerabilities, they are in development tools, not in our package.

Make your change. To try it, run `npm run build` again and use a new copy, such as `../try-app-2`. Then run what belongs to your change:

| You changed                               | Run                                                                                                   |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| A page, such as `README.md` or in `docs/` | `npx vitest run test/page-links.test.ts`                                                              |
| Code in `src/`                            | `npx vitest related --run src/hooks/runtime/proof/check-kinds.ts` with your file, `npm run typecheck` |
| A test                                    | `npx vitest run test/detect.test.ts` with your file, `npm run typecheck`                              |
| `src/`, `modules/`, `packs/` or `schema/` | `npm run changeset`: patch for a fix, minor for something new, and a changelog line                   |
| `modules/`, `src/hooks/` or `src/system/` | `npm run dogfood`, and commit what it changes here                                                    |

- **`related` starts hundreds of test files?** Then half the code uses your file, as with `src/core/detect.ts`. Stop it, and run only the tests that name the file: `git grep -l "core/detect.js" test` finds them. CI runs the others.
- **A page can have a test of its own.** `git grep -l guards.md test` finds those of `docs/guards.md`.
- **A stored output differs on purpose?** Add `-u` at the end, after the file, and read what changed. In front of the file it renews the outputs of all tests.

Commit and push:

```bash
git add -A
git commit -m "fix(core): say what changed"
git push -u origin fix/my-change
```

The commit hook formats and checks your files. Open a pull request on GitHub, as ready for review and not as a draft: on a draft, the check `CI passed` is always red. CI runs everything else, in about 10 to 25 minutes. On your first pull request it may wait until the maintainer starts it. To run it all yourself first, use `npm run check`; you don't have to.

When a check is red, open it: the last lines say what to do. The table under [What CI checks](#what-ci-checks) names the command that repeats it on your computer.

## Workflow

- To add coding rules for a framework or a language, follow [Write a standards pack](docs/packs.md): it needs no code.
- To add another coding agent to `--agents`, follow [Add your agent](docs/add-your-agent.md).
- To have `AGENTS.md` name the commands of one more language, follow [Add a language's commands](#add-a-languages-commands).
- For anything that is not small, agree on the approach in the issue first.
- Branch names and commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `feat/<short-name>`, `feat(core): add module loader`. So does the PR title, which becomes the squash-merge message.
- CI must be green. PRs merge by **rebase** (to keep atomic commits) or **squash** (for noisy histories).
- Commits are authored by people. Do not add AI co-author trailers or "generated with" lines; commitlint and CI reject them.

## Add a language's commands

`setup` writes into `AGENTS.md` how to build and test a project. One more language, such as Swift with its `Package.swift`, takes about ten lines:

1. **Name it** in `LANGUAGES` and `LANGUAGE_NAMES` in `src/core/stack-profile.ts`.
2. **Say its commands** in `src/core/language-commands.ts`: a function that looks at the files in the project's root, and its row in `READERS`. Name a command only where a file proves it. A linter, for example, needs its own settings file.
3. **Let it count as a check** in `src/hooks/runtime/proof/check-kinds.ts`. Without this, Claude is asked for a check although it ran the tests.
4. **Test it** with a row in `test/command-table.test.ts` and a made-up project in `PROJECTS` in `test/named-commands-count.test.ts`. That test fails while a command from step 2 is missing in step 3. If `test/code-intelligence.test.ts` fails, Claude Code has no plugin for the language: add its name to `WITHOUT_PLUGIN` there.
5. **Tell people:** `docs/features.md` lists the languages, and `README.md` and `docs/problems.md` count them. `npx vitest run test/language-pages.test.ts` shows what each must say.

You need no file in `packs/languages/`. The `language.json` there adds a formatter that runs after each edit and says how tests look, so that removed and skipped ones are counted; `pack.json` adds coding rules. Then follow the table above: types, changeset (minor) and dogfood.

## What CI checks

| Gate           | Command                      | What it enforces                                                                                                    |
| -------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Formatting     | `npm run format:check`       | Prettier, 110 columns, single quotes                                                                                |
| Lint           | `npm run lint`               | typescript-eslint strict, readability limits, JSDoc, layer boundaries (ADR-0011)                                    |
| Types          | `npm run typecheck`          | TypeScript strict, `noUncheckedIndexedAccess`                                                                       |
| Comment policy | `npm run comments`           | See [Comments](#comments)                                                                                           |
| Brand          | `npm run brand`              | The product slug appears only in `src/core/brand.ts`; `package.json` `name` and `bin` match it                      |
| Schemas        | `npm run schema:check`       | `schema/*.json` match the zod schemas in `src/core`; `npm run schema` rewrites them                                 |
| Demo GIFs      | `npm run demos`              | GIFs come from tapes within 2 MB and 20 s (30 s hero or live); each module and command declares a demo or internal  |
| Tests          | `npm test`                   | Vitest: Linux on Node 22/24/26, macOS (Intel) + Windows on 24                                                       |
| Build          | `npm run build`              | tsdown bundle in `dist/`, licenses of inlined code; CI checks that two builds are identical                         |
| Context budget | `npm run context`            | Each preset's always-on context and the warm `setup` time, from the built CLI, stay within `budgets.json`           |
| Hook latency   | `npm run latency`            | Each built hook's p95 time on its sample payloads, against `budgets.json`; gated on ubuntu CI, reported on every OS |
| Package        | `npm run package`            | publint, pack snapshot, 0 runtime deps, no install scripts, budgets; CI adds publish dry run                        |
| End-to-end     | `npm run e2e`                | The packed tarball from `setup` to `remove`, offline, updating to a synthetic next kit; not in `npm run check`      |
| Dogfood        | `npm run dogfood`            | CI fails on a pending kit change, a `check` error or a kit file edited by hand; the command applies what is pending |
| Benchmark      | `npm run bench`              | Not a CI job. Plays the benchmark's recorded sessions; no key, no cost                                              |
| Release        | CI only                      | Dry run: release guards (reported), prepare strip, release package checks, `npm stage publish`                      |
| Install smoke  | CI only                      | The packed tarball installs under a path with a space and runs on ubuntu, macOS (Intel) and Windows                 |
| Node.js gate   | CI only                      | The built bin rejects Node.js 18, 20, 22.17.0 and 23 and runs on 22.17.1                                            |
| Commits        | commitlint                   | Conventional Commits, no AI attribution trailers                                                                    |
| Commit authors | CI only                      | No bot or AI-tool authors or co-authors (Dependabot only on its own PRs), no AI attribution                         |
| Changeset      | CI only                      | A PR touching a published folder adds a changeset, unless it is labelled `no-release`                               |
| PR title       | action-semantic-pull-request | Conventional Commits title (it becomes the squash message)                                                          |
| Security       | CodeQL, dependency review    | Code scanning; no new dependency with a known vulnerability of moderate severity or higher                          |

**macOS.** GitHub sometimes has no macOS machine for hours, so on a normal PR `CI passed` does not depend on getting one ([ADR-0009's note](docs/adr/0009-toolchain-and-quality-gates.md#notes)):

- `macOS result` starts once Linux and Windows have passed. A macOS job that ran must have passed. One without a machine after 15 more minutes is excused, and a warning on the run names it, unless it failed in an earlier attempt of the same run and has not passed since. One that somebody cancelled while it waited is not excused: re-run the failed jobs.
- An excused job can still get its machine later. Before you merge, look at the `macOS when available` jobs too: a red one is a real failure, even beside a green `CI passed`. Don't use auto-merge on such a PR: it would merge before anyone sees the red job.
- macOS stays required on a push to `main`, before a release is staged, and on a PR that changes the `version` in `package.json`, the CI or release workflows, `scripts/macos-*.mjs`, `scripts/lib.mjs`, `scripts/pull-request.mjs`, how the tests are divided (`vitest.config.ts`, `test/parts-by-time.ts`), or the scripts that check, pack and update-test a release (`check-release`, `pack-release`, `tight-tarball` and `previous-release`). The PR is compared with `main`, so a stacked PR counts what its base branch changes too. Title, labels and branch name play no part. If such a PR got no machine, re-run the failed jobs later.
- A draft PR runs no macOS tests, so its `CI passed` is always red: mark it as ready for review, which starts a new run with them.
- `macOS nightly` tests `main` every night, on Apple chips; every other macOS job runs on Intel. It is red when a job failed or got no machine. It also tests the update from 0.1.0, on Linux. CI updates only from the version npm tags `latest`, and a release tests both.

**Tests in parts.** CI divides the test files into parts that take about the same time, by the seconds in `test/file-times.json`. A new test file needs no entry: it counts as an average small one. When one part takes much longer than the others, save the logs of all the parts of that system from one green run, and measure again:

```bash
node scripts/test-times.mjs win32 part-1.log part-2.log part-3.log part-4.log part-5.log
```

The system is `linux`, `darwin` or `win32`.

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

Code says what happens. A comment says what code cannot: a promise to the caller, or a reason.

1. **Everything exported gets a JSDoc. Its first sentence says what the thing does or promises, and fits in one line.**
2. **A second or third line only for what a caller would get wrong:** what `undefined` or `null` means, what it throws, a unit, an order. Three lines of text is the limit. List items, tags and examples count as lines. `@param` and `@returns` only where name and type don't say it.
3. **Inside code, a `//` gives one reason that is not obvious,** directly above the line it protects: a constraint, a workaround, a surprising choice. At most three lines. Never what the code does.
4. **Short sentences:** at most 25 words, one fact each. Write "X, so Y." and not a chain of "while", "unless", "which" and brackets. A code span counts as one word.
5. **Leave out:**
   - the branches retold ("when …, or while …, else …") and lists of what the function checks or calls: that is the code;
   - history: issue numbers, dates, commit ids, milestones, "used to", "now". `git blame` leads there. A day on which something outside was checked is a fact: write it in a code span. Only `TODO(#123)` names an issue. A link to a bug in another project may stay: it says when the workaround can go;
   - ranges and lists of ids (`MEM-01 to MEM-19`): the next check makes them wrong;
   - the insides of another program (names from a binary, what a version did): that stands in `docs/research/claude-code-reference.md`, and the comment names the section.
6. **An ADR number only where that ADR holds the long reason for this very line.** Not as a label on all a feature touches.
7. **More than three lines?** Then it is documentation: it goes into the ADR, `docs/` or the reference, and the code keeps a pointer. Or the function does too much: split it.

```ts
// ✗ retells the function, names an issue, 27 words in one sentence
/** Plans `uninstall` (#41, ADR-0014) without any IO. Of what the lock lists and the catalog could own, it removes the owned and create-only files, blocks and JSON entries still as the kit wrote them, … */
// ✓ the promise, and where the long reason is
/** Plans an uninstall: removes what is still as the kit wrote it, and lists what it keeps with the reason (ADR-0014). */
```

**The check holds** (`npm run comments`, or `node scripts/check-comments.mjs <files>`), and CI with it: a JSDoc over three lines of text, a `//` block over three lines, a sentence over 25 words, an issue number outside `TODO(#n)`, a date outside a code span. Review holds the rest.

**Not allowed** (CI fails):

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

## Pragmas

`// archkeeper:allow-secret` on the same line tells the secret guard that a line which looks like a credential is a deliberate fixture. Use it only in tests, and never on real secrets. The guard honours it only on a line that is already in the file, so an agent that writes a new marked line has to ask you first.
Shell writes are not checked for secrets, so review fixtures that a command adds.

## Tests

- Vitest. Test behaviour through public functions.
- Code that writes files is tested in a temp directory. Assert the resulting tree, then run it again to prove it is idempotent.
- No network, no real home directory, no dependence on test order.

## Docs

- Added a package, module or shared util? Update `docs/architecture.md` in the same PR.
- Made a project-wide decision? Add an ADR (`docs/adr/`, copy the template) and a row in `docs/decisions.md`.
- Shipped a user-facing feature? Add it to the README, with a section there or a page under `docs/` that the README links to, and a demo GIF (`docs/media/tapes/<feature>.tape`, see [Demo GIFs](#demo-gifs)).
- Changing a line that the kit writes into a user's `AGENTS.md` or `CLAUDE.md` (`modules/*/files/`)? Do it only when the line is wrong, never just to make it sound better: whoever edited that line, or one beside it, can get a conflict to settle at their next update.

## Demo GIFs

Every user-facing feature ships a section, in the README or on a page under `docs/` that the README links to, and a GIF recorded with [VHS](https://github.com/charmbracelet/vhs) from `docs/media/tapes/<feature>.tape`.

- **Brand placeholders.** Write commands as `Type "npx {{brand.npmName}} setup"`, never with the product name. `npx` stays in it, since somebody may copy the line from the GIF. Where a pipe follows, write `npx --yes`: otherwise the question npx asks before a first download goes into the pipe unseen. `scripts/render-tapes.mjs` fills `{{brand.*}}` from `src/core/brand.ts` into a temp copy, so a tape never runs through `vhs` directly and GIFs always show the current command.
- **Tape header.** A `# fixture: <name>` line names the `examples/` project the tape runs in. A `# repo` line makes the fixture copy a git repository with one commit, as a real project is: made without your `GIT_*` variables, git config or templates, and with an empty `core.hooksPath` folder of its own, so none of your global git hooks run in it. Font, size and theme come from `docs/media/tapes/_settings.tape`, and the script adds the output path, so tapes contain no `Output`, `Source` or settings other than `Set TypingSpeed` and, where a command prints more than 22 rows, `Set Height`.
- **Tapes are shell scripts.** The script refuses `Env`, `Hide`, `Screenshot`, `Copy` and `Paste` anywhere on a line. It gives the tape's shell only `PATH`, terminal and locale variables, and, except for live tapes, a throwaway `HOME`.
- **CI tapes.** The `demo-gifs` workflow renders every tape not marked `# live` against the packed CLI and uploads the GIFs as the `demo-gifs` artifact. It never commits: the maintainer runs `npm run gifs:pull -- <run-id>` and commits the GIFs. `gifs:pull` accepts only a successful run of this repository that neither a fork nor Dependabot started, and prints the run's commit and branch.
- **Live tapes.** A tape marked `# live` needs a real Claude Code session, so the maintainer records it: see [docs/testing/live-recording.md](docs/testing/live-recording.md). It runs in a real shell with a real `HOME`, so `--live` refuses until the maintainer has reviewed the tape, `_settings.tape` and the example project as they are now. You can change these files like any others.
- **Limits.** A GIF is at most 2 MB and 20 s, or 30 s for a tape marked `# hero` or `# live`, since a live GIF also records the wait for Claude's answers. `npm run demos` checks committed GIFs, and the workflow checks rendered ones.
- **Modules.** Every `modules/<id>/module.json` declares `demo: {tape, section}` or `internal: true`. A demo needs `docs/media/tapes/<tape>.tape`, a committed `docs/media/<tape>.gif` and a heading named `section`, in the README or on a page under `docs/` that the README links to, whose section shows the GIF; `npm run demos` checks all three.
- **New workflow files.** Pushing `.github/workflows/*` over HTTPS needs the `workflow` scope: `gh auth refresh -h github.com -s workflow`.

## Changesets

- Every user-facing PR adds a changeset: run `npm run changeset`, pick the bump, and write the changelog line. Commit the generated `.changeset/*.md` with the change.
- CI fails a PR that changes `src/`, `modules/`, `packs/` or `schema/` without a changeset. If the change needs no release, the maintainer labels the PR `no-release` and re-runs the failed `Changeset` job.
- Releases are not automatic: the maintainer, or AI agents working for them, prepare each one, and the maintainer approves it on npm (ADR-0013). See [docs/releasing.md](docs/releasing.md).

## Working with AI agents

This repo dogfoods its own Claude Code setup: the built CLI writes the kit's parts of `CLAUDE.md`, `AGENTS.md` and `.claude/`. AI-assisted contributions are welcome and are held to exactly the same standards. You are the author and you are responsible for every line.

A new kit version needs `npm run dogfood` too. Review what it changed and commit that in the same PR: the `Dogfood` CI job fails until you do. Restart Claude Code when hooks or settings changed.
