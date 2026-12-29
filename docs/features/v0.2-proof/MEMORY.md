# Feature: v0.2-proof

Status: in progress | Branch: feat/v0.2-proof

## Goal

Every agent ends a task with a short proof report, and Claude Code asks for it once when code changed and the report is missing (v0.2 M4). Done when the PR is merged after 0.1.0 is tagged and `proof.gif` is recorded.

## Decisions (never undo without asking)

- 2026-12-28: `proof` is in every preset (question G/J, a working answer the maintainer has not confirmed). Why: it is v0.2's headline, and it costs about 89 always-on tokens.
- 2026-12-28: The hook has a bundle of its own, with its logic in `src/hooks/runtime/proof/` (question J, a working answer too). Why: proof then works without feature-memory. `proofStop.answer` takes the same input as `memoryStop.answer`, so memory-stop could call it if the size budget needs that.
- 2026-12-28: The kit asks for a report and never judges it; one label at the start of a line is enough. Why: a hook cannot know what is true, and a stricter test would nag about good reports.
- 2026-12-28: The reason is one fixed sentence. Why: Claude reads a Stop hook's reason as the user's words, so a file name or message text in it could carry an instruction.
- 2026-12-29: A change set is HEAD and the names of the work files git lists, untracked ones included. It replaces the decision of 2026-12-28, which added each file's size and time. Why: a user who edited by hand between plain questions was asked on every turn, and the coordinator decided to ask at most once for the same set of changes; the hook cannot tell the user's edits from Claude's. Cost, the reason for the older decision: Claude's further work in the same files is not asked about until a commit or another file changes the set. The rule in AGENTS.md still asks for the report each time.
- 2026-12-29: The kit's own files are no work here: `.claude/`, `.agents/`, the root `.gitignore` and `.gitattributes`, and sidecars. Why: right after `init` they are uncommitted, so the first question Claude asked was blocked with "add the report". Cost: work only inside those folders, such as the user's own hook, is not asked about. `.agents/` is there for the skills PR #124 writes.
- 2026-12-28: The hook reads no file content, unlike the stop check's `changeFingerprint`. Why: the security review measured over 7 s on 10,000 changed files of 1 MB, and this hook is on in every preset.
- 2026-12-28: A report settles its change set as a nudge does, also one given while `stop_hook_active` is set. Why: a plain answer in the next turn must not be asked for proof, and the nudge itself makes Claude run commands that change files. The hook still never blocks then.
- 2026-12-28: It asks only when `stop_hook_active` is exactly `false`, unlike the shared `stopHookActive`. Why: a missing field is doubt, and doubt lets Claude stop.
- 2026-12-28: proof-stop's failure policy is `PROOF_POLICY` in its own folder, passed to `launch`. Why: every bundle holds `FAILURE_POLICY`, and one more line would put format-on-edit over its 30,000 bytes. An unlisted hook would get `ask`.
- 2026-12-28: The state file holds the bare hash, with no JSON. Why: there is one value, and nothing to parse means nothing to get wrong.

## Done

- [x] Module, block, preset membership, context check.
- [x] proof-stop, its tests, one with memory-stop on the same stop, latency samples.
- [x] `proof.tape`, architecture map, decisions, changeset; the README text is below, since PR #130 rewrites the README.
- [x] 2026-12-29: second look's S1: the first stop after `init` is silent, and the same changed files are asked about once.
- [ ] `proof.gif`, recorded by the maintainer.

## Next step

The maintainer confirms questions G and J and records the GIF: `npm run build`, then `node scripts/render-tapes.mjs --live proof`. In the same commit, replace `"internal": true` in `modules/proof/module.json` with `"demo": { "tape": "proof", "section": "Prove it works" }`. Merge only after 0.1.0 is tagged.

## Gotchas / don't try again

- The shared hook runtime is frozen: format-on-edit and stop-check are within 25 bytes of their 30,000.
- Work Claude commits before it stops leaves a clean tree, so the hook sees nothing. The README text says so.
- Git lists an untracked folder as one entry, so most edits inside it go unseen, and one that holds only docs still counts as work. So does a project that is itself an untracked folder of a larger repository, right after `init` too. `--untracked-files=all` would need a change to the frozen `git-status.ts`.
- Only the last change set is remembered, so going back to an earlier state asks again.
- `--self-test` has no sample that blocks, since a sample project is no git repository; the tests cover it.
- Claude Code's hooks reference does not say how it joins the reasons of two Stop hooks that block at once; check it live with memory-stop.

## Shared-file edits

For `README.md`, once PR #130 is on main. A section "Prove it works" after "Tests before done":

> "Done, everything works" can come from an agent that ran nothing. Every preset adds a short rule to `AGENTS.md` that asks every AI tool that reads the file to end a task by saying what changed, what was run and what you can check yourself.
>
> ```text
> What changed: src/cart/total.ts rounds each line before it sums; one new test.
> What I ran: npm test -- cart: 14 passed. npm run typecheck: no errors.
> Check it yourself: put items priced 0.10 and 0.20 in the cart; the total reads 0.30.
> ```
>
> In Claude Code a hook also asks for the report when files other than docs and the kit's own changed since your last commit and Claude's last message has none of the three labels. It asks once for each set of changed files.
>
> **archkeeper asks for proof; it does not check it.** The hook looks only for the labels, so a report can still be incomplete or wrong: run the "Check it yourself" step. It needs a git repository, and stays quiet where git is set up to run a filter from the repository's own config. It does not see work Claude committed before it stopped, most edits inside a folder git does not track yet, or further edits to files it already asked about, and it counts your own uncommitted edits too. The labels are in English, so a report in another language gets one extra nudge for each set of changes. To leave it out, use `--modules -proof`.

And a row in the preset table, after "Feature memory", with ✓ for small, medium and full: "A proof report before a task is called done".

## Open questions

- Questions G (size) and J (every preset, own bundle), above.
- Should a stop that only asks the user a question be told apart from a finished task? The hook cannot tell; its sentence lets Claude say it is not done.
