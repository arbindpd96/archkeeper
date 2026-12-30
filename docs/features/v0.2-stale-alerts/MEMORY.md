# Feature: v0.2-stale-alerts

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-stale-alerts

## Goal

session-start says in one short line when the architecture map or the active feature's memory no longer matches the code, and says nothing otherwise (ROADMAP v0.2 M2, package STALE). Done when the PR is merged after 0.1.0 is tagged and `stale.gif` is recorded.

## What stale means

Two files are judged: `docs/architecture.md`, in the presets that have the map, and the active feature's MEMORY.md. Age alone never counts. "Since" means in the commits after the one that last changed the file, among the newest 300.

| File   | Stale when                                                                                          | Likely false alarms                                                                                            |
| ------ | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Map    | it names, in a code span, a path that a commit deleted since and that is not on disk                | a map that keeps a deleted path on purpose, as history                                                         |
| Map    | a folder at most two levels deep, with code in it, is new since, and its name is nowhere in the map | a folder left out on purpose                                                                                   |
| Memory | its Next step names, in a code span, a path that a commit deleted since and that is not on disk     | a Next step about the deletion itself, such as "check nothing imports `src/old.ts`"                            |
| Memory | 20 or more commits changed code since, and the file has no uncommitted edit and is tracked          | a shared branch where other people's features land; the line only asks to check the Next step against the code |

Not seen, on purpose: a path that was already gone when the file was last committed, an uncommitted deletion, a commit dated before the file's own but merged later, and feature memories that are not active.

## Decisions (never undo without asking)

- 2026-12-29: A path counts as gone only when git shows its deletion, not when it is merely missing. Why: a Next step often names a file still to be created, and a map may list planned folders.
- 2026-12-29: Only the Next step of a memory is searched for paths. Why: Done and Decisions are history and rightly name files that are gone.
- 2026-12-29: The map is judged by new folders, not by how many files changed. Why: a count stays high after `/update-map` finds nothing to change, so the line would never go away; a named folder clears it.
- 2026-12-29: The option is `staleAlerts` of `feature-memory`, on by default; only `false` turns it off. Why: it lives where the hook is registered; init and update already refuse a value of the wrong type.
- 2026-12-29 (after the review of #148): No alert for a file no commit holds; for a dependency or build folder of `LEFT_OUT_FOLDERS`; or for a deleted path that git ignores now. Commits are counted along the first parent, so a merge is one. Why: each gave a wrong line, or one that nothing could clear, and silence beats a wrong line.
- 2026-12-29: At most eight git calls (config, log, then at most three for each file: ls-tree, check-ignore, status), usually two to four, share one second, the log reads at most 300 commits and 4 MB, and any failure means no alert. Why: ADR-0015, session-start fails open, and a session must not wait for a big repository.
- 2026-12-29: No alert after compaction. Why: the session has already had it.
- 2026-12-29: A name is shown only when it is plain ASCII path characters and at most 60 long; any other is called "a path with an unusual name". Why: a folder name can hold a sentence, and Claude reads this line.

## Done

- [x] The hook, its option, its tests, the user guide and the changeset. With four protections taken out, 6 of its first 22 tests fail.
- [x] The review's findings 1 to 7, each with a test that fails without its fix (finding 1 is the end-to-end test itself). The gap in the shared check for partial clones is older than this branch, so main needs it before 0.1.0 too.
- [x] Latency: p95 68 ms on macOS; about 190 ms a run in a generated repository of 40,000 files and 3,000 commits.
- [x] `docs/media/tapes/stale.tape`, written and never recorded.

## Next step

The maintainer answers the size question below. Then the security review, the live recording of `stale.gif`, and the merge after #129 and the 0.1.0 tag.

## Shared-file edits

- `docs/architecture.md`, a row after `memory/snapshot.ts`: `src/hooks/runtime/memory/stale.ts` | The stale check: one line naming what in the map or the active memory no longer matches the code, from what commits changed since each file's own last commit; at most eight git calls in one second | `staleLine`, `JudgedFile`. A row for `src/core/left-out-folders.ts`: the dependency, build and cache folder names the map leaves out, shared by the map seed, doctor and the stale check | `LEFT_OUT_FOLDERS`, which leaves the `map-seed.ts` row if named there. The `memory/session-start.ts` row gains "before the Next step, the stale line".
- `docs/adr/0015-hook-runtime.md`, a note pending the owner's sign-off: SessionStart shows at most one stale line, before the Next step, inside the same cap; `staleAlerts: false` turns it off. Left out of this branch because #145 adds a note at the same place.
- `docs/decisions.md`: one row for this feature. `README.md`: a line on stale alerts with `stale.gif`. `docs/ROADMAP.md`: tick "stale-file alerts for the map and feature memories" after the recording.

## Gotchas / don't try again

- A test run rebuilds `dist/hooks` from the sources, so build again before timing a hook after a trial edit.
- Importing `stale.ts` first in session-start, so git's code sits nearer pre-compact's copy, saves only 0.4 kB of tarball; not worth an odd import order.
- `git log` runs the repository's own `gpg.program` when its config sets `log.showSignature`, so the call passes `--no-show-signature`.

## Open questions

- For the owner: the tarball grows 4.9 kB (238.6 to 243.5 of 350), over the 2.5 kB planned. session-start grows from 28.3 to 38.6 kB of its 40 kB cap, about half of it the hardened git runner. Past 32 kB, gzip no longer sees the code stop-check shares with it, so that code is stored again. Accept it, or drop a signal; no trim found gets it under 32 kB.
