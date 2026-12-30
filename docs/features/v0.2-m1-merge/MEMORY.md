# Feature: v0.2 M1, 3-way merge (MERGE-1)

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-merge-update (step b, stacked on feat/v0.2-merge-core, step a)

## Goal

When the kit and the user both changed an owned Markdown file or a managed block, `update` combines the changes instead of leaving a sidecar. Step a is the pure merge core. Step b wires it into `update`, and makes `doctor` and `uninstall` tell the truth about the result.

## Decisions (never undo without asking)

- 2026-12-28: node-diff3 4.0.0, not the 3.2.1 that reference §7.1 names. Why: 3.2.1 takes 8 s on 2,000 blank lines; 4.0.0 takes 28 ms on 100,000. It has been on npm since 2026-11-13, is MIT, ships its licence file, and has no dependencies and no install script.
- 2026-12-28: `too-complex` stops a merge before the diff when either side has more than 5,000,000 pairs of equal lines with the base, after their common start. Why: 4.0.0 still needs time and memory in proportion to those pairs. 20,000 lines of three repeating words took 3.5 s and 1.7 GB, so 100,000 would run out of memory. A case just under the limit takes 0.14 s and 220 MB.
- 2026-12-28: A conflict is refused (`conflict-markers`) when any side already holds a line that reads as a marker, a seven-character `=======` heading underline included. Why: nobody could tell the kit's markers from the others, and a sidecar loses nothing. A clean merge of such a text goes ahead.
- 2026-12-28: A user text that mixes line endings is refused (`mixed-line-endings`). Why: the diff compares LF text, so the result could not give each line its own ending back.
- 2026-12-28: A block body is refused (`block-markers`) when any side holds a marker of the brand. Why: it would open or close a block in the user's file, and base blobs are untrusted.
- 2026-12-28: The final newline is merged on its own, not as a line. Why: otherwise a user whose editor drops it gets a conflict each time the kit adds a last line. A block body is the exception: the user's is ended before the merge, so the end marker keeps its own line.
- 2026-12-28: Frontmatter is never merged line by line. It comes whole from the side that changed it, and `frontmatter` refuses the merge when both changed it differently. Why: markers break the YAML, and a clean line merge can give a key such as `allowed-tools` twice. A block body has no frontmatter.
- 2026-12-28: A conflict returns its merged regions, not a text. `textWithMarkers` writes markers and `textWithYours` the user's side. Why: `--conflict rej` needs each side and its place, and writes no markers, so `conflict-markers` is now refused only by `textWithMarkers`.
- 2026-12-28: A byte-order mark is taken off all three sides, and the result has one only if the user's text does. Why: one on the kit's side alone made line 1 look changed.
- 2026-12-29: `holdsUnresolvedConflict` compares conflicts by their text, not by how many there are, and replaces the `unresolved` flag of step a. A conflict counts unless one of the kit's own texts holds it word for word, at least as often. Why: a user who deleted the kit's example and had one real conflict was not told (review of PR #128).
- 2026-12-29: After a merge or a conflict the lock records the kit's version as the base, as after a plain write, so a second run writes nothing. Whether a conflict still waits is read from the project on every run, not from the lock. Why: the lock format stays as it is, and deleting the markers is all a user must do.
- 2026-12-29: `update` exits 2 while a conflict or a `.rej` file of the kit's waits, from this run or an earlier one, and `--check` likewise when nothing is left to write. Why: that is what 0.1.0 decided for a sidecar.
- 2026-12-29: A sidecar that waits stops merging of that file or block until it is resolved. Why: two offers for one place would contradict each other.
- 2026-12-29: `--conflict rej` never writes over a `.rej` file that is there, whoever wrote it, and leaves a sidecar instead. Uninstall keeps and lists the kit's `.rej` files. Why: `patch` and `git apply` write the same names, and no lock vouches for the content.
- 2026-12-29: `doctor` reports a conflict in a file with blocks as MEM-18 only, and one in a skill, or a `.rej` file, as INS-06. Why: MEM-18 covers the memory files Claude Code loads, with lines, and a skill is none.
- 2026-12-29: A conflict that a code block shows whole is an example, for `update` and `doctor` by one function (`exampleTest`), unless its last line is `>>>>>>> archkeeper@…`, which only update writes. Why: `update --check` failed on every run for a user who documents git conflicts (review of PR #140).
- 2026-12-29: What is left of a half-resolved conflict still waits: any line with one of update's own labels, in a code block too. A bare `=======` does not count. Why: `--check` passed with marker lines still in the file, and `=======` can underline a heading (review of PR #140).
- 2026-12-29: `update --restore <path>` that puts something back also lists the conflicts that wait elsewhere and exits 2. Broken block markers in another file don't stop it. Why: it exited 0, against its own help text (review of PR #140).
- 2026-12-29: `update` and `doctor` read only the base copies the lock names. Only the rebuild of a conflicted lock looks at the others, one at a time. Why: 300 planted copies took 310 MB (review of PR #140).
- 2026-12-30: A Markdown file with no line of the kit's base left in its body is the user's own (`isOwnText`): `update` never merges into it and writes each new kit version beside it, once, and `uninstall --force` keeps it. A line counts from four words on, without its list marker, and never as a heading or in the frontmatter; in doubt the file is the user's. ADR-0014 and the lock stay as they are. Why: once a user settles the sidecar of a skill they had before `init`, the lock names a base and no longer says that the kit never wrote it, so 0.3.0 marked conflicts in it and `--force` deleted it (the upgrade test).
- 2026-12-30 (refines the one before, decided by the manager): The file is the user's own while fewer than half of the base's telling lines are left in it, not only when none is. What counts is how much of the kit's text is left, not how much of the file is the kit's. Why: a user who took one step over from the sidecar into a skill of their own had it merged into and deleted by `--force`, while a kit skill extended to three times its length must still be merged (review of PR #190).

## Done

- [x] Step a: `src/core/merge3/` with table, property (fixed seed, 2,000 runs each) and hostile tests
- [x] The five fixes from the review of PR #128, each with a test that fails without it
- [x] Step b: `update`, `--conflict markers|rej`, the report field `conflicts`, uninstall and doctor, with table tests of each path, a property test through a real update and the end-to-end test
- [x] `update-merge.tape`, played by its test and not recorded
- [x] The findings of the review of PR #140, each fix with a test that fails without it, and a short form of the reviewer's random test (`test/update-random.test.ts`)

## Next step

PR #140 merges after 0.1.0, #129 and #128. Then, in the merge slot, make the shared-file edits below; the maintainer records the GIFs.

## Gotchas / don't try again

- diff3 can match repeated lines differently when a clean result is merged again from the old base, and then writes a conflict. No user line is lost, and a normal second run has the kit version as its base, which changes nothing. Only a run that dies between writing the file and the lock gets there.
- A run that dies between writing a file and the lock offers the same change once more: the next run finds its own markers, or its own `.rej` file, and leaves a sidecar beside them. Nothing is lost, and it settles after that. Left as it is.
- Someone who can commit can point the lock at a forged base copy that holds a user's line, and a clean merge then drops that line as one the kit dropped. The backup still has it, and such a person could edit the file directly, so this is no new power.
- Don't end a block body after the merge: a blank last line the kit added is lost when the user's last line has no newline. End the user's side before it.
- Edits of adjacent lines conflict; diff3 needs an unchanged line between them.
- A section the user moved and the kit changed gives a conflict at the old place. The moved copy keeps the old kit text.
- `editBlocks` takes LF bodies and gives each line the file's ending. A merged body already has the user's endings, so it goes through `merged`, written byte for byte.
- A test that needs a sidecar for Markdown now deletes the base copies first (`dropBases`); an edit alone merges.

## Open questions

Each is built as proposed, and each choice is in one place.

- Signed off by the owner on 2026-12-30: the conflict text, in `src/core/merge3/conflict-text.ts`, as ADR-0014 words it: `<<<<<<< yours`, `||||||| base`, `=======`, `>>>>>>> archkeeper@<version>`.
- Signed off by the owner on 2026-12-30: the `.rej` format, in `src/core/merge3/reject-text.ts`: a unified diff of the kit's change at each conflict, with the line of the user's text and the block id. It is for reading; `patch` was not tested on it.
- For the owner: node-diff3 or our own code? A prototype of the part we need is 870 bytes gzipped against 2,441 (minified 621 against 1,572), and the library's licence text adds more. ADR-0014 names node-diff3, so it stays unless the owner changes that. Our own would refuse texts of more than about 2,000 changed lines.
- Signed off by the owner on 2026-12-30: no markers in `.gitignore` or `.gitattributes`; a conflict there leaves a sidecar, since git reads each line and both sides would be active. With `--conflict rej` it goes to a `.rej` file, as elsewhere. A clean merge is written there. The choice is in `src/core/merge3/merge-step.ts`.
- For the owner: the report has two new operation kinds, `merge` and `conflict`, and a list `conflicts`, in `src/core/report-schema.ts`.
- For the manager: the owner decided on 2026-12-29 that any change to the `--json` format raises `reportVersion`. This change to the report needs that, and it is still 1. One raise can cover every report change of v0.2, so it is not done here.

## Shared-file edits

For `docs/architecture.md`, in the merge slot's last commit:

- `src/core/merge3/merge-text.ts`: `mergeOwnedText` and `mergeBlockBody`, the pure 3-way merge of an owned Markdown file and of a managed block's body: clean, conflict, or a typed reason it cannot merge
- `src/core/merge3/merged-text.ts`: the merged regions of a conflict, written with markers (`textWithMarkers`) or as the user's side (`textWithYours`), and the line of each conflict (`placedConflicts`)
- `src/core/merge3/conflict-text.ts`: the conflict markers and labels users see, which lines read as markers, and which only update writes (`isUpdateMarker`)
- `src/core/merge3/conflict-example.ts`: `exampleTest`, which tells an example of a conflict in a code block from one that waits, for `update` and MEM-18
- `src/core/merge3/unresolved.ts`: whether a text holds a conflict the kit did not write, or a marker line left of one (`holdsUnresolvedConflict`, `leftMarkers`)
- `src/core/token-places.ts` now also exports `extentOf`, which moved there from `doctor/line-map.ts`; `baseTexts` in `src/cli/install.ts` takes the lock and reads only the copies it names
- `src/core/merge3/merge-step.ts`: what update does with one piece both sides changed: `merge`, `adopt`, `conflict` or a sidecar with its reason, by conflict style
- `src/core/merge3/reject-text.ts` and `reject-blocks.ts`: the `.rej` file, its format, whether the kit wrote one, and its line numbers in a file with blocks
- `src/core/merge3/open-conflicts.ts`: the files that hold an unresolved conflict once a plan is applied, and the kit's `.rej` files
- `src/cli/update-conflicts.ts`: `--conflict`, and what waits for the user (sidecars, conflicts, `.rej` files) in the report and the Next steps
- Rows to change: `file-plan.ts` and `blocks-plan.ts` merge a user edit where a good base copy is there; `uninstall-sidecar.ts` lists the kit's `.rej` files; `doctor-install.ts` gives INS-06 for a conflict in a skill and for a `.rej` file
- The paragraph on `update`'s exit codes: 2 also while a conflict or a `.rej` file waits. A resolved conflict needs no further `update` run, unlike a sidecar.

For `README.md`, "Update and uninstall": `update` merges a kit change into a file or block you edited; the same lines changed on both sides become a conflict to resolve, or a `.rej` file with `--conflict rej`; a sidecar is left only where it cannot merge. The alt text of `lifecycle.gif` says that update writes a sidecar, which is no longer true. Show `update-merge.gif` there.

For the maintainer: record `lifecycle.gif` again, since `lifecycle.tape` now shows a merge, and record `update-merge.gif`.

For `docs/ROADMAP.md` (the manager's): v0.2 M1, "node-diff3 3-way merge for owned Markdown and managed blocks", can be ticked once this merges.

For reference §7.1: node-diff3 is at 4.0.0, and its default separator is still `/\s+/`, so pass arrays of lines.

`package.json` and `package-lock.json`: the `node-diff3` devDependency is its own commit; after merging main, make the lock again with `npm install`.
