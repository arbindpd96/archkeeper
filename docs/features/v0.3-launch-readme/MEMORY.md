# Feature: v0.3-launch-readme

Status: in progress | Branch: docs/v0.3-launch-readme

## Goal

The README a stranger reads at the public launch: what it does for them in 20 seconds, how to start in a minute, the rest as links into `docs/`.

## Decisions (never undo without asking)

- 2026-12-30: The README gives the agents with the team settings, and design tokens with the hint, one line each; their sections, under the names the demo tapes use, are in `docs/features.md`. Why: the owner found the README too long and cluttered, and `npm run demos` accepts a GIF in a linked docs page.
- 2026-12-30: The README says that the effect on Claude's work is not measured yet. Why: no real benchmark run was made. The chart's place is an HTML comment, which no reader sees.
- 2026-12-30: The limits of the guards stay visible, not folded into a question. Why: people must see them before they rely on the guards.
- 2026-12-30 (review): The README says "for any project, with extra rules for TypeScript, JavaScript and Python". Why: `init` works without them too, and a list of languages sends others away.
- 2026-12-30 (review): The links to the three blog posts stay. Why: the owner updates the posts on the day 0.1.0 is out; until then they say that it is not released.
- 2026-12-30 (second reading): The README says that the guards don't see Claude Code's PowerShell tool on Windows. Why: it also says that archkeeper works on Windows, and a reader would take the guards as part of that.
- 2026-12-30 (second reading): `--dry-run` stands beside the first command, and the page says to commit the new files. Why: a stranger wants to look first, and a setup that is not committed helps only one person.

## Done

- [x] README and `docs/features.md`, with the numbers measured by `benchmarks/lightness.mjs` on 2026-12-30.

## Next step

Once #210 is in `feat/v0.3-integration`: merge that branch in once and measure the Lightness table again. Before the launch: add the GIFs of #212 to their sections in `docs/features.md`, and put the benchmark chart after the Lightness table.
