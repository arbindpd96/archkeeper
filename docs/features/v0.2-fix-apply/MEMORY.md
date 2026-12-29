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
- 2026-12-29 (review of #177): `fix` reads the file of a draft once, and the hash is checked on that text. Why: with two reads, a file that changed in between and back could get text the person was not shown.
- 2026-12-29 (review of #177): Only `yes` writes; any answer but yes and no ends the run. The question repeats the size, and says to scroll up past 40 changed lines. Why: a long diff pushes its own first lines off the screen.
- 2026-12-29 (review of #177): Ctrl+C is held while the files and the record are written. Why: it would end the program between two files, with nothing rolled back. `init` and `update` still have that gap.
- 2026-12-29 (review of #178): `fix --undo` leaves a file alone when its line ends would change, the diff is empty, a kit block would change or the backup is not UTF-8. It allows imports and hidden characters, and prints what doctor would also report. Why: a yes covers only what was shown, and undo has to be able to put back what the person had.
- 2026-12-29 (review of #178): A run of `fix` deletes the older record before it writes. Why: when the new run cannot be recorded, `fix --undo` must not take back the older one. After an apply that failed there is then no run to take back, but its backup stays.
- 2026-12-29 (review of #181): `fix` checks every file with `checkWrites` before it deletes the older record, and a write that still fails says that the fix before it can no longer be taken back. Why: a file saved during a question is the common failure, and it cost the undo of the run before.
- 2026-12-29: No tape that CI renders shows the questions of `fix`. Why: `docs/mistakes.md` (2026-10-10) records that a tape answering prompts with keypresses stalled on the CI renderer.

## Done

- [x] `applyWrites`, `runId`, `madeHere`, `readBackupBlob`, with `test/apply-writes.test.ts`
- [x] Each guard switched off once; the test file failed each time
- [x] The review of #169 (A1 to A4), with `test/apply-race.test.ts`; the shared middle is now `src/cli/apply-transaction.ts`
- [x] Slice D: `fix` (`fix.ts`, `fix-review.ts`, `fix-record.ts`), with `test/fix.test.ts`, `test/fix-hostile.test.ts` and, for the review (D1 to D5), `test/fix-decide.test.ts`; 17 guards switched off once, each noticed. Not in the command registry yet.
- [x] Slice E: `fix --undo` (`fix-undo.ts`) and `setupFix`, with `test/fix-undo.test.ts` and, for the review (E1 to E6), `test/fix-undo-planted.test.ts`; each guard switched off once, each noticed.
- [x] Slice G (branch `feat/v0.2-fix-g`): `fix` in the registry, `doctor-fix` in every preset, the live tape, the docs, the changeset and the shared-file edits below.

## Next step

The owner answers ADR-0019; nothing merges before that. Then a person runs `/doctor-fix`, `fix` and `fix --undo` in a real terminal and records `doctor-fix.gif`; with it, `demo` replaces `internal` for the module and the command.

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
- `src/cli/fix-record.ts`, new: "The record of the last `fix` run, for `fix --undo`"; exports `recordRun`, `lastRun`, `runTime`, `forgetRun`. `src/cli/backup-prune.ts` also exports `RUN_ID`, and `src/cli/fix-store.ts` exports `textOf`.
- `src/cli/uninterrupted.ts`, new: "Runs a step to its end, also when the person presses Ctrl+C while it writes files"; exports `uninterrupted`.
- `src/cli/doctor-report.ts`: export `findingLines`. `src/core/fix-plan.ts`: export `escapeHidden`.

The changeset comes with the wiring slice. It should also say that `init`, `update`, `uninstall` and `modules` now stop at a file someone saves during the run, and keep it.
