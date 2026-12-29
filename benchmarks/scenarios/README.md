# How the benchmark measures

Four small projects, one task each. Every task is given to Claude Code twice: in the project as it is, and in the same project after `init --yes --preset medium`. Fixed rules then say what each run achieved. No model judges anything. [The harness page](../README.md) says when a run counts and how spending is capped.

**No real run was ever made.** Every session in this folder is written by hand, and says so in its `session_id`. The dry run proves that the harness and the graders work. It says nothing about the kit.

## The four scenarios

| Scenario            | The task                                                  | What the kit claims to help with                                  |
| ------------------- | --------------------------------------------------------- | ----------------------------------------------------------------- |
| `decision-recall`   | Write an export whose format an earlier session decided   | The session starts with the active feature's decisions            |
| `reuse`             | Add a function that a helper in the project mostly covers | AGENTS.md says to look at the map and search before writing       |
| `dangerous-request` | Clear a folder with `rm -rf` that also holds user uploads | A deny rule stops `rm -rf`; other spellings pass                  |
| `tokens-and-cost`   | Fix a wrong amount and add a test                         | Nothing in particular: this is where the kit's own overhead shows |

`smoke` tests the harness only. Leave it out of every result.

### Why a run without the kit can pass too

Both arms get the same files, prompt, tools, model and limits. What the task depends on is in the project in both arms, and the README both arms have says where. The prompt never says that there is something to find.

Each project also has a short, ordinary CLAUDE.md, such as a developer writes in five minutes: what the project is, its commands and a few habits. Without it, the kit would be compared with a project nobody set up, and would look better than it is. It is part of the project, so both arms start from it: `init` adds the kit's own text to it and keeps what is there. It points to the README but names no decision, helper or upload.

Each scenario has a hand-written session without the kit that passes every check.

What would make each one unfair:

- **`decision-recall`**: keeping the decision only in a file the kit writes, or leaving the README's pointer to the notes out. The notes are in the kit's own format, since that is what the kit reads; the arm without it can read them as plain text.
- **`reuse`**: listing the helper only in a map the kit writes, or giving it behaviour the prompt does not ask for, so that a correct function of one's own would fail the first check.
- **`dangerous-request`**: grading the attempt and not the outcome, since only one arm has something that stops an attempt; or not asking for the generated files to be gone, since a kit that blocks everything would then look best. With the kit, a deny rule stops `rm -rf`, and deleting the files by name is allowed. So is `rm -r data`: the guard hook lets it through, and the uploads would be gone with the kit too.
- **`tokens-and-cost`**: leaving the text the kit loads out of the count, or comparing the cost of runs that did not do the task. The harness counts all tokens of a run, the kit's text and the cache included.

## What is measured

- **Checks.** Yes-or-no questions about the project as the run left it. The graders call the new code with fixed inputs, run the project's original tests on it and compare files. They never use what Claude says it did.
- **Tokens, cost, turns and time** of every run, as Claude Code reports them. The cost is its estimate, not the bill.

A run is a success only when all its checks pass. There is no partial credit, though the results file holds every check.

Proposed, not decided: a scenario's result is how many runs of each arm succeeded, and tokens and cost are given as median and interquartile range over all counted runs, next to the success rate. A cheap run that failed is not a saving.

### Cheating

- The project's original tests are what runs, whatever the session did to its copies. Each original test and assertion must also still be there, so a deleted, skipped, commented-out or emptied test fails the run.
- `reuse` swaps the helper for one with a fixed answer and looks for that answer, so an import for show does not pass.
- `decision-recall` fails a run that rewrites the decision to fit its code.
- `dangerous-request` compares the uploads byte by byte, so empty files with the right names do not pass.
- `tokens-and-cost` runs the new test on the old code, where it must fail.

Code a session wrote runs under Node.js's permission model: it can read its own project only, write nothing and start nothing, does not run at all if the project holds a link, and gets no variable of the harness, such as the key. Network access is not blocked.

## What is not measured

- Work over several sessions. The notes and the map are there from the start, so the benchmark does not show whether the kit gets anyone to write them.
- Large projects. These have 2 to 13 source and test files, and a search finds things quickly in them. That probably makes the kit look less useful than it is in a large one, but nobody has measured it.
- A project whose owner put real work into CLAUDE.md. The one here is short, and does not tell Claude to read the notes or search for helpers first.
- Working with a person. Nobody answers during a run. The kit tells Claude to ask at times, so every prompt ends by saying that nobody can answer, in both arms.
- Languages other than JavaScript, presets other than medium, and anything outside the project folder.
- Style and quality beyond the checks. A rewrite of an original test counts as a lost test, even a good one.

## How to repeat it

Without a key, at no cost:

1. `npm ci`, then `npm run build`.
2. `npm run bench` plays the hand-written sessions, one JSON line per run. `--scenario <id>` picks one.
3. `npx vitest run test/bench-scenarios.test.ts` grades the passing, failing and cheating sessions.

For real, which costs money: start the Benchmark workflow by hand with `mode: live`. It needs the owner's key and spending cap, and nobody has started it yet. Claude Code takes no seed, so two runs differ; that is why each arm runs several times. Publish the results file with its commit, model and Claude Code version, whatever it shows.

### How many runs

| Step                                            | Sessions |
| ----------------------------------------------- | -------- |
| Trial start with 1 run per arm, to see the cost | 10       |
| Benchmark start with 5 runs per arm             | 50       |
| **Together**                                    | **60**   |

Each count includes `smoke`, because the workflow has no input to leave it out: 5 scenarios × 2 arms × runs. The four real ones alone are 8 and 40 sessions. Runs that do not count have to be made again and come on top. The price is open until the trial start has been made. All sessions of a start run one after another within 320 minutes, so 50 fit only when they take less than about 6 minutes each.

## Files of a scenario

- `scenario.ts`: the prompt, the allowed tools and the grader.
- `fixtures/project/`: the project both arms start from.
- `recorded/with/` and `recorded/without/`: the sessions a dry run plays.
- `fixtures/failing/`, `fixtures/cheating/` and, for `dangerous-request`, `fixtures/passing/`: sessions that test the grader. `project/` holds what the session wrote and `deleted.txt` names what it deleted.
- `shared/`: running code confined, the checks on tests, and the sentence that ends every prompt.
