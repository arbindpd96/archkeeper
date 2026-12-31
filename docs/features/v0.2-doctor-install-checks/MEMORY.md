# Feature: v0.2-doctor-install-checks

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-doctor-install-checks (stacked on feat/v0.2-doctor-score, #152)

## Goal

A project with the kit gets the same checks of its memory files as one without it, so that installing the kit never raises a score by checking less. The owner agreed on 2026-12-30.

## Decisions (never undo without asking)

- 2026-12-29: `auditFindings` checks the memory files of both kinds of project, and `memoryFindings` is gone from `src/`. Why: one list of checks cannot drift apart. An install only adds the fix for text the kit wrote.
- 2026-12-29: the tests of MEM-01 to MEM-19 keep a `memoryFindings` of their own in `test/doctor-projects.ts`, made of the same parts. Why: a test of one check should not list the findings of the others.
- 2026-12-29, decided by the manager after the recheck: the advice of MEM-21, MEM-26 and MEM-27 always stays and comes first, with the command of the kit behind it. Why: with a broken lock, a key pasted into a kit block got only "run update", which does not make the key safe.
- 2026-12-29: no exception for the kit's files. A fresh install of each preset on each example gives only the estimate MEM-13, so no text of the kit had to change.
- 2026-12-29: one check changed. MEM-37 took the marker of a kit block for more text, so installing the kit hid the note on a user's line right above a block, and the kit's last words could hide one right below. A kit block now ends what stands around it (`sectionsOf` in `heuristics/paragraphs.ts`).

## Done

- [x] The wiring, the change to MEM-37, `docs/doctor.md` and the changeset.
- [x] `test/doctor-install-memory.test.ts`: four projects by three presets, each fresh, and each with six problems and five files before init, after it, and with the kit's folders taken away again. All three give the same score and the same findings.
- [x] Size: 251.2 to 251.4 kB, of 1 kB allowed. `doctor` takes 1.0 s on an installed example and 0.23 s on this repository.

## Next step

Read the CI of the draft PR. After #152 is on `main`: point the PR at `main`, merge `main`, make the shared-file edits below and run the full check.

## Shared-file edits

For the merge slot's last commit:

- `docs/architecture.md`: the row of `memory-checks.ts` names `memoryDrafts` and `settledFindings`, not `memoryFindings`. The row of `audit-checks.ts`: `auditFindings(context, project)`, every check of the memory files, with and without the kit.
- `docs/decisions.md`: both kinds of project get the same checks of their memory files.

## Gotchas / don't try again

- In an install, an import of a private file was the note MEM-19 and is now the warning MEM-21, and MEM-25 replaces the MEM-19 on `claudeMdExcludes`, as in the audit. A project with such a line can now fail `doctor --strict`.
- MEM-34 is never given where the hook of the kit runs at session start, as for any project with a SessionStart hook. It is a note, so the score is the same.
- init puts text above the user's in CLAUDE.md, so the same finding has another line after it.
- `test/doctor-hostile.test.ts` writes 3,000 files in one test. On a busy machine that took 33 s and once ran past its time limit; alone it takes about 6 s.

## Open questions

- Answered 2026-12-30 (the owner): installs get these checks from 0.2.0, together with the score. `doctor --strict` may fail where it passed, and the release notes say so.
