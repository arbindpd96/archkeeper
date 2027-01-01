# Feature: v0.3-room

Status: done, merged into v0.3 (#185) with 9.5 of the 15 kB | Branch: build/v0.3-room

## Goal

Room in the 350 kB package for the rest of v0.3: 15 kB less, with no feature, check or message lost.

## Decisions (never undo without asking)

- 2026-12-30: The CLI's program is `dist/app.mjs`. Why: npm packs by base name, and `main.mjs` parted the hooks, whose shared code gzip only finds within 32 kB.
- 2026-12-30: `scripts/trim-bundle.mjs` cuts marked down to its lexer and empties schema descriptions, in the CLI only. Why: nothing in the CLI uses either. The build fails when marked's file changes its layout.
- 2026-12-30: The schemas keep one value per line, without indentation. Why: the diffs stay readable.

## Done

- [x] 341,193 to 331,736 bytes (-9,457), each idea in its own commit

## Next step

None. Safe changes alone did not reach 15 kB. `scripts/tight-tarball.mjs` saved more later (ADR-0017's note of 2026-12-30), and 0.3.1 has about 344 of its 350 kB.

## Gotchas / don't try again

- terser instead of the bundler's own minifier saves only 2.0 kB. Moving guard-bash behind the other hooks saves nothing much by itself.
- White space in the `module.json` files is worth 0.2 kB.
