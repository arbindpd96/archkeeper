# Feature: v0.2 M5, `modules enable|disable` (MOD-1)

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-modules-command (stacked on feat/v0.2-migrate, #154)

## Goal

A user turns one part of the setup on or off by its name, without running `init` again. The config and the files are those `init` gives with the same choice, and nothing the user wrote is lost.

## Decisions (never undo without asking)

- 2026-12-29: `enable` and `disable` are an `update` run with a changed module list, not an `init` run. Why: `init` never removes what it installed earlier, so it could not turn a part off. `update` already removes what is unchanged, keeps and lists what the user edited, backs up, and has the exit codes.
- 2026-12-29: The run carries the words `init --modules` takes (`+id`, `-id`), and `update` applies them to the config it reads itself. Why: a list worked out earlier would undo an edit the user makes to the config while a question waits.
- 2026-12-29: Only `enable` asks the stop check's question, through `init`'s own `stopCheckOptions`, whenever `init` would ask it. Why: turning a part off must never lead to a question about running tests.
- 2026-12-29: When `enable` needs a module that is left out, it names it, and both go on after a yes that defaults to no. Without a terminal `--yes` is that yes. `--dry-run` shows the whole plan without it.
- 2026-12-29 (review of #166): `disable base` is refused and names `uninstall`. Why: it turned off every module, so it was an uninstall that left things behind, and `enable base` brought back only base. Nothing else is needed by another module; a test holds that, since `disable` no longer asks about dependent modules.
- 2026-12-29 (integration of v0.2): one more module is needed by another: `first-task`, which only `init --guided` adds, needs `feature-memory`. `disable feature-memory` is then refused by the resolver, which names `first-task`, and nothing is written; once `first-task` is off it works. A test holds both.
- 2026-12-29 (integration of v0.2): `enable stop-check` on a terminal asks once, and the yes to its plan is the agreement to the command that #145 records. A scripted run records none.
- 2026-12-29 (review of #166): What the user once deleted stays out on `enable`, with one plan line per file that names `update --restore`. Why: respecting the deletion is right, but not in silence, as the user has just asked for the module.
- 2026-12-29 (review of #166): `update --restore` names the module to turn on when a path belongs to one that is off. It does not when a missing tool leaves the module out, since `enable` would not help there.
- 2026-12-29 (review of #166): A whole file that goes has the label `removes` in the plans of `init`, `update` and `modules`. In the JSON report its group is still `modify`.
- 2026-12-29: `enable --json` and `disable --json` print update's report, with `command: "update"`. Why: it is that plan, and one format serves both. The list has a small report of its own, `command: "modules"`.

## Limits to know

- A kit file in which only the line ends changed counts as unchanged: `disable` removes it, and `enable` writes it with LF. The backup has the original.
- With a newer kit, both bring its other updates along, as they are update's plan. The README says so.
- `update --restore <path>` writes only what the config selects, so it does not bring back a file of a module that is off. `modules enable <id>` does. What the user had there is in the backup.
- After `enable`, a block or a hook goes after those already there, so its place can differ from a fresh `init`. It is the same as `init` run again on that project.
- `format-on-edit`'s recorded tools stay in the config after `disable`, as with `init`.

## Done

- `src/cli/modules.ts`, the `modules` report in the schema, the registry entry, the tape and its test.
- Table tests over 3 presets, with 7 modules for `enable` and the 6 besides base for `disable`, each with a second run that changes nothing.
- Points 1 to 5 of the review of #166, and the README sentence.
- Size before the review's fixes: the tarball grew by 1.1 kB (246.1 to 247.2 kB), of 1.6 allowed. Not measured again since.

## Next step

Read the tarball size in CI (at most 1.6 kB more than #154), then the merge slot after #154. The owner signs off the words `modules`, `enable` and `disable`.

## Shared-file edits (for the merge slot)

- `docs/architecture.md`, one new row: `src/cli/modules.ts`: `modules` lists the modules; `modules enable|disable <id>` hands init's module words and the stop check's answer to update's run. Exports `setupModules`.
- `docs/architecture.md`, `src/cli/update.ts`: also exports `startUpdate`, `runUpdate` and `cancelled`. `src/cli/update-run.ts`: also exports `ModuleChoice`. `src/core/report-schema.ts`: also describes the `modules --json` list.
- `README.md`: a paragraph under "Update and uninstall" is in this branch, as the manager asked. It moves to a section "Turn parts on or off" with `modules.gif`, once that is recorded. In the same commit, `src/cli/commands.ts` gets `demo: { tape: 'modules', section: 'Turn parts on or off' }` instead of `internal: true`.
- `docs/ROADMAP.md` (the manager): tick `modules enable|disable <id>` in v0.2 M5.
- `reportVersion`: the new `modules` report belongs to v0.2's one step to 2, and takes the shared constant since the integration.
