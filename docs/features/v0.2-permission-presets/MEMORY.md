# Feature: v0.2 M5, the permission presets strict and normal (PERM-1)

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-permission-presets

## Goal

Build steps B3, B2 and B1 of ADR-0023: a project can choose `strict`, which asks before the common push, publish and release commands and asks Claude Code to refuse a call when a guard cannot run (live test T8 has not confirmed that yet). `normal`, the default, changes nothing.

## Decisions (never undo without asking)

- 2026-12-30: Only `strict` puts `onFailure: "block"` on the guards (the owner). Why: a teammate without Node.js could otherwise run and edit nothing the moment they pull.
- 2026-12-30: The `permissions` manifest names the guards in `failClosed`, and the schema accepts only the two guard scripts there. Why: the preset decides, not the safety module, and every other hook must keep letting work go on (ADR-0015).
- 2026-12-30: `preset` takes only its listed values, and `relaxed` is refused with "comes later". Why: a misspelled `strict` would otherwise mean `normal` without a word, and relaxed waits for the owner's live tests.
- 2026-12-30: The module is in every preset and requires only `base`. Why: `normal` writes nothing, and requiring `safety` would add a message in projects that leave safety out.
- 2026-12-30: `doctor` warns about a Claude Code older than 2.1.295 in a strict project. It becomes an error if T8 shows that an older one ignores the key.
- 2026-12-30: The `autoMode` text promises nothing about `git push`. Why: Claude Code's built-in `allow` entry for pushes to the session's own repository stays in force with `"$defaults"`, and `allow` overrides `soft_deny`. Nobody has tried it live: if a `git -C . push` in auto mode is held back with the snippet, the stronger words may return. Not `hard_deny`, which also refuses what the person clearly asks for.

## Done

- [x] B3, B2 and B1 with their hostile twins as tests
- [x] The `autoMode` text, printed by the run that turns strict on and never written, and `permissions.tape`
- [x] The review's findings: words that promise nothing before T8, warnings when strict is turned on, half left or ignored, and stricter `failClosed` conditions

## Next step

None here. Live test T8, which the promise of `strict` waits for, and the preset `relaxed` wait for the maintainer's run of `npm run live-permissions` ([its memory](../v0.2-live-permissions/MEMORY.md)).

## Gotchas / don't try again

- `vitest run -u <file>` takes the first file name as the value of `-u` and skips that file. Put `-u` at the end.
- `init` removes nothing, so after `init --permissions normal` the ask rules stay until `update`, while `onFailure` goes at once. Init says so.

## Open questions

- T8: does a Claude Code from 2.1.277 to 2.1.294 ignore only the unknown key, or drop the hook entry or the whole settings file? In the last case the deny rules go too, and the warning of `doctor` must be an error with other words.
- After T8: can `doctor` and the changeset say "refuses" instead of "may refuse"?
