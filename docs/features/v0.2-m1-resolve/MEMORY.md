# Feature: v0.2 M1, the resolve skill (MERGE-2)

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-resolve, stacked on feat/v0.2-merge-update (#140)

## Goal

`/resolve` helps the user settle the conflicts `update` leaves, marked in a file or in a `.rej` file, without losing a line of theirs unseen.

## Decisions (never undo without asking)

- 2026-12-29: A module of its own, `modules/resolve/`, in all three presets. Why: `update` can leave a conflict in each of them, and a user can leave the skill out like any module.
- 2026-12-29: Only the user can start it (`disable-model-invocation: true`). Why: it writes files, and its description then costs no always-on token.
- 2026-12-29: No `allowed-tools`. Why: the skill reads text that others wrote, so it gets no more permission than the session has.
- 2026-12-29: The skill finds conflicts by `update`'s own labels, not by any `<<<<<<<`. Why: a git merge conflict is not the kit's to settle.
- 2026-12-29: It keeps out of the whole state folder, not only `base/`, the lock and the backups. Why: one rule is shorter and easier to test, and nothing in that folder is needed.
- 2026-12-29: Where the two sides contradict each other, the proposal keeps the user's lines. Why: their edit was on purpose.
- 2026-12-29: Sidecars are not handled. Why: the task names conflicts and `.rej` files; `update` already says what to do with a sidecar.
- 2026-12-29: `update`'s advice on a conflict names `/resolve`, in its heading, only where the lock says the kit wrote the skill (decided by the manager; confirmed by the owner on 2026-12-30: when the resolve module is on, `update`'s conflict advice names `/resolve`). Why: a deleted skill or the user's own `/resolve` must not be advised, and a line of its own does not fit the frame of `update-merge.tape`.
- 2026-12-29: The skill takes only Markdown files, `.gitignore` and `.gitattributes`, and no `.rej` whose file is gone or a link. Why: a planted `.env.rej` would otherwise send it to a private file (security review of #155). It proves nothing about who wrote a file; the user's yes is the guard there.
- 2026-12-29: An incomplete conflict is shown, never guessed, and the kit's dropped changes are listed too. Why: a missing end marker could swallow the user's lines, and `update` does not offer a dropped change again.

## Done

- [x] The skill, its static rules, a hostile sample inside a real conflict, golden trees
- [x] `resolve.tape`, marked live, not recorded

## Next step

The review's findings are fixed (2026-12-29). Before the release, one live run in a throwaway project with a hostile line, a file with two conflicts and an unclosed marker. After #140 merges, make the shared-file edits below in the merge slot; the maintainer records `resolve.gif`.

## Gotchas / don't try again

- The search is anchored to the start of a line, so it does not find the skill's own text, which names the markers.
- The tests hold the skill's text, not what a model does with it. Nobody has run it in a live session yet.
- `resolve.tape` was never played. Three texts may need a change when recording: Claude Code's prompt, its question before an edit, and the word `commit` it waits for at the end.
- A project whose `.claude` links outside the project and that left out every module writing there must also leave out `resolve`, or `update` to this version refuses. Any new module with a skill does this.

## Open questions

- For later: should `/resolve` also go to `.agents/skills/`, for Codex and Gemini CLI? Decided by the manager on 2026-12-29: not now, and `docs/other-agents.md` names the exception. Why: it writes and deletes files, and whether those two let only the user start a skill is not known (`docs/research/other-agents.md`, open question 1).

## Shared-file edits

For `docs/architecture.md`, in the paragraph on modules: `resolve` (v0.2 M1) writes the user-only `/resolve` skill in every preset and stays `internal` until `resolve.gif` is recorded.

For `README.md`: add `/resolve` to the tree of skills, and to "Update and uninstall": "Run `/resolve` in Claude Code to settle the conflicts: it explains both sides, proposes one result, lists each line of yours it would leave out, and writes only after your yes." Show `resolve.gif` there once it is recorded, and replace `"internal": true` in the manifest with `"demo": { "tape": "resolve", "section": "Update and uninstall" }`.

For `docs/ROADMAP.md` (the manager's): v0.2 M1, "resolve skill for guided conflict resolution", can be ticked once this merges.
