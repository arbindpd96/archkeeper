# Feature: v0.2-smaller-cli

Status: done, merged into v0.2 (#168) | Branch: build/smaller-cli

## Goal

A smaller CLI bundle and measured numbers, so the owner can decide the tarball cap and the hook cap (package SIZE, question G). Done when the owner has decided, `budgets.json` says so and the PR is merged after 0.1.0 is tagged.

## Decisions (never undo without asking)

- 2026-12-28: `dist/main.mjs` is fully minified but keeps class names. Why: commander sets an error's `name` from its class, and it costs 0.3 kB.
- 2026-12-29: The owner approved, for v0.2 only, this smaller CLI, a tarball cap of 350,000 bytes and 40,000 bytes for each hook bundle but guard-bash, which keeps its own. Why: the v0.2 features do not fit in 300 kB, and the shared hook runtime had no room for a security fix. 0.1.0 keeps the old limits, so nothing of this merges before it is tagged.
- 2026-12-28: The option covers the whole CLI build, so `cli.mjs` and `node-version.mjs` are minified too, and `check-package.mjs` reads minified imports. Why: the bundler minifies per build, and the check that the bin links no built-in before its version check found nothing in a minified chunk.
- 2026-12-28: The build writes no source map. Why: `package.json` `files` publishes all of `dist/`, and that file and `release.yml` belong to other packages now.

## Done

- [x] The build, its tests and the package check (8780691).
- [x] 104 commands run with both builds on the example projects, broken configs and wrong flags included: the same output, exit codes and files.
- [x] The ADR-0017 note, accepted on 2026-12-29, with `budgets.json`, `docs/architecture.md` and `docs/decisions.md`.

## Next step

After 0.1.0 is tagged, merge this PR first: #122, #124 and #126 are stacked on it.

## Shared-file edits

- `.github/workflows/release.yml`, if the owner wants the map: in the build job, build the CLI with `sourcemap: 'hidden'` into a folder outside `dist/`, upload it, and attach it in the `github-release` job.

## Gotchas / don't try again

- An explicit `minify: false` is not today's build: the bundler's default also removes dead code. Leave the option out to compare.
- `sourcemap: true` adds a `sourceMappingURL` line to the bundle; `'hidden'` leaves it byte for byte the same.
- The map holds paths relative to its output folder, so compare two maps only when both were built in the same place in their checkout.

## Open questions

- Answered 2026-12-30: each GitHub Release carries the source map of `dist/main.mjs` as an asset; it is not in the tarball (the owner). Built in #196; the release job first runs on a tag.
