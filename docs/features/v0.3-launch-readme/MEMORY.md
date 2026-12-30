# Feature: v0.3-launch-readme

Status: in progress | Branch: docs/v0.3-launch-readme

## Goal

The README a stranger reads at the public launch: what it does for them in 20 seconds, how to start in a minute, the rest as links into `docs/`.

## Decisions (never undo without asking)

- 2026-12-30: The README gives agents, team settings, design tokens and the hint one line each; their sections, under the names the demo tapes use, are in `docs/features.md`. Why: the owner found the README too long and cluttered, and `npm run demos` accepts a GIF in a linked docs page.
- 2026-12-30: The README says that the effect on Claude's work is not measured yet. Why: no real benchmark run was made. The chart's place is an HTML comment, which no reader sees.
- 2026-12-30: The limits of the guards stay visible, not folded into a question. Why: people must see them before they rely on the guards.

## Done

- [x] README and `docs/features.md`, with the numbers measured by `benchmarks/lightness.mjs` on 2026-12-30.

## Next step

Before the launch: merge #202, #210, #214 and #217 first, measure the Lightness table again, add the GIFs of #212 to their sections in `docs/features.md`, and put in the benchmark chart.
