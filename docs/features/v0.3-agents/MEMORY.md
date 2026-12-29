# Feature: v0.3-agents

Status: in progress | Branch: feat/v0.3-agents

## Goal

The plugin carries five agents that help in any project, and ADR-0021 settles agent memory (package AGENT-1, v0.3 M2). Done when the draft PR is reviewed, the owner accepts the ADR, and it merges after 0.2.0 with the plugin build.

## Decisions (never undo without asking)

- 2026-12-29: reviewer, security-reviewer and planner have only Read, Grep and Glob. Why: an agent with Bash can change any file, so a tool list with Bash is not read-only. The cost: they cannot run `git diff`, so whoever calls them passes the diff or the files, and their description says so.
- 2026-12-29: No agent sets `memory`, against the roadmap's line on the reviewer. Why: memory adds Write and Edit, and they work on every file (ADR-0021, proposed).
- 2026-12-29: An agent's `tools` may hold only Read, Grep, Glob, Bash, Edit and Write, each by its exact name, and `disallowedTools` must name Agent. Why: a list of what is allowed also refuses wildcards, MCP servers and Task, the old name of Agent.
- 2026-12-29: A module whose files are all for the plugin is left out by init with that reason, also with `--modules=+agents`. Why: nothing in core acted on `target` before, so init would have written the agents into the project.
- 2026-12-29: A plugin file's path is not one the kit owns in a project. Why: otherwise a lock that names the user's own `.claude/agents/reviewer.md` would let uninstall delete it.

## What only the prompt holds

A tool list cannot name folders. That the tester changes only tests, and docs only documents, is an instruction, not a barrier. A plugin's agents cannot carry a hook that would enforce it (Claude Code ignores `hooks` there). The project's own guards and deny rules still apply.

## Facts from the live docs (read 2026-12-29)

From code.claude.com/docs/en/sub-agents:

- `tools` left out gives every tool; with both lists set, `disallowedTools` is applied first.
- "The subagent can still change files through Bash."
- Agent in `tools` lets a subagent start others, up to three layers deep; a type list in brackets is ignored there.
- `memory` adds Read, Write and Edit, "and they work outside the memory directory too".
- Descriptions are in context in every session, with a warning over 15,000 tokens in total.
- A plugin's agents ignore `hooks`, `mcpServers` and `permissionMode`. Where their memory is kept is not said.

From code.claude.com/docs/en/plugins-reference:

- Agents are Markdown files in the plugin's `agents/`, and `reviewer` in the plugin `archkeeper` is called `archkeeper:reviewer`.

## This repository's two agents: what to keep

When the plugin's agents replace `.claude/agents/reviewer.md` and `security-reviewer.md`, these lines have no counterpart in the new ones. The new agents read AGENTS.md, so a line that is there already needs no new home.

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
- [x] The five descriptions: 470 characters, 118 tokens as the context budget counts them. The budget script does not count agents yet (question 8 of the launch plan).
- [x] ADR-0021, proposed.

## Next step

An independent review of the agents' texts and the ADR. Then the owner decides on ADR-0021.

## Shared-file edits

- `README.md`: an "Agents" section with `agents.gif`, once the plugin ships; `module.json` then swaps `internal` for `demo`.
- `docs/architecture.md`: a row for `modules/agents/`, and `test/agents-module.test.ts`.
- `docs/decisions.md`: ADR-0021 in the table.
- `docs/ROADMAP.md` (the manager): the reviewer's `memory: project` line goes if ADR-0021 is accepted, and default 13 points to it.
- `docs/research/claude-code-reference.md` §3.2: memory adds Read, Write and Edit.
- ADR-0015: the rules for an agent's tools, if the owner wants them there and not only in the test.

## Gotchas / don't try again

- `modules/` is part of the npm package, so the agents' texts add to its size although only the plugin uses them.

## Open questions

- For the owner: ADR-0021, above all that the reviewer has no memory.
- Not tested: the agents in a live session. One run each should show that the caller really passes the diff to the reviewer.
