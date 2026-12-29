# Feature: v0.2-doctor-heuristics

Status: in progress | Branch: feat/v0.2-doctor-heuristics (stacked on feat/v0.2-doctor-audit, #139)

## Goal

v0.2 milestone M2, `doctor`'s content heuristics for memory files (package DOC-2). Done means the audit gives a few notes about what a memory file says, each right far more often than wrong, none of which can change an exit code.

## The heuristics

Facts read in the live docs on 2026-12-29: [memory](https://code.claude.com/docs/en/memory) and [best practices](https://code.claude.com/docs/en/best-practices).

| ID     | Finds                                                                                                                        | Why it matters to a user                                                                                   | Likely false alarm, and what keeps it quiet                                                                                                                                       |
| ------ | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MEM-32 | an entry of a hand-drawn file tree that is not there                                                                         | Claude looks for, or creates, files in a layout the project no longer has                                  | an example or planned tree: silent unless at least two entries and half of them exist, and where the line or the one above says planned or example; ignored and built paths too   |
| MEM-33 | "until", "expires" or "due" with a date that has passed                                                                      | Claude cannot tell that a freeze or a workaround is over                                                   | history, such as "was supported until": silent after a word of the past or of data; only in files written for Claude, not in imported documents                                   |
| MEM-34 | a package.json with test, lint, typecheck or check scripts, and no memory file that names any                                | the docs call the command that runs the checks the most useful line of a CLAUDE.md                         | a project that names another runner: any such word in code, or after a package manager, is enough; silent where doctor cannot tell all that loads                                 |
| MEM-35 | three or more long lines that stand in two files which both load at launch                                                   | each copy costs context, and one gets edited without the other                                             | a line repeated on purpose: one or two are not reported, nor headings, tables, links and code                                                                                     |
| MEM-36 | "never" with reading `.env`, a force push, `rm -rf` or `--no-verify`, where the project's settings have no deny rule or hook | the docs: CLAUDE.md is context, not enforced, and a rule without exceptions belongs in a deny rule or hook | a rule enforced in the user's own settings, which doctor does not read: the note says "this project's settings"; any deny rule, PreToolUse hook or sandbox setting keeps it quiet |
| MEM-37 | a line that is nothing but a platitude, such as "Write clean code."                                                          | the docs ask for instructions concrete enough to verify; this one costs context in every session           | a summary of what follows: silent where the line ends in a colon or has points below it                                                                                           |

Left out, of those the roadmap lists:

- Wording tied to a phase ("currently", "for now"): most uses are fine, and no pattern tells them apart.
- Contradicting instructions: needs a reader. Claude Code's own `/doctor prompt-audit` does it.
- Instructions in HTML comments: Claude never gets them, and the docs recommend such comments for notes to maintainers.
- Memory files with no security rules: it would nag every small project, and MEM-36 covers the rules that matter.

## Decisions (never undo without asking)

- 2026-12-29: every heuristic is a note (`info`), also in a file that surely loads. Why: `--strict` turns a warning into exit 1, and the roadmap says a heuristic is never an error.
- 2026-12-29: they run in the audit only, as MEM-20 to MEM-31 do. Why: #139 left installs unchanged, and asks the owner about them.
- 2026-12-29: no finding quotes the line it is about. Only names of files, a date and words from the check's own lists are printed.
- 2026-12-29: today's date is passed in from the CLI, since `src/core` reads no clock.

## Done

- [ ] The six checks, their tests, the speed test, the changeset.

## Next step

Build the checks in `src/core/doctor/heuristics/`, one commit each step, then open the draft PR against `feat/v0.2-doctor-audit`.

## Shared-file edits

For the merge slot's last commit, see the end of the work.

## Open questions

For the owner: the IDs MEM-32 to MEM-37 (launch plan, owner item 11), and whether an installed project should get them too.
