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

- 2026-12-30, PROPOSED, waits for the owner's yes: Fisher's exact test, two-sided, p below 0.05, decides the yes-or-no scenarios; the ranges stay for cost. The gate's sentence names every scenario that is worse. It replaces "decides nothing" in the first decision above. Why: with yes-or-no runs the ranges come apart only at 8 of 10 against 2, so a true 90% against 50% passes in 5 of 100 benchmarks; with Fisher in 30. Equal arms pass in at most 7 of 1,000 instead of 3.

## Done

- [x] `npm run bench -- verdict <file> [--chart <file.svg>]`: report, chart and refusals
- [x] The method in `benchmarks/scenarios/README.md`
- [x] The findings of the first review: starts, half pairs, left-out runs, exit code 2, the chart's margin and marks
- [x] Ready for the first paid run: a live start holds the judged scenarios only, says what 10 runs would cost and take, and `test/bench-rehearsal.test.ts` goes through the live path with a stand-in for Claude Code

## Next step

The owner says yes or no to the proposed rule, before the first paid run. With a yes: merge this branch, with its note in ADR-0018 and the two lines in the roadmap. With a no: close it, and the ranges stay.

## Gotchas / don't try again

- Dry runs of every scenario at once took a Mac to a load of 134. Use `--scenario <id>` and `--runs 1` there.
- A live start leaves `smoke` out, since the verdict refuses its lines. A dry run of everything still holds them.
- One run that does not count leaves 9 of the 10 a verdict takes. The start that makes up for it has to run on the same commit, so `main` may not move in between.
- The script cannot see that a whole start was left out of a joined file, and lines taken off the end of a start look like one that ended early. Only publishing every start shows that.

## Open questions

- For the owner: yes or no to the proposed rule. Two things it does not change:
  - `tokens-and-cost` can hardly come out better, since the kit adds text and does nothing for this task. So the gate really asks for 2 of the other 3.
  - If Claude Code alone succeeds in 6 of 10 runs or more, the scenario cannot come out better, however well the kit does.
