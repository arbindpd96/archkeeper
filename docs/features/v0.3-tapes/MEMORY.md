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
- 2026-12-30: The branch holds #214 at 6a51870e, and with it #202 and #217. Why: `hardcoded.tape` needs the `design-system` module and its hook.
- 2026-12-30: `hardcoded.tape` sets the project up without `feature-memory`. Why: its rule has Claude ask which feature the session is for, and the recording would wait on that.

## Done

- [x] `design-tokens.tape`, its example and its test
- [x] `agents.tape`, not recorded yet
- [x] `team-settings.tape` and its test
- [x] Both GIFs CI rendered, looked at: 14.8 s and 16.9 s, nothing cut off. A longer token name now makes the error line of `design-tokens` wrap at a space.
- [x] `hardcoded.tape`, not recorded yet. With #214 in, `test/live-tapes.test.ts` holds init's screen to the frame, and the hook that init installs names `color.brand`.

## Next step

Merge #210's last head once the manager names it. It also settles this branch's conflicts with the base, in `src/cli/init.ts` and `src/cli/init-run.ts`. Then renew the two `.small.offer` golden trees if they differ, and check `team-settings.tape` again. Look at the `design-tokens` GIF that CI renders.

## Open questions

- Nobody has run `agents.tape` or `hardcoded.tape` in a signed-in Claude Code: whether each ends within 30 s, and whether the waits match.
