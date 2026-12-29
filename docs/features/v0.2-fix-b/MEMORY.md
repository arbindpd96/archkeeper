# Feature: v0.2 M2, guided fixes: the rules for a draft and `fix propose` (FIX-2, slices B, C and G)

Status: in progress | Branch: feat/v0.2-fix-b, on feat/v0.2-integration with #133 (ADR-0019) merged in

## Goal

`fix propose` keeps only drafts that ADR-0019 allows, and `fix` can judge a stored draft by the same rules. ADR-0019 waits for the owner's yes: nothing here merges before it.

## Decisions (never undo without asking)

- 2026-12-29: Every rule lives in `src/core/fix-plan.ts` and is pure: the project comes in through doctor's `FolderView`. Why: `fix propose`, `fix` and the tests then share one set of rules.
- 2026-12-29: `editable` judges the file and gives its text; `draftProblem` judges a draft on a text. Why: two drafts that pass alone can make a marker, a secret or an import together, so `fix` calls `draftProblem` again on the text that the earlier yeses left.
- 2026-12-29: An imported document is refused in any dot-folder, in `skills`, `agents`, `commands`, `hooks` or `output-styles`, and when it is called `SKILL.md`. Why: such a file can approve a tool. A harmless document in a folder of that name has to be edited by hand.
- 2026-12-29: Hidden characters also cover Unicode's default-ignorable ones, such as variation selectors, and half surrogate pairs. Why: `UNPRINTABLE` alone lets a draft add text no one sees, and half a pair is not written as it was shown. The style mark after an emoji is allowed.
- 2026-12-29: Lines that mix CRLF and LF are not changed. Why: the diff compares as LF, so the person would not see a line end change.
- 2026-12-29: A finding is answered when its file has fewer findings of that ID. Why: a file may have several, with one draft for each.
- 2026-12-29 (review of #171): Of the imported documents only `.md` files take a fix, and nothing in `node_modules` does. Why: `requirements.txt` and `CMakeLists.txt` are run or installed, `.mdx` can hold code, and a package's files are not the user's.
- 2026-12-29 (review of #171): A draft may not stop an import in a kit block from being read. Why: an open code fence above the block switches it off with every byte of the block kept. The rule compares what Claude Code reads before and after, not the ways to do it.
- 2026-12-29 (review of #171): doctor's list of private files now has the `config` of git, ssh, aws and kube, docker's `config.json` and Terraform's state, so MEM-21 reports them too. A draft may import nothing at all from such a folder. Why two rules: doctor should still check a guide that a project keeps in `.docker/`.

## Done

- [x] Slice B: `src/core/fix-plan.ts` and `src/core/fix-blocks.ts`, with `test/fix-plan.test.ts`, `test/fix-blocks.test.ts` and `test/fix-plan-format.test.ts`

## Next step

Slice C: `fix propose` (`fix-audit.ts`, `fix-store.ts`, `fix-propose.ts`, and `hasTraces` in `doctor.ts`).

## Gotchas / don't try again

- MEM-32 and MEM-37 report one finding for many lines. A draft that repairs only some of them is refused, since the finding is still there.
- A file whose imports the kit cannot tell, such as one past the lexer's limits, takes no draft at all.
- `PROPOSAL_BYTES` is only the number: whoever reads the file has to enforce it.

## Shared-file edits

For `docs/architecture.md`, a row in the table of `src/core`: `src/core/fix-plan.ts` | The rules for a guided fix (ADR-0019): the format of a proposal and of a stored draft, which files a fix may change, why a draft is refused, the text it leaves, and which findings a change answers or causes | `readProposal`, `readStoredDraft`, `editable`, `draftProblem`, `applied`, `goneFindings`.

And one below it: `src/core/fix-blocks.ts` | What a guided fix may not do to the kit blocks of its file: change or break one, or switch off an import in one | `blockProblem`, `kitImports`.

For the changeset: doctor's MEM-21 also reports imports of `.git/config`, `.ssh/config`, `.aws/config`, `.kube/config`, `.docker/config.json` and `*.tfstate`.
