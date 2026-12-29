# Feature: v0.2-doctor-score

Status: in progress | Branch: feat/v0.2-doctor-score (stacked on feat/v0.2-doctor-heuristics, #147)

## Goal

v0.2 milestone M2, `doctor`'s health score and `--badge` (package DOC-3). Done means `doctor` gives a project's memory files one score from 0 to 100 that is the same on every system, says what to fix first to raise it, and prints it as text for a README, with no exit code changed.

## The weights (a proposal, for the owner to sign off)

The score is about the memory files Claude Code loads: CLAUDE.md, AGENTS.md, the rules and what they import. It starts at 100. Each problem takes a share of the points that are left:

| Part     | What counts                                                                                                        | Takes       | Why a user should care                                                           |
| -------- | ------------------------------------------------------------------------------------------------------------------ | ----------- | -------------------------------------------------------------------------------- |
| Broken   | each error in a memory file, such as an import of a file that is not there, or a git conflict                      | a fifth     | Claude surely works without that text, or with the wrong one, and nobody is told |
| Unsafe   | each warning of MEM-21 (a private file imported), MEM-26 (a likely secret) and MEM-27 (hidden characters)          | a fifth     | a secret goes into every session, or Claude reads text that no reviewer can see  |
| Misleads | each other warning, such as a path or script that is gone, a rule that never loads, or a file of 200 lines or more | a twentieth | Claude follows a wrong lead, or pays for context in every session                |
| Nothing  | notes, findings marked `(local)`, and the checks of the install (`INS`)                                            | 0           | they are hints, one person's own files, or about this kit and this machine       |

So one error gives 80, two give 64; one warning gives 95, five give 77, ten give 60.

Why shares, not fixed points: with fixed points a project with many problems sits at 0, and fixing one shows nothing. With shares the order does not matter, each problem lowers the score, and only a clean project has 100.

## Decisions (never undo without asking)

- 2026-12-29: the checks of the install never count. Why: a project without the kit must not score worse, nor one with it; and they depend on the machine, such as its Node.js.
- 2026-12-29: notes never count, those of #147 included. Why: the roadmap says a heuristic can be wrong.
- 2026-12-29: local findings never count. Why: a teammate and CI do not have that file, and would get another score.
- 2026-12-29: always-on context counts through MEM-12, a file of 200 lines or more, not through the token estimate of MEM-13. Why: MEM-12 names a file and a fix; a total has no line a user could call too much.
- 2026-12-29: a project where no check has anything to say about a memory file has no score (`null`) and no badge. Why: 100 for an empty project says nothing.
- 2026-12-29: where a part could not be checked (MEM-19), the score is marked `partial`, and the text says that it may be too high. Why: a file nobody could read must not pass for a clean one.

## Done

- [x] The proposal above.

## Next step

Build `src/core/doctor/score.ts`, then the report line, `--json`, `--badge` and the tape.

## Gotchas / don't try again

- None yet.

## Open questions

For the owner, each built as recommended:

- The weights above, and the badge text (launch plan, owner item 11).
