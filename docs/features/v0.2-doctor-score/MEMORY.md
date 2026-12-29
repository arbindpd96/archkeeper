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
- [x] `src/core/doctor/score.ts`, the score on the last line of the report, `score` in `--json`, `--badge`, `docs/doctor.md`, the changeset and `doctor.tape` (not recorded).
- [x] With six guards taken out at once on trial (the local, install and unsafe rules, the local part of `partial`, the two escapes of the badge), 14 of the 38 tests in `test/doctor-score.test.ts` failed.
- [x] On this repository: score 100, 0.25 s. The tarball went from 250.1 to 251.2 kB, of 2 kB allowed.

## Next step

Read the CI of the draft PR, then an independent review. After #147 is on `main`: point the PR at `main`, merge `main`, make the shared-file edits below in one last commit, run the full check and have `doctor.gif` rendered.

## Shared-file edits

For the merge slot's last commit:

- `docs/architecture.md`: a row for `src/core/doctor/score.ts`: `memoryScore(findings)`, `nextFix(findings)` and `scoreBadge(score, brand)`, the score of the memory files and its badge. The row of `doctor-report.ts`: `scoreText(findings)`, the score in words. The row of `doctor.ts`: `--badge`.
- `docs/decisions.md`: the score is about the memory files alone; problems take shares of what is left; notes, local findings and `INS` never count.
- `README.md`, for the doctor section: "doctor gives your memory files a score from 0 to 100 and says what to fix first. `npx archkeeper doctor --badge` prints it for your README."
- `docs/ROADMAP.md`, for the manager: tick "doctor health score", and the first half of the `--badge` item.
- The report format: `doctor` gains `score`. `reportVersion` stays 1 in this draft; the first v0.2 PR to merge raises it for all.

## Gotchas / don't try again

- The score stands on the line of the counts, since `doctor.tape`'s frame has no row left for one more line.
- Shares are multiplied from the smallest up, since a product of fractions can differ in its last digit with the order.
- The score counts every finding, not the list cut at 100 for each check, or the 101st problem would be free.
- An installed project gets fewer checks than an audit (#139 and #147 left installs unchanged), so the same files can score higher once the kit is installed.
- A project whose settings have `claudeMdExcludes` gets warnings where others get errors, as before, so its score is milder.
- Below about 10 points one fix may not move the rounded number. The report then names what to fix without a new score.
- `docs/doctor.md` still says that a project must be set up first, which #139 changed. It is left for that PR.

## Open questions

For the owner, each built as recommended:

- The weights above (launch plan, owner item 11). Recommended: a fifth and a twentieth.
- The badge text (owner item 11), such as `archkeeper doctor | memory files 80/100`: bright green from 90, yellow from 60, red below, with "(partial)" where a part was not checked. Recommended: as built. It has no link, since the kit has no page about the score yet.
- Installed projects should get the checks of #139 and #147 before the score ships, so that installing the kit never raises a score by checking less. Recommended: yes.
