# Feature: v0.2 M2, guided fixes: the rules for a draft and `fix propose` (FIX-2, slices B, C and G)

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-fix-b, on feat/v0.2-integration with #133 (ADR-0019) merged in

## Goal

`fix propose` keeps only drafts that ADR-0019 allows, and `fix` can judge a stored draft by the same rules. The owner accepted ADR-0019 on 2026-12-30.

## Decisions (never undo without asking)

- 2026-12-29: Every rule lives in `src/core/fix-plan.ts` and is pure: the project comes in through doctor's `FolderView`. Why: `fix propose`, `fix` and the tests then share one set of rules.
- 2026-12-29: `editable` judges the file and gives its text; `draftProblem` judges a draft on a text. Why: two drafts that pass alone can make a marker, a secret or an import together, so `fix` calls `draftProblem` again on the text that the earlier yeses left.
- 2026-12-29: An imported document is refused in any dot-folder, in `skills`, `agents`, `commands`, `hooks` or `output-styles`, and when it is called `SKILL.md`. Why: such a file can approve a tool. A harmless document in a folder of that name has to be edited by hand.
- 2026-12-29: Hidden characters also cover Unicode's default-ignorable ones, such as variation selectors, and half surrogate pairs. Why: `UNPRINTABLE` alone lets a draft add text no one sees, and half a pair is not written as it was shown. The style mark after an emoji is allowed.
- 2026-12-29: Lines that mix CRLF and LF are not changed. Why: the diff compares as LF, so the person would not see a line end change.
- 2026-12-29: A finding is answered when its file has fewer findings of that ID. Why: a file may have several, with one draft for each.
- 2026-12-29: `fix propose` takes the file's hash, not the agent, as ADR-0019's text says. Why: an agent cannot hash; that `old` occurs exactly once covers the seconds in between. The ADR needs a dated note.
- 2026-12-29: A proposal that cannot be read stays where it is; one that was read is deleted, whatever was refused. Why: the message names a place in the file, which has to be there to look at.
- 2026-12-29: The run record (`last-run.json`) is not in `fix-store.ts`. Why: only `fix` and `fix --undo` write and read it, so its form is theirs to set.
- 2026-12-29 (review of #174): Of a state folder without a config and a lock only `base/` tells `doctor` of a lost install, as the hook folder does. Why: `fix propose` makes `local/` in a project without the kit, and a desktop adds files such as `.DS_Store`.
- 2026-12-29 (review of #174): A draft for the same `old` of the same file replaces the one that waits, and at most 100 wait in all. Why: a person who is asked the same thing again and again says yes unread.
- 2026-12-29 (review of #174): MEM-26 and MEM-27 take no draft. Why: the draft would copy the secret or the hidden text, and only a person can replace a secret where it was issued.
- 2026-12-29 (decided by the manager): A draft for any finding is refused when a line it changes holds a likely secret. Why: the kit would keep the secret in the stored draft. Whole lines count, since `old` may hold half of one.
- 2026-12-29 (decided by the manager): For MEM-32 and MEM-37, which group lines, a draft answers when fewer lines are left and none of them is new. Why: the lines stand far apart and a draft changes one place. The audit for drafts gives each line its own finding (`ungrouped`).
- 2026-12-29: `fix propose` judges each draft on the file as it is, and then again on the text that the earlier good drafts of that file leave. Why: two harmless halves can make a harmful whole. `fix` still has to judge again, since a person may say no to some.
- 2026-12-29 (review of #171): Of the imported documents only `.md` files take a fix, and nothing in `node_modules` does. Why: `requirements.txt` and `CMakeLists.txt` are run or installed, `.mdx` can hold code, and a package's files are not the user's.
- 2026-12-29 (review of #171): A draft may not stop an import in a kit block from being read. Why: an open code fence above the block switches it off with every byte of the block kept. The rule compares what Claude Code reads before and after, not the ways to do it.
- 2026-12-29 (review of #171): doctor's list of private files now has the `config` of git, ssh, aws and kube, docker's `config.json` and Terraform's state, so MEM-21 reports them too. A draft may import nothing at all from such a folder. Why two rules: doctor should still check a guide that a project keeps in `.docker/`.

## Done

- [x] Slice B: `src/core/fix-plan.ts` and `src/core/fix-blocks.ts`, with `test/fix-plan.test.ts`, `test/fix-blocks.test.ts` and `test/fix-plan-format.test.ts`
- [x] Slice C: `fix propose` (`fix-audit.ts`, `fix-store.ts`, `fix-propose.ts`), `modeFor` and `hasTraces` in `doctor.ts`, with `test/fix-propose.test.ts`, `test/fix-verdict.test.ts` and `test/fix-waiting.test.ts`. It is not in the command registry yet; the tests call `runFixPropose`.

## Next step

Slice G is written, with the registry, the shared files and the note in ADR-0019 (see [slice A's memory](../v0.2-fix-apply/MEMORY.md)). The owner accepted ADR-0019 on 2026-12-30, so nothing is left here.

## Gotchas / don't try again

- A test for `withText` through a link needs a check that reads by the link's own path, as MEM-31 does for another tool's file. The load graph resolves links first, so a linked rule proves nothing.
- A file whose imports the kit cannot tell, such as one past the lexer's limits, takes no draft at all.
- `PROPOSAL_BYTES` is only the number: whoever reads the file has to enforce it.
- `judgedDraft` judges a draft alone on the file as it is on disk. `fix` also has to call `draftProblem` on the text that the earlier yeses left, and compare `baseHash`.
- A stored draft is dated by its name. `storeDrafts` gives each the next millisecond, since names made in one millisecond sort at random. A run therefore starts after the newest draft that waits: on CI's fast Linux machines, a run right after one of 99 drafts sorted into its middle (#181). A name more than a second ahead is not followed, since `madeHere` refuses names over a minute off.
- The JSON in the skill keeps one key per line: Prettier folds a shorter form at 80 columns and joins it at 110.

## Shared-file edits

For `docs/architecture.md`, a row in the table of `src/core`: `src/core/fix-plan.ts` | The rules for a guided fix (ADR-0019): the format of a proposal and of a stored draft, which files a fix may change, why a draft is refused, the text it leaves, and which findings a change answers or causes | `readProposal`, `readStoredDraft`, `editable`, `draftProblem`, `applied`, `goneFindings`.

For the same file, rows in the table of `src/cli`:

- `src/cli/fix-audit.ts` | doctor's memory checks for guided fixes: the findings now and with one file's text replaced, and the full verdict on a draft | `fixAudit`, `judgedDraft`.
- `src/cli/fix-store.ts` | The files in `<state dir>/local/fix/`: the proposal an agent writes and the drafts that wait for `fix`, of which only those stored on this machine count | `proposedDrafts`, `storeDrafts`, `keptDrafts`, `removeDraft`.
- `src/cli/fix-propose.ts` | `fix propose`: checks the proposal's drafts, stores the good ones and names each refusal | `runFixPropose`, `refuseGlobalAnswers`.
- `src/cli/doctor.ts`: add the exports `modeFor` and `todayInUtc`. `src/cli/backup.ts`: add `fixFolder`.

And in the table of `src/core`, below `fix-plan.ts`: `src/core/fix-blocks.ts` | What a guided fix may not do to the kit blocks of its file: change or break one, or switch off an import in one | `blockProblem`, `kitImports`.

For the changeset: doctor's MEM-21 also reports imports of `.git/config`, `.ssh/config`, `.aws/config`, `.kube/config`, `.docker/config.json` and `*.tfstate`.
