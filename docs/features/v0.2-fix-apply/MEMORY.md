# Feature: v0.2 M2, guided fixes, slice A (apply without a lock)

Status: in progress | Branch: feat/v0.2-fix-a, against feat/v0.2-integration

## Goal

`fix` and `fix --undo` (ADR-0019, proposed) can rewrite existing files with a backup and a rollback, in a project with or without the kit, and never touch the lock or the base blobs.

## Decisions (never undo without asking)

- 2026-12-29: `applyWrites` is a function of its own that shares `writeChanges` with `applyPlan`. Why: `applyPlan` with a made-up or empty lock deletes base blobs.
- 2026-12-29: `applyWrites` needs an expected hash for every path and refuses the whole run without one, so it never creates a file. Why: ADR-0019 lets a fix change existing files only, and a forgotten hash must not become an unchecked write.
- 2026-12-29: `madeHere` takes the file and its run ID, not a backup folder. Why: a stored draft and the undo record need the same check as a backup's manifest.
- 2026-12-29: `readBackupBlob` checks exact bytes up to 4 MiB. Why: `readBlob` is for base blobs, which hash their LF form and stop at 1 MiB.
- 2026-12-29: Both applies read each file again just before its write and stop if it differs from the backup; a rollback leaves a file that no longer holds what the run wrote, and names it (decided by the manager after the review). Why: an editor's autosave during the run was lost, and the backup did not have it. A path that already holds the run's result passes, since two paths can name one file through a linked folder.
- 2026-12-29: `fix` judges each draft in full on an audit of the text that the earlier yeses left, not only with `draftProblem`. Why: the finding, the import graph and the findings it causes then also match the diff the person sees.
- 2026-12-29: `fix` takes no draft for a file with a lone CR, and shows long runs of blanks as a count. Why: the diff reads a lone CR as a line end, so such a change would not show, and blanks can push a line out of sight.
- 2026-12-29: No draft goes before the apply is through; quitting or a failed apply leaves all of them. A draft the kit did not store here is named and left, and does not change the exit code. Why: it would otherwise be 2 on every run.

- 2026-12-29: The record of a run holds each file's hash before and after it, and `fix --undo` does not read the backup's manifest. Why: that leaves one untrusted file to check, and each blob has to match its name anyway.
- 2026-12-29: `fix --undo` judges each file on the project as it was before the run. Why: the run may have taken out the import that let the file be edited.
- 2026-12-29: A record that cannot be read, or that this machine's kit did not write, ends `fix --undo` with 1, not with "nothing to undo". Why: the person asked for an undo and did not get one.

## Done

- [x] `applyWrites`, `runId`, `madeHere`, `readBackupBlob`, with `test/apply-writes.test.ts`
- [x] Each guard switched off once; the test file failed each time
- [x] The review of #169 (A1 to A4), with `test/apply-race.test.ts`; the shared middle is now `src/cli/apply-transaction.ts`

- [x] Slice D: `fix` (`fix.ts`, `fix-review.ts`, `fix-record.ts`), with `test/fix.test.ts` and `test/fix-hostile.test.ts`; 12 guards switched off once, each noticed. Not in the command registry yet.
- [x] Slice E: `fix --undo` (`fix-undo.ts`) and `setupFix`, with `test/fix-undo.test.ts`; 10 guards switched off once, each noticed.

## Next step

Slice G puts `setupFix` in `SETUPS` of `src/cli/main.ts` and `fix` in `src/cli/commands.ts`; it brings `fix propose` along as a subcommand. Nothing merges before the owner's answer to ADR-0019.

## Gotchas / don't try again

- The warning when the base folder cannot be cleaned up still says "after the lock was written": a test holds that text. The one for backups says "after the last write", since a fix writes no lock.
- `applyWrites` and `readBackupBlob` are not in the bundle until a command imports them, so this slice's size says nothing about their cost.
- `applyWrites` writes any path inside the project but `.git`, the lock included, and takes two spellings of one file. The slices that call it must check that a file may be edited and is spelled as on disk.
- `madeHere` does not read the ID from the file's name, and `readBackupBlob` reads any project folder. The caller takes the ID from the name and checks the run's name first.

## Shared-file edits

For the Index table of `docs/architecture.md`:

- `src/cli/apply-transaction.ts`, new: "What both applies share: the stale checks, the backup, the writes, each file read again just before its own, and the rollback"; exports `writeChanges`, `reasonOf`, `ApplyTarget`, `ApplyWords`, `Written`.
- `src/cli/apply.ts`: add "or rewrites existing files without a lock, for `fix`"; export `applyWrites`.
- `src/cli/backup.ts`: add "reading one backed-up blob, checked against its name"; exports `runId`, `held`, `readBackupBlob`.
- `src/cli/backup-prune.ts`: export `madeHere`.
- `src/cli/fix.ts`, new: "`fix`: shows each stored draft, asks a person, and writes what they approved in one apply"; exports `setupFix`, `runFix`.
- `src/cli/fix-undo.ts`, new: "`fix --undo`: puts back each file that is still as the last `fix` left it"; exports `runFixUndo`.
- `src/cli/fix-review.ts`, new: "What `fix` asks and shows: whether a person can be asked, a draft judged on the text so far, and its diff with nothing hidden"; exports `canAskPerson`, `refuseToAsk`, `judgedNow`, `sayDraft`, `sayChange`, `sayApplied`, `askAbout`.
- `src/cli/fix-record.ts`, new: "The record of the last `fix` run, for `fix --undo`"; exports `recordRun`, `lastRun`, `forgetRun`. `src/cli/backup-prune.ts` also exports `RUN_ID`, and `src/cli/fix-store.ts` exports `textOf`.
- `src/cli/doctor-report.ts`: export `findingLines`. `src/core/fix-plan.ts`: export `escapeHidden`.

The changeset comes with the wiring slice. It should also say that `init`, `update`, `uninstall` and `modules` now stop at a file someone saves during the run, and keep it.
