# Feature: v0.3-tapes

Status: in progress | Branch: docs/v0.3-tapes

## Goal

The four tapes the v0.3 demos table still wants: `agents` and `hardcoded` (live), `design-tokens` and `team-settings` (CI). Done when CI has rendered the CI tapes and the maintainer has a line to paste for each live one.

## Decisions (never undo without asking)

- 2026-12-30: The branch holds #202, merged in. Why: CI renders `design-tokens.tape` against the packed CLI, which needs the `tokens` command.
- 2026-12-30: `design-tokens.tape` has its own small example, `examples/design-app`. Why: a token file in `ts-app` would change what other tapes and tests see.
- 2026-12-30: The import in the tape runs with `--yes`. Why: a prompt's keypress can stall the CI renderer (`docs/mistakes.md`, 2026-10-10).
- 2026-12-30: The branch holds #210 (PLUG-3) too, for the same reason as #202.
- 2026-12-30: `team-settings.tape` does not show init's question; `--offer-plugin` answers it. Why: the CI renderer stalled twice after a keypress, and a stalled tape would fail every PR that renders.
- 2026-12-30: It shows only init's first two steps, through `grep` and `fold`. Why: the whole output takes 25 rows, and the frame holds 23.
- 2026-12-30: `agents.tape` starts the session as the reviewer (`claude --agent`). Why: a second agent under a normal session adds turns, and a live GIF may run only 30 s.

## Done

- [x] `design-tokens.tape`, its example and its test
- [x] `agents.tape`, not recorded yet
- [x] `team-settings.tape` and its test

## Next step

Look at both GIFs CI renders. Then `hardcoded.tape`, once DES-4 is there.

## Open questions

- Nobody has run `agents.tape` in a signed-in Claude Code: whether it ends within 30 s, and whether both waits match.
