# Feature: v0.2 M1, 3-way merge (MERGE-1)

Status: in progress | Branch: feat/v0.2-merge-core (step a)

## Goal

When the kit and the user both changed an owned Markdown file or a managed block, `update` combines the changes instead of leaving a sidecar. Step a is the pure merge core, which nothing calls yet. Step b wires it into `update`.

## Decisions (never undo without asking)

- 2026-12-28: node-diff3 4.0.0, not the 3.2.1 that reference §7.1 names. Why: 3.2.1 takes 8 s on 2,000 blank lines; 4.0.0 takes 28 ms on 100,000. It has been on npm since 2026-11-13, is MIT, ships its licence file, and has no dependencies and no install script.
- 2026-12-28: `too-complex` stops a merge before the diff when either side has more than 5,000,000 pairs of equal lines with the base, after their common start. Why: 4.0.0 still needs time and memory in proportion to those pairs. 20,000 lines of three repeating words took 3.5 s and 1.7 GB, so 100,000 would run out of memory. A case just under the limit takes 0.14 s and 220 MB.
- 2026-12-28: A conflict is refused (`conflict-markers`) when any side already holds a line that reads as a marker, a seven-character `=======` heading underline included. Why: nobody could tell the kit's markers from the others, and a sidecar loses nothing. A clean merge of such a text goes ahead. (Changed the same day, after the review: see `unresolved` and the regions below.)
- 2026-12-28: A user text that mixes line endings is refused (`mixed-line-endings`). Why: the diff compares LF text, so the result could not give each line its own ending back.
- 2026-12-28: A block body is refused (`block-markers`) when any side holds a marker of the brand. Why: it would open or close a block in the user's file, and base blobs are untrusted.
- 2026-12-28: The final newline is merged on its own, not as a line. Why: otherwise a user whose editor drops it gets a conflict each time the kit adds a last line. A block body is the exception: the user's is ended before the merge, so the end marker keeps its own line.
- 2026-12-28: Every outcome has `unresolved`, true when the user's text holds more whole conflicts (`<<<<<<<` to `>>>>>>>`) than the base. This changes the decision that a clean merge of such a text simply goes ahead: it still does, but says so. Why: the review of PR #128 showed `update` would report success for a file that still holds an old conflict. A `=======` heading does not count, nor does an example the kit wrote.
- 2026-12-28: Frontmatter is never merged line by line. It comes whole from the side that changed it, and `frontmatter` refuses the merge when both changed it differently. Why: markers break the YAML, and a clean line merge can give a key such as `allowed-tools` twice. A block body has no frontmatter.
- 2026-12-28: A conflict returns its merged regions, not a text. `textWithMarkers` writes markers and `textWithYours` the user's side. Why: `--conflict rej` needs each side and its place, and writes no markers, so `conflict-markers` is now refused only by `textWithMarkers`.
- 2026-12-28: A byte-order mark is taken off all three sides, and the result has one only if the user's text does. Why: one on the kit's side alone made line 1 look changed.

## Done

- [x] Step a: `src/core/merge3/` with table, property (fixed seed, 2,000 runs each) and hostile tests
- [x] The five fixes from the review of PR #128, each with a test that fails without it

## Next step

Step b, after SIZE is merged: call `mergeOwnedText` from `file-plan.ts` and `mergeBlockBody` from `blocks-plan.ts`, and fall back to the sidecar on `cannot-merge`. Settle the Open questions first.

- The result already has the user's line endings. `editBlocks` expects LF bodies and would double each CR of a CRLF body.
- Pass `eol` from `BlocksFile`, so an emptied block in a CRLF file gets CRLF lines.
- On `unresolved`, warn and exit 2, a clean merge and a refused one included.
- Write a conflict with `textWithMarkers`, and use the sidecar when it returns `conflict-markers`. `--conflict rej` takes `textWithYours` and the regions.
- Handle "unchanged since the base" before calling, as `planFile` does now. An unchanged file with mixed line endings is otherwise refused.

## Gotchas / don't try again

- diff3 can match repeated lines differently when a clean result is merged again from the old base, and then writes a conflict. No user line is lost, and a normal second run has the kit version as its base, which changes nothing. Only a run that dies between writing the file and the lock gets there.
- `unresolved` compares counts. A user who deletes the kit's example conflict and has one real conflict is not told. No kit file has such an example today.
- Don't end a block body after the merge: a blank last line the kit added is lost when the user's last line has no newline. End the user's side before it.
- Edits of adjacent lines conflict; diff3 needs an unchanged line between them.
- A section the user moved and the kit changed gives a conflict at the old place. The moved copy keeps the old kit text.

## Open questions

- For the owner: the conflict text, all in `src/core/merge3/conflict-text.ts`. Proposed, as ADR-0014 words it: `<<<<<<< yours`, `||||||| base`, `=======`, `>>>>>>> archkeeper@<version>`.
- For the owner: node-diff3 or our own code? A prototype of the part we need is 870 bytes gzipped against 2,441 (minified 621 against 1,572), and the library's licence text adds more. ADR-0014 names node-diff3, so it stays unless the owner changes that. Our own would refuse texts of more than about 2,000 changed lines.
- For step b: in `.gitignore` and `.gitattributes`, conflict markers are read as patterns, and both sides' lines are active until it is resolved. Should those blocks keep sidecars on a conflict?

## Shared-file edits

For `docs/architecture.md`, in the merge slot's last commit:

- `src/core/merge3/merge-text.ts`: `mergeOwnedText` and `mergeBlockBody`, the pure 3-way merge of an owned Markdown file and of a managed block's body: clean, conflict, or a typed reason it cannot merge
- `src/core/merge3/merged-text.ts`: the merged regions of a conflict, written with markers (`textWithMarkers`) or as the user's side (`textWithYours`)
- `src/core/merge3/conflict-text.ts`: the conflict markers and labels users see, which lines read as markers, and how many whole conflicts a text holds

For reference §7.1: node-diff3 is at 4.0.0, and its default separator is still `/\s+/`, so pass arrays of lines.

`package.json` and `package-lock.json`: the `node-diff3` devDependency is its own commit; after merging main, make the lock again with `npm install`.

No changeset: nothing a user can see changes until step b, which adds it. This PR needs the `no-release` label.
