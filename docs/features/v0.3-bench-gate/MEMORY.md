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
- 2026-12-30: Every results line also names its start and the planned runs per arm, and the verdict checks each start against the harness's fixed order. Why: with all starts taken together, one could fill the gaps of another. A half pair at the end of a start is left out with its reason; anything missing earlier refuses the file.
- 2026-12-30: More than 2 runs of an arm that do not count, over all starts, and the scenario has no verdict (the manager). Why: a kit that makes sessions hang would lose its worst runs and look better for it.
- 2026-12-30: A start that planned 1 run per arm is the trial and is refused. Why: no extra switch that somebody could forget. A start that makes up for lost runs therefore needs at least 2.

## Done

- [x] `npm run bench -- verdict <file> [--chart <file.svg>]`: report, chart and refusals
- [x] The method in `benchmarks/scenarios/README.md`
- [x] The findings of the first review: starts, half pairs, left-out runs, exit code 2, the chart's margin and marks
- [x] Ready for the first paid run: a live start holds the judged scenarios only, says what 10 runs would cost and take, and `test/bench-rehearsal.test.ts` goes through the live path with a stand-in for Claude Code

## Next step

A reviewer checks the difference and looks at a chart in a browser, in light and dark mode. Then the owner answers the question below, before the first paid run.

## Gotchas / don't try again

- Dry runs of every scenario at once took a Mac to a load of 134. Use `--scenario <id>` and `--runs 1` there.
- A live start leaves `smoke` out, since the verdict refuses its lines. A dry run of everything still holds them.
- One run that does not count leaves 9 of the 10 a verdict takes. The start that makes up for it has to run on the same commit, so `main` may not move in between.
- The script cannot see that a whole start was left out of a joined file, and lines taken off the end of a start look like one that ended early. Only publishing every start shows that.

## Open questions

- For the owner: can the gate work as accepted?
  - `tokens-and-cost` can hardly come out better, since the kit adds text and does nothing for this task. So the gate really asks for 2 of the other 3.
  - A yes-or-no scenario is better only with at least 8 of 10 successes against at most 2. With true rates of 90% and 50% that happens in 5 of 100 benchmarks. If Claude Code alone often succeeds, the gate cannot be met, however well the kit does.
  - What I would choose: keep the ranges for cost, and for yes-or-no scenarios let Fisher's exact test decide (p below 0.05, in the kit's favour, with 10 runs per arm). 9 against 3 or 10 against 5 would then count. That is weaker proof per scenario, so scenarios that are worse should be named in the same sentence as the gate. It needs a note in ADR-0018, before the first run.
