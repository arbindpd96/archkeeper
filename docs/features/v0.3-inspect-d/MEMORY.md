# Feature: v0.3-inspect-d

Status: in progress | Branch: feat/v0.3-inspect-d (on feat/v0.2-integration, with feat/v0.3-inspect-b and feat/v0.3-inspect-a merged in)

## Goal

Slice D of `inspect` (v0.3 M5, INS-2, ADR-0020 R6): what the skills, commands, agents and workflows of a folder would run or allow, and the names of other agents' files. Done means the matching rows of the recipes seeded, unknown-keys, escapes, two-readers, other-agents and skill-corners hold, and nothing else is reported there.

## Decisions (never undo without asking)

- 2026-12-29: `InspectView` has `kindOf(path)`, which says what a path names without opening it. Why: other agents' files are only named, and `read` would count their bytes and report a large one as "not checked".
- 2026-12-29: `hooks:` and `mcpServers:` are findings at the key's line, and the block below is never shown. Why: it is not read, and it may hold values of `env` entries or headers.
- 2026-12-29: The whole file of a skill or command is searched for commands that run as it loads, its frontmatter too. Why: Claude Code loads a skill whose frontmatter it cannot parse as plain text.
- 2026-12-29: A skill folder with `.claude-plugin/plugin.json` is `runs`, any other `.claude-plugin/` a `note`. Why: Claude Code loads the first by itself once the folder is trusted; the other has to be installed.
- 2026-12-29: Beyond the plan, saved workflows (`.claude/workflows/`) are `runs`, an agent's `memory: user` is `allows` and its `initialPrompt` is a `note`. Why: the documentation of that day says that they start agents, reach outside the folder, and send a message as the user's.
- 2026-12-29: The modes `default`, `manual`, `plan` and `dontAsk` of an agent are not findings; every other value is, unknown ones too. Why: these four give the agent nothing without asking.
- 2026-12-29: The frontmatter reader takes lists on one line (`[Read, "Glob"]`) and blocks that start with `|-`, `>-`, `|+` or `>+`. Why: R5 allows simple lists, and 18 of 181 honest public files were "not checked" without it, 2 with it. `[a] [b]` stays refused, since YAML refuses it.
- 2026-12-29: The files of Cursor carry both names, "Cursor, now Grok Build", and `.cursor/permissions.json`, `.cursor/environment.json`, `.grok/config.toml` and `.grok/hooks/*.json` are named too. Why: the manager found them in the documentation at docs.grok.com, where cursor.com now leads.
- 2026-12-29: Every opening of a command counts by itself, also inside the command before it. Why: the documentation does not say where Claude Code ends a command, so two readers can differ; one too many listed does no harm.
- 2026-12-29: `claude-folder.ts` names what else lies directly in `.claude/`: `launch.json` and `scheduled_tasks.json` as `runs`, folders and files of text as a `note`, any other name as `unknown`. Why: a place that only a newer Claude Code knows must not be missed.
- 2026-12-29: A skill file named `SKILL.md` in other letters is "not checked" where the file system tells the two apart. Why: the documentation does not say whether Claude Code reads it.

## Done

- [x] `known-frontmatter.ts`, `skill-findings.ts` and `other-agents.ts` in `src/core/inspect/`, `test/inspect-skills.test.ts`, the recipe `skill-corners`, `with-comments` in the R5 row.
- [x] Each of the 32 guards switched off once: its test file failed every time.

## Next step

The security review of the draft PR. Then slice E calls `addSkillFindings(view, tally)` and `addOtherAgents(view, tally)`, and adds `view.notChecked()` to what the tally holds.

## Shared-file edits

- `src/core/inspect/view.ts` and `src/cli/inspect-view.ts` (slice A): `kindOf`.
- `src/core/inspect/frontmatter.ts` and `test/inspect-readers.test.ts` (slice B): the lists and blocks above.
- `src/core/inspect/listing.ts` (slice B): a full list drops at once what sorts behind its last item.
- `docs/architecture.md`, by slice F: a row for `src/core/inspect/`.

## Gotchas / don't try again

- A link that leaves the folder is recorded by the walk as well, so only a link that leads nowhere proves that `kindOf` records what it skips.
- Measure CPU time, not wall time: the same run took 10 s and 42 s on the same day, only because the Mac was busy.
- 32 skills of 1 MB, full of openings of commands, take 3.3 s of CPU time and 57 MB of heap: the slowest project found for this slice.

## Open questions

- Not confirmed by any documentation: `.cursor/cli.json`, and what Grok Build reads in nested folders. The files are named in every folder.
- An agent's `background`, `isolation` and `skills`, and a skill's `model`, are known and say nothing.
