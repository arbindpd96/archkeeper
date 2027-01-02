# Feature: v0.3-ask-once

Status: done | Branch: fix/v0.3-ask-once (#247)

## Goal

Two small annoyances the whole read of 0.3.0 found. Done means the owner said yes to both proposals below and the draft is in `feat/v0.3-integration`, or the part they said no to is taken out.

## Decisions (never undo without asking)

The owner said yes to both on 2026-12-31. Each changes a recorded decision.

- 2026-12-31: `init`, `update` and `modules` don't ask "Continue, letting the hooks run these commands?" about the stop check's command while the user's recorded yes covers it as it stands. It is the record and the comparison the hook itself uses (`isAgreed` in `src/hooks/runtime/stop/agreement.ts`), so a changed command, `package.json` script or `.npmrc` asks again, and so does every other folder and computer. The warning under the plan stays. format-on-edit's `commands`, tools git tracks and the sandbox have no such record and ask each time. Why: the same yes was asked for at each run that writes, such as each switch of `--skills`, and a question that always comes gets a yes without being read. Changes: 2026-10-20 (review round 2) in [v0.1-m6-map](../v0.1-m6-map/MEMORY.md) for `init`, and 2026-11-15 (the brief's fourth question) in [v0.1-m7-lifecycle](../v0.1-m7-lifecycle/MEMORY.md) for `update`. Both are older than the recorded yes (2026-12-29, [v0.2-test-guard](../v0.2-test-guard/MEMORY.md)).
- 2026-12-31: `init` moves a kit-written `$schema` in an existing config to the running version, with `movedSchema`, the function `update` uses, and changes no other byte for it. A value of the user's own stays, and a line of a newer kit is refused, as in `update`. Why: `init` with a newer kit left `update --check` at exit 1, which stops a team's CI. Changes: 2026-10-10 in [v0.1-m3-init](../v0.1-m3-init/MEMORY.md), which keeps `$schema` as it is, and 2026-11-15 (the brief's second question) in [v0.1-m7-lifecycle](../v0.1-m7-lifecycle/MEMORY.md), which gives the move to `update`.
- 2027-01-02 (v0.4, new screens; approved by the maintainer's manager agent, reported to the maintainer): on a terminal a yes to the plan is no longer a yes to the stop check's command. Only a yes to a question that shows the command and its script in full counts, or `--stop-check`. Why: the new plan names neither, so nobody would know what they agreed to. A script that changes after its question is asked about again. Changes: the "yes to its plan" of 2026-12-29 in [v0.2-m5-modules](../v0.2-m5-modules/MEMORY.md). The question now reads "Let it run without asking?".

## Done

- [x] Both changes with tests, the user text in `docs/format-and-tests.md`, a changeset
- [x] From the review: of two `$schema` keys `init` and `update` move the last, the one readers use, and `init` refuses a newer kit's line before its first question

## Next step

None. Both changes come with 0.3.0.

## Gotchas / don't try again

- A test that wants the question after `--stop-check` has to take `local/stop-agreed` away first, since that flag records a yes.
