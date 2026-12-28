# Feature: v0.2-smaller-cli

Status: in progress | Branch: build/smaller-cli

## Goal

A smaller CLI bundle and measured numbers, so the owner can decide the tarball cap and the hook cap (package SIZE, question G). Done when the owner has decided, `budgets.json` says so and the PR is merged after 0.1.0 is tagged.

## Decisions (never undo without asking)

- 2026-12-28: `dist/main.mjs` is fully minified but keeps class names. Why: commander sets an error's `name` from its class, and it costs 0.3 kB. The owner has not confirmed minifying; ADR-0017 has the proposed note.
- 2026-12-28: The option covers the whole CLI build, so `cli.mjs` and `node-version.mjs` are minified too, and `check-package.mjs` reads minified imports. Why: the bundler minifies per build, and the check that the bin links no built-in before its version check found nothing in a minified chunk.
- 2026-12-28: The build writes no source map. Why: `package.json` `files` publishes all of `dist/`, and that file and `release.yml` belong to other packages now.

## Done

- [x] The build, its tests and the package check (8780691).
- [x] 104 commands run with both builds on the example projects, broken configs and wrong flags included: the same output, exit codes and files.
- [x] The proposed ADR-0017 note.

## Next step

The owner decides the two caps and which names stay (ADR-0017's proposed note). Then set `budgets.json`, reword the note as accepted with the owner's date, and make the shared-file edits below in the merge slot.

## Shared-file edits

For the slot's last commit:

- `docs/architecture.md`, Build: "Every bundle keeps its code unminified but drops JSDoc and `//` comments" becomes "Every bundle drops JSDoc and `//` comments, and the CLI build is minified with class names kept; hook bundles stay unminified". Package gates: the hook budget, if it changes.
- `docs/decisions.md`: a row for the accepted note, and "stays unminified" in the 2026-12-28 row on the CLI's JSDoc marked as replaced by it.
- `.github/workflows/release.yml`, if the owner wants the map: in the build job, build the CLI with `sourcemap: 'hidden'` into a folder outside `dist/`, upload it, and attach it in the `github-release` job.

## Gotchas / don't try again

- An explicit `minify: false` is not today's build: the bundler's default also removes dead code. Leave the option out to compare.
- `sourcemap: true` adds a `sourceMappingURL` line to the bundle; `'hidden'` leaves it byte for byte the same.
- The map holds paths relative to its output folder, so compare two maps only when both were built in the same place in their checkout.

## Open questions

- For the owner: the tarball cap, the hook cap, whether function names stay, and whether releases carry the source map.
