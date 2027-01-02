# Feature: v0.2 M1, config and lock migration chain (MERGE-3)

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-migrate (stacked on feat/v0.2-merge-update, #140)

## Goal

A project set up by 0.1.0 opens with any later kit. An older `.archkeeper/config.json` or `lock.json` is taken to the current format one version at a time, inside `update`'s normal plan, and nothing the user wrote is lost.

## Decisions (never undo without asking)

- 2026-12-29: No version step ships with this. Why: no v0.2 draft open today changes the shape of either file. #122, #124, #126, #141, #145, #148 and #151 don't touch the two schemas, and #149 only rewords a description. The first step comes with the first package that adds a field: PLUG-2 (`--skills`) or PERM-1 (the confirmed commands), since ADR-0014 gives every schema change a new version.
- 2026-12-29: A step is text to text and edits in place. Why: parsing and printing again would lose the user's layout, number spelling and byte-order mark.
- 2026-12-29: `CONFIG_VERSION` and `LOCKFILE_VERSION` count the steps. Why: a version cannot go up without its step, and a step cannot be added without the version.
- 2026-12-29: The chain sets the version, never a step. Why: a step cannot forget it.
- 2026-12-29: Reading migrates in memory; only a plan that is applied writes. Why: `doctor`, `--check`, `--dry-run` and `uninstall` then understand an old file without changing it.
- 2026-12-29: The schema checks the file after the steps, not before. Why: only the current schema is in the package. So a step must take any JSON object.
- 2026-12-29: `Lock.lockfileVersion` holds the version on disk, and `serializeLock` always writes the current one. Why: `doctor` can tell that a lock is due without another field.
- 2026-12-29: `test/fixtures/formats/` is exempt from the brand check and from Prettier. Why: it holds what released kits wrote, byte for byte.

- 2026-12-29 (review of #154): While a step is due, a file with a key written twice in one object is refused. Why: a step edits the first of the two, every reader uses the last, so a setting would change silently.
- 2026-12-29 (review of #154): The hint on a wrong version names no version. Why: a user who sets the newest one by hand skips every step.
- 2026-12-29 (review of #154): The plan names each file whose format moves, and never prints the lock's diff. Why: the diff is long and only for the kit, but the user has to know that an older kit refuses the project afterwards.
- 2026-12-29: `nextConfig` edits the config in place instead of printing it anew. Why: recording the format tools turned `1E+400` into `null` and rounded long numbers.

## To add a step

1. Append it to `CONFIG_STEPS` or `LOCK_STEPS` in `src/core/migrate/steps.ts`, change the schema, and run `npm run schema`.
2. Add what the last release wrote under `test/fixtures/formats/<release>/`. A test fails while a version has no such file.
3. If a hook reads the changed field, remember that a hook script the user edited keeps its old code after the update.
4. Leave a file that already has the new shape alone: one without `version` counts as version 1. Where both the old and the new key are there, a rename would write the new one twice, so the step has to choose.
5. Compare the fixtures with what the tagged 0.1.0 writes: they come from a build of b09c056c. It ran on a copy of `examples/ts-app` with `init --yes --preset <setup>`. For `full-edited`, the project had a why skill of its own. It was set up with `--stop-check --with superpowers`, and then updated with `update --yes` after the adr skill was deleted.

## Limits to know

- `update --restore` refuses the config and the lock, so after a migration the way back is git, or the compressed copies in the backup. The release notes of the first step must say so.
- `--dry-run` shows the config's diff, but not the lock's: update never showed the lock there.
- `update --restore <path>` writes the lock in the current format, and leaves the config as it is.
- `init` on a project that is set up migrates too, since it writes the same plan.

## Done

- The chain, its use in `config.ts`, `lock.ts` and `init-config.ts`, and doctor's words in INS-04.
- Fixtures from a real build of b09c056c, for each preset and for a full setup with edits.
- Tests: a table from every version to the current one, a property test of 1,000 random files compared byte for byte, and `update`, `doctor`, `init` and `uninstall` on old files with stand-in steps.

## Next step

The independent review, then the merge slot after #140.

## Shared-file edits (for the merge slot)

- `docs/architecture.md`, two new rows:
  - `src/core/migrate/chain.ts`: takes a file's text from an older format to the current one, one step per version, editing in place (ADR-0014). Exports `migrateText`, `FormatStep`, `FileFormat`.
  - `src/core/migrate/steps.ts`: the steps of the config and the lock, oldest first; none since 0.1.0. Exports `CONFIG_STEPS`, `LOCK_STEPS`.
- `docs/architecture.md`, `src/core/config.ts` and `src/core/lock.ts`: add "migrates an older format in memory first".
- `docs/ROADMAP.md` (the manager): tick "config and lock migration chain" in v0.2 M1.
