# Feature: v0.2 M2, guided fixes, slice A (apply without a lock)

Status: in progress | Branch: feat/v0.2-fix-a, against feat/v0.2-integration

## Goal

`fix` and `fix --undo` (ADR-0019, proposed) can rewrite existing files with a backup and a rollback, in a project with or without the kit, and never touch the lock or the base blobs.

## Decisions (never undo without asking)

- 2026-12-29: `applyWrites` is a function of its own that shares `writeChanges` with `applyPlan`. Why: `applyPlan` with a made-up or empty lock deletes base blobs.
- 2026-12-29: `applyWrites` needs an expected hash for every path and refuses the whole run without one, so it never creates a file. Why: ADR-0019 lets a fix change existing files only, and a forgotten hash must not become an unchecked write.
- 2026-12-29: `madeHere` takes the file and its run ID, not a backup folder. Why: a stored draft and the undo record need the same check as a backup's manifest.
- 2026-12-29: `readBackupBlob` checks exact bytes up to 4 MiB. Why: `readBlob` is for base blobs, which hash their LF form and stop at 1 MiB.

## Done

- [x] `applyWrites`, `runId`, `madeHere`, `readBackupBlob`, with `test/apply-writes.test.ts`
- [x] Each guard switched off once; the test file failed each time

## Next step

The owner's answer to ADR-0019. Then the slices that use this: `fix` and `fix --undo`.

## Gotchas / don't try again

- The warning when the base folder cannot be cleaned up still says "after the lock was written": a test holds that text. The one for backups says "after the last write", since a fix writes no lock.
- `applyWrites` and `readBackupBlob` are not in the bundle until a command imports them, so this slice's size says nothing about their cost.

## Shared-file edits

For the Index table of `docs/architecture.md`:

- `src/cli/apply.ts`: add "or rewrites existing files without a lock, for `fix`"; export `applyWrites`.
- `src/cli/backup.ts`: add "reading one backed-up blob, checked against its name"; exports `runId`, `readBackupBlob`.
- `src/cli/backup-prune.ts`: export `madeHere`.

No changeset: nothing a user sees changes until `fix` ships.
