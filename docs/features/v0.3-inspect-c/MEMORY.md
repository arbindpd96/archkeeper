# Feature: v0.3-inspect-c

Status: in progress | Branch: feat/v0.3-inspect-c (on feat/v0.2-integration, with feat/v0.3-inspect-a, -b and -d merged in)

## Goal

Slice C of `inspect` (v0.3 M5, INS-2, ADR-0020 R5 to R7): what the settings files and the `.mcp.json` of every folder would run, allow and send, and which hooks are the kit's own. Done means the matching rows of all recipes hold, nothing else is reported there, and a hook is the kit's only when its registration and its script are exactly this version's.

## Decisions (never undo without asking)

- 2026-12-29: A hook is the kit's when its event, its whole group and the bytes of its script match, and the script is a regular file behind no link in the folder that holds that `.claude/`. Why: R7. A second hook in the group, one more field or one other byte ends it, and no lock, config or version of the folder is asked.
- 2026-12-29: `InspectView` has `isPlainFile(path)`. Why: `read` follows links inside the folder, which is right for reading and not enough for the kit's own scripts.
- 2026-12-29: Where a hook of the kit is found, the commands of `checks.stop` and `format-on-edit.commands` in the folder's config are findings of their own, never the kit's. Why: the kit's hooks would run them.
- 2026-12-29: A settings key that counts only in a person's own settings is `unknown`, like one that is in no list. Why: it does nothing in a project today, and one sentence covers both.
- 2026-12-29: Every key below `sandbox` is `allows`, also one that tightens it. Why: the report judges no value; the plan says so.
- 2026-12-29: `disableAllHooks` is a finding with either value. Why: `true` stops the hooks that guard the user, and `false` counts before the user's own `true`.
- 2026-12-29: Of an `env` entry only the name is shown, and the host when the variable redirects traffic and holds an address. Of a header only the names of the variables in it. Why: R8; values can be secrets.

## Done

- [x] `known-settings.ts`, `settings-findings.ts`, `hook-findings.ts`, `mcp-findings.ts`, `kit-hooks.ts` and `json-nodes.ts` in `src/core/inspect/`, with `test/inspect-settings.test.ts` and `test/inspect-kit-hooks.test.ts`.
- [x] Each of the 40 guards switched off once: its test file failed every time.

## Next step

The security review of the draft PR, and an answer on the size. Then slice E calls `addSettingsFindings(view, tally, kitHooksOf(catalog.modules.values(), BRAND))` and `addMcpFindings(view, tally)`.

## Shared-file edits

- `src/core/inspect/view.ts` and `src/cli/inspect-view.ts` (slice A): `isPlainFile`.
- `test/fixtures/inspect/speaks-to-agent.json`: its row names the line of the arguments, as in `kit-lookalike` and `escapes`.
- `docs/architecture.md`, by slice F: a row for `src/core/inspect/`.

## Gotchas / don't try again

- `contentHash` treats CRLF and LF alike, so it cannot compare a script byte for byte.
- 32 settings files of 1 MB take up to 13 s and 140 MB of heap on a busy Mac, within `--max-old-space-size=192`.

## Open questions

- Size: slices A to D add 12.9 kB gzipped when bundled alone; the plan reports past 12 kB.
- The lists of keys, events and variables are those of the documentation on 2026-12-29. Compare them again before the release.
