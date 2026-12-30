# Feature: v0.2-doctor-heuristics

Status: in progress | Branch: feat/v0.2-doctor-heuristics (stacked on feat/v0.2-doctor-audit, #139)

## Goal

v0.2 milestone M2, `doctor`'s content heuristics for memory files (package DOC-2). Done means the audit gives a few notes about what a memory file says, each right far more often than wrong, none of which can change an exit code.

## The heuristics

Facts read in the live docs on 2026-12-29: [memory](https://code.claude.com/docs/en/memory) and [best practices](https://code.claude.com/docs/en/best-practices).

| ID     | Finds                                                                                                                        | Why it matters to a user                                                                                   | Likely false alarm, and what keeps it quiet                                                                                                                                                                                                                                                                                                              |
| ------ | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MEM-32 | an entry of a hand-drawn file tree that is not there                                                                         | Claude looks for, or creates, files in a layout the project no longer has                                  | an example or planned tree: silent unless at least two entries and half of them exist, and where the entry's remark, the text above or the nearest heading says planned, example or add; also on ignored, built and private paths, and on `a -> b`                                                                                                       |
| MEM-33 | "until", "till" or "deadline" with a date that has passed                                                                    | Claude cannot tell that a freeze or a workaround is over                                                   | history, such as "was supported until": silent near a word of the past or of data, and in a table row; only in files written for Claude, not in imported documents                                                                                                                                                                                       |
| MEM-34 | a package.json with test, lint, typecheck or check scripts, and no memory file that names any                                | the docs call the command that runs the checks the most useful line of a CLAUDE.md                         | a project that names another runner: any such word in code, a script file, any package script but ones such as dev and build, or a guide such as CONTRIBUTING.md is enough; silent where doctor cannot tell all that loads                                                                                                                               |
| MEM-35 | three or more long lines that stand in two files which both load at launch                                                   | each copy costs context, and one gets edited without the other                                             | a line repeated on purpose: one or two are not reported, nor headings, tables, links and code                                                                                                                                                                                                                                                            |
| MEM-36 | "never" with reading `.env`, a force push, `rm -rf` or `--no-verify`, where the project's settings have no deny rule or hook | the docs: CLAUDE.md is context, not enforced, and a rule without exceptions belongs in a deny rule or hook | a rule enforced in the user's own settings, which doctor does not read: the note says "this project's settings"; any deny rule, PreToolUse hook or sandbox setting keeps it quiet. Advice on code or on something else: only words from a fixed list may stand between the "never" and what it forbids, so `process.env` and "don't forget to" are quiet |
| MEM-37 | a line that is nothing but a platitude, such as "Write clean code."                                                          | the docs ask for instructions concrete enough to verify; this one costs context in every session           | a summary of what follows: a whole paragraph is judged, and it is silent where a list or code follows, or where what is above ends in a colon or says "bad"                                                                                                                                                                                              |

Left out, of those the roadmap lists:

- Wording tied to a phase ("currently", "for now"): most uses are fine, and no pattern tells them apart.
- Contradicting instructions: needs a reader. Claude Code's own `/doctor prompt-audit` does it.
- Instructions in HTML comments: Claude Code strips block comments before loading a file, and the docs recommend them for notes to maintainers.
- Memory files with no security rules: it would nag every small project, and MEM-36 covers the rules that matter.

## Decisions (never undo without asking)

- 2026-12-29: every heuristic is a note (`info`), also in a file that surely loads. Why: `--strict` turns a warning into exit 1, and the roadmap says a heuristic is never an error.
- 2026-12-29: they run in the audit only, as MEM-20 to MEM-31 do. Why: #139 left installs unchanged, and asks the owner about them.
- 2026-12-29: no finding quotes the line it is about. Only names of files, a date and words from the check's own lists are printed.
- 2026-12-29: today's date is passed in from the CLI, since `src/core` reads no clock.
- 2026-12-29, after the review: where a pattern can't be sure it stays quiet, also at the price of a miss. MEM-33 dropped "expires" and "due", which are mostly about data; a dated TODO is lost with them.
- 2026-12-29, after the review: one note for each tree (MEM-32) and one for each file (MEM-37), with the number of the others. Drafts carry a `group`, and `settledFindings` counts only once git has said which paths are ignored, so that built or ignored entries are not in the number.
- 2026-12-29, after the review: MEM-36 names the deny rule to add, spelled as the safety module spells it.

## Done

- [x] The six checks in `src/core/doctor/heuristics/`, wired into `auditFindings`, their tests, the speed test and the changeset.
- [x] Tried read-only as text. This repository's CLAUDE.md, AGENTS.md and rules give nothing. 50 of its documents, put in the rules folder of a temp project, give one note: MEM-36, on a real "Never run `rm -rf`".
- [x] With nearly all limits taken out at once, on a throwaway branch, 27 of the 63 tests failed.
- [x] Independent review of 3b222a6 (pass after fixes): its findings 1 to 8 are fixed, each with its samples as tests. Against the old checks 53 of the new tests fail. 406 Markdown files of this repository and its packages, read as rules, give MEM-35 on real copies, and one MEM-36, on the line above that quotes a rule.
- [x] Size: the tarball went from 245.0 to 250.1 kB, of 6 kB allowed for this package.

## Next step

Read the CI of the draft PR, then a short check of the review's fixes. After #139 is on `main`: point the PR at `main`, merge `main`, make the shared-file edits below in one last commit and run the full check. Then DOC-3, the health score.

## Shared-file edits

For the merge slot's last commit:

- `docs/architecture.md`, a row for each file in `src/core/doctor/heuristics/`:
  - `heuristics.ts`: `heuristicDrafts(context, today)`: MEM-32 to MEM-37, notes on what the memory files say.
  - `tree-heuristic.ts`: MEM-32, an entry of a hand-drawn file tree that is not there.
  - `wording-heuristics.ts`: MEM-33 and MEM-37, a term that has ended and a platitude.
  - `rule-heuristic.ts`: MEM-36, a rule that nothing enforces.
  - `paragraphs.ts`: `memoryTexts(context)`: the files written for Claude with their paragraphs, what each stands under and whether a list or code follows.
  - `check-command-heuristic.ts`: MEM-34, scripts that check a change and that no memory file names.
  - `repeat-heuristic.ts`: MEM-35, long lines that two loaded files share.
  - `plain-lines.ts`: `plainLines(context, path)`: the lines outside frontmatter, code and comments.
- `docs/architecture.md`, the row of `audit-checks.ts`: `auditFindings(view, root, today)` gives the heuristics too.
- `docs/decisions.md`: the content heuristics are always notes, so that `--strict` never fails on one; four of the roadmap's are left out, with the reasons above.
- `docs/ROADMAP.md`, for the manager: tick "doctor content heuristics", and move its left-out items out of the milestone.

## Gotchas / don't try again

- The Markdown reader refuses a text of more than about 250 to 500 kB (`MAX_WORK` in `bounded-lexer.ts`), and the heuristics then look at none of it. A speed test through `auditAt` on 1 MB therefore passes without running one pattern. `test/doctor-heuristics-speed.test.ts` hands them the text directly, and plants a finding after it to show that they read to the end.
- Limits: English only, but for a few words that mark a tree as planned or an example. A term counts only after "until", "till" or "deadline". MEM-36 reads the first "never" of a paragraph, does not see `.env.local`, a rule below a "Never" heading, or one enforced in the user's own settings.
- Judging line by line gave false alarms on wrapped prose, such as "Follow the best practices" with "described in docs/style.md" on the next line. Judge paragraphs.

## Open questions

For the owner, each built as recommended:

- The IDs MEM-32 to MEM-37 (launch plan, owner item 11). Recommended: as in the table.
- Answered 2026-12-30 (the owner): instructions in HTML comments and missing security rules are dropped. Wording tied to a phase and contradicting instructions are no `doctor` checks: the guided-fix skill points them out and asks.
- Should an installed project get these notes too? Recommended: yes, together with MEM-20 to MEM-31, as #139 asks.
