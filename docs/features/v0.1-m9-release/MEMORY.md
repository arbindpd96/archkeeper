# Feature: v0.1-m9-release

Status: done, 0.1.0 is released (#194) | Branch: chore/v0.1-pre-rc

## Goal

v0.1 milestone M9 (issues #47 and #48): `0.1.0-rc.0` and `0.1.0` are on npm, each approved by the maintainer with 2FA, and early users have a place to report back.

## Decisions (never undo without asking)

The owner settled all of these on 2026-12-29:

- The lock and the config keep their shapes for 0.1.0. Why: what a richer lock would fix is rare, and the README says it; a change after the release costs a migration.
- The `--json` reports of `init`, `update`, `uninstall` and `doctor` carry `reportVersion`, named like `lockfileVersion`. Why: the schema of the last three refuses unknown fields, so adding it after the release would break strict readers. `init`, which the review found missing, has no schema yet.
- Exit code 2 means done with something left to review, in `init`, `update`, `update --check` and `uninstall`. Why: scripts will rely on it.
- `uninstall` goes by the lock's hash for docs in 0.1.0. Why: the backup and git keep the doc, and no format depends on it.
- `doctor` gives an error where PATH holds no `node`. Why: no hook runs then, the guards included.
- INS-04 warns only where kit text differs and no project file explains it, so `doctor --strict` fails after an upgrade until `update` runs.
- The six sign-offs in the [M7a memory](../v0.1-m7-lifecycle/MEMORY.md#open-questions) are confirmed as built.
- `0.1.0-rc.0` goes through the Release workflow; the laptop is the fallback (ADR-0013's note). Why: the package and its token exist now, and the path 0.1.0 needs is tried on a candidate.
- #77 moves to v0.2.
- The six live GIFs are recorded before 0.1.0, not before the candidate.
- The soft launch asks 5 to 10 developers the owner knows; 5 installs that report back stay the bar for the public launch.

Settled later that day, while preparing the candidate:

- 2026-12-29: Without `--verbose`, `--dry-run` shows only what changes in files that exist, and counts the new files and the kit's own bundled hooks and lock in one line. Why: the plan scrolled away under thousands of lines of bundled code.

Settled by the owner on 2026-12-30:

- 2026-12-30: Agents may make the release commit, merge its PR and push the `v*` tag for releases up to 0.3.0, only after every check is green; the owner alone approves on npm with 2FA (ADR-0013's note).
- 2026-12-30: The live acceptance runs once, on the tag `v0.1.0-rc.0`, and counts for 0.1.0 as long as no code changes in between; the six live GIFs come just before the public launch, no longer before 0.1.0.
- 2026-12-31: 0.1.0, 0.2.0 and 0.3.0 share one live acceptance, on 0.3.0. This replaces the live acceptance on the tag `v0.1.0-rc.0`.
- 2027-01-01: Until the public announcement, which has no date, agents merge, tag and do the short live check of every release without asking for each version; the owner still approves on npm with 2FA (ADR-0013's note; the live check is the agents' reading). This replaces "up to 0.3.0" above.

## Done

- [x] 2026-12-29: The version step rehearsed in a throwaway clone of 74ab0a3, for `0.1.0-rc.0` and then `0.1.0`: pre mode, version, guards, notes, local tag, package checks and pack. On the candidate the static checks, 4,822 tests (3 skipped), context and latency passed; on `0.1.0` the end-to-end test passed. Packing twice gave the same shasum, and a build of main on macOS with Node.js 26 had the same 21 file hashes as CI's on ubuntu.
- [x] 2026-12-29: `docs/releasing.md` corrected where the rehearsal differed from it, and the `v0.1 feedback` issue form.
- [x] 2026-12-29: The v0.1 exit criteria checked one by one, and the maintainer's steps and a short text for the `## 0.1.0` section drafted outside the repository.
- [x] 2026-12-29: The owner's decisions recorded here, in the decision log, ADR-0013, the roadmap and the M7 memories. `docs/releasing.md` names `npm run dogfood`, which comes with M8.
- [x] 2026-12-29: `reportVersion` (#137), the release documents (#136), the review's three findings on them and the README's doctor rows, together on `chore/v0.1-pre-rc`, on top of the README rewrite (#130).
- [x] 2026-12-29: The README names Claude Code 2.1.277 and shows a Lightness table, which `npm run context` and `npm run package` hold within 5% of what they measure. The slack is there because CI and a Mac pack up to 1.4 kB apart, and small kit changes should not each need a README edit.
- [x] 2026-12-29: `doctor.gif` from demo-gifs run 52494547415, the run on the content `main` got with #150, with its README section and registry entry.
- [x] 2026-12-29: `npm run live-acceptance` prepares the live acceptance, and Claude does six of its checks from `docs/testing/live-checks.md`. Not yet tried in a signed-in session.
- [x] 2026-12-29: The changelog comes from the generator built into changesets, with a commit hash per entry and no links to PRs and authors. Why: the GitHub one needs a token, and the text of 0.1.0 is written by hand anyway. Rehearsed after M8, `dogfood` included, for `0.1.0-rc.0` and `0.1.0`, up to local tags in a throwaway clone.
- [x] 2026-12-29: `render-tapes --live` opens Claude Code in the example folder before it records, so the maintainer answers the trust question there. Why: Claude Code asks in every new repository, trusting a parent folder does not cover it, and its docs name neither the key nor the preselected answer, so a tape cannot answer safely. Not yet tried in a signed-in session.
- [x] 2026-12-29: The VHS pin stays at 0.12.1, though Homebrew installs 2.0.1. Why: 2.0.0, from 2026-12-04, draws every frame with a new renderer, and CI rendered our GIFs with 0.12.1. Moving on is a change of its own, for CI and all tapes together.
- [x] 2026-12-30: `0.1.0-rc.0` merged as #192 and tagged `v0.1.0-rc.0`.
- [x] 2026-12-31: `0.1.0` merged as #194 and tagged `v0.1.0`; the release run 52914100610 is green.
- [x] 2026-12-31: The shared live acceptance ran on 0.3.0. One point failed, after `/compact`, and the maintainer accepted the result (#275).

## Next step

None here. What is left is in #47 (the release) and #48 (the soft launch).

## Gotchas / don't try again

- `npm stage publish` was not run locally, not even as a dry run; the Release dry run job of CI on main covers it (run 52454417446).
- `npm view`, which `check-release` calls, fails with EPERM in an agent's sandbox. Set `npm_config_cache` to a temp folder; npm's advice to `chown` the cache is wrong there.

## Open questions

- None.
