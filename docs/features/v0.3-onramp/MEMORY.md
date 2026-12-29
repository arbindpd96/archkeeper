# Feature: v0.3-onramp

Status: in progress | Branch: feat/v0.3-onramp

## Goal

v0.3 milestone M7, the contributor on-ramp (package LAUNCH-3), and #78. Done means a new person can land a small change in 15 minutes, twelve ready issues wait for them, and a contributor's commit no longer blocks a live recording for good.

## Decisions (never undo without asking)

- 2026-12-29 (#78): `render-tapes --live` asks whether the maintainer reviewed the content, no longer who committed it. It hashes the tape, `_settings.tape` and the example project as they are on disk, ignored files too, since the recording copies those.
- 2026-12-29 (#78): the review is kept in the clone's `.git` folder, not in a committed file as the issue suggests. Why: a pull request could change a committed file together with the tape and so approve itself. The price is a new review in each clone.
  The owner agreed on 2026-12-29.
- 2026-12-29 (#78): a refusal prints a hash, and `--reviewed <hash>` records only if the files still have it. Why: what is approved is what was listed, also if a pull came in between.
- 2026-12-29 (#78, review): the files are copied first, and the copy is reviewed and recorded. The hash holds a random key of the clone. The review is kept per file. Why: what is recorded is what was read, whoever runs the command has seen the list, and a second tape does not list the shared files again.
- 2026-12-29 (#78): a link among these files is refused. Why: what it points at could change without the hash changing.
- 2026-12-29: the first contribution runs the kit on a copy of an example, not with `--dry-run`, which prints about 310 kB of diffs there.

## Done

- [x] `scripts/reviewed-tapes.mjs` and its tests; `docs/testing/live-recording.md`, the setup for recording.
- [x] CONTRIBUTING: "Your first contribution, in 15 minutes", tried in a new clone on macOS, with a real fix and its test committed. Fork, push and pull request were not tried. It is still 146 lines, with fewer words.
- [x] Issue template `module_request.yml`.
- [x] Twelve issue drafts, handed to the manager outside the repository.

## Next step

The review said pass after fixes, and they are in. #159 merges first. Once it is on `main`, merge `main` into this branch in three steps:

1. **`CONTRIBUTING.md` (conflict):** keep this branch's "Live tapes" line and the "Tape header" line of #159.
2. **`test/render-tapes.test.ts` (conflict):** drop the two old author tests. Keep "records nothing when the maintainer does not trust the copy", but build it with `clonedProject` and pass `--reviewed` with `reviewHash`, since `maintainedProject` is gone.
3. **`docs/testing/live-recording.md` (no conflict, easy to miss):** add the trust question (choose Yes, then type `/exit`) and that Homebrew has only VHS 2.x. Remove step 4 of the setup, about `sandbox.enabled`, since #159 makes those tapes taller instead.

Then run `render-tapes`, `reviewed-tapes` and `render-tapes-repo` tests. In `scripts/render-tapes.mjs`, `render` must still copy from `source`, the reviewed copy. #159 changes four live tapes (`map`, `format`, `stop-check`, `why`), so they need a new review before the next recording.

After that the merge for v0.3. The maintainer turns on Discussions, and the manager posts the issues.

## Shared-file edits

For the merge slot's last commit:

- `docs/architecture.md`: a row for `scripts/reviewed-tapes.mjs`: `requireReviewed`: refuses a live tape until the maintainer has reviewed the tape, the settings and its example project as they are; the record is in `.git`.
- `docs/ROADMAP.md`: tick the contributor on-ramp in v0.3 M7 once the issues are posted and Discussions is on.
- `CONTRIBUTING.md`: link `docs/packs.md`, which comes with #158.
- `docs/packs.md` (#158), section 4, step 1: it sends readers to "Setup" in CONTRIBUTING, which is gone. Whoever merges second changes it to "Your first contribution, in 15 minutes".
- `docs/features/runway-r2/MEMORY.md` records the old author rule (2026-10-09); this file replaces it.

## Gotchas / don't try again

- `git rev-parse HEAD:<folder>`, the hash the issue names, misses changes that are not committed and files that git ignores. Both reach the recording.
- The review does not cover the code of the checkout, which also runs: `scripts/`, `dist/`, `modules/` and `src/core/brand.ts`. The script cannot vouch for itself, so the refusal and the guide say to record only from reviewed code. The old rule did not cover it either.

## Open questions

None.
