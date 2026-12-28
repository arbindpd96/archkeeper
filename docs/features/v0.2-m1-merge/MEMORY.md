# Feature: v0.2 M1, 3-way merge (MERGE-1)

Status: in progress | Branch: feat/v0.2-merge-core (step a)

## Goal

When the kit and the user both changed an owned Markdown file or a managed block, `update` combines the changes instead of leaving a sidecar. Step a is the pure merge core, which nothing calls yet. Step b wires it into `update`.

## Decisions (never undo without asking)

- 2026-12-28: node-diff3 4.0.0, not the 3.2.1 that reference §7.1 names. Why: 3.2.1 takes 8 s on 2,000 blank lines; 4.0.0 takes 28 ms on 100,000. It has been on npm since 2026-11-13, is MIT, ships its licence file, and has no dependencies and no install script.
- 2026-12-28: `too-complex` stops a merge before the diff when either side has more than 5,000,000 pairs of equal lines with the base, after their common start. Why: 4.0.0 still needs time and memory in proportion to those pairs. 20,000 lines of three repeating words took 3.5 s and 1.7 GB, so 100,000 would run out of memory. A case just under the limit takes 0.14 s and 220 MB.
- 2026-12-28: A conflict is refused (`conflict-markers`) when any side already holds a line that reads as a marker, a seven-character `=======` heading underline included. Why: nobody could tell the kit's markers from the others, and a sidecar loses nothing. A clean merge of such a text goes ahead.
- 2026-12-28: A user text that mixes line endings is refused (`mixed-line-endings`). Why: the diff compares LF text, so the result could not give each line its own ending back.
- 2026-12-28: A block body is refused (`block-markers`) when any side holds a marker of the brand. Why: it would open or close a block in the user's file, and base blobs are untrusted.
- 2026-12-28: The final newline is merged on its own, not as a line. Why: otherwise a user whose editor drops it gets a conflict each time the kit adds a last line.

## Done

- [x] Step a: `src/core/merge3/` with table, property (fixed seed, 2,000 runs each) and hostile tests

## Next step

Step b, after SIZE is merged: call `mergeOwnedText` from `file-plan.ts` and `mergeBlockBody` from `blocks-plan.ts`, and fall back to the sidecar on `cannot-merge`. Settle the Open questions first.

- The result already has the user's line endings. `editBlocks` expects LF bodies and would double each CR of a CRLF body.
- Pass `eol` from `BlocksFile`, so an emptied block in a CRLF file gets CRLF lines.
- `--conflict rej` needs the parts of each conflict. The outcome gives only their number today.

## Gotchas / don't try again

- diff3 can match repeated lines differently when a clean result is merged again from the old base, and then writes a conflict. No user line is lost, and a normal second run has the kit version as its base, which changes nothing. Only a run that dies between writing the file and the lock gets there.
- Edits of adjacent lines conflict; diff3 needs an unchanged line between them.
- A section the user moved and the kit changed gives a conflict at the old place. The moved copy keeps the old kit text.

## Open questions

- For the owner: the conflict text, all in `src/core/merge3/conflict-text.ts`. Proposed, as ADR-0014 words it: `<<<<<<< yours`, `||||||| base`, `=======`, `>>>>>>> archkeeper@<version>`.
- For the owner: node-diff3 or our own code? A prototype of the part we need is 870 bytes gzipped against 2,441 (minified 621 against 1,572), and the library's licence text adds more. ADR-0014 names node-diff3, so it stays unless the owner changes that. Our own would refuse texts of more than about 2,000 changed lines.
- For step b: a conflict inside YAML frontmatter breaks it until it is resolved, so a path-scoped rule or a skill would load wrongly. Should those get a sidecar?
- For step b: in `.gitignore` and `.gitattributes`, conflict markers are read as patterns, and both sides' lines are active until it is resolved. Should those blocks keep sidecars on a conflict?

## Shared-file edits

For `docs/architecture.md`, in the merge slot's last commit:

- `src/core/merge3/merge-text.ts`: `mergeOwnedText` and `mergeBlockBody`, the pure 3-way merge of an owned Markdown file and of a managed block's body: clean, conflict, or a typed reason it cannot merge
- `src/core/merge3/conflict-text.ts`: the conflict markers and labels users see, and which lines read as markers

For reference §7.1: node-diff3 is at 4.0.0, and its default separator is still `/\s+/`, so pass arrays of lines.

`package.json` and `package-lock.json`: the `node-diff3` devDependency is its own commit; after merging main, make the lock again with `npm install`.

No changeset: nothing a user can see changes until step b, which adds it. This PR needs the `no-release` label.
