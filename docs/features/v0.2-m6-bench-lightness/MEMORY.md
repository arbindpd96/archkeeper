# Feature: v0.2-m6-bench-lightness

Status: done, merged into v0.2 (#168) | Branch: build/bench-lightness

## Goal

v0.2 M6, package BENCH-3: `node benchmarks/lightness.mjs` prints the README's Lightness table with no API and no network. Done means every number equals what `npm run context` and `npm run package` print.

## Decisions (never undo without asking)

- 2026-12-28: The script runs `scripts/context-budget.mjs` and `scripts/check-package.mjs` and copies the numbers from their tables. Why: a second way to measure could disagree with the budgets CI enforces.
- 2026-12-28: A missing row, column or budget fails the script. Why: a renamed column must not become a README table with a gap.
- 2026-12-28: The table leaves out the warm init time, hook latency and hook bundle sizes. Why: the times change with the machine and the run, so a table holding them could never be compared with the README; the bundles are 7 rows of detail that `npm run package` shows.
- 2026-12-28: npm runs with `offline` set and its update notifier off. Why: with `offline` alone, the notifier still tried to reach the registry (seen in the sandbox's network log).
- 2026-12-29: The script prints a note with the table: tokens are characters divided by 4, with session-start counted at its cap, not measured. The column is "Size" and the cells say "about". Why: the review found "Measured" untrue; in the full preset about 1,000 of the 2,094 tokens are the cap.
- 2026-12-29 (integration of v0.2): The table takes the labels, columns and rounding of the README's own Lightness section, which came with 0.1.0 and which `npm run context` and `npm run package` hold within 5%. Why: two tables of the same numbers would drift apart, and the checked one reads its rows by label. A test reads the script's table with the check's own reader.
- 2026-12-29 (integration of v0.2): When a measuring script prints its table and then fails, the table is still printed, with the error and exit code 1. Why: both scripts now fail while the README is out of date, which is when the new table is needed.

## Done

- [x] `benchmarks/lightness.mjs`, and `benchmarks/lightness-table.mjs` with its tests
- [x] A test that npm packs nothing from `benchmarks/`; it fails when `benchmarks` is added to `files`

## Next step

Merge after 0.1.0 is tagged. In the merge slot, run `npm run build`, then `node benchmarks/lightness.mjs` again, and make the shared-file edits below with the new numbers.

## Gotchas / don't try again

- Run `npm run build` first; both scripts measure `dist/`.
- The tarball differs a little between machines (CI has read about 1.3 kB more than a Mac), so take the README's number from CI's `Package checks` job.

## Open questions

- ADR-0018 says the lightness benchmark runs in CI. `ci.yml` has another owner, so no job runs it yet; one step after `Package checks` would do.

## Shared-file edits

`README.md`, a `## Lightness` section: the script's whole output, the note included. On macOS at 191edad plus this branch:

| What                             | Size              | Budget      |
| -------------------------------- | ----------------- | ----------- |
| npm package, compressed          | 297.3 kB          | 300.0 kB    |
| Runtime dependencies             | 0                 | 0           |
| Always-on context, small preset  | about 1122 tokens | 1500 tokens |
| Always-on context, medium preset | about 1844 tokens | 3000 tokens |
| Always-on context, full preset   | about 2094 tokens | 4500 tokens |

Tokens are an estimate, not a measurement: characters divided by 4, on the example project where the preset is largest, with the session-start text counted at its cap rather than at what it prints. Your own CLAUDE.md and rules come on top.

Add after it: "CI fails when a budget is exceeded."

`docs/architecture.md`, Repository layout: `benchmarks/`, "Benchmarks, never published: `lightness.mjs` prints the README's Lightness table", active.

`docs/architecture.md`, Shared utilities:

- `benchmarks/lightness.mjs`: prints the README's Lightness table from the output of `context-budget.mjs` and `check-package.mjs`, offline.
- `benchmarks/lightness-table.mjs` (+ `.d.mts`): `tableRows` reads a script's Markdown table; `lightnessTable` renders the README's.

`docs/ROADMAP.md`, v0.2 M6: tick "no-API lightness benchmark that generates the README Lightness table".
