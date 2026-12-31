# Feature: v0.2-lint-configs

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-lint-configs

## Goal

A project without a linter gets a small ESLint or Ruff config; one with a linter is never touched and only sees the kit's settings as a diff (package PACK-2, v0.2 M3). Done when the draft PR, stacked on #141, is reviewed, `lint-configs.gif` is recorded and it merges after 0.1.0 is tagged.

## Decisions (never undo without asking)

- 2026-12-29: The config belongs to the pack's module (`typescript-rules`, `python-rules`) with an option `lint`, not to a module of its own. Why: init's `Modules:` line already fills the 100 columns of the demo frames, and the rules and the linter settings are one offer.
- 2026-12-29: `src/core/pack.ts` fixes which files a pack's `lint/` folder may hold and what each becomes. `pack.json` has no key for it. Why: #141 decided that a pack names no file outside the rules folder.
- 2026-12-29: A config is `create-only`. Why: it is the user's from then on. Update never rewrites it, a deleted one stays deleted, `update --restore` brings it back, and uninstall removes it only unchanged.
- 2026-12-29: Any sign of linting stops the kit: each config name ESLint and Ruff document, a key in a shared file, `eslint -c` in a script, another linter, all of it at the root, in every folder above and in the folders below. Why below: with ESLint 8 a flat config at the root turns off a package's own `.eslintrc`.
- 2026-12-29: What cannot be read (a link, a folder, over 1 MB, no permission, invalid JSON or TOML, more than 2,000 folders below) counts as a possible config. Why: creating one by mistake changes how a project is linted; leaving one out costs nothing.
- 2026-12-29: The diff is the kit's config against nothing, and the user's file is never printed. Why: merging two configs would need to run them, and a config may hold private paths.
- 2026-12-29: The diff shows with `--verbose` ~~and `--dry-run`~~ (replaced 2026-12-29); a plain init names `--verbose`. Why: the plain plan fills the demo frames of `compose` and `lifecycle`.
- 2026-12-29: A dry run names `--verbose` too, and shows the diff only with it. Why: since #187 a dry run shows only what changes in files that exist, and the kit does not write this one.
- 2026-12-29: Detection does not count a config the kit wrote as a sign that the linter is installed. Why: the update right after init would otherwise add `ruff check` to AGENTS.md and turn on format-on-edit for a tool nobody installed.
- 2026-12-29: The rules are the linters' recommended sets plus few: `complexity` at 15 as a warning; Ruff's defaults plus B904 and C901. No layout rule. Why: they match the rule texts of #141, and a stranger's project should not light up.
- 2026-12-29: A project with only JavaScript gets the ESLint config without its TypeScript lines; where the root shows no language, as with `--stack ts` over subfolders, the lines stay. Why: a JavaScript project should not need the TypeScript packages, and ESLint skips `.ts` files that no entry names.
- 2026-12-29: The words `ruff`, `flake8` and `pylint` anywhere in `pyproject.toml`, `setup.cfg`, `tox.ini`, `Pipfile`, a requirements or pylock file or `.pre-commit-config.yaml` count as linting set up. Why: a project that runs a linter without a config would get new findings from ours (the review: 31 on `requests`). A word in a comment counts too, which only leaves a config out.
- 2026-12-29: The ESLint config is a plain array, without `defineConfig`. Why: it then loads from ESLint 8.57 on, tried on 8.57.1 and 9.22.0.
- 2026-12-29: `no-explicit-any` is off, and in JavaScript files `no-unused-vars` skips arguments and capitalized names. Why: the review counted 37 of 39 errors from the first in a well-kept React app; ESLint 9 does not count `<Card />` as a use, and Express handlers name arguments they do not need.
- 2026-12-29: The config opens with `// @ts-nocheck`. Why: with `checkJs` and no `include`, `tsc` would fail on the packages that are not installed yet.
- 2026-12-29: A plain init says that the linter setup stays as it is and points to `--verbose` (the manager, after the review).
- 2026-12-29: The ESLint source ends in `.txt`. Why: this repository's own ESLint and Prettier would read it as theirs.

## Done

- [x] The configs, the search for an existing setup, init, update, doctor and uninstall, golden trees for both stacks and mixed, the changeset and `lint-configs.tape` (not recorded).
- [x] Measured in CI on Linux at 5f8622b: tarball 244.6 kB, +2.6 kB on #141 (limit 3 kB).

## Next step

The review of 0561d64 said pass after fixes; its points 1 to 7 and 9 are in, 8 stays (double quotes, as in the kit's hook files). The maintainer records the GIF, and the slot's last commit makes the edits below.

## Shared-file edits

- `README.md`: under "Standards", a paragraph with `lint-configs.gif`: a config only where no linter is set up, else a diff with `--verbose`; nothing is installed; `lint: false` turns it off. Two sentences more: "Next.js 15 runs ESLint in `next build`, so with `eslint` installed the new config can make a build report errors." and "Ruff settings in your own user folder no longer apply in a project that has a `ruff.toml`."
- `docs/architecture.md`: `src/core/lint-configs.ts` (the linters, their config names, what counts as set up), `src/cli/init-lint.ts` (the search, the lines, the Next step), `packs/languages/<lang>/lint/`, `test/lint-helpers.ts`.
- `docs/decisions.md`: a linter config is created only where no sign of linting exists, and is the user's from then on.
- `docs/ROADMAP.md` (the manager): tick the linter configs in v0.2 M3.

## Gotchas / don't try again

- ESLint's `defineConfig` and `globalIgnores` need 9.22, and an older version stops with an import error. Don't bring them back.
- The repository has ESLint 10 only, which counts `<Card />` as a use. The test of the JavaScript rules therefore imports a component it does not use, which is what ESLint 9 sees.
- `queue.push(...folders)` overflows the stack at about 130,000 folders; `enqueue` cuts the list first.
- `no-unexpected-multiline` is in ESLint's recommended set and in eslint-config-prettier's list. It finds a forgotten semicolon and cannot fire on formatted code, so it stays on.
- `readFileBytes` follows a link on Windows, which has no flag against it. Check with `lstat` first, as `textOf` in `src/cli/init-lint.ts` does; only the Windows job shows the difference.
- `javaScriptOnly` drops each line that names `tseslint` or `tsFiles`: keep each TypeScript entry of the config on one line.

## Open questions

- None.
