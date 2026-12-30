# Feature: v0.2, three faults a newcomer met

Status: in progress | Branch: fix/v0.2-newcomer-code

## Goal

Points 4, 7 and 8 of the newcomer's test of 0.2.0: `update` says which modules are new, `modules enable` says when a module stays off, and `doctor` gives one warning for all hooks of another version.

## Decisions (never undo without asking)

- 2026-12-30: "New" is what the running kit turns on and the lock does not name, only when the kit version changes. Why: the lock records the modules that were on, not all that existed. So a module that existed before and only now fits the project, such as `format-on-edit` after Prettier was added, is listed too: the heading says "New with this update", which is true for both.
- 2026-12-30: `modules enable` keeps the id in `modules.add` when the module stays off. Why: the user asked for it, the first update after the project has what it needs turns it on, and the last line says so and how to take it back.
- 2026-12-30: The hooks that differ only by version share one INS-08 warning at the hook folder, with their names under "Why". A hook that is not as the lock says stays an error of its own. Why: seven equal warnings read like tampering, and one real change must not drown among them.

## Done

- [x] The three points, each with a test in `test/module-news.test.ts` or `test/doctor-hook-checks.test.ts`

## Next step

The review of the draft PR, then the merge into `feat/v0.2-integration`.

## Gotchas / don't try again

- While two builds carry the same version, `update` lists nothing as new and `doctor` calls every other hook an error. Bump the version before trying an upgrade.

## Open questions

- None.
