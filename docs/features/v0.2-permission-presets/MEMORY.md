# Feature: v0.2 M5, the permission presets strict, normal and relaxed (PERM-1)

Status: strict and normal merged into v0.2 (#168), relaxed reviewed and waiting to merge | Branch: feat/permissions-relaxed

## Goal

Build steps B3, B2, B1 and B6 of ADR-0023: a project can choose `strict`, which asks before the common push, publish and release commands and has Claude Code refuse a call when a guard cannot run, or `relaxed`, which lets the check commands a person confirmed run without asking. `normal`, the default, changes nothing.

## Decisions (never undo without asking)

- 2026-12-30: Only `strict` puts `onFailure: "block"` on the guards (the owner). Why: a teammate without Node.js could otherwise run and edit nothing the moment they pull.
- 2026-12-30: The `permissions` manifest names the guards in `failClosed`, and the schema accepts only the two guard scripts there. Why: the preset decides, not the safety module, and every other hook must keep letting work go on (ADR-0015).
- 2026-12-30: `preset` takes only its listed values. Why: a misspelled `strict` would otherwise mean `normal` without a word.
- 2026-12-30: The module is in every preset and requires only `base`. Why: `normal` writes nothing, and requiring `safety` would add a message in projects that leave safety out.
- 2026-12-30: `doctor` warns about a Claude Code older than 2.1.295 in a strict project. It becomes an error if a run shows that an older one ignores the key.
- 2026-12-30: The `autoMode` text promises nothing about `git push`. Why: Claude Code's built-in `allow` entry for pushes to the session's own repository stays in force with `"$defaults"`, and `allow` overrides `soft_deny`. Nobody has tried it live: if a `git -C . push` in auto mode is held back with the snippet, the stronger words may return. Not `hard_deny`, which also refuses what the person clearly asks for.
- 2027-01-01: Relaxed's rules come from `options.safety.checkCommands`, which guard-bash reads too, and may hold only the commands detection can build, a fixed list. Why: no text of a project can then reach a rule, and one record cannot differ from the other.
- 2027-01-01: No rule for a command behind Bun, Deno, `uv run` or `poetry run`. Why: limit 3 names interpreters and wrappers, and guard-bash reads `uv run pytest` as `pytest`, so it would not ask in another folder.
- 2027-01-01: No rule without guard-bash, and a run that would write a new one needs a yes on a terminal or `init --permissions relaxed`; `update --yes` stops. Why: limits 6 to 8.
- 2027-01-01: `init --permissions relaxed` records what it detects now, in place of the old list, and init removes a rule whose command is no longer recorded at once. Why: guard-bash watches only the recorded commands, so a rule left behind would hold in every folder.
- 2027-01-01: A rule stays when its script is gone from `package.json`. Why: a script that comes back is the same risk as one that changes. Yarn may run a package's program of that name until then, so `update` and `doctor` name the command.
- 2027-01-01: No new rule in a shell that an agent started (`CLAUDECODE`), by the flag or on a terminal, and none while the settings do not run guard-bash as the kit registers it. Why: the yes is a person's, as for `fix` (ADR-0019), and limits 7 and 8 need the guard.
- 2027-01-01: init, update, modules and guard-bash refuse a folder in `checkFolders` outside the project or under `node_modules`, and every run names the others. Why: nothing records which folder is new, so no run can ask about only that one; the lock would need a new field.

## Done

- [x] B3, B2 and B1 with their hostile twins as tests
- [x] The `autoMode` text, printed by the run that turns strict on and never written, and `permissions.tape`
- [x] The review's findings: words that promise nothing before T8, warnings when strict is turned on, half left or ignored, and stricter `failClosed` conditions
- [x] Live tests T1, T3, T4, T7, T8 and T9 held for the maintainer on 2027-01-01 (Claude Code 2.1.358, macOS), so the texts say that strict refuses
- [x] B6, relaxed, with its hostile twins as tests
- [x] The points of its security review

## Next step

Merge relaxed's pull request after 2027-01-08, once the maintainer has said yes to one more sentence for ADR-0023, limit 7, about folders written into `checkFolders` by hand.

## Gotchas / don't try again

- `vitest run -u <file>` takes the first file name as the value of `-u` and skips that file. Put `-u` at the end.
- `init` keeps the ask rules after `init --permissions normal` until `update`, while `onFailure` and relaxed's allow rules go at once. Init says so.

## Open questions

- Does a Claude Code from 2.1.277 to 2.1.294 ignore only the unknown key `onFailure`, or drop the hook entry or the whole settings file? In the last case the deny rules go too, and the warning of `doctor` must be an error with other words.
