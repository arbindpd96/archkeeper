# Feature memory, decisions and the architecture map

These parts help Claude pick up where you left off. Everything they save is plain Markdown in your project: read it, edit it and commit it with your code.

## Feature memory

Every size includes feature memory, and it begins with your first `/start`. Each feature you start gets a `MEMORY.md` in `docs/features/<name>/` with its goal, its decisions, what is done and the next step. Small programs that Claude Code starts by itself, called hooks, put it in front of Claude:

| When                              | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| You type `/start <name>`          | Claude asks what "done" means, starts the feature's MEMORY.md from the template and makes it the active feature.                                                                                                                                                                                                                                                                                                                                                            |
| A session starts                  | Claude gets the active feature's next step, goal and last five decisions, and checks with you once that it is the right feature. It reads the whole file first if there is more to know, such as older decisions, what failed before or open questions. With no feature in progress, it asks nothing: it does what you ask, and is told to offer `/start` once if the work is large. With several, it takes the one that fits your first message and says so, or asks once. |
| The conversation is compacted     | A hook first saves the branch and the list of uncommitted files, and asks for a summary that keeps the next step, the decisions and what failed, or only the next step when you typed your own words after `/compact`. After `/compact` or an automatic compaction, Claude gets the saved list and the memory back and resumes at the next step.                                                                                                                            |
| Claude finishes with code changed | When Claude changed code after the memory was last saved, new files too, a hook asks it to run `/save`. Your own edits alone bring no question, nor do docs, pictures and plain text. It does not ask about up to 10 changed lines in at most three files. It asks once for each commit, and again only when more than 10 lines follow a save.                                                                                                                              |
| You or Claude run `/save`         | Claude records what is done, the next step, new decisions and what failed, and keeps the file short.                                                                                                                                                                                                                                                                                                                                                                        |

What a session start adds is capped at 1,200 characters in `small`, 3,000 in `medium` and 4,000 in `full`.

### Two sessions at once

Start each with `claude --worktree <name>`, which gives it a folder and a branch of its own. The notes say which branch they belong to (`Branch: <branch>`), so each session starts with the feature of its own branch. In a new folder with no feature yet, the session hears which features are in progress on other branches, and leaves their notes alone. The chosen feature is one for the whole folder, so two windows with two features want two folders.

Notes you have not committed are only in that folder. Commit them before you let Claude Code remove it. Two branches that each keep their own feature's notes merge without a conflict there. A feature you chose in a folder with `/start` always comes first.

## Stale files

A map or a memory that no longer matches the code misleads Claude, so a session start says so in one line, and says nothing when all is well. It goes by your commits, never by age:

- The architecture map is stale when it names, in backticks, a path that was deleted since the map was last committed, or when a new folder with code in it, at most two levels deep, is not in it. Dependency and build folders, such as `vendor` and `dist`, never count. Claude then offers `/map`.
- The active feature's memory is stale when its next step names a deleted path, or when 20 or more commits changed code since it was last committed, a merge counting as one. Claude then checks the next step against the code.

It can be wrong: a map may leave a folder out on purpose, and on a shared branch the commits may be other people's. It reads at most the newest 300 commits, takes at most about a second, and says nothing without git, when git cannot tell, or about a file that was never committed. To turn it off, set this in `.archkeeper/config.json`:

```json
{
  "options": {
    "feature-memory": { "staleAlerts": false }
  }
}
```

## Decisions

`medium` and `full` keep a decision log, so Claude can say why your code is the way it is instead of guessing:

- `docs/decisions.md` lists the decisions.
- `docs/adr/` holds a short record of each one, called an ADR (architecture decision record).
- `docs/glossary.md` defines your project's terms.

| You type          | What Claude does                                                                                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/why <topic>`    | Searches the decision log, the ADRs, the decisions in feature memories and the mistakes log, then answers in a few sentences, citing each source as `path:line`.     |
| `/decide <title>` | Writes the next numbered ADR from the template and adds it to the decision log. It sets `accepted` only once you agree, and marks any ADR it replaces as superseded. |

When the records have no answer, `/why` searches the commit history and cites the commit, or says that nothing is recorded and offers `/decide`. Claude can also use `/why` on its own before it changes an established pattern. `/decide` runs only when you ask. Claude is told to follow the decisions; nothing checks a change against them.

## Notes of your own agents

This is only for you if you write agents of your own for Claude Code, in `.claude/agents/`. An agent with a `memory` line at the top of its file keeps notes for itself in `.claude/agent-memory/` or `.claude/agent-memory-local/`. Nobody reviews them, and they can hold whatever the agent read, so archkeeper's `.gitignore` block keeps both folders out of git. Move a finding worth sharing into your decisions, your mistakes log or a feature's memory.

To share the notes with your team anyway, add this line below archkeeper's block, and review them like instructions:

```gitignore
!.claude/agent-memory/
```

Above the block the line does nothing, since git goes by the last line that matches. `setup` and `update` warn you when git tracks such notes and the line is missing, or when it stands above the block.

## Architecture map

`medium` and `full` add `docs/architecture.md`, a map of your project that Claude checks before it creates anything.

`setup` writes the first version and never changes the file once it exists. It fills in:

- the stack it detected, and your project's own description
- a table of the folders git tracks, the largest ones where there are more than 40. A folder's purpose comes from its own package file, such as `package.json` or `Cargo.toml`; the others stay empty until you run `/map`. While all of them are empty, Claude offers it once on each computer
- the entry points in `package.json` and `pyproject.toml`

In 13 of 25 public projects the first map has a row that holds the newest change to the code and at most a tenth of the project; before, in 6. One of the 13 is doubtful, and we chose the order of the rows on these same projects, so yours may do less well. [How we counted](../benchmarks/first-map/README.md)

Run `/map` after a module, package, command or shared util is added or removed. Each session with an active feature starts with the map's Overview, without a Mermaid drawing in it. Where that does not fit beside the notes, Claude gets one line that says where to read it, so keep the Overview short.
