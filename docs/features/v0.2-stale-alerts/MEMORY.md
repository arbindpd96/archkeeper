# Feature: v0.2-stale-alerts

Status: in progress | Branch: feat/v0.2-stale-alerts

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
- 2026-12-29: At most three git calls share one second, the log reads at most 300 commits and 4 MB, and any failure means no alert. Why: ADR-0015, session-start fails open, and a session must not wait for a big repository.
- 2026-12-29: No alert after compaction. Why: the session has already had it.
- 2026-12-29: A name is shown only when it is plain ASCII path characters and at most 60 long; any other is called "a path with an unusual name". Why: a folder name can hold a sentence, and Claude reads this line.

## Done

- [ ] The hook, its option and its tests.

## Next step

Write `src/hooks/runtime/memory/stale.ts` and call it from `src/hooks/runtime/memory/session-start.ts`.

## Gotchas / don't try again

- `git log` runs the repository's own `gpg.program` when its config sets `log.showSignature`, so the call passes `--no-show-signature`.

## Open questions

- None yet.
