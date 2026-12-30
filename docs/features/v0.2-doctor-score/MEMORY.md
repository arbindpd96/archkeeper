# Feature: v0.2-doctor-score

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-doctor-score (stacked on feat/v0.2-doctor-heuristics, #147)

## Goal

v0.2 milestone M2, `doctor`'s health score and `--badge` (package DOC-3). Done means `doctor` gives a project's memory files one score from 0 to 100 that is the same on every system, says what to fix first to raise it, and prints it as text for a README, with no exit code changed.

## The weights (accepted by the owner on 2026-12-30)

The score is about the memory files that git shares and Claude Code loads: CLAUDE.md, AGENTS.md, the rules and what they import. It starts at 100. Each problem takes a share of the points that are left:

| Part     | What counts                                                                                                                           | Takes       | Why a user should care                                                           |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------- |
| Broken   | each error in a memory file, such as an import of a file that is not there, or a git conflict                                         | a fifth     | Claude surely works without that text, or with the wrong one, and nobody is told |
| Unsafe   | each warning of MEM-21 (a private file imported), MEM-26 (a likely secret) and MEM-27 (hidden characters)                             | a fifth     | a secret goes into every session, or Claude reads text that no reviewer can see  |
| Lost     | each warning that Claude never gets a file, or its imports: MEM-04, MEM-08, MEM-09, MEM-11, MEM-23, MEM-25, and MEM-01 on a dead link | a fifth     | the rules are written and reviewed, and no session has them                      |
| Misleads | each other warning, such as a path or script that is gone, a rule that never loads, or a file of 200 lines or more                    | a twentieth | Claude follows a wrong lead, or pays for context in every session                |
| Nothing  | notes, findings marked `(local)`, and the checks of the install (`INS`)                                                               | 0           | they are hints, one person's own files, or about this kit and this machine       |

So one error gives 80, two give 64; one warning gives 95, five give 77, ten give 60.

Why shares, not fixed points: with fixed points a project with many problems sits at 0, and fixing one shows nothing. With shares the order does not matter, each problem lowers the score, and only a clean project has 100.

## Decisions (never undo without asking)

- 2026-12-29: the checks of the install never count. Why: a project without the kit must not score worse, nor one with it; and they depend on the machine, such as its Node.js.
- 2026-12-29: notes never count, those of #147 included. Why: the roadmap says a heuristic can be wrong.
- 2026-12-29: local findings never count. Why: a teammate and CI do not have that file, and would get another score.
- 2026-12-29: always-on context counts through MEM-12, a file of 200 lines or more, not through the token estimate of MEM-13. Why: MEM-12 names a file and a fix; a total has no line a user could call too much.
- 2026-12-29, decided by the manager after the review: no score and no badge (`null`) where no shared memory file loads at launch and could be read, also with only rules for some paths or a nested CLAUDE.md. Why: 100 for instructions that Claude does not get misleads.
- 2026-12-29, after the review: the score is made from the project as git shares it (`shared-memory.ts`): without ignored settings and without any ignored file that is reached, imports included, and before `claudeMdExcludes` or a name in the wrong letter case softens a finding. The checks run a second time only where one of these is there. Why: one rule covers all three ways in which teammates got different scores.
- 2026-12-29, decided by the manager after the review: what keeps a file from Claude takes a fifth. MEM-04 counts too, as the review asked, since the imports after an open fence are lost.
- 2026-12-29, decided by the manager after the recheck: MEM-25 (a CLAUDE.md that the settings leave out) and MEM-23 (a rule with another ending than `.md`) take a fifth too. MEM-23 also makes the score partial, since doctor does not read that file.
- 2026-12-29, after the recheck: the last line says that problems from files only you have do not count whenever the report lists one that the score leaves out, marked `(local)` or not.
- 2026-12-29, decided by the manager after the review: a partial badge is never green.
- 2026-12-29: MEM-34 is quiet where the project has a SessionStart hook, since the hook may name the command (found on facebook/react).
- 2026-12-29: where a text was not checked (MEM-19, MEM-04, MEM-08, a file over 4 MiB or a dead link), the score is marked `partial`, and the text says that it may be too high. Why: a file nobody could read must not pass for a clean one.
- 2026-12-30, decided by the manager after a review: `SCORE_VERSION` is 2, once for all of 0.3.0. Why: the weights are the same, but one fault now counts once, so the same project can get a higher score than with 0.2.0.

## Done

- [x] The proposal above.
- [x] `src/core/doctor/score.ts`, the score on the last line of the report, `score` in `--json`, `--badge`, `docs/doctor.md`, the changeset and `doctor.tape` (not recorded).
- [x] With six guards taken out at once on trial (the local, install and unsafe rules, the local part of `partial`, the two escapes of the badge), 14 of the 38 tests in `test/doctor-score.test.ts` failed.
- [x] On this repository: score 100, 0.25 s. The tarball went from 250.1 to 251.2 kB, of 2 kB allowed.

## Next step

Read the CI of the draft PR once the manager has started it. After #147 is on `main`: point the PR at `main`, merge `main`, make the shared-file edits below in one last commit, run the full check and have `doctor.gif` rendered.

## Shared-file edits

For the merge slot's last commit:

- `docs/architecture.md`: a row for `src/core/doctor/score.ts`: `memoryScore(scored)`, `nextFix(findings)` and `scoreBadge(score, brand)`, the score of the memory files and its badge. A row for `shared-memory.ts`: `memoryReport(view, check)`, the findings for the report and those for the score. The row of `doctor-report.ts`: `scoreText(scored, found)`, the score in words. The row of `doctor.ts`: `--badge`.
- `docs/decisions.md`: the score is about the memory files alone; problems take shares of what is left; notes, local findings and `INS` never count.
- `README.md`, for the doctor section: "doctor gives your memory files a score from 0 to 100 and says what to fix first. `npx archkeeper doctor --badge` prints it for your README."
- `docs/ROADMAP.md`, for the manager: tick "doctor health score", and the first half of the `--badge` item.
- The report format: `doctor` gains `score`. `reportVersion` stays 1 in this draft; the first v0.2 PR to merge raises it for all.

## Gotchas / don't try again

- The score stands on the line of the counts, since `doctor.tape`'s frame has no row left for one more line.
- Shares are multiplied from the smallest up, since a product of fractions can differ in its last digit with the order.
- The score counts every finding, not the list cut at 100 for each check, or the 101st problem would be free.
- An installed project gets fewer checks than an audit (#139 and #147 left installs unchanged), so the same files can score higher once the kit is installed.
- A score can still rise with a problem that hides others, such as an import that breaks or an open fence. The docs say "each problem doctor finds lowers it", never more.
- Known gap: a committed CLAUDE.local.md that CLAUDE.md imports gives 80 and names that import as the first fix, but the report lists no finding there. The score hides the file by its name. Fix: treat the import as one of an ignored file.
- Known gap: an open fence with no import below it hides wrong paths, so 90 becomes 100 and doctor says nothing. MEM-04 is only given where imports follow; this is older than the score.
- Below about 10 points one fix may not move the rounded number. The report then names what to fix without a new score.

## Open questions

Answered by the owner on 2026-12-30, and all of it built:

- The weights: a fifth for an error, a likely secret, a private import or hidden text, and for a finding that keeps a whole memory file from Claude; a twentieth for any other warning; nothing for notes and local findings.
- The badge's words and colours, and a partial score is never green: `archkeeper doctor | memory files 80/100`: bright green from 90, yellow from 60, red below, with "(partial)" where a part was not checked. It has no link, since the kit has no page about the score yet.
- The score ships together with the audit's checks for installs, so that installing the kit never raises a score by checking less.
