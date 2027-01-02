# Prove it works

"Done, everything works" can come from an agent that ran nothing. archkeeper does two things about that, in every size.

**For every AI tool that reads the file:** a short rule in `AGENTS.md` asks for a report at the end of a task, and in a pull request:

```text
What changed: src/cart/total.ts rounds each line before it sums; one new test.
What I ran: npm test -- cart: 14 passed. npm run typecheck: no errors.
Check it yourself: put items priced 0.10 and 0.20 in the cart; the total reads 0.30.
```

**In Claude Code:** a hook looks after it. A hook is a small program that Claude Code starts by itself. This one starts after each command that Claude runs, and notes which checks ran and how they ended. It starts again when Claude wants to stop, and looks whether a check passed after the last change.

## What you notice

Nothing, as long as a test, type check, lint or build passed after the last change, and nothing below is the case. Otherwise Claude is sent back once, with a short message:

| What happened since the last change                                                            | What Claude is asked                            |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| A check failed, and no later run shows that it passes                                          | Fix it, or say plainly that it still fails      |
| Claude wrote that the tests pass, but no test run passed                                       | Run them now, or correct the sentence           |
| Claude wrote that another check, the build or "everything" passes or works, but nothing passed | Run it now, or correct the sentence             |
| No check passed, and Claude claimed none of that                                               | Run the one that fits, or say "not run" and why |

Claude Code shows this message under "Stop hook reported a problem". Nothing is broken: it is how Claude Code shows that Claude was sent back.

Only the same kind of check settles one that failed: a clean lint says nothing about a failed test, nor does it show that the tests pass.

Claude hears each sentence once for a set of changed files. A failed check and a false claim are two sentences: Claude that was told of the failure, and then writes that the tests pass, is sent back again. After a check passed, a new failure or a new false claim counts afresh. In a turn that was sent back, Claude is sent back once more at most: when it answers the question about a check with a false claim, or changes more files and then claims too much or leaves a failed check out. The same claim about the same files gets no second answer. It hears nothing when it already said that the check fails.

**One piece of work** is everything that is not committed yet. Each commit Claude makes is one more. A piece is done with when a check ran after its last change and did not fail, or when Claude was asked about it once. Change it after that check, and it is new work.

- **Small changes.** One piece of up to 10 lines in one file needs no check, before and after the commit, unless Claude writes that tests, another check, the build or "everything" passes or works. Two such pieces without a check are asked about, and so is one beside a larger piece. A new file counts as more than 10 lines until it is added to git.
- **Commits.** Committing work that was checked brings no new question, unless git formats the files while you commit: they are then saved anew, and the question comes once more.

Three lines are for you alone, and cost no tokens:

- **A check that still fails.** When Claude ends its turn, the last test run failed and its message does not say so, you read that none has passed since, unless the code changed after that run. It comes once in each session until one passes, and the same for a type check, lint or build.
- **Weaker tests.** When a change has fewer tests, skips some, leaves an `only` in, or keeps its tests but drops three assertions or more, you get the counts. It can be right, so nothing is blocked: look at them before you accept it.
- **A large change.** Past 400 changed lines you read, once, that it is easier to review in parts.

One is for both of you, when Claude goes round in circles: after the same check failed three times with the same error, Claude is told to stop and ask you, and you read how `/rewind` takes you back.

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

The notes are in `.archkeeper/local/checks.json`, on your computer and out of git: the last 40 runs with the time, the kind and the result. They hold no words of a command and no output: that is read once, on your computer, and not kept. After a command that passed, Claude does not wait for the note. While one is being written, an empty file in `.archkeeper/local/noting/` says so, and the end of a turn waits for it, at most 3.5 seconds.

## Known limits

**It knows that a check passed, not whether the check tests the right thing.** Run the "Check it yourself" step.

- It sees only what Claude runs with its Bash tool, not what you run in a terminal of your own. On Windows, it does not see a test that Claude runs through its PowerShell tool.
- A pipe hides the result, as in `npm test | tail`. So does a command after `;`, as in `make test; git status`. When the output shows a test runner's own count of failed tests, and no passed run below it, the run counts as failed. Otherwise, and for a run in the background or in a container started with `-d`, it counts as passed, so the hook stays quiet. But it never settles a run that failed. A line that begins with `set -o pipefail` has a clear result.
- A narrower run of the same kind settles a wider one: after `npm test` failed, a passing `npm test -- cart` is enough, though another test may still fail.
- It does not see a test inside `output=$(npm test)`, nor one that is a container of its own, as in `docker compose run --rm test`. Name the second under `checks`, as above.
- It misses "It works now", "The fix works" and the like. It then asks about the change as if Claude had claimed nothing, and about a small one not at all.
- It understands English only, so it can miss a claim or a "not run" in another language.
- The report itself is asked for, never checked.
- Your own uncommitted edits count as changes too.
- It cannot tell which of two sessions in one folder changed a file. Once one of them ran a check, it does not ask the other for one. Otherwise its question says that another session worked there in the last hour.
- Right after the setup, or the update that brought this, it says nothing until Claude has run its first command.
- With `proof` off and feature memory or the test check on, the hook still starts after each command, and does nothing then.
- It needs a git repository with at least one commit, and stays quiet where the repository's own config makes git run a filter.
- It does not see merges, cherry-picks and reverts once they are committed, nor a commit in a command that failed after it, such as one followed by a push that was refused.

## Turn it off

```bash
npx archkeeper parts off proof
```

In a new project, `setup --parts -proof` leaves it out from the start.

Earlier versions had a hook of its own for this, for the feature notes and for the test check. If you took one of them out of `.claude/settings.json` by hand, it stays out after an update, and if you changed one, yours goes on alone. `update` says so and how to get the new one: delete the old hook if it is still there, then run

```bash
npx archkeeper parts on proof
```

The other two parts are `feature-memory` and `stop-check`. This brings back that one part; whatever else of archkeeper you deleted stays out.
