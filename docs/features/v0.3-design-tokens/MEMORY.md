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
- 2026-12-30: The table of import rules is empty. Why: ADR-0022 allows no rule without a real export.

## Done

- [x] The reader, `src/core/tokens/read.ts`; `understoodTokens` gives only the tokens that pass
- [x] `tokens validate`
- [x] `tokens import <file>`, with `--dry-run`

## Next step

Independent review of the PR. Then the integrator takes the shared-file edits from its text.

## Gotchas / don't try again

- A `$ref` to a group extends it, and one to a token makes an alias; only the target tells which.
- A group and a group in it may extend the same one. Only a group that holds itself again is a circle.

## Open questions

- The first import rules need a real Figma export in `test/fixtures/tokens/` (the owner supplies it). `test/tokens-rules.test.ts` then checks each rule.
- The package is at 348.5 of 350 kB with this, so the rest of v0.3 needs room from elsewhere.
