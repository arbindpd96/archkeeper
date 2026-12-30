# Feature: v0.2-proof

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-proof

## Goal

Every agent ends a task with a short proof report, and Claude Code asks for it once when code changed and the report is missing (v0.2 M4). Done when the PR is merged after 0.1.0 is tagged and `proof.gif` is recorded.

## Decisions (never undo without asking)

- 2026-12-28: `proof` is in every preset (question J, signed off by the owner on 2026-12-30). Why: it is v0.2's headline, and it costs about 89 always-on tokens.
- 2026-12-28: The hook has a bundle of its own, with its logic in `src/hooks/runtime/proof/` (question J, signed off by the owner on 2026-12-30). Why: proof then works without feature-memory. `proofStop.answer` takes the same input as `memoryStop.answer`, so memory-stop could call it if the size budget needs that.
- 2026-12-28: The kit asks for a report and never judges it; one label at the start of a line is enough. Why: a hook cannot know what is true, and a stricter test would nag about good reports.
- 2026-12-28: The reason is one fixed sentence. Why: Claude reads a Stop hook's reason as the user's words, so a file name or message text in it could carry an instruction.
- 2026-12-29: A change set is HEAD and the names of the work files git lists, untracked ones included. It replaces the decision of 2026-12-28, which added each file's size and time. Why: a user who edited by hand between plain questions was asked on every turn, and the coordinator decided to ask at most once for the same set of changes; the hook cannot tell the user's edits from Claude's. Cost, the reason for the older decision: Claude's further work in the same files is not asked about until a commit or another file changes the set. The rule in AGENTS.md still asks for the report each time.
- 2026-12-29: The kit's own files are no work here: `.claude/`, `.agents/`, the root `.gitignore` and `.gitattributes`, and sidecars. Why: right after `init` they are uncommitted, so the first question Claude asked was blocked with "add the report". Cost: work only inside those folders, such as the user's own hook, is not asked about. `.agents/` is there for the skills PR #124 writes.
- 2026-12-28: The hook reads no file content, unlike the stop check's `changeFingerprint`. Why: the security review measured over 7 s on 10,000 changed files of 1 MB, and this hook is on in every preset.
- 2026-12-28: A report settles its change set as a nudge does, also one given while `stop_hook_active` is set. Why: a plain answer in the next turn must not be asked for proof, and the nudge itself makes Claude run commands that change files. The hook still never blocks then.
- 2026-12-28: It asks only when `stop_hook_active` is exactly `false`, unlike the shared `stopHookActive`. Why: a missing field is doubt, and doubt lets Claude stop.
- 2026-12-28: proof-stop's failure policy is `PROOF_POLICY` in its own folder, passed to `launch`. Why: every bundle holds `FAILURE_POLICY`, and one more line would put format-on-edit over its 30,000 bytes. An unlisted hook would get `ask`.
- 2026-12-28: The state file holds the bare hash, with no JSON. Why: there is one value, and nothing to parse means nothing to get wrong.
- 2026-12-30: While the repository has no commit, the hook stays silent and records nothing (the owner). Why: every file is new then, so the hook cannot tell what this turn changed.
- 2026-12-30 (read of v0.2 as a whole): When the stop check's tests fail, it clears what proof-stop and memory-stop recorded, and its reason asks for the report again. Why: all three answer the same stop, so a report that said "all passed" was the last one asked for. They still never block while a Stop hook keeps Claude working (ADR-0015), so without a new report they ask at the first stop of the next turn.
- 2026-12-30 (read of v0.2 as a whole): Untracked files that appear while the stop check runs join the change set proof-stop settled, unless a tracked file joined the changes meanwhile. Why: a `coverage/` folder made it ask in a turn without an edit, and an edit to a tracked file during the run is real work (review of #233). Cost: a new file the user adds during the run is not asked about, and tests that change a tracked file still lead to one question.

## Done

- [x] Module, block, preset membership, context check.
- [x] proof-stop, its tests, one with memory-stop on the same stop, latency samples.
- [x] `proof.tape`, architecture map, decisions, changeset, README and `docs/proof.md`.
- [x] 2026-12-29: second look's S1: the first stop after `init` is silent, and the same changed files are asked about once.
- [ ] `proof.gif`, recorded by the maintainer.

## Next step

The maintainer confirms questions G and J and records the GIF: `npm run build`, then `node scripts/render-tapes.mjs --live proof`. In the same commit, show it in the README under "What you get" and replace `"internal": true` in `modules/proof/module.json` with `"demo": { "tape": "proof", "section": "What you get" }`: `npm run demos` looks for the GIF under that README heading, not in `docs/proof.md`. Merge only after 0.1.0 is tagged.

## Gotchas / don't try again

- The shared hook runtime is frozen: format-on-edit and stop-check are within 25 bytes of their 30,000.
- Work Claude commits before it stops leaves a clean tree, so the hook sees nothing. `docs/proof.md` says so.
- Git lists an untracked folder as one entry, so most edits inside it go unseen, and one that holds only docs still counts as work. So does a project that is itself an untracked folder of a larger repository, right after `init` too. `--untracked-files=all` would need a change to the frozen `git-status.ts`.
- Only the last change set is remembered, so going back to an earlier state asks again.
- `--self-test` has no sample that blocks, since a sample project is no git repository; the tests cover it.
- Claude Code's hooks reference does not say how it joins the reasons of two Stop hooks that block at once; check it live with memory-stop.

## Shared-file edits

None left: since 2026-12-29 the text is `docs/proof.md`, and `README.md` has a row in "What you get" and one in the preset table.

## Open questions

- Answered 2026-12-30 (the owner): while the repository has no commit, the hook stays silent and records nothing. Built in #195.
- Should a stop that only asks the user a question be told apart from a finished task? The hook cannot tell; its sentence lets Claude say it is not done.
