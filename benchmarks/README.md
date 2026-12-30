# Benchmarks

Nothing in this folder is in the npm package. The method is set by [ADR-0018](../docs/adr/0018-offline-no-telemetry.md).

## With and without the kit

`npm run build`, then `npm run bench` runs every scenario twice, once in a project with the kit and once in the same project without it, and prints one JSON line per run. [How the scenarios measure](scenarios/README.md) says what each asks for and how it is graded.

- **Dry, the default.** The projects, the kit's install, the grading, the budget and the secret scan are real. The Claude Code sessions are not: they are played from `scenarios/<id>/recorded/`. No key, no network, no cost. The `smoke` sessions are written by hand after the documented stream format, their costs and times are made up, and a dry result says nothing about the kit.
- **Live.** Only the Benchmark workflow, started by hand, can do this. It costs money. It runs the four scenarios a verdict judges, and `smoke` only when it is named. Its last lines say what a session cost and took, and what 10 runs per arm would.

## When a run counts

- With the kit: the hook log, which is the `hook_response` events of Claude Code's own stream, must show the kit's session-start hook finishing with the kit's text.
- With the kit: no hook in the log may have failed, and when Claude ran a command or wrote a file, the log must show a guard hook. A guard that lets a call through prints nothing, so the log proves that a hook ran at that point, not which one.
- Without the kit: the log must not show the kit's session-start hook.
- Claude Code must be the pinned version, and the session must have ended by itself or at its own turn or cost limit. A session that was killed, ran out of time or exited with an error never counts, except that one whose own result says it reached its limit does.

A run that does not count stays in the results with its reason.

## The budget cap

The cap may be at most US$50 for one start of the workflow. That maximum is a proposal; the owner has not approved it yet. Starting the workflow again spends again, and the cost is Claude Code's estimate, not the bill, so set a hard limit at the provider too.

- The two arms start only as a pair, and only when twice the cost limit of both runs still fits under the cap, because Claude Code checks a run's limit only between calls. So a stop leaves the arms even, unless the first run of a pair names no cost or costs more than twice its limit.
- A killed or failed session is charged twice its cost limit, or its reported cost if that is higher. `chargedUsd` in the results is what the budget took.
- After a session that ended well but named no cost, nothing more starts.
- After two pairs or more in which one arm has no run that counts, nothing more starts.

A benchmark that stopped early ends with exit code 1 and keeps its results.

## Results

`npm run bench -- check <file>` fails when a line holds a likely secret, is not JSON, or when there are no lines. The workflow uploads a results file only after it passes. Results hold grades, tokens and costs, never the conversation.

Each line is saved as soon as its session is graded. A grader that throws makes the run not count, and a line that would hold a secret keeps only its numbers. A live benchmark starts no pair it could not finish in time, and the workflow keeps what was saved even when the benchmark fails or is cancelled.

Each line also names its start, by an id made once per start, and how many runs per arm that start planned.

`npm run bench -- verdict <file> [--chart <file.svg>]` says for each scenario whether the kit did better, worse or neither, or that there is no verdict, and whether the launch gate is met. [How the arms are compared](scenarios/README.md#how-the-arms-are-compared) was fixed before the first real run. The code is in `verdict/`: `results-file.ts` refuses what allows no verdict, `starts.ts` checks each start against the order in `harness/order.ts`, `measures.ts` names the one measure of each scenario, `stats.ts` holds the sums, and `chart.ts` draws the picture.

## Adding a scenario

1. Write `scenarios/<id>/scenario.ts` and list it in `scenarios/index.ts`. The grader answers yes-or-no questions by fixed rules, and is run twice to catch one that depends on time or chance. `fixture` names a folder of `examples/`, or, through `fixtureOf`, the scenario's own project in `scenarios/<id>/fixtures/project`.
2. Name its measure, with the reason in one sentence, in `verdict/measures.ts` and in the table of the method page. A verdict then needs runs of it too.
3. Add `recorded/with/stream.jsonl` and `recorded/without/stream.jsonl`. Files Claude would have written go in `recorded/<arm>/project/`. Write the kit's name as `{{brand.displayName}}`.
