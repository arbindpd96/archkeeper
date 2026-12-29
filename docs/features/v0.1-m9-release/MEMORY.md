# Feature: v0.1-m9-release

Status: in progress | Branch: chore/v0.1-pre-rc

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

## Done

- [x] 2026-12-29: The version step rehearsed in a throwaway clone of 74ab0a3, for `0.1.0-rc.0` and then `0.1.0`: pre mode, version, guards, notes, local tag, package checks and pack. On the candidate the static checks, 4,822 tests (3 skipped), context and latency passed; on `0.1.0` the end-to-end test passed. Packing twice gave the same shasum, and a build of main on macOS with Node.js 26 had the same 21 file hashes as CI's on ubuntu.
- [x] 2026-12-29: `docs/releasing.md` corrected where the rehearsal differed from it, and the `v0.1 feedback` issue form.
- [x] 2026-12-29: The v0.1 exit criteria checked one by one, and the maintainer's steps and a short text for the `## 0.1.0` section drafted outside the repository.
- [x] 2026-12-29: The owner's decisions recorded here, in the decision log, ADR-0013, the roadmap and the M7 memories. `docs/releasing.md` names `npm run dogfood`, which comes with M8.
- [x] 2026-12-29: `reportVersion` (#137), the release documents (#136), the review's three findings on them and the README's doctor rows, together on `chore/v0.1-pre-rc`, on top of the README rewrite (#130).

## Next step

Merge `chore/v0.1-pre-rc`, then M8. Then the maintainer makes the release commit for `0.1.0-rc.0` as `docs/releasing.md` says. Still open:

- The README does not name Claude Code 2.1.277 or later, and #48's generated presets and Lightness tables are missing.
- With zod 4.6.7 (#125) the tarball is 294.7 kB of 300 kB on the maintainer's Mac; CI measures 1 to 1.4 kB more.

## Gotchas / don't try again

- The rehearsal used the offline changelog generator, since the GitHub one needs a token. So the lookup of each changeset's PR and author has not run yet.
- The rehearsal ran before M8, so `npm run dogfood` in a version commit has not been tried together with it.
- `npm stage publish` was not run locally, not even as a dry run; the Release dry run job of CI on main covers it (run 52454417446).
- `npm view`, which `check-release` calls, fails with EPERM in an agent's sandbox. Set `npm_config_cache` to a temp folder; npm's advice to `chown` the cache is wrong there.

## Open questions

- None.
