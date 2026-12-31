# ADR-0021: Agent memory stays out of git, and the kit's agents have none

- Status: accepted
- Date: 2026-12-30
- Deciders: arbindpd96 (owner)

## Context

A Claude Code subagent whose frontmatter sets `memory` keeps notes between sessions. The [subagents page](https://code.claude.com/docs/en/sub-agents), read on 2026-12-29, says:

- `memory: project` writes to `.claude/agent-memory/<name>/`, `local` to `.claude/agent-memory-local/<name>/` and `user` to `~/.claude/agent-memory/<name>/`.
- The first 200 lines or 25 KB of `MEMORY.md` there go into that agent's prompt each time it starts.
- "Claude Code adds Read, Write, and Edit to the subagent's tools, and they work outside the memory directory too." `disallowedTools` can take them away again.
- `project` is the scope it recommends, because version control can then share the notes.

It does not say where a plugin's agent keeps its memory. Where auto memory is off, `memory` does nothing.

Three things follow for the kit:

- An agent with memory can change any file, so it is no longer a read-only reviewer. With Write and Edit taken away it cannot keep notes.
- The agent writes the notes itself, from whatever it read. Text planted in a file it reviewed can end up there, and so can a secret or a customer's name. Committed, that text would go into the prompt of every teammate's agent, though nobody wrote it.
- Shared knowledge already has a reviewed home: `docs/features/<feature>/MEMORY.md`, `docs/decisions.md` and `docs/mistakes.md`.

The roadmap planned `memory: project` for the reviewer, and its default 13 keeps `.claude/agent-memory/` out of git unless this ADR decides otherwise.

## Decision

**The kit's agents set no `memory`.** This replaces the roadmap's line on the reviewer. A static test refuses `memory` on an agent that has no Write and Edit of its own.

**What goes in.** Only what an agent of the user's own writes there. The kit never writes to, reads from or changes either folder.

**It stays out of git.** The base module's `.gitignore` block gains `.claude/agent-memory/` and `.claude/agent-memory-local/`. A finding worth sharing is moved by a person into the decisions, the mistakes or a feature's memory, where a pull request shows it.

**A team may choose otherwise.** It adds `!.claude/agent-memory/` below the kit's block. The kit keeps its block and leaves that line alone.

**`doctor`** looks only at whether files exist and whether git tracks them. It does not read the notes or print a line of them. Where git tracks a file in either folder, it gives a note, not an error: these notes reach every teammate's agents, so review them like instructions. A project that has the `!` line gets no note.

**`uninstall`** leaves both folders, since the user's agents wrote them, and lists them as kept. It removes the kit's ignore block, so it also says that the folders will now show up in `git status`.

## Consequences

- The reviewer, security-reviewer and planner stay read-only, which their tool list alone can guarantee.
- The reviewer does not learn from one session to the next. What it should know has to be in the project's documents.
- Agent memory is not shared by default, and a new clone starts without it.
- Once this is accepted, the ignore lines, doctor's note and uninstall's line are built in a change of their own. Until then nothing in the kit handles these folders.

## Alternatives considered

- **Commit the folder**, as Claude Code's documentation suggests. Notes that no one reviewed would steer every teammate's agent, and could carry a secret into the history.
- **Give the reviewer memory and trust its instructions not to edit.** An instruction is no barrier, and a reviewer reads untrusted text all day.
- **Use `memory: local`.** Git would be safe, but the agent would still gain Write and Edit.
- **Let doctor read the notes for secrets.** It would have to open private text. Leaving the files out of git removes most of the risk.
