# Feature: v0.3-inspect-c

Status: done, merged into v0.3 (#185) | Branch: feat/v0.3-inspect-c (on feat/v0.2-integration, with feat/v0.3-inspect-a, -b and -d merged in)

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
- 2026-12-29 (review of #180): The place of each kit script is looked at in every folder. One that is not this version's is a finding, and then no hook that runs a script of that name is the kit's. A hook in `settings.local.json` never is. Why: a session can start in any folder, and by Claude Code's documentation it can take the personal settings of the root; the kit writes no hooks there.
- 2026-12-29 (review of #180): No hook is the kit's from the first settings that set `CLAUDE_PROJECT_DIR` on, the folders below included, or while the project holds a file that Windows can start as `node`. Why: both can choose what the hook runs. Whether Claude Code lets them was not tried.
- 2026-12-29 (review of #180): `formatters` and `linters` of the kit's config are findings like `commands`, and the config of every folder is read as soon as one kit script is there. Why: R7; the hook starts the tools that lie in the project.
- 2026-12-29 (review of #180): A field of a hook, a hook group or an MCP server that the documentation does not list is `unknown`. Why: R5 holds for fields as for keys.

## Done

- [x] `known-settings.ts`, `settings-findings.ts`, `hook-findings.ts`, `mcp-findings.ts`, `kit-hooks.ts` and `json-nodes.ts` in `src/core/inspect/`, with `test/inspect-settings.test.ts` and `test/inspect-kit-hooks.test.ts`.
- [x] Each of the 40 guards switched off once: its test file failed every time.
- [x] The seven points of the security review, with `test/inspect-mcp.test.ts` split off. The same for its 20 parts.

## Next step

None. Slice E calls `addSettingsFindings(view, tally, kitHooksOf(catalog.modules.values(), BRAND))` and `addMcpFindings(view, tally)`.

## Shared-file edits

- `src/core/inspect/view.ts`, `src/cli/inspect-view.ts` and `src/cli/inspect-walk.ts` (slice A): `isPlainFile`, and `nodePrograms`, which the walk collects.
- `test/fixtures/inspect/kit-lookalike.json`: the script itself is a row too.
- `test/fixtures/inspect/speaks-to-agent.json`: its row names the line of the arguments, as in `kit-lookalike` and `escapes`.
- `docs/architecture.md`, by slice F: a row for `src/core/inspect/`.

## Gotchas / don't try again

- `contentHash` treats CRLF and LF alike, so it cannot compare a script byte for byte.
- 32 settings files of 1 MB take up to 13 s and 140 MB of heap on a busy Mac, within `--max-old-space-size=192`.

## Open questions

- Size: slice C is 7.6 kB gzipped when its files are bundled alone, 6.4 kB before the review; slices A to D are 15.4 kB together. The plan reports past 12 kB.
- The lists of keys, events and variables were compared again on 2027-01-01 with the documentation, the changelog and the published schema (#279). Compare them again before a release.
