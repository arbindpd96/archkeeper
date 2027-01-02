# Feature: v0.3-hotfix-path

Status: in progress | Branch: docs/v0.3-hotfix

## Goal

v0.3 milestone M7, the rehearsed hotfix path. Done means `docs/releasing.md` has one path for a published version that is broken, with who, in which order, how long and what can't be undone, and each step was rehearsed by whoever can do it.

## Decisions (never undo without asking)

- 2026-12-30: the path stays under the heading "Rollback". Why: the release workflow and `scripts/registry-smoke.mjs` send people to that name.
- 2026-12-30: `latest` goes back before anyone looks for the cause. Why: it takes minutes and can be undone, and it takes the hurry out of the patch.
- 2026-12-30: fix and release go in one pull request with the label `no-release`. Why: two pull requests need two rounds of CI, and `check-changeset` refuses one that has already used up its changeset.

## Done

- [x] Rehearsed on 2026-12-30 in a throwaway clone of `feat/v0.3-integration` (beb8c0a), without an npm account: a pretend 0.1.0, then a changed skill as 0.1.1.
  - `version-packages`, `dogfood` and `build:plugin` changed only the expected files, each within seconds.
  - `check-release` (tag, notes), `check-plugin-changes`, `build-plugin --check`, `check-commit-authors` and the package checks pass.
  - `check-changeset` fails on the single pull request and passes with the label.
  - The tests in `update.test.ts` and `uninstall-files.test.ts` show that an older kit refuses a newer project.
- [x] The ten points of the independent review are in (2026-12-30).
- [x] The times come from the runs of `0.1.0-rc.0`: CI 52766091309 and 52759925207, release 52760060609. The two hours are run 52474491869.

## Next step

The path is in `docs/releasing.md` (#185). The maintainer rehearses the npm part ("Rehearse it" in `docs/releasing.md`) and notes the time here. Then tick "rehearsed staged-publish hotfix path" in the roadmap, once the launch-week runbook is ready too.

## Shared-file edits

- `docs/ROADMAP.md`, v0.3 M7: tick the runbook item only after the maintainer's rehearsal.

## Gotchas / don't try again

- That `npx archkeeper` goes back with `latest` was read in npm 11.17's own code (`libnpmexec`), not tried: it asks the registry each time the name stands alone.
- The changelog names the fix by its hash on the branch. Merging by rebase gives it a new one on `main`.
- An older kit's refusal advises `npx archkeeper@latest`, which is the older kit itself after a rollback. The runbook warns of it. A better cure is in the code: name the version that wrote the project (`src/core/lock.ts`, `src/cli/update-config.ts`). Not part of this change.

## Open questions

None. Both are settled by how the maintainer's agents read the owner's words of 2027-01-01 (ADR-0013's note):

- Agents may push the tag of a hotfix until the public announcement.
- `main` takes only fixes in the week after a public release from the announcement on. Until then, step 5 of the path says what to do with a new feature on `main`.
