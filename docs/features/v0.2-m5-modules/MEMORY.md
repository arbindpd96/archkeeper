# Feature: v0.2 M5, `modules enable|disable` (MOD-1)

Status: in progress | Branch: feat/v0.2-modules-command (stacked on feat/v0.2-migrate, #154)

## Goal

A user turns one part of the setup on or off by its name, without running `init` again. The config and the files are those `init` gives with the same choice, and nothing the user wrote is lost.

## Decisions (never undo without asking)

- 2026-12-29: `enable` and `disable` are an `update` run with a changed module list, not an `init` run. Why: `init` never removes what it installed earlier, so it could not turn a part off. `update` already removes what is unchanged, keeps and lists what the user edited, backs up, and has the exit codes.
- 2026-12-29: The run carries the words `init --modules` takes (`+id`, `-id`), and `update` applies them to the config it reads itself. Why: a list worked out earlier would undo an edit the user makes to the config while a question waits.
- 2026-12-29: Only `enable` asks the stop check's question, through `init`'s own `stopCheckOptions`, whenever `init` would ask it. Why: turning a part off must never lead to a question about running tests.
- 2026-12-29: A module that needs another, or is needed by one, is named, and both change together after a yes that defaults to no. Without a terminal `--yes` is that yes. `--dry-run` shows the whole plan without it.
- 2026-12-29: `enable --json` and `disable --json` print update's report, with `command: "update"`. Why: it is that plan, and one format serves both. The list has a small report of its own, `command: "modules"`.

## Limits to know

- After `disable`, a file whose only content was the kit's block stays as an empty file, as after `update`. Only `disable base` does this (`AGENTS.md`, `CLAUDE.md`, `.gitignore`).
- `update --restore <path>` writes only what the config selects, so it does not bring back a file of a module that is off. `modules enable <id>` does. What the user had there is in the backup.
- After `enable`, a block or a hook goes after those already there, so its place can differ from a fresh `init`. It is the same as `init` run again on that project.
- `format-on-edit`'s recorded tools stay in the config after `disable`, as with `init`.

## Done

- `src/cli/modules.ts`, the `modules` report in the schema, the registry entry, the tape and its test.
- Table tests over 7 modules and 3 presets, for `enable` and for `disable`, each with a second run that changes nothing.
- Size: the tarball grows by 1.1 kB (246.1 to 247.2 kB), of 1.6 allowed.

## Next step

The independent review, then the merge slot after #154. The owner signs off the words `modules`, `enable` and `disable`.

## Shared-file edits (for the merge slot)

- `docs/architecture.md`, one new row: `src/cli/modules.ts`: `modules` lists the modules; `modules enable|disable <id>` hands init's module words and the stop check's answer to update's run. Exports `setupModules`.
- `docs/architecture.md`, `src/cli/update.ts`: also exports `startUpdate`, `runUpdate` and `cancelled`. `src/cli/update-run.ts`: also exports `ModuleChoice`. `src/core/report-schema.ts`: also describes the `modules --json` list.
- `README.md`: a section "Turn parts on or off" with `modules.gif`, once it is recorded. In the same commit, `src/cli/commands.ts` gets `demo: { tape: 'modules', section: 'Turn parts on or off' }` instead of `internal: true`.
- `docs/ROADMAP.md` (the manager): tick `modules enable|disable <id>` in v0.2 M5.
- `reportVersion` stays 1 here; the new `modules` report belongs to v0.2's one step to 2.
