# Feature: v0.2-proof

Status: in progress | Branch: feat/v0.2-proof

## Goal

Every agent ends a task with a short proof report, and Claude Code asks for it once when code changed and the report is missing (v0.2 M4). Done when the PR is merged after 0.1.0 is tagged and `proof.gif` is recorded.

## Decisions (never undo without asking)

- 2026-12-28: `proof` is in every preset (question G/J, a working answer the maintainer has not confirmed). Why: it is v0.2's headline, and it costs about 89 always-on tokens.
- 2026-12-28: The hook has a bundle of its own, with its logic in `src/hooks/runtime/proof/` (question J, a working answer too). Why: proof then works without feature-memory. `proofStop.answer` takes the same input as `memoryStop.answer`, so memory-stop could call it if the size budget needs that.
- 2026-12-28: The kit asks for a report and never judges it; one label at the start of a line is enough. Why: a hook cannot know what is true, and a stricter test would nag about good reports.
- 2026-12-28: The reason is one fixed sentence. Why: Claude reads a Stop hook's reason as the user's words, so a file name or message text in it could carry an instruction.
- 2026-12-28: A change set is HEAD and each work file git lists, untracked ones included, with its size and modification time, not memory-stop's names. Why: with names alone, someone who edits one file for days without a commit is asked once and never again, and a new project's untracked files would not count. Cost: each further change without a report is a new change set, the user's own edits included.
- 2026-12-28: The hook reads no file content, unlike the stop check's `changeFingerprint`. Why: the security review measured over 7 s on 10,000 changed files of 1 MB, and this hook is on in every preset.
- 2026-12-28: A report settles its change set as a nudge does, also one given while `stop_hook_active` is set. Why: a plain answer in the next turn must not be asked for proof, and the nudge itself makes Claude run commands that change files. The hook still never blocks then.
- 2026-12-28: It asks only when `stop_hook_active` is exactly `false`, unlike the shared `stopHookActive`. Why: a missing field is doubt, and doubt lets Claude stop.
- 2026-12-28: proof-stop's failure policy is `PROOF_POLICY` in its own folder, passed to `launch`. Why: every bundle holds `FAILURE_POLICY`, and one more line would put format-on-edit over its 30,000 bytes. An unlisted hook would get `ask`.
- 2026-12-28: The state file holds the bare hash, with no JSON. Why: there is one value, and nothing to parse means nothing to get wrong.

## Done

- [x] Module, block, preset membership, context check.
- [x] proof-stop, its tests, one with memory-stop on the same stop, latency samples.
- [x] README section, `proof.tape`, architecture map, decisions, changeset.
- [ ] `proof.gif`, recorded by the maintainer.

## Next step

The maintainer confirms questions G and J and records the GIF: `npm run build`, then `node scripts/render-tapes.mjs --live proof`. In the same commit, replace `"internal": true` in `modules/proof/module.json` with `"demo": { "tape": "proof", "section": "Prove it works" }`. Merge only after 0.1.0 is tagged.

## Gotchas / don't try again

- The shared hook runtime is frozen: format-on-edit and stop-check are within 25 bytes of their 30,000.
- Work Claude commits before it stops leaves a clean tree, so the hook sees nothing. The README says so.
- Git lists an untracked folder as one entry, so most edits inside it go unseen, and one that holds only docs or the kit's own files right after `init` still counts as work. `--untracked-files=all` would need a change to the frozen `git-status.ts`.
- Only the last change set is remembered, so going back to an earlier state asks again.
- `--self-test` has no sample that blocks, since a sample project is no git repository; the tests cover it.
- Claude Code's hooks reference does not say how it joins the reasons of two Stop hooks that block at once; check it live with memory-stop.

## Open questions

- Questions G (size) and J (every preset, own bundle), above.
- Should a stop that only asks the user a question be told apart from a finished task? The hook cannot tell; its sentence lets Claude say it is not done.
