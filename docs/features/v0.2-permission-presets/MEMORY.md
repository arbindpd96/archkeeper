# Feature: v0.2 M5, the permission presets strict and normal (PERM-1)

Status: in progress | Branch: feat/v0.2-permission-presets

## Goal

Build steps B3, B2 and B1 of ADR-0023: a project can choose `strict`, which asks before the common push, publish and release commands and refuses a call when a guard cannot run. `normal`, the default, changes nothing.

## Decisions (never undo without asking)

- 2026-12-30: Only `strict` puts `onFailure: "block"` on the guards (the owner). Why: a teammate without Node.js could otherwise run and edit nothing the moment they pull.
- 2026-12-30: The `permissions` manifest names the guards in `failClosed`, and the schema accepts only the two guard scripts there. Why: the preset decides, not the safety module, and every other hook must keep letting work go on (ADR-0015).
- 2026-12-30: `preset` takes only its listed values, and `relaxed` is refused with "comes later". Why: a misspelled `strict` would otherwise mean `normal` without a word, and relaxed waits for the owner's live tests.
- 2026-12-30: The module is in every preset and requires only `base`. Why: `normal` writes nothing, and requiring `safety` would add a message in projects that leave safety out.
- 2026-12-30: `doctor` warns about a Claude Code older than 2.1.295 in a strict project. It becomes an error if T8 shows that an older one ignores the key.

## Done

- [x] B3, B2 and B1 with their hostile twins as tests

## Next step

An independent review. Then live test T8, which the promise of `strict` waits for, and the shared-file edits in the PR text.

## Gotchas / don't try again

- `vitest run -u <file>` takes the first file name as the value of `-u` and skips that file. Put `-u` at the end.
- `init` removes nothing, so after `init --permissions normal` the strict rules stay until `update`.

## Open questions

- After T8: do `doctor`'s words for a missing `node` and a failing hook change in a strict project? They say that Claude Code goes on without the hook.
