# ADR-0017: Lightness budgets as a CI contract

- Status: accepted
- Date: 2026-10-09
- Deciders: arbindpd96 (owner)
- Supersedes: none

## Context

'Small projects stay light' is a differentiator (handoff §3 #5) and the owner's direction (ADR-0003). The claim is only credible if it is measured on every change.

Always-on context comes from more than instruction files. SessionStart `additionalContext` is injected every session and survives compaction re-injection, so a budget that ignores it would understate the real cost.

## Decision

`budgets.json` is the single source for these budgets:

- tarball 300 kB or less (350 kB from v0.2, see the note of 2026-12-29; 360 kB from v0.4, see the note of 2027-01-01; 430 kB from v0.5, see the last note of 2027-01-02)
- 0 runtime dependencies
- each hook bundle 30 kB or less (40 kB from v0.2, see the note of 2026-12-29; `budgets.json` names those with a limit of their own)
- hook p95 latency 200 ms or less on ubuntu CI (Windows is reported, not gated)
- warm `init` under 2 s
- always-on context per preset, counted as chars/4: 1.5k tokens for small, 3k for medium and 4.5k for full

Always-on context covers:

- CLAUDE.md and its resolved imports
- rules without `paths`
- the descriptions of model-invocable skills
- the preset's SessionStart output, counted at its cap (1,200 / 3,000 / 4,000 chars)

CI fails when a budget is exceeded, and raising a budget needs an ADR note. The README presets and Lightness tables are generated from the measurements.

The first three budgets are enforced from v0.0 by `scripts/check-package.mjs` (in `npm run check` and the CI `Package checks` job, which also writes the sizes to the job summary). The latency, `init` and context budgets join `budgets.json` with the features they measure.

## Consequences

- Features compete for budget, so heavy features must be opt-in, path-scoped, or excluded from model invocation.
- Any new hook that injects context every session must declare a cap and fit within the budget.
- Budgets may be tuned after real measurement, with an ADR note each time.

## Alternatives considered

- **Unenforced README claims.**
- **Counting only instruction files.** Understates the context that hooks inject.
- **Judging weight case by case in review.**

## Notes

- **2026-10-10, v0.1 M4: guard-bash gets its own bundle budget of 120 kB** (`budgets.json` `hookBundle.overrides`); every other hook keeps 30 kB. Signed off by the owner on 2026-10-17, when #30's 30 kB became per-hook budgets ([v0.1-m4-safety memory](../features/v0.1-m4-safety/MEMORY.md)).
  - Measured: the faithful port of this repository's hardened guard (#31, the #65 hardening and the R3 review rules) bundles to 109.7 kB as built, 102.3 kB without comments, 79.2 kB minified with its names kept and 54.0 kB fully minified. No build reaches 30 kB without dropping rules; the reference guard itself bundles to 91.6 kB.
  - Hook bundles stay unminified. They are committed in users' repositories, so a readable file keeps the guard auditable and each kit update's diff reviewable, and a stack trace from a user's machine points at readable code. Minifying saved no measurable latency: 36 ms p50 and 43 ms p95 either way, against the 200 ms latency budget.
  - The tarball stays far inside its 300 kB budget, since the bundle compresses to about 32 kB.
  - Current size, after the M4 review rounds added the guard-file, decoded-script and git-writer rules: 115.9 kB as built without JSDoc (`hookBuilds` drops it), measured 2026-10-11. The owner signed off this number against the 120 kB budget on 2026-10-17.
- **2026-12-28, v0.1 M7: the CLI bundle drops JSDoc too**, as the hook bundles have since M4. No budget changes.
  - Measured: the tarball goes from 290.6 kB to 248.6 kB of its 300 kB, and `dist/main.mjs` from 770.0 kB to 645.0 kB (202.2 kB to 160.4 kB gzipped). Most of it was the JSDoc of inlined libraries, such as commander.
  - The code is the same with comments left out, and stays unminified for readable stack traces. Comments marked as legal (`/*!`, `@license`) stay. marked's copyright header has no such mark and goes, but `dist/THIRD_PARTY_LICENSES.md`, which ships and is byte for byte the same, holds its full license.
- **2026-12-29, v0.2: the CLI is minified, the tarball may be 350 kB and each hook bundle but guard-bash 40,000 bytes.** Proposed on 2026-12-28 and approved by the owner on 2026-12-29, for v0.2 only: 0.1.0 keeps 300 kB and 30 kB. Why: with `doctor` in, the v0.2 features no longer fit in 300 kB, and the shared hook runtime had no room for a security fix ([v0.2-smaller-cli memory](../features/v0.2-smaller-cli/MEMORY.md)).
  - Measured on macOS at 64c06ac, with `doctor` in. CI has measured about 1.4 kB more. "Drafts" is what #120, #122, #124 and #126 add together, each built against its own base. Startup is the p50 of 40 runs of `--version`; the last row was not timed.

    | `dist/main.mjs`                  | Tarball  | Raw      | Gzipped  | Drafts  | With drafts | Startup |
    | -------------------------------- | -------- | -------- | -------- | ------- | ----------- | ------- |
    | As it is                         | 293.4 kB | 797.6 kB | 205.3 kB | +8.7 kB | 302.2 kB    | 73 ms   |
    | Minified, every name kept        | 272.7 kB | 647.0 kB | 183.6 kB | +8.2 kB | 280.9 kB    | 73 ms   |
    | Minified, function names kept    | 246.5 kB | 512.1 kB | 157.4 kB | +7.6 kB | 254.2 kB    | 72 ms   |
    | Fully minified, class names kept | 238.6 kB | 468.6 kB | 149.4 kB | +7.4 kB | 246.0 kB    | 71 ms   |
    | Fully minified                   | 238.3 kB | 467.0 kB | 149.1 kB | +7.4 kB | 245.7 kB    | –       |

  - Chosen: fully minified with class names kept. The 0.3 kB keeps every error's `name`, which commander takes from its class. Hook bundles stay byte for byte as they are, unminified, since users commit and review them; `dist/main.mjs` is never committed.
  - Why 350 kB: v0.2 is estimated to end near 297 kB (289 to 309) and v0.3 near 322 kB (310 to 341). These are estimates, not measurements.
  - Why 40,000 bytes: format-on-edit is at 29,999 of its 30,000 bytes, stop-check at 29,996 and session-start at 28,279, so under the old cap a security fix in the runtime they share failed the build. guard-bash keeps its 120,000.
  - Cost: a `--debug` stack trace names functions as `Ji` and `DE`. Its message, error name and exit code are the same. The source map decodes each frame to its file and line. It was 2.3 MB (0.6 MB gzipped) then and is 2.7 MB on 2026-12-30, so from v0.2 each GitHub Release carries the source map of `dist/main.mjs` as an asset; it is not in the tarball (the owner, 2026-12-30). Building it leaves `dist/main.mjs` the same byte for byte, so it can also be rebuilt from a release's tag.
  - Alternatives, not taken:
    - **Keep function names.** Traces name functions as they do today, for 8.0 kB more. v0.3 is estimated to end near 334 kB (321 to 353), so 350 kB may not hold.
    - **Keep every name.** 34.1 kB more, and a cap near 400 kB.
    - **Keep 300 kB and minify fully.** v0.2's last merges may stop on size again, and v0.3's would.
    - **Change nothing.** The four drafts alone go over 300 kB.
    - **Keep 30,000 bytes per hook.** The next change to the shared hook runtime needs a decision first.
- **2026-12-30: the descriptions of the plugin's agents count as always-on context** (approved by the owner), as the descriptions of model-invocable skills do; `scripts/context-budget.mjs` counts them and the README's Lightness table shows them. They are 498 characters, 125 tokens in each preset, and no budget changes.
- **2026-12-30, v0.3: the CLI's program is `dist/app.mjs`, not `dist/main.mjs`**, and its source map `app.mjs.map`. npm packs by base name, and the old name stood between the hook bundles, whose shared code gzip only finds close by. No budget changes ([v0.3-room memory](../features/v0.3-room/MEMORY.md)).
- **2026-12-30: the size limit applies to the tarball a release uploads.** `scripts/tight-tarball.mjs` compresses npm's tarball again with libdeflate, about 10 kB smaller, and stops unless Node.js's zlib reads the same bytes from it. Only the tool's WebAssembly file is loaded, so it can change the size but never the content. The limit stays.
- **2027-01-01, v0.4: the tarball may be 360 kB, and from v0.5 one hook bundle for the end of a turn may be 60,000 bytes** (approved by the owner). No limit on always-on context changes.
  - Why 360 kB: with the `relaxed` permission preset (#303), the tarball had 348,854 of its 350,000 bytes on 1 January 2027. v0.4's new look in the terminal adds about 2.5 kB, and its new checks come on top. The tarball is everything `npx` downloads, since no dependency comes with it, and the new limit is 3% higher.
  - Why 60,000 bytes: three hooks run when Claude ends a turn, each with its own copy of the code they share. On 1 January 2027 they were `stop-check` with 39,120 bytes, `memory-stop` with 25,663 and `proof-stop` with 20,182, 84,965 together. With one bundle, Node.js starts once instead of three times, and Claude gets one message instead of up to three.
  - `budgets.json` gets the 360,000 now. The 60,000 go in with the bundle that needs them, as an override for that bundle alone. Every other hook bundle keeps its limit.
  - Estimated on 1 January, before [ADR-0024](0024-commands-live-in-the-project.md) and [ADR-0025](0025-the-name-is-final.md): v0.4 between 352 and 354 kB. Those two take about 7 kB out again, so v0.4 may stay under 350 kB, and the room is then for v0.5. Measured on 2 January 2027, after the clean-up of the whole code base and with the newer bundled libraries, but before the new look and before the code of those two goes: 350,210 bytes.
  - Alternatives, not taken:
    - **Keep 350 kB.** v0.4 may fit once the code that ADR-0024 and ADR-0025 name is out, but v0.5 would have hardly any room. Making the three stop hooks one would save more, but it touches files that projects already have, so it gets a release of its own.
    - **Keep 40,000 bytes for every hook.** The three stop hooks would stay three files of 85 kB.
- **2027-01-02, on the note of 2026-12-30 about the uploaded tarball: a clarification by the maintainer's agents, reported to the maintainer.** The uploaded tarball holds npm's files, each byte for byte, in an order that packs better. gzip finds a text again only within 32 kB, so `scripts/tight-tarball.mjs` puts files that share text next to each other before it compresses: the hooks, the schemas and the license files. It stops unless every file is still there with the same header and content. The package gets about 8 kB smaller. The limit stays.
- **2027-01-02, on the note of 2026-12-28 about comments marked as legal: a clarification by the maintainer's agents.** Each license comment stays once in the program. smol-toml has the same copyright comment in each of its nine files, and the build keeps the first and puts empty lines where the other eight stood, so the source map of a release still fits. `dist/THIRD_PARTY_LICENSES.md` holds the whole license, as before. The package gets about 0.9 kB smaller.
- **2027-01-02, v0.4: guard-bash may be 125,000 bytes, from 120,000** (approved by the owner). It reads values written out in the same command and asks less often ([ADR-0026](0026-guard-reads-written-out-values.md)). It had about 200 bytes left. Every other limit stays.
- **2027-01-02, on the libraries that the CLI inlines: a clarification by the maintainer's agents.** The program leaves out what none of its commands can reach in commander and in marked (`scripts/trim-bundle.mjs`). No answer of a command changes, and the limit stays.
  - Out of commander: starting a subcommand as a program of its own, hooks, and options that are required, conflict, imply another, come from the environment or have a preset or a list of choices. Also the switches for unknown options, excess arguments, positional and pass-through options and options kept as properties, adding a ready-made command, and reading arguments in any form but a list from the user.
  - Why no command reaches them: each is switched on by a method of commander, such as `hook` or `requiredOption`, and `src/cli` calls none of these. Every command is an action in the same process, and `src/cli/main.ts` always hands over a list with `{ from: 'user' }`. Where the text that stays still asks for a part that is gone, a stand-in does nothing, or throws an error that names the part.
  - Out of marked: the rule sets for GFM, pedantic and line breaks, with the tokenizers for a table, a struck word and a bare address. The kit lexes with `gfm: false`, as Claude Code does when it looks for an `@` import, so these rules are never picked. A lexer made with other options throws.
  - The build holds the sha256 of every file in commander's `lib/` and of marked's one file, as they were read for the cuts, and stops when one differs. An update of either library is read again before it is built.
  - `test/trim-bundle.test.ts` runs a program shaped like the kit's through the whole commander and the cut one, and lexes pages with the whole marked and the cut one: both answer the same. It also lists the methods that are gone. The type checker still offers them, so a call written later fails when it runs, which is at the start of the program for a method that declares a command.
  - The package gets about 3.7 kB smaller.
- **2027-01-02, for v0.5, more of the same: a clarification by the maintainer's agents.** The program also leaves out what none of its commands can reach in `@clack/core` (`scripts/trim-prompts.mjs`), and a little more of the two libraries above. No answer of a command changes, and the limit stays.
  - Out of commander: options that must be given or that repeat, and a second run of the same program. Out of marked: the hooks for extensions. Out of `@clack/core`: the month names and sentences of its date question, and the check of an answer. The kit asks with a list or a line of text and passes no check.
  - Each stand-in throws an error that names the part, and the sha256 of `@clack/core`'s one file stops the build as the others do. `test/trim-prompts.test.ts` plays the same keys through the whole library and the cut one: both draw and answer the same.
  - The package gets about 0.9 kB smaller.
- **2027-01-02, v0.5: the tarball may be 430 kB, and three hook bundles get limits of their own** (approved by the owner). `turn-checks` may be 115,000 bytes, `duplicates` 55,000 and `session-start` 44,000. This replaces the 60,000 bytes of the note of 2027-01-01. guard-bash keeps its 125,000, every other hook bundle its 40,000, and no limit on always-on context changes.

  | What            | Limit before | Measured | Limit now |
  | --------------- | -----------: | -------: | --------: |
  | The tarball     |      360,000 |  410,512 |   430,000 |
  | `turn-checks`   |       60,000 |  103,067 |   115,000 |
  | `duplicates`    |       40,000 |   54,476 |    55,000 |
  | `session-start` |       40,000 |   43,529 |    44,000 |
  - Measured on 2 January 2027, in bytes, with almost all of v0.5 in. The last changes to what the kit says when Claude ends a turn were still to come, and the room in `turn-checks` is for them.
  - Why `turn-checks` is larger than planned: the 60,000 were for the three stop hooks as they were. In 0.4.0 these were `stop-check` with 39,524 bytes, `memory-stop` with 26,109 and `proof-stop` with 20,141, 85,774 together. The one bundle in their place also notes which checks ran and what came of them, and sees weaker tests in TypeScript, JavaScript, Python and Go.
  - Why `duplicates` and `session-start`: `duplicates` now also keeps the lookup list of functions, classes and types up to date, after an edit and at a session's start. `session-start` finds the feature that belongs to the branch, greets a new colleague once and offers `/map` once where the map has no purposes.
  - Why 430 kB: these hooks, the lookup list, the commands of more languages and `check --live` are in the tarball. It is still everything `npx` downloads.
  - Cost: a user who reads the hooks before committing them has more to read. They stay unminified for that.
  - Alternatives, not taken:
    - **Keep the limits.** Much of v0.5 would have to go, such as the lookup list and the notes on which checks ran.
    - **Minify the hook bundles.** They would be smaller, but users commit these files and could no longer review them.
    - **Raise the limit of every hook bundle.** The others fit in their 40,000 bytes, and a limit with much room finds no growth.
