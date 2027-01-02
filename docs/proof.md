# Prove it works

"Done, everything works" can come from an agent that ran nothing. archkeeper does two things about that, in every size.

**For every AI tool that reads the file:** a short rule in `AGENTS.md` asks for a report at the end of a task, and in a pull request:

```text
What changed: src/cart/total.ts rounds each line before it sums; one new test.
What I ran: npm test -- cart: 14 passed. npm run typecheck: no errors.
Check it yourself: put items priced 0.10 and 0.20 in the cart; the total reads 0.30.
```

**In Claude Code:** a hook looks after it. A hook is a small program that Claude Code starts by itself. This one starts after each command that Claude runs, each file it edits and each tool of an MCP server. It notes which checks ran, how they ended, and that Claude wrote something. When Claude wants to stop, it looks whether a check passed after the last change.

Too much for you? [Turn it off](#turn-it-off).

## What you notice

**Did Claude just say that it has to run the tests?** It changed code, or wrote that something passes, and no check had shown that it does. So archkeeper sent it back. You need not do anything.

When a test, type check, lint or build passed after the last change, or the change is small, you notice nothing. Claude is sent back with a short message in these cases:

| What happened since the last change                                                            | What Claude is asked                            |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| A check failed, no later run shows that it passes, and Claude did not say so                   | Fix it, or say plainly that it still fails      |
| Claude wrote that the tests pass, but no test run passed                                       | Run them now, or correct the sentence           |
| Claude wrote that another check, the build or "everything" passes or works, but nothing passed | Run it now, or correct the sentence             |
| Claude changed more than a few lines of code, and no check passed                              | Run the one that fits, or say "not run" and why |

Claude Code shows this message under "Stop hook reported a problem". Nothing is broken: it is how Claude Code shows that Claude was sent back.

### The rules in full

**Your own edits are yours.** Claude is asked for a check, or for notes, only after it wrote something itself. Commands that only read, such as `ls`, `grep` and `git status`, are no writing, also in a `for` loop or behind `xargs`. Neither is a check such as `npm test`, nor a command that an Explore or Plan subagent runs. Every other command is, and so is an edit of a code file. A tool of an MCP server counts as writing unless its name says that it only reads, such as `get_issue` or `search_docs`. A check that fails and a claim that is not true are answered all the same.

**Each thing is said once:** a failure, a false claim about the same changed files, and a piece of work. When a check fails once more after that, the next false claim counts as a new one. In a turn that was sent back, Claude is sent back once more at most, and never with the question about a check.

**Only the same kind of check settles one that failed.** A clean lint says nothing about a failed test, nor does it show that the tests pass.

**A failure you know of is settled.** Once Claude has said that a check fails, or you have read the line about it, neither of you hears of it again in that session. It comes up again when

- the check fails in another way, or fails anew after it passed,
- Claude writes that it passes, or, after a change, that the fault is fixed or works now, though the check never passed,
- Claude writes that the work is done after a change, and did not run that check again,
- Claude changes something and does not run that check again. This comes once for each failure.

**Where the project has no check at all,** one "not run" is enough, until there is one: a command in `AGENTS.md` or `CLAUDE.md`, a script in `package.json`, or a new test file.

**One piece of work** is everything that is not committed yet, and each commit Claude makes is one more. A check settles all of it, unless it fails in a way you don't know of yet. The next change, if only of one word, makes the whole piece new work. After `git stash pop`, or a pull that puts your changes aside, Claude may be asked once more.

- **Small changes.** Up to 10 changed lines in at most three files need no check. Everything that still waits for one counts together. A new file counts by its lines, and a file that is not text never counts as small. A failed check and a claim that is not true are answered at any size.
- **What is no code.** Markdown, `docs/`, pictures, sound, film, fonts, PDF, archives, `.txt`, `.csv` and `.log` files and a `LICENSE` need no check. Every file in a folder of tests or fixtures does, outside `docs/`, and so do `requirements*.txt`, `constraints*.txt`, `CMakeLists.txt`, JSON, YAML and a `Dockerfile`.
- **Commits.** Committing work that was checked brings no new question, unless git formats the files while you commit: they are then saved anew, and the question comes once more.

Three lines are for you alone, and cost no tokens:

- **A check that still fails.** When Claude ends its turn, the last test run failed and its message does not say so, you read that none has passed since, unless the code changed after that run. It comes once in each session that ran the check, and again only when the check fails in another way or after it passed. The same holds for a type check, lint or build.
- **Weaker tests.** When a change has fewer tests, skips some, leaves an `only` in, or keeps its tests but drops three assertions or more, you get the counts. It can be right, so nothing is blocked: look at them before you accept it. It reads tests in TypeScript, JavaScript and Python; in Go it counts removed and skipped tests.
- **A large change.** Past 400 changed lines you read, once and only where Claude wrote, that it is easier to review in parts.

One is for both of you, when Claude goes round in circles: after the same check failed three times in one turn with the same error, Claude is told to stop and ask you, and you read how `/rewind` takes you back.

When the notes for a feature are due as well, both come in one message. The same small changes need no notes. The notes are asked for once for each commit, and again only when more than 10 lines follow after they were saved. When the [test check](format-and-tests.md#tests-before-done) finds failing tests, Claude gets only those.

## Which commands count

- **Scripts** of npm, pnpm, yarn, bun, make, just and similar runners, by their name: `test`, `lint`, `typecheck`, `build`, `check`, `ci` and the like.
- **Tools** by their own name, such as `vitest`, `jest`, `pytest`, `tsc`, `mypy`, `eslint`, `ruff check`, `cargo test` and `go test`, also behind `npx`, `uv run` or `python -m`, and inside `docker compose exec`, `docker run` or `bash -c`.
- **Your own**, which you name in `.archkeeper/config.json`. Each is a whole command and counts as a test; archkeeper never runs it:

```json
{
  "options": {
    "proof": { "checks": ["node scripts/smoke.js"] }
  }
}
```

The notes are in `.archkeeper/local/checks.json`, on your computer and out of git: the last 40 checks and commits, with the time, the kind, the result, and short fingerprints that tell one command or file from another. They hold no words of a command, no file names and no output: that is read once, on your computer, and not kept. After a command that passed, Claude does not wait for the note. While one is being written, an empty file in `.archkeeper/local/noting/` says so, and the end of a turn waits for it, at most 3.5 seconds. That Claude wrote is an empty file in `.archkeeper/local/wrote/`, which goes once that work was checked or asked about.

## Known limits

**It knows that a check passed, not whether the check tests the right thing.** Run the "Check it yourself" step.

- It sees only what Claude runs with its Bash tool, not what you run in a terminal of your own. On Windows, it does not see a test that Claude runs through its PowerShell tool.
- A pipe hides the result, as in `npm test | tail`. So does a command after `;`, as in `make test; git status`. When the output shows a test runner's own count of failed tests, and no passed run below it, the run counts as failed. When only `cd`, `echo`, `pwd`, `ls` without an option such as `-l`, `git status`, `git add` or `git diff --stat` follow, a run whose output counts passed tests and names no failure or error counts as passed, and settles one that failed. Otherwise, and for a run in the background or in a container started with `-d`, it counts as passed, so the hook stays quiet. But it never settles a run that failed. A line that begins with `set -o pipefail` has a clear result.
- `make test` beside a folder `test` runs nothing when the Makefile does not list `test` under `.PHONY`. When make says only that it is up to date, or that there is nothing to be done, it does not count as a check.
- A narrower run of the same kind settles a wider one: after `npm test` failed, a passing `npm test -- cart` is enough, though another test may still fail.
- It does not see a test inside `output=$(npm test)`, nor one that is a container of its own, as in `docker compose run --rm test`. Name the second under `checks`, as above.
- It takes "It works now", "The fix works" and the like for a claim only after a check has failed. Otherwise it asks about the change as if Claude had claimed nothing, and about a small one not at all.
- It takes a message that names an earlier failure as honest, also when it says beside it that the test passes now, as in "The test that failed on CI passes now."
- It understands English only, so it can miss a claim or a "not run" in another language.
- The report itself is asked for, never checked.
- With two windows in one folder, a `git add -A` in the second commits the half-done work of the first too, and nobody is told; give each window its own copy of the project with `claude --worktree`.
- It knows that Claude wrote, not which file. Once Claude did, your own uncommitted edits and those of another session in the same folder count as changes too. When one session ran a check, the other is not asked for one.
- Where you changed this hook in `.claude/settings.json` so that it no longer starts after edits, it asks about every change, as it cannot tell who made it.
- In each copy of the project, it says nothing until Claude has run its first command there.
- With `proof` off and feature memory or the test check on, the hook still starts after each command and edit, and notes only that Claude wrote.
- It needs a git repository with at least one commit, and stays quiet where the repository's own config makes git run a filter.
- Where git needs more than about 2 seconds to list what changed, as on a slow network drive, nothing is checked at the end of a turn, and the [test check](format-and-tests.md#tests-before-done) runs no test. You read so, once in each session in which Claude wrote.
- It speaks only when something is not committed yet, or Claude made a commit in this session. In a project where nothing changed, a failed check or an untrue claim passes without a word.
- It does not see merges, cherry-picks and reverts once they are committed, nor a commit in a command that failed after it, such as one followed by a push that was refused.

## Turn it off

```bash
npx archkeeper parts off proof
```

In a new project, `setup --parts -proof` leaves it out from the start.

This ends the questions about checks and takes the rule for the report out of `AGENTS.md`. Restart Claude Code afterwards.

Claude is still asked for the notes of a feature, and your tests still run before it stops if you said yes to that. To end these too, run `npx archkeeper parts off feature-memory`, which also takes out `/start`, `/save` and the notes at the start of a session, and `npx archkeeper parts off stop-check`.

Earlier versions had a hook of its own for this, for the feature notes and for the test check. If you took one of them out of `.claude/settings.json` by hand, it stays out after an update, and if you changed one, yours goes on alone. `update` says so and how to get the new one: delete the old hook if it is still there, then run

```bash
npx archkeeper parts on proof
```

The other two parts are `feature-memory` and `stop-check`. This brings back that one part; whatever else of archkeeper you deleted stays out.
