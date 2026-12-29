# Feature: v0.3-onramp

Status: in progress | Branch: feat/v0.3-onramp

## Goal

v0.3 milestone M7, the contributor on-ramp (package LAUNCH-3), and #78. Done means a new person can land a small change in 15 minutes, twelve ready issues wait for them, and a contributor's commit no longer blocks a live recording for good.

## Decisions (never undo without asking)

- 2026-12-29 (#78): `render-tapes --live` asks whether the maintainer reviewed the content, no longer who committed it. It hashes the tape, `_settings.tape` and the example project as they are on disk, ignored files too, since the recording copies those.
- 2026-12-29 (#78): the review is kept in the clone's `.git` folder, not in a committed file as the issue suggests. Why: a pull request could change a committed file together with the tape and so approve itself. The price is a new review in each clone.
- 2026-12-29 (#78): a refusal prints a hash, and `--reviewed <hash>` records only if the files still have it. Why: what is approved is what was listed, also if a pull came in between.
- 2026-12-29 (#78): a link among these files is refused. Why: what it points at could change without the hash changing.
- 2026-12-29: the first contribution runs the kit on a copy of an example, not with `--dry-run`, which prints about 310 kB of diffs there.

## Done

- [x] `scripts/reviewed-tapes.mjs` and its tests; `docs/testing/live-recording.md`, the setup for recording.
- [x] CONTRIBUTING: "Your first contribution, in 15 minutes", tried in a new clone on macOS, with a real fix and its test committed. Fork, push and pull request were not tried. 146 lines became 144.
- [x] Issue template `module_request.yml`.
- [x] Twelve issue drafts, handed to the manager outside the repository.

## Next step

An independent review, then the merge for v0.3. The maintainer turns on Discussions, and the manager posts the issues.

## Shared-file edits

For the merge slot's last commit:

- `docs/architecture.md`: a row for `scripts/reviewed-tapes.mjs`: `requireReviewed`: refuses a live tape until the maintainer has reviewed the tape, the settings and its example project as they are; the record is in `.git`.
- `docs/ROADMAP.md`: tick the contributor on-ramp in v0.3 M7 once the issues are posted and Discussions is on.
- `CONTRIBUTING.md`: link `docs/packs.md`, which comes with #158.
- `docs/features/runway-r2/MEMORY.md` records the old author rule (2026-10-09); this file replaces it.

## Gotchas / don't try again

- `git rev-parse HEAD:<folder>`, the hash the issue names, misses changes that are not committed and files that git ignores. Both reach the recording.
- The review does not cover the kit's own build in `dist/`, which the tape runs. The old rule did not either.

## Open questions

- For the owner: is a review kept in each clone right, or a committed file after all? Recommended: in the clone.
