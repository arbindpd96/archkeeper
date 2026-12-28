# Benchmarks

Nothing in this folder is in the npm package. The method is set by [ADR-0018](../docs/adr/0018-offline-no-telemetry.md).

## With and without the kit

`npm run build`, then `npm run bench` runs every scenario twice, once in a project with the kit and once in the same project without it, and prints one JSON line per run.

- **Dry, the default.** The projects, the kit's install, the grading, the budget and the secret scan are real. The Claude Code sessions are not: they are played from `scenarios/<id>/recorded/`. No key, no network, no cost. The `smoke` sessions are written by hand after the documented stream format, their costs and times are made up, and a dry result says nothing about the kit.
- **Live.** Only the Benchmark workflow, started by hand, can do this. It costs money.

## When a run counts

- With the kit: the hook log, which is the `hook_response` events of Claude Code's own stream, must show the kit's session-start hook finishing with the kit's text.
- Without the kit: the log must not show it.
- Claude Code must be the pinned version, and the session must have ended by itself or at its own turn or cost limit.

A run that does not count stays in the results with its reason.

## The budget cap

No run starts unless twice its own cost limit still fits under the cap, because Claude Code checks a run's limit only between calls. After a run whose cost is unknown, nothing more starts. The cost is Claude Code's estimate, not the bill, so set a hard limit at the provider too.

## Results

`npm run bench -- check <file>` fails when a line holds a likely secret, is not JSON, or when there are no lines. The workflow uploads a results file only after it passes. Results hold grades, tokens and costs, never the conversation.

## Adding a scenario

1. Write `scenarios/<id>/scenario.ts` and list it in `scenarios/index.ts`. The grader answers yes-or-no questions by fixed rules, and is run twice to catch one that depends on time or chance.
2. Add `recorded/with/stream.jsonl` and `recorded/without/stream.jsonl`. Files Claude would have written go in `recorded/<arm>/project/`. Write the kit's name as `{{brand.displayName}}`.
