# Feature: v0.3 M6, the benchmark's verdict and chart

Status: in progress | Branch: feat/v0.3-bench-gate

## Goal

Before the first paid run, fix in public how the arms are compared. Done means a script turns a results file into a verdict and a chart, refuses what allows none, and never lets made-up data pass as a result. No real run belongs to this.

## Decisions (never undo without asking)

- 2026-12-30: The gate stays as ADR-0018 has it: at least 2 scenarios better, with interquartile ranges that do not overlap (the manager). Fisher's exact test stands beside it and decides nothing.
- 2026-12-30: One measure per scenario, in `benchmarks/verdict/measures.ts`: success for `decision-recall`, `reuse` and `dangerous-request`, cost for `tokens-and-cost`. Why: with several measures one could pick the one that fits.
- 2026-12-30: A failed run in `tokens-and-cost` ranks as dearer than any other. Why: leaving it out would compare different kinds of runs, and failing cheaply is no saving.
- 2026-12-30: Quartiles are the medians of the two halves, without the middle run when the number is odd. Why: with 10 runs each end is a run that happened, and anyone can check it by hand. Ranges that touch overlap.
- 2026-12-30: All four scenarios must be in the file, with 10 runs per arm that count. Why: a verdict without one could hide a bad result, and 10 is the number in the roadmap.
- 2026-12-30: Every results line carries `madeUp` and `date`, and a line without them is refused. A dry run is made up too, whatever its session id says. No real run exists, so no old file breaks.
- 2026-12-30: The runs of the trial start are published but never judged. Why: it is there to find faults in the harness, and deciding that later would be a choice after the results.

## Done

- [x] `npm run bench -- verdict <file> [--chart <file.svg>]`: report, chart and refusals
- [x] The method in `benchmarks/scenarios/README.md`

## Next step

A reviewer reads the statistics and looks at a chart in a browser, in light and dark mode. Then the owner answers the question below, before the first paid run.

## Gotchas / don't try again

- Dry runs of every scenario at once took a Mac to a load of 134. Use `--scenario <id>` and `--runs 1` there.
- The workflow always runs `smoke`, and the verdict refuses its lines: take them out of a copy.
- The script cannot see that a whole start was left out of a joined file. Only publishing every start shows that.

## Open questions

- For the owner: can the gate work as accepted?
  - `tokens-and-cost` can hardly come out better, since the kit adds text and does nothing for this task. So the gate really asks for 2 of the other 3.
  - A yes-or-no scenario is better only with at least 8 of 10 successes against at most 2. With true rates of 90% and 50% that happens in 5 of 100 benchmarks. If Claude Code alone often succeeds, the gate cannot be met, however well the kit does.
  - What I would choose: keep the ranges for cost, and for yes-or-no scenarios let Fisher's exact test decide (p below 0.05, in the kit's favour, with 10 runs per arm). 9 against 3 or 10 against 5 would then count. That is weaker proof per scenario, so scenarios that are worse should be named in the same sentence as the gate. It needs a note in ADR-0018, before the first run.
