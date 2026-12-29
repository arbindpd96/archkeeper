# Feature: v0.1-m9-release

Status: in progress | Branch: docs/v0.1-m9-release-prep

## Goal

v0.1 milestone M9 (issues #47 and #48): `0.1.0-rc.0` and `0.1.0` are on npm, each approved by the maintainer with 2FA, and early users have a place to report back.

## Decisions (never undo without asking)

- None yet beyond ADR-0013.

## Done

- [x] 2026-12-29: The version step rehearsed in a throwaway clone of 74ab0a3, for `0.1.0-rc.0` and then `0.1.0`: pre mode, version, guards, notes, local tag, package checks and pack. On the candidate the static checks, 4,822 tests (3 skipped), context and latency passed; on `0.1.0` the end-to-end test passed. Packing twice gave the same shasum, and a build of main on macOS with Node.js 26 had the same 21 file hashes as CI's on ubuntu.
- [x] 2026-12-29: `docs/releasing.md` corrected where the rehearsal differed from it, and the `v0.1 feedback` issue form.
- [x] 2026-12-29: The v0.1 exit criteria checked one by one, and the maintainer's steps, the questions to settle first and a short text for the `## 0.1.0` section drafted outside the repository, for the maintainer to review.

## Next step

The maintainer settles the open questions, then makes the release commit for `0.1.0-rc.0` as `docs/releasing.md` says, once M8 is merged. Before that commit:

- The `description` in `package.json`, which npm shows, promises design-system memory, which ships in v0.3: reword it.
- The README does not name Claude Code 2.1.277 or later, and #48's generated presets and Lightness tables are missing. The Doctor section follows PR #130.
- About 2 kB of the tarball budget is left (297.8 kB of 300 kB in CI at 74ab0a3).
- #76 is fixed in `ci.yml`; close the issue.

## Gotchas / don't try again

- The rehearsal used the offline changelog generator, since the GitHub one needs a token. So the lookup of each changeset's PR and author has not run yet.
- `npm stage publish` was not run locally, not even as a dry run; the Release dry run job of CI on main covers it (run 52454417446).
- `npm view`, which `check-release` calls, fails with EPERM in an agent's sandbox. Set `npm_config_cache` to a temp folder; npm's advice to `chown` the cache is wrong there.

## Open questions

- Should `0.1.0-rc.0` go through the `Release` workflow instead of the maintainer's laptop? ADR-0013 chose the laptop when the package and its token did not exist yet; both do now.
- #77, the clean rebuild before staging, is still open in this milestone. Do it before `0.1.0`, or move it?
- Should the `--json` reports get a format version before `0.1.0`? `schema/report.schema.json` refuses unknown fields, so adding one later breaks strict readers. Default 16 of the roadmap says no version in v0.1.
- `doctor` gives an error where PATH holds no `node`, while the roadmap's risk table says it warns. Keep the error and correct the roadmap?
