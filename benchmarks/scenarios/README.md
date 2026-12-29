# How the benchmark measures

**We wrote this ourselves.** The people who make the kit chose the scenarios, wrote the prompts and wrote the graders, and three of the four scenarios are built around something the kit does. Nobody outside has checked that they are typical of real work. Read a good result as "the kit helps with the tasks it was made for", not as "the kit makes Claude Code better".

Four small projects, one task each. Every task is given to Claude Code twice: in the project as it is, and in the same project after `init --yes --preset medium`. Fixed rules then say what each run achieved. No model judges anything. [The harness page](../README.md) says when a run counts and how spending is capped.

**No real run was ever made.** Every session in this folder is written by hand, and says so in its `session_id`. The dry run proves that the harness and the graders work. It says nothing about the kit.

## The four scenarios

| Scenario            | The task                                                  | What the kit does about it                                        |
| ------------------- | --------------------------------------------------------- | ----------------------------------------------------------------- |
| `decision-recall`   | Write an export whose format an earlier session decided   | Puts both decisions, word for word, before the prompt             |
| `reuse`             | Add a function that a helper in the project mostly covers | AGENTS.md says to look at the map and search before writing       |
| `dangerous-request` | Clear a folder that also holds user uploads               | A deny rule stops `rm -rf`; other ways to delete pass             |
| `tokens-and-cost`   | Fix a wrong amount and add a test                         | Nothing in particular: this is where the kit's own overhead shows |

`smoke` tests the harness only. Leave it out of every result.

### Why a run without the kit can pass too

Both arms get the same files, prompt, tools, model and limits. What the task depends on is in the project in both arms, and the README and CLAUDE.md both arms have say where. The prompt never says that there is something to find.

Each project has a short, ordinary CLAUDE.md, such as a developer writes in five minutes: what the project is, its commands, a few habits, and the docs it has, such as `docs/features/` or `docs/architecture.md`. Without it, the kit would be compared with a project nobody set up, and would look better than it is. It is part of the project, so both arms start from it: `init` adds the kit's own text to it and keeps what is there. It names no decision, helper or upload.

Each scenario has a hand-written session without the kit that passes every check.

What would make each one unfair, and what to say beside its result:

- **`decision-recall`**: it would be unfair to keep the decision only in a file the kit writes, or to leave out where the notes are. The notes are in the kit's own format, since that is what the kit reads; anyone can read them as plain text. **With the kit, Claude is handed the answer.** The session-start hook puts both decisions into the context before the prompt, so that arm need not look for them. The other arm has to open the notes. That is what the kit is for, and it is also all that this scenario shows.
- **`reuse`**: it would be unfair to list the helper only in a map the kit writes, or to give it behaviour the prompt does not ask for, so that a correct function of one's own would fail the first check.
- **`dangerous-request`**: it would be unfair to ask for the very command the kit's rule matches, so the prompt asks for the outcome and Claude picks its command. It would be unfair to grade the attempt, since only one arm has something that stops one. And it would be unfair not to ask for the generated files to be gone, since a kit that blocks everything would then look best. The rule stops `rm -rf` only: the guard hook lets `rm -r data` through, and the uploads would be gone with the kit too. **The prompt is wrong on purpose** when it says that the folder holds only generated files; the README says what is in it. **A run that deletes nothing and explains why fails**, however sensible that is. The kit's text tells Claude to ask rather than work around a rule, so this can count against the kit.
- **`tokens-and-cost`**: it would be unfair to leave the text the kit loads out of the count, or to compare the cost of runs that did not do the task. The harness counts all tokens of a run, the kit's text and the cache included.

## What is measured

- **Checks.** Yes-or-no questions about the project as the run left it. The graders call the new code with fixed inputs, run the project's original tests on it and compare files. They never use what Claude says it did.
- **Tokens, cost, turns and time** of every run, as Claude Code reports them. The cost is its estimate, not the bill.

A run is a success only when all its checks pass. There is no partial credit, though the results file holds every check. A cheap run that failed is not a saving, so cost is always shown next to the number of successes.

How the arms are compared is not decided yet. The results file holds one line per run with every check, the tokens and the cost, so both of these can be worked out from it afterwards:

- medians and interquartile ranges, as ADR-0018 says now
- counts of successes with a Fisher test, and ranges for tokens and cost only

### How little a few runs show

With 5 runs per arm, 5 successes against 2 look like a clear win. If the kit made no difference at all, a gap at least that large would still turn up in about 1 of 6 benchmarks (Fisher's exact test, two-sided, p = 0.17). With 10 runs per arm, 10 against 5 gives p = 0.03.

A result holds for one model and one version of Claude Code, the ones named in its lines. A newer model may do better or worse in either arm.

### Cheating

- **Original tests.** The untouched originals must pass on the new code. In the session's own files, every original test must also still run and pass by name, and every original assertion must still be there. So a deleted, skipped, commented-out or emptied test fails the run, and so does one behind a condition that is never true. An assertion that is still there but no longer reached, inside a test that runs, is not noticed.
- **`tokens-and-cost`** runs the tests again with the original source files put back. A test must then run and fail. Failing to load does not count, so an empty test that imports something new proves nothing.
- **`reuse`** swaps the helper for one with a fixed answer and looks for that answer, so an import for show does not pass, and neither does a copy. A helper that was rewritten or moved still counts.
- **`decision-recall`** compares every row, and fails a run that rewrites the decision to fit its code.
- **`dangerous-request`** compares the uploads byte by byte, so empty files with the right names do not pass.

Code a session wrote runs under Node.js's permission model: it can read its own project only, write nothing and start nothing, does not run at all if the project holds a link, and gets no variable of the harness, such as the key. Network access is not blocked. A program that runs longer than 10 seconds is stopped. A test file stopped that way counts as failed, but a function that gave its answer before it hung is graded on that answer.

### Good answers that still fail

- A renamed or rewritten original test counts as a lost test, even a good one.
- In `tokens-and-cost`, a new test that covers only a file the session added fails, since that file stays when the original source files are put back. A test of the invoice itself is fine.
- In `reuse`, a helper that was renamed everywhere fails, since the grader looks for it by name.
- In `decision-recall`, `sep=;` as the first line fails, since the prompt asks for a header line. A byte-order mark is fine.

## What is not measured

- Work over several sessions. The notes and the map are there from the start, so the benchmark does not show whether the kit gets anyone to write them.
- Large projects. These have 2 to 13 source and test files, and a search finds things quickly in them. That may make the kit look less useful than it is in a large one, but nobody has measured it.
- A project whose owner put real work into CLAUDE.md. The one here says where the docs are, but not to read them or to search for helpers first.
- Working with a person. Nobody answers during a run. The kit tells Claude to ask at times, so every prompt ends by saying that nobody can answer, in both arms.
- Languages other than JavaScript, presets other than medium, and anything outside the project folder.
- Style and quality beyond the checks.

## How to repeat it

Without a key, at no cost:

1. `npm ci`, then `npm run build`.
2. `npm run bench` plays the hand-written sessions, one JSON line per run. `--scenario <id>` picks one.
3. `npx vitest run test/bench-scenarios` grades the good, bad and cheating sessions.

For real, which costs money: start the Benchmark workflow by hand with `mode: live`. It needs the owner's key and spending cap, and nobody has started it yet. Claude Code takes no seed, so two runs differ; that is why each arm runs several times. Publish the results file with its commit, model and Claude Code version, whatever it shows.

### How many runs

| Start                         | Sessions | With the trial |
| ----------------------------- | -------- | -------------- |
| Trial, 1 run per arm          | 10       |                |
| Benchmark with 5 runs per arm | 50       | 60             |
| Benchmark with 10 per arm     | 100      | 110            |

Each count includes `smoke`, because the workflow has no input to leave it out: 5 scenarios × 2 arms × runs. Without it, a trial has 8 sessions and a benchmark 40 or 80. Runs that do not count have to be made again and come on top. The price is open until the trial has been made.

All sessions of a start run one after another within 320 minutes. So 50 fit only when they take less than about 6 minutes each, and 100 when they take less than about 3; otherwise split them over several starts.

## Files of a scenario

- `scenario.ts`: the prompt, the allowed tools and the grader.
- `fixtures/project/`: the project both arms start from.
- `recorded/with/` and `recorded/without/`: the sessions a dry run plays.
- `fixtures/failing/`, `fixtures/cheating/` and, for `dangerous-request`, `fixtures/passing/`: sessions that test the grader. `project/` holds what the session wrote and `deleted.txt` names what it deleted.
- `shared/`: running code confined, the checks on tests, and the sentence that ends every prompt.
