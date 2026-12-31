# Feature: v0.3-design-tokens

Status: in progress | Branch: feat/v0.3-design-tokens

## Goal

DES-2 (ADR-0022): `tokens validate` checks `docs/design/design.tokens.json` against the whole DTCG Format Module 2025.10, and `tokens import <file>` fills it from a design tool's export. Done means both work offline, a hostile file is refused or reported, and DES-3 and DES-4 can take the tokens that pass from one function.

## Decisions (never undo without asking)

- 2026-12-30: A group is read as layers: its own object, then each group it extends. Why: the format's deep merge follows from looking a name up in that order, without copying anything.
- 2026-12-30: Reading a file is capped at 4 MB, 500 levels, 500,000 steps and chains of 100. Why: a few groups or gradients that hold each other twice stand for billions of tokens.
- 2026-12-30: An inherited token takes no type from the groups around the group it comes from. Why: the format copies the target group, not what is around it, and forbids guessing a type.
- 2026-12-30: The import edits the file's text and takes tokens as the export writes them. Why: "kept exactly" also holds for numbers, spacing and `$extensions`, and the diff stays small.
- 2026-12-30: The import never writes a `$type` on a group the file already has; an imported token that needs one brings its own. Why: the group's type also holds for tokens a person wrote there.
- 2026-12-30: A token in one file and a group in the other is a clash: the file's stays, and the import exits 2. Why: either way round, a token would be lost.
- 2026-12-30: There is no code for import rules until the first real export needs one. Why: ADR-0022 allows no rule without one, and an empty table only takes room.
- 2026-12-30: The import reads its result with the same reader. A token of the export must mean there what it means in the export, a token of the file keeps its type, and what is to blame otherwise is left out and listed. When nothing alone is to blame, the import refuses. Why: types reach a token through groups, `$extends` and references, so no rule on the edits alone covers every case.
- 2026-12-30: A token of the file that refers to a changed one follows its new value, but never to another type. Why: that is what a reference is for.
- 2026-12-30: The plan lists such a token as following a changed one, not as kept. Why: its text stays, but its value does not.
- 2026-12-30: Types are also compared for tokens that do not pass, such as those with a type outside the format. Why: they are valid with a warning, and their type is all the kit knows of them.
- 2026-12-30: One counter bounds a whole import, over all its rounds, at five times the caps of one file. Why: each file can be cheap to read and still expensive to plan.
- 2026-12-30: A token with a type outside the format is listed as following when what it stands for differs between the file and the result, its references and what its groups extend resolved without a check, through at most 100 references (`src/core/tokens/raw-values.ts`). Why: the reader does not resolve such values. Looking instead for a source that the export writes anew listed a token whose own value stands, and missed a group that extends another one.
- 2026-12-30: What a person wrote beside a value (`$description`, entries of `$extensions`) stays when the export does not hold it. Why: the import removes nothing.
- 2026-12-30: Names are capped at 1,000 characters and the text a file makes the reader walk at 20 million. Why: long names multiplied by extended groups took minutes within the other caps.

## Done

- [x] The reader, `src/core/tokens/read.ts`; `understoodTokens` gives only the tokens that pass
- [x] `tokens validate`
- [x] `tokens import <file>`, with `--dry-run`
- [x] The fixes of the security review

## Next step

In #185 since 2026-12-30. The README section and the tape are still to come; until then the command stays out of `--help`. The first import rule waits for a real Figma export.

## Gotchas / don't try again

- A `$ref` to a group extends it, and one to a token makes an alias; only the target tells which.
- Never follow references a second time for a token that failed: a chain of thousands then passes the cap on work.
- `test/tokens-import-any.test.ts` counts the pairs that prove something. Its first version made almost none and passed. It has a fixed seed, since a count of random cases fails by chance; after a change to the import, run it without the seed and with 20,000 pairs.
- Search for what is to blame nearest first. Going deep first, an endless path used up the limit before the short one was tried.
- A group and a group in it may extend the same one. Only a group that holds itself again is a circle.

## Open questions

- The first import rules need a real Figma export in `test/fixtures/tokens/` (the owner supplies it).
- The package is at 342.8 of 350 kB with this and the room of #205.
