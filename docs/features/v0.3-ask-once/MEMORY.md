# Feature: v0.3-ask-once

Status: in progress | Branch: fix/v0.3-ask-once (on fix/v0.3-read-1, #245)

## Goal

Two small annoyances the whole read of 0.3.0 found. Done means the owner said yes to both proposals below and the draft is in `feat/v0.3-integration`, or the part they said no to is taken out.

## Decisions (never undo without asking)

Both are **proposed** and wait for the owner. Each changes a recorded decision.

- 2026-12-30, proposed: `init`, `update` and `modules` don't ask "Continue, letting the hooks run these commands?" about the stop check's command while the user's recorded yes covers it as it stands. It is the record and the comparison the hook itself uses (`isAgreed` in `src/hooks/runtime/stop/agreement.ts`), so a changed command, `package.json` script or `.npmrc` asks again, and so does every other folder and computer. The warning under the plan stays. format-on-edit's `commands`, tools git tracks and the sandbox have no such record and ask each time. Why: the same yes was asked for at each run that writes, such as each switch of `--skills`, and a question that always comes gets a yes without being read. Changes: 2026-10-20 (review round 2) in [v0.1-m6-map](../v0.1-m6-map/MEMORY.md) for `init`, and 2026-11-15 (the brief's fourth question) in [v0.1-m7-lifecycle](../v0.1-m7-lifecycle/MEMORY.md) for `update`. Both are older than the recorded yes (2026-12-29, [v0.2-test-guard](../v0.2-test-guard/MEMORY.md)).
- 2026-12-30, proposed: `init` moves a kit-written `$schema` in an existing config to the running version, with `movedSchema`, the function `update` uses, and changes no other byte for it. A value of the user's own stays, and a line of a newer kit is refused, as in `update`. Why: `init` with a newer kit left `update --check` at exit 1, which stops a team's CI. Changes: 2026-10-10 in [v0.1-m3-init](../v0.1-m3-init/MEMORY.md), which keeps `$schema` as it is, and 2026-11-15 (the brief's second question) in [v0.1-m7-lifecycle](../v0.1-m7-lifecycle/MEMORY.md), which gives the move to `update`.

## Done

- [x] Both changes with tests, the user text in `docs/format-and-tests.md`, a changeset
- [x] From the review: of two `$schema` keys `init` and `update` move the last, the one readers use, and `init` refuses a newer kit's line before its first question

## Next step

The owner answers both questions. After a yes, "proposed" goes here and in `docs/decisions.md`, and the rows there that say otherwise (2026-10-10 on `$schema`, 2026-10-20 on the question) name the new ones.

## Gotchas / don't try again

- A test that wants the question after `--stop-check` has to take `local/stop-agreed` away first, since that flag records a yes.
