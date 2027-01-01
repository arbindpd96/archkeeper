# Feature: v0.3-agents

Status: done, merged into v0.3 (#185) | Branch: feat/v0.3-agents

## Goal

The plugin carries five agents that help in any project, and ADR-0021 settles agent memory (package AGENT-1, v0.3 M2). Done when the draft PR is reviewed, the owner accepts the ADR, and it merges after 0.2.0 with the plugin build.

## Decisions (never undo without asking)

- 2026-12-29: reviewer, security-reviewer and planner have only Read, Grep and Glob. Why: an agent with Bash can change any file, so a tool list with Bash is not read-only. The cost: they cannot run `git diff`, so whoever calls them passes the diff or the files, and their description says so.
- 2026-12-29: The reviewers get no read-only git either. Why: the docs do not say that `Bash(git diff *)` in `tools` limits anything, and `git diff` can write a file and start programs from the project's git config. Without a diff they use the git status an agent gets at its start.
- 2026-12-29: No agent sets `memory`, against the roadmap's line on the reviewer. Why: memory adds Write and Edit, and they work on every file (ADR-0021, accepted by the owner on 2026-12-30).
- 2026-12-29: An agent's `tools` may hold only Read, Grep, Glob, Bash, Edit and Write, each by its exact name, and `disallowedTools` must name Agent. Why: a list of what is allowed also refuses wildcards, MCP servers and Task, the old name of Agent.
- 2026-12-29: A module whose files are all for the plugin is left out by init with that reason, also with `--modules=+agents`. Why: nothing in core acted on `target` before, so init would have written the agents into the project.
- 2026-12-29: A module's files are all for the project or all for the plugin; `manifest-rules.ts` refuses a mix. Why: init leaves out whole modules, so it would write a mixed module's plugin file, and update and uninstall would then leave it behind.
- 2026-12-29: A plugin file's path is not one the kit owns in a project. Why: otherwise a lock that names the user's own `.claude/agents/reviewer.md` would let uninstall delete it.
- 2026-12-30: `doctor` gives its note on agent notes (INS-18) by the folder and by what git says, never by their text, and is silent where `.gitignore` has the `!` line below the kit's block. Why: ADR-0021; the line is how a team says that it shares them on purpose, and above the block git ignores the notes all the same.
- 2026-12-30 (review of #198): `init` and `update` warn when git tracks notes in `.claude/agent-memory/` and no such line stands below the block, or when it stands above. They ask git only where the folder holds something. Why: the new ignore lines would otherwise end a team's sharing without a word.
- 2026-12-30: `uninstall` says in a line of its own that the notes stay. They are no entry of the plan, so its exit code and `--json` stay as they were. Why: the plan lists what the kit wrote, and these files never were the kit's.
- 2026-12-30: The rules for a kit agent refuse `memory` with any value, for an agent that may write too. `doctor` has no check for a kit agent with such a line in a project. Why: `init` writes no agents into a project, so one there is the user's.

## What only the prompt holds

A tool list cannot name folders. The tester has a shell, so it could also start `claude -p` or `curl`: denying Agent, WebFetch and WebSearch removes only the direct tools. That the tester changes only tests, and docs only documents, is an instruction, not a barrier. A plugin's agents cannot carry a hook that would enforce it (Claude Code ignores `hooks` there). The project's own guards and deny rules still apply.

## Facts from the live docs (read 2026-12-29)

From code.claude.com/docs/en/sub-agents:

- `tools` left out gives every tool; with both lists set, `disallowedTools` is applied first.
- "The subagent can still change files through Bash."
- Agent in `tools` lets a subagent start others, up to three layers deep; a type list in brackets is ignored there.
- `memory` adds Read, Write and Edit, "and they work outside the memory directory too".
- Descriptions are in context in every session, with a warning over 15,000 tokens in total.
- A plugin's agents ignore `hooks`, `mcpServers`, `permissionMode` and `initialPrompt` (the last from code.claude.com/docs/en/plugins/components). Where their memory is kept is not said.

From code.claude.com/docs/en/plugins-reference:

- Agents are Markdown files in the plugin's `agents/`, and `reviewer` in the plugin `archkeeper` is called `archkeeper:reviewer`.

## This repository's two agents: what to keep

When the plugin's agents replace `.claude/agents/reviewer.md` and `security-reviewer.md`, these lines have no counterpart in the new ones. The project's instructions are in the new agents' context, AGENTS.md where CLAUDE.md imports it, so a line that is there already needs no new home.

From `reviewer.md`:

- Already in AGENTS.md or CONTRIBUTING.md, nothing to do: the size limits, the comment policy, updating `docs/architecture.md`, recording decisions, a README section for each feature.
- **Keep:** "File-writing code has temp-dir snapshot tests and an idempotency check." Move it to AGENTS.md or a rule for `src/cli/`.
- **Keep:** "Messages tell the user what to do." AGENTS.md has "actionable messages"; check that it is enough.
- **Keep:** the base of the comparison, `git diff main...HEAD` plus uncommitted changes, for whoever calls the reviewer, which now cannot run git.

From `security-reviewer.md`, for a path-scoped rule on `modules/`, `packs/`, `src/hooks/` and the file writer:

- **Keep:** hooks in exec form with argument lists, never a shell string.
- **Keep:** every write stays inside the project, and links are followed safely.
- **Keep:** MCP config uses `${VAR}` or OAuth, and servers are configure-only (ADR-0007).
- **Keep:** permission rules never widen access, and the deny rules for `.env` stay.
- **Keep:** a change to a guard's patterns opens no way around it, and a test covers each pattern.
- **Keep:** user content is never overwritten or deleted without a backup or a conflict marker.
- Its description also names when to run it (`modules/`, `packs/`, `plugin/`, `.claude/hooks/`, the file writer). CLAUDE.md says so in other words; compare the two.

## Done

- [x] The five agents, the rules for their tools, their tests and the changeset. With the rules disabled, 14 tests fail.
- [x] The review of #163, points 1 to 9. With the new manifest rule and the `ownable` guard disabled, 4 tests fail.
- [x] The five descriptions: 498 characters, 125 tokens as the context budget counts them. The budget script counts them since 2026-12-30 (the owner; ADR-0017's note).
- [x] ADR-0021, accepted by the owner on 2026-12-30.
- [x] The follow-up it names: the two ignore lines, INS-18, `uninstall`'s line and the static rule. With four of its guards disabled, 4 tests fail.
- [x] The review of #198, points 1 to 6, and the second look's point: no advice to share the folder that is for one computer.

## Next step

CI validates the plugin with its five agents (`claude plugin validate --strict`). Two things are open, both in `docs/ROADMAP.md`:

- This repository still has its own two agents. To replace them, move the lines marked "Keep" above, then delete both files; the change in `.claude/` needs the maintainer.
- `agents.gif`, a live recording.

## Shared-file edits

- `README.md`: an "Agents" section with `agents.gif`, once the plugin ships. It says: "None has the tool that starts other agents. That tester changes only tests and docs only documents is an instruction to them, not a barrier, and tester has a shell, so all its limits are instructions." After that, `module.json` swaps `internal` for `demo`.
- `docs/architecture.md`: a row for `modules/agents/`, and `test/agents-module.test.ts`.
- `docs/decisions.md`: ADR-0021 in the table.
- `docs/ROADMAP.md` (the manager): the reviewer's `memory: project` line goes if ADR-0021 is accepted, and default 13 points to it.
- `docs/research/claude-code-reference.md` §3.2: memory adds Read, Write and Edit.
- ADR-0015: the rules for an agent's tools, if the owner wants them there and not only in the test.

## Gotchas / don't try again

- `modules/` is part of the npm package, so the agents' texts add to its size although only the plugin uses them.

## Open questions

- The reviewer and the tester each did their work in the live acceptance of 2026-12-31 (#275). It does not cover planner, security-reviewer and docs, nor whether the caller really passes the diff to the reviewer.
